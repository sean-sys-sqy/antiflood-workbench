"""Open-Meteo real-time and short-range hourly precipitation adapter."""

from __future__ import annotations

import time
from typing import Any

import httpx

from app.city_loader import CityProfile

_WEATHER_CACHE: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}
_CACHE_TTL_SECONDS = 300.0


def _compute_alert_tier(precip_mm: float, thresholds: dict[str, float]) -> str:
    if precip_mm >= thresholds["emergency"]:
        return "emergency"
    if precip_mm >= thresholds["warning"]:
        return "warning"
    if precip_mm >= thresholds["watch"]:
        return "watch"
    return "normal"


async def fetch_live_weather(
    city: CityProfile,
    latitude: float | None = None,
    longitude: float | None = None,
) -> dict[str, Any]:
    """Fetch current + 12h hourly forecast from Open-Meteo with 5-minute TTL cache."""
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
        "forecast_days": 1,
        "timezone": "auto",
    }

    thresholds = city.rainfall_thresholds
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
        }
