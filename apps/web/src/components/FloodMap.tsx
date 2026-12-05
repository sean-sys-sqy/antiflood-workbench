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
  userLocation?: { lat: number; lng: number } | null;
  onPickCoords: (coords: { lat: number; lng: number }) => void;
  isCitizen?: boolean;
  communitiesGeoJson?: GeoJSON.FeatureCollection | null;
  populationGridGeoJson?: GeoJSON.FeatureCollection | null;
  showCommunities?: boolean;
  showPopGrid?: boolean;
  onSelectCommunity?: (communityId: string) => void;
}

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

function buildPoiGeoJson(
  pois: HazardPOI[],
  selectedPoiId: string | null
): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: pois.map((poi) => ({
      type: "Feature",
      properties: {
        id: poi.id,
        status: poi.status,
        title: poi.title,
        title_zh: poi.title_zh ?? "",
        depth_cm: poi.verification?.estimated_depth_cm ?? poi.reported_depth_cm,
        priority_score: poi.priority_score,
        selected: poi.id === selectedPoiId,
      },
      geometry: {
        type: "Point",
        coordinates: [poi.longitude, poi.latitude],
      },
    })),
  };
}

function buildPickGeoJson(
  coords: { lat: number; lng: number } | null
): GeoJSON.FeatureCollection {
  if (!coords) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Point",
          coordinates: [coords.lng, coords.lat],
        },
      },
    ],
  };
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
    {
      id: "canvas-fallback-bg",
      type: "background",
      paint: {
        "background-color": theme === "dark" ? "#0f172a" : "#f1f5f9",
      },
    },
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
  userLocation = null,
  onPickCoords,
  isCitizen = false,
  communitiesGeoJson = null,
  populationGridGeoJson = null,
  showCommunities = false,
  showPopGrid = false,
  onSelectCommunity,
}: FloodMapProps) {
  const { lang } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const currentThemeRef = useRef<"dark" | "light">(basemapTheme);
  const styleReadyRef = useRef(false);
  const basemapFallbackRef = useRef(false);
  const lastFlownPoiIdRef = useRef<string | null>(null);

  const poisRef = useRef(pois);
  poisRef.current = pois;
  const selectedPoiIdRef = useRef(selectedPoiId);
  selectedPoiIdRef.current = selectedPoiId;
  const pickedCoordsRef = useRef(pickedCoords);
  pickedCoordsRef.current = pickedCoords;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
  const onSelectPoiRef = useRef(onSelectPoi);
  onSelectPoiRef.current = onSelectPoi;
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
  const isCitizenRef = useRef(isCitizen);
  isCitizenRef.current = isCitizen;
  const communitiesRef = useRef(communitiesGeoJson);
  communitiesRef.current = communitiesGeoJson;
  const popGridRef = useRef(populationGridGeoJson);
  popGridRef.current = populationGridGeoJson;
  const showCommRef = useRef(showCommunities);
  showCommRef.current = showCommunities;
  const showPopRef = useRef(showPopGrid);
  showPopRef.current = showPopGrid;
  const onSelectCommunityRef = useRef(onSelectCommunity);
  onSelectCommunityRef.current = onSelectCommunity;

  const attachFloodLayers = useCallback(
    (map: maplibregl.Map) => {
      const { risk_zones } = cityConfig;

      const layersToRemove = [
        "user-location-circle",
        "user-location-halo",
        "pick-point-circle",
        "pick-point-halo",
        "pois-circle",
        "pois-selected-halo",
        "communities-outline",
        "communities-fill",
        "pop-grid-fill",
        "risk-grid-dots",
        "risk-zones-line",
        "risk-zones-fill",
      ];
      for (const layerId of layersToRemove) {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
      }
      const sourcesToRemove = [
        "user-location-source",
        "pick-point-source",
        "pois-source",
        "communities-source",
        "pop-grid-source",
        "risk-grid-points",
        "risk-zones",
      ];
      for (const sourceId of sourcesToRemove) {
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      }

      map.addSource("risk-zones", {
        type: "geojson",
        data: risk_zones,
      });
      map.addSource("risk-grid-points", {
        type: "geojson",
        data: buildBasinDensityPoints(risk_zones),
      });
      map.addSource("pois-source", {
        type: "geojson",
        data: buildPoiGeoJson(poisRef.current, selectedPoiIdRef.current),
      });
      map.addSource("pick-point-source", {
        type: "geojson",
        data: buildPickGeoJson(pickedCoordsRef.current),
      });
      map.addSource("user-location-source", {
        type: "geojson",
        data: buildPickGeoJson(userLocationRef.current),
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

      // Earth Intelligence layers (population grid + residential communities), beneath POI pins
      const emptyFc: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
      map.addSource("pop-grid-source", {
        type: "geojson",
        data: popGridRef.current ?? emptyFc,
      });
      map.addSource("communities-source", {
        type: "geojson",
        data: communitiesRef.current ?? emptyFc,
      });
      map.addLayer({
        id: "pop-grid-fill",
        type: "fill",
        source: "pop-grid-source",
        layout: { visibility: showPopRef.current ? "visible" : "none" },
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "pop_count"], 0],
            0,
            "#e0f2fe",
            2500,
            "#7dd3fc",
            6000,
            "#0369a1",
          ],
          "fill-opacity": 0.42,
          "fill-outline-color": "#0c4a6e",
        },
      });
      map.addLayer({
        id: "communities-fill",
        type: "fill",
        source: "communities-source",
        layout: { visibility: showCommRef.current ? "visible" : "none" },
        paint: {
          "fill-color": [
            "match",
            ["get", "risk_tier"],
            "very_high",
            "#b91c1c",
            "high",
            "#ea580c",
            "medium",
            "#eab308",
            "low",
            "#65a30d",
            "#2563eb",
          ],
          "fill-opacity": 0.55,
        },
      });
      map.addLayer({
        id: "communities-outline",
        type: "line",
        source: "communities-source",
        layout: { visibility: showCommRef.current ? "visible" : "none" },
        paint: { "line-color": "#0f172a", "line-width": 2 },
      });

      // Native WebGL POI layers — locked in WebGL coordinates with zero pan lag or drag transition
      map.addLayer({
        id: "pois-selected-halo",
        type: "circle",
        source: "pois-source",
        filter: ["==", ["get", "selected"], true],
        paint: {
          "circle-radius": 18,
          "circle-color": "#0284c7",
          "circle-opacity": 0.28,
        },
      });

      map.addLayer({
        id: "pois-circle",
        type: "circle",
        source: "pois-source",
        paint: {
          "circle-radius": ["case", ["==", ["get", "selected"], true], 10, 7.5],
          "circle-color": [
            "match",
            ["get", "status"],
            "verified",
            "#dc2626",
            "pending_review",
            "#e5a93c",
            "responding",
            "#0284c7",
            "resolved",
            "#16a34a",
            "#64748b",
          ],
          "circle-stroke-width": ["case", ["==", ["get", "selected"], true], 3, 2.2],
          "circle-stroke-color": [
            "case",
            ["==", ["get", "selected"], true],
            "#0f172a",
            "#ffffff",
          ],
        },
      });

      map.addLayer({
        id: "pick-point-halo",
        type: "circle",
        source: "pick-point-source",
        paint: {
          "circle-radius": 16,
          "circle-color": "#0284c7",
          "circle-opacity": 0.28,
        },
      });

      map.addLayer({
        id: "pick-point-circle",
        type: "circle",
        source: "pick-point-source",
        paint: {
          "circle-radius": 8,
          "circle-color": "#0284c7",
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "user-location-halo",
        type: "circle",
        source: "user-location-source",
        paint: {
          "circle-radius": 18,
          "circle-color": "#0369a1",
          "circle-opacity": 0.25,
        },
      });

      map.addLayer({
        id: "user-location-circle",
        type: "circle",
        source: "user-location-source",
        paint: {
          "circle-radius": 7.5,
          "circle-color": "#0369a1",
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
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

    const triggerBasemapFallback = () => {
      if (basemapFallbackRef.current) return;
      basemapFallbackRef.current = true;
      styleReadyRef.current = false;
      try {
        map.setStyle(buildRasterFallbackStyle(cityConfig, currentThemeRef.current), {
          diff: false,
        });
      } catch {
        // Ignore if map already unmounted
      }
    };

    const styleTimeoutId = window.setTimeout(() => {
      if (!styleReadyRef.current) {
        triggerBasemapFallback();
      }
    }, 3500);

    map.on("error", (ev) => {
      if (!styleReadyRef.current) {
        triggerBasemapFallback();
        return;
      }
      const errUrl = String((ev?.error as { url?: string } | undefined)?.url || ev?.error?.message || "");
      if (errUrl.includes("openfreemap") || errUrl.includes("styles/")) {
        triggerBasemapFallback();
      }
    });

    map.on("mousemove", "pois-circle", (e) => {
      if (pickingModeRef.current) return;
      const feat = e.features?.[0];
      if (!feat || !popupRef.current) return;
      map.getCanvas().style.cursor = "pointer";
      const props = feat.properties || {};
      const depthWord = langRef.current === "zh" ? "水深" : "Depth";
      const displayTitle =
        langRef.current === "zh"
          ? props.title_zh || props.title || ""
          : props.title || "";
      const detail = isCitizenRef.current
        ? `${depthWord}: ${props.depth_cm ?? "-"} cm`
        : `${depthWord}: ${props.depth_cm ?? "-"} cm · P${props.priority_score ?? "-"}`;
      popupRef.current
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:12px;line-height:1.4"><strong>${displayTitle}</strong><br/><span style="opacity:0.8">${detail}</span></div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", "pois-circle", () => {
      if (!pickingModeRef.current) {
        map.getCanvas().style.cursor = "";
      }
      popupRef.current?.remove();
    });

    map.on("mousemove", "communities-fill", (e) => {
      if (pickingModeRef.current) return;
      const poiHits = map.queryRenderedFeatures(e.point, { layers: ["pois-circle"] });
      if (poiHits.length > 0) return;
      const feat = e.features?.[0];
      if (!feat || !popupRef.current) return;
      map.getCanvas().style.cursor = "pointer";
      const props = feat.properties || {};
      const cname =
        langRef.current === "zh"
          ? props.name_zh || props.name_en
          : props.name_en || props.name_zh;
      const commSummary =
        langRef.current === "zh"
          ? `户数: ${props.households ?? "-"} · 高差 HAND: ${props.hand_m ?? "-"}m · 风险分: ${props.risk_score ?? "-"}`
          : `HH: ${props.households ?? "-"} · HAND: ${props.hand_m ?? "-"}m · Risk: ${props.risk_score ?? "-"}`;
      popupRef.current
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:12px;line-height:1.45"><strong>${cname ?? ""}</strong><br/><span style="opacity:0.8">${commSummary}</span></div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", "communities-fill", () => {
      if (!pickingModeRef.current) {
        map.getCanvas().style.cursor = "";
      }
      popupRef.current?.remove();
    });

    map.on("mousemove", "risk-zones-fill", (e) => {
      if (pickingModeRef.current) return;
      const hitLayers = [
        ...(map.getLayer("pois-circle") ? ["pois-circle"] : []),
        ...(map.getLayer("communities-fill") && showCommRef.current ? ["communities-fill"] : []),
      ];
      if (hitLayers.length > 0 && map.queryRenderedFeatures(e.point, { layers: hitLayers }).length > 0) {
        return;
      }
      const feat = e.features?.[0];
      if (!feat || !popupRef.current) return;
      const props = feat.properties || {};
      const name =
        langRef.current === "zh"
          ? props.name_zh || props.name_en
          : props.name_en || props.name_zh;
      const zoneSummary =
        langRef.current === "zh"
          ? `危险度: ${props.hazard_score ?? "-"} | 湿度 TWI: ${props.twi_score ?? "-"} | +${props.priority_boost ?? 0}`
          : `Hazard: ${props.hazard_score ?? "-"} | TWI: ${props.twi_score ?? "-"} | +${props.priority_boost ?? 0}`;
      popupRef.current
        .setLngLat(e.lngLat)
        .setHTML(
          `<div style="font-size:12px;line-height:1.45"><strong>${name}</strong><br/><span style="opacity:0.78">${zoneSummary}</span></div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", "risk-zones-fill", () => {
      popupRef.current?.remove();
    });

    map.on("click", (e) => {
      if (pickingModeRef.current) {
        onPickCoordsRef.current({
          lat: Number(e.lngLat.lat.toFixed(6)),
          lng: Number(e.lngLat.lng.toFixed(6)),
        });
        return;
      }
      const queryLayers = [
        ...(map.getLayer("pois-circle") ? ["pois-circle"] : []),
        ...(map.getLayer("communities-fill") && showCommRef.current
          ? ["communities-fill"]
          : []),
      ];
      if (queryLayers.length === 0) return;
      const hitBox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - 4, e.point.y - 4],
        [e.point.x + 4, e.point.y + 4],
      ];
      const hits = map.queryRenderedFeatures(hitBox, { layers: queryLayers });
      const top =
        hits.find((h) => h.layer.id === "pois-circle") ??
        hits.find((h) => h.layer.id === "communities-fill");
      if (!top) return;
      if (top.layer.id === "pois-circle") {
        const poiId = top.properties?.id ? String(top.properties.id) : null;
        if (!poiId) return;
        const matched = poisRef.current.find((p) => p.id === poiId);
        if (matched) onSelectPoiRef.current(matched);
      } else if (top.layer.id === "communities-fill") {
        const cid = top.properties?.community_id ? String(top.properties.community_id) : null;
        if (cid) onSelectCommunityRef.current?.(cid);
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    mapRef.current = map;
    return () => {
      window.clearTimeout(styleTimeoutId);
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
    basemapFallbackRef.current = false;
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
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource("pois-source") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(buildPoiGeoJson(pois, selectedPoiId));
    }
  }, [pois, selectedPoiId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
    const comm = map.getSource("communities-source") as maplibregl.GeoJSONSource | undefined;
    if (comm) comm.setData(communitiesGeoJson ?? empty);
    const grid = map.getSource("pop-grid-source") as maplibregl.GeoJSONSource | undefined;
    if (grid) grid.setData(populationGridGeoJson ?? empty);
  }, [communitiesGeoJson, populationGridGeoJson]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const commVis = showCommunities ? "visible" : "none";
    for (const id of ["communities-fill", "communities-outline"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", commVis);
    }
    if (map.getLayer("pop-grid-fill")) {
      map.setLayoutProperty("pop-grid-fill", "visibility", showPopGrid ? "visible" : "none");
    }
  }, [showCommunities, showPopGrid]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource("pick-point-source") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(buildPickGeoJson(pickedCoords));
    }
  }, [pickedCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource("user-location-source") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(buildPickGeoJson(userLocation));
    }
  }, [userLocation]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPoiId) return;
    if (lastFlownPoiIdRef.current === selectedPoiId) return;
    lastFlownPoiIdRef.current = selectedPoiId;
    const found = poisRef.current.find((p) => p.id === selectedPoiId);
    if (found) {
      map.easeTo({
        center: [found.longitude, found.latitude],
        duration: 450,
      });
    }
  }, [selectedPoiId]);

  return (
    <div data-map-theme={basemapTheme} className="h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
