"""2026 KP Private Society 48-step (30-min) simulation data generator.

Step 0 maps to 06:00 and Step 47 maps to 05:30 the following morning, aligning
directly with CONTRACT.md's initial sim_time ("06:00") and step_index (0).
All power values are strictly in kW and all tariffs are in 2026 PKR/kWh.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from schemas import P2P_CLEARING_PKR, SOLAR_EXPORT_PKR, WAPDA_TARIFF_PKR

TOTAL_STEPS: int = 48
OFF_PEAK_TARIFF_PKR: float = 52.0
_DATASET_CACHE: Optional[List[Dict[str, Any]]] = None


def _step_to_time_parts(step_index: int) -> tuple[str, float]:
    normalized = int(step_index) % TOTAL_STEPS
    total_minutes = (6 * 60 + normalized * 30) % (24 * 60)
    hour, minute = divmod(total_minutes, 60)
    return f"{hour:02d}:{minute:02d}", hour + (minute / 60.0)


def _compute_house_a_solar_kw(decimal_hour: float, jitter: float) -> float:
    """10 kW rooftop solar curve active from 06:30 to 18:30, peaking ~8.5 kW at 13:00."""
    if decimal_hour < 6.5 or decimal_hour > 18.5:
        return 0.0

    # Smooth Gaussian-weighted sine envelope centered at 13:00 with clean sunrise/sunset taper
    phase = (decimal_hour - 6.0) / 13.0
    envelope = float(np.sin(np.pi * phase))
    bell = float(np.exp(-0.5 * ((decimal_hour - 13.0) / 2.75) ** 2))
    raw_kw = 8.5 * bell * (0.45 + 0.55 * envelope)
    solar_kw = raw_kw + jitter
    return round(float(np.clip(solar_kw, 0.25, 8.75)), 2)


def _compute_house_a_load_kw(step_index: int, decimal_hour: float, jitter: float) -> float:
    """House 14-A load strictly within [0.8, 2.4] kW."""
    if step_index == 0:
        return 0.8

    if 18.0 <= decimal_hour <= 22.0:
        base = 2.0 + 0.2 * float(np.sin(np.pi * (decimal_hour - 18.0) / 4.0))
    elif 12.0 <= decimal_hour < 18.0:
        base = 1.5 + 0.35 * float(np.sin(np.pi * (decimal_hour - 12.0) / 6.0))
    elif 6.5 <= decimal_hour < 12.0:
        base = 1.15 + 0.3 * ((decimal_hour - 6.5) / 5.5)
    else:
        base = 0.88

    return round(float(np.clip(base + jitter, 0.8, 2.4)), 2)


def _compute_house_b_load_kw(decimal_hour: float, jitter: float) -> float:
    """Plaza Shop 4-B commercial workshop load (opens 08:00, night idle 0.6 kW)."""
    if decimal_hour < 8.0 or decimal_hour >= 22.5:
        return 0.6

    if 8.0 <= decimal_hour < 18.0:
        # Daytime commercial/fabrication curve between 2.2 kW and 4.8 kW
        midday_wave = float(np.sin(np.pi * (decimal_hour - 8.0) / 10.0))
        base = 2.5 + 2.1 * midday_wave
        return round(float(np.clip(base + jitter, 2.2, 4.8)), 2)

    # Evening peak 18:00 - 22:00 (3.5 kW - 4.4 kW; +1.5 kW spike crosses 80% transformer cap)
    evening_wave = float(np.sin(np.pi * (decimal_hour - 18.0) / 4.5))
    base = 3.7 + 0.65 * evening_wave
    return round(float(np.clip(base + jitter, 3.5, 4.4)), 2)


def generate_dataset() -> List[Dict[str, Any]]:
    """Generate the deterministic 48-step 2026 KP Private Society dataset."""
    global _DATASET_CACHE
    if _DATASET_CACHE is not None:
        return [row.copy() for row in _DATASET_CACHE]

    np.random.seed(42)
    rows: List[Dict[str, Any]] = []

    for step_idx in range(TOTAL_STEPS):
        sim_time, decimal_hour = _step_to_time_parts(step_idx)

        solar_jitter = float(np.random.normal(0.0, 0.08))
        load_a_jitter = float(np.random.normal(0.0, 0.05))
        load_b_jitter = float(np.random.normal(0.0, 0.08))

        is_peak = (12.0 <= decimal_hour < 16.0) or (18.0 <= decimal_hour < 22.0)
        wapda_tariff = float(WAPDA_TARIFF_PKR if is_peak else OFF_PEAK_TARIFF_PKR)

        house_a_solar = _compute_house_a_solar_kw(decimal_hour, solar_jitter)
        house_a_load = _compute_house_a_load_kw(step_idx, decimal_hour, load_a_jitter)
        house_b_load = _compute_house_b_load_kw(decimal_hour, load_b_jitter)

        rows.append(
            {
                "step_index": step_idx,
                "sim_time": sim_time,
                "peak_period": "PEAK" if is_peak else "OFF_PEAK",
                "wapda_tariff_pkr": wapda_tariff,
                "solar_export_pkr": float(SOLAR_EXPORT_PKR),
                "p2p_clearing_pkr": float(P2P_CLEARING_PKR),
                "house_a_solar_kw": house_a_solar,
                "house_a_load_kw": house_a_load,
                "house_b_solar_kw": 0.0,
                "house_b_load_kw": house_b_load,
            }
        )

    _DATASET_CACHE = rows
    return [row.copy() for row in _DATASET_CACHE]


def get_step_profile(step_index: int) -> Dict[str, Any]:
    """Return the deterministic 30-minute society profile for a given step_index (0..47)."""
    dataset = generate_dataset()
    normalized = int(step_index) % TOTAL_STEPS
    return dataset[normalized].copy()


def save_dataset_csv(output_path: Optional[Path] = None) -> Path:
    """Write the 48-step 2026 KP society dataset to backend/simulation_data.csv."""
    target = output_path or (Path(__file__).resolve().parent / "simulation_data.csv")
    df = pd.DataFrame(generate_dataset())
    df.to_csv(target, index=False)
    return target


if __name__ == "__main__":
    csv_path = save_dataset_csv()
    preview_df = pd.read_csv(csv_path)
    print(f"Dataset generated: {csv_path} ({len(preview_df)} steps, 06:00 -> 05:30)")
    print(preview_df.head(8).to_string(index=False))
