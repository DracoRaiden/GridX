"""Unified Full-Stack Backend Verification & Stress Suite for Echo-Grid (Milestone 4).

Run directly via:
    python backend/test_backend.py

Covers:
- Test A: Full 48-step (24-hour) deterministic stress test (`USE_MOCK_AGENTS=true`)
- Test B: End-to-end guardrail persistence loop (Bill Scan + Voice Command + battery reserve)
- Test C: All 5 chaos scenarios sequence + recovery (CLOUD_DROP -> PEAK_SPIKE -> KUNDA_THEFT -> MASJID_MODE -> CLEAR)
- Test D: Concurrency race-condition test (6 concurrent threads via ThreadPoolExecutor)
- Test E: Audio silence guard, Whisper hallucination filter, invalid input hygiene, log cap,
          and unit invariants (physics, rate limiter, 429 backoff/failover, Guardian safety)
- Test F: Live Groq sanity check (1 live daytime tick if GROQ_API_KEY is configured)
"""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import io
import json
import math
import os
from pathlib import Path
import re
import struct
import sys
from types import SimpleNamespace
from typing import Any, Dict, List, Tuple
from unittest.mock import patch
import urllib.error
import wave

import httpx
from groq import APIStatusError, RateLimitError
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from firebase_manager import (  # noqa: E402
    FirebaseManager,
    LOG_PRUNE_THRESHOLD,
    MAX_LOGS_RETAINED,
    firebase_manager,
    parse_service_account_json,
)
from generate_data import get_step_profile  # noqa: E402
from llm_client import (  # noqa: E402
    DEFAULT_FALLBACK_MODEL,
    DEFAULT_GUARDIAN_MODEL,
    DEFAULT_PRIMARY_MODEL,
    DEFAULT_VISION_MODEL,
    DEFAULT_WHISPER_FALLBACK_MODEL,
    DEFAULT_WHISPER_MODEL,
    GroqLLMClient,
    ModelRateLimiter,
    VISION_IMAGE_TOKEN_COST,
    llm_client,
    normalize_audio_filename,
    optimize_image_for_vision,
)
from main import app  # noqa: E402
from multimodal import (  # noqa: E402
    _inspect_audio_silence,
    _is_whisper_silence_hallucination,
    process_voice_command,
)
from orchestrator import GridGuardianAgent  # noqa: E402
import physics  # noqa: E402
from samples import get_sample_bill  # noqa: E402
from schemas import FirebaseRootState, build_initial_firebase_state  # noqa: E402
import tts_service  # noqa: E402
import weather_service  # noqa: E402


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _make_rate_limit_error(retry_after: str, url: str) -> RateLimitError:
    req = httpx.Request("POST", url)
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


def _make_wav_bytes(
    duration_sec: float = 1.0,
    sample_rate: int = 16000,
    freq_hz: float = 0.0,
    amplitude: int = 0,
) -> bytes:
    """Generate a valid 16-bit mono PCM WAV clip in memory."""
    num_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            if freq_hz > 0.0 and amplitude > 0:
                val = int(amplitude * math.sin(2.0 * math.pi * freq_hz * i / sample_rate))
            else:
                val = 0
            frames.extend(struct.pack("<h", max(-32768, min(32767, val))))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _make_offline_manager() -> FirebaseManager:
    """Create a standalone offline in-memory FirebaseManager for isolated unit tests."""
    mgr = FirebaseManager.__new__(FirebaseManager)
    mgr._lock = firebase_manager._lock.__class__()
    mgr.connected = False
    mgr._memory_store = {}
    mgr._log_seq = 0
    mgr._writes_since_prune = 0
    mgr.reset_state()
    return mgr


# ---------------------------------------------------------------------------
# TEST A: Full 48-Step (24-Hour) Deterministic Stress Test
# ---------------------------------------------------------------------------


