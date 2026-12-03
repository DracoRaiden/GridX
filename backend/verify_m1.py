"""End-to-end verification suite for Echo-Grid Backend Milestone 1."""

from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from firebase_manager import firebase_manager  # noqa: E402
from generate_data import get_step_profile  # noqa: E402
from main import app  # noqa: E402
from physics import (  # noqa: E402
    HOUSE_A_BATTERY_KWH,
    STEP_HOURS,
    apply_scenario_modifiers,
    run_kirchhoff_check,
    step_microgrid_deterministic,
)
from schemas import build_initial_firebase_state  # noqa: E402


def verify_api_simulation() -> None:
    client = TestClient(app)

    # 1. GET /health
    health_resp = client.get("/health")
    assert health_resp.status_code == 200, f"/health failed: {health_resp.text}"
    health_data = health_resp.json()
    assert health_data["status"] == "ok"
    assert health_data["service"] == "echogrid-api"
    assert isinstance(health_data["firebase_connected"], bool)

    # 2. POST /api/sim/reset
    reset_resp = client.post("/api/sim/reset", json={})
    assert reset_resp.status_code == 200, f"/api/sim/reset failed: {reset_resp.text}"
    reset_data = reset_resp.json()
    assert reset_data["status"] == "reset"
    assert reset_data["sim_time"] == "06:00"
    assert reset_data["state"]["grid"]["step_index"] == 0
    assert len(reset_data["state"]["logs"]) == 1
    init_log = next(iter(reset_data["state"]["logs"].values()))
    assert init_log["agent"] == "GRID_GUARDIAN"
    assert init_log["action"] == "INIT"

    # 3. Loop 24 ticks (06:00 -> 18:00)
    total_logs_added = 0
    for step in range(1, 25):
        tick_resp = client.post("/api/sim/tick", json={"step_delta": 1})
        assert tick_resp.status_code == 200, f"Tick {step} failed: {tick_resp.text}"
        tick_data = tick_resp.json()
        assert tick_data["status"] == "ok"
        assert tick_data["step_index"] == step

        trade = tick_data["active_trade"]
        assert trade["from"] == "house_a"
        assert trade["to"] == "house_b"
        split_sum = round(
            trade["seller_net_pkr"] + trade["society_fee_pkr"] + trade["platform_fee_pkr"], 2
        )
        assert split_sum == round(trade["clearing_price_pkr"], 2), (
            f"Split mismatch at step {step}: {split_sum} != {trade['clearing_price_pkr']}"
        )

        logs_added = tick_data["logs_added"]
        assert len(logs_added) >= 1
        total_logs_added += len(logs_added)

        state = firebase_manager.get_state()
        house_a = state["houses"]["house_a"]
        house_b = state["houses"]["house_b"]
        masjid = state["houses"]["masjid"]

        assert house_b["wallet_pkr"] >= 0.0, f"Negative House B wallet at step {step}"
        assert 0.0 <= house_a["battery_pct"] <= 100.0, f"Battery out of range at step {step}"
        assert 0.0 <= house_a["solar_kw"] < 15.0, f"Solar kW out of bounds: {house_a['solar_kw']}"
        assert 0.0 <= house_a["load_kw"] < 15.0, f"House A load kW out of bounds: {house_a['load_kw']}"
        assert 0.0 <= house_b["load_kw"] < 15.0, f"House B load kW out of bounds: {house_b['load_kw']}"

        if step >= 18:  # 15:00 onwards
            assert masjid["total_donated_kwh"] > 0.0, (
                f"Expected Masjid donation > 0 after 15:00 (step {step})"
            )

    final_state = firebase_manager.get_state()
    metrics = final_state["society_metrics"]
    house_a = final_state["houses"]["house_a"]
    house_b = final_state["houses"]["house_b"]
    masjid = final_state["houses"]["masjid"]

    assert final_state["grid"]["sim_time"] == "18:00"
    assert metrics["total_kwh_traded"] > 0.0
    assert metrics["society_transit_revenue_pkr"] > 0.0
    assert metrics["echogrid_platform_fee_pkr"] > 0.0
    assert metrics["co2_saved_kg"] > 0.0
    assert house_a["wallet_pkr"] > house_a["wapda_baseline_pkr"]
    assert house_b["saved_vs_grid_pkr"] > 0.0
    assert len(final_state["logs"]) == 1 + total_logs_added, (
        f"Log count mismatch: {len(final_state['logs'])} != {1 + total_logs_added}"
    )

    print(
        f"[API 24-Step Sim OK] sim_time={final_state['grid']['sim_time']} | "
        f"traded={metrics['total_kwh_traded']:.2f} kWh | "
        f"society_rev=Rs {metrics['society_transit_revenue_pkr']:.2f} | "
        f"platform_fee=Rs {metrics['echogrid_platform_fee_pkr']:.2f} | "
        f"co2_saved={metrics['co2_saved_kg']:.2f} kg | "
        f"masjid_donated={masjid['total_donated_kwh']:.2f} kWh | "
        f"house_a_wallet=Rs {house_a['wallet_pkr']:.2f} vs baseline Rs {house_a['wapda_baseline_pkr']:.2f} | "
        f"house_b_saved=Rs {house_b['saved_vs_grid_pkr']:.2f} | "
        f"logs={len(final_state['logs'])}"
    )


