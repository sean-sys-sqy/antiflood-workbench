# Antiflood Workbench — Design System Specification (`DESIGN.md`)

This document codifies the `v0.1.2` multi-tier visual system for `antiflood-workbench`, combining a **3-Tier Role Entry Gate**, **BIPAD Portal** light operational triage, **Teal Field Operations**, **Sky-Blue Citizen Civic Map**, and **Dark Maritime IbF × VisRisk** analytics in a city-agnostic disaster workspace.

---

## 1. Visual Tokens & Tier Palettes (`apps/web/src/app/globals.css`)

### Layer Entry & Tier Differentiated Themes

| Tier | Primary Palette | Key UI Components | Permission & View Scope |
| :--- | :--- | :--- | :--- |
| **Layer 1 · Citizen Companion** | `#0369a1` Sky Blue / `#ffffff` Pure Map Canvas | Floating top status pill, bottom floating Civic Dock (`+ Report Flooding`, `Active Floods`, `Hotlines`), Citizen safety detail card | Sees only public POIs (`verified`, `responding`, `resolved`); zero operator/AI/settings controls |
| **Layer 2 · Field Collaborator** | `#0c4a6e` Deep Cobalt / `#0e7490` Field Teal (`#083344` role select) | Split Field Ops left drawer, `VERIFY / DISPATCH` actions, AI forensics & triage inspection, read-only `IbF` tab | `Field Verifier` / `Rescue Unit` selector; no Governance Settings or AI Gateway admin |
| **Layer 3 · Governance Command** | `#164e87` Navy / `#d93848` (`#c82333` active rail) Crimson BIPAD Portal + `#091423` Dark Maritime IbF/VisRisk | Split BIPAD Portal (`Incident` light mode), top-center white map utility toolbar, solid crimson right rail (`Incident`, `IbF`, `VisRisk`, `Settings`) | Full incident command, 7-day `IbF` impact forecast, `VisRisk` return-period charts, and AI Gateway Settings |

### Dark Analytical & Flood Risk Tokens

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Dark Canvas | `--bg-canvas` | `#091423` | Viewport backdrop in `IbF`, `VisRisk`, and `Settings` |
| Rail / Command Bar | `--surface-rail` | `#0d1b2d` | Top analytical bar (`h-12`) & dark right module rail (`w-[68px]`) |
| Floating Glass HUD | `--surface-glass` | `rgba(13, 27, 45, 0.88)` + `blur(12px)` | Translucent `IbF` / `VisRisk` panels, drawers, and forecast scrubber |
| Light BIPAD Drawer | `--bipad-drawer` | `#f3f4f6` | Incident drawer background hosting crisp white incident cards |
| Elevated Input Surface | `--surface-input` | `#0b1727` | Dark mode form inputs and AI Gateway fields |
| Hairline Border | `--border-subtle` | `rgba(148, 163, 184, 0.22)` | Panel edges & dividers |
| Active Cyan Accent | `--accent-cyan` / `--accent-cyan-bright` | `#56b4d3` / `#67e8f9` | Active forecast day focus, VisRisk bars, dark HUD actions |
| Flood Risk Tier 5 (Very High) | `--risk-very-high` | `#b91c1c` (`#ffffff` text) | Risk score `6.5–10`, `> 80 cm` depth, severe ponding |
| Flood Risk Tier 4 (High) | `--risk-high` | `#c2411c` (`#ffffff` text) | Risk score `5.0–6.4`, `40–80 cm` depth |
| Flood Risk Tier 3 (Medium) | `--risk-medium` | `#e5a93c` (`#0f172a` dark text) | Risk score `3.5–4.9`, `15–40 cm` depth |
| Flood Risk Tier 2 (Low) | `--risk-low` | `#7fb65a` (`#0f172a` dark text) | Risk score `2.0–3.4`, `< 15 cm` depth |
| Flood Risk Tier 1 (Very Low) | `--risk-very-low` | `#2563eb` (`#ffffff` text) | Risk score `0–1.9`, normal/resolved drainage |

---

## 2. Typography (`apps/web/src/app/layout.tsx`)

* **Editorial Display Serif (`--font-serif`)**: `Newsreader` — reserved for high-hierarchy titles (`RoleGate` heading and `VisRisk` `Flood Hazard in <City>`).
* **Primary UI Sans (`--font-sans`)**: `IBM Plex Sans` — crisp multi-column legibility across BIPAD cards, HUD panels, and forms (`tabular-nums` enforced on KPI counters, household counts, and rainfall metrics).
* **Telemetry Mono (`--font-mono`)**: `IBM Plex Mono` — coordinates, hydrological TWI scores, water depth (`cm`), precipitation (`mm/h`), priority badges (`P94`), and AI endpoints.

---

## 3. Spatial & Basemap Architecture

1. **Mandatory 3-Tier Role Entry Gate (`apps/web/src/components/RoleGate.tsx`)**:
   * Users choose **Citizen Companion**, **Field Collaborator**, or **Governance Command** before entering the workspace, with instant `Switch Role` and `EN / 中文` switching in every view.
2. **Crisp WebGL Vector Basemaps (`OpenFreeMap`, zero API key)**:
   * **Light Vector Style** (Citizen Map, Field Ops, Governance BIPAD Incidents): `https://tiles.openfreemap.org/styles/liberty` (`maxZoom: 19`).
   * **Dark Vector Style** (IbF, VisRisk, and optional Dark Map toggle): `https://tiles.openfreemap.org/styles/fiord` (`maxZoom: 19`).
   * Dynamic light/dark swaps pass `{ diff: false }` to `map.setStyle(...)`, trigger `ResizeObserver` `map.resize()` on drawer transitions, and re-attach `risk-zones-fill`, `risk-zones-line`, and `risk-grid-dots` inside `style.load`.
   * Esri raster tiles remain configured only as an automatic fallback when custom vector style URLs are omitted in `city-config.yaml`.
3. **v0.3 Risk Data Baseline Notice**:
   * The `v0.1` demo baseline uses cached risk-zone polygons and live Open-Meteo rainfall. Full Google Earth Engine (GEE) terrain/water layers, gridded population rasters (WorldPop/GHSL), and community/residential polygon features (`小区面要素`) are documented and scheduled for `v0.3`.
4. **Accessibility & Mobile Guardrails**:
   * Contrast `>= 4.5:1` across solid active rail tabs (`#c82333`, `#0e7490`), `#083344` Field selector, and `#b91c1c` action links on white.
   * Minimum readable font size `11px` across labels and badges; `<select>` and form inputs maintain `16px` (`text-base`) on `<768px` mobile viewports to prevent iOS Safari zoom.
   * Settings overlay isolates underlying map zoom controls (`z-40` + solid/blurred backdrop).
