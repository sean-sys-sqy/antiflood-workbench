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
  showRiskZones: boolean;
  pickingMode: boolean;
  pickedCoords: { lat: number; lng: number } | null;
  onPickCoords: (coords: { lat: number; lng: number }) => void;
}

const STATUS_COLORS: Record<string, string> = {
  pending_review: "#f59e0b",
  verified: "#dc2626",
  responding: "#2563eb",
  resolved: "#16a34a",
  rejected: "#64748b",
};

export function FloodMap({
  cityConfig,
  pois,
  selectedPoiId,
  onSelectPoi,
  showRiskZones,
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
    const style: maplibregl.StyleSpecification = {
      version: 8,
      sources: {
        basemap: {
          type: "raster",
          tiles: profile.map.basemap_tiles,
          tileSize: 256,
          attribution: profile.map.attribution,
        },
      },
      layers: [
        {
          id: "basemap-layer",
          type: "raster",
          source: "basemap",
        },
      ],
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
      map.addLayer({
        id: "risk-zones-fill",
        type: "fill",
        source: "risk-zones",
        paint: {
          "fill-color": [
            "match",
            ["get", "risk_level"],
            "high",
            "#ef4444",
            "medium",
            "#f59e0b",
            "#3b82f6",
          ],
          "fill-opacity": 0.22,
        },
      });
      map.addLayer({
        id: "risk-zones-line",
        type: "line",
        source: "risk-zones",
        paint: {
          "line-color": [
            "match",
            ["get", "risk_level"],
            "high",
            "#b91c1c",
            "medium",
            "#d97706",
            "#1d4ed8",
          ],
          "line-width": 2,
          "line-dasharray": [2, 2],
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
            `<div style="font-size:12px;line-height:1.4"><strong>${name}</strong><br/>TWI: ${props.twi_score ?? "-"} | +${props.priority_boost ?? 0}</div>`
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickingMode ? "crosshair" : "";
  }, [pickingMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    const visibility = showRiskZones ? "visible" : "none";
    if (map.getLayer("risk-zones-fill")) {
      map.setLayoutProperty("risk-zones-fill", "visibility", visibility);
    }
    if (map.getLayer("risk-zones-line")) {
      map.setLayoutProperty("risk-zones-line", "visibility", visibility);
    }
  }, [showRiskZones]);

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
        ? "0 0 0 4px rgba(15, 23, 42, 0.25)"
        : "0 2px 6px rgba(15, 23, 42, 0.35)";
      el.style.cursor = "pointer";
      el.style.transition = "transform 120ms ease";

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
      el.style.width = "24px";
      el.style.height = "24px";
      el.style.borderRadius = "9999px";
      el.style.backgroundColor = "#0284c7";
      el.style.border = "3px solid #ffffff";
      el.style.boxShadow = "0 0 0 6px rgba(2, 132, 199, 0.3)";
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

  return <div ref={containerRef} className="h-full w-full rounded-xl" />;
}
