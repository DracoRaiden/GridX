"""Echo-Grid FastAPI entrypoint matching CONTRACT.md."""

from __future__ import annotations

import logging
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse


def _load_startup_env() -> None:
    backend_dir = Path(__file__).resolve().parent
    repo_root = backend_dir.parent
    loaded_any = False
    for env_path in (backend_dir / ".env", repo_root / ".env"):
        if env_path.is_file():
            load_dotenv(dotenv_path=env_path, override=False)
            loaded_any = True
    if not loaded_any:
        load_dotenv()


_load_startup_env()

from firebase_manager import firebase_manager  # noqa: E402
from llm_client import llm_client  # noqa: E402
from multimodal import process_voice_command, scan_and_audit_bill  # noqa: E402
from orchestrator import MicrogridOrchestrator  # noqa: E402
from schemas import (  # noqa: E402
    ActiveTrade,
    AgentLog,
    BillAuditResponse,
    FirebaseRootState,
    HealthResponse,
    LocationRequest,
    LocationResponse,
    ScenarioRequest,
    ScenarioResponse,
    SimRestoreRequest,
    SimRestoreResponse,
    SimResetRequest,
    SimResetResponse,
    SimSnapshotResponse,
    SimTickRequest,
    SimTickResponse,
    VoiceCommandResponse,
    WeatherLocation,
    WeatherResponse,
    WeatherSnapshot,
    build_initial_firebase_state,
)
import tts_service  # noqa: E402
import weather_service  # noqa: E402
from solar_weather import get_current_weather  # noqa: E402

logger = logging.getLogger(__name__)

MAX_BILL_IMAGE_BYTES: int = 10 * 1024 * 1024
MAX_VOICE_AUDIO_BYTES: int = 15 * 1024 * 1024
ALLOWED_BILL_MIME_TYPES = {"image/png", "image/jpeg", "image/webp"}

# Global re-entrant lock serializing all Firebase read-modify-write endpoints so
# rapid Next.js auto-play polling + simultaneous scenario/voice clicks never race.
state_lock = threading.RLock()
_action_cooldowns_s = {
    "tick": 2.5,
    "scenario": 3.0,
    "bill_scan": 8.0,
    "voice_command": 4.0,
}
_action_last_started_at: Dict[str, float] = {}


class ActionCooldownError(Exception):
    def __init__(self, action: str, remaining_s: float) -> None:
        self.action = action
        self.remaining_s = remaining_s


def _enforce_action_cooldown(action: str) -> None:
    now = time.monotonic()
    cooldown_s = _action_cooldowns_s[action]
    last_started = _action_last_started_at.get(action)
    if last_started is not None:
        remaining_s = cooldown_s - (now - last_started)
        if remaining_s > 0.0:
            raise ActionCooldownError(action, remaining_s)
    _action_last_started_at[action] = now

app = FastAPI(
    title="Echo-Grid API",
    description="Private Society Agentic P2P Energy Trading Platform API",
    version="1.0.0",
)

DEFAULT_CORS_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://echo-grid-the-airbnb-of-electricity.vercel.app",
)
DEFAULT_CORS_ORIGIN_REGEX = r"^https://[a-z0-9-]+\.vercel\.app$"


def _normalize_cors_origin(raw: str) -> str:
    cleaned = raw.strip().strip("\"'")
    md_match = re.match(r"^\[(https?://[^\]\s]+)\]\((https?://[^)\s]+)\)$", cleaned, re.IGNORECASE)
    if md_match:
        cleaned = md_match.group(1)
    return cleaned.rstrip("/")


raw_origins = os.getenv("ALLOWED_ORIGINS", "")
parsed_origins = [
    normalized
    for normalized in (_normalize_cors_origin(origin) for origin in raw_origins.split(","))
    if normalized
]
has_wildcard_origin = "*" in parsed_origins
if has_wildcard_origin:
    allowed_origins = ["*"]
