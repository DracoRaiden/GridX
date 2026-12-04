"""Multimodal Judge-Killer Pipelines for Echo-Grid (Milestone 3).

1. Bill Scanner & 2026 NEPRA Net-Billing Auditor (`scan_and_audit_bill`):
   - Runs Groq Vision (`qwen/qwen3.8-27b`) via `backend/llm_client.py`
   - Performs deterministic 2026 NEPRA math in pure Python (11.0 vs 30.50 PKR/kWh for
     PROSUMER; 65.0 vs 40.0 PKR/kWh for CONSUMER)
   - Updates live Firebase guardrails and writes exactly one BILL_AUDITOR log.

2. Urdu / Roman Urdu / English Voice Command Agent (`process_voice_command`):
   - Transcribes audio via Groq Whisper (`whisper-large-v3-turbo` -> `whisper-large-v3`)
   - Executes real local tools via `llm_client.run_tool_loop` to update Firebase
     guardrails, query live telemetry, or trigger scenarios
   - Includes a deterministic regex fallback so offline/mock mode never fails
   - Writes exactly one VOICE_AGENT log and returns exact CONTRACT.md JSON.
"""

from __future__ import annotations

import hashlib
import io
import json
import logging
import math
import re
import struct
import wave
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

from llm_client import optimize_image_for_vision
from samples import SAMPLE_PROFILES, get_sample_bill
from schemas import (
    BillAuditResponse,
    P2P_CLEARING_PKR,
    RecommendedGuardrails,
    SELLER_NET_PKR,
    SOLAR_EXPORT_PKR,
    VoiceCommandResponse,
    WAPDA_TARIFF_PKR,
)
import tts_service

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Audio Silence & Whisper Hallucination Guard Constants
# ---------------------------------------------------------------------------

MIN_AUDIO_BYTES: int = 800
WAV_SILENCE_PEAK_THRESHOLD: float = 0.003
WAV_SILENCE_RMS_THRESHOLD: float = 0.001
WAV_NEAR_ZERO_RMS_THRESHOLD: float = 0.01
TINY_AUDIO_DURATION_SEC: float = 1.5
TINY_NON_WAV_BYTES: int = 12_000
WHISPER_SILENCE_HALLUCINATIONS = frozenset(
    {
        "thank you",
        "thank you.",
        "thanks for watching",
        "thanks for watching.",
        "you",
        "you.",
        "mbc",
        "mbc.",
        "bye",
        "bye.",
        "...",
    }
)

# ---------------------------------------------------------------------------
# Static Prompts (Index 0 for Groq prompt caching)
# ---------------------------------------------------------------------------

BILL_VISION_SYSTEM_PROMPT: str = (
    "You are a Pakistani electricity bill OCR & NEPRA 2026 net-billing data extractor. "
    "Inspect the bill image carefully and extract ONLY the factual values visible on the bill. "
    "Return ONLY a single valid JSON object with these exact keys:\n"
    "{\n"
    '  "provider": "PESCO|LESCO|IESCO|K-ELECTRIC|MEPCO|FESCO|GEPCO|WAPDA",\n'
    '  "billing_month": "YYYY-MM (e.g. 2026-06)",\n'
    '  "consumer_name": "Consumer name and address/shop if shown",\n'
    '  "role": "PROSUMER if exported_solar_kwh > 0 else CONSUMER",\n'
    '  "monthly_units_kwh": 0.0,\n'
    '  "peak_units_kwh": 0.0,\n'
    '  "off_peak_units_kwh": 0.0,\n'
    '  "exported_solar_kwh": 0.0,\n'
    '  "system_kw": 0.0,\n'
    '  "daily_production_kwh": 0.0,\n'
    '  "peak_tariff_pkr": 65.0,\n'
    '  "current_monthly_bill_pkr": 0.0\n'
    "}\n"
    "Use plain numbers (no commas, no 'Rs', no 'kWh'). "
    "Extract system_kw and daily_production_kwh ONLY if explicitly printed on the bill (otherwise set them to 0.0). "
    "If exported solar units are not shown or 0, set exported_solar_kwh=0.0 and role='CONSUMER'. "
    "If exported solar units > 0, set role='PROSUMER'."
)

BILL_VISION_USER_PROMPT: str = (
    "Extract all consumer, unit consumption, exported solar kWh, tariff, and bill amount "
    "fields from this Pakistani electricity bill as strict JSON."
)

VOICE_AGENT_SYSTEM_PROMPT: str = (
    "You are Echo-Grid's bilingual Pakistani microgrid assistant controlling a private society "
    "solar P2P trading network (House 14-A Solar Villa PROSUMER, Plaza Shop 4-B Workshop CONSUMER, "
    "and Sector C Jamia Masjid). You understand Urdu script, Roman Urdu, Pashto-tinged Urdu, and English.\n"
    "RULES:\n"
    "1. ALWAYS call the appropriate local tool(s) FIRST before replying. Never pretend to update a guardrail without calling its tool.\n"
    "2. Distinguish clock times (e.g. '3 baje' = 3 o'clock) from energy quantities (e.g. '2 unit' / '2 kWh' = 2.0 kWh).\n"
    "3. Tool mapping:\n"
    "   - Battery reserve % or Masjid donation kWh -> call update_prosumer_guardrails\n"
    "   - Shop/consumer max buy price in PKR/rupees -> call update_consumer_guardrails\n"
    "   - Questions about traded energy, wallet balance, savings, masjid donations, or alerts -> call get_live_status_summary\n"
    "   - Explicit scenario requests (e.g. 'Masjid mode on kar do', 'Clear the theft alert') -> call trigger_scenario_action\n"
    "4. Reply concisely in 1-2 sentences in the SAME language style the user used "
    "(friendly Roman Urdu using Latin letters ONLY if user spoke Urdu/Roman Urdu; crisp English if English). "
    "NEVER write Hindi or Devanagari script anywhere.\n"
    "5. Set reply_language to 'ur' if the user spoke Urdu, Roman Urdu, or Urdu script; otherwise 'en'.\n"
    "6. Set transcript_roman: if the user spoke Urdu/Roman Urdu (or Whisper transcribed in Urdu/Hindi script), "
    "rewrite the user's command in clean Roman Urdu (Latin alphabet, NEVER Hindi/Devanagari); if English, keep the exact English command.\n"
    "7. Set speech_text:\n"
    "   - If reply_language is 'ur', write the EXACT same 1-2 sentence reply in clean native Urdu script (اردو) "
    "using natural spoken words (e.g. فیصد, یونٹ, روپے) so Pakistani Urdu TTS pronounces it clearly.\n"
    "   - If reply_language is 'en', set speech_text to the exact clean English reply.\n"
    '8. Return ONLY a single valid JSON object: '
    '{"action_taken": "UPPER_SNAKE_ACTION", "transcript_roman": "clean Roman Urdu or English user command", '
    '"reply": "1-2 sentence Roman Urdu or English reply", '
    '"reply_language": "ur|en", "speech_text": "Urdu script or English speech text"}'
)

