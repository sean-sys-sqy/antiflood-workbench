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
   - Local forensic checks (EXIF extraction, perceptual hash deduplication, image resolution/brightness diagnostics, live Open-Meteo precipitation cross-check, and risk-zone spatial intersection) run locally before invoking any LLM.

3. **Three-Tier Civic-Government Collaboration**
   - **Citizen**: Zero-friction flood reporting, photo upload, map picking, and community confirmation ("Confirmed" / "Receded").
   - **Field Collaborator** (Rescue Teams / Community Volunteers / Grid Workers): Scoped review, on-site verification, and incident dispatch status updates.
   - **Command Administrator** (Government / NGO): Full operational overview, approval/rejection governance, AI provider configuration, and audit trail inspection.

4. **English-First UI with Runtime i18n**
   - Defaults to **English** for global portability, with instant **Chinese (简体中文)** switching inside the Settings panel.

---

## Planned Repository Architecture

```text
antiflood-workbench/
├── apps/
│   └── web/                      # Next.js + Tailwind CSS + MapLibre GL JS (English default + 中文 switch)
├── services/
│   ├── api-core/                 # FastAPI backend, spatial engine, Open-Meteo integration, AI Triage Gateway
│   └── gee-worker/               # Optional Google Earth Engine spatial analytics worker (v0.3+)
├── config/
│   └── city-profiles/
│       ├── _template/            # City-agnostic migration template
│       └── wuhan/                # Reference sample profile (Wuhan)
├── deploy/
│   └── docker-compose.yml        # Self-hosted deployment orchestration
└── docs/
    ├── blueprint.md              # Original product blueprint & system architecture (ZH)
    └── architecture-review-v0.2.md # Closed-loop review & v0.2+ hardening roadmap
```

---

## Phased Roadmap

- **v0.1 — End-to-End Demonstrable MVP** *(In Progress)*
  - City-agnostic config loader + Wuhan reference profile (`config/city-profiles/wuhan/`)
  - MapLibre GL JS interactive map + Open-Meteo live precipitation + risk-zone overlay
  - Citizen flood reporting (photo + geolocation + description) & crowd corroboration (Confirm / Receded)
  - Pluggable AI Triage Gateway (DeepSeek demo default + OpenAI / Gemini / Qwen / Ollama / Rule-Only)
  - Command Workbench review queue, status transitions, audit log, and English/Chinese UI toggle
- **v0.2 — Closed-Loop Hardening & Field Permissions**
  - Incident vs. Report spatial-temporal deduplication (`flood_incidents` 1:N `citizen_reports`)
  - SOS fast-track triage & SLA escalation
  - Full RBAC + PostGIS Geo-Fence polygon isolation + Time-Bound volunteer passes
  - PWA offline photo queue + PMTiles offline basemaps + Geo-Grounded RAG assistant
- **v0.3 — Sovereign VLM & Earth Intelligence (GEE)**
  - Local Ollama/vLLM multimodal pipelines + privacy face/plate blurring
  - GEE pre-disaster TWI/HAND flood-susceptibility basemaps & post-disaster analysis plugin
  - Multilingual AI micro-animation civic education & full Docker Compose production suite

---

## License

MIT License — see [`LICENSE`](./LICENSE).
