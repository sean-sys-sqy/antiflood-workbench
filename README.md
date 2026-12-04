# Antiflood Workbench

An open-source, self-hostable, participatory urban flood AI workbench designed for rapid, zero-hardware deployment—especially in Global South cities lacking expensive underground drainage IoT sensor networks.

> **中文简介**：开源城市内涝政民协同 AI 工作台。面向缺乏昂贵管网 IoT 传感器的城市，采用“全球开放气象 / 遥感 + 市民众包上报 + 可插拔主权 AI 分诊 + 三层政民协同工作台”低成本组合，支持单配置文件零代码跨城迁移与私有化部署。详细中文蓝图见 [`docs/blueprint.md`](./docs/blueprint.md)。

---

## Core Design Principles

1. **Strict Separation of Framework & City Profiles**
   - The core application (`apps/web`, `services/api-core`, `services/gee-worker`) contains **zero hard-coded city names, coordinates, boundaries, or local assets**.
   - Every city is configured declaratively under `config/city-profiles/<city>/`.
   - **`wuhan`** (`config/city-profiles/wuhan/`) is provided as the reference demonstration profile; **`_template/`** provides a clean starter kit for deploying to any city via `CITY_PROFILE=<your-city>`.

2. **Pluggable OpenAI-Compatible AI Gateway**
   - Switch seamlessly between **DeepSeek** (default v0.1 demo preset), **OpenAI**, **Google Gemini**, **Qwen / DashScope**, local **Ollama / vLLM**, or **Rule-Only** zero-AI fallback mode—both via environment variables and live in the Workbench Settings UI.
   - Local forensic checks (EXIF extraction, perceptual hash `dHash` deduplication, image resolution/brightness diagnostics, live Open-Meteo precipitation cross-check, and risk-zone spatial intersection) run locally before invoking any LLM.

3. **Three-Tier Civic-Government Collaboration**
   - **Citizen**: Zero-friction flood reporting, photo upload, map picking, and community corroboration ("Confirm Still Flooded" / "Mark Receded").
   - **Field Collaborator** (Rescue Teams / Community Volunteers / Grid Workers): Scoped review, on-site verification, and incident dispatch status updates.
   - **Command Administrator** (Government / NGO): Full operational overview, approval/rejection governance, AI provider configuration, and audit trail inspection.

4. **English-First UI with Runtime i18n**
   - Defaults to **English** for global portability, with instant **Chinese (简体中文)** switching inside **Settings** or the top header bar.

---

## Quickstart (Local Zero-Setup Development)

