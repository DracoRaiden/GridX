"""Groq-powered tool-calling 3-agent microgrid orchestrator for Echo-Grid.

Coordinates:
1. ProsumerAgent (House 14-A Solar Villa | GROQ_PRIMARY_MODEL)
2. ConsumerAgent (Plaza Shop 4-B Workshop | GROQ_PRIMARY_MODEL)
3. GridGuardianAgent (Society Feeder Checker | GROQ_GUARDIAN_MODEL)

All physical accounting (PKR clearing splits, battery bounds, Masjid deductions,
and non-negative wallet guards) is settled through backend/physics.py.
"""

from __future__ import annotations

import copy
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

from firebase_manager import MAX_DISPATCH_TICKETS_RETAINED
from llm_client import GroqLLMClient, llm_client as default_llm_client
import physics
from solar_weather import get_current_weather, ground_solar_profile
from generate_data import get_step_profile
from schemas import (
    ActiveTrade,
    AgentLog,
    FirebaseRootState,
    ScenarioResponse,
    ScenarioType,
    SimResetResponse,
    SimTickResponse,
    build_initial_firebase_state,
)
import weather_service

logger = logging.getLogger(__name__)

DIESEL_BACKUP_PKR: float = physics.DIESEL_BACKUP_PKR
MIN_ASK_PKR: float = 35.0
MAX_ASK_PKR: float = 48.0
DISPATCH_TICKET_RETENTION: int = MAX_DISPATCH_TICKETS_RETAINED


def _make_agent_receipt(
    agent: str,
    inputs: Dict[str, Any],
    outputs: Dict[str, Any],
    rationale: str,
    tool_calls: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    calls = list(tool_calls or [])
    if not calls:
        calls = [
            {
                "tool_name": "deterministic_policy_evaluation",
                "inputs": inputs,
                "outputs": outputs,
                "status": "success",
            }
        ]
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "agent": agent,
        "inputs": inputs,
        "outputs": outputs,
        "rationale": rationale,
        "status": "success",
        "tool_calls": calls,
    }

# ---------------------------------------------------------------------------
# Strictly Static System Prompts (index 0 for Groq prompt caching)
# ---------------------------------------------------------------------------

PROSUMER_SYSTEM_PROMPT: str = (
    "You are ProsumerAgent for House 14-A (Solar Villa) in a 2026 KP Pakistan private society microgrid. "
    "You MUST call check_surplus_and_battery_guardrail, get_market_benchmarks, and "
    "plan_evening_peak_arbitrage before deciding. "
    "Never offer more kWh than sellable_kwh and never violate min_battery_guardrail. "
    "Respect the planner's offerable_kwh and reserve the modeled evening energy for the 18:00-22:00 "
    "Rs. 65 peak and 19:00-21:00 load-shedding window. "
    "Factor in cloud_cover_pct and next-hour irradiance trend: if trend=='DROPPING' or cloud_cover_pct>=60, "
    "keep a slightly safer battery buffer before offering surplus. "
    "Cite the city and irradiance/cloud reading concisely in reasoning "
    "(e.g. 'Open-Meteo Swabi: 642 W/m², 15% clouds (STABLE) -> offering 2.1 kWh @ Rs 40/kWh'). "
    "Use ask_price_pkr=40.0 (30.50 seller net + 8.00 society + 1.50 platform) unless extreme conditions justify 35.0-48.0. "
    "If charity_active is true, prioritize Masjid donation and set action='DONATE_MASJID' while offering remaining sellable_kwh. "
    "Return ONLY valid JSON: "
    '{"action":"OFFER_P2P|DONATE_MASJID|HOLD_BATTERY|EXPORT_GRID","offer_kwh":0.0,"ask_price_pkr":40.0,"reasoning":"concise 1-sentence reason with city, irradiance/clouds, and exact numbers"}'
)

CONSUMER_SYSTEM_PROMPT: str = (
    "You are ConsumerAgent for Plaza Shop 4-B (Workshop) in a 2026 KP Pakistan private society microgrid. "
    "You MUST call evaluate_offer_vs_grid before deciding. "
    "Never exceed max_buy_price_pkr or wallet affordability. During 19:00-21:00 load shedding, "
    "compare a local offer with Rs. 95/kWh diesel backup while respecting the same buy cap. "
    "If within_price_cap is true and ask_price_pkr < backup_tariff_pkr and recommended_kwh > 0, "
    "set action='ACCEPT_P2P', accepted_kwh=recommended_kwh, and clearing_price_pkr=ask_price_pkr. "
    "Return ONLY valid JSON: "
    '{"action":"ACCEPT_P2P|COUNTER_P2P|BUY_GRID","accepted_kwh":0.0,"clearing_price_pkr":40.0,"reasoning":"concise 1-sentence reason with exact numbers"}'
)

GUARDIAN_SYSTEM_PROMPT: str = (
    "You are GridGuardianAgent for the private society feeder and transformer protection system. "
    "You MUST call run_kirchhoff_audit and check_transformer_thermal_cap before deciding. "
    "If kirchhoff detected is true (leak_kw > 0.5 kW), you MUST return action='BLOCK_KUNDA_THEFT', "
    "approved=false, isolate_node='Feeder Tap C'. "
    "If transformer overload is true (load >= 80.0%), you MUST return action='THROTTLE_OVERLOAD', approved=false. "
    "Otherwise approve safe P2P trades (action='APPROVE_TRADE', approved=true, isolate_node=null) or MONITOR when no trade. "
    "Return ONLY valid JSON: "
    '{"action":"APPROVE_TRADE|BLOCK_KUNDA_THEFT|THROTTLE_OVERLOAD|MONITOR","approved":true,"isolate_node":null,"reasoning":"concise 1-sentence reason with exact numbers"}'
)


# ---------------------------------------------------------------------------
# OpenAI/Groq Tool Schemas
# ---------------------------------------------------------------------------

PROSUMER_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "check_surplus_and_battery_guardrail",
            "description": (
                "Compute exact sellable kWh above House 14-A min_battery_guardrail and "
                "whether 15:00 or MASJID_MODE charity deduction applies."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_market_benchmarks",
            "description": (
                "Return 2026 net-billing solar export rate (11.0 PKR/kWh), current WAPDA tariff, "
                "society transit fee (8.0), platform fee (1.5), and 40.0 PKR P2P clearing benchmark."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plan_evening_peak_arbitrage",
            "description": (
                "Look ahead across the 18:00-22:00 peak, preserve the Masjid pledge and "
                "House 14-A battery reserve for 19:00-21:00 load shedding, and report safe offerable energy."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
]

CONSUMER_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "evaluate_offer_vs_grid",
            "description": (
                "Compare a P2P offer against max_buy_price_pkr, current WAPDA tariff, "
                "diesel backup (95.0 PKR/kWh), and House B wallet affordability."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "offer_kwh": {"type": "number", "description": "Offered energy in kWh"},
                    "ask_price_pkr": {"type": "number", "description": "Seller ask price in PKR/kWh"},
                },
                "required": ["offer_kwh", "ask_price_pkr"],
            },
        },
    }
]

GUARDIAN_TOOLS: List[Dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "run_kirchhoff_audit",
            "description": "Run Kirchhoff feeder balance audit to detect unmetered Kunda leaks > 0.5 kW.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "check_transformer_thermal_cap",
            "description": "Check society feeder load against the 80.0% transformer thermal cap.",
            "parameters": {
                "type": "object",
                "properties": {
                    "proposed_trade_kwh": {
                        "type": "number",
                        "description": "Proposed P2P trade energy in kWh for this 30-min step",
                    }
                },
                "required": [],
            },
        },
    },
]


