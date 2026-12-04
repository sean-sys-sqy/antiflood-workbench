"use client";

import React, { useEffect, useRef } from "react";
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
  verified: "#c93338",
  responding: "#56b4d3",
  resolved: "#6da34d",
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

function computeFeatureBounds(feature: GeoJSON.Feature): [[number, number], [number, number]] | null {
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
  const mapLoadedRef = useRef(false);

  const pickingModeRef = useRef(pickingMode);
  pickingModeRef.current = pickingMode;
  const onPickCoordsRef = useRef(onPickCoords);
  onPickCoordsRef.current = onPickCoords;
  const langRef = useRef(lang);
  langRef.current = lang;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const { profile, risk_zones } = cityConfig;
    const lightTiles = profile.map.basemap_tiles;
    const darkTiles = profile.map.dark_basemap_tiles?.length
      ? profile.map.dark_basemap_tiles
      : lightTiles;
    const darkRefTiles = profile.map.dark_reference_tiles || [];

    const sources: maplibregl.StyleSpecification["sources"] = {
      "basemap-dark": {
        type: "raster",
        tiles: darkTiles,
        tileSize: 256,
        attribution: profile.map.attribution,
      },
      "basemap-light": {
        type: "raster",
        tiles: lightTiles,
        tileSize: 256,
        attribution: profile.map.attribution,
      },
    };
    const layers: maplibregl.StyleSpecification["layers"] = [
      {
        id: "basemap-dark-layer",
        type: "raster",
        source: "basemap-dark",
        layout: {
          visibility: basemapTheme === "dark" ? "visible" : "none",
        },
      },
      {
        id: "basemap-light-layer",
        type: "raster",
        source: "basemap-light",
        layout: {
          visibility: basemapTheme === "light" ? "visible" : "none",
        },
      },
    ];
    if (darkRefTiles.length > 0) {
      sources["basemap-dark-ref"] = {
        type: "raster",
        tiles: darkRefTiles,
        tileSize: 256,
      };
      layers.push({
        id: "basemap-dark-ref-layer",
        type: "raster",
        source: "basemap-dark-ref",
        layout: {
          visibility: basemapTheme === "dark" ? "visible" : "none",
        },
      });
    }

    const style: maplibregl.StyleSpecification = {
      version: 8,
      sources,
      layers,
    };

    const map = new maplibregl.Map({
      container: containerRef.current,
      style,
      center: profile.map.center,
      zoom: profile.map.zoom,
    });
    map.addControl(new maplibregl.NavigationControl(), "top-right");

    map.on("load", () => {
      mapLoadedRef.current = true;
      map.addSource("risk-zones", {
        type: "geojson",
        data: risk_zones,
      });
      map.addSource("risk-grid-points", {
        type: "geojson",
        data: buildBasinDensityPoints(risk_zones),
      });
      map.addLayer({
        id: "risk-zones-fill",
        type: "fill",
        source: "risk-zones",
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
          "fill-opacity": Math.min(0.88, Math.max(0, riskOpacity * 0.44 * returnPeriodScale)),
        },
      });
      map.addLayer({
        id: "risk-grid-dots",
        type: "circle",
        source: "risk-grid-points",
        paint: {
          "circle-radius": 3.5,
          "circle-color": [
            "match",
            ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
            "very_high",
            "#ef4444",
            "high",
            "#f97316",
            "medium",
            "#facc15",
            "low",
            "#84cc16",
            "#60a5fa",
          ],
          "circle-opacity": Math.min(0.85, Math.max(0.1, riskOpacity * 0.75)),
        },
      });
      map.addLayer({
        id: "risk-zones-line",
        type: "line",
        source: "risk-zones",
        paint: {
          "line-color": [
            "match",
            ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
            "very_high",
            "#fca5a5",
            "high",
            "#fdba74",
            "medium",
            "#fde68a",
            "low",
            "#bef264",
            "#93c5fd",
          ],
          "line-width": 1.6,
          "line-opacity": Math.min(1, Math.max(0.15, riskOpacity)),
        },
      });

      const popup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
      });

      map.on("mousemove", "risk-zones-fill", (e) => {
        if (pickingModeRef.current) return;
        const feat = e.features?.[0];
        if (!feat) return;
        map.getCanvas().style.cursor = "pointer";
        const props = feat.properties || {};
        const name =
          langRef.current === "zh"
            ? props.name_zh || props.name_en
            : props.name_en || props.name_zh;
        popup
          .setLngLat(e.lngLat)
          .setHTML(
            `<div style="font-size:12px;line-height:1.45"><strong>${name}</strong><br/><span style="color:#94a3b8">Hazard: ${props.hazard_score ?? "-"} | TWI: ${props.twi_score ?? "-"} | +${props.priority_boost ?? 0}</span></div>`
          )
          .addTo(map);
      });

      map.on("mouseleave", "risk-zones-fill", () => {
        if (!pickingModeRef.current) {
          map.getCanvas().style.cursor = "";
        }
        popup.remove();
      });
    });

    map.on("click", (e) => {
      if (pickingModeRef.current) {
        onPickCoordsRef.current({
          lat: Number(e.lngLat.lat.toFixed(6)),
          lng: Number(e.lngLat.lng.toFixed(6)),
        });
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      mapLoadedRef.current = false;
    };
  }, [cityConfig]);

  // Toggle dark/light basemap layers without resetting GeoJSON layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    if (map.getLayer("basemap-dark-layer")) {
      map.setLayoutProperty(
        "basemap-dark-layer",
        "visibility",
        basemapTheme === "dark" ? "visible" : "none"
      );
    }
    if (map.getLayer("basemap-dark-ref-layer")) {
      map.setLayoutProperty(
        "basemap-dark-ref-layer",
        "visibility",
        basemapTheme === "dark" ? "visible" : "none"
      );
    }
    if (map.getLayer("basemap-light-layer")) {
      map.setLayoutProperty(
        "basemap-light-layer",
        "visibility",
        basemapTheme === "light" ? "visible" : "none"
      );
    }
  }, [basemapTheme]);

  // Toggle risk zones visibility & dynamic opacity/return-period scale
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    const visibility = showRiskZones ? "visible" : "none";
    if (map.getLayer("risk-zones-fill")) {
      map.setLayoutProperty("risk-zones-fill", "visibility", visibility);
      const effectiveFill = Math.min(
        0.85,
        Math.max(0, riskOpacity * 0.48 * returnPeriodScale)
      );
      map.setPaintProperty("risk-zones-fill", "fill-opacity", effectiveFill);
    }
    if (map.getLayer("risk-zones-line")) {
      map.setLayoutProperty("risk-zones-line", "visibility", visibility);
      map.setPaintProperty(
        "risk-zones-line",
        "line-opacity",
        Math.min(1, Math.max(0.15, riskOpacity))
      );
    }
    if (map.getLayer("risk-grid-dots")) {
      map.setLayoutProperty("risk-grid-dots", "visibility", visibility);
      map.setPaintProperty(
        "risk-grid-dots",
        "circle-opacity",
        Math.min(0.85, Math.max(0.1, riskOpacity * 0.75))
      );
    }
  }, [showRiskZones, riskOpacity, returnPeriodScale]);

  // Highlight and fly to focused risk zone
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;

    if (map.getLayer("risk-zones-line")) {
      map.setPaintProperty("risk-zones-line", "line-width", [
        "case",
        ["==", ["get", "zone_id"], focusZoneId ?? ""],
        3.5,
        1.6,
      ]);
      map.setPaintProperty("risk-zones-line", "line-color", [
        "case",
        ["==", ["get", "zone_id"], focusZoneId ?? ""],
        "#67e8f9",
        [
          "match",
          ["coalesce", ["get", "risk_tier"], ["get", "risk_level"]],
          "very_high",
          "#fca5a5",
          "high",
          "#fdba74",
          "medium",
          "#fde68a",
          "low",
          "#bef264",
          "#93c5fd",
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
            maxZoom: 12.6,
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
      el.style.border = isSelected ? "3px solid #67e8f9" : "2px solid #ffffff";
      el.style.boxShadow = isSelected
        ? "0 0 0 6px rgba(103, 232, 249, 0.35), 0 4px 12px rgba(0,0,0,0.5)"
        : "0 2px 8px rgba(0, 0, 0, 0.55)";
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
      el.style.backgroundColor = "#56b4d3";
      el.style.border = "3px solid #ffffff";
      el.style.boxShadow = "0 0 0 6px rgba(86, 180, 211, 0.35)";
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

  return <div ref={containerRef} className="h-full w-full" />;
}
