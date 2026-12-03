"""Comprehensive verification suite for Echo-Grid Backend Milestone 3.

Covers:
1. Sample Bill Generation & Live VLM Scan (`POST /api/agent/bill-scan` with sample_id & file upload)
2. Urdu / Roman Urdu & English Voice Agent Tool-Calling (`POST /api/agent/voice-command`)
3. Multipart Audio Upload Smoke Test (in-memory WAV via Python `wave`, never HTTP 500)
4. Rate-Limit Backoff Mock Tests (Vision 429 exponential backoff + Pillow resize +
   2048 image token TPM accounting, and Whisper 429 backoff + turbo -> large-v3 failover)
"""

from __future__ import annotations

import io
import json
import math
import struct
import sys
import wave
from pathlib import Path
from types import SimpleNamespace
from typing import Any, List

import httpx
from groq import RateLimitError
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from firebase_manager import firebase_manager  # noqa: E402
from llm_client import (  # noqa: E402
    DEFAULT_VISION_MODEL,
    DEFAULT_WHISPER_FALLBACK_MODEL,
    DEFAULT_WHISPER_MODEL,
    GroqLLMClient,
    VISION_IMAGE_TOKEN_COST,
    llm_client,
    optimize_image_for_vision,
)
from main import app  # noqa: E402
from samples import SAMPLE_ASSETS_DIR, get_sample_bill  # noqa: E402


def _make_rate_limit_error(retry_after: str, url: str) -> RateLimitError:
    req = httpx.Request("POST", url)
    resp = httpx.Response(429, headers={"retry-after": retry_after}, request=req)
    return RateLimitError("Rate limit exceeded", response=resp, body={"error": "rate_limit"})


def _make_wav_bytes(duration_sec: float = 1.0, sample_rate: int = 16000, freq_hz: float = 0.0) -> bytes:
    """Generate a valid 16-bit mono PCM WAV in memory."""
    num_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            if freq_hz > 0.0:
                val = int(1200 * math.sin(2.0 * math.pi * freq_hz * i / sample_rate))
            else:
                val = 0
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


# ---------------------------------------------------------------------------
# TEST 1: Rate-Limit Backoff & Whisper Failover Unit Mocks + Image Optimizer
# ---------------------------------------------------------------------------