def _safe_float(value: Any, default: float) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _compute_prosumer_telemetry(
    state: Dict[str, Any],
    profile: Dict[str, Any],
    active_scenario: str,
) -> Dict[str, Any]:
    """Mirror physics.py energy availability and Masjid deduction without mutating state."""
    house_a = state["houses"]["house_a"]
    sim_time = str(profile["sim_time"])
    solar_kw = float(profile["house_a_solar_kw"])
    load_kw = float(profile["house_a_load_kw"])
    net_a_kw = solar_kw - load_kw
    net_a_kwh = net_a_kw * physics.STEP_HOURS

    batt_pct = _clamp(float(house_a.get("battery_pct", 50.0)), 0.0, 100.0)
    min_guardrail_pct = _clamp(float(house_a.get("min_battery_guardrail", 30.0)), 0.0, 100.0)
    batt_kwh = (batt_pct / 100.0) * physics.HOUSE_A_BATTERY_KWH
    min_guardrail_kwh = (min_guardrail_pct / 100.0) * physics.HOUSE_A_BATTERY_KWH
    discharge_remaining_kwh = physics.HOUSE_A_MAX_DISCHARGE_KW * physics.STEP_HOURS

    surplus_kwh = 0.0
    if net_a_kwh >= 0.0:
        surplus_kwh = net_a_kwh
        if batt_kwh < min_guardrail_kwh and surplus_kwh > 0.0:
            top_up = min(surplus_kwh, min_guardrail_kwh - batt_kwh)
            batt_kwh += top_up
            surplus_kwh -= top_up
    else:
        deficit_kwh = -net_a_kwh
        avail_batt = max(0.0, batt_kwh - min_guardrail_kwh)
        used_batt = min(avail_batt, deficit_kwh, discharge_remaining_kwh)
        batt_kwh -= used_batt
        discharge_remaining_kwh -= used_batt

    charity_active = (sim_time == "15:00") or (active_scenario.upper() == "MASJID_MODE")
    masjid_donation_kwh = 0.0
    if charity_active:
        avail_charity = surplus_kwh + min(
            max(0.0, batt_kwh - min_guardrail_kwh),
            discharge_remaining_kwh,
        )
        if avail_charity > 0.0:
            configured = float(house_a.get("masjid_donation_kwh") or 0.0)
            target = max(1.0, configured) if configured > 0.0 else 1.0
            masjid_donation_kwh = round(min(avail_charity, target), 4)
            from_surplus = min(surplus_kwh, masjid_donation_kwh)
            surplus_kwh -= from_surplus
            rem = masjid_donation_kwh - from_surplus
            if rem > 0.0:
                charity_draw = min(
                    max(0.0, batt_kwh - min_guardrail_kwh),
                    rem,
                    discharge_remaining_kwh,
                )
                batt_kwh -= charity_draw
                discharge_remaining_kwh -= charity_draw

    batt_above_guardrail_kwh = max(0.0, batt_kwh - min_guardrail_kwh)
    dispatchable_battery_kwh = min(batt_above_guardrail_kwh, discharge_remaining_kwh)
    sellable_kwh = round(max(0.0, surplus_kwh + dispatchable_battery_kwh), 4)

    return {
        "sim_time": sim_time,
        "solar_kw": round(solar_kw, 2),
        "load_kw": round(load_kw, 2),
        "net_solar_kwh": round(net_a_kwh, 4),
        "live_surplus_kwh": round(max(0.0, surplus_kwh), 4),
        "battery_pct": round(batt_pct, 2),
        "min_battery_guardrail_pct": round(min_guardrail_pct, 2),
        "battery_above_guardrail_kwh": round(batt_above_guardrail_kwh, 4),
        "dispatchable_battery_kwh": round(dispatchable_battery_kwh, 4),
        "battery_kwh": round(batt_kwh, 4),
        "charity_active": charity_active,
        "masjid_donation_kwh": masjid_donation_kwh,
        "sellable_kwh": sellable_kwh,
    }


# ---------------------------------------------------------------------------
# Agent 1: ProsumerAgent (House 14-A Solar Villa)
# ---------------------------------------------------------------------------


