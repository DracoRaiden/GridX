"""Deterministic microgrid physics and zero-leak accounting engine for Echo-Grid.

All power measurements are strictly in kW and energy quantities in kWh
(1 step = 0.5 hours). P2P receipts retain four-decimal PKR precision so small
trades preserve the configured per-kWh fee instead of rounding it away.
"""

from __future__ import annotations

import copy
import math
from functools import lru_cache
from typing import Any, Dict, List, Optional, Tuple

from generate_data import get_step_profile
import weather_service

# --- Exact Constants (Single Source) ---
STEP_HOURS: float = 0.5
HOUSE_A_BATTERY_KWH: float = 15.0
HOUSE_B_BATTERY_KWH: float = 10.0
HOUSE_A_MAX_DISCHARGE_KW: float = 5.0
TRANSFORMER_RATED_KW: float = 10.0
TRANSFORMER_CAP_PCT: float = 80.0
TRANSFORMER_SAFE_CAP_PCT: float = 79.0
PREDICTIVE_OUTAGE_RESERVE_PCT: float = 15.0
CO2_KG_PER_KWH: float = 0.52

P2P_CLEARING_PKR: float = 40.0
SELLER_NET_PKR: float = 30.5
SOCIETY_FEE_PKR: float = 8.0
PLATFORM_FEE_PKR: float = 1.5
SOLAR_EXPORT_PKR: float = 11.0
KUNDA_THRESHOLD_KW: float = 0.5
DIESEL_BACKUP_PKR: float = 95.0
PEAK_START: str = "18:00"
PEAK_END: str = "22:00"
LOAD_SHEDDING_START: str = "19:00"
LOAD_SHEDDING_END: str = "21:00"

assert round(SELLER_NET_PKR + SOCIETY_FEE_PKR + PLATFORM_FEE_PKR, 2) == P2P_CLEARING_PKR


def compute_clearing_split(clearing_price: float) -> Tuple[float, float, float, float]:
    """Return (effective_clearing_pkr, seller_net_pkr, society_fee_pkr, platform_fee_pkr)."""
    requested = round(float(clearing_price), 2)
    if requested == P2P_CLEARING_PKR:
        return P2P_CLEARING_PKR, SELLER_NET_PKR, SOCIETY_FEE_PKR, PLATFORM_FEE_PKR

    min_viable = round(SOLAR_EXPORT_PKR + SOCIETY_FEE_PKR + PLATFORM_FEE_PKR, 2)
    effective = round(max(min_viable, requested), 2)
    society_fee = SOCIETY_FEE_PKR
    platform_fee = PLATFORM_FEE_PKR
    seller_net = round(max(SOLAR_EXPORT_PKR, effective - society_fee - platform_fee), 2)
    assert round(seller_net + society_fee + platform_fee, 2) == effective
    return effective, seller_net, society_fee, platform_fee


def apply_scenario_modifiers(profile: Dict[str, Any], active_scenario: str) -> Tuple[Dict[str, Any], float]:
    """Apply live scenario overrides to a 30-minute profile and return (profile, injected_leak_kw)."""
    modified = copy.deepcopy(profile)
    scenario = (active_scenario or "NONE").strip().upper()
    injected_leak_kw = 0.0

    if scenario == "CLOUD_DROP":
        modified["house_a_solar_kw"] = round(float(modified.get("house_a_solar_kw", 0.0)) * 0.35, 3)
    elif scenario == "PEAK_SPIKE":
        modified["wapda_tariff_pkr"] = 65.0
        modified["peak_period"] = "PEAK"
        modified["house_b_load_kw"] = round(float(modified.get("house_b_load_kw", 0.0)) + 1.5, 3)
    elif scenario == "KUNDA_THEFT":
        injected_leak_kw = 3.2
    elif scenario in ("MASJID_MODE", "NONE", "CLEAR"):
        injected_leak_kw = 0.0

    return modified, injected_leak_kw


