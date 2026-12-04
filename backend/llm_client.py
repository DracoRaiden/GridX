"""Thread-safe Groq LLM client with per-model sliding-window rate limiting,
exponential backoff with jitter, multi-model failover, and structured tool calling.

Uses ONLY active Groq free-tier models:
- openai/gpt-oss-20b  (primary fast tool-calling agent)
- openai/gpt-oss-120b (high-reasoning Grid Guardian)
- qwen/qwen3.8-27b    (resilient fallback model)
"""

from __future__ import annotations

from collections import deque
import base64
import inspect
import io
import json
import logging
import os
import random
import re
import threading
import time
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

from groq import APIConnectionError, APIStatusError, Groq, RateLimitError
from PIL import Image, ImageOps, UnidentifiedImageError

logger = logging.getLogger(__name__)

# Active Groq free-tier models ONLY
DEFAULT_PRIMARY_MODEL: str = "openai/gpt-oss-20b"
DEFAULT_GUARDIAN_MODEL: str = "openai/gpt-oss-120b"
DEFAULT_FALLBACK_MODEL: str = "qwen/qwen3.8-27b"
DEFAULT_VISION_MODEL: str = "qwen/qwen3.8-27b"
DEFAULT_WHISPER_MODEL: str = "whisper-large-v3-turbo"
DEFAULT_WHISPER_FALLBACK_MODEL: str = "whisper-large-v3"

VISION_IMAGE_TOKEN_COST: int = 2048
VISION_MAX_DIMENSION_PX: int = 1600
VISION_MAX_BYTES: int = 3 * 1024 * 1024
WHISPER_DOMAIN_PROMPT: str = (
    "Meri battery 40 percent se neeche na jaye. "
    "Aaj 3 baje 2 unit masjid ko donate kar do. "
    "Shop ka max buy price 42 rupees rakho. "
    "Aaj kitni bijli trade hui hai? "
    "Set battery reserve to 40 percent. Echo-Grid solar WAPDA PESCO LESCO."
)
ALLOWED_WHISPER_AUDIO_EXTENSIONS = frozenset(
    {".flac", ".mp3", ".mp4", ".mpeg", ".mpga", ".m4a", ".ogg", ".wav", ".webm"}
)
_AUDIO_MIME_TO_EXT: Dict[str, str] = {
    "audio/webm": ".webm",
    "audio/mp4": ".mp4",
    "audio/x-m4a": ".mp4",
    "audio/m4a": ".m4a",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/wave": ".wav",
    "audio/x-wav": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/mpga": ".mpga",
    "audio/flac": ".flac",
    "audio/x-flac": ".flac",
}


def normalize_audio_filename(
    filename: Optional[str],
    content_type: Optional[str] = None,
) -> str:
    """Return a Groq Whisper-compatible audio filename with a valid extension."""
    clean_name = os.path.basename((filename or "").strip())
    if clean_name and clean_name.lower() != "blob":
        _, ext = os.path.splitext(clean_name.lower())
        if ext in ALLOWED_WHISPER_AUDIO_EXTENSIONS:
            return clean_name

    base_mime = (content_type or "").split(";")[0].strip().lower()
    derived_ext = _AUDIO_MIME_TO_EXT.get(base_mime, ".webm")
    return f"command{derived_ext}"

DEFAULT_MAX_RPM: int = 24
DEFAULT_MAX_TPM: int = 7000
FAILOVER_WAIT_THRESHOLD_SEC: float = 2.5
HARD_RETRY_AFTER_CAP_SEC: float = 6.0


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _parse_retry_after(exc: Exception) -> Optional[float]:
    """Extract Retry-After seconds from an HTTP error response header if present."""
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if not headers:
        return None

    raw_val = headers.get("retry-after") or headers.get("Retry-After")
    if raw_val is None:
        return None

    try:
        seconds = float(str(raw_val).strip())
        return max(0.0, seconds)
    except ValueError:
        return None


def _extract_json_object(raw_text: Optional[str]) -> Optional[Dict[str, Any]]:
    """Robustly parse a JSON object from model output, stripping think tags and fences."""
    if not raw_text:
        return None

    cleaned = raw_text.strip()
    # Strip reasoning blocks emitted by models like qwen3
    cleaned = re.sub(r"<think>.*?</think>", "", cleaned, flags=re.DOTALL | re.IGNORECASE).strip()

    # Strip markdown code fences if present
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    # Direct parse attempt
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Fallback: scan for the first decodable JSON object
    decoder = json.JSONDecoder()
    idx = cleaned.find("{")
    while idx != -1:
        try:
            parsed, _ = decoder.raw_decode(cleaned[idx:])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
        idx = cleaned.find("{", idx + 1)

    return None