def test_a_full_48_step_stress(client: TestClient) -> Dict[str, Any]:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"

    reset_resp = client.post("/api/sim/reset", json={})
    assert reset_resp.status_code == 200, f"/api/sim/reset failed: {reset_resp.text}"
    reset_data = reset_resp.json()
    assert reset_data["status"] == "reset"
    assert reset_data["sim_time"] == "06:00"
    assert reset_data["state"]["grid"]["step_index"] == 0
    assert reset_data["state"]["grid"]["active_scenario"] == "NONE"
    assert reset_data["state"]["grid"]["kunda_alert"]["detected"] is False
    assert len(reset_data["state"]["logs"]) == 1

    prev_metrics = {
        "total_kwh_traded": 0.0,
        "society_transit_revenue_pkr": 0.0,
        "echogrid_platform_fee_pkr": 0.0,
        "co2_saved_kg": 0.0,
    }
    trade_steps = 0
    sim_times_seen: List[str] = ["06:00"]

    for step in range(1, 49):
        tick_resp = client.post("/api/sim/tick", json={"step_delta": 1})
        assert tick_resp.status_code == 200, f"Tick {step} failed: {tick_resp.text}"
        tick_data = tick_resp.json()
        assert tick_data["status"] == "ok"
        assert tick_data["step_index"] == step % 48
        assert len(tick_data["logs_added"]) >= 1
        sim_times_seen.append(tick_data["sim_time"])

        trade = tick_data["active_trade"]
        assert trade["from"] == "house_a"
        assert trade["to"] == "house_b"
        if trade["kwh"] > 0.0:
            trade_steps += 1
            split_sum = round(
                trade["seller_net_pkr"] + trade["society_fee_pkr"] + trade["platform_fee_pkr"],
                2,
            )
            assert split_sum == round(trade["clearing_price_pkr"], 2), (
                f"Rupee split mismatch at step {step}: {split_sum} != {trade['clearing_price_pkr']}"
            )
            settlement_log = next(
                (entry for entry in tick_data["logs_added"] if entry["action"] == "P2P_SETTLED"),
                None,
            )
            assert settlement_log is not None, f"Missing settlement ledger entry at step {step}"
            receipt = settlement_log["transaction"]
            assert receipt["seller_name"] == "House 14-A (Solar Villa)"
            assert receipt["buyer_name"] == "Plaza Shop 4-B (Workshop)"
            assert round(receipt["buyer_paid_pkr"], 4) == round(
                receipt["seller_received_pkr"]
                + receipt["society_received_pkr"]
                + receipt["platform_received_pkr"],
                4,
            )
            assert round(receipt["society_received_pkr"], 4) == round(
                trade["kwh"] * trade["society_fee_pkr"], 4
            )

        state = firebase_manager.get_state()
        validated = FirebaseRootState.model_validate(state)
        house_a = validated.houses.house_a
        house_b = validated.houses.house_b
        metrics = validated.society_metrics

        # Strict per-step invariants
        assert house_a.wallet_pkr >= 0.0, f"Negative House A wallet at step {step}: {house_a.wallet_pkr}"
        assert house_b.wallet_pkr >= 0.0, f"Negative House B wallet at step {step}: {house_b.wallet_pkr}"
        assert 0.0 <= house_a.battery_pct <= 100.0, f"House A battery OOB at step {step}: {house_a.battery_pct}"
        assert 0.0 <= house_b.battery_pct <= 100.0, f"House B battery OOB at step {step}: {house_b.battery_pct}"

        assert 0.0 <= house_a.solar_kw < 20.0, f"House A solar not in kW: {house_a.solar_kw}"
        assert 0.0 <= house_a.load_kw < 20.0, f"House A load not in kW: {house_a.load_kw}"
        assert 0.0 <= house_b.solar_kw < 20.0, f"House B solar not in kW: {house_b.solar_kw}"
        assert 0.0 <= house_b.load_kw < 20.0, f"House B load not in kW: {house_b.load_kw}"
        assert house_a.intake_kw >= 0.0 and house_a.export_kw >= 0.0
        assert house_b.intake_kw >= 0.0 and house_b.export_kw >= 0.0
        if trade["kwh"] > 0.0:
            assert house_a.export_kw + 1e-3 >= trade["kwh"] / physics.STEP_HOURS
            assert house_b.intake_kw + 1e-3 >= trade["kwh"] / physics.STEP_HOURS

        # Monotonic society metrics
        assert metrics.total_kwh_traded >= prev_metrics["total_kwh_traded"]
        assert metrics.society_transit_revenue_pkr >= prev_metrics["society_transit_revenue_pkr"]
        assert metrics.echogrid_platform_fee_pkr >= prev_metrics["echogrid_platform_fee_pkr"]
        assert metrics.co2_saved_kg >= prev_metrics["co2_saved_kg"]

        prev_metrics = {
            "total_kwh_traded": metrics.total_kwh_traded,
            "society_transit_revenue_pkr": metrics.society_transit_revenue_pkr,
            "echogrid_platform_fee_pkr": metrics.echogrid_platform_fee_pkr,
            "co2_saved_kg": metrics.co2_saved_kg,
        }

    final_state = firebase_manager.get_state()
    house_a_final = final_state["houses"]["house_a"]
    house_b_final = final_state["houses"]["house_b"]
    masjid_final = final_state["houses"]["masjid"]
    metrics_final = final_state["society_metrics"]

    # Confirm 24-hour cycle traversed 06:00 -> 05:30 -> 06:00
    assert "05:30" in sim_times_seen and sim_times_seen[-1] == "06:00"
    assert metrics_final["total_kwh_traded"] > 10.0, (
        f"Expected > 10.0 kWh traded in 24h, got {metrics_final['total_kwh_traded']}"
    )
    assert masjid_final["total_donated_kwh"] > 0.0, "Expected Masjid donation > 0 kWh over 24h"
    assert house_a_final["wallet_pkr"] > house_a_final["wapda_baseline_pkr"], (
        f"Prosumer failed to beat Rs 11 baseline: {house_a_final['wallet_pkr']} <= {house_a_final['wapda_baseline_pkr']}"
    )
    assert house_b_final["saved_vs_grid_pkr"] > 0.0, "Expected House B savings vs Rs 65 grid > 0"
    assert metrics_final["society_transit_revenue_pkr"] > 0.0, "Expected positive Society transit revenue"
    assert metrics_final["echogrid_platform_fee_pkr"] > 0.0, "Expected positive Echo-Grid platform fee"
    assert len(final_state["logs"]) <= LOG_PRUNE_THRESHOLD, (
        f"Log count exceeded prune threshold: {len(final_state['logs'])}"
    )

    summary = {
        "trade_steps": trade_steps,
        "total_kwh_traded": metrics_final["total_kwh_traded"],
        "seller_wallet_pkr": house_a_final["wallet_pkr"],
        "seller_wapda_baseline_pkr": house_a_final["wapda_baseline_pkr"],
        "seller_advantage_pkr": round(
            house_a_final["wallet_pkr"] - house_a_final["wapda_baseline_pkr"], 2
        ),
        "buyer_wallet_pkr": house_b_final["wallet_pkr"],
        "buyer_saved_vs_grid_pkr": house_b_final["saved_vs_grid_pkr"],
        "society_transit_revenue_pkr": metrics_final["society_transit_revenue_pkr"],
        "echogrid_platform_fee_pkr": metrics_final["echogrid_platform_fee_pkr"],
        "co2_saved_kg": metrics_final["co2_saved_kg"],
        "masjid_total_donated_kwh": masjid_final["total_donated_kwh"],
        "logs_retained": len(final_state["logs"]),
    }

    print(
        "[TEST A PASS] 48-step 24h stress test | "
        f"traded={summary['total_kwh_traded']:.2f} kWh ({trade_steps} trade steps) | "
        f"Seller Rs {summary['seller_wallet_pkr']:.2f} vs WAPDA Rs {summary['seller_wapda_baseline_pkr']:.2f} "
        f"(+Rs {summary['seller_advantage_pkr']:.2f}) | "
        f"Buyer saved Rs {summary['buyer_saved_vs_grid_pkr']:.2f} | "
        f"Society Rs {summary['society_transit_revenue_pkr']:.2f} | "
        f"Echo-Grid Rs {summary['echogrid_platform_fee_pkr']:.2f} | "
        f"Masjid {summary['masjid_total_donated_kwh']:.2f} kWh | "
        f"CO2 {summary['co2_saved_kg']:.2f} kg"
    )
    return summary


# ---------------------------------------------------------------------------
# TEST B: End-to-End Guardrail Persistence Loop
# ---------------------------------------------------------------------------