def verify_physics_invariants() -> None:
    # 1. Masjid energy deduction check at 15:00 (step 17 -> 18)
    base_state = build_initial_firebase_state().model_dump(by_alias=True)
    base_state["grid"]["step_index"] = 17
    base_state["houses"]["house_a"]["battery_pct"] = 50.0
    base_state["houses"]["house_a"]["min_battery_guardrail"] = 30.0
    base_state["houses"]["house_a"]["masjid_donation_kwh"] = 1.5

    # Run at 15:00 with guardian_approved=False so no P2P trade occurs; compare with no-charity step
    after_charity, _ = step_microgrid_deterministic(
        base_state, step_delta=1, guardian_approved=False
    )
    donated = after_charity["houses"]["masjid"]["total_donated_kwh"]
    assert donated > 0.0

    profile_15 = get_step_profile(18)
    surplus_kwh = max(0.0, (profile_15["house_a_solar_kw"] - profile_15["house_a_load_kw"]) * STEP_HOURS)
    batt_before_kwh = 0.50 * HOUSE_A_BATTERY_KWH
    batt_after_kwh = (after_charity["houses"]["house_a"]["battery_pct"] / 100.0) * HOUSE_A_BATTERY_KWH
    batt_gain = batt_after_kwh - batt_before_kwh
    # Battery gain must match surplus - donated within 2-decimal battery_pct rounding (0.01% * 15 kWh = 0.0015 kWh)
    assert batt_gain <= (surplus_kwh - donated + 0.002), (
        f"Masjid energy was not deducted! batt_gain={batt_gain:.4f}, surplus={surplus_kwh:.4f}, donated={donated:.4f}"
    )

    # 2. Strict non-negative wallet guard when House B has Rs 20.0
    low_wallet_state = build_initial_firebase_state().model_dump(by_alias=True)
    low_wallet_state["grid"]["step_index"] = 11  # step 12 = 12:00 (plenty of solar)
    low_wallet_state["houses"]["house_b"]["wallet_pkr"] = 20.0
    after_low_wallet, _ = step_microgrid_deterministic(low_wallet_state, step_delta=1, clearing_price=40.0)
    assert after_low_wallet["active_trade"]["kwh"] <= 0.5 + 1e-6
    assert after_low_wallet["houses"]["house_b"]["wallet_pkr"] >= 0.0

    # 3. Scenario modifiers + Kirchhoff check
    noon = get_step_profile(12)
    cloud_prof, cloud_leak = apply_scenario_modifiers(noon, "CLOUD_DROP")
    assert round(cloud_prof["house_a_solar_kw"], 2) == round(noon["house_a_solar_kw"] * 0.35, 2)
    assert cloud_leak == 0.0

    peak_prof, peak_leak = apply_scenario_modifiers(noon, "PEAK_SPIKE")
    assert peak_prof["wapda_tariff_pkr"] == 65.0
    assert round(peak_prof["house_b_load_kw"], 2) == round(noon["house_b_load_kw"] + 1.5, 2)
    assert peak_leak == 0.0

    kunda_prof, kunda_leak = apply_scenario_modifiers(noon, "KUNDA_THEFT")
    assert kunda_leak == 3.2
    kirchhoff = run_kirchhoff_check(
        kunda_prof["house_a_solar_kw"] - kunda_prof["house_a_load_kw"],
        kunda_prof["house_b_load_kw"],
        kunda_leak,
    )
    assert kirchhoff["detected"] is True
    assert kirchhoff["leak_kw"] == 3.2

    print("[Physics Invariants OK] Masjid deduction, non-negative wallet guard, scenarios, and Kirchhoff check passed.")


if __name__ == "__main__":
    verify_api_simulation()
    verify_physics_invariants()
    print("ALL MILESTONE 1 VERIFICATIONS PASSED.")