else:
    allowed_origins = list(dict.fromkeys([*DEFAULT_CORS_ORIGINS, *parsed_origins]))

raw_origin_regex = os.getenv("ALLOWED_ORIGIN_REGEX", "").strip()
if raw_origin_regex.lower() in {"none", "off", "false"}:
    allowed_origin_regex: Optional[str] = None
else:
    allowed_origin_regex = raw_origin_regex or DEFAULT_CORS_ORIGIN_REGEX

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=allowed_origin_regex,
    allow_credentials=not has_wildcard_origin,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def request_validation_exception_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    sanitized_errors: List[Dict[str, Any]] = []
    for err in exc.errors():
        sanitized_errors.append(
            {
                "loc": list(err.get("loc", ())),
                "msg": str(err.get("msg", "Invalid request field.")),
                "type": str(err.get("type", "value_error")),
            }
        )
    return JSONResponse(status_code=422, content={"detail": sanitized_errors})


@app.exception_handler(ActionCooldownError)
async def action_cooldown_exception_handler(
    _request: Request,
    exc: ActionCooldownError,
) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "detail": f"Please wait before repeating this {exc.action.replace('_', ' ')} action.",
            "cooldown_remaining_s": round(exc.remaining_s, 2),
        },
        headers={"Retry-After": str(max(1, int(exc.remaining_s + 0.99)))},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(
    request: Request,
    exc: Exception,
) -> JSONResponse:
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Please try again."},
    )


orchestrator = MicrogridOrchestrator(manager=firebase_manager, llm=llm_client)


@app.api_route("/", methods=["GET", "HEAD"])
def root() -> Dict[str, str]:
    return {
        "status": "ok",
        "service": "echogrid-api",
        "health": "/health",
        "docs": "/docs",
    }


@app.api_route("/health", methods=["GET", "HEAD"], response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="echogrid-api",
        firebase_connected=firebase_manager.connected,
        llm_provider="groq",
        groq_configured=bool(os.getenv("GROQ_API_KEY")),
        weather_provider="open-meteo",
        tts_enabled=os.getenv("ENABLE_TTS", "true").strip().lower() != "false",
        llm_metrics=llm_client.get_metrics(),
    )


@app.get("/api/state")
def get_live_state() -> Dict[str, Any]:
    with state_lock:
        state = firebase_manager.get_state()
        return {
            "status": "ok",
            "firebase_connected": firebase_manager.connected,
            "state": state,
        }


@app.get("/api/weather")
def get_weather(
    city: Optional[str] = None,
    location: Optional[WeatherLocation] = None,
) -> Dict[str, Any]:
    if location is not None:
        return WeatherResponse.model_validate(get_current_weather(location)).model_dump()

    target_city = city if city is not None else weather_service.get_default_city()
    try:
        return weather_service.get_city_forecast_summary(target_city)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/sim/location", response_model=LocationResponse)
def sim_location(payload: LocationRequest) -> LocationResponse:
    with state_lock:
        current_state = firebase_manager.get_state()
        step_index = int(current_state.get("grid", {}).get("step_index", 0))
        use_live = True if payload.use_live_weather is None else bool(payload.use_live_weather)
        step_weather = weather_service.get_step_weather(
            payload.city, step_index, use_live_weather=use_live
        )
        weather_snap = weather_service.to_weather_snapshot(step_weather)
        current_state["grid"]["weather"] = weather_snap
        current_state["grid"]["use_live_weather"] = use_live
        firebase_manager.update_state({"grid": current_state["grid"]})

        sim_time = str(current_state["grid"]["sim_time"])
        solar_kw = float(current_state["houses"]["house_a"]["solar_kw"])

        firebase_manager.append_log(
            sim_time,
            "GRID_GUARDIAN",
            "SWITCH_LOCATION",
            (
                f"Switched microgrid weather location to {weather_snap['city_label']} "
                f"({weather_snap['irradiance_wm2']:.0f} W/m², {weather_snap['cloud_cover_pct']:.0f}% clouds, "
                f"{weather_snap['trend']}, solar {solar_kw:.2f} kW, source={weather_snap['source']})."
            ),
            {
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "agent": "GRID_GUARDIAN",
                "inputs": {"city": payload.city, "use_live_weather": use_live},
                "outputs": weather_snap,
                "rationale": "Updated weather context without advancing or settling the simulation.",
                "status": "success",
                "tool_calls": [],
            },
        )
        return LocationResponse(
            status="ok",
            city=str(weather_snap["city"]),
            weather=WeatherSnapshot.model_validate(weather_snap),
            house_a_solar_kw=solar_kw,
        )


