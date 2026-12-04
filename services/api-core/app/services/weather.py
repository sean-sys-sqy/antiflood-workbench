"""Open-Meteo real-time, 12h hourly, and 7-day IbF readiness forecast adapter."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.city_loader import CityProfile

_WEATHER_CACHE: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}
_CACHE_TTL_SECONDS = 300.0

_WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
_WEEKDAYS_ZH = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
_MONTHS_EN = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]


def _compute_alert_tier(precip_mm: float, thresholds: dict[str, float]) -> str:
    if precip_mm >= thresholds["emergency"]:
        return "emergency"
    if precip_mm >= thresholds["warning"]:
        return "warning"
    if precip_mm >= thresholds["watch"]:
        return "watch"
    return "normal"


def _format_daily_item(
    date_str: str,
    precip_sum_mm: float,
    prob_max_pct: int | None,
    warning_threshold_mm: float,
) -> dict[str, Any]:
    dt = datetime.strptime(date_str, "%Y-%m-%d")
    wd = dt.weekday()
    mode = "activate" if precip_sum_mm >= warning_threshold_mm else "readiness"
    return {
        "date": date_str,
        "weekday_en": _WEEKDAYS_EN[wd],
        "weekday_zh": _WEEKDAYS_ZH[wd],
        "day_num": dt.day,
        "month_en": _MONTHS_EN[dt.month - 1],
        "precipitation_sum_mm": round(precip_sum_mm, 1),
        "probability_max_pct": prob_max_pct,
        "mode": mode,
    }


def _build_fallback_daily_7d(warning_threshold_mm: float) -> list[dict[str, Any]]:
    today = datetime.now(timezone.utc).date()
    return [
        _format_daily_item(
            (today + timedelta(days=offset)).isoformat(),
            0.0,
            None,
            warning_threshold_mm,
        )
        for offset in range(7)
    ]


async def fetch_live_weather(
    city: CityProfile,
    latitude: float | None = None,
    longitude: float | None = None,
) -> dict[str, Any]:
    """Fetch current + 12h hourly + 7-day daily forecast from Open-Meteo with 5-minute TTL cache."""
    default_lng, default_lat = city.map_center
    lat = round(latitude if latitude is not None else default_lat, 3)
    lng = round(longitude if longitude is not None else default_lng, 3)

    now = time.monotonic()
    cached = _WEATHER_CACHE.get((lat, lng))
    if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
        return cached[1]

    url = "https://api.open-meteo.com/v1/forecast"
    params = {
        "latitude": lat,
        "longitude": lng,
        "current": "precipitation,rain,temperature_2m,wind_speed_10m,weather_code",
        "hourly": "precipitation,precipitation_probability",
        "daily": "precipitation_sum,precipitation_probability_max,temperature_2m_max,weather_code",
        "forecast_days": 7,
        "timezone": "auto",
    }

    thresholds = city.rainfall_thresholds
    warning_threshold = thresholds["warning"]
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()

        current = data.get("current", {})
        precip = float(current.get("precipitation", 0.0) or 0.0)
        hourly = data.get("hourly", {})
        times = hourly.get("time", [])[:12]
        precips = hourly.get("precipitation", [])[:12]
        probs = hourly.get("precipitation_probability", [])[:12]

        hourly_series = [
            {
                "time": t,
                "precipitation_mm": float(p or 0.0),
                "probability_pct": int(pr or 0) if pr is not None else None,
            }
            for t, p, pr in zip(times, precips, probs)
        ]

        daily = data.get("daily", {})
        d_dates = daily.get("time", [])[:7]
        d_sums = daily.get("precipitation_sum", [])[:7]
        d_probs = daily.get("precipitation_probability_max", [])[:7]
        daily_7d = [
            _format_daily_item(
                str(d),
                float(s or 0.0),
                int(pr) if pr is not None else None,
                warning_threshold,
            )
            for d, s, pr in zip(d_dates, d_sums, d_probs)
        ]
        if not daily_7d:
            daily_7d = _build_fallback_daily_7d(warning_threshold)

        peak_next_12h = max(
            [item["precipitation_mm"] for item in hourly_series] or [precip]
        )
        effective_mm = max(precip, peak_next_12h)
        payload = {
            "source": "open-meteo",
            "offline_fallback": False,
            "latitude": lat,
            "longitude": lng,
            "temperature_c": current.get("temperature_2m"),
            "wind_speed_kmh": current.get("wind_speed_10m"),
            "current_precipitation_mm": round(precip, 2),
            "rain_mm": round(float(current.get("rain", 0.0) or 0.0), 2),
            "peak_next_12h_mm": round(peak_next_12h, 2),
            "alert_tier": _compute_alert_tier(effective_mm, thresholds),
            "thresholds_mm_h": thresholds,
            "hourly_next_12h": hourly_series,
            "daily_next_7d": daily_7d,
        }
        _WEATHER_CACHE[(lat, lng)] = (now, payload)
        return payload
    except Exception as exc:
        return {
            "source": "open-meteo-fallback",
            "offline_fallback": True,
            "error": str(exc),
            "latitude": lat,
            "longitude": lng,
            "temperature_c": None,
            "wind_speed_kmh": None,
            "current_precipitation_mm": 0.0,
            "rain_mm": 0.0,
            "peak_next_12h_mm": 0.0,
            "alert_tier": "normal",
            "thresholds_mm_h": thresholds,
            "hourly_next_12h": [],
            "daily_next_7d": _build_fallback_daily_7d(warning_threshold),
        }
