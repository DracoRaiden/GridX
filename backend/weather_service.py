"""Real-time Open-Meteo weather & tilted solar irradiance service for Echo-Grid.

Uses Python standard library HTTP (`urllib.request`, `urllib.parse`, `json`) so zero
extra pip dependencies are needed. Caches parsed 48-step (06:00 -> 05:30 next day)
half-hour curves per city for 15 minutes behind a thread-safe RLock and gracefully
falls back to synthetic generate_data.py curves on timeout/offline errors.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import math
import os
import threading
import time
from typing import Any, Dict, List, Optional
import urllib.error
import urllib.parse
import urllib.request

from generate_data import TOTAL_STEPS, get_step_profile

logger = logging.getLogger(__name__)

OPEN_METEO_ENDPOINT: str = "https://api.open-meteo.com/v1/forecast"
REQUEST_TIMEOUT_SECONDS: float = 4.0
CACHE_TTL_SECONDS: int = 900  # 15 minutes
ROOFTOP_TILT_DEG: int = 32
ROOFTOP_AZIMUTH_DEG: int = 0
RATED_PV_KW: float = 10.0
PV_PERFORMANCE_RATIO: float = 0.84
TREND_DELTA_WM2: float = 40.0

SUPPORTED_CITIES: Dict[str, Dict[str, Any]] = {
    "swabi": {"label": "Swabi / Topi (KP)", "lat": 34.0708, "lon": 72.6436},
    "peshawar": {"label": "Peshawar (KP)", "lat": 34.0151, "lon": 71.5249},
    "islamabad": {"label": "Islamabad", "lat": 33.6844, "lon": 73.0479},
    "lahore": {"label": "Lahore", "lat": 31.5204, "lon": 74.3587},
}

DEFAULT_WEATHER_CITY: str = (
    os.getenv("DEFAULT_WEATHER_CITY", "swabi").strip().lower()
    if os.getenv("DEFAULT_WEATHER_CITY", "swabi").strip().lower() in SUPPORTED_CITIES
    else "swabi"
)

_cache_lock = threading.RLock()
_weather_cache: Dict[str, Dict[str, Any]] = {}
_cache_stats: Dict[str, int] = {
    "live_fetches": 0,
    "cache_hits": 0,
    "fallback_uses": 0,
}


def get_default_city() -> str:
    """Return validated DEFAULT_WEATHER_CITY from env (fallback 'swabi')."""
    raw = os.getenv("DEFAULT_WEATHER_CITY", DEFAULT_WEATHER_CITY).strip().lower()
    return raw if raw in SUPPORTED_CITIES else "swabi"


def is_live_weather_enabled() -> bool:
    """Return True unless USE_LIVE_WEATHER is explicitly disabled via env var."""
    raw = os.getenv("USE_LIVE_WEATHER", "true").strip().lower()
    return raw not in {"false", "0", "no", "off"}


def normalize_city(city: Optional[str], strict: bool = False) -> str:
    """Normalize and validate a city identifier."""
    candidate = (city or "").strip().lower()
    if not candidate:
        return get_default_city()
    if candidate in SUPPORTED_CITIES:
        return candidate
    if strict:
        allowed = ", ".join(sorted(SUPPORTED_CITIES.keys()))
        raise ValueError(f"Unsupported city '{city}'. Supported cities: {allowed}.")
    return get_default_city()


def clear_weather_cache() -> None:
    """Clear the in-memory weather TTL cache (useful for tests)."""
    with _cache_lock:
        _weather_cache.clear()


def get_cache_stats() -> Dict[str, int]:
    """Return thread-safe counters for live fetches, cache hits, and fallbacks."""
    with _cache_lock:
        return dict(_cache_stats)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _step_to_sim_time(step_index: int) -> str:
    normalized = int(step_index) % TOTAL_STEPS
    total_minutes = (6 * 60 + normalized * 30) % (24 * 60)
    hour, minute = divmod(total_minutes, 60)
    return f"{hour:02d}:{minute:02d}"


def _classify_trend(current_irr: float, next_hour_irr: float) -> str:
    if next_hour_irr < current_irr - TREND_DELTA_WM2:
        return "DROPPING"
    if next_hour_irr > current_irr + TREND_DELTA_WM2:
        return "RISING"
    return "STABLE"


def irradiance_to_solar_kw(irradiance_wm2: float, temp_c: float) -> float:
    """Convert tilted irradiance (W/m^2) and ambient temp (C) into 10 kW rooftop PV output."""
    irr = max(0.0, float(irradiance_wm2))
    if irr <= 0.0:
        return 0.0
    rated_kw = RATED_PV_KW
    performance_ratio = PV_PERFORMANCE_RATIO
    cell_temp_c = float(temp_c) + 0.025 * irr
    temp_derate = max(0.75, 1.0 - 0.004 * max(0.0, cell_temp_c - 25.0))
    solar_kw = min(rated_kw, rated_kw * (irr / 1000.0) * performance_ratio * temp_derate)
    return round(max(0.0, solar_kw), 2)


def _safe_float_at(values: List[Any], idx: int, default: float = 0.0) -> float:
    if not values:
        return default
    clamped_idx = max(0, min(len(values) - 1, idx))
    val = values[clamped_idx]
    if val is None:
        return default
    try:
        num = float(val)
        return default if math.isnan(num) or math.isinf(num) else num
    except (TypeError, ValueError):
        return default


def _preferred_irradiance_at(
    gti_list: List[Any],
    swr_list: List[Any],
    idx: int,
) -> float:
    gti = _safe_float_at(gti_list, idx, 0.0)
    if gti > 0.0:
        return max(0.0, gti)
    swr = _safe_float_at(swr_list, idx, 0.0)
    return max(0.0, swr)


def _fetch_open_meteo_payload(city_key: str) -> Dict[str, Any]:
    meta = SUPPORTED_CITIES[city_key]
    params = urllib.parse.urlencode(
        {
            "latitude": meta["lat"],
            "longitude": meta["lon"],
            "hourly": "global_tilted_irradiance,shortwave_radiation,cloud_cover,temperature_2m",
            "tilt": ROOFTOP_TILT_DEG,
            "azimuth": ROOFTOP_AZIMUTH_DEG,
            "timezone": "Asia/Karachi",
            "forecast_days": 2,
        }
    )
    url = f"{OPEN_METEO_ENDPOINT}?{params}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "EchoGrid-Microgrid-Backend/1.0",
            "Accept": "application/json",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
        raw_bytes = resp.read()
    parsed = json.loads(raw_bytes.decode("utf-8"))
    if not isinstance(parsed, dict) or not isinstance(parsed.get("hourly"), dict):
        raise ValueError("Malformed Open-Meteo response: missing 'hourly' object.")
    return parsed


def _parse_open_meteo_48_steps(city_key: str, payload: Dict[str, Any], fetched_at: str) -> List[Dict[str, Any]]:
    meta = SUPPORTED_CITIES[city_key]
    hourly = payload["hourly"]
    times = hourly.get("time") or []
    gti_list = hourly.get("global_tilted_irradiance") or []
    swr_list = hourly.get("shortwave_radiation") or []
    cloud_list = hourly.get("cloud_cover") or []
    temp_list = hourly.get("temperature_2m") or []

    if len(times) < 24:
        raise ValueError(f"Insufficient hourly timestamps from Open-Meteo ({len(times)}).")

    # Anchor step 0 at today's 06:00 PKT
    start_idx = 6
    for idx, ts in enumerate(times):
        if isinstance(ts, str) and ts.endswith("T06:00"):
            start_idx = idx
            break

    max_idx = len(times) - 1

    def _interp(series_fn, base_idx: int, is_half: bool) -> float:
        i0 = max(0, min(max_idx, base_idx))
        v0 = series_fn(i0)
        if not is_half:
            return v0
        i1 = max(0, min(max_idx, i0 + 1))
        v1 = series_fn(i1)
        return 0.5 * (v0 + v1)

    steps: List[Dict[str, Any]] = []
    for step_idx in range(TOTAL_STEPS):
        hour_offset = step_idx // 2
        is_half = (step_idx % 2) == 1
        base_hour_idx = start_idx + hour_offset
        next_hour_idx = base_hour_idx + 1

        irr = _interp(lambda i: _preferred_irradiance_at(gti_list, swr_list, i), base_hour_idx, is_half)
        clouds = max(0.0, min(100.0, _interp(lambda i: _safe_float_at(cloud_list, i, 0.0), base_hour_idx, is_half)))
        temp_c = _interp(lambda i: _safe_float_at(temp_list, i, 20.0), base_hour_idx, is_half)

        next_irr = _interp(lambda i: _preferred_irradiance_at(gti_list, swr_list, i), next_hour_idx, is_half)
        next_clouds = max(
            0.0,
            min(100.0, _interp(lambda i: _safe_float_at(cloud_list, i, 0.0), next_hour_idx, is_half)),
        )

        irr_r = round(irr, 1)
        next_irr_r = round(next_irr, 1)
        clouds_r = round(clouds, 1)
        next_clouds_r = round(next_clouds, 1)
        temp_r = round(temp_c, 1)
        solar_kw = irradiance_to_solar_kw(irr_r, temp_r)

        steps.append(
            {
                "city": city_key,
                "city_label": meta["label"],
                "sim_time": _step_to_sim_time(step_idx),
                "irradiance_wm2": irr_r,
                "cloud_cover_pct": clouds_r,
                "temperature_c": temp_r,
                "solar_kw": solar_kw,
                "next_hour_irradiance_wm2": next_irr_r,
                "next_hour_cloud_cover_pct": next_clouds_r,
                "trend": _classify_trend(irr_r, next_irr_r),
                "source": "open-meteo-live",
                "fetched_at": fetched_at,
            }
        )

    return steps


def _build_synthetic_steps(
    city_key: str,
    fetched_at: str,
    *,
    source: str = "synthetic-fallback",
    cloud_cover_override: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """Build a deterministic 48-step curve derived directly from generate_data.py."""
    meta = SUPPORTED_CITIES[city_key]
    raw_solar: List[float] = []
    raw_irr: List[float] = []
    raw_temp: List[float] = []
    raw_clouds: List[float] = []

    for step_idx in range(TOTAL_STEPS):
        profile = get_step_profile(step_idx)
        solar_kw = round(float(profile["house_a_solar_kw"]), 2)
        irr_wm2 = round((solar_kw / (RATED_PV_KW * PV_PERFORMANCE_RATIO)) * 1000.0, 1) if solar_kw > 0.0 else 0.0
        # Smooth diurnal ambient temperature curve (~14C pre-dawn -> ~26C afternoon)
        total_minutes = (6 * 60 + step_idx * 30) % (24 * 60)
        decimal_hour = total_minutes / 60.0
        temp_c = round(20.0 + 6.0 * math.sin(math.pi * (decimal_hour - 8.5) / 12.0), 1)
        if cloud_cover_override is not None:
            cloud_pct = round(float(cloud_cover_override), 1)
        else:
            cloud_pct = 15.0 if solar_kw > 0.0 else 10.0

        raw_solar.append(solar_kw)
        raw_irr.append(irr_wm2)
        raw_temp.append(temp_c)
        raw_clouds.append(cloud_pct)

    steps: List[Dict[str, Any]] = []
    for step_idx in range(TOTAL_STEPS):
        next_idx = (step_idx + 2) % TOTAL_STEPS
        irr = raw_irr[step_idx]
        next_irr = raw_irr[next_idx]
        steps.append(
            {
                "city": city_key,
                "city_label": meta["label"],
                "sim_time": _step_to_sim_time(step_idx),
                "irradiance_wm2": irr,
                "cloud_cover_pct": raw_clouds[step_idx],
                "temperature_c": raw_temp[step_idx],
                "solar_kw": raw_solar[step_idx],
                "next_hour_irradiance_wm2": next_irr,
                "next_hour_cloud_cover_pct": raw_clouds[next_idx],
                "trend": _classify_trend(irr, next_irr),
                "source": source,
                "fetched_at": fetched_at,
            }
        )
    return steps


def _build_synthetic_fallback_steps(city_key: str, fetched_at: str) -> List[Dict[str, Any]]:
    """Build a deterministic 48-step fallback curve derived directly from generate_data.py."""
    return _build_synthetic_steps(city_key, fetched_at, source="synthetic-fallback")


def _build_clear_sky_demo_steps(city_key: str, fetched_at: str) -> List[Dict[str, Any]]:
    """Build a sunny clear-sky demo curve (cloud_cover_pct=8.0) without mutating cached Open-Meteo data."""
    return _build_synthetic_steps(
        city_key,
        fetched_at,
        source="clear-sky-demo",
        cloud_cover_override=8.0,
    )


def _get_city_steps(city_key: str) -> List[Dict[str, Any]]:
    """Return cached 48-step live Open-Meteo forecast or graceful synthetic fallback."""
    if not is_live_weather_enabled():
        with _cache_lock:
            _cache_stats["fallback_uses"] += 1
        return _build_synthetic_fallback_steps(city_key, _utc_now_iso())

    now_mono = time.monotonic()
    with _cache_lock:
        cached = _weather_cache.get(city_key)
        if cached and (now_mono - cached["cached_monotonic"]) < CACHE_TTL_SECONDS:
            _cache_stats["cache_hits"] += 1
            return cached["steps"]

    # Fetch outside lock? Keep lock or serialize per fetch to avoid thundering herd on cache miss.
    with _cache_lock:
        now_mono = time.monotonic()
        cached = _weather_cache.get(city_key)
        if cached and (now_mono - cached["cached_monotonic"]) < CACHE_TTL_SECONDS:
            _cache_stats["cache_hits"] += 1
            return cached["steps"]

        fetched_at = _utc_now_iso()
        try:
            payload = _fetch_open_meteo_payload(city_key)
            steps = _parse_open_meteo_48_steps(city_key, payload, fetched_at)
            _weather_cache[city_key] = {
                "steps": steps,
                "fetched_at": fetched_at,
                "cached_monotonic": time.monotonic(),
                "source": "open-meteo-live",
            }
            _cache_stats["live_fetches"] += 1
            return steps
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
            logger.warning(
                "Open-Meteo fetch failed for city '%s' (%s: %s); using synthetic fallback.",
                city_key,
                type(exc).__name__,
                exc,
            )
            _cache_stats["fallback_uses"] += 1
            return _build_synthetic_fallback_steps(city_key, fetched_at)


def to_weather_snapshot(step_weather: Dict[str, Any]) -> Dict[str, Any]:
    """Return a clean copy matching Firebase grid.weather WeatherSnapshot schema."""
    return {
        "city": str(step_weather["city"]),
        "city_label": str(step_weather["city_label"]),
        "irradiance_wm2": float(step_weather["irradiance_wm2"]),
        "cloud_cover_pct": float(step_weather["cloud_cover_pct"]),
        "temperature_c": float(step_weather["temperature_c"]),
        "next_hour_irradiance_wm2": float(step_weather["next_hour_irradiance_wm2"]),
        "next_hour_cloud_cover_pct": float(step_weather["next_hour_cloud_cover_pct"]),
        "trend": str(step_weather["trend"]),
        "source": str(step_weather["source"]),
        "fetched_at": str(step_weather["fetched_at"]),
    }


def get_step_weather(
    city: str,
    step_index: int,
    use_live_weather: bool = True,
) -> Dict[str, Any]:
    """Return the weather & solar irradiance reading for a city and 30-min step (0..47).

    When use_live_weather=False, returns the sunny clear-sky demo curve (`source='clear-sky-demo'`,
    `cloud_cover_pct=8.0`) without touching or mutating cached Open-Meteo forecasts.
    """
    city_key = normalize_city(city, strict=False)
    normalized_step = int(step_index) % TOTAL_STEPS
    if use_live_weather is False:
        steps = _build_clear_sky_demo_steps(city_key, _utc_now_iso())
        return dict(steps[normalized_step])
    steps = _get_city_steps(city_key)
    return dict(steps[normalized_step])


def get_city_forecast_summary(city: str) -> Dict[str, Any]:
    """Return today's forecast summary, peak solar yield, cloud cover, and supported cities."""
    city_key = normalize_city(city, strict=True)
    meta = SUPPORTED_CITIES[city_key]
    steps = _get_city_steps(city_key)

    peak_irr_step = max(steps, key=lambda s: s["irradiance_wm2"])
    peak_kw_step = max(steps, key=lambda s: s["solar_kw"])

    daytime_steps = [s for s in steps if s["irradiance_wm2"] > 0.0]
    if not daytime_steps:
        daytime_steps = steps[1:26]  # 06:30 -> 18:30

    avg_daytime_cloud = round(
        sum(s["cloud_cover_pct"] for s in daytime_steps) / len(daytime_steps), 1
    )
    avg_daytime_temp = round(
        sum(s["temperature_c"] for s in daytime_steps) / len(daytime_steps), 1
    )

    midday_step = steps[14]  # 13:00 PKT
    supported_list = [
        {
            "city": key,
            "label": info["label"],
            "lat": info["lat"],
            "lon": info["lon"],
        }
        for key, info in SUPPORTED_CITIES.items()
    ]

    return {
        "city": city_key,
        "city_label": meta["label"],
        "lat": meta["lat"],
        "lon": meta["lon"],
        "tilt_deg": ROOFTOP_TILT_DEG,
        "azimuth_deg": ROOFTOP_AZIMUTH_DEG,
        "peak_irradiance_wm2": peak_irr_step["irradiance_wm2"],
        "peak_irradiance_time": peak_irr_step["sim_time"],
        "peak_solar_kw": peak_kw_step["solar_kw"],
        "peak_solar_time": peak_kw_step["sim_time"],
        "avg_daytime_cloud_cover_pct": avg_daytime_cloud,
        "avg_daytime_temperature_c": avg_daytime_temp,
        "midday_snapshot": dict(midday_step),
        "source": steps[0]["source"],
        "fetched_at": steps[0]["fetched_at"],
        "cache_ttl_seconds": CACHE_TTL_SECONDS,
        "supported_cities": supported_list,
    }
