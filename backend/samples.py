"""Realistic Pakistani electricity bill PNG generator and cache for Echo-Grid demos.

Generates high-contrast, VLM-legible PNG bills for:
- pesco_1: Swabi Prosumer (10kW Solar Villa, House 14-A, Sector C)
- lesco_1: Commercial Workshop (Non-Solar Consumer, Plaza Shop 4-B)

Cached under backend/sample_assets/{sample_id}.png so judges can click
"Try Sample PESCO Bill" / "Try Sample LESCO Bill" and have Groq Vision
genuinely OCR and audit the rendered bill image.
"""

from __future__ import annotations

import copy
import io
import os
import tempfile
import uuid
from pathlib import Path
from typing import Any, Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFont

SAMPLE_ASSETS_DIR: Path = Path(__file__).resolve().parent / "sample_assets"
FALLBACK_SAMPLE_ASSETS_DIR: Path = Path(tempfile.gettempdir()) / "sample_assets"

SAMPLE_PROFILES: Dict[str, Dict[str, Any]] = {
    "pesco_1": {
        "sample_id": "pesco_1",
        "banner_title": "PESCO - PESHAWAR ELECTRIC SUPPLY COMPANY",
        "banner_subtitle": "2026 NEPRA NET-BILLING ELECTRICITY STATEMENT (SWABI PRIVATE SOCIETY)",
        "accent_color": (16, 94, 72),  # Deep emerald green
        "badge_text": "SOLAR PROSUMER | 10kW BI-DIRECTIONAL METER",
        "provider": "PESCO",
        "provider_full": "PESCO (Private Society Bulk Meter)",
        "billing_month": "2026-06",
        "reference_no": "14-26115-0842190-U",
        "consumer_name": "Zain Ahmed (House 14-A, Sector C)",
        "connection_type": "Residential 10kW Solar Villa (Swabi)",
        "role": "PROSUMER",
        "system_kw": 10.0,
        "daily_production_kwh": 45.0,
        "monthly_units_kwh": 420.0,
        "peak_units_kwh": 180.0,
        "off_peak_units_kwh": 240.0,
        "exported_solar_kwh": 750.0,
        "peak_tariff_pkr": 65.0,
        "export_rate_pkr": 11.0,
        "net_export_credit_pkr": 8250.0,
        "current_monthly_bill_pkr": 13530.0,
        "table_rows": [
            ("Utility Provider", "PESCO (Private Society Bulk Meter)"),
            ("Consumer Name", "Zain Ahmed (House 14-A, Sector C)"),
            ("Billing Month", "2026-06 (June 2026)"),
            ("Tariff Category", "A-1a(01) Domestic Solar Net-Billing (10kW)"),
            ("Solar System & Daily Yield", "10.0 kW | Expected Yield: 45.0 kWh/day"),
            ("Monthly Consumed Units", "420 kWh  (Peak: 180 kWh | Off-Peak: 240 kWh)"),
            ("Exported Solar Surplus", "750 kWh"),
            ("Peak Grid Tariff", "65.0 PKR/kWh"),
            ("Net-Billing Export Rate (2026)", "11.0 PKR/kWh"),
            ("Net Export Credit (750 x 11.0)", "Rs. 8,250"),
            ("Current Monthly Bill Payable", "Rs. 13,530"),
        ],
        "footer_note": (
            "NEPRA 2026 Net-Billing Rule Applied: Exported solar units are credited at "
            "Rs. 11.0/kWh instead of 1-to-1 unit offset against Rs. 65.0/kWh peak imports."
        ),
    },
    "lesco_1": {
        "sample_id": "lesco_1",
        "banner_title": "LESCO - LAHORE ELECTRIC SUPPLY COMPANY",
        "banner_subtitle": "COMMERCIAL SUB-METER ELECTRICITY BILL (2026 PEAK TARIFF)",
        "accent_color": (25, 62, 118),  # Deep navy blue
        "badge_text": "COMMERCIAL CONSUMER | 5kW SOLAR (SELF-CONSUMED)",
        "provider": "LESCO",
        "provider_full": "LESCO (Commercial Sub-Meter)",
        "billing_month": "2026-06",
        "reference_no": "24-11328-0591420-C",
        "consumer_name": "Ali Fabrication Works (Plaza Shop 4-B)",
        "connection_type": "Commercial Workshop (5kW Solar + Grid)",
        "role": "CONSUMER",
        "system_kw": 5.0,
        "daily_production_kwh": 22.5,
        "monthly_units_kwh": 750.0,
        "peak_units_kwh": 750.0,
        "off_peak_units_kwh": 0.0,
        "exported_solar_kwh": 0.0,
        "peak_tariff_pkr": 65.0,
        "export_rate_pkr": 11.0,
        "net_export_credit_pkr": 0.0,
        "current_monthly_bill_pkr": 48750.0,
        "table_rows": [
            ("Utility Provider", "LESCO (Commercial Sub-Meter)"),
            ("Consumer Name", "Ali Fabrication Works (Plaza Shop 4-B)"),
            ("Billing Month", "2026-06 (June 2026)"),
            ("Tariff Category", "A-2a Commercial Workshop (5kW Solar, 0 Export)"),
            ("Solar System & Daily Yield", "5.0 kW | Expected Yield: 22.5 kWh/day"),
            ("Monthly Peak Units Consumed", "750 kWh  (Off-Peak: 0 kWh)"),
            ("Exported Solar Surplus", "0 kWh"),
            ("Peak Grid Tariff", "65.0 PKR/kWh"),
            ("Net-Billing Export Credit", "Rs. 0"),
            ("Current Monthly Bill Payable", "Rs. 48,750"),
        ],
        "footer_note": (
            "Commercial Peak Tariff Notice: All 750 kWh billed at Rs. 65.0/kWh grid rate "
            "(Total Rs. 48,750). Eligible for Echo-Grid P2P clearing at Rs. 40.0/kWh."
        ),
    },
}


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Load a crisp TrueType font on Windows/Linux with Pillow 11 scalable fallback."""
    candidates: List[str] = []
    if bold:
        candidates.extend(
            [
                "arialbd.ttf",
                "C:/Windows/Fonts/arialbd.ttf",
                "C:/Windows/Fonts/calibrib.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            ]
        )
    else:
        candidates.extend(
            [
                "arial.ttf",
                "C:/Windows/Fonts/arial.ttf",
                "C:/Windows/Fonts/calibri.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            ]
        )

    for font_path in candidates:
        try:
            return ImageFont.truetype(font_path, size=size)
        except OSError:
            continue

    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Older Pillow fallback
        return ImageFont.load_default()


def _wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    max_width: int,
) -> List[str]:
    words = text.split()
    if not words:
        return [""]
    lines: List[str] = []
    current = words[0]
    for word in words[1:]:
        candidate = f"{current} {word}"
        bbox = draw.textbbox((0, 0), candidate, font=font)
        if (bbox[2] - bbox[0]) <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return lines


def _render_bill_png(profile: Dict[str, Any]) -> bytes:
    """Render a realistic, high-contrast Pakistani electricity bill PNG via Pillow."""
    width, height = 1120, 1340
    img = Image.new("RGB", (width, height), (255, 255, 255))
    draw = ImageDraw.Draw(img)

    accent = tuple(profile["accent_color"])
    dark_text = (20, 24, 31)
    muted_text = (82, 92, 106)
    border_color = (203, 213, 225)
    stripe_bg = (244, 247, 250)

    font_title = _load_font(34, bold=True)
    font_subtitle = _load_font(20, bold=False)
    font_badge = _load_font(20, bold=True)
    font_section = _load_font(24, bold=True)
    font_label = _load_font(22, bold=True)
    font_value = _load_font(22, bold=False)
    font_highlight_label = _load_font(24, bold=True)
    font_highlight_val = _load_font(32, bold=True)
    font_footer = _load_font(18, bold=False)

    # Outer document border
    draw.rectangle([28, 28, width - 28, height - 28], outline=accent, width=4)

    # Top utility header bar
    draw.rectangle([28, 28, width - 28, 158], fill=accent)
    draw.text((58, 52), str(profile["banner_title"]), fill=(255, 255, 255), font=font_title)
    draw.text((58, 102), str(profile["banner_subtitle"]), fill=(226, 240, 235), font=font_subtitle)

    # Role badge & Reference number strip
    draw.rectangle([58, 182, width - 58, 236], fill=(236, 244, 241), outline=accent, width=2)
    draw.text((76, 197), str(profile["badge_text"]), fill=accent, font=font_badge)
    ref_text = f"REF NO: {profile['reference_no']}"
    ref_box = draw.textbbox((0, 0), ref_text, font=font_badge)
    draw.text((width - 76 - (ref_box[2] - ref_box[0]), 197), ref_text, fill=dark_text, font=font_badge)

    # Section title
    draw.text((58, 260), "CONSUMER & METERING SUMMARY (2026 NEPRA TARIFF)", fill=dark_text, font=font_section)
    draw.line([(58, 296), (width - 58, 296)], fill=accent, width=3)

    # Structured high-contrast data table
    table_top = 312
    row_height = 64
    col_split = 445
    rows: List[Tuple[str, str]] = list(profile["table_rows"])

    table_bottom = table_top + row_height * len(rows)
    draw.rectangle([58, table_top, width - 58, table_bottom], outline=border_color, width=2)

    for idx, (label, value) in enumerate(rows):
        y0 = table_top + idx * row_height
        y1 = y0 + row_height
        if idx % 2 == 1:
            draw.rectangle([60, y0, width - 60, y1], fill=stripe_bg)
        draw.line([(58, y1), (width - 58, y1)], fill=border_color, width=1)
        draw.line([(col_split, y0), (col_split, y1)], fill=border_color, width=1)

        is_key_row = any(
            kw in label.lower()
            for kw in ("exported solar", "peak", "credit", "payable", "consumed")
        )
        draw.text((78, y0 + 18), label, fill=dark_text if is_key_row else muted_text, font=font_label)
        draw.text(
            (col_split + 24, y0 + 18),
            value,
            fill=accent if ("Rs." in value or "750 kWh" in value) else dark_text,
            font=font_label if is_key_row else font_value,
        )

    # Summary Highlight Box
    box_top = table_bottom + 28
    box_bottom = box_top + 116
    draw.rectangle([58, box_top, width - 58, box_bottom], fill=(248, 250, 252), outline=accent, width=3)

    if profile["role"] == "PROSUMER":
        left_label = "EXPORTED SOLAR SURPLUS"
        left_val = f"{int(profile['exported_solar_kwh'])} kWh @ Rs. 11.0/kWh"
        right_label = "NET EXPORT CREDIT"
        right_val = f"Rs. {int(profile['net_export_credit_pkr']):,}"
    else:
        left_label = "MONTHLY PEAK CONSUMPTION"
        left_val = f"{int(profile['monthly_units_kwh'])} kWh @ Rs. 65.0/kWh"
        right_label = "TOTAL MONTHLY BILL"
        right_val = f"Rs. {int(profile['current_monthly_bill_pkr']):,}"

    draw.text((82, box_top + 18), left_label, fill=muted_text, font=font_highlight_label)
    draw.text((82, box_top + 56), left_val, fill=dark_text, font=font_highlight_val)

    mid_x = width // 2 + 80
    draw.line([(mid_x - 24, box_top + 14), (mid_x - 24, box_bottom - 14)], fill=border_color, width=2)
    draw.text((mid_x, box_top + 18), right_label, fill=muted_text, font=font_highlight_label)
    draw.text((mid_x, box_top + 56), right_val, fill=accent, font=font_highlight_val)

    # Footer regulatory note
    footer_y = box_bottom + 26
    for line in _wrap_text(draw, str(profile["footer_note"]), font_footer, width - 120):
        draw.text((58, footer_y), line, fill=muted_text, font=font_footer)
        footer_y += 26

    # Barcode-style decorative footer strip for realism
    bar_y0 = height - 86
    bar_y1 = height - 48
    bar_x = 58
    pattern = [4, 2, 6, 2, 3, 4, 2, 5, 2, 2, 6, 3, 2, 4, 5, 2, 3, 2, 6, 3, 4, 2, 3, 5]
    for i, w in enumerate(pattern * 2):
        if i % 2 == 0 and bar_x + w < 440:
            draw.rectangle([bar_x, bar_y0, bar_x + w, bar_y1], fill=dark_text)
        bar_x += w + 2

    stamp = "ECHO-GRID VERIFIED DEMO SAMPLE BILL | 2026"
    stamp_box = draw.textbbox((0, 0), stamp, font=font_footer)
    draw.text(
        (width - 58 - (stamp_box[2] - stamp_box[0]), bar_y0 + 8),
        stamp,
        fill=muted_text,
        font=font_footer,
    )

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def _build_fallback_extraction(profile: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "provider": profile["provider"],
        "billing_month": profile["billing_month"],
        "consumer_name": profile["consumer_name"],
        "role": profile["role"],
        "system_kw": float(profile.get("system_kw", 0.0)),
        "daily_production_kwh": float(profile.get("daily_production_kwh", 0.0)),
        "monthly_units_kwh": float(profile["monthly_units_kwh"]),
        "peak_units_kwh": float(profile["peak_units_kwh"]),
        "off_peak_units_kwh": float(profile["off_peak_units_kwh"]),
        "exported_solar_kwh": float(profile["exported_solar_kwh"]),
        "peak_tariff_pkr": float(profile["peak_tariff_pkr"]),
        "current_monthly_bill_pkr": float(profile["current_monthly_bill_pkr"]),
    }


def _try_write_sample_cache(cache_dir: Path, normalized: str, png_bytes: bytes) -> bool:
    try:
        cache_dir.mkdir(parents=True, exist_ok=True)
        asset_path = cache_dir / f"{normalized}.png"
        tmp_path = cache_dir / f".{normalized}.{uuid.uuid4().hex[:8]}.tmp.png"
        tmp_path.write_bytes(png_bytes)
        os.replace(tmp_path, asset_path)
        return True
    except OSError:
        return False


def get_sample_bill(sample_id: str) -> Tuple[bytes, str, Dict[str, Any]]:
    """Return (png_bytes, mime_type, verified_fallback_dict) for 'pesco_1' or 'lesco_1'.

    Reads cached PNG from backend/sample_assets/ (or /tmp/sample_assets fallback if
    the container filesystem is read-only), rendering on demand if missing.
    """
    normalized = (sample_id or "").strip().lower()
    if normalized not in SAMPLE_PROFILES:
        raise ValueError(
            f"Unknown sample_id '{sample_id}'. Allowed values: {', '.join(sorted(SAMPLE_PROFILES.keys()))}."
        )

    profile = SAMPLE_PROFILES[normalized]
    for candidate_dir in (SAMPLE_ASSETS_DIR, FALLBACK_SAMPLE_ASSETS_DIR):
        asset_path = candidate_dir / f"{normalized}.png"
        try:
            if asset_path.is_file() and asset_path.stat().st_size > 1024:
                return asset_path.read_bytes(), "image/png", copy.deepcopy(_build_fallback_extraction(profile))
        except OSError:
            continue

    png_bytes = _render_bill_png(profile)
    if not _try_write_sample_cache(SAMPLE_ASSETS_DIR, normalized, png_bytes):
        _try_write_sample_cache(FALLBACK_SAMPLE_ASSETS_DIR, normalized, png_bytes)

    return png_bytes, "image/png", copy.deepcopy(_build_fallback_extraction(profile))
