"""Microgrid orchestrator connecting Firebase RTDB and deterministic physics."""

from __future__ import annotations

from typing import Any, Dict, List

from firebase_manager import FirebaseManager, firebase_manager
from physics import step_microgrid_deterministic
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
    """Autonomous agent for House 14-A (Solar Villa) — Milestone 2 Gemini layer hook."""

    def evaluate(self, state: FirebaseRootState) -> Dict[str, Any]:
        return {
            "agent": "PROSUMER_14A",
            "available_kw": max(0.0, state.houses.house_a.solar_kw - state.houses.house_a.load_kw),
            "action": "HOLD",
            "reason": "Deterministic baseline active.",
        }


class ConsumerAgent:
    """Autonomous agent for Plaza Shop 4-B (Workshop) — Milestone 2 Gemini layer hook."""

    def evaluate(self, state: FirebaseRootState) -> Dict[str, Any]:
        return {
            "agent": "CONSUMER_4B",
            "requested_kw": max(0.0, state.houses.house_b.load_kw - state.houses.house_b.solar_kw),
            "action": "WAIT",
            "reason": "Deterministic baseline active.",
        }


class GridGuardianAgent:
    """Society microgrid safety, transformer, and settlement guardian — Milestone 2 hook."""

    def inspect_and_settle(
        self,
        state: FirebaseRootState,
        prosumer_offer: Dict[str, Any],
        consumer_bid: Dict[str, Any],
    ) -> ActiveTrade:
        return state.active_trade


class MicrogridOrchestrator:
    """Coordinates simulation ticks, scenario injection, and Firebase sync."""

    def __init__(self, manager: FirebaseManager = firebase_manager) -> None:
        self.fb = manager
        self.prosumer = ProsumerAgent()
        self.consumer = ConsumerAgent()
        self.guardian = GridGuardianAgent()

    def reset(self) -> SimResetResponse:
        """Persist initial 06:00 baseline to Firebase RTDB and return fresh state."""
        initial_dict = build_initial_firebase_state().model_dump(by_alias=True)
        fresh_dict = self.fb.reset_state(initial_dict)
        validated_state = FirebaseRootState.model_validate(fresh_dict)
        return SimResetResponse(
            status="reset",
            sim_time=validated_state.grid.sim_time,
            state=validated_state,
        )

    def tick(self, step_delta: int = 1) -> SimTickResponse:
        """Advance simulation by 30 * step_delta min, run deterministic physics, and sync Firebase."""
        current_state = self.fb.get_state()
        updated_state, log_events = step_microgrid_deterministic(
            current_state,
            step_delta=step_delta,
        )

        self.fb.update_state(updated_state)

        logs_added: List[AgentLog] = []
        for event in log_events:
            self.fb.append_log(
                event["time"],
                event["agent"],
                event["action"],
                event["message"],
            )
            logs_added.append(AgentLog(**event))

        active_trade = ActiveTrade.model_validate(updated_state["active_trade"])
        return SimTickResponse(
            status="ok",
            sim_time=updated_state["grid"]["sim_time"],
            step_index=updated_state["grid"]["step_index"],
            active_trade=active_trade,
            logs_added=logs_added,
        )

    def trigger_scenario(self, scenario_type: ScenarioType) -> ScenarioResponse:
        """Persist scenario selection in Firebase (full agentic reaction wired in Milestone 2)."""
        active = "NONE" if scenario_type == "CLEAR" else scenario_type
        state = self.fb.get_state()
        state["grid"]["active_scenario"] = active
        self.fb.update_state({"grid": state["grid"]})
        return ScenarioResponse(
            status="ok",
            active_scenario=active,
            message=f"Scenario '{scenario_type}' acknowledged (stub orchestrator).",
        )
