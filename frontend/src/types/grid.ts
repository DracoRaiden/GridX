export const UNIT_ECONOMICS = {
  WAPDA_TARIFF_PKR: 65.0,
  SOLAR_EXPORT_PKR: 11.0,
  P2P_CLEARING_PKR: 40.0,
  SELLER_NET_PKR: 30.5,
  SOCIETY_FEE_PKR: 8.0,
  PLATFORM_FEE_PKR: 1.5,
  TRANSFORMER_CAP_PCT: 80.0,
} as const;

export type GridStatus =
  | "NORMAL"
  | "WARNING"
  | "CRITICAL"
  | "THROTTLED"
  | "ISOLATED";

export type ActiveScenario =
  | "NONE"
  | "CLOUD_DROP"
  | "PEAK_SPIKE"
  | "KUNDA_THEFT"
  | "MASJID_MODE";

export type ScenarioType =
  | "CLOUD_DROP"
  | "PEAK_SPIKE"
  | "KUNDA_THEFT"
  | "MASJID_MODE"
  | "CLEAR";

export const WEATHER_LOCATIONS = ["Swabi", "Peshawar", "Lahore", "Islamabad"] as const;
export type WeatherLocation = (typeof WEATHER_LOCATIONS)[number];

export type HouseRole = "PROSUMER" | "CONSUMER";

export type CityId = "swabi" | "peshawar" | "islamabad" | "lahore";

export type WeatherTrend = "RISING" | "DROPPING" | "STABLE";

export type WeatherSource =
  | "open-meteo-live"
  | "clear-sky-demo"
  | "synthetic-fallback";

export interface WeatherSnapshot {
  city: CityId | string;
  city_label: string;
  irradiance_wm2: number;
  cloud_cover_pct: number;
  temperature_c: number;
  next_hour_irradiance_wm2: number;
  next_hour_cloud_cover_pct: number;
  trend: WeatherTrend;
  source: WeatherSource;
  fetched_at: string;
}

export interface KundaAlert {
  detected: boolean;
  leak_kw: number;
  isolated_node: string | null;
  explanation: string;
}

export interface GridState {
  sim_time: string;
  step_index: number;
  wapda_tariff_pkr: number;
  solar_export_pkr: number;
  p2p_clearing_pkr: number;
  transformer_load_pct: number;
  transformer_cap_pct: number;
  status: GridStatus;
  active_scenario: ActiveScenario;
  kunda_alert: KundaAlert;
  weather?: WeatherSnapshot | null;
  use_live_weather?: boolean;
}

export interface ProsumerHouseState {
  name: string;
  role: "PROSUMER";
  solar_kw: number;
  load_kw: number;
  intake_kw?: number;
  export_kw?: number;
  battery_pct: number;
  min_battery_guardrail: number;
  wallet_pkr: number;
  wapda_baseline_pkr: number;
  masjid_donation_kwh: number;
  digital_twin_profile?: DigitalTwinProfile | null;
}

export interface ConsumerHouseState {
  name: string;
  role: "CONSUMER";
  solar_kw: number;
  load_kw: number;
  intake_kw?: number;
  export_kw?: number;
  battery_pct: number;
  max_buy_price_pkr: number;
  wallet_pkr: number;
  saved_vs_grid_pkr: number;
  digital_twin_profile?: DigitalTwinProfile | null;
}

export type HouseState = ProsumerHouseState | ConsumerHouseState;

export interface MasjidState {
  name: string;
  total_donated_kwh: number;
}

export interface HousesState {
  house_a: ProsumerHouseState;
  house_b: ConsumerHouseState;
  masjid: MasjidState;
}

export interface SocietyMetrics {
  total_kwh_traded: number;
  society_transit_revenue_pkr: number;
  echogrid_platform_fee_pkr: number;
  co2_saved_kg: number;
}

export interface ActiveTrade {
  from: string;
  to: string;
  kwh: number;
  clearing_price_pkr: number;
  seller_net_pkr: number;
  society_fee_pkr: number;
  platform_fee_pkr: number;
  approved_by_guardian: boolean;
  timestamp: string;
}

export interface AgentLog {
  id?: string;
  time: string;
  agent: string;
  action: string;
  message: string;
  receipt?: AgentReceipt | null;
  transaction?: TransactionReceipt | null;
}

export interface TransactionReceipt {
  seller_node: string;
  seller_name: string;
  buyer_node: string;
  buyer_name: string;
  energy_kwh: number;
  price_per_kwh_pkr: number;
  buyer_paid_pkr: number;
  seller_received_pkr: number;
  society_fee_per_kwh_pkr: number;
  society_received_pkr: number;
  platform_fee_per_kwh_pkr: number;
  platform_received_pkr: number;
  society_revenue_total_pkr: number;
  transformer_load_pct: number;
}