def test_b_guardrail_persistence_loop(client: TestClient) -> None:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"
    assert client.post("/api/sim/reset", json={}).status_code == 200

    # 1. Bill scan (pesco_1 -> PROSUMER 2026 NEPRA math)
    pesco_resp = client.post("/api/agent/bill-scan", data={"sample_id": "pesco_1"})
    assert pesco_resp.status_code == 200, pesco_resp.text
    pesco = pesco_resp.json()
    required_bill_keys = {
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
    assert required_bill_keys.issubset(pesco.keys())
    assert pesco["utility_provider"] == "PESCO"
    assert pesco["role"] == "PROSUMER"
    assert pesco["exported_solar_kwh"] == 750.0
    assert pesco["current_net_billing_income_pkr"] == 8250.0
    assert pesco["echogrid_projected_income_pkr"] == 22875.0
    assert pesco["estimated_echogrid_monthly_savings_pkr"] == 14625.0
    assert pesco["digital_twin_profile"]["daily_consumption_kwh"] == 14.0
    assert pesco["digital_twin_profile"]["daily_production_kwh"] == 39.0
    assert pesco["digital_twin_profile"]["system_kw"] == 8.67

    st_after_pesco = firebase_manager.get_state()
    assert st_after_pesco["houses"]["house_a"]["min_battery_guardrail"] == 35.0
    assert st_after_pesco["houses"]["house_a"]["digital_twin_profile"]["daily_production_kwh"] == 39.0

    # 2. Bill scan uploaded PNG (lesco_1 -> CONSUMER math)
    lesco_bytes, lesco_mime, _ = get_sample_bill("lesco_1")
    lesco_resp = client.post(
        "/api/agent/bill-scan",
        files={"file": ("lesco_bill.png", lesco_bytes, lesco_mime)},
    )
    assert lesco_resp.status_code == 200, lesco_resp.text
    lesco = lesco_resp.json()
    assert lesco["utility_provider"] == "LESCO"
    assert lesco["role"] == "CONSUMER"
    assert lesco["current_grid_cost_pkr"] == 48750.0
    assert lesco["echogrid_projected_cost_pkr"] == 30000.0
    assert lesco["estimated_echogrid_monthly_savings_pkr"] == 18750.0
    assert lesco["digital_twin_profile"]["daily_consumption_kwh"] == 25.0
    assert lesco["digital_twin_profile"]["daily_production_kwh"] == 0.0
    assert firebase_manager.get_state()["houses"]["house_b"]["max_buy_price_pkr"] == 42.0

    # 3. Voice command overriding guardrails to 55% battery reserve + 2.5 kWh Masjid donation
    voice_cmd = "Set battery reserve to 55 percent and masjid donation to 2.5 units"
    voice_resp = client.post("/api/agent/voice-command", data={"text": voice_cmd})
    assert voice_resp.status_code == 200, voice_resp.text
    voice_data = voice_resp.json()
    assert voice_data["transcript"] == voice_cmd
    assert voice_data["updated_guardrails"]["min_battery_guardrail"] == 55.0
    assert voice_data["updated_guardrails"]["masjid_donation_kwh"] == 2.5

    st_after_voice = firebase_manager.get_state()
    assert st_after_voice["houses"]["house_a"]["min_battery_guardrail"] == 55.0
    assert st_after_voice["houses"]["house_a"]["masjid_donation_kwh"] == 2.5

    # 4. Roman Urdu status query must NOT overwrite guardrails
    status_resp = client.post(
        "/api/agent/voice-command",
        data={"text": "Aaj kitni bijli trade hui hai?"},
    )
    assert status_resp.status_code == 200, status_resp.text
    assert firebase_manager.get_state()["houses"]["house_a"]["min_battery_guardrail"] == 55.0
    assert firebase_manager.get_state()["houses"]["house_a"]["masjid_donation_kwh"] == 2.5

    # 5. Advance ticks across solar peak and 15:00 (steps 1..24 -> 06:30 to 18:00)
    reached_guardrail = False
    for step in range(1, 25):
        resp = client.post("/api/sim/tick", json={"step_delta": 1})
        assert resp.status_code == 200, resp.text
        tick_json = resp.json()
        st = firebase_manager.get_state()
        batt = st["houses"]["house_a"]["battery_pct"]
        traded = tick_json["active_trade"]["kwh"]

        if batt >= 55.0:
            reached_guardrail = True

        # Before reaching 55%, battery must NEVER be drained by P2P sales or charity
        if not reached_guardrail:
            assert traded == 0.0, f"Unexpected P2P trade while battery ({batt}%) < 55% guardrail at step {step}"
            assert batt >= 50.0, f"Battery drained below initial 50% while under 55% guardrail at step {step}"
        else:
            # Once at/above 55%, P2P sales and charity must NEVER drain battery below 55.0%
            assert batt >= 55.0, (
                f"Guardrail violated at step {step} ({tick_json['sim_time']}): battery={batt}% < 55.0%"
            )

    final_st = firebase_manager.get_state()
    assert reached_guardrail, "House A battery never charged past 55.0% during daytime ticks"
    assert final_st["houses"]["masjid"]["total_donated_kwh"] >= 2.5, (
        f"Expected >= 2.5 kWh donated at 15:00, got {final_st['houses']['masjid']['total_donated_kwh']}"
    )
    print(
        "[TEST B PASS] Guardrail persistence loop | "
        f"pesco_1 + lesco_1 audited, battery stayed >= 55.0% across peak & 15:00 "
        f"(final batt={final_st['houses']['house_a']['battery_pct']:.1f}%, "
        f"masjid={final_st['houses']['masjid']['total_donated_kwh']:.2f} kWh)"
    )


# ---------------------------------------------------------------------------
# TEST C: All 5 Chaos Scenarios Sequence + Recovery
# ---------------------------------------------------------------------------


def test_c_chaos_scenarios_and_recovery(client: TestClient) -> None:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"
    assert client.post("/api/sim/reset", json={}).status_code == 200

    # Advance to daytime solar peak (13:00, step_index=14)
    peak_tick = client.post("/api/sim/tick", json={"step_delta": 14})
    assert peak_tick.status_code == 200, peak_tick.text
    peak_base_solar = get_step_profile(14)["house_a_solar_kw"]

    # 1. CLOUD_DROP
    r_cloud = client.post("/api/sim/scenario", json={"type": "CLOUD_DROP"})
    assert r_cloud.status_code == 200, r_cloud.text
    assert r_cloud.json()["active_scenario"] == "CLOUD_DROP"
    st_cloud = firebase_manager.get_state()
    assert st_cloud["grid"]["active_scenario"] == "CLOUD_DROP"
    expected_cloud_solar = round(peak_base_solar * 0.35, 2)
    assert abs(st_cloud["houses"]["house_a"]["solar_kw"] - expected_cloud_solar) <= 0.05

    # 2. PEAK_SPIKE
    r_peak = client.post("/api/sim/scenario", json={"type": "PEAK_SPIKE"})
    assert r_peak.status_code == 200, r_peak.text
    assert r_peak.json()["active_scenario"] == "PEAK_SPIKE"
    st_peak = firebase_manager.get_state()
    assert st_peak["grid"]["active_scenario"] == "PEAK_SPIKE"
    assert st_peak["grid"]["wapda_tariff_pkr"] == 65.0

    # 3. KUNDA_THEFT
    r_kunda = client.post("/api/sim/scenario", json={"type": "KUNDA_THEFT"})
    assert r_kunda.status_code == 200, r_kunda.text
    assert r_kunda.json()["active_scenario"] == "KUNDA_THEFT"
    st_kunda = firebase_manager.get_state()
    assert st_kunda["grid"]["active_scenario"] == "KUNDA_THEFT"
    assert st_kunda["grid"]["kunda_alert"]["detected"] is True
    assert st_kunda["grid"]["kunda_alert"]["leak_kw"] >= 3.0
    assert st_kunda["grid"]["status"] == "ISOLATED"
    assert st_kunda["active_trade"]["approved_by_guardian"] is False
    assert st_kunda["active_trade"]["kwh"] == 0.0

    # 4. MASJID_MODE
    donated_before = st_kunda["houses"]["masjid"]["total_donated_kwh"]
    r_masjid = client.post("/api/sim/scenario", json={"type": "MASJID_MODE"})
    assert r_masjid.status_code == 200, r_masjid.text
    assert r_masjid.json()["active_scenario"] == "MASJID_MODE"
    st_masjid = firebase_manager.get_state()
    assert st_masjid["grid"]["active_scenario"] == "MASJID_MODE"
    assert st_masjid["houses"]["masjid"]["total_donated_kwh"] > donated_before
    assert st_masjid["grid"]["kunda_alert"]["detected"] is False

    # 5. CLEAR (Recovery)
    r_clear = client.post("/api/sim/scenario", json={"type": "CLEAR"})
    assert r_clear.status_code == 200, r_clear.text
    assert r_clear.json()["active_scenario"] == "NONE"
    st_clear = firebase_manager.get_state()
    assert st_clear["grid"]["active_scenario"] == "NONE"
    assert st_clear["grid"]["kunda_alert"]["detected"] is False
    assert st_clear["grid"]["kunda_alert"]["leak_kw"] == 0.0
    assert st_clear["grid"]["status"] == "NORMAL"

    print(
        "[TEST C PASS] All 5 chaos scenarios + recovery | "
        "CLOUD_DROP -> PEAK_SPIKE -> KUNDA_THEFT (isolated/blocked) -> MASJID_MODE -> CLEAR (NORMAL)"
    )


# ---------------------------------------------------------------------------
# TEST D: Concurrency Race-Condition Test
# ---------------------------------------------------------------------------


def test_d_concurrency_race_condition(client: TestClient) -> None:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"
    assert client.post("/api/sim/reset", json={}).status_code == 200
    assert client.post("/api/sim/tick", json={"step_delta": 12}).status_code == 200  # 12:00

    tasks = [
        ("tick_1", lambda: client.post("/api/sim/tick", json={"step_delta": 1})),
        ("scenario_cloud", lambda: client.post("/api/sim/scenario", json={"type": "CLOUD_DROP"})),
        ("voice_batt", lambda: client.post("/api/agent/voice-command", data={"text": "Set battery reserve to 40 percent"})),
        ("tick_2", lambda: client.post("/api/sim/tick", json={"step_delta": 1})),
        ("voice_price", lambda: client.post("/api/agent/voice-command", data={"text": "Set my shop max buy price to 43 rupees"})),
        ("scenario_clear", lambda: client.post("/api/sim/scenario", json={"type": "CLEAR"})),
    ]

    results: List[Tuple[str, int, str]] = []
    with ThreadPoolExecutor(max_workers=6) as executor:
        futures = [(name, executor.submit(fn)) for name, fn in tasks]
        for name, fut in futures:
            resp = fut.result(timeout=30)
            results.append((name, resp.status_code, resp.text[:160]))

    for name, code, body in results:
        assert code == 200, f"Concurrent request '{name}' failed with HTTP {code}: {body}"

    # Verify post-concurrency state is valid, uncorrupted, and both voice guardrails persisted
    final_state = firebase_manager.get_state()
    validated = FirebaseRootState.model_validate(final_state)
    assert validated.grid.step_index == 14, (
        f"Expected exactly 2 concurrent ticks to advance step_index 12 -> 14, got {validated.grid.step_index}"
    )
    assert validated.houses.house_a.min_battery_guardrail == 40.0
    assert validated.houses.house_b.max_buy_price_pkr == 43.0
    assert validated.houses.house_a.wallet_pkr >= 0.0
    assert validated.houses.house_b.wallet_pkr >= 0.0

    print(
        "[TEST D PASS] Concurrency race-condition test | "
        f"6/6 parallel threads returned HTTP 200, step_index={validated.grid.step_index}, "
        f"guardrails intact (batt={validated.houses.house_a.min_battery_guardrail}%, "
        f"max_buy=Rs {validated.houses.house_b.max_buy_price_pkr})"
    )


# ---------------------------------------------------------------------------
# TEST E: Audio Silence Guard, Invalid Input Hygiene, Log Cap & Unit Invariants
# ---------------------------------------------------------------------------


def test_e_hygiene_silence_and_unit_invariants(client: TestClient) -> None:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"

    # E1. Pure-silence 1s WAV -> HTTP 400 (no "Thank you." hallucination)
    silent_wav = _make_wav_bytes(duration_sec=1.0, sample_rate=16000, freq_hz=0.0, amplitude=0)
    resp_silent = client.post(
        "/api/agent/voice-command",
        files={"audio": ("silence.wav", silent_wav, "audio/wav")},
    )
    assert resp_silent.status_code == 400, (
        f"Expected HTTP 400 on pure-silence WAV, got {resp_silent.status_code}: {resp_silent.text}"
    )
    silent_body = resp_silent.json()
    assert "detail" in silent_body
    assert "thank you" not in silent_body["detail"].lower()

    # E2. Tiny audio blob (< 800 bytes) -> HTTP 400
    resp_tiny = client.post(
        "/api/agent/voice-command",
        files={"audio": ("tiny.webm", b"\x00" * 200, "audio/webm")},
    )
    assert resp_tiny.status_code == 400, f"Expected HTTP 400 on tiny audio, got {resp_tiny.status_code}"
    assert "too short" in resp_tiny.json()["detail"].lower()

    # E3. Whisper hallucination filter on near-zero energy audio
    assert _is_whisper_silence_hallucination("Thank you.") is True
    assert _is_whisper_silence_hallucination("Thanks for watching.") is True
    assert _is_whisper_silence_hallucination("you") is True
    assert _is_whisper_silence_hallucination("MBC") is True
    assert _is_whisper_silence_hallucination("Set battery reserve to 40 percent") is False

    low_energy_wav = _make_wav_bytes(duration_sec=0.8, sample_rate=16000, freq_hz=440.0, amplitude=150)
    near_zero, dur = _inspect_audio_silence(low_energy_wav, "low.wav")
    assert near_zero is True and dur is not None and dur < 1.0

    fake_hallucinating_llm = SimpleNamespace(
        transcribe_audio=lambda audio_bytes, filename="command.wav", content_type=None: "Thank you.",
        run_tool_loop=lambda **kwargs: None,
        primary_model=DEFAULT_PRIMARY_MODEL,
    )
    offline_mgr = _make_offline_manager()
    try:
        process_voice_command(offline_mgr, fake_hallucinating_llm, low_energy_wav, "low.wav", None)
        raise AssertionError("Expected ValueError for Whisper silence hallucination 'Thank you.'")
    except ValueError as exc:
        assert "no speech detected" in str(exc).lower()

    # E3b. Audio filename normalization for Groq Whisper (Chrome/Edge/Safari 'blob' guard)
    assert normalize_audio_filename("blob", "audio/webm;codecs=opus") == "command.webm"
    assert normalize_audio_filename("blob", "audio/mp4") == "command.mp4"
    assert normalize_audio_filename(None, None) == "command.webm"
    assert normalize_audio_filename("voice.wav", "audio/wav") == "voice.wav"
    assert normalize_audio_filename("clip.bin", "audio/ogg;codecs=opus") == "command.ogg"

    # E4. Invalid MIME type on /api/agent/bill-scan -> HTTP 400
    resp_bad_mime = client.post(
        "/api/agent/bill-scan",
        files={"file": ("not_an_image.txt", b"hello world", "text/plain")},
    )
    assert resp_bad_mime.status_code == 400, (
        f"Expected HTTP 400 for text/plain bill-scan, got {resp_bad_mime.status_code}"
    )
    assert "detail" in resp_bad_mime.json()

    # E5. Validation error hygiene -> clean HTTP 422 JSON
    resp_422 = client.post("/api/sim/tick", json={"step_delta": 999})
    assert resp_422.status_code == 422, f"Expected HTTP 422 for step_delta=999, got {resp_422.status_code}"
    assert "detail" in resp_422.json()

    # E6. Firebase Log Cap (prune triggers when count > 120 down to 100 latest entries)
    log_mgr = _make_offline_manager()
    for i in range(120):
        log_mgr.append_log("12:00", "GRID_GUARDIAN", "TICK", f"Entry #{i}")
    after_prune = log_mgr.get_state()["logs"]
    assert len(after_prune) == MAX_LOGS_RETAINED, (
        f"Expected logs pruned to exactly {MAX_LOGS_RETAINED} upon crossing {LOG_PRUNE_THRESHOLD}, got {len(after_prune)}"
    )
    for i in range(120, 135):
        log_mgr.append_log("12:00", "GRID_GUARDIAN", "TICK", f"Entry #{i}")
    retained_logs = log_mgr.get_state()["logs"]
    assert len(retained_logs) <= LOG_PRUNE_THRESHOLD, (
        f"Expected logs bounded <= {LOG_PRUNE_THRESHOLD}, got {len(retained_logs)}"
    )
    retained_msgs = {entry["message"] for entry in retained_logs.values()}
    assert "Entry #134" in retained_msgs and "Society microgrid initialized." not in retained_msgs

    # E7. Physics invariants: Masjid energy deduction & low-wallet guard
    base_state = build_initial_firebase_state().model_dump(by_alias=True)
    base_state["grid"]["step_index"] = 17
    base_state["houses"]["house_a"]["battery_pct"] = 50.0
    base_state["houses"]["house_a"]["min_battery_guardrail"] = 30.0
    base_state["houses"]["house_a"]["masjid_donation_kwh"] = 1.5
    after_charity, _ = physics.step_microgrid_deterministic(
        base_state, step_delta=1, guardian_approved=False
    )
    donated = after_charity["houses"]["masjid"]["total_donated_kwh"]
    assert donated > 0.0
    prof15 = get_step_profile(18)
    surplus15 = max(0.0, (prof15["house_a_solar_kw"] - prof15["house_a_load_kw"]) * physics.STEP_HOURS)
    batt_gain = (
        (after_charity["houses"]["house_a"]["battery_pct"] / 100.0) * physics.HOUSE_A_BATTERY_KWH
        - 0.50 * physics.HOUSE_A_BATTERY_KWH
    )
    assert batt_gain <= (surplus15 - donated + 0.002)

    low_wallet = build_initial_firebase_state().model_dump(by_alias=True)
    low_wallet["grid"]["step_index"] = 11
    low_wallet["houses"]["house_b"]["wallet_pkr"] = 20.0
    after_low, _ = physics.step_microgrid_deterministic(low_wallet, step_delta=1, clearing_price=40.0)
    assert after_low["active_trade"]["kwh"] <= 0.5 + 1e-6
    assert after_low["houses"]["house_b"]["wallet_pkr"] >= 0.0

    # E8. Rate-limiter isolation, 429 backoff + failover, Guardian hard safety, Pillow resize, Whisper failover
    clock = [1000.0]
    limiter = ModelRateLimiter(max_rpm=2, max_tpm=500, time_fn=lambda: clock[0])
    ok1, _, rec1 = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 200)
    limiter.reconcile_tokens(DEFAULT_PRIMARY_MODEL, rec1, 140)
    ok2, _, rec2 = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 200)
    limiter.reconcile_tokens(DEFAULT_PRIMARY_MODEL, rec2, 160)
    ok3, wait3, _ = limiter.try_acquire(DEFAULT_PRIMARY_MODEL, 100)
    ok_fb, wait_fb, _ = limiter.try_acquire(DEFAULT_FALLBACK_MODEL, 200)
    assert ok1 and ok2 and (not ok3) and wait3 > 2.5 and ok_fb and wait_fb == 0.0

    # Pillow >1600px vision resize
    big_img = Image.new("RGB", (2400, 1800), (240, 245, 250))
    img_buf = io.BytesIO()
    big_img.save(img_buf, format="PNG")
    opt_bytes, opt_mime = optimize_image_for_vision(img_buf.getvalue(), "image/png")
    assert opt_mime == "image/jpeg"
    with Image.open(io.BytesIO(opt_bytes)) as checked:
        assert max(checked.size) <= 1600

    # 429 failover + Whisper failover + Vision 2048 TPM
    sleeps: List[float] = []
    whisper_models: List[str] = []
    whisper_filenames: List[str] = []

    class FakeCompletions:
        def create(self, **kwargs: Any) -> Any:
            model = kwargs["model"]
            if model == DEFAULT_PRIMARY_MODEL:
                raise _make_rate_limit_error("0.2", "https://api.groq.com/openai/v1/chat/completions")
            if model == DEFAULT_GUARDIAN_MODEL:
                raise _make_rate_limit_error("12.0", "https://api.groq.com/openai/v1/chat/completions")
            return _make_completion(
                content=json.dumps(
                    {
                        "action": "OFFER_P2P",
                        "offer_kwh": 2.0,
                        "ask_price_pkr": 40.0,
                        "reasoning": "Fallback succeeded.",
                    }
                )
            )

    class FakeTranscriptions:
        def create(self, **kwargs: Any) -> Any:
            model = kwargs["model"]
            whisper_models.append(model)
            file_arg = kwargs.get("file")
            if isinstance(file_arg, tuple) and file_arg:
                whisper_filenames.append(str(file_arg[0]))
            if model == DEFAULT_WHISPER_MODEL:
                raise _make_rate_limit_error("0.15", "https://api.groq.com/openai/v1/audio/transcriptions")
            return SimpleNamespace(text="Meri battery 40 percent kar do")

    mock_sdk = SimpleNamespace(
        chat=SimpleNamespace(completions=FakeCompletions()),
        audio=SimpleNamespace(transcriptions=FakeTranscriptions()),
    )
    resilient_client = GroqLLMClient(
        api_key="test-key",
        use_mock_agents=False,
        base_delay=0.4,
        max_retries=2,
        groq_client=mock_sdk,
        sleep_fn=lambda s: sleeps.append(round(s, 3)),
    )
    tool_res = resilient_client.run_tool_loop(
        system_prompt="Static",
        user_prompt="{}",
        tools=[],
        tool_registry={},
        model=DEFAULT_PRIMARY_MODEL,
    )
    assert tool_res is not None and tool_res["action"] == "OFFER_P2P"
    assert resilient_client.get_metrics()["failovers"] >= 2

    tone_wav = _make_wav_bytes(duration_sec=0.5, sample_rate=16000, freq_hz=440.0, amplitude=3000)
    transcript = resilient_client.transcribe_audio(tone_wav, filename="blob", content_type="audio/mp4")
    assert transcript == "Meri battery 40 percent kar do"
    assert whisper_models == [DEFAULT_WHISPER_MODEL, DEFAULT_WHISPER_MODEL, DEFAULT_WHISPER_FALLBACK_MODEL]
    assert whisper_filenames == ["command.mp4", "command.mp4", "command.mp4"]

    # Guardian Kunda Hard Safety Invariant (LLM hallucinates approved=True -> Python blocks it)
    class HallucinatingGuardian:
        def create(self, **kwargs: Any) -> Any:
            return _make_completion(
                content=json.dumps(
                    {"action": "APPROVE_TRADE", "approved": True, "isolate_node": None, "reasoning": "Safe."}
                )
            )

    h_client = GroqLLMClient(
        api_key="test-key",
        use_mock_agents=False,
        groq_client=SimpleNamespace(chat=SimpleNamespace(completions=HallucinatingGuardian())),
        sleep_fn=lambda _: None,
    )
    guardian = GridGuardianAgent(llm=h_client)
    noon_prof, leak_kw = physics.apply_scenario_modifiers(get_step_profile(14), "KUNDA_THEFT")
    g_dec, g_meta = guardian.decide(noon_prof, "KUNDA_THEFT", leak_kw, 2.0, 40.0)
    assert g_meta["kirchhoff"]["detected"] is True
    assert g_dec["approved"] is False
    assert g_dec["action"] == "BLOCK_KUNDA_THEFT"

    # Circuit breaker (all models fail -> returns None cleanly)
    class AlwaysFail503:
        def create(self, **kwargs: Any) -> Any:
            raise _make_status_error(503)

    fail_client = GroqLLMClient(
        api_key="test-key",
        use_mock_agents=False,
        base_delay=0.01,
        max_retries=1,
        groq_client=SimpleNamespace(chat=SimpleNamespace(completions=AlwaysFail503())),
        sleep_fn=lambda _: None,
    )
    assert fail_client.run_tool_loop("Static", "{}", [], {}) is None
    assert fail_client.get_metrics()["fallbacks"] == 1

    # E9. Render deployment hardening: GET /, HEAD /, HEAD /health, and FIREBASE_SERVICE_ACCOUNT_JSON formats
    resp_root_get = client.get("/")
    assert resp_root_get.status_code == 200, f"GET / failed: {resp_root_get.status_code}"
    assert resp_root_get.json() == {
        "status": "ok",
        "service": "echogrid-api",
        "health": "/health",
        "docs": "/docs",
    }

    resp_root_head = client.head("/")
    assert resp_root_head.status_code == 200, f"HEAD / failed: {resp_root_head.status_code}"

    resp_health_head = client.head("/health")
    assert resp_health_head.status_code == 200, f"HEAD /health failed: {resp_health_head.status_code}"

    dummy_sa = {
        "type": "service_account",
        "project_id": "echogrid-demo-test",
        "client_email": "firebase-adminsdk@echogrid-demo-test.iam.gserviceaccount.com",
        "private_key": "-----BEGIN PRIVATE KEY-----\nDUMMYLINE1\nDUMMYLINE2\n-----END PRIVATE KEY-----\n",
    }
    raw_minified = json.dumps(dummy_sa, separators=(",", ":"))
    b64_encoded = base64.b64encode(raw_minified.encode("utf-8")).decode("ascii")
    escaped_sa = dict(dummy_sa)
    escaped_sa["private_key"] = "-----BEGIN PRIVATE KEY-----\\nDUMMYLINE1\\nDUMMYLINE2\\n-----END PRIVATE KEY-----\\n"
    raw_double_escaped = json.dumps(escaped_sa)

    parsed_b64, src_b64 = parse_service_account_json(b64_encoded)
    assert parsed_b64 is not None and "base64" in src_b64
    assert parsed_b64["project_id"] == dummy_sa["project_id"]
    assert parsed_b64["private_key"] == dummy_sa["private_key"]

    parsed_raw, src_raw = parse_service_account_json(raw_minified)
    assert parsed_raw is not None and "raw" in src_raw
    assert parsed_raw["private_key"] == dummy_sa["private_key"]

    parsed_esc, _ = parse_service_account_json(raw_double_escaped)
    assert parsed_esc is not None
    assert parsed_esc["private_key"] == dummy_sa["private_key"]

    prev_sa_env = os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON")
    try:
        os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = b64_encoded
        loaded_dict, loaded_src = _make_offline_manager()._load_service_account()
        assert loaded_dict is not None and "base64" in loaded_src
        assert loaded_dict["client_email"] == dummy_sa["client_email"]
        assert loaded_dict["private_key"] == dummy_sa["private_key"]
    finally:
        if prev_sa_env is None:
            os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        else:
            os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = prev_sa_env

    print(
        "[TEST E PASS] Audio silence guard (HTTP 400), hallucination filter, invalid MIME (HTTP 400), "
        f"422 validation, log cap ({len(retained_logs)}/{MAX_LOGS_RETAINED}), rate limiter, failover, "
        "Guardian invariant, GET/HEAD /, HEAD /health & Base64 Firebase loader"
    )


