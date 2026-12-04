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


@dataclass
class CommunityFeature:
    community_id: str
    name_en: str
    name_zh: str
    district_en: str
    district_zh: str
    zone_id: str
    households: int
    population: int
    elderly_ratio: float
    basement_garages: int
    elevation_m: float
    hand_m: float
    twi_index: float
    impervious_pct: int
    geometry: BaseGeometry


@dataclass
class PopGridCell:
    cell_id: str
    zone_id: str
    pop_count: int
    pop_density_km2: float
    vulnerable_pop: int
    hand_m: float
    twi_index: float
    impervious_pct: int
    geometry: BaseGeometry


def communities_override_path(profile_id: str) -> Path:
    return settings.data_dir / "earth_overrides" / profile_id / "communities.geojson"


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

        self._load_earth_layers()

    def _load_earth_layers(self) -> None:
        pid = str(self.config.get("id", self.profile_dir.name))
        override = communities_override_path(pid)
        self.communities_override_active = override.exists()
        comm_path = override if override.exists() else self.profile_dir / "communities.geojson"
        self.communities_geojson: dict[str, Any] = {"type": "FeatureCollection", "features": []}
        if comm_path.exists():
            try:
                self.communities_geojson = json.loads(comm_path.read_text(encoding="utf-8"))
            except Exception:
                self.communities_override_active = False
        self.communities: list[CommunityFeature] = []
        for feat in self.communities_geojson.get("features", []):
            p = feat.get("properties", {})
            try:
                self.communities.append(
                    CommunityFeature(
                        community_id=str(p.get("community_id", "unknown")),
                        name_en=str(p.get("name_en", "Unnamed Community")),
                        name_zh=str(p.get("name_zh", "未命名小区")),
                        district_en=str(p.get("district_en", "")),
                        district_zh=str(p.get("district_zh", "")),
                        zone_id=str(p.get("zone_id", "")),
                        households=int(p.get("households", 0)),
                        population=int(p.get("population", 0)),
                        elderly_ratio=float(p.get("elderly_ratio", 0.18)),
                        basement_garages=int(p.get("basement_garages", 0)),
                        elevation_m=float(p.get("elevation_m", 0.0)),
                        hand_m=float(p.get("hand_m", 3.0)),
                        twi_index=float(p.get("twi_index", 0.6)),
                        impervious_pct=int(p.get("impervious_pct", 60)),
                        geometry=shape(feat["geometry"]),
                    )
                )
            except Exception:
                continue

        grid_path = self.profile_dir / "population-grid.geojson"
        self.pop_grid_geojson: dict[str, Any] = {"type": "FeatureCollection", "features": []}
        if grid_path.exists():
            self.pop_grid_geojson = json.loads(grid_path.read_text(encoding="utf-8"))
        self.pop_grid: list[PopGridCell] = []
        for feat in self.pop_grid_geojson.get("features", []):
            p = feat.get("properties", {})
            try:
                self.pop_grid.append(
                    PopGridCell(
                        cell_id=str(p.get("cell_id", "unknown")),
                        zone_id=str(p.get("zone_id", "")),
                        pop_count=int(p.get("pop_count", 0)),
                        pop_density_km2=float(p.get("pop_density_km2", 0.0)),
                        vulnerable_pop=int(p.get("vulnerable_pop", 0)),
                        hand_m=float(p.get("hand_m", 3.0)),
                        twi_index=float(p.get("twi_index", 0.6)),
                        impervious_pct=int(p.get("impervious_pct", 60)),
                        geometry=shape(feat["geometry"]),
                    )
                )
            except Exception:
                continue

    def match_community(self, latitude: float, longitude: float) -> CommunityFeature | None:
        point = Point(longitude, latitude)
        for comm in self.communities:
            if comm.geometry.covers(point):
                return comm
        return None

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


def reload_city_profile() -> CityProfile:
    return get_city_profile(reload=True)


def get_city_profile(reload: bool = False) -> CityProfile:
    global _active_profile
    if _active_profile is None or reload:
        _active_profile = CityProfile(settings.city_profile)
    return _active_profile