Prerequisites: `Node.js >= 20`, `Python >= 3.11`, and [`uv`](https://docs.astral.sh/uv/).

1. **Clone & configure environment**:
   ```bash
   git clone https://github.com/sean-sys-sqy/antiflood-workbench.git
   cd antiflood-workbench
   cp .env.example .env
   ```
2. **Install dependencies**:
   ```bash
   cd services/api-core && uv sync --python 3.12 && cd ../..
   cd apps/web && npm install && cd ../..
   ```
3. **Run backend & frontend together**:
   ```bash
   ./scripts/dev.sh
   ```
   - **Web Workbench**: `http://localhost:3000`
   - **FastAPI Docs (Swagger)**: `http://localhost:8000/docs`

### Configuring DeepSeek API (or Any Other AI Provider)

You have two options—**neither requires committing secrets to Git**:

1. **Via the Browser UI (Recommended for Demos)**:
   - Open `http://localhost:3000` -> click **Settings**.
   - Keep the **DeepSeek** preset selected (or click **OpenAI / Gemini / Qwen / Local Ollama / Rule-Only**).
   - Paste your API key, click **Save AI Configuration**, and click **Test Connection**.
2. **Via Local `.env`**:
   ```dotenv
   AI_PROVIDER=deepseek
   AI_BASE_URL=https://api.deepseek.com/v1
   AI_MODEL=deepseek-chat
   AI_API_KEY=your_key_here
   AI_SUPPORTS_VISION=false
   ```

> **Note**: When switching to a multimodal Vision model (`gpt-4o-mini`, `gemini-2.5-flash`, `qwen-vl-plus`, `qwen2.5vl:7b`), enable **Model supports Vision** so uploaded photos are sent directly alongside local forensics. If no key is provided, the system automatically falls back to deterministic **Rule-Only** triage.

---

## Migrating to Any New City (Zero Code Changes)

1. Copy `config/city-profiles/_template/` to `config/city-profiles/<your-city>/`.
2. Edit `city-config.yaml` (center, zoom, bbox, emergency hotlines, rainfall thresholds) and `risk-zones.geojson` (and optionally `demo-seed.json`).
3. Set `CITY_PROFILE=<your-city>` in `.env` and restart the backend.

---

## Self-Hosted Docker Deployment (Production / PostGIS)

```bash
cp .env.example .env
# Edit .env with your CITY_PROFILE and AI_API_KEY
docker compose -f deploy/docker-compose.yml up --build -d
```

---

## Repository Structure

```text
antiflood-workbench/
├── apps/
│   └── web/                      # Next.js + Tailwind CSS + MapLibre GL JS (English default + 中文 switch)
├── services/
│   ├── api-core/                 # FastAPI backend, spatial engine, Open-Meteo integration, AI Triage Gateway
│   └── gee-worker/               # Optional Google Earth Engine spatial analytics stub (v0.3+)
├── config/
│   └── city-profiles/
│       ├── _template/            # City-agnostic migration template
│       └── wuhan/                # Reference sample profile (Wuhan)
├── deploy/
│   └── docker-compose.yml        # Self-hosted PostgreSQL/PostGIS + FastAPI + Next.js deployment
├── scripts/
│   └── dev.sh                    # Single-command local dev launcher
└── docs/
    ├── blueprint.md              # Original product blueprint & system architecture (ZH)
    └── architecture-review-v0.2.md # Closed-loop review & v0.2+ hardening roadmap
```

---

## Phased Roadmap

- **v0.1.0 – v0.1.4 — Multi-Tier Civic Workbench & Bilingual AI Collaboration**
  - City-agnostic config loader + Wuhan reference profile (`config/city-profiles/wuhan/`)
  - MapLibre GL JS vector map (OpenFreeMap) + native WebGL POI pins + Open-Meteo live precipitation + `IbF` / `VisRisk` views
  - Citizen flood reporting (photo + geolocation), mutual-exclusion corroboration (`POIVote`), body-height/proximity AI safety guidance
  - Pluggable AI Triage Gateway (DeepSeek demo default + OpenAI / Gemini / Qwen / Ollama / Rule-Only)
  - Field Verifier vs. Rescue Unit work-order partition + Governance AI Bilingual Announcement Studio (`POST /api/advisories/draft`)
- **v0.2.0 — Closed-Loop Hardening & Real-Time Collaboration**
  - Spatial-temporal clustering (100m & 2h) with parent `HazardPOI` (`report_count`, `version`) 1:N `CitizenReport` records
  - Dual-track `Standard Flood` vs. `SOS Emergency Rescue` (`P100` priority, masked phone `138****5678`, strict public suppression, auto-wipe on resolution)
  - Optimistic concurrency locking (`expected_version` -> `409 Conflict`) + rescue `Release to Pool` + receded quorum auto-resolution + device sliding-window rate limiting
  - Live **SSE** (`/api/events`) cross-tier synchronization, **Hard Evidence vs. Advisory Signals** AI card separation, client photo compression, and `localStorage` offline submission queue
- **v0.2.1 — Earth Intelligence, Privacy & Geo-Fence** *(Current)*
  - Community polygons + gridded population + HAND/TWI terrain drive dynamic exposure (`/api/earth/impact`) across return periods, live rain and active incidents; runtime municipal GeoJSON import/reset; optional live GEE worker
  - Local photo privacy pipeline (EXIF/GPS strip + face/plate blur) with evidence badge
  - Basin geo-fence scope for Field Verifier / Rescue Unit actions (`403` outside scope)
- **v0.3 — Sovereign VLM & Production Hardening**
  - Local Ollama/vLLM multimodal pipelines, full RBAC/auth, PostGIS, offline PMTiles bundles

---

## License

MIT License — see [`LICENSE`](./LICENSE).