@app.post("/api/sim/reset", response_model=SimResetResponse, response_model_by_alias=True)
def sim_reset(payload: SimResetRequest = Body(default_factory=SimResetRequest)) -> SimResetResponse:
    with state_lock:
        current_state = firebase_manager.get_state()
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
        if not payload.hard_reset:
            old_houses = current_state.get("houses", {})
            for house_key, keys in {
                "house_a": (
                    "name",
                    "min_battery_guardrail",
                    "masjid_donation_kwh",
                    "digital_twin_profile",
                ),
                "house_b": ("name", "max_buy_price_pkr", "digital_twin_profile"),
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
        fresh_dict = firebase_manager.reset_state(initial_dict)
        validated_state = FirebaseRootState.model_validate(fresh_dict)
        return SimResetResponse(
            status="reset",
            sim_time=validated_state.grid.sim_time,
            state=validated_state,
        )


@app.get("/api/sim/snapshot", response_model=SimSnapshotResponse, response_model_by_alias=True)
def sim_snapshot() -> SimSnapshotResponse:
    with state_lock:
        return SimSnapshotResponse(
            state=FirebaseRootState.model_validate(firebase_manager.get_state())
        )


@app.post("/api/sim/restore", response_model=SimRestoreResponse, response_model_by_alias=True)
def sim_restore(payload: SimRestoreRequest) -> SimRestoreResponse:
    with state_lock:
        restored = firebase_manager.restore_state(payload.state.model_dump(by_alias=True))
        return SimRestoreResponse(state=FirebaseRootState.model_validate(restored))


@app.post("/api/sim/tick", response_model=SimTickResponse, response_model_by_alias=True)
def sim_tick(payload: SimTickRequest = Body(default_factory=SimTickRequest)) -> SimTickResponse:
    with state_lock:
        _enforce_action_cooldown("tick")
        current_state = firebase_manager.get_state()
        updated_state, log_events = orchestrator.run_tick(
            current_state,
            payload.step_delta,
            weather_location=payload.weather_location,
        )
        firebase_manager.update_state(updated_state)

        logs_added = []
        for event in log_events:
            firebase_manager.append_log(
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


@app.post("/api/sim/scenario", response_model=ScenarioResponse)
def sim_scenario(payload: ScenarioRequest) -> ScenarioResponse:
    with state_lock:
        _enforce_action_cooldown("scenario")
        current_state = firebase_manager.get_state()
        updated_state, log_events = orchestrator.run_scenario(
            current_state,
            payload.type,
            weather_location=payload.weather_location,
        )
        firebase_manager.update_state(updated_state)

        for event in log_events:
            firebase_manager.append_log(
                event["time"],
                event["agent"],
                event["action"],
                event["message"],
                event.get("receipt"),
            )

        active_scenario = updated_state["grid"]["active_scenario"]
        summary_msg = (
            log_events[-1]["message"]
            if log_events
            else f"Scenario '{payload.type}' injected."
        )
        return ScenarioResponse(
            status="ok",
            active_scenario=active_scenario,
            message=summary_msg,
        )


@app.post("/api/agent/bill-scan", response_model=BillAuditResponse)
async def agent_bill_scan(
    file: Optional[UploadFile] = File(default=None),
    sample_id: Optional[str] = Form(default=None),
) -> BillAuditResponse:
    clean_sample_id = sample_id.strip().lower() if sample_id and sample_id.strip() else None

    if file is None and not clean_sample_id:
        raise HTTPException(
            status_code=400,
            detail="Provide either a bill image 'file' or a 'sample_id' ('pesco_1' | 'lesco_1').",
        )

    if clean_sample_id and clean_sample_id not in {"pesco_1", "lesco_1"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid sample_id. Allowed values: 'pesco_1', 'lesco_1'.",
        )

    file_bytes: Optional[bytes] = None
    mime_type: Optional[str] = None
    if file is not None:
        raw_mime = (file.content_type or "").strip().lower().split(";")[0]
        if raw_mime == "image/jpg":
            raw_mime = "image/jpeg"
        if raw_mime not in ALLOWED_BILL_MIME_TYPES:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Unsupported image MIME type '{file.content_type}'. "
                    "Allowed types: image/png, image/jpeg, image/webp."
                ),
            )

        file_bytes = await file.read(MAX_BILL_IMAGE_BYTES + 1)
        if len(file_bytes) > MAX_BILL_IMAGE_BYTES:
            raise HTTPException(
                status_code=400,
                detail="Uploaded bill image exceeds the 10 MB maximum size limit.",
            )
        if len(file_bytes) == 0:
            if not clean_sample_id:
                raise HTTPException(status_code=400, detail="Uploaded bill image file is empty.")
            file_bytes = None
        else:
            mime_type = raw_mime

    def _locked_bill_scan() -> Dict[str, Any]:
        with state_lock:
            _enforce_action_cooldown("bill_scan")
            return scan_and_audit_bill(
                firebase_manager,
                llm_client,
                file_bytes,
                mime_type,
                clean_sample_id,
            )

    try:
        result = await run_in_threadpool(_locked_bill_scan)
        return BillAuditResponse.model_validate(result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/tts")
async def synthesize_tts(
    payload: Dict[str, Any] = Body(...),
) -> Dict[str, Optional[str]]:
    raw_text = str(payload.get("text", "")).strip()
    if not raw_text:
        raise HTTPException(status_code=400, detail="Provide non-empty 'text' for TTS synthesis.")
    raw_lang = str(payload.get("lang", "en")).strip().lower()
    lang = "ur" if raw_lang.startswith("ur") else "en"
    return await run_in_threadpool(tts_service.synthesize_speech, raw_text, lang)


@app.post("/api/agent/voice-command", response_model=VoiceCommandResponse)
async def agent_voice_command(
    audio: Optional[UploadFile] = File(default=None),
    text: Optional[str] = Form(default=None),
    tts_enabled: bool = Form(default=True),
) -> VoiceCommandResponse:
    clean_text = text.strip() if text and text.strip() else None

    audio_bytes: Optional[bytes] = None
    audio_filename: Optional[str] = None
    audio_content_type: Optional[str] = None
    if audio is not None:
        audio_bytes = await audio.read(MAX_VOICE_AUDIO_BYTES + 1)
        if len(audio_bytes) > MAX_VOICE_AUDIO_BYTES:
            raise HTTPException(
                status_code=400,
                detail="Uploaded audio file exceeds the 15 MB maximum size limit.",
            )
        if len(audio_bytes) == 0:
            audio_bytes = None
        else:
            audio_filename = audio.filename or "command.webm"
            audio_content_type = audio.content_type

    if audio_bytes is None and not clean_text:
        raise HTTPException(
            status_code=400,
            detail="Provide either an 'audio' file or a non-empty 'text' command.",
        )

    def _locked_voice_command() -> Dict[str, Any]:
        with state_lock:
            _enforce_action_cooldown("voice_command")
            return process_voice_command(
                firebase_manager,
                llm_client,
                audio_bytes,
                audio_filename,
                clean_text,
                orchestrator,
                content_type=audio_content_type,
                tts_enabled=tts_enabled,
            )

    try:
        result = await run_in_threadpool(_locked_voice_command)
        return VoiceCommandResponse.model_validate(result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
