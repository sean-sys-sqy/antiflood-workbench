# Antiflood Workbench — Design System Specification (`DESIGN.md`)

This document codifies the finalized **Dark Maritime Geospatial Command** visual system for `antiflood-workbench`, unifying the Impact-Based Forecasting (**IbF**), Visualizing Risk (**VisRisk**), and **BIPAD Portal** patterns into a cohesive, city-agnostic disaster operations workspace.

---

## 1. Visual Tokens & Palette (`apps/web/src/app/globals.css`)

| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `--bg-canvas` | `#091423` | Full-bleed viewport & Settings backdrop |
| Navigation Rail / Header | `--surface-rail` | `#0d1b2d` | Top command bar (`h-12`) & right-edge vertical module rail (`w-[68px]`) |
| Floating Glass HUD | `--surface-glass` | `rgba(13, 27, 45, 0.88)` + `blur(12px)` | Floating map panels, drawers, timeline scrubber |
| Elevated Input Surface | `--surface-input` | `#0b1727` | Form inputs, selects, modals |
| Hairline Border | `--border-subtle` | `rgba(148, 163, 184, 0.22)` | Panel edges & dividers |
| Active Cyan Accent | `--accent-cyan` / `--accent-cyan-bright` | `#56b4d3` / `#67e8f9` | Active rail tab, selected forecast day focus, VisRisk bars, primary CTAs |
| Flood Risk Tier 5 (Very High) | `--risk-very-high` | `#b91c1c` (white text) | Risk score `6.5–10`, `> 80 cm` depth, severe ponding |
| Flood Risk Tier 4 (High) | `--risk-high` | `#c2411c` (white text) | Risk score `5.0–6.4`, `40–80 cm` depth |
| Flood Risk Tier 3 (Medium) | `--risk-medium` | `#e5a93c` (`#0f172a` dark text) | Risk score `3.5–4.9`, `15–40 cm` depth |
| Flood Risk Tier 2 (Low) | `--risk-low` | `#7fb65a` (`#0f172a` dark text) | Risk score `2.0–3.4`, `< 15 cm` depth |
| Flood Risk Tier 1 (Very Low) | `--risk-very-low` | `#2563eb` (white text) | Risk score `0–1.9`, normal/resolved drainage |

---

## 2. Typography (`apps/web/src/app/layout.tsx`)

* **Editorial Display Serif (`--font-serif`)**: `Newsreader` — reserved for high-hierarchy VisRisk titles (`Flood Hazard in <City>`).
* **Primary UI Sans (`--font-sans`)**: `IBM Plex Sans` — crisp multi-column legibility across HUD panels and forms (`tabular-nums` enforced on all KPIs, household counts, and rainfall metrics).
* **Telemetry Mono (`--font-mono`)**: `IBM Plex Mono` — coordinates, hydrological TWI scores, precipitation (`mm/h`), priority badges (`P94`), and API endpoints.

---

## 3. Spatial HUD Architecture

1. **Compact Top Command Bar (`48px`)**: City + hydrological station identity, async non-blocking Open-Meteo rainfall pill, Dark/Light basemap toggle, `EN / 中文` switcher, and single `+ Report Flood` primary CTA.
2. **Right-Edge Vertical Module Rail (`68px`)**: Instant switching between **IbF** (Impact Forecasting), **Incidents** (BIPAD Feed + AI Triage Governance), **VisRisk** (Return-Period & Basin Storytelling), and **Settings** (AI Gateway + Language + City Profile).
3. **Full-Bleed Interactive Map (`MapLibre GL JS`)**:
   * Dark basemap (`Esri World_Dark_Gray_Base` + `Reference`) with light fallback (`Esri World_Street_Map`).
   * Organic multi-vertex risk-basin polygons + deterministic interior spatial density points + dynamic opacity (`0–100%`) and return-period emphasis.
4. **Accessibility & Mobile Guardrails**:
   * Minimum readable font size `11px` across map attributions, badges, and micro-labels.
   * Inputs & selects use `16px` (`text-base`) on `<768px` mobile viewports to prevent iOS Safari auto-zoom.
   * Settings overlay isolates underlying map zoom controls (`z-40` + solid/blurred backdrop).
