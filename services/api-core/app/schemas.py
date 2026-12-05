"""Pydantic API schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

POIStatus = Literal["pending_review", "verified", "responding", "resolved", "rejected"]
CorroborationAction = Literal["confirm", "receded"]
ReportTrack = Literal["standard_flood", "sos_emergency"]
AdvisorySeverity = Literal["detour", "warning", "evacuate"]
AdvisorySourceRole = Literal["governance", "rescue_unit", "field_verifier", "ai_auto"]
AdvisoryAudience = Literal["all", "citizens", "field", "citizens_and_field"]


class AIVerificationRead(BaseModel):
    provider: str
    model: str
    used_vision: bool
    credibility_score: int
    authenticity_status: str
    estimated_depth_cm: int
    risk_boost: int
    weather_precipitation_mm: float
    exif_present: bool
    duplicate_detected: bool
    duplicate_poi_id: str | None = None
    forensics: dict[str, Any] = Field(default_factory=dict)
    summary_en: str
    summary_zh: str
    recommended_action_en: str
    recommended_action_zh: str
    fallback_reason: str | None = None
    created_at: datetime


class HazardPOIRead(BaseModel):
    id: str
    city_id: str
    title: str
    title_zh: str | None = None
    description: str
    description_zh: str | None = None
    latitude: float
    longitude: float
    reported_depth_cm: int
    status: str
    reporter_name: str
    reporter_name_zh: str | None = None
    assigned_unit: str
    assigned_unit_zh: str | None = None
    photo_url: str | None = None
    confirm_count: int
    receded_count: int
    risk_zone_id: str | None = None
    risk_zone_name_en: str | None = None
    risk_zone_name_zh: str | None = None
    risk_level: str
    priority_score: int
    is_demo_seed: bool
    report_track: str = "standard_flood"
    report_count: int = 1
    version: int = 1
    sla_escalated: bool = False
    sos_contact_masked: str | None = None
    clustered_into_existing: bool = False
    created_at: datetime
    updated_at: datetime
    verification: AIVerificationRead | None = None
    user_vote: CorroborationAction | None = None


class CitizenReportRead(BaseModel):
    id: str
    poi_id: str
    reporter_name: str
    description: str
    latitude: float
    longitude: float
    reported_depth_cm: int
    photo_url: str | None = None
    report_track: str
    created_at: datetime


class CorroborateRequest(BaseModel):
    action: CorroborationAction
    actor_name: str = "Nearby Citizen"
    device_token: str | None = Field(default=None, max_length=64)


class ReviewRequest(BaseModel):
    status: POIStatus
    actor_role: str = "command_admin"
    actor_name: str = "Duty Moderator"
    assigned_unit: str | None = None
    note: str = ""
    auto_broadcast: bool = True
    expected_version: int | None = None
    actor_zone_id: str | None = Field(default=None, max_length=64)


class AuditLogRead(BaseModel):
    id: str
    poi_id: str | None = None
    poi_title: str | None = None
    poi_title_zh: str | None = None
    actor_role: str
    actor_name: str
    actor_name_zh: str | None = None
    action: str
    from_status: str | None = None
    to_status: str | None = None
    note: str
    note_zh: str | None = None
    created_at: datetime


class AISettingsRead(BaseModel):
    provider: str
    base_url: str
    model: str
    supports_vision: bool
    api_key_configured: bool
    api_key_masked: str
    privacy_blur_enabled: bool = True
    presets: dict[str, dict[str, Any]]


class AISettingsUpdate(BaseModel):
    provider: str
    base_url: str
    model: str
    api_key: str | None = None
    supports_vision: bool = False
    privacy_blur_enabled: bool | None = None


class AITestResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    message: str
    latency_ms: int | None = None


class ResidentAdvisoryCreate(BaseModel):
    zone_id: str | None = None
    poi_id: str | None = None
    severity: AdvisorySeverity = "warning"
    title: str = Field(default="", max_length=200)
    message: str = Field(default="", max_length=2000)
    title_en: str = Field(default="", max_length=200)
    title_zh: str = Field(default="", max_length=200)
    message_en: str = Field(default="", max_length=2000)
    message_zh: str = Field(default="", max_length=2000)
    source_role: AdvisorySourceRole = "rescue_unit"
    audience: AdvisoryAudience = "citizens_and_field"
    issued_by_unit: str = Field(default="Emergency Rescue Unit", max_length=120)
    issued_by_unit_zh: str | None = Field(default=None, max_length=120)


class ResidentAdvisoryRead(BaseModel):
    id: str
    city_id: str
    zone_id: str | None = None
    zone_name_en: str | None = None
    zone_name_zh: str | None = None
    poi_id: str | None = None
    severity: str
    title: str
    title_en: str
    title_zh: str
    message: str
    message_en: str
    message_zh: str
    source_role: str
    audience: str
    issued_by_unit: str
    issued_by_unit_zh: str | None = None
    created_at: datetime


class AdvisoryDraftRequest(BaseModel):
    zone_id: str | None = None
    severity: AdvisorySeverity = "warning"
    source_role: AdvisorySourceRole = "governance"
    audience: AdvisoryAudience = "all"


class AdvisoryDraftResponse(BaseModel):
    title_en: str
    title_zh: str
    message_en: str
    message_zh: str
    severity: AdvisorySeverity
    provider: str
    model: str
    fallback_reason: str | None = None