export interface AgentToolCallReceipt {
  tool_name: string;
  inputs: Record<string, unknown>;
  outputs: unknown;
  status: "success" | "error";
}

export interface AgentReceipt {
  timestamp: string;
  agent: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  rationale: string;
  status: "success" | "error";
  tool_calls: AgentToolCallReceipt[];
}

export interface DispatchTicket {
  incident_id: string;
  incident_type: "KUNDA_THEFT" | "TRANSFORMER_OVERLOAD";
  status: "ACTIVE" | "CLEARED";
  created_at: string;
  details: string;
}

export interface FirebaseRootState {
  grid: GridState;
  houses: HousesState;
  society_metrics: SocietyMetrics;
  active_trade: ActiveTrade;
  logs: Record<string, AgentLog>;
  dispatch_tickets: DispatchTicket[];
}

// --- FastAPI Request / Response Contracts ---

export interface HealthResponse {
  status: string;
  service: string;
  weather_provider?: string;
  tts_enabled?: boolean;
}

export interface SupportedCityInfo {
  city: CityId;
  label: string;
  lat: number;
  lon: number;
}

export interface WeatherSummaryResponse {
  city: CityId;
  city_label: string;
  lat: number;
  lon: number;
  tilt_deg: number;
  azimuth_deg: number;
  peak_irradiance_wm2: number;
  peak_irradiance_time: string;
  peak_solar_kw: number;
  peak_solar_time: string;
  avg_daytime_cloud_cover_pct: number;
  avg_daytime_temperature_c: number;
  midday_snapshot?: WeatherSnapshot & { sim_time?: string; solar_kw?: number };
  source: WeatherSource;
  fetched_at: string;
  cache_ttl_seconds: number;
  supported_cities: SupportedCityInfo[];
}

export interface LocationResponse {
  status: string;
  city: CityId;
  weather: WeatherSnapshot;
  house_a_solar_kw: number;
}

export interface SimResetResponse {
  status: string;
  sim_time: string;
  state: FirebaseRootState;
}

export interface SimSnapshotResponse {
  state: FirebaseRootState;
}

export interface SimRestoreResponse {
  status: string;
  state: FirebaseRootState;
}

export interface SimTickResponse {
  status: string;
  sim_time: string;
  step_index: number;
  active_trade: ActiveTrade;
  logs_added: AgentLog[];
}

export interface ScenarioResponse {
  status: string;
  active_scenario: string;
  message: string;
}

export interface WeatherResponse {
  status: "live" | "unavailable";
  location: WeatherLocation;
  cloud_cover_pct: number | null;
  shortwave_radiation_w_m2: number | null;
  observed_at: string | null;
  fetched_at: string | null;
  source: string;
  message: string | null;
}

export interface RecommendedGuardrails {
  min_battery_guardrail: number;
  max_buy_price_pkr: number;
}

export interface DigitalTwinProfile {
  system_kw: number;
  daily_production_kwh: number;
  daily_consumption_kwh: number;
  utility_provider: string;
  billing_month: string;
  source: "bill_estimate";
  updated_at: string;
}

export interface BillAuditResponse {
  utility_provider: string;
  billing_month: string;
  peak_units_kwh: number;
  off_peak_units_kwh: number;
  exported_solar_kwh: number;
  total_bill_pkr: number;
  effective_tariff_pkr: number;
  net_billing_loss_pkr: number;
  estimated_echogrid_monthly_savings_pkr: number;
  recommended_guardrails: RecommendedGuardrails;
  summary: string;
  target_house: "house_a" | "house_b";
  digital_twin_profile: DigitalTwinProfile;
  role?: HouseRole;
  consumer_name?: string;
  monthly_units_kwh?: number;
  peak_tariff_pkr?: number;
  current_net_billing_income_pkr?: number | null;
  echogrid_projected_income_pkr?: number | null;
  current_grid_cost_pkr?: number | null;
  echogrid_projected_cost_pkr?: number | null;
  monthly_net_gain_pkr?: number;
}

export interface VoiceCommandResponse {
  transcript: string;
  action_taken: string;
  reply: string;
  updated_guardrails: Record<string, number | string | boolean>;
  reply_language?: "ur" | "en";
  speech_text?: string | null;
  audio_base64?: string | null;
  audio_mime_type?: string | null;
  tts_provider?: string | null;
}
