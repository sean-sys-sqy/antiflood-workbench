"""Application settings and runtime AI provider configuration."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]

AI_PROVIDER_PRESETS: dict[str, dict[str, Any]] = {
    "deepseek": {
        "label": "DeepSeek",
        "base_url": "https://api.deepseek.com/v1",
        "model": "deepseek-chat",
        "supports_vision": False,
        "requires_api_key": True,
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "model": "gpt-4o-mini",
        "supports_vision": True,
        "requires_api_key": True,
    },
    "gemini": {
        "label": "Google Gemini (OpenAI-Compat)",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "model": "gemini-2.5-flash",
        "supports_vision": True,
        "requires_api_key": True,
    },
    "qwen": {
        "label": "Alibaba Qwen (DashScope)",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "model": "qwen-vl-plus",
        "supports_vision": True,
        "requires_api_key": True,
    },
    "ollama": {
        "label": "Local Ollama / vLLM",
        "base_url": "http://localhost:11434/v1",
        "model": "qwen2.5vl:7b",
        "supports_vision": True,
        "requires_api_key": False,
    },
    "custom": {
        "label": "Custom OpenAI-Compatible",
        "base_url": "https://api.openai.com/v1",
        "model": "gpt-4o-mini",
        "supports_vision": False,
        "requires_api_key": True,
    },
    "rule-only": {
        "label": "Rule-Only Fallback (Zero AI)",
        "base_url": "",
        "model": "deterministic-rules-v1",
        "supports_vision": False,
        "requires_api_key": False,
    },
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    city_profile: str = "wuhan"
    database_url: str = f"sqlite:///{(REPO_ROOT / 'data' / 'antiflood.db').as_posix()}"
    upload_dir: str = str(REPO_ROOT / "data" / "uploads")

    ai_provider: str = "deepseek"
    ai_base_url: str = "https://api.deepseek.com/v1"
    ai_model: str = "deepseek-chat"
    ai_api_key: str = ""
    ai_supports_vision: bool = False

    gee_enabled: bool = False
    gee_project_id: str = ""
    privacy_blur_enabled: bool = True
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def repo_root(self) -> Path:
        return REPO_ROOT

    @property
    def data_dir(self) -> Path:
        path = REPO_ROOT / "data"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def resolved_upload_dir(self) -> Path:
        raw = Path(self.upload_dir)
        path = raw if raw.is_absolute() else (REPO_ROOT / raw)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def resolved_database_url(self) -> str:
        if self.database_url.startswith("sqlite:///./"):
            rel = self.database_url.removeprefix("sqlite:///./")
            abs_path = (REPO_ROOT / rel).resolve()
            abs_path.parent.mkdir(parents=True, exist_ok=True)
            return f"sqlite:///{abs_path.as_posix()}"
        if self.database_url.startswith("sqlite:///"):
            file_part = self.database_url.removeprefix("sqlite:///")
            if file_part and file_part != ":memory:":
                Path(file_part).parent.mkdir(parents=True, exist_ok=True)
        return self.database_url

    @property
    def runtime_ai_file(self) -> Path:
        return self.data_dir / "ai_runtime_config.json"


class RuntimeAIConfig(BaseModel):
    provider: str
    base_url: str
    model: str
    api_key: str
    supports_vision: bool
    privacy_blur_enabled: bool = True


settings = Settings()


def load_runtime_ai_config() -> RuntimeAIConfig:
    """Return effective AI config (runtime override JSON merged over env defaults)."""
    base = RuntimeAIConfig(
        provider=settings.ai_provider,
        base_url=settings.ai_base_url,
        model=settings.ai_model,
        api_key=settings.ai_api_key,
        supports_vision=settings.ai_supports_vision,
        privacy_blur_enabled=settings.privacy_blur_enabled,
    )
    runtime_file = settings.runtime_ai_file
    if runtime_file.exists():
        try:
            payload = json.loads(runtime_file.read_text(encoding="utf-8"))
            return RuntimeAIConfig(
                provider=payload.get("provider", base.provider),
                base_url=payload.get("base_url", base.base_url),
                model=payload.get("model", base.model),
                api_key=payload.get("api_key", base.api_key),
                supports_vision=bool(payload.get("supports_vision", base.supports_vision)),
                privacy_blur_enabled=bool(
                    payload.get("privacy_blur_enabled", base.privacy_blur_enabled)
                ),
            )
        except Exception:
            return base
    return base


def save_runtime_ai_config(
    *,
    provider: str,
    base_url: str,
    model: str,
    api_key: str | None,
    supports_vision: bool,
    privacy_blur_enabled: bool | None = None,
) -> RuntimeAIConfig:
    """Persist runtime AI settings locally without touching tracked git files."""
    current = load_runtime_ai_config()
    effective_key = current.api_key if api_key is None else api_key
    config = RuntimeAIConfig(
        provider=provider,
        base_url=base_url.strip().rstrip("/"),
        model=model.strip(),
        api_key=effective_key.strip(),
        supports_vision=supports_vision,
        privacy_blur_enabled=(
            current.privacy_blur_enabled
            if privacy_blur_enabled is None
            else privacy_blur_enabled
        ),
    )
    settings.runtime_ai_file.write_text(
        json.dumps(config.model_dump(), indent=2),
        encoding="utf-8",
    )
    return config


def mask_api_key(api_key: str) -> str:
    if not api_key:
        return ""
    if len(api_key) <= 8:
        return "*" * len(api_key)
    return f"{api_key[:4]}...{api_key[-4:]}"