VOICE_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "update_prosumer_guardrails",
            "description": (
                "Update House 14-A (Solar Villa Prosumer) guardrails in Firebase: "
                "min_battery_guardrail (10-90%) and/or masjid_donation_kwh (0-10 kWh)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "min_battery_guardrail": {
                        "type": "number",
                        "description": "Minimum battery percentage reserve (clamped to 10.0 - 90.0).",
                    },
                    "masjid_donation_kwh": {
                        "type": "number",
                        "description": "Energy units in kWh pledged to Sector C Jamia Masjid (clamped to 0.0 - 10.0).",
                    },
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_consumer_guardrails",
            "description": (
                "Update Plaza Shop 4-B (Workshop Consumer) max_buy_price_pkr cap in Firebase "
                "(clamped to 25.0 - 65.0 PKR/kWh)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "max_buy_price_pkr": {
                        "type": "number",
                        "description": "Maximum P2P buy price in PKR/kWh (clamped to 25.0 - 65.0).",
                    }
                },
                "required": ["max_buy_price_pkr"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_live_status_summary",
            "description": (
                "Read live Firebase microgrid status: wallets, savings vs grid, total traded kWh, "
                "society transit revenue, Masjid donations, battery %, guardrails, and active alerts."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "trigger_scenario_action",
            "description": (
                "Trigger or clear a live society microgrid scenario: "
                "CLOUD_DROP, PEAK_SPIKE, KUNDA_THEFT, MASJID_MODE, or CLEAR."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "scenario": {
                        "type": "string",
                        "enum": ["CLOUD_DROP", "PEAK_SPIKE", "KUNDA_THEFT", "MASJID_MODE", "CLEAR"],
                        "description": "Scenario name to trigger or CLEAR to reset alerts.",
                    }
                },
                "required": ["scenario"],
            },
        },
    },
]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, float(value)))


def _parse_number(raw: Any, default: float = 0.0) -> float:
    if raw is None or isinstance(raw, bool):
        return default
    if isinstance(raw, (int, float)):
        return float(raw)
    text = str(raw).strip().replace(",", "")
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return default
    try:
        return float(match.group(0))
    except ValueError:
        return default


def _normalize_provider(raw: Any, default: str = "PESCO") -> str:
    text = str(raw or "").strip().upper()
    if not text:
        return default
    known = ("PESCO", "LESCO", "IESCO", "MEPCO", "FESCO", "GEPCO", "HESCO", "QESCO", "SEPCO", "TESCO", "K-ELECTRIC", "WAPDA")
    for code in known:
        if code in text:
            return code
    if "KE " in text or text == "KE":
        return "K-ELECTRIC"
    return text[:32]


def _match_bundled_sample_by_hash(file_bytes: bytes) -> Optional[Dict[str, Any]]:
    """Identify if uploaded bytes match a bundled demo sample (used ONLY as VLM fallback)."""
    digest = hashlib.sha256(file_bytes).hexdigest()
    for sample_key in SAMPLE_PROFILES:
        try:
            sample_bytes, _, fallback = get_sample_bill(sample_key)
            if hashlib.sha256(sample_bytes).hexdigest() == digest:
                return fallback
        except Exception:
            continue
    return None


def _default_generic_bill_fallback() -> Dict[str, Any]:
    return {
        "provider": "PESCO",
        "billing_month": "2026-06",
        "consumer_name": "House 14-A (Solar Villa)",
        "role": "PROSUMER",
        "monthly_units_kwh": 420.0,
        "peak_units_kwh": 180.0,
        "off_peak_units_kwh": 240.0,
        "exported_solar_kwh": 750.0,
        "peak_tariff_pkr": WAPDA_TARIFF_PKR,
        "current_monthly_bill_pkr": 13530.0,
    }


_STRONG_ROMAN_URDU_MARKERS = frozenset(
    {
        "meri",
        "mera",
        "mere",
        "hamari",
        "hamara",
        "aaj",
        "bijli",
        "kitni",
        "kitna",
        "neeche",
        "niche",
        "rakho",
        "rakhna",
        "rakh",
        "karo",
        "karna",
        "kardo",
        "dena",
        "dedo",
        "baje",
        "bechna",
        "becho",
        "khareed",
        "khareedna",
        "rupay",
        "rupaye",
        "mehngi",
        "sasti",
        "zyada",
        "ziada",
        "bachat",
        "bachao",
        "hatao",
        "khatam",
        "chalu",
        "shuru",
        "bilkul",
        "abhi",
        "nahi",
        "nahin",
        "jaye",
        "jaaye",
        "jayegi",
        "jaayegi",
        "dukaan",
        "dukan",
        "sadqa",
        "batao",
        "dikhao",
        "oopar",
        "upar",
        "lagao",
    }
)

_WEAK_ROMAN_URDU_MARKERS = frozenset(
    {
        "mat",
        "kar",
        "masjid",
        "ko",
        "hui",
        "hai",
        "hain",
        "se",
        "aur",
        "bech",
        "kam",
        "bacha",
        "band",
        "tak",
        "na",
        "ki",
        "ka",
        "ke",
        "par",
        "mein",
    }
)


def _has_urdu_script(text: str) -> bool:
    return bool(re.search(r"[\u0600-\u06FF]", text or ""))


def _has_devanagari(text: str) -> bool:
    return bool(re.search(r"[\u0900-\u097F]", text or ""))


_DEVANAGARI_NUKTA_CONSONANTS: Dict[str, str] = {
    "क़": "q",
    "ख़": "kh",
    "ग़": "gh",
    "ज़": "z",
    "ड़": "r",
    "ढ़": "rh",
    "फ़": "f",
    "य़": "y",
}

_DEVANAGARI_CONSONANTS: Dict[str, str] = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "w", "श": "sh",
    "ष": "sh", "स": "s", "ह": "h",
}

_DEVANAGARI_VOWELS: Dict[str, str] = {
    "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo",
    "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऋ": "ri",
}

_DEVANAGARI_MATRAS: Dict[str, str] = {
    "ा": "a", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo",
    "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ृ": "ri", "ॅ": "e", "ॉ": "o",
}

_DEVANAGARI_DIGITS: Dict[str, str] = {
    "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
    "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
}


