"""City profile loader keeping core framework strictly city-agnostic."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml
from shapely.geometry import Point, shape
from shapely.geometry.base import BaseGeometry

from app.settings import settings


@dataclass
class RiskZoneFeature:
    zone_id: str
    name_en: str
    name_zh: str
    risk_level: str
    twi_score: float
    priority_boost: int
    geometry: BaseGeometry
    properties: dict[str, Any]


class CityProfile:
    def __init__(self, profile_id: str, profiles_root: Path | None = None) -> None:
        root = profiles_root or (settings.repo_root / "config" / "city-profiles")
        self.profiles_root = root
        self.profile_dir = root / profile_id
        if not self.profile_dir.exists():
            raise FileNotFoundError(
                f"City profile '{profile_id}' not found under {root}"
            )

        config_path = self.profile_dir / "city-config.yaml"
        self.config: dict[str, Any] = yaml.safe_load(
            config_path.read_text(encoding="utf-8")
        )

        risk_path = self.profile_dir / "risk-zones.geojson"
        if risk_path.exists():
            self.risk_geojson: dict[str, Any] = json.loads(
                risk_path.read_text(encoding="utf-8")
            )
        else:
            self.risk_geojson = {"type": "FeatureCollection", "features": []}

        self.risk_zones: list[RiskZoneFeature] = []
        for feat in self.risk_geojson.get("features", []):
            props = feat.get("properties", {})
            geom = shape(feat["geometry"])
            self.risk_zones.append(
                RiskZoneFeature(
                    zone_id=str(props.get("zone_id", "unknown")),
                    name_en=str(props.get("name_en", "Unnamed Risk Zone")),
                    name_zh=str(props.get("name_zh", "未命名风险区")),
                    risk_level=str(props.get("risk_level", "medium")),
                    twi_score=float(props.get("twi_score", 0.5)),
                    priority_boost=int(props.get("priority_boost", 10)),
                    geometry=geom,
                    properties=props,
                )
            )

        seed_path = self.profile_dir / "demo-seed.json"
        if seed_path.exists():
            self.demo_seed: list[dict[str, Any]] = json.loads(
                seed_path.read_text(encoding="utf-8")
            )
        else:
            self.demo_seed = []

    @property
    def id(self) -> str:
        return str(self.config.get("id", self.profile_dir.name))

    @property
    def map_center(self) -> tuple[float, float]:
        """Returns (longitude, latitude)."""
        center = self.config["map"]["center"]
        return float(center[0]), float(center[1])

    @property
    def bbox(self) -> tuple[float, float, float, float]:
        """Returns (min_lng, min_lat, max_lng, max_lat)."""
        box = self.config["map"]["bbox"]
        return float(box[0]), float(box[1]), float(box[2]), float(box[3])

    @property
    def rainfall_thresholds(self) -> dict[str, float]:
        thresholds = self.config.get("rainfall_thresholds_mm_h", {})
        return {
            "watch": float(thresholds.get("watch", 10.0)),
            "warning": float(thresholds.get("warning", 25.0)),
            "emergency": float(thresholds.get("emergency", 50.0)),
        }

    def check_bounds(self, latitude: float, longitude: float) -> bool:
        min_lng, min_lat, max_lng, max_lat = self.bbox
        return min_lng <= longitude <= max_lng and min_lat <= latitude <= max_lat

    def match_risk_zone(self, latitude: float, longitude: float) -> RiskZoneFeature | None:
        point = Point(longitude, latitude)
        matched = [
            zone
            for zone in self.risk_zones
            if zone.geometry.covers(point)
        ]
        if not matched:
            return None
        matched.sort(key=lambda z: z.priority_boost, reverse=True)
        return matched[0]

    def list_available_profiles(self) -> list[str]:
        return sorted(
            p.name
            for p in self.profiles_root.iterdir()
            if p.is_dir() and not p.name.startswith("_") and (p / "city-config.yaml").exists()
        )


_active_profile: CityProfile | None = None


def get_city_profile(reload: bool = False) -> CityProfile:
    global _active_profile
    if _active_profile is None or reload:
        _active_profile = CityProfile(settings.city_profile)
    return _active_profile