@lru_cache(maxsize=1)
def _baseline_daily_energy() -> Tuple[float, float, float]:
    profiles = [get_step_profile(step) for step in range(48)]
    return (
        sum(float(profile["house_a_load_kw"]) for profile in profiles) * STEP_HOURS,
        sum(float(profile["house_a_solar_kw"]) for profile in profiles) * STEP_HOURS,
        sum(float(profile["house_b_load_kw"]) for profile in profiles) * STEP_HOURS,
    )


def apply_digital_twin_profile(
    state: Dict[str, Any],
    profile: Dict[str, Any],
) -> Dict[str, Any]:
    """Scale the deterministic day shape to the bill-derived household energy profile."""
    personalized = copy.deepcopy(profile)
    houses = state.get("houses", {})
    baseline_a_load, baseline_a_solar, baseline_b_load = _baseline_daily_energy()

    profile_configs = (
        ("house_a", "house_a_load_kw", baseline_a_load),
        ("house_a", "house_a_solar_kw", baseline_a_solar),
        ("house_b", "house_b_load_kw", baseline_b_load),
    )
    for house_key, profile_key, baseline_kwh in profile_configs:
        house = houses.get(house_key, {}) if isinstance(houses, dict) else {}
        digital_twin = house.get("digital_twin_profile") if isinstance(house, dict) else None
        if not isinstance(digital_twin, dict):
            continue

        energy_key = (
            "daily_production_kwh"
            if profile_key == "house_a_solar_kw"
            else "daily_consumption_kwh"
        )
        target_kwh = digital_twin.get(energy_key)
        if (
            isinstance(target_kwh, bool)
            or not isinstance(target_kwh, (int, float))
            or not math.isfinite(float(target_kwh))
            or float(target_kwh) < 0.0
            or baseline_kwh <= 0.0
        ):
            continue
        personalized[profile_key] = round(
            float(personalized[profile_key]) * float(target_kwh) / baseline_kwh,
            3,
        )

    return personalized


def is_load_shedding_window(sim_time: str) -> bool:
    return LOAD_SHEDDING_START <= sim_time < LOAD_SHEDDING_END


def is_peak_arbitrage_window(sim_time: str) -> bool:
    return PEAK_START <= sim_time < PEAK_END


