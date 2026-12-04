"""Cached, no-key Open-Meteo grounding for the prosumer solar forecast."""

from __future__ import annotations

from copy import copy
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
import json
import logging
import math
import threading
import time
from typing import Any, Dict
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

logger = logging.getLogger(__name__)

WEATHER_LOCATIONS = {
    "Swabi": (34.1241, 72.4613),
    "Peshawar": (34.0151, 71.5249),
    "Lahore": (31.5204, 74.3587),
    "Islamabad": (33.6844, 73.0479),
}

_CACHE_TTL_SECONDS = 300.0
_FAILURE_CACHE_TTL_SECONDS = 30.0
_REQUEST_TIMEOUT_SECONDS = 3.0
_WEATHER_CACHE: Dict[str, tuple[float, Dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()


def _unavailable(location: str) -> Dict[str, Any]:
    return {
        "status": "unavailable",
        "location": location,
        "cloud_cover_pct": None,
        "shortwave_radiation_w_m2": None,
        "observed_at": None,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "source": "Open-Meteo",
        "message": "Live weather is unavailable; the deterministic solar profile is being used.",
    }


def _solar_adjustment_factor(
    cloud_cover_pct: float,
    shortwave_radiation_w_m2: float,
    observed_at: str,
) -> float:
    cloud_factor = max(0.35, 1.0 - (cloud_cover_pct / 100.0) * 0.65)

    try:
        observed_time = datetime.fromisoformat(observed_at)
    except (TypeError, ValueError):
        observed_hour = -1
    else:
        observed_hour = observed_time.hour

    if 6 <= observed_hour <= 18 and shortwave_radiation_w_m2 >= 100.0:
        irradiance_factor = max(0.3, min(1.0, shortwave_radiation_w_m2 / 750.0))
        return round(min(cloud_factor, irradiance_factor), 3)

    return round(cloud_factor, 3)


def _forecast_for_simulation_time(
    weather: Dict[str, Any],
    sim_time: str,
) -> Dict[str, Any] | None:
    hourly = weather.get("hourly_forecast")
    if not isinstance(hourly, dict):
        return None

    times = hourly.get("time")
    clouds = hourly.get("cloud_cover")
    radiation = hourly.get("shortwave_radiation")
    if not isinstance(times, list) or not isinstance(clouds, list) or not isinstance(radiation, list):
        return None

    try:
        current_time = datetime.fromisoformat(weather["observed_at"])
        hour, minute = (int(part) for part in sim_time.split(":"))
        target = current_time.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if target < current_time:
            target += timedelta(days=1)

        forecast_points = []
        for timestamp, cloud_value, radiation_value in zip(times, clouds, radiation):
            try:
                forecast_time = datetime.fromisoformat(timestamp)
                cloud = float(cloud_value)
                shortwave = float(radiation_value)
            except (TypeError, ValueError, OverflowError):
                continue
            if (
                math.isfinite(cloud)
                and 0.0 <= cloud <= 100.0
                and math.isfinite(shortwave)
                and shortwave >= 0.0
            ):
                forecast_points.append((forecast_time, cloud, shortwave))

        earlier = [point for point in forecast_points if point[0] <= target]
        later = [point for point in forecast_points if point[0] >= target]
        if not earlier or not later:
            return None

        before = max(earlier, key=lambda point: point[0])
        after = min(later, key=lambda point: point[0])
        if before[0] == after[0]:
            cloud_cover, shortwave_radiation = before[1], before[2]
        else:
            fraction = (target - before[0]).total_seconds() / (after[0] - before[0]).total_seconds()
            cloud_cover = before[1] + (after[1] - before[1]) * fraction
            shortwave_radiation = before[2] + (after[2] - before[2]) * fraction
    except (KeyError, TypeError, ValueError, OverflowError):
        return None

    return {
        "time": target.isoformat(timespec="minutes"),
        "cloud_cover_pct": round(cloud_cover, 1),
        "shortwave_radiation_w_m2": round(shortwave_radiation, 1),
    }


def get_current_weather(location: str = "Swabi") -> Dict[str, Any]:
    """Fetch current cloud cover and shortwave radiation, with a short explicit cache."""
    if location not in WEATHER_LOCATIONS:
        raise ValueError(f"Unsupported weather location: {location}")

    with _CACHE_LOCK:
        now = time.monotonic()
        cached = _WEATHER_CACHE.get(location)
        if cached:
            ttl = _CACHE_TTL_SECONDS if cached[1]["status"] == "live" else _FAILURE_CACHE_TTL_SECONDS
            if now - cached[0] < ttl:
                return copy(cached[1])

        latitude, longitude = WEATHER_LOCATIONS[location]
        query = urlencode({
            "latitude": latitude,
            "longitude": longitude,
            "current": "cloud_cover,shortwave_radiation",
            "hourly": "cloud_cover,shortwave_radiation",
            "forecast_days": 2,
            "timezone": "Asia/Karachi",
        })
        request = Request(
            f"https://api.open-meteo.com/v1/forecast?{query}",
            headers={"User-Agent": "Echo-Grid/1.0"},
        )

        try:
            with urlopen(request, timeout=_REQUEST_TIMEOUT_SECONDS) as response:
                payload = json.loads(response.read())
            current = payload["current"]
            cloud_cover = float(current["cloud_cover"])
            shortwave_radiation = float(current["shortwave_radiation"])
            observed_at = str(current["time"])
            datetime.fromisoformat(observed_at)
            if not math.isfinite(cloud_cover) or not 0.0 <= cloud_cover <= 100.0:
                raise ValueError("Open-Meteo returned invalid cloud-cover data.")
            if not math.isfinite(shortwave_radiation) or shortwave_radiation < 0.0:
                raise ValueError("Open-Meteo returned invalid shortwave-radiation data.")

            reading = {
                "status": "live",
                "location": location,
                "cloud_cover_pct": round(cloud_cover, 1),
                "shortwave_radiation_w_m2": round(shortwave_radiation, 1),
                "observed_at": observed_at,
                "fetched_at": datetime.now(timezone.utc).isoformat(),
                "hourly_forecast": payload.get("hourly"),
                "source": "Open-Meteo",
                "message": None,
            }
        except (
            URLError,
            TimeoutError,
            OSError,
            HTTPException,
            json.JSONDecodeError,
            KeyError,
            TypeError,
            ValueError,
            OverflowError,
        ) as exc:
            logger.warning("Open-Meteo weather unavailable for %s (%s)", location, type(exc).__name__)
            reading = _unavailable(location)

        _WEATHER_CACHE[location] = (time.monotonic(), reading)
        return copy(reading)


def ground_solar_profile(
    profile: Dict[str, Any],
    weather: Dict[str, Any],
) -> Dict[str, Any]:
    """Apply the matching hourly forecast without mutating the deterministic source profile."""
    grounded = dict(profile)
    reading = copy(weather)
    base_solar_kw = float(profile["house_a_solar_kw"])
    adjusted_solar_kw = base_solar_kw

    forecast = (
        _forecast_for_simulation_time(reading, str(profile["sim_time"]))
        if reading.get("status") == "live"
        else None
    )
    if forecast is not None:
        factor = _solar_adjustment_factor(
            forecast["cloud_cover_pct"],
            forecast["shortwave_radiation_w_m2"],
            forecast["time"],
        )
        adjusted_solar_kw = round(base_solar_kw * float(factor), 2)
        grounded["house_a_solar_kw"] = adjusted_solar_kw
        reading.update({
            "solar_forecast_status": "live",
            "solar_forecast_message": None,
            "solar_forecast_time": forecast["time"],
            "solar_forecast_cloud_cover_pct": forecast["cloud_cover_pct"],
            "solar_forecast_shortwave_radiation_w_m2": forecast["shortwave_radiation_w_m2"],
            "solar_adjustment_factor": factor,
        })
    else:
        reading["solar_forecast_status"] = "unavailable"
        reading["solar_forecast_message"] = (
            f"No hourly forecast is available for {profile['sim_time']}; deterministic solar profile retained."
            if reading.get("status") == "live"
            else reading.get("message")
        )
        reading["solar_adjustment_factor"] = None

    reading["baseline_solar_kw"] = round(base_solar_kw, 2)
    reading["adjusted_solar_kw"] = round(adjusted_solar_kw, 2)
    grounded["weather"] = reading
    return grounded
