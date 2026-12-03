"""Echo-Grid FastAPI entrypoint matching CONTRACT.md."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware


def _load_startup_env() -> None:
    backend_dir = Path(__file__).resolve().parent
    repo_root = backend_dir.parent
    for env_path in (backend_dir / ".env", repo_root / ".env"):
        if env_path.is_file():
            load_dotenv(dotenv_path=env_path, override=False)
            return
    load_dotenv()


_load_startup_env()

from firebase_manager import firebase_manager  # noqa: E402
from orchestrator import MicrogridOrchestrator  # noqa: E402
from schemas import (  # noqa: E402
    BillAuditResponse,
    HealthResponse,
    RecommendedGuardrails,
    ScenarioRequest,
    ScenarioResponse,
    SimResetRequest,
    SimResetResponse,
    SimTickRequest,
    SimTickResponse,
    VoiceCommandResponse,
)

app = FastAPI(
    title="Echo-Grid API",
    description="Private Society Agentic P2P Energy Trading Platform API",
    version="1.0.0",
)

raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000")
allowed_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

orchestrator = MicrogridOrchestrator(manager=firebase_manager)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="echogrid-api",
        firebase_connected=firebase_manager.connected,
    )


@app.post("/api/sim/reset", response_model=SimResetResponse, response_model_by_alias=True)
def sim_reset(_: SimResetRequest = Body(default_factory=SimResetRequest)) -> SimResetResponse:
    return orchestrator.reset()


@app.post("/api/sim/tick", response_model=SimTickResponse, response_model_by_alias=True)
def sim_tick(payload: SimTickRequest = Body(default_factory=SimTickRequest)) -> SimTickResponse:
    return orchestrator.tick(step_delta=payload.step_delta)


@app.post("/api/sim/scenario", response_model=ScenarioResponse)
def sim_scenario(payload: ScenarioRequest) -> ScenarioResponse:
    return orchestrator.trigger_scenario(payload.type)


@app.post("/api/agent/bill-scan", response_model=BillAuditResponse)
async def agent_bill_scan(
    file: Optional[UploadFile] = File(default=None),
    sample_id: Optional[str] = Form(default=None),
) -> BillAuditResponse:
    if file is None and not sample_id:
        raise HTTPException(
            status_code=400,
            detail="Provide either a bill image 'file' or a 'sample_id' ('pesco_1' | 'lesco_1').",
        )

    if sample_id and sample_id not in {"pesco_1", "lesco_1"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid sample_id. Allowed values: 'pesco_1', 'lesco_1'.",
        )

    provider = "LESCO" if sample_id == "lesco_1" else "PESCO"
    source_label = sample_id or (file.filename if file else "uploaded_bill")

    return BillAuditResponse(
        utility_provider=provider,
        billing_month="2026-06",
        peak_units_kwh=320.0,
        off_peak_units_kwh=410.0,
        exported_solar_kwh=280.0,
        total_bill_pkr=36500.0,
        effective_tariff_pkr=50.0,
        net_billing_loss_pkr=8120.0,
        estimated_echogrid_monthly_savings_pkr=11400.0,
        recommended_guardrails=RecommendedGuardrails(
            min_battery_guardrail=35.0,
            max_buy_price_pkr=42.0,
        ),
        summary=(
            f"Stub audit for {provider} ({source_label}): under 2026 net-billing rules "
            "(11.0 PKR export vs 65.0 PKR peak), shifting surplus to P2P at 40.0 PKR/kWh "
            "recovers ~11,400 PKR/month."
        ),
    )


@app.post("/api/agent/voice-command", response_model=VoiceCommandResponse)
async def agent_voice_command(
    audio: Optional[UploadFile] = File(default=None),
    text: Optional[str] = Form(default=None),
) -> VoiceCommandResponse:
    if audio is None and not (text and text.strip()):
        raise HTTPException(
            status_code=400,
            detail="Provide either an 'audio' file or a non-empty 'text' command.",
        )

    transcript = (
        text.strip()
        if text and text.strip()
        else f"[Audio command received: {audio.filename if audio else 'recording'}]"
    )

    return VoiceCommandResponse(
        transcript=transcript,
        action_taken="NOOP_STUB",
        reply="Voice command received by Echo-Grid stub endpoint. Guardrails unchanged.",
        updated_guardrails={
            "min_battery_guardrail": 30.0,
            "max_buy_price_pkr": 45.0,
        },
    )
