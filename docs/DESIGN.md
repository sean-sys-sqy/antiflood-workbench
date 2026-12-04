# Antiflood Workbench — Design System Specification (`DESIGN.md`)

This document codifies the `v0.2.0` multi-tier visual system for `antiflood-workbench`, combining a **3-Tier Role Entry Gate**, **BIPAD Portal** operational triage, **Teal Field Operations**, **Sky-Blue Citizen Civic Map**, **Per-Tier Unified Analytical Modules** (`IbF` & `VisRisk`), and real-time closed-loop collaboration (`SSE`, SOS fast-track, offline queue, Hard vs Advisory signals).

---

## 1. Visual Tokens & Per-Tier Unified Themes (`apps/web/src/app/globals.css`)

| Tier | Unified Palette (All Modules) | Key UI Components | Permission & Role Differentiation |
| :--- | :--- | :--- | :--- |
| **Layer 1 · Citizen Companion** | `#0369a1` Sky Blue / Light OpenFreeMap `liberty` vector map | Top status pill (`Live Sync` SSE indicator & `Offline Queue (N)` flush pill), live **Bilingual Announcement & Broadcast Banner**, bottom floating Civic Dock (`+ Report Flooding` with Standard vs. `SOS Emergency Rescue` dual track & client photo compression, `Active Floods`, `Notices`, `Hotlines`), Citizen detail card with body-height depth guidance & mutual-exclusion corroboration | Sees only public POIs (`verified`, `responding`, `resolved`) and live advisories; SOS phone numbers stripped (`sos_contact_masked: null`) |
| **Layer 2 · Field Collaborator** | `#0c4a6e` Deep Cobalt / `#0e7490` Field Teal across **both** Workspace and `IbF` | Top Field Ops bar with segmented **Field Verifier / Rescue Unit** switch & `Live Sync` SSE indicator, dedicated **Bottom Work-Order Partition** (`FieldWorkOrderDock.tsx`), Light Teal `IbF`, white right rail (`#0e7490` active) | **Field Verifier**: AI pre-screening buckets + `Regional Broadcast` tab + auto-broadcast on verify + `×N reports` & `SOS` badges.<br>**Rescue Unit**: `Rescue Dispatches` (SOS pinned P100 first, masked phone, optimistic lock + `Release to Pool`), `High-Risk Basins`, and `Resident Advisories` broadcast (`POST /api/advisories`). |
| **Layer 3 · Governance Command** | `#164e87` BIPAD Navy / `#c82333` (`#d93848`) Crimson + `#f3f4f6` surfaces & `#ffffff` cards across **all 5** modules (`Incident`, `Alerts`, `IbF`, `VisRisk`, `Settings`) | Split BIPAD left drawer (`Incident` with **Hard Evidence Signals** vs. **Advisory Signals** split), Bilingual **AI Announcement Publishing Studio** (`Alerts`), Light Navy/Crimson `IbF`, `VisRisk`, `Settings`, white right rail (`#c82333` active) | Full triage governance (with `409 Conflict` version-lock guard), AI bilingual announcement drafting, analytical dashboards, AI provider gateway switching, demo sandbox reset |

### Shared Flood Risk Tokens

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Flood Risk Tier 5 (Very High) | `--risk-very-high` | `#b91c1c` (`#ffffff` text) | Risk score `6.5–10`, `> 80 cm` depth, severe ponding |
| Flood Risk Tier 4 (High) | `--risk-high` | `#c2411c` (`#ffffff` text) | Risk score `5.0–6.4`, `40–80 cm` depth |
| Flood Risk Tier 3 (Medium) | `--risk-medium` | `#e5a93c` (`#0f172a` dark text) | Risk score `3.5–4.9`, `15–40 cm` depth |
| Flood Risk Tier 2 (Low) | `--risk-low` | `#7fb65a` (`#0f172a` dark text) | Risk score `2.0–3.4`, `< 15 cm` depth |
| Flood Risk Tier 1 (Very Low) | `--risk-very-low` | `#2563eb` (`#ffffff` text) | Risk score `0–1.9`, normal/resolved drainage |

---

## 2. Typography (`apps/web/src/app/layout.tsx`)

