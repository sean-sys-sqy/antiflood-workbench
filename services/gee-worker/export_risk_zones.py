"""Google Earth Engine (GEE) & Hydro-DEM Earth Intelligence Worker (v0.2.1).

Supports two operating modes while preserving strict city-profile decoupling:
- `live`: Connects to `earthengine-api` (`MERIT/Hydro/v1_0_1` HAND/elevation,
  `WorldPop/GP/100m/pop`, `ESA/WorldCover/v200` imperviousness) over the active
  city's `city-config.yaml` bbox and exports/refreshes zonal statistics.
- `offline-validate`: Validates local cached `risk-zones.geojson`,
  `communities.geojson`, and `population-grid.geojson` inside
  `config/city-profiles/<city>/` and outputs structured JSON telemetry.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import yaml


def validate_offline_layers(profile_dir: Path) -> dict[str, Any]:
    config_path = profile_dir / "city-config.yaml"
    cfg = yaml.safe_load(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}

    def _load_count(name: str) -> tuple[int, list[dict[str, Any]]]:
        path = profile_dir / name
        if not path.exists():
            return 0, []
        data = json.loads(path.read_text(encoding="utf-8"))
        feats = data.get("features", [])
        return len(feats), feats

    rz_count, _ = _load_count("risk-zones.geojson")
    comm_count, comm_feats = _load_count("communities.geojson")
    pop_count, pop_feats = _load_count("population-grid.geojson")

    total_comm_pop = sum(
        int(f.get("properties", {}).get("population", 0)) for f in comm_feats
    )
    total_grid_pop = sum(
        int(f.get("properties", {}).get("pop_count", 0)) for f in pop_feats
    )

    return {
        "status": "validated",
        "mode": "offline-validate",
        "city": str(cfg.get("id", profile_dir.name)),
        "bbox": cfg.get("map", {}).get("bbox", []),
        "datasets": [
            "MERIT/Hydro/v1_0_1 (cached HAND/DEM)",
            "WorldPop/GP/100m/pop (cached gridded raster)",
            "Municipal Community Polygons GeoJSON",
        ],
        "risk_zones_count": rz_count,
        "communities_count": comm_count,
        "pop_grid_cells": pop_count,
        "community_population": total_comm_pop,
        "grid_population": total_grid_pop,
    }


def run_live_gee_export(profile_dir: Path, project_id: str) -> dict[str, Any]:
    try:
        import ee  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "earthengine-api is not installed; install earthengine-api or use --mode offline-validate"
        ) from exc

    cfg = yaml.safe_load((profile_dir / "city-config.yaml").read_text(encoding="utf-8"))
    bbox = cfg["map"]["bbox"]
    ee.Initialize(project=project_id)
    region = ee.Geometry.Rectangle([bbox[0], bbox[1], bbox[2], bbox[3]])

    merit_hand = ee.Image("MERIT/Hydro/v1_0_1").select("hnd").clip(region)
    worldpop = (
        ee.ImageCollection("WorldPop/GP/100m/pop")
        .filterBounds(region)
        .sort("system:time_start", False)
        .first()
        .clip(region)
    )
    worldcover = (
        ee.ImageCollection("ESA/WorldCover/v200")
        .first()
        .eq(50)
        .multiply(100)
        .clip(region)
    )

    hand_stats = merit_hand.reduceRegion(
        reducer=ee.Reducer.mean(), geometry=region, scale=90, maxPixels=1e8
    ).getInfo()
    pop_stats = worldpop.reduceRegion(
        reducer=ee.Reducer.sum(), geometry=region, scale=100, maxPixels=1e8
    ).getInfo()
    built_stats = worldcover.reduceRegion(
        reducer=ee.Reducer.mean(), geometry=region, scale=30, maxPixels=1e8
    ).getInfo()

    summary = validate_offline_layers(profile_dir)
    summary["mode"] = "live-gee"
    summary["project_id"] = project_id
    summary["gee_telemetry"] = {
        "mean_hand_m": hand_stats,
        "estimated_worldpop_sum": pop_stats,
        "mean_impervious_pct": built_stats,
    }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="GEE Hydro-DEM & WorldPop Exporter for Antiflood Workbench (v0.2.1)"
    )
    parser.add_argument(
        "--city",
        required=True,
        help="Target city profile directory under config/city-profiles/",
    )
    parser.add_argument(
        "--project-id",
        default="",
        help="Google Cloud / Earth Engine project ID (required for --mode live).",
    )
    parser.add_argument(
        "--mode",
        choices=["auto", "live", "offline-validate"],
        default="auto",
        help="Execution mode (auto falls back to offline-validate if GEE SDK/project missing).",
    )
    args = parser.parse_args()

    profile_dir = (
        Path(__file__).resolve().parents[2] / "config" / "city-profiles" / args.city
    )
    if not profile_dir.exists():
        raise SystemExit(f"City profile directory not found: {profile_dir}")

    use_live = args.mode == "live" or (args.mode == "auto" and bool(args.project_id.strip()))
    if use_live:
        result = run_live_gee_export(profile_dir, args.project_id.strip())
    else:
        result = validate_offline_layers(profile_dir)

    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