def _estimate_tokens(messages: List[Dict[str, Any]], max_tokens: int) -> int:
    """Estimate request+response tokens conservatively for sliding-window TPM gating."""
    serialized = json.dumps(messages, ensure_ascii=False, default=str)
    prompt_est = max(64, len(serialized) // 4)
    return prompt_est + max(64, int(max_tokens))


def optimize_image_for_vision(
    image_bytes: bytes,
    mime_type: str = "image/png",
    max_dimension: int = VISION_MAX_DIMENSION_PX,
    max_bytes: int = VISION_MAX_BYTES,
) -> Tuple[bytes, str]:
    """Validate an image with Pillow and downscale/re-encode if it exceeds vision limits."""
    if not image_bytes:
        raise ValueError("Empty image payload.")

    normalized_mime = (mime_type or "image/png").strip().lower().split(";")[0]
    if normalized_mime == "image/jpg":
        normalized_mime = "image/jpeg"

    try:
        with Image.open(io.BytesIO(image_bytes)) as raw_img:
            raw_img.load()
            img = ImageOps.exif_transpose(raw_img)
            fmt = (raw_img.format or "").upper()
            width, height = img.size

            if width <= 0 or height <= 0:
                raise ValueError("Invalid image dimensions.")

            allowed_mimes = {"image/png", "image/jpeg", "image/webp"}
            needs_resize = width > max_dimension or height > max_dimension
            needs_reencode = (len(image_bytes) > max_bytes) or (normalized_mime not in allowed_mimes)

            if not needs_resize and not needs_reencode:
                return image_bytes, normalized_mime

            work = img.copy()
            if needs_resize:
                work.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

            # Composite alpha onto white background so text on bills stays high-contrast
            if work.mode in {"RGBA", "LA"} or (work.mode == "P" and "transparency" in work.info):
                rgba = work.convert("RGBA")
                background = Image.new("RGB", rgba.size, (255, 255, 255))
                background.paste(rgba, mask=rgba.split()[-1])
                work = background
            elif work.mode != "RGB":
                work = work.convert("RGB")

            for quality in (85, 75, 65):
                buf = io.BytesIO()
                work.save(buf, format="JPEG", quality=quality, optimize=True)
                out_bytes = buf.getvalue()
                if len(out_bytes) <= max_bytes or quality == 65:
                    return out_bytes, "image/jpeg"

            return image_bytes, "image/jpeg" if fmt == "JPEG" else "image/png"
    except ValueError:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(f"Invalid or corrupted image file: {exc}") from exc


class ModelRateLimiter:
    """Thread-safe per-model sliding-window RPM and TPM limiter."""

    def __init__(
        self,
        max_rpm: int = DEFAULT_MAX_RPM,
        max_tpm: int = DEFAULT_MAX_TPM,
        window_seconds: float = 60.0,
        max_wait_before_failover: float = FAILOVER_WAIT_THRESHOLD_SEC,
        time_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self.max_rpm = max(1, int(max_rpm))
        self.max_tpm = max(256, int(max_tpm))
        self.window_seconds = float(window_seconds)
        self.max_wait_before_failover = float(max_wait_before_failover)
        self._time_fn = time_fn
        self._lock = threading.Lock()
        self._requests: Dict[str, Deque[float]] = {}
        self._tokens: Dict[str, Deque[List[Any]]] = {}

    def _prune_locked(self, model: str, now: float) -> None:
        cutoff = now - self.window_seconds
        req_q = self._requests.setdefault(model, deque())
        while req_q and req_q[0] <= cutoff:
            req_q.popleft()

        tok_q = self._tokens.setdefault(model, deque())
        while tok_q and tok_q[0][0] <= cutoff:
            tok_q.popleft()

    def try_acquire(
        self, model: str, estimated_tokens: int
    ) -> Tuple[bool, float, Optional[List[Any]]]:
        """Attempt to reserve an RPM+TPM slot for `model`.

        Returns:
            (acquired, wait_seconds, token_record_ref)
            - If acquired is True, slot is reserved immediately (wait_seconds == 0.0).
            - If acquired is False, wait_seconds indicates how long until capacity frees;
              if wait_seconds > max_wait_before_failover, caller should fail over immediately.
        """
        est = max(1, int(estimated_tokens))
        with self._lock:
            now = self._time_fn()
            self._prune_locked(model, now)

            req_q = self._requests[model]
            tok_q = self._tokens[model]

            rpm_wait = 0.0
            if len(req_q) >= self.max_rpm:
                rpm_wait = max(0.0, (req_q[0] + self.window_seconds) - now)

            tpm_wait = 0.0
            used_tokens = sum(int(entry[1]) for entry in tok_q)
            if used_tokens + est > self.max_tpm and tok_q:
                freed = 0
                for ts, tok_count in tok_q:
                    freed += int(tok_count)
                    if (used_tokens - freed) + est <= self.max_tpm:
                        tpm_wait = max(0.0, (ts + self.window_seconds) - now)
                        break
                else:
                    tpm_wait = max(0.0, (tok_q[-1][0] + self.window_seconds) - now)

            wait_needed = max(rpm_wait, tpm_wait)
            if wait_needed <= 0.0:
                req_q.append(now)
                tok_record: List[Any] = [now, est]
                tok_q.append(tok_record)
                return True, 0.0, tok_record

            return False, round(wait_needed, 4), None

    def reconcile_tokens(
        self,
        model: str,
        token_record: Optional[List[Any]],
        actual_billable_tokens: int,
    ) -> None:
        """Replace the estimated token reservation with actual billable tokens."""
        actual = max(0, int(actual_billable_tokens))
        with self._lock:
            if token_record is not None:
                token_record[1] = actual
            else:
                now = self._time_fn()
                self._prune_locked(model, now)
                self._tokens.setdefault(model, deque()).append([now, actual])

    def get_window_usage(self, model: str) -> Dict[str, int]:
        with self._lock:
            now = self._time_fn()
            self._prune_locked(model, now)
            return {
                "window_rpm": len(self._requests.get(model, ())),
                "window_tpm": sum(int(e[1]) for e in self._tokens.get(model, ())),
            }


class GroqLLMClient:
    """Resilient thread-safe Groq tool-calling client with rate-limiting and failover."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        primary_model: Optional[str] = None,
        guardian_model: Optional[str] = None,
        fallback_model: Optional[str] = None,
        vision_model: Optional[str] = None,
        whisper_model: Optional[str] = None,
        whisper_fallback_model: Optional[str] = None,
        max_rpm: Optional[int] = None,
        max_tpm: Optional[int] = None,
        use_mock_agents: Optional[bool] = None,
        base_delay: float = 0.8,
        max_retries: int = 3,
        max_delay: float = 8.0,
        hard_retry_after_cap: float = HARD_RETRY_AFTER_CAP_SEC,
        groq_client: Optional[Any] = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        time_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        self._explicit_api_key = api_key
        self._explicit_mock = use_mock_agents

        self.primary_model = (
            primary_model or os.getenv("GROQ_PRIMARY_MODEL") or DEFAULT_PRIMARY_MODEL
        ).strip()
        self.guardian_model = (
            guardian_model or os.getenv("GROQ_GUARDIAN_MODEL") or DEFAULT_GUARDIAN_MODEL
        ).strip()
        self.fallback_model = (
            fallback_model or os.getenv("GROQ_FALLBACK_MODEL") or DEFAULT_FALLBACK_MODEL
        ).strip()
        self.vision_model = (
            vision_model or os.getenv("GROQ_VISION_MODEL") or DEFAULT_VISION_MODEL
        ).strip()
        self.whisper_model = (
            whisper_model or os.getenv("GROQ_WHISPER_MODEL") or DEFAULT_WHISPER_MODEL
        ).strip()
        self.whisper_fallback_model = (
            whisper_fallback_model
            or os.getenv("GROQ_WHISPER_FALLBACK_MODEL")
            or DEFAULT_WHISPER_FALLBACK_MODEL
        ).strip()

        resolved_rpm = max_rpm if max_rpm is not None else _env_int("GROQ_MAX_RPM", DEFAULT_MAX_RPM)
        resolved_tpm = max_tpm if max_tpm is not None else _env_int("GROQ_MAX_TPM", DEFAULT_MAX_TPM)

        self.rate_limiter = ModelRateLimiter(
            max_rpm=resolved_rpm,
            max_tpm=resolved_tpm,
            window_seconds=60.0,
            max_wait_before_failover=FAILOVER_WAIT_THRESHOLD_SEC,
            time_fn=time_fn,
        )

        self.base_delay = float(base_delay)
        self.max_retries = max(1, int(max_retries))
        self.max_delay = float(max_delay)
        self.hard_retry_after_cap = float(hard_retry_after_cap)
        self._sleep = sleep_fn

        self._client_lock = threading.Lock()
        self._injected_client = groq_client
        self._sdk_client: Optional[Groq] = None
        self._sdk_api_key: Optional[str] = None

        self._metrics_lock = threading.Lock()
        self._metrics: Dict[str, Any] = {
            "total_calls": 0,
            "successful_calls": 0,
            "failed_calls": 0,
            "retries": 0,
            "failovers": 0,
            "fallbacks": 0,
            "tool_calls_executed": 0,
            "last_model_used": None,
            "models": {},
        }

    def _get_api_key(self) -> str:
        if self._explicit_api_key is not None:
            return self._explicit_api_key.strip()
        return os.getenv("GROQ_API_KEY", "").strip()

    @property
    def is_mock_mode(self) -> bool:
        if self._explicit_mock is not None:
            return bool(self._explicit_mock)
        return _env_bool("USE_MOCK_AGENTS", False)

    @property
    def is_configured(self) -> bool:
        if self._injected_client is not None:
            return True
        key = self._get_api_key()
        return bool(key) and key != "your_groq_api_key_here"

    def _get_sdk_client(self) -> Optional[Any]:
        if self._injected_client is not None:
            return self._injected_client

        api_key = self._get_api_key()
        if not api_key or api_key == "your_groq_api_key_here":
            return None

        with self._client_lock:
            if self._sdk_client is None or self._sdk_api_key != api_key:
                self._sdk_client = Groq(api_key=api_key, max_retries=0)
                self._sdk_api_key = api_key
            return self._sdk_client

    def _build_failover_chain(self, requested_model: Optional[str]) -> List[str]:
        candidates = [
            requested_model or self.primary_model,
            self.primary_model,
            self.guardian_model,
            self.fallback_model,
        ]
        deduped: List[str] = []
        for model_id in candidates:
            clean = (model_id or "").strip()
            if clean and clean not in deduped:
                deduped.append(clean)
        return deduped

    def _ensure_model_metric_locked(self, model: str) -> Dict[str, int]:
        models = self._metrics["models"]
        if model not in models:
            models[model] = {
                "calls": 0,
                "successful_calls": 0,
                "retries": 0,
                "errors": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "cached_tokens": 0,
                "total_tokens": 0,
                "billable_tokens": 0,
            }
        return models[model]

    def _record_usage(self, model: str, usage: Any) -> int:
        prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0
        total_tokens = int(getattr(usage, "total_tokens", 0) or 0) if usage else 0
        if total_tokens == 0 and (prompt_tokens or completion_tokens):
            total_tokens = prompt_tokens + completion_tokens

        details = getattr(usage, "prompt_tokens_details", None) if usage else None
        cached_tokens = int(getattr(details, "cached_tokens", 0) or 0) if details else 0
        billable_tokens = max(0, total_tokens - cached_tokens)

        with self._metrics_lock:
            self._metrics["successful_calls"] += 1
            self._metrics["last_model_used"] = model
            m = self._ensure_model_metric_locked(model)
            m["successful_calls"] += 1
            m["prompt_tokens"] += prompt_tokens
            m["completion_tokens"] += completion_tokens
            m["cached_tokens"] += cached_tokens
            m["total_tokens"] += total_tokens
            m["billable_tokens"] += billable_tokens

        return billable_tokens

    def _acquire_with_short_wait(
        self, model: str, est_tokens: int
    ) -> Tuple[bool, Optional[List[Any]]]:
        acquired, wait_sec, token_record = self.rate_limiter.try_acquire(model, est_tokens)
        if acquired:
            return True, token_record

        if wait_sec <= self.rate_limiter.max_wait_before_failover:
            logger.info("Rate limiter brief wait %.2fs for model %s", wait_sec, model)
            self._sleep(wait_sec + 0.02)
            acquired2, _, token_record2 = self.rate_limiter.try_acquire(model, est_tokens)
            if acquired2:
                return True, token_record2

        logger.warning(
            "Rate limiter wait %.2fs exceeds %.1fs cap for %s; failing over.",
            wait_sec,
            self.rate_limiter.max_wait_before_failover,
            model,
        )
        return False, None

    def _call_with_retry_and_failover(
        self,
        messages: List[Dict[str, Any]],
        tools: Optional[List[Dict[str, Any]]],
        tool_choice: Optional[str],
        requested_model: Optional[str],
        max_tokens: int,
        temperature: float,
    ) -> Tuple[Optional[Any], Optional[str]]:
        sdk_client = self._get_sdk_client()
        if sdk_client is None:
            return None, None

        chain = self._build_failover_chain(requested_model)
        est_tokens = _estimate_tokens(messages, max_tokens)

        for model_idx, candidate_model in enumerate(chain):
            if model_idx > 0:
                with self._metrics_lock:
                    self._metrics["failovers"] += 1
                logger.info("Failing over Groq call to model '%s'", candidate_model)

            for attempt in range(self.max_retries):
                slot_ok, token_record = self._acquire_with_short_wait(candidate_model, est_tokens)
                if not slot_ok:
                    # Immediate failover to next model
                    break

                with self._metrics_lock:
                    self._metrics["total_calls"] += 1
                    m = self._ensure_model_metric_locked(candidate_model)
                    m["calls"] += 1

                req_kwargs: Dict[str, Any] = {
                    "model": candidate_model,
                    "messages": messages,
                    "max_tokens": max_tokens,
                    "temperature": temperature,
                }
                if tools:
                    req_kwargs["tools"] = tools
                    if tool_choice:
                        req_kwargs["tool_choice"] = tool_choice

                try:
                    response = sdk_client.chat.completions.create(**req_kwargs)
                    usage = getattr(response, "usage", None)
                    billable = self._record_usage(candidate_model, usage)
                    self.rate_limiter.reconcile_tokens(
                        candidate_model,
                        token_record,
                        billable if billable > 0 else est_tokens,
                    )
                    return response, candidate_model

                except RateLimitError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    retry_after = _parse_retry_after(exc)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if retry_after is not None and retry_after > self.hard_retry_after_cap:
                        logger.warning(
                            "Hard 429 on %s (retry-after=%.2fs > %.1fs); failing over.",
                            candidate_model,
                            retry_after,
                            self.hard_retry_after_cap,
                        )
                        break

                    if attempt >= self.max_retries - 1:
                        logger.warning(
                            "Exhausted %d retries after 429 on %s; failing over.",
                            self.max_retries,
                            candidate_model,
                        )
                        break

                    exp_delay = min(
                        self.max_delay,
                        self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                    )
                    delay = min(self.max_delay, max(retry_after or 0.0, exp_delay))
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                    logger.warning(
                        "429 RateLimitError on %s (attempt %d/%d, retry-after=%s); sleeping %.2fs.",
                        candidate_model,
                        attempt + 1,
                        self.max_retries,
                        retry_after,
                        delay,
                    )
                    self._sleep(delay)

                except APIConnectionError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if attempt >= self.max_retries - 1:
                        logger.warning(
                            "Connection error retries exhausted on %s: %s", candidate_model, exc
                        )
                        break

                    delay = min(
                        self.max_delay,
                        self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                    )
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                    self._sleep(delay)

                except APIStatusError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    status_code = int(getattr(exc, "status_code", 0) or 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if status_code >= 500 and attempt < self.max_retries - 1:
                        delay = min(
                            self.max_delay,
                            self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                        )
                        with self._metrics_lock:
                            self._metrics["retries"] += 1
                            self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                        self._sleep(delay)
                        continue

                    logger.warning(
                        "Groq APIStatusError (%d) on %s; failing over: %s",
                        status_code,
                        candidate_model,
                        exc,
                    )
                    break

                except Exception as exc:  # pragma: no cover - defensive guard
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1
                    logger.warning("Unexpected Groq error on %s: %s", candidate_model, exc)
                    break

        with self._metrics_lock:
            self._metrics["fallbacks"] += 1
        return None, None

    def _execute_local_tool(
        self,
        fn_name: str,
        raw_arguments: Optional[str],
        tool_registry: Dict[str, Callable[..., Any]],
    ) -> Any:
        fn = tool_registry.get(fn_name)
        if fn is None:
            return {"error": f"Unknown tool '{fn_name}'"}

        parsed_args: Dict[str, Any] = {}
        if raw_arguments:
            try:
                loaded = json.loads(raw_arguments)
                if isinstance(loaded, dict):
                    parsed_args = loaded
            except json.JSONDecodeError:
                parsed_args = {}

        try:
            sig = inspect.signature(fn)
            has_var_kw = any(
                p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
            )
            if not has_var_kw:
                valid_names = set(sig.parameters.keys())
                filtered_args = {k: v for k, v in parsed_args.items() if k in valid_names}
            else:
                filtered_args = parsed_args

            result = fn(**filtered_args)
            with self._metrics_lock:
                self._metrics["tool_calls_executed"] += 1
            return result
        except Exception as exc:
            logger.warning("Local tool '%s' raised error: %s", fn_name, exc)
            return {"error": str(exc)}

    def run_tool_loop(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: List[Dict[str, Any]],
        tool_registry: Dict[str, Callable[..., Any]],
        model: Optional[str] = None,
        max_rounds: int = 2,
        max_tokens: int = 280,
        temperature: float = 0.2,
    ) -> Optional[Dict[str, Any]]:
        """Execute a structured multi-round tool-calling loop and return parsed JSON or None.

        Keeps `system_prompt` static at index 0 for Groq prompt caching on openai/gpt-oss-*.
        Returns None cleanly when USE_MOCK_AGENTS=true, GROQ_API_KEY is missing, or all models fail.
        """
        if self.is_mock_mode or not self.is_configured:
            return None

        # Index 0 system message stays strictly static for prompt caching
        messages: List[Dict[str, Any]] = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]

        active_model = model or self.primary_model
        total_turns = max(1, int(max_rounds)) + 1
        called_tools: set[str] = set()
        expected_tools: set[str] = set(tool_registry.keys())
        tool_call_receipts: List[Dict[str, Any]] = []

        for turn_idx in range(total_turns):
            # Disable tools once all registered tools have been called or tool rounds are spent.
            # Prevents models like openai/gpt-oss-120b from emitting a pseudo-'json' tool call
            # on the final response turn and saves tool-schema prompt tokens.
            all_tools_called = bool(expected_tools) and expected_tools.issubset(called_tools)
            allow_tools = bool(tools) and (turn_idx < max_rounds) and (not all_tools_called)
            response, used_model = self._call_with_retry_and_failover(
                messages=messages,
                tools=tools if allow_tools else None,
                tool_choice="auto" if allow_tools else None,
                requested_model=active_model,
                max_tokens=max_tokens,
                temperature=temperature,
            )
            if response is None:
                return None

            if used_model:
                active_model = used_model

            choices = getattr(response, "choices", None) or []
            if not choices:
                return None

            msg = choices[0].message
            tool_calls = getattr(msg, "tool_calls", None) or []

            if tool_calls and allow_tools:
                serialized_tcs = []
                for tc in tool_calls:
                    serialized_tcs.append(
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments or "{}",
                            },
                        }
                    )

                messages.append(
                    {
                        "role": "assistant",
                        "content": msg.content or "",
                        "tool_calls": serialized_tcs,
                    }
                )

                for tc in tool_calls:
                    called_tools.add(tc.function.name)
                    try:
                        tool_inputs = json.loads(tc.function.arguments or "{}")
                    except json.JSONDecodeError:
                        tool_inputs = {}
                    tool_result = self._execute_local_tool(
                        tc.function.name,
                        tc.function.arguments,
                        tool_registry,
                    )
                    tool_call_receipts.append(
                        {
                            "tool_name": str(tc.function.name),
                            "inputs": tool_inputs if isinstance(tool_inputs, dict) else {},
                            "outputs": tool_result,
                            "status": "error"
                            if isinstance(tool_result, dict) and "error" in tool_result
                            else "success",
                        }
                    )
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc.id,
                            "content": json.dumps(tool_result, ensure_ascii=False),
                        }
                    )
                continue

            parsed = _extract_json_object(getattr(msg, "content", None))
            if parsed is not None:
                parsed["_tool_call_receipts"] = tool_call_receipts
                return parsed

            # If text wasn't valid JSON and another turn remains, nudge once cleanly
            if turn_idx < total_turns - 1:
                messages.append({"role": "assistant", "content": msg.content or ""})
                messages.append(
                    {
                        "role": "user",
                        "content": "Return ONLY a single valid JSON object matching the required output schema.",
                    }
                )

        with self._metrics_lock:
            self._metrics["fallbacks"] += 1
        return None

    def analyze_image_json(
        self,
        image_bytes: bytes,
        mime_type: str,
        system_prompt: str,
        user_prompt: str,
        model: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """Analyze an image with Groq Vision and return structured JSON, or None on fallback.

        Validates and optimizes oversized images via Pillow, accounts for Groq's 2048
        image token cost in the sliding-window TPM limiter, and retries with exponential
        backoff + jitter on HTTP 429 and transient 5xx responses.
        """
        if self.is_mock_mode or not self.is_configured:
            return None

        sdk_client = self._get_sdk_client()
        if sdk_client is None:
            return None

        try:
            opt_bytes, opt_mime = optimize_image_for_vision(image_bytes, mime_type)
        except ValueError as exc:
            logger.warning("Image validation failed in analyze_image_json: %s", exc)
            return None

        target_model = (model or os.getenv("GROQ_VISION_MODEL") or self.vision_model).strip()
        b64_payload = base64.b64encode(opt_bytes).decode("ascii")
        data_url = f"data:{opt_mime};base64,{b64_payload}"

        messages: List[Dict[str, Any]] = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_prompt},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ]

        max_tokens = 450
        text_est = max(64, (len(system_prompt) + len(user_prompt)) // 4)
        est_tokens = VISION_IMAGE_TOKEN_COST + text_est + max_tokens
        use_json_format = True

        for attempt in range(self.max_retries):
            slot_ok, token_record = self._acquire_with_short_wait(target_model, est_tokens)
            if not slot_ok:
                logger.warning("Vision rate limiter saturated for %s; falling back.", target_model)
                break

            with self._metrics_lock:
                self._metrics["total_calls"] += 1
                m = self._ensure_model_metric_locked(target_model)
                m["calls"] += 1

            req_kwargs: Dict[str, Any] = {
                "model": target_model,
                "messages": messages,
                "temperature": 0.1,
                "max_tokens": max_tokens,
            }
            if use_json_format:
                req_kwargs["response_format"] = {"type": "json_object"}

            try:
                response = sdk_client.chat.completions.create(**req_kwargs)
                usage = getattr(response, "usage", None)
                billable = self._record_usage(target_model, usage)
                self.rate_limiter.reconcile_tokens(
                    target_model,
                    token_record,
                    billable if billable > 0 else est_tokens,
                )

                choices = getattr(response, "choices", None) or []
                if not choices:
                    break
                content = getattr(choices[0].message, "content", None)
                parsed = _extract_json_object(content)
                if parsed is not None:
                    return parsed

                logger.warning("Vision response from %s was not valid JSON.", target_model)
                break

            except RateLimitError as exc:
                self.rate_limiter.reconcile_tokens(target_model, token_record, 0)
                retry_after = _parse_retry_after(exc)
                with self._metrics_lock:
                    self._metrics["failed_calls"] += 1
                    self._ensure_model_metric_locked(target_model)["errors"] += 1

                if retry_after is not None and retry_after > self.hard_retry_after_cap:
                    logger.warning(
                        "Hard 429 on vision model %s (retry-after=%.2fs > %.1fs); aborting.",
                        target_model,
                        retry_after,
                        self.hard_retry_after_cap,
                    )
                    break

                if attempt >= self.max_retries - 1:
                    logger.warning("Exhausted vision 429 retries on %s.", target_model)
                    break

                exp_delay = min(
                    self.max_delay,
                    self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                )
                delay = min(self.max_delay, max(retry_after or 0.0, exp_delay))
                with self._metrics_lock:
                    self._metrics["retries"] += 1
                    self._ensure_model_metric_locked(target_model)["retries"] += 1
                logger.warning(
                    "429 RateLimitError on vision %s (attempt %d/%d); sleeping %.2fs.",
                    target_model,
                    attempt + 1,
                    self.max_retries,
                    delay,
                )
                self._sleep(delay)

            except APIConnectionError as exc:
                self.rate_limiter.reconcile_tokens(target_model, token_record, 0)
                with self._metrics_lock:
                    self._metrics["failed_calls"] += 1
                    self._ensure_model_metric_locked(target_model)["errors"] += 1

                if attempt >= self.max_retries - 1:
                    logger.warning("Vision connection retries exhausted on %s: %s", target_model, exc)
                    break

                delay = min(
                    self.max_delay,
                    self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                )
                with self._metrics_lock:
                    self._metrics["retries"] += 1
                    self._ensure_model_metric_locked(target_model)["retries"] += 1
                self._sleep(delay)

            except APIStatusError as exc:
                self.rate_limiter.reconcile_tokens(target_model, token_record, 0)
                status_code = int(getattr(exc, "status_code", 0) or 0)
                with self._metrics_lock:
                    self._metrics["failed_calls"] += 1
                    self._ensure_model_metric_locked(target_model)["errors"] += 1

                if status_code >= 500 and attempt < self.max_retries - 1:
                    delay = min(
                        self.max_delay,
                        self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                    )
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(target_model)["retries"] += 1
                    self._sleep(delay)
                    continue

                if status_code == 400 and use_json_format and "response_format" in str(exc).lower() and attempt < self.max_retries - 1:
                    use_json_format = False
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(target_model)["retries"] += 1
                    continue

                logger.warning("Groq vision APIStatusError (%d) on %s: %s", status_code, target_model, exc)
                break

            except Exception as exc:  # pragma: no cover - defensive guard
                self.rate_limiter.reconcile_tokens(target_model, token_record, 0)
                with self._metrics_lock:
                    self._metrics["failed_calls"] += 1
                    self._ensure_model_metric_locked(target_model)["errors"] += 1
                logger.warning("Unexpected Groq vision error on %s: %s", target_model, exc)
                break

        with self._metrics_lock:
            self._metrics["fallbacks"] += 1
        return None

    def transcribe_audio(
        self,
        audio_bytes: bytes,
        filename: str = "command.webm",
        content_type: Optional[str] = None,
    ) -> Optional[str]:
        """Transcribe Urdu/Roman Urdu/English audio via Groq Whisper with failover.

        Uses GROQ_WHISPER_MODEL (default whisper-large-v3-turbo) and automatically fails
        over to GROQ_WHISPER_FALLBACK_MODEL (default whisper-large-v3) on 429 or 5xx.
        Returns trimmed transcript string, or None cleanly on complete failure/missing key.
        """
        if self.is_mock_mode or not self.is_configured or not audio_bytes:
            return None

        sdk_client = self._get_sdk_client()
        if sdk_client is None:
            return None

        safe_filename = normalize_audio_filename(filename, content_type)
        primary_whisper = (os.getenv("GROQ_WHISPER_MODEL") or self.whisper_model).strip()
        fallback_whisper = (
            os.getenv("GROQ_WHISPER_FALLBACK_MODEL") or self.whisper_fallback_model
        ).strip()

        chain: List[str] = []
        for candidate in (primary_whisper, fallback_whisper):
            if candidate and candidate not in chain:
                chain.append(candidate)

        est_tokens = 256

        for model_idx, candidate_model in enumerate(chain):
            if model_idx > 0:
                with self._metrics_lock:
                    self._metrics["failovers"] += 1
                logger.info("Failing over Groq Whisper transcription to '%s'", candidate_model)

            for attempt in range(self.max_retries):
                slot_ok, token_record = self._acquire_with_short_wait(candidate_model, est_tokens)
                if not slot_ok:
                    break

                with self._metrics_lock:
                    self._metrics["total_calls"] += 1
                    m = self._ensure_model_metric_locked(candidate_model)
                    m["calls"] += 1

                try:
                    response = sdk_client.audio.transcriptions.create(
                        file=(safe_filename, audio_bytes),
                        model=candidate_model,
                        prompt=WHISPER_DOMAIN_PROMPT,
                        temperature=0.0,
                    )
                    usage = getattr(response, "usage", None)
                    billable = self._record_usage(candidate_model, usage)
                    self.rate_limiter.reconcile_tokens(
                        candidate_model,
                        token_record,
                        billable if billable > 0 else est_tokens,
                    )
                    raw_text = (
                        response
                        if isinstance(response, str)
                        else getattr(response, "text", None)
                    )
                    if raw_text is None:
                        return ""
                    return str(raw_text).strip()

                except RateLimitError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    retry_after = _parse_retry_after(exc)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if retry_after is not None and retry_after > self.hard_retry_after_cap:
                        logger.warning(
                            "Hard 429 on Whisper %s (retry-after=%.2fs > %.1fs); failing over.",
                            candidate_model,
                            retry_after,
                            self.hard_retry_after_cap,
                        )
                        break

                    if attempt >= self.max_retries - 1:
                        logger.warning(
                            "Exhausted %d Whisper 429 retries on %s; failing over.",
                            self.max_retries,
                            candidate_model,
                        )
                        break

                    exp_delay = min(
                        self.max_delay,
                        self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                    )
                    delay = min(self.max_delay, max(retry_after or 0.0, exp_delay))
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                    logger.warning(
                        "429 RateLimitError on Whisper %s (attempt %d/%d); sleeping %.2fs.",
                        candidate_model,
                        attempt + 1,
                        self.max_retries,
                        delay,
                    )
                    self._sleep(delay)

                except APIConnectionError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if attempt >= self.max_retries - 1:
                        logger.warning("Whisper connection retries exhausted on %s: %s", candidate_model, exc)
                        break

                    delay = min(
                        self.max_delay,
                        self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                    )
                    with self._metrics_lock:
                        self._metrics["retries"] += 1
                        self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                    self._sleep(delay)

                except APIStatusError as exc:
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    status_code = int(getattr(exc, "status_code", 0) or 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1

                    if status_code >= 500 and attempt < self.max_retries - 1:
                        delay = min(
                            self.max_delay,
                            self.base_delay * (2**attempt) + random.uniform(0.1, 0.5),
                        )
                        with self._metrics_lock:
                            self._metrics["retries"] += 1
                            self._ensure_model_metric_locked(candidate_model)["retries"] += 1
                        self._sleep(delay)
                        continue

                    logger.warning(
                        "Groq Whisper APIStatusError (%d) on %s; failing over: %s",
                        status_code,
                        candidate_model,
                        exc,
                    )
                    break

                except Exception as exc:  # pragma: no cover - defensive guard
                    self.rate_limiter.reconcile_tokens(candidate_model, token_record, 0)
                    with self._metrics_lock:
                        self._metrics["failed_calls"] += 1
                        self._ensure_model_metric_locked(candidate_model)["errors"] += 1
                    logger.warning("Unexpected Groq Whisper error on %s: %s", candidate_model, exc)
                    break

        with self._metrics_lock:
            self._metrics["fallbacks"] += 1
        return None

    def get_metrics(self) -> Dict[str, Any]:
        """Return thread-safe telemetry of calls, retries, failovers, and per-model token usage."""
        with self._metrics_lock:
            models_snapshot: Dict[str, Dict[str, int]] = {}
            for model_id, stats in self._metrics["models"].items():
                window = self.rate_limiter.get_window_usage(model_id)
                models_snapshot[model_id] = {
                    **stats,
                    "window_rpm": window["window_rpm"],
                    "window_tpm": window["window_tpm"],
                }

            return {
                "provider": "groq",
                "configured": self.is_configured,
                "mock_mode": self.is_mock_mode,
                "primary_model": self.primary_model,
                "guardian_model": self.guardian_model,
                "fallback_model": self.fallback_model,
                "vision_model": self.vision_model,
                "whisper_model": self.whisper_model,
                "whisper_fallback_model": self.whisper_fallback_model,
                "max_rpm": self.rate_limiter.max_rpm,
                "max_tpm": self.rate_limiter.max_tpm,
                "total_calls": self._metrics["total_calls"],
                "successful_calls": self._metrics["successful_calls"],
                "failed_calls": self._metrics["failed_calls"],
                "retries": self._metrics["retries"],
                "failovers": self._metrics["failovers"],
                "fallbacks": self._metrics["fallbacks"],
                "tool_calls_executed": self._metrics["tool_calls_executed"],
                "last_model_used": self._metrics["last_model_used"],
                "models": models_snapshot,
            }


llm_client = GroqLLMClient()