* **Editorial Display Serif (`--font-serif`)**: `Newsreader` — `RoleGate` hero title and `VisRisk` `Flood Hazard in <City>`.
* **Primary UI Sans (`--font-sans`)**: `IBM Plex Sans` — multi-column HUDs, BIPAD incident cards, and bottom work-order dock (`tabular-nums` on KPIs, credibility scores, household counts, and rainfall metrics).
* **Telemetry Mono (`--font-mono`)**: `IBM Plex Mono` — coordinates, priority badges (`P96`), TWI scores, water depth (`cm`), precipitation (`mm/h`), and AI endpoints.

---

## 3. Spatial, Map Rendering & Navigation Architecture

1. **Zero-Lag Native WebGL POI Rendering (`apps/web/src/components/FloodMap.tsx`)**:
   * All incident pins (`pois-source` -> `pois-selected-halo` + `pois-circle`) and report-picking markers (`pick-point-source` -> `pick-point-halo` + `pick-point-circle`) render as native MapLibre GL WebGL `circle` layers — **zero DOM `Marker` nodes and zero CSS `transform` lag** during pan/drag/zoom gestures.
   * Camera auto-centering (`easeTo`) triggers only when `selectedPoiId` changes to a distinct POI (`lastFlownPoiIdRef`), preventing background polling from interrupting user panning.
2. **Crisp OpenFreeMap WebGL Vector Basemaps (Zero API Key)**:
   * Light vector style (`https://tiles.openfreemap.org/styles/liberty`, `maxZoom: 19`) serves as the consistent baseline across every tier and analytical view (`Incident`, `IbF`, `VisRisk`), with optional manual Dark Map toggle (`https://tiles.openfreemap.org/styles/fiord`).
   * `ResizeObserver` triggers immediate `map.resize()` whenever drawers or bottom docks open/close, and `map.setStyle(..., { diff: false })` cleanly re-attaches flood & POI layers inside `style.load`.
3. **Mandatory Role Gate + Always-Visible Switch Role (`apps/web/src/components/RoleGate.tsx`)**:
   * Entry requires choosing Citizen, Field Collaborator, or Governance Command.
   * Top-right **`Switch Role / 切换身份`** and **`EN / 中文`** controls remain persistently visible across **every** tier and module (plus desktop right-rail quick switch), ensuring one-click identity switching at any point.
4. **v0.2.1 Earth Intelligence, Privacy & Geo-Fence**:
   * **Earth layers (city-profile driven)**: `communities.geojson` (residential polygons with households, population, elderly ratio, basement garages, HAND, TWI, imperviousness) and `population-grid.geojson` live under `config/city-profiles/<city>/`; `GET /api/earth/impact` computes per-community risk from terrain, return period, live rainfall and active POIs. Governance can import/reset municipal community GeoJSON at runtime (`data/earth_overrides/`, git-ignored via `data/`).
   * **Privacy**: uploaded photos are re-encoded without EXIF/GPS and faces/plates candidates are blurred (toggle in Settings); evidence card shows a `Privacy Protected` badge.
   * **Geo-fence**: Field Verifier / Rescue Unit reviews carry `actor_zone_id`; out-of-basin actions return `403` (Command Admin bypasses).
5. **v0.2.0 Closed-Loop Hardening & Real-Time Collaboration**:
   * **Spatial-Temporal Clustering (100m / 2h)**: Nearby standard reports merge into existing active parent `HazardPOI` (`report_count` + child `CitizenReport` rows) with immediate priority escalation.
   * **Dual-Track SOS Fast-Track & PII Lifecycle**: `sos_emergency` reports receive priority `P100` (`sla_escalated=true`), phone masking (`138****5678`) in dispatch views, strict suppression from `view=citizen`, automatic field broadcast, and automatic raw-PII wipe on resolution.
   * **Concurrency, Quorum & Rate Guardrails**: Optimistic locking (`expected_version` -> `409 Conflict`), rescue `Release to Pool`, receded quorum auto-resolution (`receded_count >= 3` & `> confirm_count`, guarded against active `responding` crews), and device sliding-window rate limits (`12 / 600s`).
   * **Live SSE & Weak-Network Resilience**: `/api/events` SSE (`EventSource`) syncs updates across all three tiers (`Live Sync`), paired with client-side photo compression (`compressImageForUpload`, max `1280px`) and `localStorage` `offlineQueue` auto-flush on reconnect.
6. **Risk Data Baseline Notice**:
   * Live GEE export is optional (`services/gee-worker/export_risk_zones.py --mode live --project-id <id>`); without it the app uses cached Hydro-DEM / WorldPop-derived layers shipped in each city profile.
