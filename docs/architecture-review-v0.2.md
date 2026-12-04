# Architecture Review & v0.2+ Closed-Loop Hardening Backlog

This document preserves the architectural review findings, edge cases, and closed-loop improvements identified from [`docs/blueprint.md`](./blueprint.md). Per project scoping, **v0.1** focuses on delivering a clean, end-to-end demonstrable MVP, while the items below are saved as the concrete blueprint for **v0.2** and **v0.3**.

---

## 1. Business Workflow & State Machine Hardening

### 1.1 Decouple `flood_incidents` from `citizen_reports` (Spatial-Temporal Clustering)
- **Gap**: During heavy rain, 20 citizens may photograph the same flooded intersection within 10 minutes. Generating 20 independent `hazard_pois` overwhelms moderators and splits corroboration counts.
- **v0.2 Design**:
  - Introduce `flood_incidents` (map marker / aggregated incident) with a `1:N` relationship to `citizen_reports` (individual submissions & evidence photos).
  - Run a PostGIS spatial-temporal window check (e.g., within `100m` and `2h`) upon submission to automatically cluster duplicate reports under an existing incident and boost confidence.

### 1.2 Separate Standard Flood Reports vs. SOS Fast-Track & Offline Moderator SLA
- **Gap**: Requiring every submission to wait for field/admin review delays life-critical SOS cases (e.g., trapped occupants) if local moderators are offline at night.
- **v0.2 Design**:
  - Split submissions into `standard_flood` and `sos_emergency` tracks.
  - SOS submissions bypass standard review queues to trigger immediate high-priority alerts for online rescue teams and admins (while keeping reporter PII hidden from the public map).
  - Add an **SLA escalation timer**: unreviewed high-risk items exceeding `N` minutes (e.g., 10 min) automatically escalate to city-level admins or adjacent standby districts.

### 1.3 Receded Quorum, Time-Decay (`stale`), Dispatch Concurrency, and Safe Rollback
- **Gap**: A single citizen clicking "Receded" can prematurely clear an active hazard; inactive points stay green/red forever after rain stops; concurrent rescue claims lack locking; rolling back a rogue moderator could hide an incident that a rescue team is already driving toward.
- **v0.2 Design**:
  - **Clearance Policy**: Require multi-citizen receded quorum (`>= 3` distinct devices) OR verifier confirmation, plus post-rain TTL decay (`active` -> `stale` -> `archived`).
  - **Dispatch Concurrency**: Optimistic locking (`version` column) on `dispatch:claim`, plus `unclaim` (release back to pool) and `request_backup` (multi-team co-assignment).
  - **Rollback Guard**: Batch rollback of a suspended verifier's approvals must skip/flag any incident currently in `responding` status so active rescue dispatches are never orphaned silently.

---

## 2. Weak-Network Citizen Experience & Notification Delivery

### 2.1 Zero-Friction Anonymous Onboarding
- **Gap**: Citizens in an active storm will not complete account registration or SMS OTP verification before snapping a photo.
- **v0.2 Design**: Issue an automatic local **Device Token** (stored in browser `localStorage`/IndexedDB) for anonymous submission tracking, corroboration rate-limiting, and optional phone contact attachment only for SOS requests.

### 2.2 Multi-Channel Notification Adapter (Beyond Web Push)
- **Gap**: iOS Safari requires manual "Add to Home Screen" for Web Push, and low-end Android devices in Global South regions frequently kill background PWA service workers.
- **v0.2 Design**: Build a pluggable `NotificationAdapter` interface in the backend with webhook connectors for **WhatsApp Business, Telegram Bot, SMS gateways, and community broadcast screens**, complementing Web Push.

### 2.3 Offline Basemap & Client-Side Image Compression
- **Gap**: Browser IndexedDB/Cache storage quotas vary widely and unresized smartphone photos (5–12 MB) stall weak-network queues.
- **v0.2 Design**: Pre-package city-clipped **PMTiles** vector tiles with an explicit "Download Offline Map" button + size indicator, and compress queued photos client-side (e.g., max edge `1280px`, `<= 400KB`) before saving to IndexedDB.

---

## 3. AI Anti-Forgery, Geo-RAG Safety, and Deployment Realism

