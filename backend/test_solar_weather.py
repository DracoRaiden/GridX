from __future__ import annotations

import json
import unittest
from unittest.mock import patch
from urllib.error import URLError

import solar_weather
import physics
from generate_data import get_step_profile
from schemas import WeatherResponse, build_initial_firebase_state


class FakeResponse:
    def __init__(self, payload: dict[str, object]) -> None:
        self.payload = payload

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def read(self) -> bytes:
        return json.dumps(self.payload).encode("utf-8")


class SolarWeatherTests(unittest.TestCase):
    def setUp(self) -> None:
        solar_weather._WEATHER_CACHE.clear()

    def tearDown(self) -> None:
        solar_weather._WEATHER_CACHE.clear()

    def test_reads_live_weather_and_caches_by_location(self) -> None:
        payload = {
            "current": {
                "time": "2026-06-15T11:00",
                "cloud_cover": 40,
                "shortwave_radiation": 375,
            },
            "hourly": {
                "time": ["2026-06-15T12:00", "2026-06-15T13:00"],
                "cloud_cover": [40, 70],
                "shortwave_radiation": [375, 250],
            },
        }
        with patch("solar_weather.urlopen", return_value=FakeResponse(payload)) as fetch:
            reading = solar_weather.get_current_weather("Swabi")
            cached = solar_weather.get_current_weather("Swabi")
        grounded = solar_weather.ground_solar_profile(
            {"house_a_solar_kw": 10.0, "sim_time": "12:30"},
            reading,
        )

        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(reading["status"], "live")
        self.assertEqual(reading["cloud_cover_pct"], 40.0)
        self.assertEqual(reading["shortwave_radiation_w_m2"], 375.0)
        self.assertEqual(cached["location"], "Swabi")
        self.assertEqual(grounded["weather"]["solar_forecast_cloud_cover_pct"], 55.0)
        self.assertEqual(grounded["weather"]["solar_forecast_shortwave_radiation_w_m2"], 312.5)
        self.assertEqual(grounded["weather"]["solar_adjustment_factor"], 0.417)
        self.assertEqual(grounded["house_a_solar_kw"], 4.17)

    def test_unavailable_weather_retains_deterministic_solar_profile(self) -> None:
        with patch("solar_weather.urlopen", side_effect=URLError("offline")):
            reading = solar_weather.get_current_weather("Peshawar")

        profile = {"house_a_solar_kw": 4.25, "sim_time": "12:00"}
        grounded = solar_weather.ground_solar_profile(profile, reading)

        self.assertEqual(reading["status"], "unavailable")
        self.assertEqual(grounded["house_a_solar_kw"], 4.25)
        self.assertEqual(grounded["weather"]["adjusted_solar_kw"], 4.25)
        self.assertNotIn("weather", profile)

    def test_live_conditions_without_matching_forecast_keep_the_base_profile(self) -> None:
        grounded = solar_weather.ground_solar_profile(
            {"house_a_solar_kw": 4.25, "sim_time": "12:00"},
            {
                "status": "live",
                "location": "Swabi",
                "observed_at": "2026-06-15T11:00",
                "hourly_forecast": None,
            },
        )

        self.assertEqual(grounded["house_a_solar_kw"], 4.25)
        self.assertEqual(grounded["weather"]["solar_forecast_status"], "unavailable")
        self.assertIn("deterministic solar profile retained", grounded["weather"]["solar_forecast_message"])

    def test_nighttime_current_conditions_use_next_day_simulation_forecast(self) -> None:
        weather = {
            "status": "live",
            "observed_at": "2026-06-15T22:00",
            "hourly_forecast": {
                "time": ["2026-06-15T22:00", "2026-06-15T23:00", "2026-06-16T12:00"],
                "cloud_cover": [100, 100, 20],
                "shortwave_radiation": [0, 0, 600],
            },
        }
        grounded = solar_weather.ground_solar_profile(
            {"house_a_solar_kw": 10.0, "sim_time": "12:00"},
            weather,
        )

        self.assertEqual(grounded["weather"]["solar_forecast_time"], "2026-06-16T12:00")
        self.assertEqual(grounded["weather"]["solar_adjustment_factor"], 0.8)
        self.assertEqual(grounded["house_a_solar_kw"], 8.0)

    def test_rejects_unknown_locations(self) -> None:
        with self.assertRaises(ValueError):
            solar_weather.get_current_weather("Karachi")

    def test_weather_api_schema_exposes_current_conditions_not_internal_forecast_cache(self) -> None:
        response = WeatherResponse.model_validate({
            "status": "live",
            "location": "Swabi",
            "cloud_cover_pct": 18.0,
            "shortwave_radiation_w_m2": 540.0,
            "observed_at": "2026-06-15T12:00",
            "fetched_at": "2026-06-15T07:00:00+00:00",
            "hourly_forecast": {"time": ["2026-06-15T12:00"]},
            "source": "Open-Meteo",
            "message": None,
        })

        self.assertEqual(response.status, "live")
        self.assertEqual(response.cloud_cover_pct, 18.0)
        self.assertNotIn("hourly_forecast", response.model_dump())

    def test_profile_override_is_used_for_deterministic_settlement(self) -> None:
        state = build_initial_firebase_state().model_dump(by_alias=True)
        profile = get_step_profile(1)
        profile.update({
            "house_a_solar_kw": 2.0,
            "house_a_load_kw": 0.0,
            "house_b_load_kw": 2.0,
            "house_b_solar_kw": 0.0,
            "sim_time": "12:30",
        })

        updated, _ = physics.step_microgrid_deterministic(
            state,
            proposed_trade_kwh=0.5,
            profile_override=profile,
            injected_leak_kw=0.0,
        )

        self.assertEqual(updated["houses"]["house_a"]["solar_kw"], 2.0)
        self.assertEqual(updated["active_trade"]["kwh"], 0.5)


if __name__ == "__main__":
    unittest.main()
