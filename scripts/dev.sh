#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ ! -f "$ROOT_DIR/.env" && -f "$ROOT_DIR/.env.example" ]]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  echo "[dev.sh] Created .env from .env.example (CITY_PROFILE=wuhan, AI_PROVIDER=deepseek)"
fi

API_PID=""
WEB_PID=""

cleanup() {
  echo ""
  echo "[dev.sh] Shutting down services..."
  [[ -n "$WEB_PID" ]] && kill "$WEB_PID" 2>/dev/null || true
  [[ -n "$API_PID" ]] && kill "$API_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

echo "[dev.sh] Starting FastAPI core on http://localhost:8000 ..."
(
  cd "$ROOT_DIR/services/api-core"
  uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
) &
API_PID=$!

echo "[dev.sh] Starting Next.js workbench on http://localhost:3000 ..."
(
  cd "$ROOT_DIR/apps/web"
  npm run dev -- --port 3000
) &
WEB_PID=$!

wait