### 3.1 Multi-Signal Evidence Chain (Avoiding EXIF/AIGC False Rejections)
- **Gap**: Mobile browsers frequently strip EXIF GPS/timestamps for privacy; consumer photos rarely carry C2PA signatures; open-source AIGC detectors suffer high false-positive rates on rainy, low-light, compressed images.
- **v0.2 Design**: Treat signals as an **explainable weighted evidence card** rather than hard single-point rejections:
  - **Hard / High-Confidence Signals**: Live camera capture vs. gallery upload metadata, perceptual hash (`pHash`/`dHash`) duplicate check against historical reports, city-boundary validation, and Open-Meteo rainfall consistency.
  - **Advisory Signals**: EXIF presence/mismatch, C2PA verification, and AIGC visual artifacts surfaced to human verifiers with clear explanations.

### 3.2 Deterministic Spatial Routing for Geo-Grounded RAG
- **Gap**: Feeding raw POI coordinates to an LLM and asking for detour routes risks fatal spatial hallucinations (inventing roads or routing users into unverified low-lying streets).
- **v0.2 Design**: Keep spatial computation deterministic: use PostGIS for nearest verified shelter lookup and an open routing engine (**OSRM / Valhalla**) for flood-avoidance paths; constrain the LLM to natural-language translation/explanation, authoritative first-aid SOP retrieval, and mandatory safety disclaimers.

### 3.3 Four-Tier AI Degradation (Including Zero-GPU Rule-Only Mode)
- **Gap**: Resource-constrained municipalities or NGOs often lack GPU servers for local Qwen-VL / InternVL models.
- **v0.1 + v0.2 Design**: Support four seamless modes: (1) Local/Intranet VLM (Ollama/vLLM), (2) Sovereign/National AI Cloud, (3) Commercial/Hybrid OpenAI-compatible APIs (DeepSeek, OpenAI, Gemini, Qwen), and (4) **Rule-Only Fallback** requiring zero external APIs or GPUs.

---

## 4. Earth Intelligence (GEE) & Hydrological Calibration

- **Sentinel-1 SAR Limitations for Flash Urban Pluvial Floods**: Sentinel-1 has a 6–12 day revisit cycle and suffers radar shadow/layover noise in dense high-rise urban cores, whereas most urban pluvial flooding drains within 2–12 hours.
- **v0.3 Calibration**:
  - **Pre-Disaster Baseline (High Value)**: Use GEE (`FABDEM` / `SRTM` + `TWI` / `HAND` + `ESA WorldCover` / `Dynamic World` imperviousness) to asynchronously compute static flood-susceptibility layers and export cached GeoJSON/PMTiles for offline/no-GEE environments.
  - **Multi-Layer Exposure & Community Risk Calculation (v0.3+)**: Combine GEE hydrological hazard layers with **gridded population rasters (`WorldPop` / `GHSL` 100m)** and **community / residential polygon features (小区面要素 / OSM building footprints & municipal neighborhood boundaries)** to compute accurate per-community `exposed_households`, vulnerability indices, and IbF impact thresholds rather than relying on static demo baseline figures.
  - **Post-Disaster Calibration**: Anchor urban blackspot databases primarily on **verified crowd POI clusters + observed rainfall + drainage duration**; reserve Sentinel-1 SAR for multi-day riverine/basin inundation events.

---

## 5. Privacy Lifecycle, Legal Disclaimers & Infrastructure Gaps

1. **Privacy & PII Retention Policy**: Define explicit rules for client/server face & license-plate blurring, encrypted raw photo isolation, and automated TTL purge (`e.g., 30 days` post-event) plus automatic phone masking once an SOS ticket closes.
2. **Emergency Hotline Disclaimer**: Embed `emergency_hotlines` in `city-config.yaml` and display a persistent one-tap official emergency call banner on SOS screens.
3. **Missing Stack Components to Add in v0.2**:
   - **Object Storage**: S3-compatible interface (**MinIO** in Docker Compose; Cloudflare R2 / Supabase Storage in cloud).
   - **Real-Time Updates**: **Server-Sent Events (SSE)** or **WebSockets** for live workbench & rescue dispatch updates.
   - **Abuse & Quota Protection**: IP/device rate limiting, strict city-polygon intake filtering, and daily AI token/vision budget circuit breakers.

---

## 6. Deployment & Codebase Consolidation

- **Frontend Consolidation**: Keep a **single Next.js PWA codebase** (`apps/web`) serving role-segmented routes (`/citizen`, `/field`, `/command`, `/settings`) rather than maintaining two separate Next.js apps with duplicated MapLibre, i18n, and type definitions.
- **Backend Consolidation**: Keep `services/api-core` as a **modular monolith** (FastAPI + SQLAlchemy/GeoAlchemy2 + AI Triage Gateway) with `services/gee-worker` isolated as an optional asynchronous container for simple 15-minute Docker Compose deployments.