# ---------------------------------------------------------------------------
# TEST F: Live Groq Sanity Check (when GROQ_API_KEY is configured)
# ---------------------------------------------------------------------------


def test_f_live_groq_sanity_check(client: TestClient) -> Dict[str, Any]:
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key or api_key == "your_groq_api_key_here":
        print("[TEST F SKIP] GROQ_API_KEY not configured; skipping live Groq sanity check.")
        return {"skipped": True}

    os.environ["USE_MOCK_AGENTS"] = "false"
    os.environ["USE_LIVE_WEATHER"] = "true"
    calls_before = llm_client.get_metrics()["total_calls"]

    assert client.post("/api/sim/reset", json={}).status_code == 200
    tick_resp = client.post("/api/sim/tick", json={"step_delta": 14})  # 13:00 solar peak
    assert tick_resp.status_code == 200, tick_resp.text
    tick_data = tick_resp.json()
    assert tick_data["sim_time"] == "13:00"
    assert tick_data["active_trade"]["kwh"] > 0.0
    assert tick_data["active_trade"]["approved_by_guardian"] is True

    agents_logged = {entry["agent"] for entry in tick_data["logs_added"]}
    assert {"PROSUMER", "CONSUMER", "GRID_GUARDIAN"}.issubset(agents_logged)

    health_resp = client.get("/health")
    assert health_resp.status_code == 200, health_resp.text
    health = health_resp.json()
    assert health["status"] == "ok"
    assert health["service"] == "echogrid-api"
    assert health["llm_provider"] == "groq"
    assert health["groq_configured"] is True
    assert health["weather_provider"] == "open-meteo"

    metrics = health["llm_metrics"]
    assert metrics["total_calls"] > calls_before, "Expected live Groq API calls during Test F"
    assert metrics["successful_calls"] > 0, f"Expected successful Groq calls, got {metrics}"
    assert metrics["tool_calls_executed"] > 0, f"Expected Groq tool calls executed, got {metrics}"

    print(
        "[TEST F PASS] Live Groq 13:00 tick & /health telemetry | "
        f"traded={tick_data['active_trade']['kwh']:.2f} kWh @ Rs {tick_data['active_trade']['clearing_price_pkr']:.1f}, "
        f"groq_calls={metrics['total_calls']}, successful={metrics['successful_calls']}, "
        f"tool_calls={metrics['tool_calls_executed']}, last_model={metrics['last_model_used']}"
    )
    return {
        "skipped": False,
        "traded_kwh": tick_data["active_trade"]["kwh"],
        "total_calls": metrics["total_calls"],
        "successful_calls": metrics["successful_calls"],
        "tool_calls_executed": metrics["tool_calls_executed"],
        "last_model_used": metrics["last_model_used"],
        "firebase_connected": health["firebase_connected"],
    }


