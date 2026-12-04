"""Pydantic v2 schemas and unit economics constants matching CONTRACT.md."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, Union
from pydantic import BaseModel, ConfigDict, Field

# 2026 Private Society Unit Economics (Exact Constants)
WAPDA_TARIFF_PKR: float = 65.0
SOLAR_EXPORT_PKR: float = 11.0
P2P_CLEARING_PKR: float = 40.0
SELLER_NET_PKR: float = 30.5
SOCIETY_FEE_PKR: float = 8.0
PLATFORM_FEE_PKR: float = 1.5
TRANSFORMER_CAP_PCT: float = 80.0

GridStatus = Literal["NORMAL", "WARNING", "CRITICAL", "THROTTLED", "ISOLATED"]
ActiveScenario = Literal["NONE", "CLOUD_DROP", "PEAK_SPIKE", "KUNDA_THEFT", "MASJID_MODE"]
ScenarioType = Literal["CLOUD_DROP", "PEAK_SPIKE", "KUNDA_THEFT", "MASJID_MODE", "CLEAR"]
CityKey = Literal["swabi", "peshawar", "islamabad", "lahore"]
WeatherTrend = Literal["RISING", "DROPPING", "STABLE"]
WeatherSource = Literal["open-meteo-live", "clear-sky-demo", "synthetic-fallback"]
WeatherLocation = Literal["Swabi", "Peshawar", "Lahore", "Islamabad"]
CityKey = Literal["swabi", "peshawar", "lahore", "islamabad"]
WeatherTrend = Literal["DROPPING", "RISING", "STABLE"]
WeatherSource = Literal["open-meteo-live", "synthetic-fallback", "clear-sky-demo"]


class KundaAlert(BaseModel):
    detected: bool = False
    leak_kw: float = 0.0
    isolated_node: Optional[str] = None
    explanation: str = ""


class WeatherSnapshot(BaseModel):
    city: str = "swabi"
    city_label: str = "Swabi / Topi (KP)"
    irradiance_wm2: float = 0.0
    cloud_cover_pct: float = 0.0
    temperature_c: float = 18.0
    next_hour_irradiance_wm2: float = 0.0
    next_hour_cloud_cover_pct: float = 0.0
    trend: WeatherTrend = "STABLE"
    source: WeatherSource = "synthetic-fallback"
    fetched_at: str = ""


class GridState(BaseModel):
    sim_time: str = "06:00"
    step_index: int = 0
    wapda_tariff_pkr: float = WAPDA_TARIFF_PKR
    solar_export_pkr: float = SOLAR_EXPORT_PKR
    p2p_clearing_pkr: float = P2P_CLEARING_PKR
    transformer_load_pct: float = 35.0
    transformer_cap_pct: float = TRANSFORMER_CAP_PCT
    status: GridStatus = "NORMAL"
    active_scenario: ActiveScenario = "NONE"
    kunda_alert: KundaAlert = Field(default_factory=KundaAlert)
    weather: Optional[WeatherSnapshot] = None
    use_live_weather: bool = True


class DigitalTwinProfile(BaseModel):
    system_kw: float
    daily_production_kwh: float
    daily_consumption_kwh: float
    utility_provider: str
    billing_month: str
    source: str = "bill_estimate"
    updated_at: str


class ProsumerHouseState(BaseModel):
    name: str = "House 14-A (Solar Villa)"
    role: Literal["PROSUMER"] = "PROSUMER"
    solar_kw: float = 0.0
    load_kw: float = 0.8
    intake_kw: float = 0.0
    export_kw: float = 0.0
    battery_pct: float = 50.0
    min_battery_guardrail: float = 30.0
    wallet_pkr: float = 1000.0
    wapda_baseline_pkr: float = 1000.0
    masjid_donation_kwh: float = 0.0
    digital_twin_profile: Optional["DigitalTwinProfile"] = None


class ConsumerHouseState(BaseModel):
    name: str = "Plaza Shop 4-B (Workshop)"
    role: Literal["CONSUMER"] = "CONSUMER"
    solar_kw: float = 0.0
    load_kw: float = 1.5
    intake_kw: float = 0.0
    export_kw: float = 0.0
    battery_pct: float = 20.0
    max_buy_price_pkr: float = 45.0
    wallet_pkr: float = 5000.0
    saved_vs_grid_pkr: float = 0.0
    digital_twin_profile: Optional["DigitalTwinProfile"] = None


class MasjidState(BaseModel):
    name: str = "Sector C Jamia Masjid"
    total_donated_kwh: float = 0.0


class HousesState(BaseModel):
    house_a: ProsumerHouseState = Field(default_factory=ProsumerHouseState)
    house_b: ConsumerHouseState = Field(default_factory=ConsumerHouseState)
    masjid: MasjidState = Field(default_factory=MasjidState)


class SocietyMetrics(BaseModel):
    total_kwh_traded: float = 0.0
    society_transit_revenue_pkr: float = 0.0
    echogrid_platform_fee_pkr: float = 0.0
    co2_saved_kg: float = 0.0


class ActiveTrade(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_node: str = Field(default="house_a", alias="from")
    to: str = "house_b"
    kwh: float = 0.0
    clearing_price_pkr: float = P2P_CLEARING_PKR
    seller_net_pkr: float = SELLER_NET_PKR
    society_fee_pkr: float = SOCIETY_FEE_PKR
    platform_fee_pkr: float = PLATFORM_FEE_PKR
    approved_by_guardian: bool = True
    timestamp: str = "06:00"


class AgentLog(BaseModel):
    time: str
    agent: str
    action: str
    message: str
    receipt: Optional[Dict[str, Any]] = None
    transaction: Optional[Dict[str, Any]] = None


class DispatchTicket(BaseModel):
    incident_id: str
    incident_type: Literal["KUNDA_THEFT", "TRANSFORMER_OVERLOAD"]
    status: Literal["ACTIVE", "CLEARED"] = "ACTIVE"
    created_at: str
    details: str


class FirebaseRootState(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    grid: GridState = Field(default_factory=GridState)
    houses: HousesState = Field(default_factory=HousesState)
    society_metrics: SocietyMetrics = Field(default_factory=SocietyMetrics)
    active_trade: ActiveTrade = Field(default_factory=ActiveTrade)
    logs: Dict[str, AgentLog] = Field(default_factory=dict)
    dispatch_tickets: List[DispatchTicket] = Field(default_factory=list)


def build_initial_firebase_state(
    city: Optional[str] = None,
    use_live_weather: bool = True,
) -> FirebaseRootState:
    """Return the clean 06:00 baseline matching CONTRACT.md with step-0 weather populated."""
    import weather_service

    resolved_city = weather_service.normalize_city(city, strict=False)
    step_weather = weather_service.get_step_weather(
        resolved_city, 0, use_live_weather=use_live_weather
    )
    weather_snap = WeatherSnapshot.model_validate(weather_service.to_weather_snapshot(step_weather))

    return FirebaseRootState(
        grid=GridState(weather=weather_snap, use_live_weather=use_live_weather),
        houses=HousesState(),
        society_metrics=SocietyMetrics(),
        active_trade=ActiveTrade(),
        logs={
            "sample_id": AgentLog(
                time="06:00",
                agent="GRID_GUARDIAN",
                action="INIT",
                message="Society microgrid initialized.",
            )
        },
    )


# --- API Request / Response Models ---


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "echogrid-api"
    firebase_connected: bool = False
    llm_provider: str = "groq"
    groq_configured: bool = False
    weather_provider: str = "open-meteo"
    tts_enabled: bool = True
    llm_metrics: Dict[str, Any] = Field(default_factory=dict)


class LocationRequest(BaseModel):
    city: CityKey
    use_live_weather: Optional[bool] = None


class LocationResponse(BaseModel):
    status: str = "ok"
    city: str
    weather: WeatherSnapshot
    house_a_solar_kw: float


class SimResetRequest(BaseModel):
    hard_reset: bool = False


class SimResetResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    status: str = "reset"
    sim_time: str = "06:00"
    state: FirebaseRootState


class SimSnapshotResponse(BaseModel):
    state: FirebaseRootState


class SimRestoreRequest(BaseModel):
    state: FirebaseRootState


class SimRestoreResponse(BaseModel):
    status: str = "restored"
    state: FirebaseRootState


class SimTickRequest(BaseModel):
    step_delta: int = Field(default=1, ge=1, le=48)
    weather_location: Optional[WeatherLocation] = None


class SimTickResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    status: str = "ok"
    sim_time: str
    step_index: int
    active_trade: ActiveTrade
    logs_added: List[AgentLog]


class ScenarioRequest(BaseModel):
    type: ScenarioType
    weather_location: Optional[WeatherLocation] = None


class ScenarioResponse(BaseModel):
    status: str = "ok"
    active_scenario: str
    message: str


class WeatherResponse(BaseModel):
    status: Literal["live", "unavailable"]
    location: WeatherLocation
    cloud_cover_pct: Optional[float] = None
    shortwave_radiation_w_m2: Optional[float] = None
    observed_at: Optional[str] = None
    fetched_at: Optional[str] = None
    source: str = "Open-Meteo"
    message: Optional[str] = None


class RecommendedGuardrails(BaseModel):
    min_battery_guardrail: float
    max_buy_price_pkr: float


class BillAuditResponse(BaseModel):
    utility_provider: str
    billing_month: str
    peak_units_kwh: float
    off_peak_units_kwh: float
    exported_solar_kwh: float
    total_bill_pkr: float
    effective_tariff_pkr: float
    net_billing_loss_pkr: float
    estimated_echogrid_monthly_savings_pkr: float
    recommended_guardrails: RecommendedGuardrails
    summary: str
    # Backward-compatible M3 audit breakdown fields
    role: Literal["PROSUMER", "CONSUMER"] = "PROSUMER"
    consumer_name: str = ""
    monthly_units_kwh: float = 0.0
    peak_tariff_pkr: float = WAPDA_TARIFF_PKR
    current_net_billing_income_pkr: Optional[float] = None
    echogrid_projected_income_pkr: Optional[float] = None
    current_grid_cost_pkr: Optional[float] = None
    echogrid_projected_cost_pkr: Optional[float] = None
    monthly_net_gain_pkr: float = 0.0
    target_house: str = "house_a"
    applied_guardrails: Dict[str, Any] = Field(default_factory=dict)
    analysis_source: str = "groq_vision"
    digital_twin_profile: DigitalTwinProfile


class VoiceCommandResponse(BaseModel):
    transcript: str
    action_taken: str
    reply: str
    updated_guardrails: Dict[str, Union[float, int, str, bool]] = Field(default_factory=dict)
    reply_language: Literal["ur", "en"] = "en"
    speech_text: Optional[str] = None
    audio_base64: Optional[str] = None
    audio_mime_type: Optional[str] = None
    tts_provider: Optional[str] = None
