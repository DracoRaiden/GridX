"""Comprehensive verification suite for Echo-Grid Backend Milestone 2.

Covers:
1. Unit tests: per-model sliding-window rate limiter, HTTP 429 exponential backoff
   with Retry-After, automatic multi-model failover to GROQ_FALLBACK_MODEL,
   circuit-breaker fallback, and Guardian hard safety invariant.
2. Integration tests via FastAPI TestClient: /health, /api/sim/reset,
   daytime peak /api/sim/tick (3-agent tool loop + 30.50+8.00+1.50=40.00 settlement),
   and live chaos scenarios (KUNDA_THEFT, CLOUD_DROP, MASJID_MODE, CLEAR).
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List

import httpx
from groq import APIStatusError, RateLimitError

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from firebase_manager import firebase_manager  # noqa: E402
from generate_data import get_step_profile  # noqa: E402
from llm_client import (  # noqa: E402
    DEFAULT_FALLBACK_MODEL,
    DEFAULT_GUARDIAN_MODEL,
    DEFAULT_PRIMARY_MODEL,
    GroqLLMClient,
    ModelRateLimiter,
    llm_client,
)
from main import app  # noqa: E402
from orchestrator import GridGuardianAgent  # noqa: E402
import physics  # noqa: E402


def _make_rate_limit_error(retry_after: str) -> RateLimitError:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    resp = httpx.Response(429, headers={"retry-after": retry_after}, request=req)
    return RateLimitError("Rate limit exceeded", response=resp, body={"error": "rate_limit"})


def _make_status_error(status_code: int) -> APIStatusError:
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    resp = httpx.Response(status_code, request=req)
    return APIStatusError(f"HTTP {status_code}", response=resp, body=None)


def _make_completion(
    content: str = "",
    tool_calls: List[Any] | None = None,
    prompt_tokens: int = 180,
    completion_tokens: int = 60,
    cached_tokens: int = 100,
) -> Any:
    msg = SimpleNamespace(content=content, tool_calls=tool_calls or [])
    usage = SimpleNamespace(
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        total_tokens=prompt_tokens + completion_tokens,
        prompt_tokens_details=SimpleNamespace(cached_tokens=cached_tokens),
    )
    return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=usage)


# ---------------------------------------------------------------------------
# UNIT TEST 1: Per-Model Rate Limiter + 429 Exponential Backoff + Failover
# ---------------------------------------------------------------------------


def test_rate_limiter_per_model_isolation() -> None:
    clock = [1000.0]
    limiter = ModelRateLimiter(
        max_rpm=2,
        max_tpm=500,
        window_seconds=60.0,
        max_wait_before_failover=2.5,
        time_fn=lambda: clock[0],
    )

    ok1, wait1, rec1 = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 200)
    assert ok1 and wait1 == 0.0
    limiter.reconcile_tokens(DEFAULT_PRIMARY_MODEL, rec1, 140)  # actual billable after cache

    ok2, wait2, rec2 = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 200)
    assert ok2 and wait2 == 0.0
    limiter.reconcile_tokens(DEFAULT_PRIMARY_MODEL, rec2, 160)

    # 3rd request on primary exceeds max_rpm=2 -> must report wait ~60s (>2.5s failover threshold)
    ok3, wait3, _ = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 100)
    assert not ok3 and wait3 > 2.5, f"Expected failover wait > 2.5s, got {wait3}"

    # Fallback model has its own independent bucket -> must succeed immediately
    ok_fb, wait_fb, _ = limiter.try_acquire(DEFAULT_FALLBACK_MODEL, 200)
    assert ok_fb and wait_fb == 0.0

    usage_primary = limiter.get_window_usage(DEFAULT_PRIMARY_MODEL)
    assert usage_primary["window_rpm"] == 2
    assert usage_primary["window_tpm"] == 300

    print("[Unit Test 1A OK] ModelRateLimiter per-model RPM/TPM isolation & token reconciliation passed.")


def test_429_exponential_backoff_and_failover() -> None:
    sleeps: List[float] = []
    call_log: List[str] = []
    primary_attempts = [0]
    fallback_turns = [0]

    class FakeCompletions:
        def create(self, **kwargs: Any) -> Any:
            model = kwargs["model"]
            call_log.append(model)

            if model == DEFAULT_PRIMARY_MODEL:
                primary_attempts[0] += 1
                # Throw HTTP 429 with retry-after: 0.2 on primary attempts
                raise _make_rate_limit_error("0.2")

            if model == DEFAULT_GUARDIAN_MODEL:
                # Throw hard 429 (retry-after > 6s) -> immediate failover without long wait
                raise _make_rate_limit_error("12.0")

            if model == DEFAULT_FALLBACK_MODEL:
                fallback_turns[0] += 1
                if fallback_turns[0] == 1:
                    tc = SimpleNamespace(
                        id="call_verify_1",
                        function=SimpleNamespace(
                            name="check_surplus",
                            arguments="{}",
                        ),
                    )
                    return _make_completion(content="", tool_calls=[tc], prompt_tokens=220, completion_tokens=40, cached_tokens=120)
                return _make_completion(
                    content=json.dumps(
                        {
                            "action": "OFFER_P2P",
                            "offer_kwh": 2.1,
                            "ask_price_pkr": 40.0,
                            "reasoning": "Fallback model succeeded after 429 failover.",
                        }
                    ),
                    prompt_tokens=260,
                    completion_tokens=55,
                    cached_tokens=150,
                )

            raise AssertionError(f"Unexpected model requested: {model}")

    fake_sdk = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))

    client = GroqLLMClient(
        api_key="test-key-mocked",
        primary_model=DEFAULT_PRIMARY_MODEL,
        guardian_model=DEFAULT_GUARDIAN_MODEL,
        fallback_model=DEFAULT_FALLBACK_MODEL,
        use_mock_agents=False,
        base_delay=0.8,
        max_retries=3,
        max_delay=8.0,
        groq_client=fake_sdk,
        sleep_fn=lambda sec: sleeps.append(round(sec, 3)),
    )

    tool_invoked = [0]

    def check_surplus() -> Dict[str, Any]:
        tool_invoked[0] += 1
        return {"sellable_kwh": 2.5}

    result = client.run_tool_loop(
        system_prompt="Static system prompt.",
        user_prompt='{"solar_kw":8.4}',
        tools=[
            {
                "type": "function",
                "function": {
                    "name": "check_surplus",
                    "description": "Check surplus",
                    "parameters": {"type": "object", "properties": {}},
                },
            }
        ],
        tool_registry={"check_surplus": check_surplus},
        model=DEFAULT_PRIMARY_MODEL,
        max_rounds=2,
    )

    assert result is not None, "Expected successful failover result"
    assert result["action"] == "OFFER_P2P"
    assert result["ask_price_pkr"] == 40.0
    assert primary_attempts[0] == 3, f"Expected 3 attempts on primary, got {primary_attempts[0]}"
    assert len(sleeps) == 2, f"Expected 2 exponential backoff sleeps on primary, got {sleeps}"
    assert sleeps[0] >= 0.8 and sleeps[1] > sleeps[0], (
        f"Expected strictly increasing exponential backoff delays, got {sleeps}"
    )
    assert all(s < 6.0 for s in sleeps), f"Hard 429 should fail over immediately without sleeping 12s: {sleeps}"
    assert tool_invoked[0] == 1, "Expected local Python tool to execute once"

    metrics = client.get_metrics()
    assert metrics["retries"] == 2
    assert metrics["failovers"] == 2
    assert metrics["last_model_used"] == DEFAULT_FALLBACK_MODEL
    assert metrics["tool_calls_executed"] == 1
    assert metrics["models"][DEFAULT_FALLBACK_MODEL]["cached_tokens"] == 270
    assert metrics["models"][DEFAULT_FALLBACK_MODEL]["billable_tokens"] == (220 + 40 - 120) + (260 + 55 - 150)

    print(
        f"[Unit Test 1B OK] 429 backoff sleeps={sleeps}s -> immediate hard-429 failover -> "
        f"{DEFAULT_FALLBACK_MODEL} tool loop succeeded (metrics={metrics['retries']} retries, "
        f"{metrics['failovers']} failovers)."
    )


def test_circuit_breaker_and_guardian_safety_invariant() -> None:
    # Circuit breaker: all 3 models fail -> returns None cleanly
    class AlwaysFailCompletions:
        def create(self, **kwargs: Any) -> Any:
            raise _make_status_error(503)

    failing_client = GroqLLMClient(
        api_key="test-key",
        use_mock_agents=False,
        base_delay=0.01,
        max_retries=2,
        groq_client=SimpleNamespace(chat=SimpleNamespace(completions=AlwaysFailCompletions())),
        sleep_fn=lambda _: None,
    )
    res = failing_client.run_tool_loop(
        system_prompt="Static",
        user_prompt="{}",
        tools=[],
        tool_registry={},
    )
    assert res is None
    assert failing_client.get_metrics()["fallbacks"] == 1

    # Hard Safety Invariant: LLM hallucinates approved=True during 3.2 kW Kunda leak -> Python blocks it
    class HallucinatingGuardianCompletions:
        def create(self, **kwargs: Any) -> Any:
            return _make_completion(
                content=json.dumps(
                    {
                        "action": "APPROVE_TRADE",
                        "approved": True,
                        "isolate_node": None,
                        "reasoning": "All looks safe to approve.",
                    }
                )
            )

    hallucinating_client = GroqLLMClient(
        api_key="test-key",
        use_mock_agents=False,
        groq_client=SimpleNamespace(chat=SimpleNamespace(completions=HallucinatingGuardianCompletions())),
        sleep_fn=lambda _: None,
    )
    guardian = GridGuardianAgent(llm=hallucinating_client)
    noon_profile, leak_kw = physics.apply_scenario_modifiers(get_step_profile(14), "KUNDA_THEFT")
    decision, meta = guardian.decide(
        profile=noon_profile,
        active_scenario="KUNDA_THEFT",
        injected_leak_kw=leak_kw,
        proposed_trade_kwh=2.0,
        clearing_price_pkr=40.0,
    )
    assert meta["kirchhoff"]["detected"] is True
    assert decision["approved"] is False, "Hard safety invariant failed: Kunda trade was not blocked!"
    assert decision["action"] == "BLOCK_KUNDA_THEFT"
    assert decision["isolate_node"] is not None

    print("[Unit Test 1C OK] Circuit-breaker fallback and Guardian Kunda hard safety invariant passed.")


# ---------------------------------------------------------------------------
# INTEGRATION TEST 2: Live FastAPI TestClient Simulation & Chaos Scenarios
# ---------------------------------------------------------------------------


def test_live_api_integration() -> None:
    client = TestClient(app)

    # 1. GET /health
    health_resp = client.get("/health")
    assert health_resp.status_code == 200, health_resp.text
    health = health_resp.json()
    assert health["status"] == "ok"
    assert health["service"] == "echogrid-api"
    assert health["llm_provider"] == "groq"
    assert health["groq_configured"] == bool(os.getenv("GROQ_API_KEY"))
    assert isinstance(health["llm_metrics"], dict)

    # 2. POST /api/sim/reset -> clean 06:00 baseline
    reset_resp = client.post("/api/sim/reset", json={})
    assert reset_resp.status_code == 200, reset_resp.text
    reset_data = reset_resp.json()
    assert reset_data["status"] == "reset"
    assert reset_data["sim_time"] == "06:00"
    assert reset_data["state"]["grid"]["active_scenario"] == "NONE"
    assert reset_data["state"]["grid"]["kunda_alert"]["detected"] is False
    assert reset_data["state"]["grid"]["status"] == "NORMAL"

    # 3. Advance to daytime solar peak (13:00, step_index=14) via POST /api/sim/tick
    tick_resp = client.post("/api/sim/tick", json={"step_delta": 14})
    assert tick_resp.status_code == 200, tick_resp.text
    tick_data = tick_resp.json()
    assert tick_data["status"] == "ok"
    assert tick_data["sim_time"] == "13:00"
    assert tick_data["step_index"] == 14

    agents_logged = {entry["agent"] for entry in tick_data["logs_added"]}
    assert {"PROSUMER", "CONSUMER", "GRID_GUARDIAN"}.issubset(agents_logged), (
        f"Expected PROSUMER, CONSUMER, GRID_GUARDIAN logs; got {agents_logged}"
    )

    trade = tick_data["active_trade"]
    assert trade["kwh"] > 0.0, f"Expected P2P trade kwh > 0 at 13:00 peak, got {trade}"
    assert trade["approved_by_guardian"] is True
    assert round(trade["clearing_price_pkr"], 2) == 40.0
    assert round(trade["seller_net_pkr"], 2) == 30.5
    assert round(trade["society_fee_pkr"], 2) == 8.0
    assert round(trade["platform_fee_pkr"], 2) == 1.5
    assert round(trade["seller_net_pkr"] + trade["society_fee_pkr"] + trade["platform_fee_pkr"], 2) == 40.0

    metrics_after_tick = llm_client.get_metrics()
    if llm_client.is_configured and not llm_client.is_mock_mode:
        assert metrics_after_tick["total_calls"] > 0, "Expected non-zero Groq API calls when GROQ_API_KEY is set"
        assert metrics_after_tick["successful_calls"] > 0

    peak_base_solar = get_step_profile(14)["house_a_solar_kw"]
    print(
        f"[Integration 2.1 OK] 13:00 Peak Tick -> traded {trade['kwh']:.2f} kWh @ "
        f"Rs {trade['clearing_price_pkr']:.2f} ({trade['seller_net_pkr']:.2f}+"
        f"{trade['society_fee_pkr']:.2f}+{trade['platform_fee_pkr']:.2f}), "
        f"agents={sorted(agents_logged)}"
    )

    # 4. POST /api/sim/scenario -> KUNDA_THEFT
    kunda_resp = client.post("/api/sim/scenario", json={"type": "KUNDA_THEFT"})
    assert kunda_resp.status_code == 200, kunda_resp.text
    kunda_payload = kunda_resp.json()
    assert kunda_payload["status"] == "ok"
    assert kunda_payload["active_scenario"] == "KUNDA_THEFT"

    state_kunda = firebase_manager.get_state()
    assert state_kunda["grid"]["active_scenario"] == "KUNDA_THEFT"
    assert state_kunda["grid"]["kunda_alert"]["detected"] is True
    assert state_kunda["grid"]["kunda_alert"]["leak_kw"] >= 3.0
    assert state_kunda["grid"]["status"] == "ISOLATED"
    assert state_kunda["active_trade"]["approved_by_guardian"] is False
    assert state_kunda["active_trade"]["kwh"] == 0.0

    guardian_logs = [
        log for log in state_kunda["logs"].values()
        if log.get("agent") == "GRID_GUARDIAN" and "kirchhoff" in log.get("message", "").lower()
    ]
    assert len(guardian_logs) >= 1, "Expected GRID_GUARDIAN Kirchhoff theft explanation log"
    print(
        f"[Integration 2.2 OK] KUNDA_THEFT -> leak={state_kunda['grid']['kunda_alert']['leak_kw']:.2f} kW, "
        f"status={state_kunda['grid']['status']}, approved={state_kunda['active_trade']['approved_by_guardian']}, "
        f"isolated={state_kunda['grid']['kunda_alert']['isolated_node']}"
    )

    # 5. POST /api/sim/scenario -> CLOUD_DROP
    cloud_resp = client.post("/api/sim/scenario", json={"type": "CLOUD_DROP"})
    assert cloud_resp.status_code == 200, cloud_resp.text
    assert cloud_resp.json()["active_scenario"] == "CLOUD_DROP"

    state_cloud = firebase_manager.get_state()
    expected_cloud_solar = round(peak_base_solar * 0.35, 2)
    actual_cloud_solar = state_cloud["houses"]["house_a"]["solar_kw"]
    assert abs(actual_cloud_solar - expected_cloud_solar) <= 0.05, (
        f"Expected ~65% solar drop ({expected_cloud_solar} kW), got {actual_cloud_solar} kW"
    )
    assert state_cloud["grid"]["kunda_alert"]["detected"] is False
    print(
        f"[Integration 2.3 OK] CLOUD_DROP -> solar dropped from {peak_base_solar:.2f} kW to "
        f"{actual_cloud_solar:.2f} kW (~65% reduction)"
    )

    # 6. POST /api/sim/scenario -> MASJID_MODE
    before_masjid = firebase_manager.get_state()
    donated_before = before_masjid["houses"]["masjid"]["total_donated_kwh"]
    batt_before_pct = before_masjid["houses"]["house_a"]["battery_pct"]

    masjid_resp = client.post("/api/sim/scenario", json={"type": "MASJID_MODE"})
    assert masjid_resp.status_code == 200, masjid_resp.text
    assert masjid_resp.json()["active_scenario"] == "MASJID_MODE"

    state_masjid = firebase_manager.get_state()
    donated_after = state_masjid["houses"]["masjid"]["total_donated_kwh"]
    donated_delta = round(donated_after - donated_before, 4)
    assert donated_delta > 0.0, f"Expected Masjid donation to increase, got delta={donated_delta}"

    # Verify House A energy deduction mathematically against a non-charity identical step
    no_charity_state = json.loads(json.dumps(before_masjid))
    no_charity_state["grid"]["active_scenario"] = "NONE"
    traded_masjid = state_masjid["active_trade"]["kwh"]
    price_masjid = state_masjid["active_trade"]["clearing_price_pkr"]
    hypothetical_no_charity, _ = physics.step_microgrid_deterministic(
        no_charity_state,
        step_delta=0,
        proposed_trade_kwh=traded_masjid,
        clearing_price=price_masjid,
        guardian_approved=True,
    )
    batt_masjid_kwh = (state_masjid["houses"]["house_a"]["battery_pct"] / 100.0) * physics.HOUSE_A_BATTERY_KWH
    batt_no_charity_kwh = (
        hypothetical_no_charity["houses"]["house_a"]["battery_pct"] / 100.0
    ) * physics.HOUSE_A_BATTERY_KWH
    # Either battery is strictly lower by donated_delta (or export wallet revenue is lower if battery was full)
    energy_or_wallet_deducted = (
        batt_masjid_kwh <= batt_no_charity_kwh - donated_delta + 0.01
        or state_masjid["houses"]["house_a"]["wallet_pkr"] < hypothetical_no_charity["houses"]["house_a"]["wallet_pkr"]
    )
    assert energy_or_wallet_deducted, (
        f"Expected House A energy deduction for Masjid donation! "
        f"batt_masjid={batt_masjid_kwh:.3f} vs no_charity={batt_no_charity_kwh:.3f}, "
        f"donated={donated_delta:.3f}"
    )
    print(
        f"[Integration 2.4 OK] MASJID_MODE -> donated +{donated_delta:.2f} kWh "
        f"(total {donated_after:.2f} kWh; House A batt {batt_before_pct:.1f}% -> "
        f"{state_masjid['houses']['house_a']['battery_pct']:.1f}%, deducted vs non-charity)"
    )

    # 7. POST /api/sim/scenario -> CLEAR
    clear_resp = client.post("/api/sim/scenario", json={"type": "CLEAR"})
    assert clear_resp.status_code == 200, clear_resp.text
    assert clear_resp.json()["active_scenario"] == "NONE"

    state_clear = firebase_manager.get_state()
    assert state_clear["grid"]["active_scenario"] == "NONE"
    assert state_clear["grid"]["kunda_alert"]["detected"] is False
    assert state_clear["grid"]["kunda_alert"]["leak_kw"] == 0.0
    assert state_clear["grid"]["status"] == "NORMAL"
    print(
        f"[Integration 2.5 OK] CLEAR -> active_scenario={state_clear['grid']['active_scenario']}, "
        f"kunda_detected={state_clear['grid']['kunda_alert']['detected']}, "
        f"status={state_clear['grid']['status']}"
    )


if __name__ == "__main__":
    test_rate_limiter_per_model_isolation()
    test_429_exponential_backoff_and_failover()
    test_circuit_breaker_and_guardian_safety_invariant()
    test_live_api_integration()

    print("\n--- Final Groq LLM Client Metrics ---")
    print(json.dumps(llm_client.get_metrics(), indent=2))
    print("\nALL MILESTONE 2 VERIFICATIONS PASSED.")