def test_vision_and_whisper_429_backoff_mocks() -> None:
    # 1A: Image Guard & Optimization (>1600px resized to JPEG <= 1600px)
    large_img = Image.new("RGB", (2400, 1800), (240, 245, 250))
    raw_buf = io.BytesIO()
    large_img.save(raw_buf, format="PNG")
    opt_bytes, opt_mime = optimize_image_for_vision(raw_buf.getvalue(), "image/png")
    assert opt_mime == "image/jpeg", f"Expected JPEG re-encode for >1600px image, got {opt_mime}"
    with Image.open(io.BytesIO(opt_bytes)) as checked:
        assert max(checked.size) <= 1600, f"Expected resized <= 1600px, got {checked.size}"

    # 1B: analyze_image_json 429 exponential backoff + 2048 image token TPM accounting
    vision_sleeps: List[float] = []
    vision_attempts = [0]

    class FakeVisionCompletions:
        def create(self, **kwargs: Any) -> Any:
            vision_attempts[0] += 1
            assert kwargs["model"] == DEFAULT_VISION_MODEL
            assert kwargs.get("response_format") == {"type": "json_object"}
            if vision_attempts[0] <= 2:
                raise _make_rate_limit_error("0.2", "https://api.groq.com/openai/v1/chat/completions")
            msg = SimpleNamespace(
                content=json.dumps(
                    {
                        "provider": "PESCO",
                        "consumer_name": "Zain Ahmed",
                        "role": "PROSUMER",
                        "monthly_units_kwh": 420.0,
                        "exported_solar_kwh": 750.0,
                        "peak_tariff_pkr": 65.0,
                        "current_monthly_bill_pkr": 13530.0,
                    }
                )
            )
            usage = SimpleNamespace(
                prompt_tokens=VISION_IMAGE_TOKEN_COST + 120,
                completion_tokens=95,
                total_tokens=VISION_IMAGE_TOKEN_COST + 215,
                prompt_tokens_details=SimpleNamespace(cached_tokens=0),
            )
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)

    # 1C: transcribe_audio 429 exponential backoff + whisper-large-v3-turbo -> whisper-large-v3 failover
    whisper_sleeps: List[float] = []
    whisper_models_called: List[str] = []

    class FakeTranscriptions:
        def create(self, **kwargs: Any) -> Any:
            model = kwargs["model"]
            whisper_models_called.append(model)
            if model == DEFAULT_WHISPER_MODEL:
                raise _make_rate_limit_error("0.15", "https://api.groq.com/openai/v1/audio/transcriptions")
            if model == DEFAULT_WHISPER_FALLBACK_MODEL:
                return SimpleNamespace(text="  Meri battery 40 percent kar do  ")
            raise AssertionError(f"Unexpected Whisper model: {model}")

    fake_sdk = SimpleNamespace(
        chat=SimpleNamespace(completions=FakeVisionCompletions()),
        audio=SimpleNamespace(transcriptions=FakeTranscriptions()),
    )

    vision_client = GroqLLMClient(
        api_key="test-key-vision",
        use_mock_agents=False,
        base_delay=0.5,
        max_retries=3,
        max_delay=6.0,
        groq_client=fake_sdk,
        sleep_fn=lambda s: vision_sleeps.append(round(s, 3)),
    )

    pesco_bytes, pesco_mime, _ = get_sample_bill("pesco_1")
    vision_out = vision_client.analyze_image_json(
        image_bytes=pesco_bytes,
        mime_type=pesco_mime,
        system_prompt="Extract bill JSON",
        user_prompt="Read bill",
    )
    assert vision_out is not None and vision_out["provider"] == "PESCO"
    assert vision_attempts[0] == 3, f"Expected 3 vision attempts (2x 429 + 1 success), got {vision_attempts[0]}"
    assert len(vision_sleeps) == 2 and vision_sleeps[1] > vision_sleeps[0], f"Expected exponential backoff: {vision_sleeps}"
    window_usage = vision_client.rate_limiter.get_window_usage(DEFAULT_VISION_MODEL)
    assert window_usage["window_tpm"] >= VISION_IMAGE_TOKEN_COST, (
        f"Expected >= {VISION_IMAGE_TOKEN_COST} TPM recorded for vision image, got {window_usage}"
    )

    whisper_client = GroqLLMClient(
        api_key="test-key-whisper",
        use_mock_agents=False,
        base_delay=0.4,
        max_retries=2,
        max_delay=6.0,
        groq_client=fake_sdk,
        sleep_fn=lambda s: whisper_sleeps.append(round(s, 3)),
    )
    transcript = whisper_client.transcribe_audio(_make_wav_bytes(0.5), filename="sample.wav")
    assert transcript == "Meri battery 40 percent kar do", f"Unexpected transcript: {transcript!r}"
    assert whisper_models_called == [
        DEFAULT_WHISPER_MODEL,
        DEFAULT_WHISPER_MODEL,
        DEFAULT_WHISPER_FALLBACK_MODEL,
    ], f"Expected turbo x2 -> large-v3 failover, got {whisper_models_called}"
    assert len(whisper_sleeps) == 1 and whisper_sleeps[0] >= 0.4
    w_metrics = whisper_client.get_metrics()
    assert w_metrics["retries"] == 1
    assert w_metrics["failovers"] == 1
    assert w_metrics["last_model_used"] == DEFAULT_WHISPER_FALLBACK_MODEL

    print(
        f"[Test 4 OK] Vision 429 backoff sleeps={vision_sleeps}s (TPM={window_usage['window_tpm']}) & "
        f"Whisper failover {DEFAULT_WHISPER_MODEL} -> {DEFAULT_WHISPER_FALLBACK_MODEL} passed."
    )


# ---------------------------------------------------------------------------
# TEST 2: Sample Bill Generation & Live VLM Scan Endpoint
# ---------------------------------------------------------------------------


