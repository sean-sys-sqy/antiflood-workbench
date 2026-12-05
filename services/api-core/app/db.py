"""Database engine and session management (SQLite locally, PostGIS-ready in prod)."""

from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.settings import settings


class Base(DeclarativeBase):
    pass


def _build_engine():
    db_url = settings.resolved_database_url
    connect_args = {"check_same_thread": False} if db_url.startswith("sqlite") else {}
    return create_engine(db_url, connect_args=connect_args, future=True)


engine = _build_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def init_db() -> None:
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "resident_advisories" in tables:
        existing_cols = {col["name"] for col in inspector.get_columns("resident_advisories")}
        adv_migrations = {
            "title_en": "VARCHAR(200) DEFAULT ''",
            "title_zh": "VARCHAR(200) DEFAULT ''",
            "message_en": "TEXT DEFAULT ''",
            "message_zh": "TEXT DEFAULT ''",
            "source_role": "VARCHAR(32) DEFAULT 'rescue_unit'",
            "audience": "VARCHAR(32) DEFAULT 'citizens_and_field'",
            "issued_by_unit_zh": "VARCHAR(120)",
        }
        with engine.begin() as conn:
            for col_name, col_ddl in adv_migrations.items():
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE resident_advisories ADD COLUMN {col_name} {col_ddl}"))

    if "hazard_pois" in tables:
        poi_cols = {col["name"] for col in inspector.get_columns("hazard_pois")}
        poi_migrations = {
            "title_zh": "VARCHAR(200)",
            "description_zh": "TEXT",
            "reporter_name_zh": "VARCHAR(100)",
            "assigned_unit_zh": "VARCHAR(120)",
            "report_track": "VARCHAR(32) DEFAULT 'standard_flood'",
            "report_count": "INTEGER DEFAULT 1",
            "version": "INTEGER DEFAULT 1",
            "sla_escalated": "BOOLEAN DEFAULT 0",
            "sos_contact_masked": "VARCHAR(64)",
            "sos_contact_raw": "VARCHAR(64)",
        }
        with engine.begin() as conn:
            for col_name, col_ddl in poi_migrations.items():
                if col_name not in poi_cols:
                    conn.execute(text(f"ALTER TABLE hazard_pois ADD COLUMN {col_name} {col_ddl}"))

    if "audit_logs" in tables:
        audit_cols = {col["name"] for col in inspector.get_columns("audit_logs")}
        audit_migrations = {
            "actor_name_zh": "VARCHAR(100)",
            "note_zh": "TEXT",
        }
        with engine.begin() as conn:
            for col_name, col_ddl in audit_migrations.items():
                if col_name not in audit_cols:
                    conn.execute(text(f"ALTER TABLE audit_logs ADD COLUMN {col_name} {col_ddl}"))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
