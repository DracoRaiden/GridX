"""Agentic microgrid orchestrator stubs for Echo-Grid.

This module defines clear placeholders for ProsumerAgent, ConsumerAgent,
GridGuardianAgent, and MicrogridOrchestrator so the FastAPI API surface
matches CONTRACT.md while full agentic logic is implemented in the next task.
"""

from __future__ import annotations

from typing import Any, Dict, List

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


class ProsumerAgent:
    """Autonomous agent for House 14-A (Solar Villa).

    Responsibilities (to be implemented):
    - Calculate real-time solar surplus in kW above household load.
    - Enforce `min_battery_guardrail` before offering energy to P2P market.
    - Prefer P2P clearing (30.5 PKR/kWh net) over utility net-billing export (11.0 PKR/kWh).
    - Route surplus energy to Sector C Jamia Masjid when MASJID_MODE is active.
    """

    def evaluate(self, state: FirebaseRootState) -> Dict[str, Any]:
        """TODO: Implement prosumer bidding and Masjid charity logic."""
        return {
            "agent": "PROSUMER_14A",
            "available_kw": 0.0,
            "action": "HOLD",
            "reason": "Stub evaluation — prosumer logic pending implementation.",
        }


class ConsumerAgent:
    """Autonomous agent for Plaza Shop 4-B (Workshop).

    Responsibilities (to be implemented):
    - Calculate load deficit in kW and evaluate battery reserve.
    - Bid for P2P power up to `max_buy_price_pkr` (default 45.0 PKR/kWh).
    - Avoid 65.0 PKR/kWh grid peak tariff by clearing at 40.0 PKR/kWh P2P rate.
    """

    def evaluate(self, state: FirebaseRootState) -> Dict[str, Any]:
        """TODO: Implement consumer demand bidding and savings calculation."""
        return {
            "agent": "CONSUMER_4B",
            "requested_kw": 0.0,
            "action": "WAIT",
            "reason": "Stub evaluation — consumer logic pending implementation.",
        }


class GridGuardianAgent:
    """Society microgrid safety, transformer, and settlement guardian.

    Responsibilities (to be implemented):
    - Enforce society transformer thermal cap at 80.0%.
    - Detect kunda/theft anomalies (unmetered leak_kw) and isolate offending node.
    - Settle approved P2P trades using 30.5 seller / 8.0 society / 1.5 platform split.
    """

    def inspect_and_settle(
        self,
        state: FirebaseRootState,
        prosumer_offer: Dict[str, Any],
        consumer_bid: Dict[str, Any],
    ) -> ActiveTrade:
        """TODO: Implement transformer guardrail, kunda detection, and settlement."""
        return ActiveTrade(
            from_node="house_a",
            to="house_b",
            kwh=0.0,
            approved_by_guardian=True,
            timestamp=state.grid.sim_time,
        )


class MicrogridOrchestrator:
    """Coordinates simulation ticks, scenario injection, and Firebase sync."""

    def __init__(self) -> None:
        self.prosumer = ProsumerAgent()
        self.consumer = ConsumerAgent()
        self.guardian = GridGuardianAgent()
        self._state: FirebaseRootState = build_initial_firebase_state()

    def reset(self) -> SimResetResponse:
        """TODO: Persist initial 06:00 baseline to Firebase RTDB."""
        self._state = build_initial_firebase_state()
        return SimResetResponse(
            status="reset",
            sim_time=self._state.grid.sim_time,
            state=self._state,
        )

    def tick(self, step_delta: int = 1) -> SimTickResponse:
        """TODO: Advance clock by 30 * step_delta min, run all 3 agents, and sync Firebase."""
        new_step = self._state.grid.step_index + step_delta
        total_minutes = (6 * 60 + new_step * 30) % (24 * 60)
        hours, minutes = divmod(total_minutes, 60)
        sim_time = f"{hours:02d}:{minutes:02d}"

        self._state.grid.step_index = new_step
        self._state.grid.sim_time = sim_time

        prosumer_offer = self.prosumer.evaluate(self._state)
        consumer_bid = self.consumer.evaluate(self._state)
        trade = self.guardian.inspect_and_settle(self._state, prosumer_offer, consumer_bid)
        self._state.active_trade = trade

        logs_added: List[AgentLog] = [
            AgentLog(
                time=sim_time,
                agent="GRID_GUARDIAN",
                action="TICK",
                message=f"Simulation stepped to {sim_time} (stub orchestrator).",
            )
        ]

        return SimTickResponse(
            status="ok",
            sim_time=sim_time,
            step_index=new_step,
            active_trade=trade,
            logs_added=logs_added,
        )

    def trigger_scenario(self, scenario_type: ScenarioType) -> ScenarioResponse:
        """TODO: Inject live scenario into Firebase and trigger immediate agent response."""
        active = "NONE" if scenario_type == "CLEAR" else scenario_type
        self._state.grid.active_scenario = active  # type: ignore[assignment]
        return ScenarioResponse(
            status="ok",
            active_scenario=active,
            message=f"Scenario '{scenario_type}' acknowledged (stub orchestrator).",
        )