def test_bill_scan_endpoints() -> None:
    client = TestClient(app)

    # Reset simulation state cleanly first
    reset_resp = client.post("/api/sim/reset", json={})
    assert reset_resp.status_code == 200, reset_resp.text

    # 2A: Sample PESCO bill via sample_id="pesco_1"
    resp_pesco = client.post("/api/agent/bill-scan", data={"sample_id": "pesco_1"})
    assert resp_pesco.status_code == 200, resp_pesco.text
    pesco_data = resp_pesco.json()

    # Check cached sample PNG was generated
    assert (SAMPLE_ASSETS_DIR / "pesco_1.png").is_file()

    # Check CONTRACT.md required fields
    required_contract_keys = {
        "utility_provider",
        "billing_month",
        "peak_units_kwh",
        "off_peak_units_kwh",
        "exported_solar_kwh",
        "total_bill_pkr",
        "effective_tariff_pkr",
        "net_billing_loss_pkr",
        "estimated_echogrid_monthly_savings_pkr",
        "recommended_guardrails",
        "summary",
    }
    assert required_contract_keys.issubset(pesco_data.keys())
    assert pesco_data["role"] == "PROSUMER", f"Expected PROSUMER, got {pesco_data}"
    assert pesco_data["utility_provider"] == "PESCO"
    assert pesco_data["exported_solar_kwh"] == 750.0
    assert pesco_data["current_net_billing_income_pkr"] == 8250.0
    assert pesco_data["echogrid_projected_income_pkr"] == 22875.0
    assert pesco_data["monthly_net_gain_pkr"] == 14625.0
    assert pesco_data["estimated_echogrid_monthly_savings_pkr"] == 14625.0

    state_after_pesco = firebase_manager.get_state()
    expected_batt_guardrail = pesco_data["recommended_guardrails"]["min_battery_guardrail"]
    assert state_after_pesco["houses"]["house_a"]["min_battery_guardrail"] == expected_batt_guardrail
    assert expected_batt_guardrail in {30.0, 35.0}
    bill_logs = [
        log for log in state_after_pesco["logs"].values()
        if log.get("agent") == "BILL_AUDITOR" and log.get("action") == "AUTO_CONFIGURE"
    ]
    assert len(bill_logs) == 1, f"Expected exactly 1 BILL_AUDITOR log, got {len(bill_logs)}"

    print(
        f"[Test 1A OK] PESCO sample_id='pesco_1' (source={pesco_data['analysis_source']}) -> "
        f"role={pesco_data['role']}, net-billing Rs {pesco_data['current_net_billing_income_pkr']:,.0f} vs "
        f"Echo-Grid Rs {pesco_data['echogrid_projected_income_pkr']:,.0f} (+Rs {pesco_data['monthly_net_gain_pkr']:,.0f}/mo), "
        f"house_a.min_battery_guardrail={expected_batt_guardrail}%"
    )

    # 2B: Uploaded LESCO PNG bytes via files={"file": ...}
    lesco_bytes, lesco_mime, _ = get_sample_bill("lesco_1")
    assert (SAMPLE_ASSETS_DIR / "lesco_1.png").is_file()
    resp_lesco = client.post(
        "/api/agent/bill-scan",
        files={"file": ("lesco_bill.png", lesco_bytes, lesco_mime)},
    )
    assert resp_lesco.status_code == 200, resp_lesco.text
    lesco_data = resp_lesco.json()

    assert lesco_data["role"] == "CONSUMER", f"Expected CONSUMER, got {lesco_data}"
    assert lesco_data["utility_provider"] == "LESCO"
    assert lesco_data["exported_solar_kwh"] == 0.0
    assert lesco_data["current_grid_cost_pkr"] == 48750.0
    assert lesco_data["echogrid_projected_cost_pkr"] == 30000.0
    assert lesco_data["monthly_net_gain_pkr"] == 18750.0
    assert lesco_data["estimated_echogrid_monthly_savings_pkr"] == 18750.0

    state_after_lesco = firebase_manager.get_state()
    assert state_after_lesco["houses"]["house_b"]["max_buy_price_pkr"] == 42.0

    # 2C: Invalid input guard -> clean HTTP 400
    bad_resp = client.post(
        "/api/agent/bill-scan",
        files={"file": ("bad.txt", b"not an image", "text/plain")},
    )
    assert bad_resp.status_code == 400, f"Expected 400 for invalid MIME, got {bad_resp.status_code}"

    print(
        f"[Test 1B OK] LESCO uploaded PNG (source={lesco_data['analysis_source']}) -> "
        f"role={lesco_data['role']}, grid Rs {lesco_data['current_grid_cost_pkr']:,.0f} vs "
        f"Echo-Grid Rs {lesco_data['echogrid_projected_cost_pkr']:,.0f} (saves Rs {lesco_data['monthly_net_gain_pkr']:,.0f}/mo), "
        f"house_b.max_buy_price_pkr=42.0"
    )


# ---------------------------------------------------------------------------
# TEST 3: Urdu & English Voice Agent Tool-Calling + Audio Upload Smoke Test
# ---------------------------------------------------------------------------