# ---------------------------------------------------------------------------
# TEST G: Real-Time Weather & Solar Irradiance Grounding (Open-Meteo)
# ---------------------------------------------------------------------------


def test_g_realtime_weather_grounding(client: TestClient) -> Dict[str, Any]:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "true"

    # G1. Live Open-Meteo Fetch Test + TTL Cache Hit Verification
    weather_service.clear_weather_cache()
    stats_before = weather_service.get_cache_stats()

    w_resp_1 = client.get("/api/weather?city=swabi")
    assert w_resp_1.status_code == 200, f"GET /api/weather?city=swabi failed: {w_resp_1.text}"
    summary_1 = w_resp_1.json()
    assert summary_1["city"] == "swabi"
    assert summary_1["city_label"] == "Swabi / Topi (KP)"
    assert summary_1["source"] == "open-meteo-live", f"Expected open-meteo-live, got {summary_1}"
    assert summary_1["peak_irradiance_wm2"] >= 0.0
    assert summary_1["peak_solar_kw"] >= 0.0
    assert len(summary_1["supported_cities"]) == 4

    stats_after_first = weather_service.get_cache_stats()
    assert stats_after_first["live_fetches"] == stats_before["live_fetches"] + 1

    # Second call MUST hit the in-memory TTL cache without calling urllib.request.urlopen
    with patch("weather_service.urllib.request.urlopen", side_effect=AssertionError("Should hit TTL cache")):
        w_resp_2 = client.get("/api/weather?city=swabi")
    assert w_resp_2.status_code == 200, f"Cached GET /api/weather?city=swabi failed: {w_resp_2.text}"
    summary_2 = w_resp_2.json()
    assert summary_2["source"] == "open-meteo-live"
    assert summary_2["fetched_at"] == summary_1["fetched_at"]
    stats_after_second = weather_service.get_cache_stats()
    assert stats_after_second["live_fetches"] == stats_after_first["live_fetches"]
    assert stats_after_second["cache_hits"] >= stats_after_first["cache_hits"] + 1

    # Unknown city -> HTTP 400
    bad_city_resp = client.get("/api/weather?city=atlantis")
    assert bad_city_resp.status_code == 400, f"Expected HTTP 400 for unknown city, got {bad_city_resp.status_code}"

    # Verify /health exposes weather_provider
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json()["weather_provider"] == "open-meteo"

    # G2. City Switch Test (lahore -> reset preserves lahore -> swabi)
    assert client.post("/api/sim/reset", json={}).status_code == 200
    assert client.post("/api/sim/tick", json={"step_delta": 14}).status_code == 200  # 13:00

    loc_lahore = client.post("/api/sim/location", json={"city": "lahore"})
    assert loc_lahore.status_code == 200, f"POST /api/sim/location (lahore) failed: {loc_lahore.text}"
    loc_lahore_data = loc_lahore.json()
    assert loc_lahore_data["status"] == "ok"
    assert loc_lahore_data["city"] == "lahore"
    assert loc_lahore_data["weather"]["city"] == "lahore"
    assert loc_lahore_data["weather"]["source"] == "open-meteo-live"

    st_lahore = firebase_manager.get_state()
    assert st_lahore["grid"]["weather"]["city"] == "lahore"
    switch_logs_lahore = [
        e for e in st_lahore["logs"].values()
        if e["agent"] == "GRID_GUARDIAN" and e["action"] == "SWITCH_LOCATION"
    ]
    assert len(switch_logs_lahore) >= 1, "Expected SWITCH_LOCATION log after switching to lahore"

    # CLOUD_DROP must visibly spike cloud_cover_pct WITHOUT mutating cached Open-Meteo data
    cached_before_cloud = weather_service.get_step_weather("lahore", 14)["cloud_cover_pct"]
    cloud_resp = client.post("/api/sim/scenario", json={"type": "CLOUD_DROP"})
    assert cloud_resp.status_code == 200, cloud_resp.text
    st_cloud = firebase_manager.get_state()
    assert st_cloud["grid"]["weather"]["cloud_cover_pct"] >= 85.0
    assert weather_service.get_step_weather("lahore", 14)["cloud_cover_pct"] == cached_before_cloud
    assert client.post("/api/sim/scenario", json={"type": "CLEAR"}).status_code == 200

    # Reset preserves currently selected city ('lahore')
    reset_keep = client.post("/api/sim/reset", json={})
    assert reset_keep.status_code == 200
    assert reset_keep.json()["state"]["grid"]["weather"]["city"] == "lahore"
    assert reset_keep.json()["state"]["grid"]["weather"]["source"] == "open-meteo-live"

    # G2b. Clear-Sky Demo Mode (use_live_weather=False) persists across ticks & resets without mutating cache
    assert client.post("/api/sim/tick", json={"step_delta": 14}).status_code == 200  # 13:00
    demo_resp = client.post(
        "/api/sim/location",
        json={"city": "lahore", "use_live_weather": False},
    )
    assert demo_resp.status_code == 200, f"Clear-sky demo switch failed: {demo_resp.text}"
    demo_data = demo_resp.json()
    assert demo_data["city"] == "lahore"
    assert demo_data["weather"]["source"] == "clear-sky-demo"
    assert demo_data["weather"]["cloud_cover_pct"] == 8.0
    assert demo_data["house_a_solar_kw"] >= 7.0, (
        f"Expected sunny clear-sky 13:00 solar >= 7.0 kW, got {demo_data['house_a_solar_kw']}"
    )
    # Cached Open-Meteo response for lahore must remain untouched
    assert weather_service.get_step_weather("lahore", 14, use_live_weather=True)["source"] == "open-meteo-live"

    # Subsequent tick preserves clear-sky-demo mode and city
    demo_tick = client.post("/api/sim/tick", json={"step_delta": 1})
    assert demo_tick.status_code == 200, demo_tick.text
    st_demo_tick = firebase_manager.get_state()
    assert st_demo_tick["grid"]["weather"]["city"] == "lahore"
    assert st_demo_tick["grid"]["weather"]["source"] == "clear-sky-demo"
    assert st_demo_tick["grid"]["weather"]["cloud_cover_pct"] == 8.0

    # Reset preserves BOTH city ('lahore') and clear-sky-demo mode
    reset_demo = client.post("/api/sim/reset", json={})
    assert reset_demo.status_code == 200
    assert reset_demo.json()["state"]["grid"]["weather"]["city"] == "lahore"
    assert reset_demo.json()["state"]["grid"]["weather"]["source"] == "clear-sky-demo"

    # Switch back to live Swabi
    loc_swabi = client.post(
        "/api/sim/location",
        json={"city": "swabi", "use_live_weather": True},
    )
    assert loc_swabi.status_code == 200, f"POST /api/sim/location (swabi) failed: {loc_swabi.text}"
    st_swabi = firebase_manager.get_state()
    assert st_swabi["grid"]["weather"]["city"] == "swabi"
    assert st_swabi["grid"]["weather"]["source"] == "open-meteo-live"
    switch_logs_swabi = [
        e for e in st_swabi["logs"].values()
        if e["agent"] == "GRID_GUARDIAN" and e["action"] == "SWITCH_LOCATION"
    ]
    assert len(switch_logs_swabi) >= 1, "Expected SWITCH_LOCATION log after switching back to swabi"

    # G3. Offline Fallback Test (mock URLError -> synthetic-fallback + /api/sim/tick HTTP 200)
    weather_service.clear_weather_cache()
    with patch(
        "weather_service.urllib.request.urlopen",
        side_effect=urllib.error.URLError("Simulated network outage"),
    ):
        fb_step = weather_service.get_step_weather("swabi", 14)
        assert fb_step["source"] == "synthetic-fallback"
        assert fb_step["solar_kw"] > 0.0

        tick_fb = client.post("/api/sim/tick", json={"step_delta": 1})
        assert tick_fb.status_code == 200, f"Offline fallback tick failed: {tick_fb.text}"
        st_fb = firebase_manager.get_state()
        assert st_fb["grid"]["weather"]["source"] == "synthetic-fallback"

    # Restore live cached reading for Swabi at 13:00 for final report
    weather_service.clear_weather_cache()
    swabi_midday = weather_service.get_step_weather("swabi", 14)
    assert swabi_midday["source"] == "open-meteo-live"

    print(
        "[TEST G PASS] Real-time Open-Meteo weather grounding | "
        f"Swabi 13:00: {swabi_midday['irradiance_wm2']:.1f} W/m², {swabi_midday['cloud_cover_pct']:.1f}% clouds, "
        f"{swabi_midday['temperature_c']:.1f}°C -> {swabi_midday['solar_kw']:.2f} kW ({swabi_midday['trend']}) | "
        "TTL cache hit verified, lahore <-> swabi switch & offline fallback PASS"
    )
    return {
        "swabi_forecast_summary": summary_1,
        "swabi_1300_reading": swabi_midday,
    }


