# Echo-Grid Monorepo Contract (Single Source of Truth)

This document is the binding integration contract between the **Backend (`backend/`)** and **Frontend (`frontend/`)** for **Echo-Grid**.

---

## 1. Ownership & Branching Rules

- **Developer A (`backend/`):** Works exclusively inside `backend/` on branch `feat/backend`.
- **Developer B (`frontend/`):** Works exclusively inside `frontend/` on branch `feat/frontend`.
- **Contract Change Policy:** Never modify files in the other developer's folder without updating `CONTRACT.md` first and syncing both sides.

---

## 2. 2026 Private Society Unit Economics (Exact Constants)

- **Power & Load Units:** All power and load values MUST be stored strictly in **kW** (never Watts).
- **Grid Peak Tariff (`wapda_tariff_pkr`):** `65.0` PKR/kWh
- **Net-Billing Solar Export Rate (`solar_export_pkr`):** `11.0` PKR/kWh
- **P2P Clearing Price (`p2p_clearing_pkr`):** `40.0` PKR/kWh
- **Exact P2P Clearing Split (`30.5 + 8.0 + 1.5 = 40.0`):**
  - `30.5` PKR/kWh — Seller Net (`seller_net_pkr`)
  - `8.0` PKR/kWh — Private Society Transit Fee (`society_fee_pkr`)
  - `1.5` PKR/kWh — Echo-Grid Platform Fee (`platform_fee_pkr`)
- **Society Transformer Thermal Cap (`transformer_cap_pct`):** `80.0%`

---

## 3. Frozen Firebase Realtime Database Schema

**Data Flow:** Backend Writes -> Frontend Subscribes via `onValue`.

### Enum / Status Values
- `grid.status`: `"NORMAL" | "WARNING" | "CRITICAL" | "THROTTLED" | "ISOLATED"`
- `grid.active_scenario`: `"NONE" | "CLOUD_DROP" | "PEAK_SPIKE" | "KUNDA_THEFT" | "MASJID_MODE"`
- `grid.weather.city`: `"swabi" | "peshawar" | "islamabad" | "lahore"` *(optional additive weather object)*
- `grid.weather.trend`: `"RISING" | "DROPPING" | "STABLE"`
- `grid.weather.source`: `"open-meteo-live" | "clear-sky-demo" | "synthetic-fallback"`

### Root JSON Structure
```json
{
  "grid": {
    "sim_time": "06:00",
    "step_index": 0,
    "wapda_tariff_pkr": 65.0,
    "solar_export_pkr": 11.0,
    "p2p_clearing_pkr": 40.0,
    "transformer_load_pct": 35.0,
    "transformer_cap_pct": 80.0,
    "status": "NORMAL",
    "active_scenario": "NONE",
    "kunda_alert": {
      "detected": false,
      "leak_kw": 0.0,
      "isolated_node": null,
      "explanation": ""
    },
    "weather": {
      "city": "swabi",
      "city_label": "Swabi / Topi (KP)",
      "irradiance_wm2": 0.0,
      "cloud_cover_pct": 15.0,
      "temperature_c": 14.0,
      "next_hour_irradiance_wm2": 65.0,
      "next_hour_cloud_cover_pct": 18.0,
      "trend": "RISING",
      "source": "open-meteo-live",
      "fetched_at": "2026-12-04T06:00:00Z"
    }
  },
  "houses": {
    "house_a": {
      "name": "House 14-A (Solar Villa)",
      "role": "PROSUMER",
      "solar_kw": 0.0,
      "load_kw": 0.8,
      "battery_pct": 50.0,
      "min_battery_guardrail": 30.0,
      "wallet_pkr": 1000.0,
      "wapda_baseline_pkr": 1000.0,
      "masjid_donation_kwh": 0.0
    },
    "house_b": {
      "name": "Plaza Shop 4-B (Workshop)",
      "role": "CONSUMER",
      "solar_kw": 0.0,
      "load_kw": 1.5,
      "battery_pct": 20.0,
      "max_buy_price_pkr": 45.0,
      "wallet_pkr": 5000.0,
      "saved_vs_grid_pkr": 0.0
    },
    "masjid": {
      "name": "Sector C Jamia Masjid",
      "total_donated_kwh": 0.0
    }
  },
  "society_metrics": {
    "total_kwh_traded": 0.0,
    "society_transit_revenue_pkr": 0.0,
    "echogrid_platform_fee_pkr": 0.0,
    "co2_saved_kg": 0.0
  },
  "active_trade": {
    "from": "house_a",
    "to": "house_b",
    "kwh": 0.0,
    "clearing_price_pkr": 40.0,
    "seller_net_pkr": 30.5,
    "society_fee_pkr": 8.0,
    "platform_fee_pkr": 1.5,
    "approved_by_guardian": true,
    "timestamp": "06:00"
  },
  "logs": {
    "sample_id": {
      "time": "06:00",
      "agent": "GRID_GUARDIAN",
      "action": "INIT",
      "message": "Society microgrid initialized."
    }
  }
}
```

