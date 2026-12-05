"""SQLAlchemy ORM models for hazard POIs, AI triage records, and audit logs."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class HazardPOI(Base):
    __tablename__ = "hazard_pois"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    city_id: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(200))
    title_zh: Mapped[str | None] = mapped_column(String(200), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    description_zh: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float] = mapped_column(Float, index=True)
    longitude: Mapped[float] = mapped_column(Float, index=True)
    reported_depth_cm: Mapped[int] = mapped_column(Integer, default=20)
    status: Mapped[str] = mapped_column(String(32), default="pending_review", index=True)
    reporter_name: Mapped[str] = mapped_column(String(100), default="Anonymous Citizen")
    reporter_name_zh: Mapped[str | None] = mapped_column(String(100), nullable=True)
    assigned_unit: Mapped[str] = mapped_column(String(120), default="")
    assigned_unit_zh: Mapped[str | None] = mapped_column(String(120), nullable=True)
    photo_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photo_dhash: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    confirm_count: Mapped[int] = mapped_column(Integer, default=1)
    receded_count: Mapped[int] = mapped_column(Integer, default=0)
    risk_zone_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    risk_zone_name_en: Mapped[str | None] = mapped_column(String(160), nullable=True)
    risk_zone_name_zh: Mapped[str | None] = mapped_column(String(160), nullable=True)
    risk_level: Mapped[str] = mapped_column(String(32), default="normal")
    priority_score: Mapped[int] = mapped_column(Integer, default=50, index=True)
    is_demo_seed: Mapped[bool] = mapped_column(Boolean, default=False)
    report_track: Mapped[str] = mapped_column(String(32), default="standard_flood", index=True)
    report_count: Mapped[int] = mapped_column(Integer, default=1)
    version: Mapped[int] = mapped_column(Integer, default=1)
    sla_escalated: Mapped[bool] = mapped_column(Boolean, default=False)
    sos_contact_masked: Mapped[str | None] = mapped_column(String(64), nullable=True)
    sos_contact_raw: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    verification: Mapped[AIVerification | None] = relationship(
        "AIVerification",
        back_populates="poi",
        uselist=False,
        cascade="all, delete-orphan",
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        "AuditLog",
        back_populates="poi",
        cascade="all, delete-orphan",
        order_by="AuditLog.created_at.desc()",
    )
    reports: Mapped[list[CitizenReport]] = relationship(
        "CitizenReport",
        back_populates="poi",
        cascade="all, delete-orphan",
        order_by="CitizenReport.created_at.desc()",
    )


class CitizenReport(Base):
    __tablename__ = "citizen_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    poi_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("hazard_pois.id", ondelete="CASCADE"), index=True
    )
    device_token: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    reporter_name: Mapped[str] = mapped_column(String(100), default="Anonymous Citizen")
    description: Mapped[str] = mapped_column(Text, default="")
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    reported_depth_cm: Mapped[int] = mapped_column(Integer, default=25)
    photo_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    photo_dhash: Mapped[str | None] = mapped_column(String(32), nullable=True)
    report_track: Mapped[str] = mapped_column(String(32), default="standard_flood")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    poi: Mapped[HazardPOI] = relationship("HazardPOI", back_populates="reports")


class AIVerification(Base):
    __tablename__ = "ai_verifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    poi_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("hazard_pois.id", ondelete="CASCADE"), unique=True
    )
    provider: Mapped[str] = mapped_column(String(64), default="rule-only")
    model: Mapped[str] = mapped_column(String(120), default="deterministic-rules-v1")
    used_vision: Mapped[bool] = mapped_column(Boolean, default=False)
    credibility_score: Mapped[int] = mapped_column(Integer, default=70)
    authenticity_status: Mapped[str] = mapped_column(String(32), default="needs_review")
    estimated_depth_cm: Mapped[int] = mapped_column(Integer, default=20)
    risk_boost: Mapped[int] = mapped_column(Integer, default=0)
    weather_precipitation_mm: Mapped[float] = mapped_column(Float, default=0.0)
    exif_present: Mapped[bool] = mapped_column(Boolean, default=False)
    duplicate_detected: Mapped[bool] = mapped_column(Boolean, default=False)
    duplicate_poi_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    forensics_json: Mapped[str] = mapped_column(Text, default="{}")
    summary_en: Mapped[str] = mapped_column(Text, default="")
    summary_zh: Mapped[str] = mapped_column(Text, default="")
    recommended_action_en: Mapped[str] = mapped_column(Text, default="")
    recommended_action_zh: Mapped[str] = mapped_column(Text, default="")
    fallback_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    poi: Mapped[HazardPOI] = relationship("HazardPOI", back_populates="verification")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    poi_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("hazard_pois.id", ondelete="SET NULL"), nullable=True
    )
    actor_role: Mapped[str] = mapped_column(String(64))
    actor_name: Mapped[str] = mapped_column(String(100))
    actor_name_zh: Mapped[str | None] = mapped_column(String(100), nullable=True)
    action: Mapped[str] = mapped_column(String(64))
    from_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    to_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")
    note_zh: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    poi: Mapped[HazardPOI | None] = relationship("HazardPOI", back_populates="audit_logs")


class ResidentAdvisory(Base):
    __tablename__ = "resident_advisories"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    city_id: Mapped[str] = mapped_column(String(64), index=True)
    zone_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    zone_name_en: Mapped[str | None] = mapped_column(String(160), nullable=True)
    zone_name_zh: Mapped[str | None] = mapped_column(String(160), nullable=True)
    poi_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    severity: Mapped[str] = mapped_column(String(32), default="warning")
    title: Mapped[str] = mapped_column(String(200))
    title_en: Mapped[str] = mapped_column(String(200), default="")
    title_zh: Mapped[str] = mapped_column(String(200), default="")
    message: Mapped[str] = mapped_column(Text, default="")
    message_en: Mapped[str] = mapped_column(Text, default="")
    message_zh: Mapped[str] = mapped_column(Text, default="")
    source_role: Mapped[str] = mapped_column(String(32), default="rescue_unit")
    audience: Mapped[str] = mapped_column(String(32), default="citizens_and_field")
    issued_by_unit: Mapped[str] = mapped_column(String(120), default="Emergency Rescue Unit")
    issued_by_unit_zh: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class POIVote(Base):
    __tablename__ = "poi_votes"
    __table_args__ = (
        UniqueConstraint("poi_id", "device_token", name="uq_poi_vote_device"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    poi_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("hazard_pois.id", ondelete="CASCADE"), index=True
    )
    device_token: Mapped[str] = mapped_column(String(64), index=True)
    vote: Mapped[str] = mapped_column(String(16))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )
