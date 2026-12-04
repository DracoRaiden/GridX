"""Zero-Key Neural Text-to-Speech Service for Echo-Grid (Urdu & English).

Synthesizes short, clear male spoken replies using:
1. Primary: Microsoft Edge Neural TTS (`edge-tts`)
   - Urdu (`lang="ur"`): `ur-IN-SalmanNeural` (clear male Urdu; fallback `ur-PK-AsadNeural`)
   - English (`lang="en"`): `en-US-GuyNeural` (clear male English; fallback `en-US-AndrewNeural`)
2. Fallback: Google Translate TTS (`gTTS`)
3. Graceful degradation: returns `tts_provider="browser-fallback"` (never raises)
   if `ENABLE_TTS=false` or both providers fail/time out.

Thread-safe, event-loop-safe (safe to call from sync or async contexts),
capped at 4.5s per provider attempt, and backed by an in-memory 32-entry LRU cache.
"""

from __future__ import annotations

import asyncio
import base64
from collections import OrderedDict
import io
import logging
import os
import re
import threading
from typing import Any, Callable, Dict, Optional, Tuple

try:
    import edge_tts  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover - optional runtime guard
    edge_tts = None  # type: ignore[assignment]

try:
    from gtts import gTTS  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover - optional runtime guard
    gTTS = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

EDGE_TTS_VOICES: Dict[str, str] = {
    "ur": "ur-IN-SalmanNeural",
    "en": "en-US-GuyNeural",
}

EDGE_TTS_VOICE_FALLBACKS: Dict[str, Tuple[str, ...]] = {
    "ur": ("ur-IN-SalmanNeural", "ur-PK-AsadNeural"),
    "en": ("en-US-GuyNeural", "en-US-AndrewNeural"),
}

AUDIO_MIME_TYPE: str = "audio/mpeg"
EDGE_TTS_TIMEOUT_SEC: float = 4.5
GTTS_TIMEOUT_SEC: float = 4.5
MAX_TTS_CHARS: int = 360
MAX_CACHE_ENTRIES: int = 32
MIN_VALID_MP3_BYTES: int = 128

_cache_lock = threading.Lock()
_lru_cache: "OrderedDict[Tuple[str, str], Dict[str, Optional[str]]]" = OrderedDict()
_cache_stats: Dict[str, int] = {"hits": 0, "misses": 0}


# ---------------------------------------------------------------------------
# Configuration & Helpers
# ---------------------------------------------------------------------------


def is_tts_enabled() -> bool:
    """Return True unless ENABLE_TTS is explicitly set to 'false'."""
    return os.getenv("ENABLE_TTS", "true").strip().lower() != "false"


def normalize_lang(lang: Optional[str]) -> str:
    """Normalize language code to 'ur' or 'en'."""
    code = (lang or "en").strip().lower()
    if code.startswith("ur"):
        return "ur"
    return "en"


def trim_speech_text(text: str, max_chars: int = MAX_TTS_CHARS) -> str:
    """Normalize whitespace and trim text at a clean sentence or word boundary."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned or len(cleaned) <= max_chars:
        return cleaned

    window = cleaned[:max_chars]
    # Prefer sentence boundary (English or Urdu punctuation)
    sentence_end = -1
    for punct in (".", "!", "?", "۔", "؟"):
        idx = window.rfind(punct)
        if idx > sentence_end:
            sentence_end = idx

    if sentence_end >= 40:
        return window[: sentence_end + 1].strip()

    # Fallback to last word boundary
    space_idx = window.rfind(" ")
    if space_idx >= 40:
        return window[:space_idx].strip()

    return window.strip()


def clear_tts_cache() -> None:
    """Clear the in-memory LRU audio cache and reset stats (useful for tests)."""
    with _cache_lock:
        _lru_cache.clear()
        _cache_stats["hits"] = 0
        _cache_stats["misses"] = 0


def get_tts_cache_stats() -> Dict[str, int]:
    """Return a snapshot of LRU cache metrics."""
    with _cache_lock:
        return {
            "hits": _cache_stats["hits"],
            "misses": _cache_stats["misses"],
            "size": len(_lru_cache),
            "max_size": MAX_CACHE_ENTRIES,
        }


def _run_with_thread_timeout(
    fn: Callable[[], bytes],
    timeout_sec: float,
    provider_label: str,
) -> Optional[bytes]:
    """Execute a blocking or event-loop-isolated synthesis callable under a strict wall-clock cap."""
    result_box: Dict[str, Any] = {"audio": None, "error": None}

    def _worker() -> None:
        try:
            result_box["audio"] = fn()
        except BaseException as exc:  # pragma: no cover - defensive worker guard
            result_box["error"] = exc

    worker = threading.Thread(
        target=_worker,
        name=f"echogrid-tts-{provider_label}",
        daemon=True,
    )
    worker.start()
    worker.join(timeout=timeout_sec)

    if worker.is_alive():
        logger.warning("TTS provider '%s' timed out after %.1fs", provider_label, timeout_sec)
        return None

    if result_box["error"] is not None:
        err = result_box["error"]
        logger.warning(
            "TTS provider '%s' failed (%s): %s",
            provider_label,
            type(err).__name__,
            err,
        )
        return None

    audio = result_box["audio"]
    if isinstance(audio, (bytes, bytearray)) and len(audio) >= MIN_VALID_MP3_BYTES:
        return bytes(audio)

    logger.warning(
        "TTS provider '%s' returned empty/undersized audio (%s bytes)",
        provider_label,
        len(audio) if isinstance(audio, (bytes, bytearray)) else 0,
    )
    return None


# ---------------------------------------------------------------------------
# Provider Synthesis Functions
# ---------------------------------------------------------------------------


async def _edge_tts_stream_bytes(text: str, voice: str) -> bytes:
    if edge_tts is None:
        raise RuntimeError("edge-tts package is not installed")
    communicator = edge_tts.Communicate(text=text, voice=voice, rate="+0%", pitch="+0Hz")
    chunks: list[bytes] = []
    async for chunk in communicator.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def _synthesize_edge_tts(text: str, lang: str, timeout_sec: float = EDGE_TTS_TIMEOUT_SEC) -> Optional[bytes]:
    """Run edge-tts safely inside an isolated thread + fresh asyncio event loop."""
    if edge_tts is None:
        return None
    voices = EDGE_TTS_VOICE_FALLBACKS.get(lang, (EDGE_TTS_VOICES.get(lang, EDGE_TTS_VOICES["en"]),))

    def _run_loop() -> bytes:
        async def _try_voices() -> bytes:
            last_error: Optional[Exception] = None
            for voice in voices:
                try:
                    audio = await _edge_tts_stream_bytes(text, voice)
                    if len(audio) >= MIN_VALID_MP3_BYTES:
                        return audio
                except Exception as exc:
                    last_error = exc
                    logger.debug("edge-tts voice '%s' failed (%s): %s", voice, type(exc).__name__, exc)
            if last_error is not None:
                raise last_error
            return b""

        return asyncio.run(
            asyncio.wait_for(
                _try_voices(),
                timeout=max(0.5, timeout_sec - 0.15),
            )
        )

    return _run_with_thread_timeout(_run_loop, timeout_sec=timeout_sec, provider_label="edge-tts")


def _synthesize_gtts(text: str, lang: str, timeout_sec: float = GTTS_TIMEOUT_SEC) -> Optional[bytes]:
    """Run gTTS into an in-memory BytesIO buffer under a strict wall-clock timeout."""
    if gTTS is None:
        return None

    def _run_sync() -> bytes:
        buf = io.BytesIO()
        tts = gTTS(text=text, lang=lang, slow=False)
        tts.write_to_fp(buf)
        return buf.getvalue()

    return _run_with_thread_timeout(_run_sync, timeout_sec=timeout_sec, provider_label="gtts")


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def synthesize_speech(text: str, lang: str = "en") -> Dict[str, Optional[str]]:
    """Synthesize spoken MP3 audio (Base64) for Urdu ('ur') or English ('en').

    Always returns a dict with keys:
      - `audio_base64`: Base64-encoded MP3 string or None
      - `audio_mime_type`: `"audio/mpeg"` or None
      - `tts_provider`: `"edge-tts" | "gtts" | "browser-fallback" | "disabled"`

    Never raises exceptions into callers.
    """
    fallback_response: Dict[str, Optional[str]] = {
        "audio_base64": None,
        "audio_mime_type": None,
        "tts_provider": "browser-fallback",
    }

    try:
        if not is_tts_enabled():
            return fallback_response

        norm_lang = normalize_lang(lang)
        trimmed = trim_speech_text(text)
        if not trimmed:
            return fallback_response

        cache_key = (norm_lang, trimmed)
        with _cache_lock:
            cached = _lru_cache.get(cache_key)
            if cached is not None:
                _lru_cache.move_to_end(cache_key)
                _cache_stats["hits"] += 1
                return dict(cached)
            _cache_stats["misses"] += 1

        # 1. Primary: edge-tts neural voice
        audio_bytes = _synthesize_edge_tts(trimmed, norm_lang, timeout_sec=EDGE_TTS_TIMEOUT_SEC)
        provider: Optional[str] = "edge-tts" if audio_bytes else None

        # 2. Secondary fallback: gTTS
        if audio_bytes is None:
            audio_bytes = _synthesize_gtts(trimmed, norm_lang, timeout_sec=GTTS_TIMEOUT_SEC)
            provider = "gtts" if audio_bytes else None

        if audio_bytes is None or provider is None:
            return fallback_response

        encoded = base64.b64encode(audio_bytes).decode("ascii")
        result: Dict[str, Optional[str]] = {
            "audio_base64": encoded,
            "audio_mime_type": AUDIO_MIME_TYPE,
            "tts_provider": provider,
        }

        with _cache_lock:
            _lru_cache[cache_key] = dict(result)
            _lru_cache.move_to_end(cache_key)
            while len(_lru_cache) > MAX_CACHE_ENTRIES:
                _lru_cache.popitem(last=False)

        return result
    except Exception as exc:  # pragma: no cover - absolute crash protection
        logger.warning("Unexpected TTS synthesis error (%s): %s", type(exc).__name__, exc)
        return fallback_response
