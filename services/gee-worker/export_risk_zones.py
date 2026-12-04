"""Optional Google Earth Engine (GEE) pre-disaster risk-zone exporter stub.

In v0.1, `services/api-core` reads `config/city-profiles/<city>/risk-zones.geojson`
directly so deployments never block on GEE credentials. In v0.3+, this worker
computes FABDEM/SRTM TWI + urban imperviousness layers via `earthengine-api`
and writes standardized polygons into the target city profile.
"""

from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="GEE Flood Susceptibility Exporter (v0.3 plugin stub)"
    )
    parser.add_argument(
        "--city",
        required=True,
        help="Target city profile directory under config/city-profiles/",
    )
    parser.add_argument(
        "--project-id",
        default="",
        help="Google Cloud / Earth Engine project ID (required when GEE is enabled).",
    )
    args = parser.parse_args()

    profile_dir = (
        Path(__file__).resolve().parents[2] / "config" / "city-profiles" / args.city
    )
    if not profile_dir.exists():
        raise SystemExit(f"City profile directory not found: {profile_dir}")

    print(
        f"[gee-worker] Stub ready for city '{args.city}'. "
        "GEE execution is disabled in v0.1; using cached risk-zones.geojson at "
        f"{profile_dir / 'risk-zones.geojson'}."
    )


if __name__ == "__main__":
    main()
