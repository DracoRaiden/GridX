"""Thread-safe Groq LLM client with per-model sliding-window rate limiting,
exponential backoff with jitter, multi-model failover, and structured tool calling.

Uses ONLY active Groq free-tier models:
- openai/gpt-oss-20b  (primary fast tool-calling agent)
- openai/gpt-oss-120b (high-reasoning Grid Guardian)
- qwen/qwen3.8-27b    (resilient fallback model)
"""

from __future__ import annotations

from collections import deque
import inspect
import json
import logging
import os
import random
import re
import threading
import time
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

from groq import APIConnectionError, APIStatusError, Groq, RateLimitError

logger = logging.getLogger(__name__)

# Active Groq free-tier models ONLY
DEFAULT_PRIMARY_MODEL: str = "openai/gpt-oss-20b"
DEFAULT_GUARDIAN_MODEL: str = "openai/gpt-oss-120b"
DEFAULT_FALLBACK_MODEL: str = "qwen/qwen3.8-27b"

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
                    tool_result = self._execute_local_tool(
                        tc.function.name,
                        tc.function.arguments,
                        tool_registry,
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