def plan_evening_peak_arbitrage(
    state: Dict[str, Any],
    current_profile: Dict[str, Any],
    active_scenario: str = "NONE",
) -> Dict[str, Any]:
    """Forecast the next 18:00-22:00 window and reserve battery for peak and outage loads."""
    current_time = str(current_profile.get("sim_time", "06:00"))
    houses = state.get("houses", {})
    house_a = houses.get("house_a", {}) if isinstance(houses, dict) else {}
    configured_guardrail = float(house_a.get("min_battery_guardrail", 30.0))
    guardrail_kwh = HOUSE_A_BATTERY_KWH * max(0.0, min(100.0, configured_guardrail)) / 100.0
    configured_donation = max(1.0, float(house_a.get("masjid_donation_kwh") or 0.0))

    running_deficit_kwh = 0.0
    peak_reserve_kwh = 0.0
    peak_demand_kwh = 0.0
    outage_demand_kwh = 0.0
    avoided_cost_pkr = 0.0
    current_step = int(current_profile.get("step_index", state.get("grid", {}).get("step_index", 0)))
    forecast_started = False

    if current_time < PEAK_END:
        for offset in range(1, 49):
            step_index = (current_step + offset) % 48
            forecast = apply_digital_twin_profile(state, get_step_profile(step_index))
            forecast, _ = apply_scenario_modifiers(forecast, active_scenario)
            forecast_time = str(forecast["sim_time"])
            if forecast_time < current_time:
                break
            if not forecast_started and PEAK_START <= forecast_time < PEAK_END:
                forecast_started = True
            if forecast_started:
                if forecast_time >= PEAK_END:
                    break
                net_kwh = (
                    float(forecast["house_a_load_kw"])
                    - float(forecast["house_a_solar_kw"])
                ) * STEP_HOURS
                if net_kwh >= 0.0:
                    running_deficit_kwh += net_kwh
                    rate = DIESEL_BACKUP_PKR if is_load_shedding_window(forecast_time) else 65.0
                    avoided_cost_pkr += net_kwh * rate
                    peak_demand_kwh += net_kwh
                    if is_load_shedding_window(forecast_time):
                        outage_demand_kwh += net_kwh
                else:
                    running_deficit_kwh = max(0.0, running_deficit_kwh + net_kwh)
                peak_reserve_kwh = max(peak_reserve_kwh, running_deficit_kwh)

    donation_ahead_kwh = configured_donation if current_time <= "15:00" else 0.0
    if not forecast_started:
        donation_ahead_kwh = 0.0
    target_reserve_kwh = min(
        HOUSE_A_BATTERY_KWH,
        max(
            guardrail_kwh + peak_reserve_kwh + donation_ahead_kwh,
            guardrail_kwh
            + (
                HOUSE_A_BATTERY_KWH * PREDICTIVE_OUTAGE_RESERVE_PCT / 100.0
                if current_time < LOAD_SHEDDING_START and outage_demand_kwh > 0.0
                else 0.0
            ),
        ),
    )
    current_battery_kwh = (
        max(0.0, min(100.0, float(house_a.get("battery_pct", 50.0))))
        / 100.0
        * HOUSE_A_BATTERY_KWH
    )

    return {
        "active": forecast_started,
        "peak_window": f"{PEAK_START}-{PEAK_END}",
        "load_shedding_window": f"{LOAD_SHEDDING_START}-{LOAD_SHEDDING_END}",
        "forecast_peak_demand_kwh": round(peak_demand_kwh, 3),
        "forecast_load_shedding_kwh": round(outage_demand_kwh, 3),
        "required_peak_reserve_kwh": round(peak_reserve_kwh, 3),
        "planned_masjid_kwh": round(donation_ahead_kwh, 3),
        "base_guardrail_kwh": round(guardrail_kwh, 3),
        "target_battery_kwh": round(target_reserve_kwh, 3),
        "reserve_gap_kwh": round(max(0.0, target_reserve_kwh - current_battery_kwh), 3),
        "estimated_avoided_cost_pkr": round(avoided_cost_pkr, 2),
        "estimated_seller_net_if_sold_now_pkr": round(
            peak_reserve_kwh * SELLER_NET_PKR, 2
        ),
    }


def build_step_profile_with_weather(
    state: Dict[str, Any],
    step_index: int,
    active_scenario: str,
) -> Tuple[Dict[str, Any], float, Dict[str, Any]]:
    """Load 30-min profile grounded in live Open-Meteo solar yield and apply scenario modifiers.

    Returns (modified_profile, injected_leak_kw, weather_snapshot) without mutating cached weather.
    """
    grid_obj = state.get("grid") if isinstance(state, dict) else None
    grid_weather = grid_obj.get("weather") if isinstance(grid_obj, dict) else None
    active_city = (
        str(grid_weather.get("city"))
        if isinstance(grid_weather, dict) and grid_weather.get("city")
        else weather_service.get_default_city()
    )
    use_live_weather = (
        str(grid_weather.get("source")) != "clear-sky-demo"
        if isinstance(grid_weather, dict)
        else True
    )

    base_profile = get_step_profile(step_index)
    step_weather = weather_service.get_step_weather(
        active_city, step_index, use_live_weather=use_live_weather
    )
    base_profile["house_a_solar_kw"] = float(step_weather["solar_kw"])

    profile, injected_leak_kw = apply_scenario_modifiers(base_profile, active_scenario)
    weather_snapshot = weather_service.to_weather_snapshot(step_weather)

    if (active_scenario or "NONE").strip().upper() == "CLOUD_DROP":
        weather_snapshot["cloud_cover_pct"] = round(
            min(100.0, max(85.0, float(weather_snapshot["cloud_cover_pct"]) + 50.0)),
            1,
        )
        weather_snapshot["irradiance_wm2"] = round(float(weather_snapshot["irradiance_wm2"]) * 0.35, 1)
        if weather_snapshot["irradiance_wm2"] > 0.0:
            weather_snapshot["trend"] = "DROPPING"

    return profile, injected_leak_kw, weather_snapshot


