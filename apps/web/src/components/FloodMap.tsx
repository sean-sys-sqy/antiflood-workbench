"use client";

import React, { useCallback, useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { CityConfigResponse, HazardPOI } from "@/lib/types";
import { useI18n } from "@/i18n/context";

interface FloodMapProps {
  cityConfig: CityConfigResponse;
  pois: HazardPOI[];
  selectedPoiId: string | null;
  onSelectPoi: (poi: HazardPOI) => void;
  basemapTheme: "dark" | "light";
  showRiskZones: boolean;
  riskOpacity: number;
  returnPeriodScale?: number;
  focusZoneId?: string | null;
  resetViewSignal?: number;
  pickingMode: boolean;
  pickedCoords: { lat: number; lng: number } | null;
  onPickCoords: (coords: { lat: number; lng: number }) => void;
}

const STATUS_COLORS: Record<string, string> = {
  pending_review: "#e5a93c",
  verified: "#dc2626",
  responding: "#0284c7",
  resolved: "#16a34a",
  rejected: "#64748b",
};

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function computeFeatureBounds(
  feature: GeoJSON.Feature
): [[number, number], [number, number]] | null {
  if (!feature.geometry) return null;
  const coords: number[][] = [];
  const collect = (arr: unknown) => {
    if (!Array.isArray(arr)) return;
    if (typeof arr[0] === "number" && typeof arr[1] === "number") {
      coords.push([arr[0], arr[1]]);
    } else {
      for (const child of arr) collect(child);
    }
  };
  if ("coordinates" in feature.geometry) {
    collect(feature.geometry.coordinates);
  }
  if (coords.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of coords) {
    minLng = Math.min(minLng, lng);
    minLat = Math.min(minLat, lat);
    maxLng = Math.max(maxLng, lng);
    maxLat = Math.max(maxLat, lat);
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function buildBasinDensityPoints(
  collection: GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection {
  const points: GeoJSON.Feature[] = [];
  for (const feat of collection.features) {
    if (!feat.geometry || feat.geometry.type !== "Polygon") continue;
    const ring = feat.geometry.coordinates[0];
    const bounds = computeFeatureBounds(feat);
    if (!bounds || !ring) continue;
    const [[minLng, minLat], [maxLng, maxLat]] = bounds;
    const steps = 6;
    for (let ix = 1; ix < steps; ix++) {
      for (let iy = 1; iy < steps; iy++) {
        const lng = minLng + ((maxLng - minLng) * ix) / steps;
        const lat = minLat + ((maxLat - minLat) * iy) / steps;
        if (pointInRing(lng, lat, ring)) {
          points.push({
            type: "Feature",
            properties: feat.properties || {},
            geometry: { type: "Point", coordinates: [lng, lat] },
          });
        }
      }
    }
  }
  return { type: "FeatureCollection", features: points };
}

function buildRasterFallbackStyle(
  cityConfig: CityConfigResponse,
  theme: "dark" | "light"
): maplibregl.StyleSpecification {
  const { map: m } = cityConfig.profile;
  const tiles =
    theme === "dark" && m.dark_basemap_tiles?.length
      ? m.dark_basemap_tiles
      : m.basemap_tiles;
  const sources: maplibregl.StyleSpecification["sources"] = {
    "raster-base": {
      type: "raster",
      tiles,
      tileSize: 256,
      maxzoom: 16,
      attribution: m.attribution,
    },
  };
  const layers: maplibregl.StyleSpecification["layers"] = [
    { id: "raster-base-layer", type: "raster", source: "raster-base" },
  ];
  if (theme === "dark" && m.dark_reference_tiles?.length) {
    sources["raster-ref"] = {
      type: "raster",
      tiles: m.dark_reference_tiles,
      tileSize: 256,
      maxzoom: 16,
    };
    layers.push({
      id: "raster-ref-layer",
      type: "raster",
      source: "raster-ref",
    });
  }
  return { version: 8, sources, layers };
}

function resolveMapStyle(
  cityConfig: CityConfigResponse,
  theme: "dark" | "light"
): string | maplibregl.StyleSpecification {
  const { map: m } = cityConfig.profile;
  if (theme === "dark" && m.dark_style_url) {
    return m.dark_style_url;
  }
  if (theme === "light" && m.light_style_url) {
    return m.light_style_url;
  }
  return buildRasterFallbackStyle(cityConfig, theme);
}

export function FloodMap({
  cityConfig,
  pois,
  selectedPoiId,
  onSelectPoi,
  basemapTheme,
  showRiskZones,
  riskOpacity,
  returnPeriodScale = 1,
  focusZoneId = null,
  resetViewSignal = 0,
  pickingMode,
  pickedCoords,
  onPickCoords,
}: FloodMapProps) {
  const { lang } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const pickMarkerRef = useRef<maplibregl.Marker | null>(null);
  const currentThemeRef = useRef<"dark" | "light">(basemapTheme);
  const styleReadyRef = useRef(false);

  const pickingModeRef = useRef(pickingMode);
  pickingModeRef.current = pickingMode;
  const onPickCoordsRef = useRef(onPickCoords);
  onPickCoordsRef.current = onPickCoords;
  const langRef = useRef(lang);
  langRef.current = lang;
  const showRiskRef = useRef(showRiskZones);
  showRiskRef.current = showRiskZones;
  const opacityRef = useRef(riskOpacity);
  opacityRef.current = riskOpacity;
  const rpScaleRef = useRef(returnPeriodScale);
  rpScaleRef.current = returnPeriodScale;
  const focusZoneRef = useRef(focusZoneId);
  focusZoneRef.current = focusZoneId;
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const attachFloodLayers = useCallback(
    (map: maplibregl.Map) => {
      const { risk_zones } = cityConfig;

      if (map.getLayer("risk-grid-dots")) map.removeLayer("risk-grid-dots");
      if (map.getLayer("risk-zones-line")) map.removeLayer("risk-zones-line");
      if (map.getLayer("risk-zones-fill")) map.removeLayer("risk-zones-fill");
      if (map.getSource("risk-grid-points")) map.removeSource("risk-grid-points");
      if (map.getSource("risk-zones")) map.removeSource("risk-zones");

      map.addSource("risk-zones", {
        type: "geojson",
        data: risk_zones,
      });
      map.addSource("risk-grid-points", {
        type: "geojson",
        data: buildBasinDensityPoints(risk_zones),
      });

      const vis = showRiskRef.current ? "visible" : "none";
      const fillOpacity = Math.min(
        0.82,
        Math.max(0, opacityRef.current * 0.38 * rpScaleRef.current)
      );
      const lineOpacity = Math.min(1, Math.max(0.18, opacityRef.current));
      const dotOpacity = Math.min(0.85, Math.max(0.1, opacityRef.current * 0.72));

      map.addLayer({
        id: "risk-zones-fill",
        type: "fill",
        source: "risk-zones",
        layout: { visibility: vis },
        paint: {
          "fill-color": [
            "match",
            ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
            "very_high",
            "#b91c1c",
            "high",
            "#c2411c",
            "medium",
            "#e5a93c",
            "low",
            "#6da34d",
            "very_low",
            "#2563eb",
            "#2563eb",
          ],
          "fill-opacity": fillOpacity,
        },
      });

      map.addLayer({
        id: "risk-grid-dots",
        type: "circle",
        source: "risk-grid-points",
        layout: { visibility: vis },
        paint: {
          "circle-radius": 3.2,
          "circle-color": [
            "match",
            ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
            "very_high",
            "#ef4444",
            "high",
            "#f97316",
            "medium",
            "#f59e0b",
            "low",
            "#65a30d",
            "#3b82f6",
          ],
          "circle-opacity": dotOpacity,
        },
      });

      map.addLayer({
        id: "risk-zones-line",
        type: "line",
        source: "risk-zones",
        layout: { visibility: vis },
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "zone_id"], focusZoneRef.current ?? ""],
            "#0284c7",
            [
              "match",
              ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
              "very_high",
              "#b91c1c",
              "high",
              "#c2411c",
              "medium",
              "#d97706",
              "low",
              "#4d7c0f",
              "#1d4ed8",
            ],
          ],
          "line-width": [
            "case",
            ["==", ["get", "zone_id"], focusZoneRef.current ?? ""],
            3.2,
            1.6,
          ],
          "line-opacity": lineOpacity,
        },
      });

      if (!popupRef.current) {
        popupRef.current = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
        });
      }
    },
    [cityConfig]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const { profile } = cityConfig;
    const initialStyle = resolveMapStyle(cityConfig, basemapTheme);
    currentThemeRef.current = basemapTheme;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: profile.map.center,
      zoom: profile.map.zoom,
      maxZoom: 19,
      minZoom: 4,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");

    map.on("style.load", () => {
      styleReadyRef.current = true;
      attachFloodLayers(map);
    });

    map.on("mousemove", "risk-zones-fill", (e) => {
      if (pickingModeRef.current) return;
      const feat = e.features?.[0];
      if (!feat || !popupRef.current) return;
      map.getCanvas().style.cursor = "pointer";
      const props = feat.properties || {};
      const name =
        langRef.current === "zh"
          ? props.name_zh || props.name_en
          : props.name_en || props.name_zh;
      popupRef.current
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:12px;line-height:1.45"><strong>${name}</strong><br/><span style="opacity:0.78">Hazard: ${props.hazard_score ?? "-"} | TWI: ${props.twi_score ?? "-"} | +${props.priority_boost ?? 0}</span></div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", "risk-zones-fill", () => {
      if (!pickingModeRef.current) {
        map.getCanvas().style.cursor = "";
      }
      popupRef.current?.remove();
    });

    map.on("click", (e) => {
      if (pickingModeRef.current) {
        onPickCoordsRef.current({
          lat: Number(e.lngLat.lat.toFixed(6)),
          lng: Number(e.lngLat.lng.toFixed(6)),
        });
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    mapRef.current = map;
    return () => {
      resizeObserver.disconnect();
      popupRef.current?.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, [cityConfig, attachFloodLayers]);

  // Switch between crisp Light (Liberty) and Dark (Fiord) vector styles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentThemeRef.current === basemapTheme) return;
    currentThemeRef.current = basemapTheme;
    styleReadyRef.current = false;
    map.setStyle(resolveMapStyle(cityConfig, basemapTheme), { diff: false });
  }, [basemapTheme, cityConfig]);

  // Toggle risk zones visibility & dynamic opacity/return-period scale
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const visibility = showRiskZones ? "visible" : "none";
    if (map.getLayer("risk-zones-fill")) {
      map.setLayoutProperty("risk-zones-fill", "visibility", visibility);
      map.setPaintProperty(
        "risk-zones-fill",
        "fill-opacity",
        Math.min(0.82, Math.max(0, riskOpacity * 0.38 * returnPeriodScale))
      );
    }
    if (map.getLayer("risk-zones-line")) {
      map.setLayoutProperty("risk-zones-line", "visibility", visibility);
      map.setPaintProperty(
        "risk-zones-line",
        "line-opacity",
        Math.min(1, Math.max(0.18, riskOpacity))
      );
    }
    if (map.getLayer("risk-grid-dots")) {
      map.setLayoutProperty("risk-grid-dots", "visibility", visibility);
      map.setPaintProperty(
        "risk-grid-dots",
        "circle-opacity",
        Math.min(0.85, Math.max(0.1, riskOpacity * 0.72))
      );
    }
  }, [showRiskZones, riskOpacity, returnPeriodScale]);

  // Highlight and fly to focused risk zone
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    if (map.getLayer("risk-zones-line")) {
      map.setPaintProperty("risk-zones-line", "line-width", [
        "case",
        ["==", ["get", "zone_id"], focusZoneId ?? ""],
        3.4,
        1.6,
      ]);
      map.setPaintProperty("risk-zones-line", "line-color", [
        "case",
        ["==", ["get", "zone_id"], focusZoneId ?? ""],
        "#0284c7",
        [
          "match",
          ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
          "very_high",
          "#b91c1c",
          "high",
          "#c2411c",
          "medium",
          "#d97706",
          "low",
          "#4d7c0f",
          "#1d4ed8",
        ],
      ]);
    }

    if (focusZoneId) {
      const feat = cityConfig.risk_zones.features.find(
        (f) => f.properties?.zone_id === focusZoneId
      );
      if (feat) {
        const bounds = computeFeatureBounds(feat);
        if (bounds) {
          map.fitBounds(bounds, {
            padding: { top: 80, bottom: 90, left: 400, right: 250 },
            maxZoom: 12.8,
            duration: 650,
          });
        }
      }
    }
  }, [focusZoneId, cityConfig]);

  // Explicit view reset signal
  useEffect(() => {
    const map = mapRef.current;
    if (!map || resetViewSignal === 0) return;
    map.flyTo({
      center: cityConfig.profile.map.center,
      zoom: cityConfig.profile.map.zoom,
      duration: 550,
    });
  }, [resetViewSignal, cityConfig]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickingMode ? "crosshair" : "";
  }, [pickingMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const poi of pois) {
      const el = document.createElement("button");
      el.type = "button";
      el.title = poi.title;
      const isSelected = poi.id === selectedPoiId;
      const bg = STATUS_COLORS[poi.status] || "#475569";
      el.style.width = isSelected ? "26px" : "20px";
      el.style.height = isSelected ? "26px" : "20px";
      el.style.borderRadius = "9999px";
      el.style.backgroundColor = bg;
      el.style.border = isSelected ? "3px solid #0f172a" : "2.5px solid #ffffff";
      el.style.boxShadow = isSelected
        ? "0 0 0 5px rgba(2, 132, 199, 0.35), 0 4px 12px rgba(0,0,0,0.4)"
        : "0 2px 8px rgba(0, 0, 0, 0.45)";
      el.style.cursor = "pointer";
      el.style.transition = "transform 140ms ease, box-shadow 140ms ease";

      el.addEventListener("click", (ev) => {
        if (pickingModeRef.current) return;
        ev.stopPropagation();
        onSelectPoi(poi);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([poi.longitude, poi.latitude])
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [pois, selectedPoiId, onSelectPoi]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pickMarkerRef.current) {
      pickMarkerRef.current.remove();
      pickMarkerRef.current = null;
    }
    if (pickedCoords) {
      const el = document.createElement("div");
      el.style.width = "22px";
      el.style.height = "22px";
      el.style.borderRadius = "9999px";
      el.style.backgroundColor = "#0284c7";
      el.style.border = "3px solid #ffffff";
      el.style.boxShadow = "0 0 0 6px rgba(2, 132, 199, 0.35)";
      pickMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([pickedCoords.lng, pickedCoords.lat])
        .addTo(map);
    }
  }, [pickedCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPoiId) return;
    const found = pois.find((p) => p.id === selectedPoiId);
    if (found) {
      map.easeTo({
        center: [found.longitude, found.latitude],
        duration: 450,
      });
    }
  }, [selectedPoiId, pois]);

  return (
    <div data-map-theme={basemapTheme} className="h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
