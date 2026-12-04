from __future__ import annotations

import copy
import unittest

import physics
from generate_data import get_step_profile
from orchestrator import MicrogridOrchestrator
from schemas import build_initial_firebase_state


class GuardianDispatchTests(unittest.TestCase):
    def setUp(self) -> None:
        self.state = build_initial_firebase_state(use_live_weather=False).model_dump(by_alias=True)
        self.orchestrator = MicrogridOrchestrator()

    def test_transformer_headroom_is_throttled_to_safe_cap(self) -> None:
        self.state["houses"]["house_a"]["battery_pct"] = 100.0
        self.state["houses"]["house_a"]["min_battery_guardrail"] = 0.0
        self.state["houses"]["house_b"]["max_buy_price_pkr"] = 50.0
        profile = get_step_profile(1)
        profile.update(
            sim_time="06:30",
            house_a_solar_kw=0.0,
            house_a_load_kw=0.0,
            house_b_load_kw=6.0,
        )

        updated, _ = physics.step_microgrid_deterministic(
            self.state,
            proposed_trade_kwh=10.0,
            profile_override=profile,
            battery_reserve_kwh=0.0,
        )

        self.assertLessEqual(updated["active_trade"]["kwh"], 0.95)
        self.assertLessEqual(
            updated["grid"]["transformer_load_pct"],
            physics.TRANSFORMER_SAFE_CAP_PCT,
        )

    def test_kirchhoff_fault_blocks_trade_and_dispatch_ticket_closes(self) -> None:
        profile = get_step_profile(1)
        profile.update(
            sim_time="06:30",
            house_a_solar_kw=0.0,
            house_a_load_kw=0.0,
            house_b_load_kw=6.0,
        )
        faulted, _ = physics.step_microgrid_deterministic(
            self.state,
            proposed_trade_kwh=1.0,
            profile_override=profile,
            injected_leak_kw=3.2,
        )
        self.assertEqual(faulted["active_trade"]["kwh"], 0.0)
        self.assertEqual(faulted["grid"]["status"], "ISOLATED")

        ticketed, events = self.orchestrator._update_guardian_incidents(
            self.state,
            faulted,
            {"detected": True, "leak_kw": 3.2},
            sim_time="06:30",
        )
        self.assertEqual(len(ticketed["dispatch_tickets"]), 1)
        self.assertEqual(ticketed["dispatch_tickets"][0]["incident_type"], "KUNDA_THEFT")
        self.assertIn("AUTO_DISPATCH_TICKET", [event["action"] for event in events])

        recovered = copy.deepcopy(ticketed)
        recovered["grid"]["kunda_alert"]["detected"] = False
        recovered["grid"]["transformer_load_pct"] = 30.0
        cleared, events = self.orchestrator._update_guardian_incidents(
            ticketed,
            recovered,
            {"detected": False, "leak_kw": 0.0},
            sim_time="07:00",
        )
        self.assertEqual(cleared["dispatch_tickets"][0]["status"], "CLEARED")
        self.assertIn("DISPATCH_TICKET_CLEARED", [event["action"] for event in events])

    def test_active_incident_deduplicates_and_retention_caps_latest_ten(self) -> None:
        self.state["dispatch_tickets"] = [
            {
                "incident_id": f"old-{index}",
                "incident_type": "TRANSFORMER_OVERLOAD",
                "status": "CLEARED",
                "created_at": f"2026-01-{index + 1:02d}T00:00:00Z",
                "details": "Historical incident",
            }
            for index in range(10)
        ]
        overloaded = copy.deepcopy(self.state)
        overloaded["grid"]["transformer_load_pct"] = 80.0

        ticketed, events = self.orchestrator._update_guardian_incidents(
            self.state,
            overloaded,
            {"detected": False, "leak_kw": 0.0},
            sim_time="18:00",
        )
        self.assertEqual(len(ticketed["dispatch_tickets"]), 10)
        self.assertEqual(ticketed["dispatch_tickets"][-1]["status"], "ACTIVE")
        self.assertEqual(ticketed["dispatch_tickets"][0]["incident_id"], "old-1")
        self.assertEqual(len([event for event in events if event["action"] == "AUTO_DISPATCH_TICKET"]), 1)

        repeated, repeat_events = self.orchestrator._update_guardian_incidents(
            ticketed,
            copy.deepcopy(ticketed),
            {"detected": False, "leak_kw": 0.0},
            sim_time="18:30",
        )
        self.assertEqual(
            sum(ticket["status"] == "ACTIVE" for ticket in repeated["dispatch_tickets"]),
            1,
        )
        self.assertFalse(any(event["action"] == "AUTO_DISPATCH_TICKET" for event in repeat_events))

    def test_house_a_discharge_is_limited_to_five_kw_per_tick(self) -> None:
        self.state["houses"]["house_a"]["battery_pct"] = 100.0
        self.state["houses"]["house_a"]["min_battery_guardrail"] = 0.0
        profile = get_step_profile(1)
        profile.update(
            sim_time="06:30",
            house_a_solar_kw=0.0,
            house_a_load_kw=20.0,
            house_b_load_kw=0.0,
        )

        updated, _ = physics.step_microgrid_deterministic(
            self.state,
            profile_override=profile,
            battery_reserve_kwh=0.0,
        )

        battery_drop_kwh = (
            self.state["houses"]["house_a"]["battery_pct"]
            - updated["houses"]["house_a"]["battery_pct"]
        ) / 100.0 * physics.HOUSE_A_BATTERY_KWH
        self.assertLessEqual(
            battery_drop_kwh,
            physics.HOUSE_A_MAX_DISCHARGE_KW * physics.STEP_HOURS + 0.001,
        )


if __name__ == "__main__":
    unittest.main()
