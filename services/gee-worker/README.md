# Google Earth Engine (GEE) Spatial Worker (`gee-worker`)

> **Status in v0.1**: Optional plugin stub. **GEE credentials are NOT required in v0.1.**
>
> All cities run out-of-the-box using cached `risk-zones.geojson` and live Open-Meteo precipitation. When you are ready to generate data-driven static flood-susceptibility layers for any new city (v0.3+), configure a GEE Project ID and service account here.

## Planned Hydrological Pipeline (Pre-Disaster Baseline)

1. **Elevation & Depression Detection**: `FABDEM` / `SRTM` 30m DEM -> Topographic Wetness Index (`TWI`) & Height Above Nearest Drainage (`HAND`).
2. **Impervious Surface Overlay**: `ESA WorldCover` / `Dynamic World` urban built-up fraction.
3. **Export Artifact**: Writes standardized GeoJSON polygons directly to `config/city-profiles/<city_id>/risk-zones.geojson` matching the schema expected by `services/api-core`.

See `docs/architecture-review-v0.2.md` §4 for hydrological calibration notes regarding Sentinel-1 SAR vs. flash urban pluvial flooding.