def run_kirchhoff_check(
    house_a_net_kw: float,
    house_b_load_kw: float,
    injected_leak_kw: float,
) -> Dict[str, Any]:
    """Verify feeder energy balance and detect unmetered Kunda leaks or transformer overload."""
    metered_supply_kw = round(max(0.0, float(house_a_net_kw)), 3)
    metered_demand_kw = round(max(0.0, float(house_b_load_kw)) + max(0.0, -float(house_a_net_kw)), 3)
    expected_transformer_kw = round(metered_demand_kw - metered_supply_kw, 3)
    actual_transformer_kw = round(expected_transformer_kw + float(injected_leak_kw), 3)

    leak_kw = round(abs(actual_transformer_kw - expected_transformer_kw), 3)
    detected = leak_kw > KUNDA_THRESHOLD_KW
    transformer_load_pct = round(min(150.0, (abs(actual_transformer_kw) / TRANSFORMER_RATED_KW) * 100.0), 1)
    overload = transformer_load_pct >= TRANSFORMER_CAP_PCT

    if detected:
        diagnostic = (
            f"Kirchhoff mismatch: expected {expected_transformer_kw:.2f} kW, "
            f"actual {actual_transformer_kw:.2f} kW ({leak_kw:.2f} kW unmetered leak; "
            f"transformer at {transformer_load_pct:.1f}%)."
        )
    elif overload:
        diagnostic = (
            f"Transformer load {transformer_load_pct:.1f}% meets/exceeds {TRANSFORMER_CAP_PCT:.0f}% cap "
            f"(actual draw {actual_transformer_kw:.2f} kW)."
        )
    else:
        diagnostic = (
            f"Feeder balanced: supply {metered_supply_kw:.2f} kW, demand {metered_demand_kw:.2f} kW, "
            f"transformer {transformer_load_pct:.1f}%."
        )

    return {
        "detected": detected,
        "leak_kw": leak_kw,
        "transformer_load_pct": transformer_load_pct,
        "overload": overload,
        "metered_supply_kw": metered_supply_kw,
        "metered_demand_kw": metered_demand_kw,
        "expected_transformer_kw": expected_transformer_kw,
        "actual_transformer_kw": actual_transformer_kw,
        "diagnostic": diagnostic,
    }


def _consume_supply(
    surplus_kwh: float,
    batt_kwh: float,
    reserve_kwh: float,
    needed_kwh: float,
    max_battery_draw_kwh: float,
) -> Tuple[float, float, float]:
    """Use solar first, then bounded battery energy above the active reserve."""
    from_surplus = min(surplus_kwh, needed_kwh)
    surplus_kwh -= from_surplus
    rem = needed_kwh - from_surplus

    available_battery = min(
        max(0.0, batt_kwh - reserve_kwh),
        max(0.0, max_battery_draw_kwh),
    )
    from_batt = min(available_battery, rem)
    batt_kwh -= from_batt

    return max(0.0, surplus_kwh), max(0.0, batt_kwh), from_batt