def _transliterate_devanagari_to_roman_urdu(text: str) -> str:
    """Convert any accidental Devanagari (Hindi) Whisper output into clean Roman Urdu."""
    if not _has_devanagari(text):
        return text

    out: List[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""

        if ch in _DEVANAGARI_DIGITS:
            out.append(_DEVANAGARI_DIGITS[ch])
            i += 1
            continue
        if ch == "।":
            out.append(".")
            i += 1
            continue
        if ch in _DEVANAGARI_VOWELS:
            out.append(_DEVANAGARI_VOWELS[ch])
            i += 1
            continue
        if ch in ("ं", "ँ"):
            out.append("n")
            i += 1
            continue
        if ch == "ः":
            out.append("h")
            i += 1
            continue

        cons_roman: Optional[str] = None
        step = 1
        if nxt == "़" and (ch + nxt) in _DEVANAGARI_NUKTA_CONSONANTS:
            cons_roman = _DEVANAGARI_NUKTA_CONSONANTS[ch + nxt]
            step = 2
        elif ch in _DEVANAGARI_CONSONANTS:
            cons_roman = _DEVANAGARI_CONSONANTS[ch]

        if cons_roman is not None:
            after_idx = i + step
            after = text[after_idx] if after_idx < n else ""
            if after == "्":  # virama/halant suppresses inherent vowel
                out.append(cons_roman)
                i = after_idx + 1
            elif after in _DEVANAGARI_MATRAS:
                out.append(cons_roman + _DEVANAGARI_MATRAS[after])
                i = after_idx + 1
            else:
                # Add inherent 'a' mid-word, drop schwa at word end
                is_word_end = after == "" or not (
                    after in _DEVANAGARI_CONSONANTS
                    or after in _DEVANAGARI_VOWELS
                    or after in ("ं", "ँ", "ः")
                )
                out.append(cons_roman if is_word_end else cons_roman + "a")
                i = after_idx
            continue

        if ch == "़":
            i += 1
            continue

        out.append(ch)
        i += 1

    return re.sub(r"\s+", " ", "".join(out)).strip()


def _is_urdu_or_roman_urdu(text: str) -> bool:
    if _has_urdu_script(text) or _has_devanagari(text):
        return True
    tokens = set(re.findall(r"[a-z]+", (text or "").lower()))
    if tokens & _STRONG_ROMAN_URDU_MARKERS:
        return True
    weak_hits = len(tokens & _WEAK_ROMAN_URDU_MARKERS)
    return weak_hits >= 2


def _inspect_audio_silence(
    audio_bytes: bytes,
    filename: Optional[str] = None,
) -> Tuple[bool, Optional[float]]:
    """Validate audio length and WAV PCM energy; return (near_zero_or_tiny, duration_sec)."""
    if len(audio_bytes) < MIN_AUDIO_BYTES:
        raise ValueError("Audio clip too short. Please hold the mic and speak clearly.")

    is_wav = (
        len(audio_bytes) >= 12
        and audio_bytes[:4] == b"RIFF"
        and audio_bytes[8:12] == b"WAVE"
    ) or (filename or "").strip().lower().endswith(".wav")

    if not is_wav:
        return len(audio_bytes) < TINY_NON_WAV_BYTES, None

    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            nframes = wf.getnframes()
            framerate = wf.getframerate()
            sampwidth = wf.getsampwidth()
            if nframes <= 0 or framerate <= 0:
                raise ValueError("No speech detected in audio clip. Please try again.")

            duration_sec = nframes / float(framerate)
            frames_to_read = min(nframes, framerate * 30)
            raw_frames = wf.readframes(frames_to_read)
    except wave.Error:
        return len(audio_bytes) < TINY_NON_WAV_BYTES, None

    if not raw_frames:
        raise ValueError("No speech detected in audio clip. Please try again.")

    peak = 0.0
    sum_sq = 0.0
    sample_count = 0

    if sampwidth == 1:
        sample_count = len(raw_frames)
        for byte_val in raw_frames:
            norm = abs((byte_val - 128) / 128.0)
            if norm > peak:
                peak = norm
            sum_sq += norm * norm
    elif sampwidth == 2:
        sample_count = len(raw_frames) // 2
        if sample_count > 0:
            for (sample,) in struct.iter_unpack("<h", raw_frames[: sample_count * 2]):
                norm = abs(sample) / 32768.0
                if norm > peak:
                    peak = norm
                sum_sq += norm * norm
    elif sampwidth == 3:
        sample_count = len(raw_frames) // 3
        for idx in range(0, sample_count * 3, 3):
            b0, b1, b2 = raw_frames[idx], raw_frames[idx + 1], raw_frames[idx + 2]
            val = b0 | (b1 << 8) | (b2 << 16)
            if val & 0x800000:
                val -= 0x1000000
            norm = abs(val) / 8388608.0
            if norm > peak:
                peak = norm
            sum_sq += norm * norm
    elif sampwidth == 4:
        sample_count = len(raw_frames) // 4
        if sample_count > 0:
            for (sample,) in struct.iter_unpack("<i", raw_frames[: sample_count * 4]):
                norm = abs(sample) / 2147483648.0
                if norm > peak:
                    peak = norm
                sum_sq += norm * norm
    else:
        return duration_sec < TINY_AUDIO_DURATION_SEC, duration_sec

    if sample_count <= 0:
        raise ValueError("No speech detected in audio clip. Please try again.")

    rms = math.sqrt(sum_sq / sample_count)
    if peak < WAV_SILENCE_PEAK_THRESHOLD or rms < WAV_SILENCE_RMS_THRESHOLD:
        raise ValueError("No speech detected in audio clip. Please try again.")

    near_zero_energy = (rms < WAV_NEAR_ZERO_RMS_THRESHOLD) or (duration_sec < TINY_AUDIO_DURATION_SEC)
    return near_zero_energy, duration_sec


def _is_whisper_silence_hallucination(transcript: str) -> bool:
    """Detect classic Whisper hallucination phrases produced on near-silent clips."""
    cleaned = re.sub(r"\s+", " ", (transcript or "").strip().lower())
    stripped = cleaned.rstrip(".!?… ")
    return (
        cleaned in WHISPER_SILENCE_HALLUCINATIONS
        or stripped in WHISPER_SILENCE_HALLUCINATIONS
    )


def _normalize_scenario_name(raw: str) -> Optional[str]:
    text = (raw or "").strip().upper()
    if text in {"CLOUD_DROP", "PEAK_SPIKE", "KUNDA_THEFT", "MASJID_MODE", "CLEAR"}:
        return text
    if "CLEAR" in text or "RESET" in text or "NORMAL" in text or "STOP" in text:
        return "CLEAR"
    if "MASJID" in text or "CHARITY" in text:
        return "MASJID_MODE"
    if "KUNDA" in text or "THEFT" in text or "LEAK" in text:
        return "KUNDA_THEFT"
    if "CLOUD" in text:
        return "CLOUD_DROP"
    if "PEAK" in text or "SPIKE" in text or "OVERLOAD" in text:
        return "PEAK_SPIKE"
    return None


# ---------------------------------------------------------------------------
# Pipeline 1: Bill Scanner & 2026 NEPRA Net-Billing Audit
# ---------------------------------------------------------------------------


def scan_and_audit_bill(
    firebase_mgr: Any,
    llm_client: Any,
    file_bytes: Optional[bytes],
    mime_type: Optional[str],
    sample_id: Optional[str],
) -> Dict[str, Any]:
    """Scan an uploaded or sample Pakistani electricity bill and audit 2026 NEPRA savings."""
    fallback_extraction: Dict[str, Any]
    resolved_mime: str

    if file_bytes is not None and len(file_bytes) > 0:
        # Validate image bytes early so invalid uploads cleanly return HTTP 400
        resolved_bytes, resolved_mime = optimize_image_for_vision(
            file_bytes,
            mime_type or "image/png",
        )
        matched_sample = _match_bundled_sample_by_hash(file_bytes)
        is_bundled_sample = matched_sample is not None
        fallback_extraction = matched_sample if matched_sample is not None else _default_generic_bill_fallback()
        source_tag = "uploaded_bill"
    elif sample_id:
        resolved_bytes, resolved_mime, fallback_extraction = get_sample_bill(sample_id)
        is_bundled_sample = True
        source_tag = sample_id.strip().lower()
    else:
        raise ValueError(
            "Provide either a bill image 'file' or a valid 'sample_id' ('pesco_1' | 'lesco_1')."
        )

    # Step A: Groq Vision Extraction (qwen/qwen3.8-27b)
    vlm_raw = llm_client.analyze_image_json(
        image_bytes=resolved_bytes,
        mime_type=resolved_mime,
        system_prompt=BILL_VISION_SYSTEM_PROMPT,
        user_prompt=BILL_VISION_USER_PROMPT,
    )

    if isinstance(vlm_raw, dict) and vlm_raw:
        analysis_source = "groq_vision"
        provider = _normalize_provider(vlm_raw.get("provider"), fallback_extraction["provider"])
        billing_month = str(vlm_raw.get("billing_month") or fallback_extraction["billing_month"]).strip()[:16]
        consumer_name = str(vlm_raw.get("consumer_name") or fallback_extraction["consumer_name"]).strip()[:120]

        monthly_units_kwh = round(
            _clamp(_parse_number(vlm_raw.get("monthly_units_kwh"), fallback_extraction["monthly_units_kwh"]), 0.0, 50000.0),
            2,
        )
        peak_units_kwh = round(
            _clamp(_parse_number(vlm_raw.get("peak_units_kwh"), 0.0), 0.0, 50000.0),
            2,
        )
        off_peak_units_kwh = round(
            _clamp(_parse_number(vlm_raw.get("off_peak_units_kwh"), 0.0), 0.0, 50000.0),
            2,
        )
        exported_solar_kwh = round(
            _clamp(_parse_number(vlm_raw.get("exported_solar_kwh"), fallback_extraction["exported_solar_kwh"]), 0.0, 50000.0),
            2,
        )
        peak_tariff_pkr = round(
            _clamp(_parse_number(vlm_raw.get("peak_tariff_pkr"), WAPDA_TARIFF_PKR), 15.0, 150.0),
            2,
        )
        current_monthly_bill_pkr = round(
            _clamp(
                _parse_number(vlm_raw.get("current_monthly_bill_pkr"), fallback_extraction["current_monthly_bill_pkr"]),
                0.0,
                5_000_000.0,
            ),
            2,
        )
        extracted_system_kw = round(
            _clamp(_parse_number(vlm_raw.get("system_kw"), 0.0), 0.0, 200.0),
            2,
        )
        extracted_daily_production_kwh = round(
            _clamp(_parse_number(vlm_raw.get("daily_production_kwh"), 0.0), 0.0, 500.0),
            2,
        )
        if is_bundled_sample:
            if extracted_system_kw <= 0.0:
                extracted_system_kw = float(fallback_extraction.get("system_kw", 0.0))
            if extracted_daily_production_kwh <= 0.0:
                extracted_daily_production_kwh = float(fallback_extraction.get("daily_production_kwh", 0.0))

        # Reconcile total/peak/off-peak consistency if VLM omitted sub-breakdown
        if monthly_units_kwh <= 0.0 and (peak_units_kwh + off_peak_units_kwh) > 0.0:
            monthly_units_kwh = round(peak_units_kwh + off_peak_units_kwh, 2)
        elif monthly_units_kwh <= 0.0:
            monthly_units_kwh = float(fallback_extraction["monthly_units_kwh"])

        if peak_units_kwh == 0.0 and off_peak_units_kwh == 0.0 and monthly_units_kwh > 0.0:
            if exported_solar_kwh > 0.0:
                peak_units_kwh = round(monthly_units_kwh * 0.43, 2)
                off_peak_units_kwh = round(monthly_units_kwh - peak_units_kwh, 2)
            else:
                peak_units_kwh = monthly_units_kwh
                off_peak_units_kwh = 0.0
    else:
        analysis_source = "fallback"
        provider = fallback_extraction["provider"]
        billing_month = fallback_extraction["billing_month"]
        consumer_name = fallback_extraction["consumer_name"]
        monthly_units_kwh = float(fallback_extraction["monthly_units_kwh"])
        peak_units_kwh = float(fallback_extraction["peak_units_kwh"])
        off_peak_units_kwh = float(fallback_extraction["off_peak_units_kwh"])
        exported_solar_kwh = float(fallback_extraction["exported_solar_kwh"])
        peak_tariff_pkr = float(fallback_extraction["peak_tariff_pkr"])
        current_monthly_bill_pkr = float(fallback_extraction["current_monthly_bill_pkr"])
        extracted_system_kw = float(fallback_extraction.get("system_kw", 0.0)) if is_bundled_sample else 0.0
        extracted_daily_production_kwh = (
            float(fallback_extraction.get("daily_production_kwh", 0.0)) if is_bundled_sample else 0.0
        )

    role = "PROSUMER" if exported_solar_kwh > 0.0 else "CONSUMER"
    daily_consumption_kwh = round(min(100.0, monthly_units_kwh / 30.0), 2)
    if extracted_system_kw > 0.0 or extracted_daily_production_kwh > 0.0:
        daily_production_kwh = (
            round(min(135.0, extracted_daily_production_kwh), 2)
            if extracted_daily_production_kwh > 0.0
            else round(min(135.0, extracted_system_kw * 4.5), 2)
        )
        system_kw = (
            round(min(100.0, extracted_system_kw), 2)
            if extracted_system_kw > 0.0
            else round(daily_production_kwh / 4.5, 2)
        )
    elif role == "PROSUMER":
        daily_production_kwh = round(min(135.0, (monthly_units_kwh + exported_solar_kwh) / 30.0), 2)
        system_kw = round(daily_production_kwh / 4.5, 2)
    else:
        daily_production_kwh = 0.0
        system_kw = 0.0

    digital_twin_profile = {
        "system_kw": system_kw,
        "daily_production_kwh": daily_production_kwh,
        "daily_consumption_kwh": daily_consumption_kwh,
        "utility_provider": provider,
        "billing_month": billing_month,
        "source": "bill_estimate",
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    # Step B: Deterministic 2026 NEPRA Net-Billing Financial Audit (Python Math Only)
    current_state = firebase_mgr.get_state()
    sim_time = str(current_state.get("grid", {}).get("sim_time", "06:00"))
    existing_min_batt = float(
        current_state.get("houses", {}).get("house_a", {}).get("min_battery_guardrail", 30.0)
    )
    existing_max_buy = float(
        current_state.get("houses", {}).get("house_b", {}).get("max_buy_price_pkr", 45.0)
    )

    current_net_billing_income_pkr: Optional[float] = None
    echogrid_projected_income_pkr: Optional[float] = None
    current_grid_cost_pkr: Optional[float] = None
    echogrid_projected_cost_pkr: Optional[float] = None

    if role == "PROSUMER":
        units = max(100.0, exported_solar_kwh)
        current_net_billing_income_pkr = round(units * SOLAR_EXPORT_PKR, 2)
        echogrid_projected_income_pkr = round(units * SELLER_NET_PKR, 2)
        monthly_net_gain_pkr = round(
            echogrid_projected_income_pkr - current_net_billing_income_pkr, 2
        )
        net_billing_loss_pkr = monthly_net_gain_pkr
        estimated_savings_pkr = monthly_net_gain_pkr

        recommended_min_batt = 35.0 if monthly_units_kwh >= 400.0 else 30.0
        target_house = "house_a"
        applied_guardrails: Dict[str, Any] = {"min_battery_guardrail": recommended_min_batt}
        rec_guardrails = RecommendedGuardrails(
            min_battery_guardrail=recommended_min_batt,
            max_buy_price_pkr=existing_max_buy,
        )
        total_bill_pkr = (
            current_monthly_bill_pkr
            if current_monthly_bill_pkr > 0.0
            else current_net_billing_income_pkr
        )
        effective_tariff_pkr = (
            round(total_bill_pkr / monthly_units_kwh, 2)
            if monthly_units_kwh > 0.0
            else peak_tariff_pkr
        )
        summary = (
            f"{provider} Prosumer audit for {consumer_name}: exporting {units:.0f} kWh/mo under "
            f"2026 NEPRA net-billing earns Rs. {current_net_billing_income_pkr:,.0f} "
            f"(@ Rs. {SOLAR_EXPORT_PKR:.1f}/kWh) vs Rs. {echogrid_projected_income_pkr:,.0f} on "
            f"Echo-Grid P2P (@ Rs. {SELLER_NET_PKR:.2f}/kWh seller net) — recovering "
            f"+Rs. {monthly_net_gain_pkr:,.0f}/month. Auto-configured House 14-A battery guardrail "
            f"to {recommended_min_batt:.1f}%; personalized its digital twin to "
            f"{daily_production_kwh:.1f} kWh/day production and {daily_consumption_kwh:.1f} kWh/day use."
        )
        log_msg = (
            f"Audited {provider} PROSUMER bill ({source_tag}, {units:.0f} kWh solar export): "
            f"2026 net-billing Rs {current_net_billing_income_pkr:,.0f} vs Echo-Grid Rs "
            f"{echogrid_projected_income_pkr:,.0f} (+Rs {monthly_net_gain_pkr:,.0f}/mo). "
            f"Set house_a.min_battery_guardrail={recommended_min_batt:.1f}% and digital twin to "
            f"{daily_production_kwh:.1f} kWh/day production / {daily_consumption_kwh:.1f} kWh/day use."
        )
    else:
        units = max(100.0, monthly_units_kwh)
        current_grid_cost_pkr = round(units * WAPDA_TARIFF_PKR, 2)
        echogrid_projected_cost_pkr = round(units * P2P_CLEARING_PKR, 2)
        monthly_net_gain_pkr = round(current_grid_cost_pkr - echogrid_projected_cost_pkr, 2)
        net_billing_loss_pkr = 0.0
        estimated_savings_pkr = monthly_net_gain_pkr

        recommended_max_buy = 42.0
        target_house = "house_b"
        applied_guardrails = {"max_buy_price_pkr": recommended_max_buy}
        rec_guardrails = RecommendedGuardrails(
            min_battery_guardrail=existing_min_batt,
            max_buy_price_pkr=recommended_max_buy,
        )
        total_bill_pkr = (
            current_monthly_bill_pkr
            if current_monthly_bill_pkr > 0.0
            else current_grid_cost_pkr
        )
        effective_tariff_pkr = (
            round(total_bill_pkr / units, 2) if units > 0.0 else WAPDA_TARIFF_PKR
        )
        summary = (
            f"{provider} Consumer audit for {consumer_name}: {units:.0f} kWh/mo at peak grid "
            f"tariff costs Rs. {current_grid_cost_pkr:,.0f} (@ Rs. {WAPDA_TARIFF_PKR:.1f}/kWh) vs "
            f"Rs. {echogrid_projected_cost_pkr:,.0f} via Echo-Grid P2P (@ Rs. {P2P_CLEARING_PKR:.1f}/kWh) "
            f"— saving Rs. {monthly_net_gain_pkr:,.0f}/month. Auto-configured Plaza Shop 4-B max buy "
            f"price to Rs. {recommended_max_buy:.1f}/kWh and its digital twin to "
            f"{daily_consumption_kwh:.1f} kWh/day use."
        )
        log_msg = (
            f"Audited {provider} CONSUMER bill ({source_tag}, {units:.0f} kWh peak): "
            f"grid Rs {current_grid_cost_pkr:,.0f} vs Echo-Grid Rs {echogrid_projected_cost_pkr:,.0f} "
            f"(saves Rs {monthly_net_gain_pkr:,.0f}/mo). Set house_b.max_buy_price_pkr={recommended_max_buy:.1f} "
            f"and digital twin use={daily_consumption_kwh:.1f} kWh/day."
        )

    # Step C: Live Firebase Integration (update guardrails + house name + append exactly ONE log)
    house_updates: Dict[str, Any] = {
        **applied_guardrails,
        "digital_twin_profile": digital_twin_profile,
    }
    if consumer_name and consumer_name.strip():
        house_updates["name"] = consumer_name.strip()
    firebase_mgr.update_guardrails(target_house, house_updates)
    firebase_mgr.append_log(sim_time, "BILL_AUDITOR", "AUTO_CONFIGURE", log_msg)

    response_model = BillAuditResponse(
        utility_provider=provider,
        billing_month=billing_month,
        peak_units_kwh=peak_units_kwh,
        off_peak_units_kwh=off_peak_units_kwh,
        exported_solar_kwh=exported_solar_kwh,
        total_bill_pkr=total_bill_pkr,
        effective_tariff_pkr=effective_tariff_pkr,
        net_billing_loss_pkr=net_billing_loss_pkr,
        estimated_echogrid_monthly_savings_pkr=estimated_savings_pkr,
        recommended_guardrails=rec_guardrails,
        summary=summary,
        role=role,
        consumer_name=consumer_name,
        monthly_units_kwh=monthly_units_kwh,
        peak_tariff_pkr=peak_tariff_pkr,
        current_net_billing_income_pkr=current_net_billing_income_pkr,
        echogrid_projected_income_pkr=echogrid_projected_income_pkr,
        current_grid_cost_pkr=current_grid_cost_pkr,
        echogrid_projected_cost_pkr=echogrid_projected_cost_pkr,
        monthly_net_gain_pkr=monthly_net_gain_pkr,
        target_house=target_house,
        applied_guardrails=applied_guardrails,
        analysis_source=analysis_source,
        digital_twin_profile=digital_twin_profile,
    )
    return response_model.model_dump()


# ---------------------------------------------------------------------------
# Pipeline 2: Urdu / Roman Urdu / English Voice Command Agent
# ---------------------------------------------------------------------------


def _extract_regex_intents(transcript: str) -> Dict[str, Any]:
    """Deterministically extract guardrail numbers, scenario actions, or status intent."""
    text = transcript.strip()
    lowered = text.lower()
    intents: Dict[str, Any] = {
        "min_battery_guardrail": None,
        "masjid_donation_kwh": None,
        "max_buy_price_pkr": None,
        "scenario": None,
        "status_query": False,
    }

    # 1. Battery guardrail (%)
    batt_patterns = [
        r"(?:battery|batt|baitaree|baitri|betri|bateri|بیٹری)[^\d]{0,28}(\d+(?:\.\d+)?)\s*(?:%|percent|feesad|pratishat|فیصد)?",
        r"(\d+(?:\.\d+)?)\s*(?:%|percent|feesad|pratishat|فیصد)\s*(?:se\s+neeche|battery|baitaree|reserve|guardrail)",
    ]
    for pat in batt_patterns:
        match = re.search(pat, lowered)
        if match:
            intents["min_battery_guardrail"] = round(_clamp(float(match.group(1)), 10.0, 90.0), 2)
            break

    # 2. Masjid donation (kWh / units) — explicitly ignores clock times like "3 baje"
    if any(kw in lowered for kw in ("masjid", "mosque", "donate", "charity", "sadqa", "مسجد")):
        masjid_patterns = [
            r"(\d+(?:\.\d+)?)\s*(?:unit|units|kwh|kw\b|یونٹ)\s*(?:masjid|mosque|donate|charity|ko|to)?",
            r"(?:donate|masjid|mosque|charity)[^\d]{0,24}(\d+(?:\.\d+)?)\s*(?:unit|units|kwh|یونٹ)",
        ]
        for pat in masjid_patterns:
            match = re.search(pat, lowered)
            if match:
                intents["masjid_donation_kwh"] = round(_clamp(float(match.group(1)), 0.0, 10.0), 2)
                break

    # 3. Consumer max buy price (PKR / rupees)
    price_patterns = [
        r"(?:max\s*buy\s*price|buy\s*price|price\s*cap|max\s*price|khareed(?:na|o|lo)?|shop)[^\d]{0,30}(?:rs\.?|pkr)?\s*(\d+(?:\.\d+)?)\s*(?:rs|pkr|rupees|rupay|روپے)?",
        r"(?:rs\.?|pkr)\s*(\d+(?:\.\d+)?)\s*(?:max|cap|buy|se\s+zyada|se\s+oopar)",
        r"(\d+(?:\.\d+)?)\s*(?:rupees|rupay|pkr|rs\.?)\s*(?:se\s+zyada|max|cap|tak|limit)",
    ]
    for pat in price_patterns:
        match = re.search(pat, lowered)
        if match:
            intents["max_buy_price_pkr"] = round(_clamp(float(match.group(1)), 25.0, 65.0), 2)
            break

    # 4. Scenario actions
    if re.search(r"\b(?:clear|reset|dismiss|hatao|khatam)\b.*\b(?:theft|kunda|alert|scenario|fault)\b", lowered) or re.search(
        r"\b(?:theft|kunda|alert|scenario)\b.*\b(?:clear|reset|off|band|khatam)\b", lowered
    ):
        intents["scenario"] = "CLEAR"
    elif "masjid mode" in lowered or re.search(r"\bmasjid\b.*\b(?:mode|on|chalu|shuru)\b", lowered):
        if intents["masjid_donation_kwh"] is None:
            intents["scenario"] = "MASJID_MODE"
    elif re.search(r"\b(?:trigger|inject|simulate|start|on)\b.*\b(?:kunda|theft)\b", lowered):
        intents["scenario"] = "KUNDA_THEFT"
    elif re.search(r"\b(?:trigger|inject|simulate|start|on)\b.*\b(?:cloud)\b", lowered):
        intents["scenario"] = "CLOUD_DROP"
    elif re.search(r"\b(?:trigger|inject|simulate|start|on)\b.*\b(?:peak\s*spike|overload)\b", lowered):
        intents["scenario"] = "PEAK_SPIKE"

    # 5. Live status query
    has_mutation = any(
        intents[k] is not None
        for k in ("min_battery_guardrail", "masjid_donation_kwh", "max_buy_price_pkr", "scenario")
    )
    if not has_mutation and any(
        kw in lowered
        for kw in (
            "kitni",
            "kitna",
            "how much",
            "status",
            "summary",
            "trade",
            "biki",
            "saved",
            "savings",
            "bachat",
            "wallet",
            "balance",
            "alert",
            "report",
            "bijli",
        )
    ):
        intents["status_query"] = True

    return intents


def process_voice_command(
    firebase_mgr: Any,
    llm_client: Any,
    audio_bytes: Optional[bytes],
    filename: Optional[str],
    text: Optional[str],
    orchestrator: Optional[Any] = None,
    content_type: Optional[str] = None,
    tts_enabled: bool = True,
) -> Dict[str, Any]:
    """Process an Urdu/Roman Urdu/English audio or text command via Groq Whisper + Tool Calling."""
    transcript: Optional[str] = None

    # Step A: Speech-to-Text (Groq Whisper) or direct text input
    if audio_bytes is not None and len(audio_bytes) > 0:
        near_zero_energy, _ = _inspect_audio_silence(audio_bytes, filename)
        transcribed = llm_client.transcribe_audio(
            audio_bytes=audio_bytes,
            filename=filename or "command.webm",
            content_type=content_type,
        )
        if transcribed and transcribed.strip():
            candidate = transcribed.strip()
            if near_zero_energy and _is_whisper_silence_hallucination(candidate):
                if text and text.strip():
                    transcript = text.strip()
                else:
                    raise ValueError("No speech detected in audio clip. Please try again.")
            else:
                transcript = candidate
        elif text and text.strip():
            transcript = text.strip()
        else:
            raise ValueError("No speech detected in audio clip. Please try again.")
    elif text and text.strip():
        transcript = text.strip()
    else:
        raise ValueError("Provide either an 'audio' file or a non-empty 'text' command.")

    # Step B: Live Agentic Tool-Calling
    initial_state = firebase_mgr.get_state()
    sim_time = str(initial_state.get("grid", {}).get("sim_time", "06:00"))
    had_non_latin_source = _has_devanagari(transcript) or _has_urdu_script(transcript)
    prefer_urdu = _is_urdu_or_roman_urdu(transcript)
    if _has_devanagari(transcript):
        transcript = _transliterate_devanagari_to_roman_urdu(transcript)

    updated_guardrails: Dict[str, Any] = {}
    actions_executed: List[str] = []
    tool_invoked = False

    def update_prosumer_guardrails(
        min_battery_guardrail: Optional[float] = None,
        masjid_donation_kwh: Optional[float] = None,
    ) -> Dict[str, Any]:
        nonlocal tool_invoked
        tool_invoked = True
        updates: Dict[str, Any] = {}
        if min_battery_guardrail is not None:
            val = round(_clamp(_parse_number(min_battery_guardrail, 30.0), 10.0, 90.0), 2)
            updates["min_battery_guardrail"] = val
            updated_guardrails["min_battery_guardrail"] = val
            actions_executed.append("SET_MIN_BATTERY_GUARDRAIL")
        if masjid_donation_kwh is not None:
            val = round(_clamp(_parse_number(masjid_donation_kwh, 0.0), 0.0, 10.0), 2)
            updates["masjid_donation_kwh"] = val
            updated_guardrails["masjid_donation_kwh"] = val
            actions_executed.append("SET_MASJID_DONATION")

        if updates:
            house_a = firebase_mgr.update_guardrails("house_a", updates)
            return {
                "status": "updated",
                "house": "house_a",
                "applied": updates,
                "min_battery_guardrail": house_a.get("min_battery_guardrail"),
                "masjid_donation_kwh": house_a.get("masjid_donation_kwh"),
            }
        return {"status": "noop", "message": "No prosumer guardrail values provided."}

    def update_consumer_guardrails(
        max_buy_price_pkr: Optional[float] = None,
    ) -> Dict[str, Any]:
        nonlocal tool_invoked
        tool_invoked = True
        if max_buy_price_pkr is None:
            return {"status": "noop", "message": "No max_buy_price_pkr provided."}
        val = round(_clamp(_parse_number(max_buy_price_pkr, 45.0), 25.0, 65.0), 2)
        updates = {"max_buy_price_pkr": val}
        updated_guardrails["max_buy_price_pkr"] = val
        actions_executed.append("SET_MAX_BUY_PRICE")
        house_b = firebase_mgr.update_guardrails("house_b", updates)
        return {
            "status": "updated",
            "house": "house_b",
            "applied": updates,
            "max_buy_price_pkr": house_b.get("max_buy_price_pkr"),
        }

    def get_live_status_summary() -> Dict[str, Any]:
        nonlocal tool_invoked
        tool_invoked = True
        actions_executed.append("STATUS_QUERY")
        st = firebase_mgr.get_state()
        grid = st.get("grid", {})
        houses = st.get("houses", {})
        house_a = houses.get("house_a", {})
        house_b = houses.get("house_b", {})
        masjid = houses.get("masjid", {})
        metrics = st.get("society_metrics", {})
        active_trade = st.get("active_trade", {})
        return {
            "sim_time": grid.get("sim_time", "06:00"),
            "grid_status": grid.get("status", "NORMAL"),
            "active_scenario": grid.get("active_scenario", "NONE"),
            "transformer_load_pct": grid.get("transformer_load_pct", 0.0),
            "kunda_alert": grid.get("kunda_alert", {}),
            "house_a_wallet_pkr": house_a.get("wallet_pkr", 0.0),
            "house_a_battery_pct": house_a.get("battery_pct", 0.0),
            "house_a_min_battery_guardrail": house_a.get("min_battery_guardrail", 30.0),
            "house_a_masjid_donation_kwh": house_a.get("masjid_donation_kwh", 0.0),
            "house_b_wallet_pkr": house_b.get("wallet_pkr", 0.0),
            "house_b_saved_vs_grid_pkr": house_b.get("saved_vs_grid_pkr", 0.0),
            "house_b_max_buy_price_pkr": house_b.get("max_buy_price_pkr", 45.0),
            "masjid_total_donated_kwh": masjid.get("total_donated_kwh", 0.0),
            "total_kwh_traded": metrics.get("total_kwh_traded", 0.0),
            "society_transit_revenue_pkr": metrics.get("society_transit_revenue_pkr", 0.0),
            "co2_saved_kg": metrics.get("co2_saved_kg", 0.0),
            "last_trade_kwh": active_trade.get("kwh", 0.0),
        }

    def trigger_scenario_action(scenario: str) -> Dict[str, Any]:
        nonlocal tool_invoked
        tool_invoked = True
        norm = _normalize_scenario_name(scenario)
        if norm is None:
            return {"status": "error", "message": f"Unsupported scenario '{scenario}'."}

        st = firebase_mgr.get_state()
        if orchestrator is not None:
            updated_state, _ = orchestrator.run_scenario(st, norm)
            firebase_mgr.update_state(updated_state)
            active_now = updated_state.get("grid", {}).get("active_scenario", "NONE")
            grid_status = updated_state.get("grid", {}).get("status", "NORMAL")
        else:
            st["grid"]["active_scenario"] = "NONE" if norm == "CLEAR" else norm
            if norm == "CLEAR":
                st["grid"]["status"] = "NORMAL"
                st["grid"]["kunda_alert"] = {
                    "detected": False,
                    "leak_kw": 0.0,
                    "isolated_node": None,
                    "explanation": "",
                }
            firebase_mgr.update_state({"grid": st["grid"]})
            active_now = st["grid"]["active_scenario"]
            grid_status = st["grid"]["status"]

        actions_executed.append(f"SCENARIO_{norm}")
        updated_guardrails["active_scenario"] = active_now
        return {
            "status": "applied",
            "requested_scenario": norm,
            "active_scenario": active_now,
            "grid_status": grid_status,
        }

    tool_registry: Dict[str, Callable[..., Any]] = {
        "update_prosumer_guardrails": update_prosumer_guardrails,
        "update_consumer_guardrails": update_consumer_guardrails,
        "get_live_status_summary": get_live_status_summary,
        "trigger_scenario_action": trigger_scenario_action,
    }

    compact_context = json.dumps(
        {
            "user_command": transcript,
            "sim_time": sim_time,
            "house_a": {
                "battery_pct": initial_state["houses"]["house_a"].get("battery_pct"),
                "min_battery_guardrail": initial_state["houses"]["house_a"].get("min_battery_guardrail"),
                "masjid_donation_kwh": initial_state["houses"]["house_a"].get("masjid_donation_kwh"),
                "wallet_pkr": initial_state["houses"]["house_a"].get("wallet_pkr"),
            },
            "house_b": {
                "max_buy_price_pkr": initial_state["houses"]["house_b"].get("max_buy_price_pkr"),
                "saved_vs_grid_pkr": initial_state["houses"]["house_b"].get("saved_vs_grid_pkr"),
                "wallet_pkr": initial_state["houses"]["house_b"].get("wallet_pkr"),
            },
            "total_kwh_traded": initial_state["society_metrics"].get("total_kwh_traded"),
            "masjid_donated_kwh": initial_state["houses"]["masjid"].get("total_donated_kwh"),
            "active_scenario": initial_state["grid"].get("active_scenario"),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    )

    llm_result = llm_client.run_tool_loop(
        system_prompt=VOICE_AGENT_SYSTEM_PROMPT,
        user_prompt=compact_context,
        tools=VOICE_TOOLS,
        tool_registry=tool_registry,
        model=llm_client.primary_model,
        max_rounds=2,
        max_tokens=420,
        temperature=0.15,
    )

    # Guard against partial/missed tool execution or offline/mock fallback
    regex_intents = _extract_regex_intents(transcript)
    needs_fallback = llm_result is None or (not tool_invoked)

    # Also enforce any explicit regex-detected numeric guardrail if LLM missed one of two targets
    if not needs_fallback:
        if (
            regex_intents["min_battery_guardrail"] is not None
            and "min_battery_guardrail" not in updated_guardrails
        ):
            update_prosumer_guardrails(min_battery_guardrail=regex_intents["min_battery_guardrail"])
        if (
            regex_intents["masjid_donation_kwh"] is not None
            and "masjid_donation_kwh" not in updated_guardrails
        ):
            update_prosumer_guardrails(masjid_donation_kwh=regex_intents["masjid_donation_kwh"])
        if (
            regex_intents["max_buy_price_pkr"] is not None
            and "max_buy_price_pkr" not in updated_guardrails
        ):
            update_consumer_guardrails(max_buy_price_pkr=regex_intents["max_buy_price_pkr"])

    if needs_fallback:
        # Execute deterministic regex fallback tools
        if (
            regex_intents["min_battery_guardrail"] is not None
            or regex_intents["masjid_donation_kwh"] is not None
        ):
            update_prosumer_guardrails(
                min_battery_guardrail=regex_intents["min_battery_guardrail"],
                masjid_donation_kwh=regex_intents["masjid_donation_kwh"],
            )
        if regex_intents["max_buy_price_pkr"] is not None:
            update_consumer_guardrails(max_buy_price_pkr=regex_intents["max_buy_price_pkr"])
        if regex_intents["scenario"] is not None:
            trigger_scenario_action(regex_intents["scenario"])
        if regex_intents["status_query"] or not actions_executed:
            summary_data = get_live_status_summary()
        else:
            summary_data = None

        reply_language = "ur" if prefer_urdu else "en"
        reply, speech_text = _build_fallback_reply_pair(
            prefer_urdu=prefer_urdu,
            updated_guardrails=updated_guardrails,
            summary_data=summary_data,
        )
        action_taken = _derive_action_name(actions_executed)
    else:
        action_taken = (
            str(llm_result.get("action_taken", "")).strip().upper()
            or _derive_action_name(actions_executed)
        )
        # Keep clean action names when multiple guardrails were set
        if not action_taken or action_taken in {"NONE", "UNKNOWN"}:
            action_taken = _derive_action_name(actions_executed)

        raw_lang = str(llm_result.get("reply_language", "")).strip().lower()
        if raw_lang in ("ur", "en"):
            reply_language = "ur" if (raw_lang == "ur" or prefer_urdu) else "en"
        else:
            reply_language = "ur" if prefer_urdu else "en"

        raw_reply = str(llm_result.get("reply", "")).strip()
        if _has_devanagari(raw_reply):
            raw_reply = _transliterate_devanagari_to_roman_urdu(raw_reply)
        raw_speech = str(llm_result.get("speech_text", "")).strip()
        raw_transcript_roman = str(llm_result.get("transcript_roman", "")).strip()
        if (
            had_non_latin_source
            and raw_transcript_roman
            and not _has_devanagari(raw_transcript_roman)
            and not _has_urdu_script(raw_transcript_roman)
        ):
            transcript = raw_transcript_roman

        need_fallback_pair = (
            not raw_reply
            or (reply_language == "ur" and not _has_urdu_script(raw_speech))
        )
        fb_reply = ""
        fb_speech = ""
        if need_fallback_pair:
            fb_summary = get_live_status_summary() if not updated_guardrails else None
            fb_reply, fb_speech = _build_fallback_reply_pair(
                prefer_urdu=(reply_language == "ur"),
                updated_guardrails=updated_guardrails,
                summary_data=fb_summary,
            )

        reply = raw_reply or fb_reply
        if reply_language == "ur":
            speech_text = raw_speech if _has_urdu_script(raw_speech) else fb_speech
        else:
            speech_text = raw_speech or reply

    # Step C: Optional Zero-Key Neural TTS synthesis (never blocks or crashes endpoint)
    if tts_enabled:
        tts_result = tts_service.synthesize_speech(speech_text, lang=reply_language)
        audio_base64 = tts_result.get("audio_base64")
        audio_mime_type = tts_result.get("audio_mime_type")
        tts_provider = tts_result.get("tts_provider")
    else:
        audio_base64 = None
        audio_mime_type = None
        tts_provider = "disabled"

    # Step D: Append exactly ONE VOICE_AGENT log and return CONTRACT.md response
    log_message = (
        f"Command: \"{transcript}\" -> {action_taken} | {reply}"
        if not updated_guardrails
        else f"Command: \"{transcript}\" -> {action_taken} {json.dumps(updated_guardrails)} | {reply}"
    )
    firebase_mgr.append_log(sim_time, "VOICE_AGENT", action_taken, log_message)

    response_model = VoiceCommandResponse(
        transcript=transcript,
        action_taken=action_taken,
        reply=reply,
        updated_guardrails=updated_guardrails,
        reply_language=reply_language,
        speech_text=speech_text,
        audio_base64=audio_base64,
        audio_mime_type=audio_mime_type,
        tts_provider=tts_provider,
    )
    return response_model.model_dump()


def _derive_action_name(actions: List[str]) -> str:
    mutation_actions = [a for a in actions if a != "STATUS_QUERY"]
    if not mutation_actions:
        return "STATUS_QUERY" if "STATUS_QUERY" in actions else "NOOP"
    unique_muts = list(dict.fromkeys(mutation_actions))
    if len(unique_muts) == 1:
        return unique_muts[0]
    if set(unique_muts).issubset({"SET_MIN_BATTERY_GUARDRAIL", "SET_MASJID_DONATION"}):
        return "UPDATE_PROSUMER_GUARDRAILS"
    return "UPDATE_GUARDRAILS"


_URDU_SCENARIO_LABELS: Dict[str, str] = {
    "NONE": "نارمل حالت",
    "CLEAR": "نارمل حالت",
    "CLOUD_DROP": "بادلوں کی کمی",
    "PEAK_SPIKE": "پیک لوڈ اضافہ",
    "KUNDA_THEFT": "کنڈا چوری الرٹ",
    "MASJID_MODE": "مسجد موڈ",
}


def _fmt_num(value: float) -> str:
    return f"{value:.0f}" if float(value).is_integer() else f"{value:.1f}"


def _build_fallback_reply_pair(
    prefer_urdu: bool,
    updated_guardrails: Dict[str, Any],
    summary_data: Optional[Dict[str, Any]],
) -> Tuple[str, str]:
    """Return (ui_reply, speech_text) where Urdu speech_text uses native Urdu script."""
    if updated_guardrails:
        parts_ur: List[str] = []
        parts_ur_script: List[str] = []
        parts_en: List[str] = []
        if "min_battery_guardrail" in updated_guardrails:
            v = float(updated_guardrails["min_battery_guardrail"])
            parts_ur.append(f"House 14-A ki battery reserve {v:.0f}% set kar di hai")
            parts_ur_script.append(f"ہاؤس 14 اے کی بیٹری ریزرو {v:.0f} فیصد پر سیٹ کر دی گئی ہے")
            parts_en.append(f"House 14-A minimum battery guardrail set to {v:.1f}%")
        if "masjid_donation_kwh" in updated_guardrails:
            v = float(updated_guardrails["masjid_donation_kwh"])
            parts_ur.append(f"Masjid donation {v:.1f} kWh set kar di hai")
            parts_ur_script.append(f"مسجد کے لیے {_fmt_num(v)} یونٹ عطیہ سیٹ کر دیا گیا ہے")
            parts_en.append(f"Sector C Jamia Masjid donation pledged at {v:.1f} kWh")
        if "max_buy_price_pkr" in updated_guardrails:
            v = float(updated_guardrails["max_buy_price_pkr"])
            parts_ur.append(f"Shop 4-B ka max buy price Rs. {v:.1f}/kWh set kar diya hai")
            parts_ur_script.append(
                f"شاپ 4 بی کی زیادہ سے زیادہ خریداری قیمت {_fmt_num(v)} روپے فی یونٹ سیٹ کر دی گئی ہے"
            )
            parts_en.append(f"Plaza Shop 4-B max buy price updated to Rs. {v:.1f}/kWh")
        if "active_scenario" in updated_guardrails:
            sc = str(updated_guardrails["active_scenario"])
            sc_ur = _URDU_SCENARIO_LABELS.get(sc.upper(), sc)
            parts_ur.append(f"grid scenario '{sc}' par update kar diya hai")
            parts_ur_script.append(f"گرڈ منظرنامہ {sc_ur} پر اپڈیٹ کر دیا گیا ہے")
            parts_en.append(f"microgrid scenario updated to '{sc}'")

        if prefer_urdu:
            ui_reply = "Ji bilkul, " + " aur ".join(parts_ur) + "."
            ur_speech = "جی بالکل، " + " اور ".join(parts_ur_script) + "۔"
            return ui_reply, ur_speech
        en_reply = "Done: " + "; ".join(parts_en) + "."
        return en_reply, en_reply

    if summary_data:
        traded = float(summary_data.get("total_kwh_traded", 0.0))
        saved = float(summary_data.get("house_b_saved_vs_grid_pkr", 0.0))
        masjid = float(summary_data.get("masjid_total_donated_kwh", 0.0))
        status = summary_data.get("grid_status", "NORMAL")
        if prefer_urdu:
            ui_reply = (
                f"Abhi tak {traded:.2f} kWh bijli P2P trade hui hai, Shop 4-B ne Rs. {saved:,.0f} "
                f"bachaye hain aur Masjid ko {masjid:.2f} kWh donate hua hai (grid status: {status})."
            )
            ur_speech = (
                f"ابھی تک {traded:.1f} یونٹ بجلی پی ٹو پی ٹریڈ ہوئی ہے، شاپ 4 بی نے {saved:.0f} روپے "
                f"بچائے ہیں اور مسجد کو {masjid:.1f} یونٹ عطیہ ہوئے ہیں۔"
            )
            return ui_reply, ur_speech
        en_reply = (
            f"So far {traded:.2f} kWh has been traded P2P, Shop 4-B saved Rs. {saved:,.0f} vs grid, "
            f"and {masjid:.2f} kWh was donated to the Masjid (grid status: {status})."
        )
        return en_reply, en_reply

    if prefer_urdu:
        return (
            "Command samajh aayi, lekin koi guardrail tabdeel nahi hua.",
            "کمانڈ سمجھ آ گئی ہے، لیکن کسی گارڈ ریل میں تبدیلی کی ضرورت نہیں تھی۔",
        )
    en_noop = "Command received; no guardrail changes were needed."
    return en_noop, en_noop


def _build_fallback_reply(
    prefer_urdu: bool,
    updated_guardrails: Dict[str, Any],
    summary_data: Optional[Dict[str, Any]],
) -> str:
    ui_reply, _ = _build_fallback_reply_pair(prefer_urdu, updated_guardrails, summary_data)
    return ui_reply
