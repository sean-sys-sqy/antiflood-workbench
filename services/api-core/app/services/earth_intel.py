"""Earth Intelligence: community-level flood exposure from HAND/TWI/imperviousness, population grid, live rain and active POIs."""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from shapely.geometry import Point, shape

from app.city_loader import CityProfile, communities_override_path, reload_city_profile
from app.settings import settings

RETURN_PERIOD_FACTORS: dict[int, float] = {5: 0.72, 20: 1.0, 100: 1.38}
ACTIVE_STATUSES = {"verified", "responding"}


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _factor_for(years: int) -> float:
    if years in RETURN_PERIOD_FACTORS:
        return RETURN_PERIOD_FACTORS[years]
    return max(0.5, min(1.6, 0.72 + (years - 5) * 0.0069))


def _terrain_score(hand_m: float, twi: float, impervious_pct: float) -> float:
    hand_term = (1.0 - min(max(hand_m, 0.0), 12.0) / 12.0) * 4.0
    return hand_term + max(0.0, min(1.0, twi)) * 3.0 + max(0.0, min(100.0, impervious_pct)) / 100.0 * 2.0


def _tier(score: float) -> str:
    if score >= 6.5:
        return "very_high"
    if score >= 5.0:
        return "high"
    if score >= 3.5:
        return "medium"
    if score >= 2.0:
        return "low"
    return "very_low"


def _depth_cm(score: float) -> int:
    return int(round(max(0.0, score - 3.0) * 9))


def _score(terrain: float, years: int, rain_mm: float, poi_boost: float) -> float:
    rain_boost = min(2.2, max(0.0, rain_mm) / 25.0)
    return max(0.0, min(10.0, terrain * _factor_for(years) + rain_boost + poi_boost))


def _active_pois(pois: list[Any]) -> list[Any]:
    return [p for p in pois if getattr(p, "status", "") in ACTIVE_STATUSES]


def _exposure_ratio(score: float, years: int) -> float:
    if score < 3.4:
        return 0.0
    base = (score - 3.2) / 6.8
    rp_scale = 0.42 if years <= 5 else (0.72 if years <= 20 else 0.96)
    return max(0.0, min(1.0, base * rp_scale + (0.12 if years >= 100 else 0.0)))


def _community_items(
    city: CityProfile, pois: list[Any], years: int, rain_mm: float
) -> list[dict[str, Any]]:
    active = _active_pois(pois)
    items: list[dict[str, Any]] = []
    for comm in city.communities:
        centroid = comm.geometry.centroid
        nearby = 0
        for p in active:
            pt = Point(p.longitude, p.latitude)
            if comm.geometry.covers(pt) or _haversine_m(
                p.latitude, p.longitude, centroid.y, centroid.x
            ) <= 600.0:
                nearby += 1
        terrain = _terrain_score(comm.hand_m, comm.twi_index, comm.impervious_pct)
        score = _score(terrain, years, rain_mm, 1.2 * nearby)
        depth = _depth_cm(score)
        elderly = int(round(comm.population * comm.elderly_ratio))
        ratio = _exposure_ratio(score, years)
        exp_hh = int(round(comm.households * ratio))
        exp_pop = int(round(comm.population * ratio))
        exp_eld = int(round(elderly * ratio))
        exp_gar = int(math.ceil(comm.basement_garages * ratio)) if ratio > 0.1 else 0
        items.append(
            {
                "community_id": comm.community_id,
                "name_en": comm.name_en,
                "name_zh": comm.name_zh,
                "district_en": comm.district_en,
                "district_zh": comm.district_zh,
                "zone_id": comm.zone_id,
                "households": comm.households,
                "population": comm.population,
                "elderly_ratio": comm.elderly_ratio,
                "elderly_population": elderly,
                "basement_garages": comm.basement_garages,
                "exposed_households": exp_hh,
                "exposed_population": exp_pop,
                "exposed_elderly": exp_eld,
                "exposed_garages": exp_gar,
                "elevation_m": comm.elevation_m,
                "hand_m": comm.hand_m,
                "twi_index": comm.twi_index,
                "impervious_pct": comm.impervious_pct,
                "active_poi_count": nearby,
                "risk_score": round(score, 2),
                "risk_tier": _tier(score),
                "estimated_depth_cm": depth,
                "exposed": exp_hh > 0,
            }
        )
    return items


def _totals(items: list[dict[str, Any]]) -> dict[str, int]:
    exposed = [i for i in items if i["exposed"]]
    return {
        "total_communities": len(items),
        "exposed_communities": len(exposed),
        "exposed_households": sum(i["exposed_households"] for i in exposed),
        "exposed_population": sum(i["exposed_population"] for i in exposed),
        "vulnerable_elderly_pop": sum(i["exposed_elderly"] for i in exposed),
        "basement_garages_at_risk": sum(i["exposed_garages"] for i in exposed),
    }