def step_microgrid_deterministic(
    state: Dict[str, Any],
    step_delta: int = 1,
    proposed_trade_kwh: Optional[float] = None,
    clearing_price: float = P2P_CLEARING_PKR,
    guardian_approved: bool = True,
    profile_override: Optional[Dict[str, Any]] = None,
    injected_leak_kw: Optional[float] = None,
    battery_reserve_kwh: Optional[float] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """Advance microgrid by step_delta (30-min steps) with exact zero-leak physics & accounting."""
    next_state = copy.deepcopy(state)
    grid = next_state["grid"]
    houses = next_state["houses"]
    house_a = houses["house_a"]
    house_b = houses["house_b"]
    masjid = houses["masjid"]
    metrics = next_state["society_metrics"]

    new_step_index = (int(grid.get("step_index", 0)) + int(step_delta)) % 48
    active_scenario = str(grid.get("active_scenario", "NONE") or "NONE")

    if profile_override is None:
        built_profile, built_leak_kw, weather_snapshot = build_step_profile_with_weather(
            next_state, new_step_index, active_scenario
        )
        profile = apply_digital_twin_profile(state, built_profile)
        profile["weather_snapshot"] = weather_snapshot
        effective_leak_kw = (
            built_leak_kw if injected_leak_kw is None else float(injected_leak_kw)
        )
    else:
        profile = copy.deepcopy(profile_override)
        _, scenario_leak_kw = apply_scenario_modifiers(profile, active_scenario)
        effective_leak_kw = (
            scenario_leak_kw if injected_leak_kw is None else float(injected_leak_kw)
        )

    sim_time = str(profile["sim_time"])
    wapda_tariff = float(profile["wapda_tariff_pkr"])
    solar_export_rate = float(profile.get("solar_export_pkr", SOLAR_EXPORT_PKR))

    house_a_solar_kw = float(profile["house_a_solar_kw"])
    house_a_load_kw = float(profile["house_a_load_kw"])
    house_b_solar_kw = float(profile.get("house_b_solar_kw", 0.0))
    house_b_load_kw = float(profile["house_b_load_kw"])

    house_a_net_kw = house_a_solar_kw - house_a_load_kw
    kirchhoff = run_kirchhoff_check(house_a_net_kw, house_b_load_kw, effective_leak_kw)

    # House A battery state (single update per step, strictly clamped [0, 100])
    batt_a_pct = max(0.0, min(100.0, float(house_a.get("battery_pct", 50.0))))
    min_guardrail_pct = max(0.0, min(100.0, float(house_a.get("min_battery_guardrail", 30.0))))
    batt_a_kwh = (batt_a_pct / 100.0) * HOUSE_A_BATTERY_KWH
    min_guardrail_kwh = (min_guardrail_pct / 100.0) * HOUSE_A_BATTERY_KWH
    strategic_reserve_kwh = max(
        min_guardrail_kwh,
        min(
            HOUSE_A_BATTERY_KWH,
            float(battery_reserve_kwh)
            if battery_reserve_kwh is not None
            else min_guardrail_kwh,
        ),
    )
    battery_discharge_remaining_kwh = HOUSE_A_MAX_DISCHARGE_KW * STEP_HOURS

    wallet_a = max(0.0, float(house_a.get("wallet_pkr", 1000.0)))
    baseline_a = max(0.0, float(house_a.get("wapda_baseline_pkr", 1000.0)))
    wallet_b = max(0.0, float(house_b.get("wallet_pkr", 5000.0)))

    net_a_kwh = house_a_net_kw * STEP_HOURS
    surplus_kwh = 0.0
    grid_import_a_kwh = 0.0
    grid_export_a_kwh = 0.0
    grid_import_b_kwh = 0.0

    if net_a_kwh >= 0.0:
        surplus_kwh = net_a_kwh
        # Keep House A battery protected up to min_guardrail_kwh before sharing/selling
        if batt_a_kwh < min_guardrail_kwh and surplus_kwh > 0.0:
            top_up = min(surplus_kwh, min_guardrail_kwh - batt_a_kwh)
            batt_a_kwh += top_up
            surplus_kwh -= top_up
    else:
        deficit_a_kwh = -net_a_kwh
        avail_batt = max(0.0, batt_a_kwh - strategic_reserve_kwh)
        used_batt = min(avail_batt, deficit_a_kwh, battery_discharge_remaining_kwh)
        batt_a_kwh -= used_batt
        battery_discharge_remaining_kwh -= used_batt
        grid_import_a_kwh = deficit_a_kwh - used_batt
        if grid_import_a_kwh > 0.0:
            import_rate = DIESEL_BACKUP_PKR if is_load_shedding_window(sim_time) else wapda_tariff
            import_cost_a = round(grid_import_a_kwh * import_rate, 2)
            wallet_a = round(max(0.0, wallet_a - import_cost_a), 2)
            baseline_a = round(max(0.0, baseline_a - import_cost_a), 2)

    # --- Masjid Mode Deduction (15:00 window or MASJID_MODE scenario) ---
    donated_kwh = 0.0
    is_masjid_window = (sim_time == "15:00") or (active_scenario.upper() == "MASJID_MODE")
    if is_masjid_window:
        charity_reserve_kwh = (
            min_guardrail_kwh
            if is_peak_arbitrage_window(sim_time)
            else strategic_reserve_kwh
        )
        available_for_charity = surplus_kwh + min(
            max(0.0, batt_a_kwh - charity_reserve_kwh),
            battery_discharge_remaining_kwh,
        )
        if available_for_charity > 0.0:
            configured_pledge = float(house_a.get("masjid_donation_kwh") or 0.0)
            target_donation = max(1.0, configured_pledge) if configured_pledge > 0.0 else 1.0
            donated_kwh = round(min(available_for_charity, target_donation), 4)
            if donated_kwh > 0.0:
                surplus_kwh, batt_a_kwh, battery_drawn = _consume_supply(
                    surplus_kwh,
                    batt_a_kwh,
                    charity_reserve_kwh,
                    donated_kwh,
                    battery_discharge_remaining_kwh,
                )
                battery_discharge_remaining_kwh -= battery_drawn
                masjid["total_donated_kwh"] = round(
                    float(masjid.get("total_donated_kwh", 0.0)) + donated_kwh, 4
                )
                house_a["masjid_donation_kwh"] = round(donated_kwh, 4)

    # --- P2P Trade Settlement ---
    eff_price, seller_net, society_fee, platform_fee = compute_clearing_split(clearing_price)
    house_b_demand_kwh = max(0.0, (house_b_load_kw - house_b_solar_kw) * STEP_HOURS)
    max_buy_price = float(house_b.get("max_buy_price_pkr", 45.0))
    trade_reserve_kwh = (
        min_guardrail_kwh
        if is_peak_arbitrage_window(sim_time)
        else strategic_reserve_kwh
    )

    traded_kwh = 0.0
    settlement_approved = guardian_approved and not bool(kirchhoff["detected"])
    if settlement_approved and eff_price <= max_buy_price and house_b_demand_kwh > 0.0:
        transformer_trade_headroom_kwh = max(
            0.0,
            (
                (TRANSFORMER_SAFE_CAP_PCT / 100.0) * TRANSFORMER_RATED_KW
                - abs(float(kirchhoff["actual_transformer_kw"]))
            )
            * STEP_HOURS,
        )
        available_supply_kwh = max(0.0, surplus_kwh) + min(
            max(0.0, batt_a_kwh - trade_reserve_kwh),
            battery_discharge_remaining_kwh,
        )
        max_affordable_kwh = (wallet_b / eff_price) if eff_price > 0.0 else 0.0
        max_tradeable_kwh = min(
            available_supply_kwh,
            house_b_demand_kwh,
            max_affordable_kwh,
            transformer_trade_headroom_kwh,
        )

        if proposed_trade_kwh is not None:
            raw_trade_kwh = min(max(0.0, float(proposed_trade_kwh)), max_tradeable_kwh)
        else:
            raw_trade_kwh = max_tradeable_kwh

        traded_kwh = round(max(0.0, raw_trade_kwh), 4)
        while traded_kwh > 0.0 and round(traded_kwh * eff_price, 2) > round(wallet_b, 2):
            traded_kwh = round(max(0.0, traded_kwh - 0.0001), 4)

        if traded_kwh > 0.0:
            surplus_kwh, batt_a_kwh, battery_drawn = _consume_supply(
                surplus_kwh,
                batt_a_kwh,
                trade_reserve_kwh,
                traded_kwh,
                battery_discharge_remaining_kwh,
            )
            battery_discharge_remaining_kwh -= battery_drawn

            buyer_cost_pkr = round(traded_kwh * eff_price, 4)
            society_rev_pkr = round(traded_kwh * society_fee, 4)
            platform_rev_pkr = round(traded_kwh * platform_fee, 4)
            seller_rev_pkr = round(buyer_cost_pkr - society_rev_pkr - platform_rev_pkr, 4)

            wallet_a = round(wallet_a + seller_rev_pkr, 4)
            baseline_a = round(baseline_a + round(traded_kwh * solar_export_rate, 2), 2)
            wallet_b = round(max(0.0, wallet_b - buyer_cost_pkr), 4)

            buyer_backup_rate = (
                DIESEL_BACKUP_PKR if is_load_shedding_window(sim_time) else wapda_tariff
            )
            buyer_savings_pkr = round(max(0.0, buyer_backup_rate - eff_price) * traded_kwh, 2)
            house_b["saved_vs_grid_pkr"] = round(
                float(house_b.get("saved_vs_grid_pkr", 0.0)) + buyer_savings_pkr, 2
            )

            metrics["total_kwh_traded"] = round(
                float(metrics.get("total_kwh_traded", 0.0)) + traded_kwh, 4
            )
            metrics["society_transit_revenue_pkr"] = round(
                float(metrics.get("society_transit_revenue_pkr", 0.0)) + society_rev_pkr, 4
            )
            metrics["echogrid_platform_fee_pkr"] = round(
                float(metrics.get("echogrid_platform_fee_pkr", 0.0)) + platform_rev_pkr, 4
            )
            metrics["co2_saved_kg"] = round(
                float(metrics.get("co2_saved_kg", 0.0)) + (traded_kwh * CO2_KG_PER_KWH), 4
            )

    # --- Remaining House A Surplus -> Charge Battery -> Export at 11.0 PKR/kWh ---
    if surplus_kwh > 0.0:
        battery_room_kwh = max(0.0, HOUSE_A_BATTERY_KWH - batt_a_kwh)
        charge_kwh = min(surplus_kwh, battery_room_kwh)
        batt_a_kwh += charge_kwh
        surplus_kwh -= charge_kwh

        if surplus_kwh > 0.0:
            grid_export_a_kwh = surplus_kwh
            export_rev = round(surplus_kwh * solar_export_rate, 2)
            wallet_a = round(wallet_a + export_rev, 2)
            baseline_a = round(baseline_a + export_rev, 2)

    # --- Remaining House B Deficit -> Grid Buy at wapda_tariff ---
    remaining_b_kwh = max(0.0, house_b_demand_kwh - traded_kwh)
    if remaining_b_kwh > 0.0:
        grid_import_b_kwh = remaining_b_kwh
        grid_rate_b = DIESEL_BACKUP_PKR if is_load_shedding_window(sim_time) else wapda_tariff
        grid_cost_b = round(remaining_b_kwh * grid_rate_b, 2)
        wallet_b = round(max(0.0, wallet_b - grid_cost_b), 2)

    # --- Finalize House State (single clamped battery update) ---
    house_a["solar_kw"] = round(house_a_solar_kw, 2)
    house_a["load_kw"] = round(house_a_load_kw, 2)
    house_a["intake_kw"] = round(grid_import_a_kwh / STEP_HOURS, 3)
    house_a["export_kw"] = round((traded_kwh + grid_export_a_kwh) / STEP_HOURS, 3)
    house_a["battery_pct"] = round(max(0.0, min(100.0, (batt_a_kwh / HOUSE_A_BATTERY_KWH) * 100.0)), 2)
    house_a["wallet_pkr"] = round(wallet_a, 2)
    house_a["wapda_baseline_pkr"] = round(baseline_a, 2)

    house_b["solar_kw"] = round(house_b_solar_kw, 2)
    house_b["load_kw"] = round(house_b_load_kw, 2)
    house_b["intake_kw"] = round((traded_kwh + grid_import_b_kwh) / STEP_HOURS, 3)
    house_b["export_kw"] = 0.0
    house_b["battery_pct"] = round(max(0.0, min(100.0, float(house_b.get("battery_pct", 20.0)))), 2)
    house_b["wallet_pkr"] = round(wallet_b, 2)

    # --- Grid & Kunda Status ---
    dispatched_kw = traded_kwh / STEP_HOURS
    transformer_kw_after_dispatch = abs(float(kirchhoff["actual_transformer_kw"])) + dispatched_kw
    t_load_pct = round(
        min(150.0, (transformer_kw_after_dispatch / TRANSFORMER_RATED_KW) * 100.0),
        1,
    )
    if kirchhoff["detected"]:
        grid_status = "ISOLATED"
        isolated_node: Optional[str] = "feeder_tap_unknown"
    elif t_load_pct >= 95.0:
        grid_status = "CRITICAL"
        isolated_node = None
    elif t_load_pct >= TRANSFORMER_CAP_PCT:
        grid_status = "THROTTLED"
        isolated_node = None
    elif t_load_pct >= 65.0:
        grid_status = "WARNING"
        isolated_node = None
    else:
        grid_status = "NORMAL"
        isolated_node = None

    grid["sim_time"] = sim_time
    grid["step_index"] = new_step_index
    grid["wapda_tariff_pkr"] = wapda_tariff
    grid["solar_export_pkr"] = solar_export_rate
    grid["p2p_clearing_pkr"] = eff_price
    grid["transformer_load_pct"] = t_load_pct
    grid["transformer_cap_pct"] = TRANSFORMER_CAP_PCT
    grid["status"] = grid_status
    grid["weather"] = profile.get("weather_snapshot", grid.get("weather"))
    grid["kunda_alert"] = {
        "detected": bool(kirchhoff["detected"]),
        "leak_kw": float(kirchhoff["leak_kw"]),
        "isolated_node": isolated_node,
        "explanation": kirchhoff["diagnostic"] if (kirchhoff["detected"] or kirchhoff["overload"]) else "",
    }

    next_state["active_trade"] = {
        "from": "house_a",
        "to": "house_b",
        "kwh": traded_kwh,
        "clearing_price_pkr": eff_price,
        "seller_net_pkr": seller_net,
        "society_fee_pkr": society_fee,
        "platform_fee_pkr": platform_fee,
        "approved_by_guardian": bool(settlement_approved),
        "timestamp": sim_time,
    }

    # --- Build Clean Log Events ---
    log_events: List[Dict[str, Any]] = []
    if kirchhoff["detected"]:
        log_events.append(
            {
                "time": sim_time,
                "agent": "GRID_GUARDIAN",
                "action": "KUNDA_ISOLATE",
                "message": kirchhoff["diagnostic"],
            }
        )
    if donated_kwh > 0.0:
        log_events.append(
            {
                "time": sim_time,
                "agent": "PROSUMER_14A",
                "action": "MASJID_DONATION",
                "message": (
                    f"Donated {donated_kwh:.2f} kWh to Sector C Jamia Masjid "
                    f"(total {masjid['total_donated_kwh']:.2f} kWh)."
                ),
            }
        )
    if traded_kwh > 0.0:
        log_events.append(
            {
                "time": sim_time,
                "agent": "GRID_GUARDIAN",
                "action": "P2P_SETTLED",
                "message": (
                    f"Settled {traded_kwh:.2f} kWh House 14-A -> Plaza 4-B @ Rs {eff_price:.1f}/kWh "
                    f"(Transformer {t_load_pct:.1f}%)."
                ),
            }
        )
    if not log_events:
        log_events.append(
            {
                "time": sim_time,
                "agent": "GRID_GUARDIAN",
                "action": "TICK",
                "message": (
                    f"Stepped to {sim_time}: A solar {house_a_solar_kw:.2f} kW / load {house_a_load_kw:.2f} kW, "
                    f"B load {house_b_load_kw:.2f} kW, transformer {t_load_pct:.1f}%."
                ),
            }
        )

    return next_state, log_events