---

## 4. Frozen FastAPI Endpoint Contract

Base URL (local): `http://localhost:8000`

### `GET /health`
- **Response (`200 OK`):**
  ```json
  { "status": "ok", "service": "echogrid-api", "weather_provider": "open-meteo", "tts_enabled": true }
  ```

### `GET /api/weather?city=swabi`
- **Query Params:** Optional `city` (`"swabi" | "peshawar" | "islamabad" | "lahore"`, defaults to `"swabi"`). Returns HTTP `400` on unsupported city.
- **Behavior:** Fetches and caches (15-minute TTL) live Open-Meteo tilted rooftop irradiance (`tilt=32, azimuth=0, timezone=Asia/Karachi`) for the selected Pakistani society city, with graceful `synthetic-fallback` on timeout/offline.
- **Response (`200 OK`):**
  ```json
  {
    "city": "swabi",
    "city_label": "Swabi / Topi (KP)",
    "lat": 34.0708,
    "lon": 72.6436,
    "tilt_deg": 32,
    "azimuth_deg": 0,
    "peak_irradiance_wm2": 685.0,
    "peak_irradiance_time": "13:00",
    "peak_solar_kw": 5.75,
    "peak_solar_time": "13:00",
    "avg_daytime_cloud_cover_pct": 18.0,
    "avg_daytime_temperature_c": 19.4,
    "source": "open-meteo-live",
    "fetched_at": "2026-12-04T06:00:00Z",
    "cache_ttl_seconds": 900,
    "supported_cities": [
      { "city": "swabi", "label": "Swabi / Topi (KP)", "lat": 34.0708, "lon": 72.6436 }
    ]
  }
  ```

### `POST /api/sim/location`
- **Request Body:**
  ```json
  {
    "city": "swabi | peshawar | islamabad | lahore",
    "use_live_weather": true
  }
  ```
  *(Optional `use_live_weather`: defaults to `true` for live Open-Meteo irradiance; set `false` for sunny Clear-Sky Demo mode (`source: "clear-sky-demo"`, `cloud_cover_pct: 8.0`). Selected city and mode persist across ticks and resets.)*
- **Behavior:** Updates `grid.weather` in Firebase RTDB, immediately recalculates current-step solar yield (`step_delta=0`), and logs one `GRID_GUARDIAN` `SWITCH_LOCATION` event.
- **Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "city": "swabi",
    "weather": {
      "city": "swabi",
      "city_label": "Swabi / Topi (KP)",
      "irradiance_wm2": 685.0,
      "cloud_cover_pct": 18.0,
      "temperature_c": 19.4,
      "next_hour_irradiance_wm2": 610.0,
      "next_hour_cloud_cover_pct": 26.0,
      "trend": "DROPPING",
      "source": "open-meteo-live",
      "fetched_at": "2026-12-04T06:00:00Z"
    },
    "house_a_solar_kw": 5.75
  }
  ```

### `GET /api/weather?location=Swabi`
- **Supported locations:** `Swabi` | `Peshawar` | `Lahore` | `Islamabad` (defaults to `Swabi`).
- **Behavior:** Returns current Open-Meteo cloud cover and shortwave radiation with an explicit `live` or `unavailable` status. No API key is required. Responses are briefly cached.
- **Response (`200 OK`):**
  ```json
  {
    "status": "live",
    "location": "Swabi",
    "cloud_cover_pct": 18.0,
    "shortwave_radiation_w_m2": 540.0,
    "observed_at": "2026-06-15T12:00",
    "fetched_at": "2026-06-15T07:00:00+00:00",
    "source": "Open-Meteo",
    "message": null
  }
  ```

### `POST /api/sim/reset`
- **Request Body:** `{}`
- **Behavior:** Resets Firebase RTDB to the clean `06:00` baseline.
- **Response (`200 OK`):**
  ```json
  {
    "status": "reset",
    "sim_time": "06:00",
    "state": { "...": "FirebaseRootState" }
  }
  ```

### `POST /api/sim/tick`
- **Request Body:**
  ```json
  { "step_delta": 1, "weather_location": "Swabi" }
  ```
- **Behavior:** Advances simulation by `30` minutes per step, runs `ProsumerAgent`, `ConsumerAgent`, and `GridGuardianAgent`, and writes updated state and logs to Firebase RTDB. `weather_location` is optional and defaults to `Swabi`; the matching hourly Open-Meteo forecast grounds House 14-A solar before agent decisions and deterministic settlement. The ProsumerAgent also reserves forecast battery energy for the `18:00-22:00` Rs. 65/kWh peak, the `19:00-21:00` load-shedding window (modeled at Rs. 95/kWh diesel backup), and any upcoming Masjid pledge. During the outage, local P2P trades are settled before remaining demand uses the modeled diesel backup. If weather or the matching forecast is unavailable, the deterministic profile is retained.
- **Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "sim_time": "06:30",
    "step_index": 1,
    "active_trade": { "...": "ActiveTrade" },
    "logs_added": [ { "time": "06:30", "agent": "GRID_GUARDIAN", "action": "TICK", "message": "..." } ]
  }
  ```