class ProsumerAgent:
    """Autonomous Groq tool-calling agent for House 14-A (Solar Villa)."""

    def __init__(self, llm: GroqLLMClient = default_llm_client) -> None:
        self.llm = llm

    def ground_profile(self, profile: Dict[str, Any], location: str) -> Dict[str, Any]:
        return ground_solar_profile(profile, get_current_weather(location))

    def decide(
        self,
        state: Dict[str, Any],
        profile: Dict[str, Any],
        active_scenario: str,
        weather_snapshot: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        telemetry = _compute_prosumer_telemetry(state, profile, active_scenario)
        peak_plan = physics.plan_evening_peak_arbitrage(state, profile, active_scenario)
        raw_sellable_kwh = float(telemetry["sellable_kwh"])
        if peak_plan["active"]:
            offerable_kwh = max(
                0.0,
                float(telemetry["live_surplus_kwh"])
                + float(telemetry["battery_kwh"])
                - float(peak_plan["target_battery_kwh"]),
            )
            offerable_kwh = min(raw_sellable_kwh, offerable_kwh)
        else:
            offerable_kwh = raw_sellable_kwh
        peak_plan["offerable_kwh"] = round(offerable_kwh, 4)
        telemetry["offerable_kwh"] = round(offerable_kwh, 4)
        telemetry["peak_arbitrage_plan"] = peak_plan
        wapda_tariff = float(profile["wapda_tariff_pkr"])
        house_b_demand_kwh = round(
            max(0.0, (float(profile["house_b_load_kw"]) - float(profile.get("house_b_solar_kw", 0.0))) * physics.STEP_HOURS),
            4,
        )

        if weather_snapshot is None:
            grid_weather = state.get("grid", {}).get("weather")
            city = (
                str(grid_weather.get("city"))
                if isinstance(grid_weather, dict) and grid_weather.get("city")
                else weather_service.get_default_city()
            )
            step_idx = int(profile.get("step_index", state.get("grid", {}).get("step_index", 0)))
            weather_snapshot = weather_service.to_weather_snapshot(
                weather_service.get_step_weather(city, step_idx)
            )

        weather_reading = {
            "city": str(weather_snapshot.get("city", weather_service.get_default_city())),
            "city_label": str(weather_snapshot.get("city_label", "Swabi / Topi (KP)")),
            "irradiance_wm2": float(weather_snapshot.get("irradiance_wm2", 0.0)),
            "cloud_cover_pct": float(weather_snapshot.get("cloud_cover_pct", 0.0)),
            "temperature_c": float(weather_snapshot.get("temperature_c", 20.0)),
            "next_hour_irradiance_wm2": float(weather_snapshot.get("next_hour_irradiance_wm2", 0.0)),
            "next_hour_cloud_cover_pct": float(weather_snapshot.get("next_hour_cloud_cover_pct", 0.0)),
            "trend": str(weather_snapshot.get("trend", "STABLE")),
            "source": str(weather_snapshot.get("source", "synthetic-fallback")),
        }

        benchmarks = {
            "solar_export_pkr": physics.SOLAR_EXPORT_PKR,
            "wapda_tariff_pkr": wapda_tariff,
            "society_transit_fee_pkr": physics.SOCIETY_FEE_PKR,
            "platform_fee_pkr": physics.PLATFORM_FEE_PKR,
            "total_fee_pkr": round(physics.SOCIETY_FEE_PKR + physics.PLATFORM_FEE_PKR, 2),
            "baseline_p2p_ask_pkr": physics.P2P_CLEARING_PKR,
            "seller_net_at_baseline_pkr": physics.SELLER_NET_PKR,
        }

        def check_surplus_and_battery_guardrail() -> Dict[str, Any]:
            return telemetry

        def get_market_benchmarks() -> Dict[str, Any]:
            return benchmarks

        def plan_evening_peak_arbitrage() -> Dict[str, Any]:
            return peak_plan

        tool_registry: Dict[str, Callable[..., Any]] = {
            "check_surplus_and_battery_guardrail": check_surplus_and_battery_guardrail,
            "get_market_benchmarks": get_market_benchmarks,
            "plan_evening_peak_arbitrage": plan_evening_peak_arbitrage,
        }

        compact_snapshot = json.dumps(
            {
                "sim_time": telemetry["sim_time"],
                "scenario": active_scenario,
                "city": weather_reading["city"],
                "irradiance_wm2": weather_reading["irradiance_wm2"],
                "cloud_cover_pct": weather_reading["cloud_cover_pct"],
                "trend": weather_reading["trend"],
                "solar_kw": telemetry["solar_kw"],
                "load_kw": telemetry["load_kw"],
                "battery_pct": telemetry["battery_pct"],
                "min_guardrail_pct": telemetry["min_battery_guardrail_pct"],
                "house_b_demand_kwh": house_b_demand_kwh,
                "wapda_tariff_pkr": wapda_tariff,
                "evening_plan": peak_plan,
                "weather": weather_reading,
            },
            separators=(",", ":"),
        )

        raw_decision = self.llm.run_tool_loop(
            system_prompt=PROSUMER_SYSTEM_PROMPT,
            user_prompt=compact_snapshot,
            tools=PROSUMER_TOOLS,
            tool_registry=tool_registry,
            model=self.llm.primary_model,
            max_rounds=3,
            max_tokens=280,
            temperature=0.2,
        )

        sellable_kwh = float(telemetry["sellable_kwh"])
        effective_sellable_kwh = float(telemetry["offerable_kwh"])
        charity_active = bool(telemetry["charity_active"])
        masjid_kwh = float(telemetry["masjid_donation_kwh"])
        peak_plan_note = ""
        if peak_plan["active"]:
            peak_plan_note = (
                f" Evening look-ahead reserves {peak_plan['target_battery_kwh']:.1f} kWh "
                f"(including {peak_plan['planned_masjid_kwh']:.1f} kWh Masjid pledge) for "
                f"{peak_plan['forecast_load_shedding_kwh']:.1f} kWh forecast load shedding; "
                f"modeled peak/outage avoidance Rs {peak_plan['estimated_avoided_cost_pkr']:.0f} "
                f"vs Rs {peak_plan['estimated_seller_net_if_sold_now_pkr']:.0f} if reserved energy sold now."
            )

        source_tag = (
            "Open-Meteo"
            if weather_reading["source"] == "open-meteo-live"
            else "Clear-Sky Demo"
            if weather_reading["source"] == "clear-sky-demo"
            else "Weather"
        )
        city_short = weather_reading["city_label"].split("/")[0].split("(")[0].strip()
        weather_cite = (
            f"{source_tag} {city_short}: {weather_reading['irradiance_wm2']:.0f} W/m², "
            f"{weather_reading['cloud_cover_pct']:.0f}% clouds ({weather_reading['trend']})"
        )

        if raw_decision is None:
            # Deterministic fallback preserving weather buffer, economic & battery guardrails
            cautious_weather = (
                weather_reading["trend"] == "DROPPING"
                or weather_reading["cloud_cover_pct"] >= 60.0
            )
            if cautious_weather:
                extra_buffer_kwh = 0.05 * physics.HOUSE_A_BATTERY_KWH
                buffered_batt_kwh = max(
                    0.0, float(telemetry["battery_above_guardrail_kwh"]) - extra_buffer_kwh
                )
                weather_limited_kwh = round(
                    max(0.0, float(telemetry["live_surplus_kwh"]) + buffered_batt_kwh),
                    4,
                )
                effective_sellable_kwh = min(effective_sellable_kwh, weather_limited_kwh)

            if effective_sellable_kwh > 0.0 and house_b_demand_kwh > 0.0:
                offer_kwh = round(min(effective_sellable_kwh, house_b_demand_kwh), 4)
                action = "DONATE_MASJID" if (charity_active and masjid_kwh > 0.0) else "OFFER_P2P"
                ask_price = physics.P2P_CLEARING_PKR
                if action == "DONATE_MASJID":
                    reasoning = (
                        f"{weather_cite} | Masjid charity active: pledging {masjid_kwh:.2f} kWh and "
                        f"offering {offer_kwh:.2f} kWh @ Rs {ask_price:.1f}/kWh "
                        f"(battery {telemetry['battery_pct']:.1f}% > {telemetry['min_battery_guardrail_pct']:.0f}% guardrail)."
                    )
                else:
                    buffer_note = " with +5% cloud/drop buffer" if cautious_weather else ""
                    reasoning = (
                        f"{weather_cite} -> offering {offer_kwh:.2f} kWh @ Rs {ask_price:.1f}/kWh"
                        f"{buffer_note} (net Rs {physics.SELLER_NET_PKR:.2f} vs Rs {physics.SOLAR_EXPORT_PKR:.1f} export)."
                    )
            elif charity_active and masjid_kwh > 0.0:
                action = "DONATE_MASJID"
                offer_kwh = 0.0
                ask_price = physics.P2P_CLEARING_PKR
                reasoning = (
                    f"{weather_cite} | Masjid mode active: donating {masjid_kwh:.2f} kWh to Sector C Jamia Masjid "
                    f"(remaining sellable {effective_sellable_kwh:.2f} kWh)."
                )
            else:
                action = "HOLD_BATTERY"
                offer_kwh = 0.0
                ask_price = physics.P2P_CLEARING_PKR
                reasoning = (
                    f"{weather_cite} -> holding battery at {telemetry['battery_pct']:.1f}% "
                    f"(guardrail {telemetry['min_battery_guardrail_pct']:.0f}%, sellable {effective_sellable_kwh:.2f} kWh)."
                )

            decision = {
                "action": action,
                "offer_kwh": offer_kwh,
                "ask_price_pkr": ask_price,
                "reasoning": reasoning + peak_plan_note,
                "source": "deterministic",
            }
            return decision, {
                "telemetry": telemetry,
                "benchmarks": benchmarks,
                "weather": weather_reading,
                "tool_call_receipts": (
                    raw_decision.get("_tool_call_receipts", [])
                    if raw_decision is not None
                    else []
                ),
            }

        # Validate and clamp LLM decision strictly
        valid_actions = {"OFFER_P2P", "DONATE_MASJID", "HOLD_BATTERY", "EXPORT_GRID"}
        action = str(raw_decision.get("action", "OFFER_P2P")).strip().upper()
        if action not in valid_actions:
            action = "OFFER_P2P" if sellable_kwh > 0.0 else "HOLD_BATTERY"

        ask_price = round(
            _clamp(_safe_float(raw_decision.get("ask_price_pkr"), physics.P2P_CLEARING_PKR), MIN_ASK_PKR, MAX_ASK_PKR),
            2,
        )
        raw_offer = _safe_float(
            raw_decision.get("offer_kwh"),
            min(effective_sellable_kwh, house_b_demand_kwh),
        )

        if action in {"HOLD_BATTERY", "EXPORT_GRID"} or effective_sellable_kwh <= 0.0:
            offer_kwh = 0.0
        else:
            if raw_offer <= 0.0 and effective_sellable_kwh > 0.0 and house_b_demand_kwh > 0.0 and action == "OFFER_P2P":
                raw_offer = min(effective_sellable_kwh, house_b_demand_kwh)
            offer_kwh = round(_clamp(raw_offer, 0.0, effective_sellable_kwh), 4)
            if offer_kwh <= 0.0 and action == "OFFER_P2P":
                action = "HOLD_BATTERY"

        if charity_active and masjid_kwh > 0.0 and action != "DONATE_MASJID":
            action = "DONATE_MASJID"

        reasoning = str(raw_decision.get("reasoning", "")).strip() or (
            f"{weather_cite} -> {action} ({offer_kwh:.2f} kWh @ Rs {ask_price:.1f}/kWh; "
            f"offerable {effective_sellable_kwh:.2f} kWh above the active reserve)."
        )
        reasoning += peak_plan_note

        decision = {
            "action": action,
            "offer_kwh": offer_kwh,
            "ask_price_pkr": ask_price,
            "reasoning": reasoning,
            "source": "groq",
        }
        return decision, {
            "telemetry": telemetry,
            "benchmarks": benchmarks,
            "weather": weather_reading,
            "tool_call_receipts": raw_decision.get("_tool_call_receipts", []),
        }


# ---------------------------------------------------------------------------
# Agent 2: ConsumerAgent (Plaza Shop 4-B Workshop)
# ---------------------------------------------------------------------------


class ConsumerAgent:
    """Autonomous Groq tool-calling agent for Plaza Shop 4-B (Workshop)."""

    def __init__(self, llm: GroqLLMClient = default_llm_client) -> None:
        self.llm = llm

    def decide(
        self,
        state: Dict[str, Any],
        profile: Dict[str, Any],
        offer_kwh: float,
        ask_price_pkr: float,
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        house_b = state["houses"]["house_b"]
        wapda_tariff = float(profile["wapda_tariff_pkr"])
        house_b_load_kw = float(profile["house_b_load_kw"])
        house_b_solar_kw = float(profile.get("house_b_solar_kw", 0.0))
        demand_kwh = round(max(0.0, (house_b_load_kw - house_b_solar_kw) * physics.STEP_HOURS), 4)
        max_buy_price = float(house_b.get("max_buy_price_pkr", 45.0))
        wallet_b = max(0.0, float(house_b.get("wallet_pkr", 5000.0)))
        load_shedding_active = physics.is_load_shedding_window(str(profile["sim_time"]))
        backup_tariff = DIESEL_BACKUP_PKR if load_shedding_active else wapda_tariff

        def evaluate_offer_vs_grid(
            offer_kwh: float = offer_kwh,
            ask_price_pkr: float = ask_price_pkr,
        ) -> Dict[str, Any]:
            price = max(0.01, float(ask_price_pkr))
            proposed = max(0.0, float(offer_kwh))
            max_affordable_kwh = round(wallet_b / price, 4)
            recommended_kwh = round(min(proposed, demand_kwh, max_affordable_kwh), 4)
            return {
                "offer_kwh": round(proposed, 4),
                "ask_price_pkr": round(price, 2),
                "max_buy_price_pkr": round(max_buy_price, 2),
                "wapda_tariff_pkr": round(wapda_tariff, 2),
                "diesel_backup_pkr": DIESEL_BACKUP_PKR,
                "backup_tariff_pkr": backup_tariff,
                "load_shedding_active": load_shedding_active,
                "wallet_pkr": round(wallet_b, 2),
                "demand_kwh": demand_kwh,
                "max_affordable_kwh": max_affordable_kwh,
                "recommended_kwh": recommended_kwh,
                "within_price_cap": price <= max_buy_price,
                "savings_vs_wapda_per_kwh": round(wapda_tariff - price, 2),
                "savings_vs_backup_per_kwh": round(backup_tariff - price, 2),
            }

        eval_snapshot = evaluate_offer_vs_grid(offer_kwh, ask_price_pkr)
        tool_registry: Dict[str, Callable[..., Any]] = {
            "evaluate_offer_vs_grid": evaluate_offer_vs_grid,
        }

        compact_snapshot = json.dumps(
            {
                "sim_time": str(profile["sim_time"]),
                "offer_kwh": round(offer_kwh, 4),
                "ask_price_pkr": round(ask_price_pkr, 2),
                "load_kw": round(house_b_load_kw, 2),
                "demand_kwh": demand_kwh,
                "max_buy_price_pkr": max_buy_price,
                "wapda_tariff_pkr": wapda_tariff,
                "backup_tariff_pkr": backup_tariff,
                "load_shedding_active": load_shedding_active,
                "wallet_pkr": round(wallet_b, 2),
            },
            separators=(",", ":"),
        )

        raw_decision = self.llm.run_tool_loop(
            system_prompt=CONSUMER_SYSTEM_PROMPT,
            user_prompt=compact_snapshot,
            tools=CONSUMER_TOOLS,
            tool_registry=tool_registry,
            model=self.llm.primary_model,
            max_rounds=2,
            max_tokens=280,
            temperature=0.2,
        )

        recommended_kwh = float(eval_snapshot["recommended_kwh"])
        within_cap = bool(eval_snapshot["within_price_cap"])

        if raw_decision is None:
            if within_cap and ask_price_pkr < backup_tariff and recommended_kwh > 0.0:
                decision = {
                    "action": "ACCEPT_P2P",
                    "accepted_kwh": recommended_kwh,
                    "clearing_price_pkr": round(ask_price_pkr, 2),
                    "reasoning": (
                        f"Accepted {recommended_kwh:.2f} kWh @ Rs {ask_price_pkr:.1f}/kWh "
                        f"(under Rs {max_buy_price:.1f} cap; saves Rs {backup_tariff - ask_price_pkr:.1f}/kWh "
                        f"vs {'diesel backup' if load_shedding_active else 'grid'} at Rs {backup_tariff:.1f})."
                    ),
                    "source": "deterministic",
                }
            elif not within_cap and recommended_kwh > 0.0 and max_buy_price >= MIN_ASK_PKR:
                counter_price = round(min(max_buy_price, physics.P2P_CLEARING_PKR), 2)
                counter_kwh = round(min(offer_kwh, demand_kwh, wallet_b / counter_price), 4)
                decision = {
                    "action": "COUNTER_P2P",
                    "accepted_kwh": counter_kwh,
                    "clearing_price_pkr": counter_price,
                    "reasoning": (
                        f"Ask Rs {ask_price_pkr:.1f} exceeds Rs {max_buy_price:.1f} cap; "
                        f"countered {counter_kwh:.2f} kWh @ Rs {counter_price:.1f}/kWh."
                    ),
                    "source": "deterministic",
                }
            else:
                decision = {
                    "action": "BUY_GRID",
                    "accepted_kwh": 0.0,
                    "clearing_price_pkr": round(wapda_tariff, 2),
                    "reasoning": (
                        f"Fallback to {'diesel backup' if load_shedding_active else 'grid'} @ Rs {backup_tariff:.1f}/kWh "
                        f"(affordable {eval_snapshot['max_affordable_kwh']:.2f} kWh, cap Rs {max_buy_price:.1f})."
                    ),
                    "source": "deterministic",
                }
            return decision, {
                **eval_snapshot,
                "tool_call_receipts": (
                    raw_decision.get("_tool_call_receipts", [])
                    if raw_decision is not None
                    else []
                ),
            }

        valid_actions = {"ACCEPT_P2P", "COUNTER_P2P", "BUY_GRID"}
        action = str(raw_decision.get("action", "ACCEPT_P2P")).strip().upper()
        if action not in valid_actions:
            action = "ACCEPT_P2P" if (within_cap and recommended_kwh > 0.0) else "BUY_GRID"

        clearing_price = round(
            _safe_float(raw_decision.get("clearing_price_pkr"), ask_price_pkr), 2
        )

        if action == "BUY_GRID" or wallet_b <= 0.0 or demand_kwh <= 0.0:
            accepted_kwh = 0.0
            clearing_price = round(wapda_tariff, 2)
        else:
            if clearing_price > max_buy_price:
                clearing_price = round(min(max_buy_price, ask_price_pkr), 2)
            clearing_price = round(_clamp(clearing_price, MIN_ASK_PKR, min(MAX_ASK_PKR, max_buy_price)), 2)
            max_aff = round(wallet_b / clearing_price, 4) if clearing_price > 0.0 else 0.0
            max_possible = round(min(offer_kwh, demand_kwh, max_aff), 4)
            raw_acc = _safe_float(raw_decision.get("accepted_kwh"), max_possible)
            if raw_acc <= 0.0 and max_possible > 0.0:
                raw_acc = max_possible
            accepted_kwh = round(_clamp(raw_acc, 0.0, max_possible), 4)

        reasoning = str(raw_decision.get("reasoning", "")).strip() or (
            f"{action}: {accepted_kwh:.2f} kWh @ Rs {clearing_price:.1f}/kWh vs "
            f"Rs {backup_tariff:.1f}/kWh {'diesel backup' if load_shedding_active else 'grid'} "
            f"(cap Rs {max_buy_price:.1f})."
        )

        decision = {
            "action": action,
            "accepted_kwh": accepted_kwh,
            "clearing_price_pkr": clearing_price,
            "reasoning": reasoning,
            "source": "groq",
        }
        return decision, {
            **eval_snapshot,
            "tool_call_receipts": raw_decision.get("_tool_call_receipts", []),
        }


# ---------------------------------------------------------------------------
# Agent 3: GridGuardianAgent (Society Feeder Checker)
# ---------------------------------------------------------------------------


class GridGuardianAgent:
    """Autonomous Groq tool-calling safety & Kirchhoff audit agent."""

    def __init__(self, llm: GroqLLMClient = default_llm_client) -> None:
        self.llm = llm

    def decide(
        self,
        profile: Dict[str, Any],
        active_scenario: str,
        injected_leak_kw: float,
        proposed_trade_kwh: float,
        clearing_price_pkr: float,
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        house_a_net_kw = float(profile["house_a_solar_kw"]) - float(profile["house_a_load_kw"])
        house_b_load_kw = float(profile["house_b_load_kw"])
        kirchhoff = physics.run_kirchhoff_check(house_a_net_kw, house_b_load_kw, injected_leak_kw)

        def run_kirchhoff_audit() -> Dict[str, Any]:
            return kirchhoff

        def check_transformer_thermal_cap(
            proposed_trade_kwh: float = proposed_trade_kwh,
        ) -> Dict[str, Any]:
            t_load = float(kirchhoff["transformer_load_pct"])
            cap = float(physics.TRANSFORMER_CAP_PCT)
            baseline_kw = abs(float(kirchhoff["actual_transformer_kw"]))
            max_safe_kw = max(
                0.0,
                (physics.TRANSFORMER_SAFE_CAP_PCT / 100.0)
                * physics.TRANSFORMER_RATED_KW
                - baseline_kw,
            )
            safe_trade_kwh = min(
                max(0.0, float(proposed_trade_kwh)),
                max_safe_kw * physics.STEP_HOURS,
            )
            projected_load_pct = (
                (baseline_kw + max(0.0, float(proposed_trade_kwh)) / physics.STEP_HOURS)
                / physics.TRANSFORMER_RATED_KW
                * 100.0
            )
            overload = bool(kirchhoff["overload"]) or projected_load_pct >= cap
            return {
                "transformer_load_pct": t_load,
                "projected_transformer_load_pct": round(projected_load_pct, 1),
                "transformer_cap_pct": cap,
                "safe_cap_pct": physics.TRANSFORMER_SAFE_CAP_PCT,
                "headroom_pct": round(
                    max(0.0, physics.TRANSFORMER_SAFE_CAP_PCT - t_load), 1
                ),
                "max_safe_kw": round(max_safe_kw, 3),
                "safe_trade_kwh": round(safe_trade_kwh, 4),
                "overload": overload,
                "proposed_trade_kwh": round(float(proposed_trade_kwh), 4),
                "proposed_trade_kw": round(float(proposed_trade_kwh) / physics.STEP_HOURS, 3),
                "safe_to_clear": (safe_trade_kwh > 0.0 or proposed_trade_kwh <= 0.0)
                and (not bool(kirchhoff["detected"])),
            }

        thermal = check_transformer_thermal_cap(proposed_trade_kwh)
        tool_registry: Dict[str, Callable[..., Any]] = {
            "run_kirchhoff_audit": run_kirchhoff_audit,
            "check_transformer_thermal_cap": check_transformer_thermal_cap,
        }

        compact_snapshot = json.dumps(
            {
                "sim_time": str(profile["sim_time"]),
                "scenario": active_scenario,
                "house_a_net_kw": round(house_a_net_kw, 2),
                "house_b_load_kw": round(house_b_load_kw, 2),
                "proposed_trade_kwh": round(proposed_trade_kwh, 4),
                "clearing_price_pkr": round(clearing_price_pkr, 2),
                "transformer_cap_pct": physics.TRANSFORMER_CAP_PCT,
            },
            separators=(",", ":"),
        )

        raw_decision = self.llm.run_tool_loop(
            system_prompt=GUARDIAN_SYSTEM_PROMPT,
            user_prompt=compact_snapshot,
            tools=GUARDIAN_TOOLS,
            tool_registry=tool_registry,
            model=self.llm.guardian_model,
            max_rounds=2,
            max_tokens=280,
            temperature=0.2,
        )

        source = "groq" if raw_decision is not None else "deterministic"
        llm_action = str((raw_decision or {}).get("action", "")).strip().upper()
        llm_approved = (raw_decision or {}).get("approved")
        llm_isolate = (raw_decision or {}).get("isolate_node")
        llm_reasoning = str((raw_decision or {}).get("reasoning", "")).strip()

        # --- HARD SAFETY INVARIANT (Code-Enforced regardless of LLM output) ---
        if kirchhoff["detected"]:
            isolate_node = (
                str(llm_isolate).strip()
                if llm_isolate and str(llm_isolate).strip().lower() not in {"none", "null"}
                else "Feeder Tap C"
            )
            action = "BLOCK_KUNDA_THEFT"
            approved = False
            reasoning = (
                f"Kirchhoff variance {kirchhoff['leak_kw']:.2f} kW detected "
                f"(expected {kirchhoff['expected_transformer_kw']:.2f} kW vs actual {kirchhoff['actual_transformer_kw']:.2f} kW) "
                f"— isolating {isolate_node} and locking P2P trades."
            )
            if llm_reasoning and "kirchhoff" not in llm_reasoning.lower():
                reasoning = f"{reasoning} {llm_reasoning}"
        elif thermal["overload"]:
            isolate_node = None
            action = "THROTTLE_OVERLOAD"
            approved = float(thermal["safe_trade_kwh"]) > 0.0
            reasoning = (
                f"Projected transformer load {thermal['projected_transformer_load_pct']:.1f}% "
                f"exceeds {physics.TRANSFORMER_CAP_PCT:.0f}% — limiting trade to "
                f"{thermal['safe_trade_kwh']:.2f} kWh to remain within "
                f"{physics.TRANSFORMER_SAFE_CAP_PCT:.0f}%."
            )
            if llm_reasoning and "transformer" not in llm_reasoning.lower():
                reasoning = f"{reasoning} {llm_reasoning}"
        elif proposed_trade_kwh > float(thermal["safe_trade_kwh"]):
            isolate_node = None
            action = "THROTTLE_OVERLOAD"
            approved = float(thermal["safe_trade_kwh"]) > 0.0
            reasoning = (
                f"Trade throttled from {proposed_trade_kwh:.2f} to "
                f"{thermal['safe_trade_kwh']:.2f} kWh to keep projected transformer load "
                f"at or below {physics.TRANSFORMER_SAFE_CAP_PCT:.0f}%."
            )
        else:
            isolate_node = None
            if proposed_trade_kwh > 0.0:
                approved = True if llm_approved is None else bool(llm_approved)
                action = "APPROVE_TRADE" if approved else (llm_action if llm_action in {"THROTTLE_OVERLOAD", "MONITOR"} else "MONITOR")
                eff_p, s_net, soc_fee, plat_fee = physics.compute_clearing_split(clearing_price_pkr)
                base_msg = (
                    f"Kirchhoff balanced (leak {kirchhoff['leak_kw']:.2f} kW, transformer "
                    f"{kirchhoff['transformer_load_pct']:.1f}%/{physics.TRANSFORMER_CAP_PCT:.0f}% cap) — "
                    f"{'approved' if approved else 'held'} {proposed_trade_kwh:.2f} kWh @ Rs {eff_p:.1f}/kWh "
                    f"({s_net:.2f}+{soc_fee:.2f}+{plat_fee:.2f})."
                )
                reasoning = llm_reasoning if (llm_reasoning and "kirchhoff" in llm_reasoning.lower()) else base_msg
            else:
                approved = True
                action = "MONITOR"
                reasoning = llm_reasoning or (
                    f"Feeder nominal: leak {kirchhoff['leak_kw']:.2f} kW, "
                    f"transformer {kirchhoff['transformer_load_pct']:.1f}%/{physics.TRANSFORMER_CAP_PCT:.0f}% cap "
                    f"(scenario={active_scenario})."
                )

        decision = {
            "action": action,
            "approved": approved,
            "isolate_node": isolate_node,
            "reasoning": reasoning,
            "source": source,
        }
        return decision, {
            "kirchhoff": kirchhoff,
            "thermal": thermal,
            "tool_call_receipts": (
                raw_decision.get("_tool_call_receipts", [])
                if raw_decision is not None
                else []
            ),
        }


# ---------------------------------------------------------------------------
# Coordinator: MicrogridOrchestrator
# ---------------------------------------------------------------------------


class MicrogridOrchestrator:
    """Coordinates 3-agent Groq tool-calling loop, deterministic physics settlement, and scenarios."""

    def __init__(
        self,
        manager: Optional[Any] = None,
        llm: GroqLLMClient = default_llm_client,
    ) -> None:
        self.fb = manager
        self.llm = llm
        self.prosumer = ProsumerAgent(llm=llm)
        self.consumer = ConsumerAgent(llm=llm)
        self.guardian = GridGuardianAgent(llm=llm)

    def run_tick(
        self,
        state: Dict[str, Any],
        step_delta: int = 1,
        scenario_cleared: bool = False,
        weather_location: Optional[str] = None,
    ) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
        """Run one simulation tick (or step_delta=0 for immediate scenario reaction).

        Returns:
            (updated_state_dict, formatted_agent_log_entries)
        """
        grid = state["grid"]
        new_step_index = (int(grid.get("step_index", 0)) + int(step_delta)) % 48
        active_scenario = str(grid.get("active_scenario", "NONE") or "NONE").strip().upper()

        current_weather = grid.get("weather") if isinstance(grid.get("weather"), dict) else {}
        city = weather_service.normalize_city(
            weather_location or current_weather.get("city") or weather_service.get_default_city(),
            strict=False,
        )
        use_live_weather = bool(
            grid.get(
                "use_live_weather",
                str(current_weather.get("source")) != "clear-sky-demo",
            )
        )
        weather_state = copy.deepcopy(state)
        weather_state["grid"]["weather"] = {
            **current_weather,
            "city": city,
            "source": "open-meteo-live" if use_live_weather else "clear-sky-demo",
        }
        profile, injected_leak_kw, weather_snapshot = physics.build_step_profile_with_weather(
            weather_state, new_step_index, active_scenario
        )
        profile = physics.apply_digital_twin_profile(state, profile)
        if use_live_weather:
            location_name = {
                "swabi": "Swabi",
                "peshawar": "Peshawar",
                "lahore": "Lahore",
                "islamabad": "Islamabad",
            }[city]
            profile = self.prosumer.ground_profile(profile, location_name)
        profile["weather_snapshot"] = weather_snapshot

        sim_time = str(profile["sim_time"])
        solar_kw = float(profile["house_a_solar_kw"])
        house_a_load_kw = float(profile["house_a_load_kw"])
        house_b_load_kw = float(profile["house_b_load_kw"])
        house_a_net_kw = solar_kw - house_a_load_kw

        kirchhoff = physics.run_kirchhoff_check(house_a_net_kw, house_b_load_kw, injected_leak_kw)

        # Token-efficiency short-circuit: zero solar + no active chaos scenario -> deterministic monitor
        if (
            solar_kw <= 0.0
            and active_scenario == "NONE"
            and not kirchhoff["detected"]
            and not kirchhoff["overload"]
            and not physics.is_peak_arbitrage_window(sim_time)
        ):
            next_state, _ = physics.step_microgrid_deterministic(
                state,
                step_delta=step_delta,
                proposed_trade_kwh=0.0,
                clearing_price=physics.P2P_CLEARING_PKR,
                guardian_approved=True,
                profile_override=profile,
                injected_leak_kw=injected_leak_kw,
            )
            next_state, incident_events = self._update_guardian_incidents(
                state, next_state, kirchhoff, sim_time=str(profile["sim_time"])
            )
            action = "SCENARIO_CLEAR" if scenario_cleared else "MONITOR"
            msg = (
                f"Scenario cleared; feeder nominal at {sim_time} "
                f"(solar 0.00 kW, House B load {house_b_load_kw:.2f} kW, "
                f"transformer {kirchhoff['transformer_load_pct']:.1f}%)."
                if scenario_cleared
                else (
                    f"Night/idle monitor at {sim_time}: solar 0.00 kW, A load {house_a_load_kw:.2f} kW, "
                    f"B load {house_b_load_kw:.2f} kW, transformer {kirchhoff['transformer_load_pct']:.1f}% "
                    "(Groq calls conserved)."
                )
            )
            return next_state, [
                {
                    "time": sim_time,
                    "agent": "GRID_GUARDIAN",
                    "action": action,
                    "message": msg,
                    "receipt": _make_agent_receipt(
                        "GRID_GUARDIAN",
                        {"scenario": active_scenario, "kirchhoff": kirchhoff},
                        {"action": action, "status": next_state["grid"]["status"]},
                        msg,
                    ),
                },
                *incident_events,
            ]

        log_events: List[Dict[str, Any]] = []

        # --- 1. ProsumerAgent ---
        prosumer_dec, prosumer_meta = self.prosumer.decide(
            state, profile, active_scenario, weather_snapshot=weather_snapshot
        )
        p_tel = prosumer_meta["telemetry"]
        weather = profile.get("weather")
        if isinstance(weather, dict) and weather.get("status") == "live" and weather.get("solar_adjustment_factor") is not None:
            weather_message = (
                f"[weather={weather['location']} forecast={weather['solar_forecast_time']} "
                f"cloud={weather['solar_forecast_cloud_cover_pct']:.0f}% "
                f"shortwave={weather['solar_forecast_shortwave_radiation_w_m2']:.0f}W/m2 "
                f"solar_scale={weather['solar_adjustment_factor']:.2f} "
                f"solar={weather['adjusted_solar_kw']:.2f}kW/{weather['baseline_solar_kw']:.2f}kW baseline]"
            )
        elif isinstance(weather, dict) and weather.get("status") == "live":
            weather_message = (
                f"[weather={weather['location']} current reading live; forecast for {sim_time} unavailable; "
                f"deterministic solar profile retained]"
            )
        elif isinstance(weather_snapshot, dict):
            weather_message = (
                f"[weather={weather_snapshot.get('city_label', weather_location)} "
                f"{float(weather_snapshot.get('irradiance_wm2', 0.0)):.0f}W/m2 "
                f"cloud={float(weather_snapshot.get('cloud_cover_pct', 0.0)):.0f}% "
                f"trend={weather_snapshot.get('trend', 'STABLE')} "
                f"source={weather_snapshot.get('source', 'synthetic-fallback')}]"
            )
        else:
            weather_message = "[weather=unavailable; deterministic solar profile retained]"
        log_events.append(
            {
                "time": sim_time,
                "agent": "PROSUMER",
                "action": prosumer_dec["action"],
                "message": (
                    f"{prosumer_dec['reasoning']} "
                    f"[solar={p_tel['solar_kw']:.2f}kW, tradeable={p_tel['offerable_kwh']:.2f}kWh, "
                    f"batt={p_tel['battery_pct']:.1f}%/{p_tel['min_battery_guardrail_pct']:.0f}%, "
                    f"ask=Rs{prosumer_dec['ask_price_pkr']:.1f}] {weather_message}"
                ),
                "receipt": _make_agent_receipt(
                    "PROSUMER",
                    {
                        "sim_time": sim_time,
                        "solar_kw": p_tel["solar_kw"],
                        "load_kw": p_tel["load_kw"],
                        "battery_pct": p_tel["battery_pct"],
                        "guardrail_pct": p_tel["min_battery_guardrail_pct"],
                        "peak_arbitrage_plan": p_tel["peak_arbitrage_plan"],
                    },
                    {
                        "action": prosumer_dec["action"],
                        "offer_kwh": prosumer_dec["offer_kwh"],
                        "ask_price_pkr": prosumer_dec["ask_price_pkr"],
                    },
                    prosumer_dec["reasoning"],
                    prosumer_meta.get("tool_call_receipts"),
                ),
            }
        )

        # --- 2. ConsumerAgent (only when Prosumer offers > 0 AND House B has demand) ---
        offer_kwh = float(prosumer_dec["offer_kwh"])
        ask_price_pkr = float(prosumer_dec["ask_price_pkr"])
        proposed_trade_kwh = 0.0
        clearing_price = physics.P2P_CLEARING_PKR

        if offer_kwh > 0.0 and house_b_load_kw > 0.0:
            consumer_dec, consumer_meta = self.consumer.decide(
                state, profile, offer_kwh, ask_price_pkr
            )
            proposed_trade_kwh = float(consumer_dec["accepted_kwh"])
            clearing_price = float(consumer_dec["clearing_price_pkr"])
            log_events.append(
                {
                    "time": sim_time,
                    "agent": "CONSUMER",
                    "action": consumer_dec["action"],
                    "message": (
                        f"{consumer_dec['reasoning']} "
                        f"[accepted={proposed_trade_kwh:.2f}kWh, price=Rs{clearing_price:.1f}, "
                        f"grid=Rs{consumer_meta['wapda_tariff_pkr']:.1f}, cap=Rs{consumer_meta['max_buy_price_pkr']:.1f}]"
                    ),
                    "receipt": _make_agent_receipt(
                        "CONSUMER",
                        {
                            "offer_kwh": offer_kwh,
                            "ask_price_pkr": ask_price_pkr,
                            "demand_kwh": consumer_meta["demand_kwh"],
                            "max_buy_price_pkr": consumer_meta["max_buy_price_pkr"],
                        },
                        {
                            "action": consumer_dec["action"],
                            "accepted_kwh": proposed_trade_kwh,
                            "clearing_price_pkr": clearing_price,
                        },
                        consumer_dec["reasoning"],
                        consumer_meta.get("tool_call_receipts"),
                    ),
                }
            )

        # --- 3. GridGuardianAgent (always when trade proposed OR scenario active OR fault) ---
        guardian_approved = True
        guardian_dec: Optional[Dict[str, Any]] = None
        if (
            proposed_trade_kwh > 0.0
            or active_scenario != "NONE"
            or kirchhoff["detected"]
            or kirchhoff["overload"]
            or scenario_cleared
        ):
            guardian_dec, guardian_meta = self.guardian.decide(
                profile=profile,
                active_scenario=active_scenario,
                injected_leak_kw=injected_leak_kw,
                proposed_trade_kwh=proposed_trade_kwh,
                clearing_price_pkr=clearing_price,
            )
            g_k = guardian_meta["kirchhoff"]
            # Final code-enforced safety invariant
            safe_trade_kwh = float(guardian_meta["thermal"]["safe_trade_kwh"])
            if not g_k["detected"]:
                proposed_trade_kwh = min(proposed_trade_kwh, safe_trade_kwh)
            guardian_approved = bool(guardian_dec["approved"]) and not bool(g_k["detected"])
            guardian_action = (
                "SCENARIO_CLEAR"
                if (scenario_cleared and guardian_dec["action"] == "MONITOR")
                else guardian_dec["action"]
            )
            log_events.append(
                {
                    "time": sim_time,
                    "agent": "GRID_GUARDIAN",
                    "action": guardian_action,
                    "message": (
                        f"{guardian_dec['reasoning']} "
                        f"[leak={g_k['leak_kw']:.2f}kW, xfmr={g_k['transformer_load_pct']:.1f}%/{physics.TRANSFORMER_CAP_PCT:.0f}%]"
                    ),
                    "receipt": _make_agent_receipt(
                        "GRID_GUARDIAN",
                        {
                            "scenario": active_scenario,
                            "proposed_trade_kwh": guardian_meta["thermal"]["proposed_trade_kwh"],
                            "kirchhoff": g_k,
                            "thermal": guardian_meta["thermal"],
                        },
                        {
                            "action": guardian_dec["action"],
                            "approved": guardian_approved,
                            "safe_trade_kwh": safe_trade_kwh,
                        },
                        guardian_dec["reasoning"],
                        guardian_meta.get("tool_call_receipts"),
                    ),
                }
            )

        # --- 4. Deterministic Zero-Leak Physics Settlement ---
        next_state, _ = physics.step_microgrid_deterministic(
            state,
            step_delta=step_delta,
            proposed_trade_kwh=proposed_trade_kwh,
            clearing_price=clearing_price,
            guardian_approved=guardian_approved,
            profile_override=profile,
            injected_leak_kw=injected_leak_kw,
            battery_reserve_kwh=(
                float(p_tel["peak_arbitrage_plan"]["target_battery_kwh"])
                if p_tel["peak_arbitrage_plan"]["active"]
                else None
            ),
        )

        settled_trade = next_state["active_trade"]
        settled_kwh = float(settled_trade["kwh"])
        if settled_kwh > 0.0:
            seller_node = str(settled_trade["from"])
            buyer_node = str(settled_trade["to"])
            seller_name = str(next_state["houses"][seller_node]["name"])
            buyer_name = str(next_state["houses"][buyer_node]["name"])
            price_per_kwh = float(settled_trade["clearing_price_pkr"])
            society_fee_per_kwh = float(settled_trade["society_fee_pkr"])
            platform_fee_per_kwh = float(settled_trade["platform_fee_pkr"])
            buyer_paid = round(settled_kwh * price_per_kwh, 4)
            society_received = round(settled_kwh * society_fee_per_kwh, 4)
            platform_received = round(settled_kwh * platform_fee_per_kwh, 4)
            seller_received = round(buyer_paid - society_received - platform_received, 4)
            society_revenue_total = float(
                next_state["society_metrics"]["society_transit_revenue_pkr"]
            )
            transformer_load_pct = float(next_state["grid"]["transformer_load_pct"])
            log_events.append(
                {
                    "time": sim_time,
                    "agent": "GRID_GUARDIAN",
                    "action": "P2P_SETTLED",
                    "message": (
                        f"{seller_name} sold {settled_kwh:.4f} kWh to {buyer_name} at "
                        f"Rs {price_per_kwh:.2f}/kWh. Buyer paid Rs {buyer_paid:.4f}; "
                        f"seller received Rs {seller_received:.4f}; Society received "
                        f"Rs {society_received:.4f} at Rs {society_fee_per_kwh:.2f}/kWh; "
                        f"Echo-Grid received Rs {platform_received:.4f}."
                    ),
                    "transaction": {
                        "seller_node": seller_node,
                        "seller_name": seller_name,
                        "buyer_node": buyer_node,
                        "buyer_name": buyer_name,
                        "energy_kwh": settled_kwh,
                        "price_per_kwh_pkr": price_per_kwh,
                        "buyer_paid_pkr": buyer_paid,
                        "seller_received_pkr": seller_received,
                        "society_fee_per_kwh_pkr": society_fee_per_kwh,
                        "society_received_pkr": society_received,
                        "platform_fee_per_kwh_pkr": platform_fee_per_kwh,
                        "platform_received_pkr": platform_received,
                        "society_revenue_total_pkr": society_revenue_total,
                        "transformer_load_pct": transformer_load_pct,
                    },
                }
            )

        # Propagate Guardian's identified isolated_node into kunda_alert if leak detected
        if kirchhoff["detected"] and guardian_dec and guardian_dec.get("isolate_node"):
            next_state["grid"]["kunda_alert"]["isolated_node"] = str(guardian_dec["isolate_node"])

        next_state, incident_events = self._update_guardian_incidents(
            state, next_state, kirchhoff, sim_time=sim_time
        )
        return next_state, [*log_events, *incident_events]

    def _update_guardian_incidents(
        self,
        previous_state: Dict[str, Any],
        next_state: Dict[str, Any],
        kirchhoff: Dict[str, Any],
        sim_time: str,
    ) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
        tickets = next_state.get("dispatch_tickets")
        if not isinstance(tickets, list):
            tickets = []
        else:
            tickets = copy.deepcopy(tickets)

        if bool(kirchhoff.get("detected")):
            incident_type = "KUNDA_THEFT"
        elif float(next_state["grid"].get("transformer_load_pct", 0.0)) >= physics.TRANSFORMER_CAP_PCT:
            incident_type = "TRANSFORMER_OVERLOAD"
        else:
            incident_type = None

        events: List[Dict[str, Any]] = []
        previous_grid = previous_state.get("grid", {})
        previous_alert = previous_grid.get("kunda_alert", {})
        if bool(previous_alert.get("detected")):
            previous_incident_type = "KUNDA_THEFT"
        elif float(previous_grid.get("transformer_load_pct", 0.0)) >= physics.TRANSFORMER_CAP_PCT:
            previous_incident_type = "TRANSFORMER_OVERLOAD"
        else:
            previous_incident_type = None

        for ticket in tickets:
            if ticket.get("status") == "ACTIVE" and (
                incident_type is None or ticket.get("incident_type") != incident_type
            ):
                ticket["status"] = "CLEARED"
                events.append(
                    {
                        "time": sim_time,
                        "agent": "GRID_GUARDIAN",
                        "action": "DISPATCH_TICKET_CLEARED",
                        "message": (
                            f"Guardian incident {ticket.get('incident_id', 'unknown')} cleared; "
                            "dispatch ticket closed."
                        ),
                        "receipt": _make_agent_receipt(
                            "GRID_GUARDIAN",
                            {"incident_id": ticket.get("incident_id")},
                            {"status": "CLEARED"},
                            "Feeder readings returned below the incident threshold.",
                        ),
                    }
                )

        if incident_type is not None:
            active_ticket = next(
                (
                    ticket
                    for ticket in tickets
                    if ticket.get("status") == "ACTIVE"
                    and ticket.get("incident_type") == incident_type
                ),
                None,
            )
            if active_ticket is None and incident_type != previous_incident_type:
                details = (
                    f"Kirchhoff variance {float(kirchhoff.get('leak_kw', 0.0)):.2f} kW; "
                    f"transformer {float(next_state['grid'].get('transformer_load_pct', 0.0)):.1f}%."
                    if incident_type == "KUNDA_THEFT"
                    else (
                        f"Transformer load {float(next_state['grid'].get('transformer_load_pct', 0.0)):.1f}% "
                        f"meets/exceeds the {physics.TRANSFORMER_CAP_PCT:.0f}% limit."
                    )
                )
                active_ticket = {
                    "incident_id": uuid.uuid4().hex,
                    "incident_type": incident_type,
                    "status": "ACTIVE",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                    "details": details,
                }
                tickets.append(active_ticket)
                events.append(
                    {
                        "time": sim_time,
                        "agent": "GRID_GUARDIAN",
                        "action": "AUTO_DISPATCH_TICKET",
                        "message": (
                            f"Auto-dispatch ticket opened for {incident_type.replace('_', ' ').lower()}: "
                            f"{details}"
                        ),
                        "receipt": _make_agent_receipt(
                            "GRID_GUARDIAN",
                            {"incident_type": incident_type, "readings": kirchhoff},
                            {"ticket": active_ticket},
                            "A new safety incident crossed its configured threshold.",
                        ),
                    }
                )

        next_state["dispatch_tickets"] = tickets[-DISPATCH_TICKET_RETENTION:]
        return next_state, events

    def run_scenario(
        self,
        state: Dict[str, Any],
        scenario_type: str,
        weather_location: Optional[str] = None,
    ) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
        """Inject or clear a live chaos scenario and trigger immediate agent reaction (step_delta=0)."""
        normalized = str(scenario_type).strip().upper()
        is_clear = normalized == "CLEAR"
        active = "NONE" if is_clear else normalized

        working_state = copy.deepcopy(state)
        working_state["grid"]["active_scenario"] = active
        if is_clear:
            working_state["grid"]["kunda_alert"] = {
                "detected": False,
                "leak_kw": 0.0,
                "isolated_node": None,
                "explanation": "",
            }

        return self.run_tick(
            working_state,
            step_delta=0,
            scenario_cleared=is_clear,
            weather_location=weather_location,
        )

    # Convenience wrappers preserving Milestone 1 helper API if invoked directly
    def reset(self, hard_reset: bool = False) -> SimResetResponse:
        if self.fb is None:
            raise RuntimeError("FirebaseManager not bound to orchestrator.")
        current_state = self.fb.get_state()
        current_weather = (current_state.get("grid") or {}).get("weather")
        selected_city = (
            str(current_weather.get("city"))
            if isinstance(current_weather, dict) and current_weather.get("city")
            else weather_service.get_default_city()
        )
        selected_live = bool(
            (current_state.get("grid") or {}).get(
                "use_live_weather",
                str(current_weather.get("source")) != "clear-sky-demo"
                if isinstance(current_weather, dict)
                else True,
            )
        )
        initial_dict = build_initial_firebase_state(
            city=selected_city, use_live_weather=selected_live
        ).model_dump(by_alias=True)
        if not hard_reset:
            old_houses = current_state.get("houses", {})
            for house_key, keys in {
                "house_a": (
                    "min_battery_guardrail",
                    "masjid_donation_kwh",
                    "digital_twin_profile",
                ),
                "house_b": ("max_buy_price_pkr", "digital_twin_profile"),
            }.items():
                old_house = old_houses.get(house_key, {}) if isinstance(old_houses, dict) else {}
                for key in keys:
                    if key in old_house:
                        initial_dict["houses"][house_key][key] = old_house[key]
        initial_dict["grid"]["active_scenario"] = "NONE"
        initial_dict["grid"]["kunda_alert"] = {
            "detected": False,
            "leak_kw": 0.0,
            "isolated_node": None,
            "explanation": "",
        }
        fresh_dict = self.fb.reset_state(initial_dict)
        validated_state = FirebaseRootState.model_validate(fresh_dict)
        return SimResetResponse(
            status="reset",
            sim_time=validated_state.grid.sim_time,
            state=validated_state,
        )

    def tick(self, step_delta: int = 1, weather_location: Optional[str] = None) -> SimTickResponse:
        if self.fb is None:
            raise RuntimeError("FirebaseManager not bound to orchestrator.")
        current_state = self.fb.get_state()
        updated_state, log_events = self.run_tick(
            current_state,
            step_delta=step_delta,
            weather_location=weather_location,
        )
        self.fb.update_state(updated_state)
        logs_added: List[AgentLog] = []
        for event in log_events:
            self.fb.append_log(
                event["time"],
                event["agent"],
                event["action"],
                event["message"],
                event.get("receipt"),
                event.get("transaction"),
            )
            logs_added.append(AgentLog(**event))
        return SimTickResponse(
            status="ok",
            sim_time=updated_state["grid"]["sim_time"],
            step_index=updated_state["grid"]["step_index"],
            active_trade=ActiveTrade.model_validate(updated_state["active_trade"]),
            logs_added=logs_added,
        )

    def trigger_scenario(self, scenario_type: ScenarioType) -> ScenarioResponse:
        if self.fb is None:
            raise RuntimeError("FirebaseManager not bound to orchestrator.")
        current_state = self.fb.get_state()
        updated_state, log_events = self.run_scenario(current_state, scenario_type)
        self.fb.update_state(updated_state)
        for event in log_events:
            self.fb.append_log(event["time"], event["agent"], event["action"], event["message"])
        active = updated_state["grid"]["active_scenario"]
        last_msg = log_events[-1]["message"] if log_events else f"Scenario '{scenario_type}' applied."
        return ScenarioResponse(
            status="ok",
            active_scenario=active,
            message=last_msg,
        )