def test_voice_command_endpoints() -> None:
    client = TestClient(app)

    # Reset cleanly so default guardrails are 30.0 / 0.0 / 45.0
    assert client.post("/api/sim/reset", json={}).status_code == 200

    # 3A: Roman Urdu dual-guardrail command
    urdu_cmd = "Meri battery 40 percent se neeche na jaye aur aaj 3 baje 2 unit masjid ko donate kar dena"
    resp_urdu = client.post("/api/agent/voice-command", data={"text": urdu_cmd})
    assert resp_urdu.status_code == 200, resp_urdu.text
    urdu_data = resp_urdu.json()
    assert urdu_data["transcript"] == urdu_cmd
    assert isinstance(urdu_data["reply"], str) and len(urdu_data["reply"].strip()) > 0
    assert isinstance(urdu_data["updated_guardrails"], dict)

    st1 = firebase_manager.get_state()
    assert st1["houses"]["house_a"]["min_battery_guardrail"] == 40.0, (
        f"Expected house_a.min_battery_guardrail=40.0, got {st1['houses']['house_a']}"
    )
    assert st1["houses"]["house_a"]["masjid_donation_kwh"] == 2.0, (
        f"Expected house_a.masjid_donation_kwh=2.0, got {st1['houses']['house_a']}"
    )
    print(
        f"[Test 2A OK] Roman Urdu command -> action={urdu_data['action_taken']}, "
        f"house_a.min_battery_guardrail=40.0, masjid_donation_kwh=2.0 | reply={urdu_data['reply']!r}"
    )

    # 3B: English Consumer max buy price command
    eng_cmd = "Set my shop max buy price to 42 rupees"
    resp_eng = client.post("/api/agent/voice-command", data={"text": eng_cmd})
    assert resp_eng.status_code == 200, resp_eng.text
    eng_data = resp_eng.json()
    assert eng_data["transcript"] == eng_cmd
    assert len(eng_data["reply"].strip()) > 0

    st2 = firebase_manager.get_state()
    assert st2["houses"]["house_b"]["max_buy_price_pkr"] == 42.0, (
        f"Expected house_b.max_buy_price_pkr=42.0, got {st2['houses']['house_b']}"
    )
    print(
        f"[Test 2B OK] English command -> action={eng_data['action_taken']}, "
        f"house_b.max_buy_price_pkr=42.0 | reply={eng_data['reply']!r}"
    )

    # 3C: Roman Urdu live status query (must NOT corrupt existing guardrails)
    status_cmd = "Aaj kitni bijli trade hui hai?"
    resp_status = client.post("/api/agent/voice-command", data={"text": status_cmd})
    assert resp_status.status_code == 200, resp_status.text
    status_data = resp_status.json()
    assert status_data["transcript"] == status_cmd
    assert len(status_data["reply"].strip()) > 0

    st3 = firebase_manager.get_state()
    assert st3["houses"]["house_a"]["min_battery_guardrail"] == 40.0
    assert st3["houses"]["house_a"]["masjid_donation_kwh"] == 2.0
    assert st3["houses"]["house_b"]["max_buy_price_pkr"] == 42.0

    voice_logs = [
        log for log in st3["logs"].values()
        if log.get("agent") == "VOICE_AGENT"
    ]
    assert len(voice_logs) == 3, f"Expected 3 VOICE_AGENT logs, got {len(voice_logs)}"
    print(
        f"[Test 2C OK] Status query -> action={status_data['action_taken']}, guardrails intact | "
        f"reply={status_data['reply']!r}"
    )

    # 3D: Multipart Audio Upload Smoke Test (1-second silent WAV -> HTTP 200 or 400, NEVER 500)
    wav_bytes = _make_wav_bytes(duration_sec=1.0, sample_rate=16000, freq_hz=0.0)
    resp_wav = client.post(
        "/api/agent/voice-command",
        files={"audio": ("test.wav", wav_bytes, "audio/wav")},
    )
    assert resp_wav.status_code in {200, 400}, (
        f"Audio upload must return 200 or clean 400 (never 500), got {resp_wav.status_code}: {resp_wav.text}"
    )
    print(
        f"[Test 3 OK] Multipart WAV smoke test -> HTTP {resp_wav.status_code} "
        f"({resp_wav.json()})"
    )

    # 3E: Verify GET /health remains clean and reports llm_metrics
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    health = health_resp.json()
    assert health["status"] == "ok" and health["service"] == "echogrid-api"
    assert "vision_model" in health["llm_metrics"]
    assert "whisper_model" in health["llm_metrics"]


if __name__ == "__main__":
    test_vision_and_whisper_429_backoff_mocks()
    test_bill_scan_endpoints()
    test_voice_command_endpoints()

    print("\n--- Final Groq LLM Client Metrics ---")
    print(json.dumps(llm_client.get_metrics(), indent=2))
    print("\nALL MILESTONE 3 VERIFICATIONS PASSED.")