### `POST /api/sim/scenario`
- **Request Body:**
  ```json
  { "type": "CLOUD_DROP | PEAK_SPIKE | KUNDA_THEFT | MASJID_MODE | CLEAR", "weather_location": "Swabi" }
  ```
- **Behavior:** Injects a live event and triggers immediate agent response in Firebase RTDB. `weather_location` is optional and defaults to `Swabi`.
- **Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "active_scenario": "PEAK_SPIKE",
    "message": "Scenario injected."
  }
  ```

### `POST /api/agent/bill-scan`
- **Request (`multipart/form-data`):**
  - Optional `file`: uploaded electricity bill image
  - Optional `sample_id`: `"pesco_1"` | `"lesco_1"`
  *(At least one of `file` or `sample_id` must be provided.)*
- **Behavior:** Uses bill OCR to audit the Pakistani electricity bill under 2026 net-billing rules, updates agent guardrails and the target house's digital-twin profile in Firebase, and returns structured audit JSON. Daily consumption is estimated from monthly imported units divided by 30; prosumer daily production is estimated from imported plus exported units, and system size from production divided by 4.5 peak-sun-hours. The personalized profile scales the deterministic simulation and is also applied to the interactive day demo.
- **Response (`200 OK`):**
  ```json
  {
    "utility_provider": "PESCO",
    "billing_month": "2026-06",
    "peak_units_kwh": 320.0,
    "off_peak_units_kwh": 410.0,
    "exported_solar_kwh": 280.0,
    "total_bill_pkr": 36500.0,
    "effective_tariff_pkr": 50.0,
    "net_billing_loss_pkr": 8120.0,
    "estimated_echogrid_monthly_savings_pkr": 11400.0,
    "recommended_guardrails": {
      "min_battery_guardrail": 35.0,
      "max_buy_price_pkr": 42.0
    },
    "target_house": "house_a",
    "digital_twin_profile": {
      "system_kw": 8.67,
      "daily_production_kwh": 39.0,
      "daily_consumption_kwh": 14.0,
      "utility_provider": "PESCO",
      "billing_month": "2026-06",
      "source": "bill_estimate",
      "updated_at": "2026-12-04T14:00:00+00:00"
    },
    "summary": "Structured audit explanation."
  }
  ```

### `POST /api/agent/voice-command`
- **Request (`multipart/form-data`):**
  - Optional `audio`: audio file (Urdu / Roman Urdu / English)
  - Optional `text`: text command string
  - Optional `tts_enabled`: boolean (default `true`; set `false` to skip server-side TTS synthesis)
  *(At least one of `audio` or `text` must be provided.)*
- **Behavior:** Uses Whisper + LLM tool-calling to parse Urdu/Roman Urdu/English commands, updates Firebase guardrails, generates a bilingual reply (with native Urdu script `speech_text` for Urdu/Roman Urdu pronunciation), and optionally synthesizes a spoken MP3 reply via zero-key neural TTS (`edge-tts` with `gTTS` fallback).
- **Response (`200 OK`):**
  ```json
  {
    "transcript": "Battery 40 percent se neeche mat bechna",
    "action_taken": "SET_MIN_BATTERY_GUARDRAIL",
    "reply": "Ji bilkul, House 14-A ki battery reserve 40% set kar di hai.",
    "updated_guardrails": {
      "min_battery_guardrail": 40.0
    },
    "reply_language": "ur",
    "speech_text": "جی بالکل، ہاؤس 14 اے کی بیٹری ریزرو 40 فیصد پر سیٹ کر دی گئی ہے۔",
    "audio_base64": "<optional base64 MP3 or null>",
    "audio_mime_type": "audio/mpeg",
    "tts_provider": "edge-tts"
  }
  ```
  *(Additive optional TTS keys: `reply_language` (`"ur" | "en"`), `speech_text`, `audio_base64`, `audio_mime_type` (`"audio/mpeg" | null`), and `tts_provider` (`"edge-tts" | "gtts" | "browser-fallback" | "disabled"`). Existing keys `transcript`, `action_taken`, `reply`, and `updated_guardrails` are 100% preserved.)*
