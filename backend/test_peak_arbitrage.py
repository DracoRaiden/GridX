from __future__ import annotations

import unittest
from typing import Any

import physics
from generate_data import get_step_profile
from orchestrator import ProsumerAgent
from schemas import build_initial_firebase_state


class StubProsumerLLM:
    primary_model = "test-model"

    def run_tool_loop(self, **_: Any) -> dict[str, Any]:
        return {
            "action": "OFFER_P2P",
            "offer_kwh": 100.0,
            "ask_price_pkr": 40.0,
            "reasoning": "Stub decision for reserve enforcement.",
        }


class PeakArbitrageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.state = build_initial_firebase_state(use_live_weather=False).model_dump(by_alias=True)
        self.state["grid"]["step_index"] = 13
        self.profile = get_step_profile(14)

    def test_planner_reserves_evening_outage_energy_and_masjid_pledge(self) -> None:
        plan = physics.plan_evening_peak_arbitrage(self.state, self.profile)

        self.assertTrue(plan["active"])
        self.assertGreater(plan["forecast_load_shedding_kwh"], 0.0)
        self.assertEqual(plan["planned_masjid_kwh"], 1.0)
        self.assertGreater(plan["target_battery_kwh"], plan["base_guardrail_kwh"])
        self.assertLessEqual(plan["target_battery_kwh"], physics.HOUSE_A_BATTERY_KWH)

        donation_step = get_step_profile(18)
        donation_plan = physics.plan_evening_peak_arbitrage(self.state, donation_step)
        self.assertEqual(donation_plan["planned_masjid_kwh"], 1.0)

    def test_agent_offer_and_settlement_respect_forecast_reserve(self) -> None:
        self.state["houses"]["house_a"]["battery_pct"] = 100.0
        self.state["grid"]["step_index"] = 23
        reserve_profile = get_step_profile(24)
        reserve_profile["house_a_solar_kw"] = 0.0
        reserve_profile["house_a_load_kw"] = 0.1
        reserve_profile["house_b_load_kw"] = 10.0
        weather = {
            "city": "swabi",
            "city_label": "Swabi / Topi (KP)",
            "irradiance_wm2": 600.0,
            "cloud_cover_pct": 20.0,
            "temperature_c": 20.0,
            "next_hour_irradiance_wm2": 500.0,
            "next_hour_cloud_cover_pct": 20.0,
            "trend": "STABLE",
            "source": "synthetic-fallback",
        }
        decision, metadata = ProsumerAgent(StubProsumerLLM()).decide(
            self.state,
            reserve_profile,
            "NONE",
            weather_snapshot=weather,
        )
        plan = metadata["telemetry"]["peak_arbitrage_plan"]
        self.assertLessEqual(decision["offer_kwh"], plan["offerable_kwh"])
        self.assertAlmostEqual(decision["offer_kwh"], plan["offerable_kwh"])

        updated, _ = physics.step_microgrid_deterministic(
            self.state,
            step_delta=1,
            proposed_trade_kwh=decision["offer_kwh"],
            clearing_price=decision["ask_price_pkr"],
            profile_override=reserve_profile,
            battery_reserve_kwh=plan["target_battery_kwh"],
        )
        remaining_battery_kwh = (
            updated["houses"]["house_a"]["battery_pct"] / 100.0
        ) * physics.HOUSE_A_BATTERY_KWH
        self.assertGreaterEqual(
            remaining_battery_kwh + 0.001,
            plan["target_battery_kwh"],
        )

    def test_load_shedding_uses_diesel_backup_rate(self) -> None:
        self.state["grid"]["step_index"] = 25
        outage_profile = get_step_profile(26)
        before_wallet = self.state["houses"]["house_b"]["wallet_pkr"]
        expected_demand = max(
            0.0,
            outage_profile["house_b_load_kw"] - outage_profile["house_b_solar_kw"],
        ) * physics.STEP_HOURS

        updated, _ = physics.step_microgrid_deterministic(
            self.state,
            step_delta=1,
            guardian_approved=False,
            profile_override=outage_profile,
            injected_leak_kw=0.0,
        )

        actual_cost = before_wallet - updated["houses"]["house_b"]["wallet_pkr"]
        self.assertEqual(
            actual_cost,
            round(expected_demand * physics.DIESEL_BACKUP_PKR, 2),
        )


if __name__ == "__main__":
    unittest.main()