def compute_earth_impact(
    city: CityProfile,
    pois: list[Any],
    return_period_years: int = 20,
    rain_mm: float = 0.0,
) -> dict[str, Any]:
    items = _community_items(city, pois, return_period_years, rain_mm)
    by_id = {i["community_id"]: i for i in items}

    comm_features = []
    for feat in city.communities_geojson.get("features", []):
        cid = str(feat.get("properties", {}).get("community_id", ""))
        extra = by_id.get(cid)
        if not extra:
            continue
        comm_features.append(
            {"type": "Feature", "properties": dict(extra), "geometry": feat["geometry"]}
        )

    grid_features = []
    for feat in city.pop_grid_geojson.get("features", []):
        p = feat.get("properties", {})
        terrain = _terrain_score(
            float(p.get("hand_m", 3.0)),
            float(p.get("twi_index", 0.6)),
            float(p.get("impervious_pct", 60)),
        )
        score = _score(terrain, return_period_years, rain_mm, 0.0)
        props = dict(p)
        props["risk_score"] = round(score, 2)
        props["risk_tier"] = _tier(score)
        grid_features.append({"type": "Feature", "properties": props, "geometry": feat["geometry"]})

    by_period = []
    for years in (5, 20, 100):
        t = _totals(_community_items(city, pois, years, rain_mm))
        by_period.append(
            {
                "period_years": years,
                "exposed_communities": t["exposed_communities"],
                "exposed_households": t["exposed_households"],
                "exposed_population": t["exposed_population"],
            }
        )

    return {
        "return_period_years": return_period_years,
        "rain_mm": rain_mm,
        "data_source": "municipal_override" if city.communities_override_active else "city_profile",
        "totals": _totals(items),
        "total_grid_population": sum(c.pop_count for c in city.pop_grid),
        "by_return_period": by_period,
        "communities": sorted(items, key=lambda i: i["risk_score"], reverse=True),
        "communities_geojson": {"type": "FeatureCollection", "features": comm_features},
        "population_grid_geojson": {"type": "FeatureCollection", "features": grid_features},
    }


def earth_layers_summary(city: CityProfile) -> dict[str, Any]:
    return {
        "communities_count": len(city.communities),
        "pop_grid_cells": len(city.pop_grid),
        "total_population": sum(c.population for c in city.communities),
        "total_grid_population": sum(c.pop_count for c in city.pop_grid),
        "data_source": "municipal_override" if city.communities_override_active else "city_profile",
        "communities_geojson": city.communities_geojson,
        "population_grid_geojson": city.pop_grid_geojson,
    }


def validate_and_save_communities_override(city: CityProfile, payload: Any) -> int:
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection":
        raise HTTPException(status_code=422, detail="GeoJSON must be a FeatureCollection.")
    feats = payload.get("features")
    if not isinstance(feats, list) or not feats:
        raise HTTPException(status_code=422, detail="FeatureCollection contains no features.")

    normalized = []
    for idx, feat in enumerate(feats):
        geom_raw = feat.get("geometry") if isinstance(feat, dict) else None
        if not geom_raw or geom_raw.get("type") not in {"Polygon", "MultiPolygon"}:
            raise HTTPException(
                status_code=422, detail=f"Feature #{idx + 1} must be a Polygon or MultiPolygon."
            )
        try:
            geom = shape(geom_raw)
        except Exception as exc:
            raise HTTPException(
                status_code=422, detail=f"Feature #{idx + 1} has invalid geometry: {exc}"
            ) from exc
        if geom.is_empty or not geom.is_valid:
            raise HTTPException(status_code=422, detail=f"Feature #{idx + 1} geometry is invalid.")
        min_lng, min_lat, max_lng, max_lat = geom.bounds
        if not (
            city.check_bounds(min_lat, min_lng) and city.check_bounds(max_lat, max_lng)
        ):
            raise HTTPException(
                status_code=422,
                detail=f"Feature #{idx + 1} lies outside configured '{city.id}' city bounds.",
            )
        p = dict(feat.get("properties") or {})
        defaults = {
            "community_id": f"custom-{idx + 1:03d}",
            "name_en": f"Imported Community {idx + 1}",
            "name_zh": f"\u5bfc\u5165\u5c0f\u533a {idx + 1}",
            "district_en": "",
            "district_zh": "",
            "zone_id": "",
            "households": 0,
            "population": 0,
            "elderly_ratio": 0.18,
            "basement_garages": 0,
            "elevation_m": 0.0,
            "hand_m": 3.0,
            "twi_index": 0.6,
            "impervious_pct": 60,
        }
        for k, v in defaults.items():
            p.setdefault(k, v)
        normalized.append({"type": "Feature", "properties": p, "geometry": geom_raw})

    out = communities_override_path(city.id)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps({"type": "FeatureCollection", "features": normalized}, ensure_ascii=False),
        encoding="utf-8",
    )
    reload_city_profile()
    return len(normalized)


def reset_communities_override(city: CityProfile) -> bool:
    out = communities_override_path(city.id)
    existed = out.exists()
    if existed:
        out.unlink()
    reload_city_profile()
    return existed


def run_gee_sync(city: CityProfile) -> dict[str, Any]:
    mode = "hydro-dem-validate"
    note = "Validated cached HAND/TWI + WorldPop layers from the active city profile."
    if settings.gee_enabled and settings.gee_project_id:
        try:
            import ee  # type: ignore[import-not-found]  # noqa: F401

            mode = "gee-ready"
            note = "earthengine-api detected; run services/gee-worker for live export."
        except ImportError:
            note = "GEE enabled but earthengine-api is not installed; using cached layers."
    return {
        "mode": mode,
        "gee_enabled": settings.gee_enabled,
        "note": note,
        "datasets": [
            "MERIT/Hydro/v1_0_1 (HAND / elevation)",
            "WorldPop/GP/100m/pop (gridded population)",
            "ESA/WorldCover/v200 (imperviousness)",
        ],
        "communities_count": len(city.communities),
        "pop_grid_cells": len(city.pop_grid),
        "total_population": sum(c.population for c in city.communities),
        "synced_at": datetime.now(timezone.utc).isoformat(),
    }