# ---------------------------------------------------------------------------
# TEST H: Two-Way Neural TTS & Bilingual Script Verification
# ---------------------------------------------------------------------------


def test_h_two_way_neural_tts_and_bilingual_script(client: TestClient) -> Dict[str, Any]:
    os.environ["USE_MOCK_AGENTS"] = "true"
    os.environ["USE_LIVE_WEATHER"] = "false"
    os.environ["ENABLE_TTS"] = "true"
    tts_service.clear_tts_cache()

    # H1. Direct Urdu neural TTS synthesis
    ur_text = "بیٹری 40 فیصد پر سیٹ ہو گئی ہے۔"
    ur_res = tts_service.synthesize_speech(ur_text, lang="ur")
    assert ur_res["audio_mime_type"] == "audio/mpeg", f"Expected audio/mpeg for Urdu TTS, got {ur_res}"
    assert ur_res["tts_provider"] in {"edge-tts", "gtts"}, f"Unexpected Urdu TTS provider: {ur_res}"
    assert isinstance(ur_res["audio_base64"], str) and len(ur_res["audio_base64"]) > 100
    ur_mp3_bytes = base64.b64decode(ur_res["audio_base64"])
    assert len(ur_mp3_bytes) > 1000, f"Expected Urdu MP3 > 1000 bytes, got {len(ur_mp3_bytes)}"

    # H2. Direct English neural TTS synthesis + LRU cache hit on second identical call
    en_text = "Your shop limit is updated to 42 rupees."
    stats_before = tts_service.get_tts_cache_stats()
    en_res_1 = tts_service.synthesize_speech(en_text, lang="en")
    assert en_res_1["audio_mime_type"] == "audio/mpeg", f"Expected audio/mpeg for English TTS, got {en_res_1}"
    assert en_res_1["tts_provider"] in {"edge-tts", "gtts"}, f"Unexpected English TTS provider: {en_res_1}"
    assert isinstance(en_res_1["audio_base64"], str) and len(en_res_1["audio_base64"]) > 100
    en_mp3_bytes = base64.b64decode(en_res_1["audio_base64"])
    assert len(en_mp3_bytes) > 1000, f"Expected English MP3 > 1000 bytes, got {len(en_mp3_bytes)}"

    with patch("tts_service._synthesize_edge_tts", side_effect=AssertionError("Should hit LRU cache")), patch(
        "tts_service._synthesize_gtts", side_effect=AssertionError("Should hit LRU cache")
    ):
        en_res_2 = tts_service.synthesize_speech(en_text, lang="en")
    assert en_res_2 == en_res_1, "Second identical call must return cached TTS payload"
    stats_after = tts_service.get_tts_cache_stats()
    assert stats_after["hits"] == stats_before["hits"] + 1, (
        f"Expected LRU cache hit count to increment, got {stats_before} -> {stats_after}"
    )

    # H3. Automatic failover from edge-tts exception to gTTS
    failover_text = "Failover check for Echo Grid voice."
    with patch("tts_service.edge_tts.Communicate", side_effect=RuntimeError("Simulated edge-tts error")):
        gtts_res = tts_service.synthesize_speech(failover_text, lang="en")
    assert gtts_res["tts_provider"] == "gtts", f"Expected gtts failover, got {gtts_res}"
    assert gtts_res["audio_mime_type"] == "audio/mpeg"
    assert isinstance(gtts_res["audio_base64"], str) and len(gtts_res["audio_base64"]) > 100
    gtts_mp3_bytes = base64.b64decode(gtts_res["audio_base64"])
    assert len(gtts_mp3_bytes) > 1000, f"Expected gTTS MP3 > 1000 bytes, got {len(gtts_mp3_bytes)}"

    # H4. POST /api/agent/voice-command with Roman Urdu -> reply_language='ur', Urdu-script speech_text, valid MP3
    assert client.post("/api/sim/reset", json={}).status_code == 200
    ur_cmd = "Meri battery 40 percent rakho"
    ur_api_resp = client.post("/api/agent/voice-command", data={"text": ur_cmd})
    assert ur_api_resp.status_code == 200, f"Roman Urdu voice-command failed: {ur_api_resp.text}"
    ur_api = ur_api_resp.json()
    assert ur_api["transcript"] == ur_cmd
    assert ur_api["action_taken"] == "SET_MIN_BATTERY_GUARDRAIL"
    assert ur_api["updated_guardrails"].get("min_battery_guardrail") == 40.0
    assert ur_api["reply_language"] == "ur", f"Expected reply_language='ur', got {ur_api}"
    assert isinstance(ur_api.get("speech_text"), str) and re.search(r"[\u0600-\u06FF]", ur_api["speech_text"]), (
        f"Expected native Urdu script in speech_text, got: {ur_api.get('speech_text')!r}"
    )
    assert ur_api["audio_mime_type"] == "audio/mpeg", f"Expected audio/mpeg from API, got {ur_api.get('audio_mime_type')}"
    assert isinstance(ur_api.get("audio_base64"), str) and len(ur_api["audio_base64"]) > 100
    api_ur_mp3_bytes = base64.b64decode(ur_api["audio_base64"])
    assert len(api_ur_mp3_bytes) > 1000, f"Expected API Urdu MP3 > 1000 bytes, got {len(api_ur_mp3_bytes)}"

    # H5. POST /api/agent/voice-command with English + tts_enabled="false" -> disabled, no audio
    en_cmd = "Set shop max buy price to 42 rupees"
    en_api_resp = client.post(
        "/api/agent/voice-command",
        data={"text": en_cmd, "tts_enabled": "false"},
    )
    assert en_api_resp.status_code == 200, f"English voice-command (tts_enabled=false) failed: {en_api_resp.text}"
    en_api = en_api_resp.json()
    assert en_api["transcript"] == en_cmd
    assert en_api["updated_guardrails"].get("max_buy_price_pkr") == 42.0
    assert en_api["reply_language"] == "en", f"Expected reply_language='en', got {en_api}"
    assert en_api["tts_provider"] == "disabled", f"Expected tts_provider='disabled', got {en_api}"
    assert en_api["audio_base64"] is None
    assert en_api["audio_mime_type"] is None

    # H6. Verify /health exposes tts_enabled=True
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json().get("tts_enabled") is True

    tts_summary = {
        "urdu_direct_provider": ur_res["tts_provider"],
        "urdu_direct_mp3_bytes": len(ur_mp3_bytes),
        "english_direct_provider": en_res_1["tts_provider"],
        "english_direct_mp3_bytes": len(en_mp3_bytes),
        "gtts_failover_provider": gtts_res["tts_provider"],
        "gtts_failover_mp3_bytes": len(gtts_mp3_bytes),
        "api_urdu_provider": ur_api["tts_provider"],
        "api_urdu_mp3_bytes": len(api_ur_mp3_bytes),
        "api_urdu_speech_text": ur_api["speech_text"],
        "lru_cache_stats": tts_service.get_tts_cache_stats(),
    }
    print(
        "[TEST H PASS] Two-Way Neural TTS & Bilingual Script | "
        f"UR={ur_res['tts_provider']} ({len(ur_mp3_bytes)} B), "
        f"EN={en_res_1['tts_provider']} ({len(en_mp3_bytes)} B, LRU hit OK), "
        f"failover={gtts_res['tts_provider']} ({len(gtts_mp3_bytes)} B), "
        f"API UR={ur_api['tts_provider']} ({len(api_ur_mp3_bytes)} B), "
        "API EN tts_enabled=false -> disabled"
    )
    return tts_summary


