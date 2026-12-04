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
    if "resident_advisories" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("resident_advisories")}
        migrations = {
            "title_en": "VARCHAR(200) DEFAULT ''",
            "title_zh": "VARCHAR(200) DEFAULT ''",
            "message_en": "TEXT DEFAULT ''",
            "message_zh": "TEXT DEFAULT ''",
            "source_role": "VARCHAR(32) DEFAULT 'rescue_unit'",
            "audience": "VARCHAR(32) DEFAULT 'citizens_and_field'",
        }
        with engine.begin() as conn:
            for col_name, col_ddl in migrations.items():
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE resident_advisories ADD COLUMN {col_name} {col_ddl}"))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