def main() -> None:
    original_mock_env = os.environ.get("USE_MOCK_AGENTS")
    original_live_weather_env = os.environ.get("USE_LIVE_WEATHER")
    original_tts_env = os.environ.get("ENABLE_TTS")
    client = TestClient(app)
    try:
        summary_24h = test_a_full_48_step_stress(client)
        test_b_guardrail_persistence_loop(client)
        test_c_chaos_scenarios_and_recovery(client)
        test_d_concurrency_race_condition(client)
        test_e_hygiene_silence_and_unit_invariants(client)
        weather_summary = test_g_realtime_weather_grounding(client)
        tts_summary = test_h_two_way_neural_tts_and_bilingual_script(client)
        live_summary = test_f_live_groq_sanity_check(client)

        # Leave simulation in clean reset state at 06:00 (Swabi) after tests complete
        os.environ["USE_MOCK_AGENTS"] = "true"
        os.environ["USE_LIVE_WEATHER"] = "true"
        assert client.post("/api/sim/reset", json={}).status_code == 200

        print("\n=== 24-HOUR SIMULATED TOTALS (TEST A) ===")
        print(json.dumps(summary_24h, indent=2))
        print("\n=== LIVE SWABI WEATHER READING (TEST G) ===")
        print(json.dumps(weather_summary, indent=2))
        print("\n=== TWO-WAY NEURAL TTS SUMMARY (TEST H) ===")
        print(json.dumps(tts_summary, indent=2, ensure_ascii=False))
        print("\n=== LIVE GROQ SANITY CHECK (TEST F) ===")
        print(json.dumps(live_summary, indent=2))
        print("\nALL BACKEND MILESTONE 4 + WEATHER + TTS TESTS PASSED (100%).")
    finally:
        if original_mock_env is None:
            os.environ.pop("USE_MOCK_AGENTS", None)
        else:
            os.environ["USE_MOCK_AGENTS"] = original_mock_env
        if original_live_weather_env is None:
            os.environ.pop("USE_LIVE_WEATHER", None)
        else:
            os.environ["USE_LIVE_WEATHER"] = original_live_weather_env
        if original_tts_env is None:
            os.environ.pop("ENABLE_TTS", None)
        else:
            os.environ["ENABLE_TTS"] = original_tts_env


if __name__ == "__main__":
    main()
