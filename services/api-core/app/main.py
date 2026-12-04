"""FastAPI core application for Antiflood Workbench."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session, joinedload

from app.city_loader import get_city_profile
from app.db import SessionLocal, get_db, init_db
from app.models import AIVerification, AuditLog, HazardPOI, POIVote, ResidentAdvisory
from app.schemas import (
    AISettingsRead,
    AISettingsUpdate,
    AITestResponse,
    AIVerificationRead,
    AdvisoryDraftRequest,
    AdvisoryDraftResponse,
    AuditLogRead,
    CorroborateRequest,
    HazardPOIRead,
    ResidentAdvisoryCreate,
    ResidentAdvisoryRead,
    ReviewRequest,
)
from app.services.ai_gateway import (
    build_auto_verification_advisory,
    draft_advisory_with_ai,
    run_ai_triage,
    test_ai_connection,
)
from app.services.forensics import analyze_image_bytes
from app.services.seeder import seed_city_demo_data
from app.services.weather import fetch_live_weather
from app.settings import (
    AI_PROVIDER_PRESETS,
    load_runtime_ai_config,
    mask_api_key,
    save_runtime_ai_config,
    settings,
)

PUBLIC_STATUSES = {"verified", "responding", "resolved"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    city = get_city_profile()
    db = SessionLocal()
    try:
        seed_city_demo_data(db, city)
    finally:
        db.close()
    yield


app = FastAPI(
    title="Antiflood Workbench API",
    version="0.1.0",
    description="City-agnostic participatory urban flood AI workbench backend",
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

upload_dir = settings.resolved_upload_dir
app.mount("/uploads", StaticFiles(directory=str(upload_dir)), name="uploads")


def _serialize_poi(poi: HazardPOI, user_vote: str | None = None) -> HazardPOIRead:
    ver_read: AIVerificationRead | None = None
    if poi.verification:
        v = poi.verification
        try:
            forensics_dict = json.loads(v.forensics_json or "{}")
        except json.JSONDecodeError:
            forensics_dict = {}
        ver_read = AIVerificationRead(
            provider=v.provider,
            model=v.model,
            used_vision=v.used_vision,
            credibility_score=v.credibility_score,
            authenticity_status=v.authenticity_status,
            estimated_depth_cm=v.estimated_depth_cm,
            risk_boost=v.risk_boost,
            weather_precipitation_mm=v.weather_precipitation_mm,
            exif_present=v.exif_present,
            duplicate_detected=v.duplicate_detected,
            duplicate_poi_id=v.duplicate_poi_id,
            forensics=forensics_dict,
            summary_en=v.summary_en,
            summary_zh=v.summary_zh,
            recommended_action_en=v.recommended_action_en,
            recommended_action_zh=v.recommended_action_zh,
            fallback_reason=v.fallback_reason,
            created_at=v.created_at,
        )

    return HazardPOIRead(
        id=poi.id,
        city_id=poi.city_id,
        title=poi.title,
        description=poi.description,
        latitude=poi.latitude,
        longitude=poi.longitude,
        reported_depth_cm=poi.reported_depth_cm,
        status=poi.status,
        reporter_name=poi.reporter_name,
        assigned_unit=poi.assigned_unit,
        photo_url=f"/uploads/{poi.photo_filename}" if poi.photo_filename else None,
        confirm_count=poi.confirm_count,
        receded_count=poi.receded_count,
        risk_zone_id=poi.risk_zone_id,
        risk_zone_name_en=poi.risk_zone_name_en,
        risk_zone_name_zh=poi.risk_zone_name_zh,
        risk_level=poi.risk_level,
        priority_score=poi.priority_score,
        is_demo_seed=poi.is_demo_seed,
        created_at=poi.created_at,
        updated_at=poi.updated_at,
        verification=ver_read,
        user_vote=user_vote if user_vote in ("confirm", "receded") else None,
    )


@app.get("/api/health")
def health_check():
    city = get_city_profile()
    ai_cfg = load_runtime_ai_config()
    return {
        "status": "ok",
        "version": "0.1.0",
        "city_profile": city.id,
        "ai_provider": ai_cfg.provider,
        "gee_enabled": settings.gee_enabled,
    }


@app.get("/api/config/city")
def get_city_config():
    city = get_city_profile()
    return {
        "profile": city.config,
        "risk_zones": city.risk_geojson,
        "available_profiles": city.list_available_profiles(),
        "gee_enabled": settings.gee_enabled,
    }


@app.get("/api/weather")
async def get_weather(
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
):
    city = get_city_profile()
    return await fetch_live_weather(city, latitude=lat, longitude=lng)


@app.get("/api/pois", response_model=list[HazardPOIRead])
def list_pois(
    status: str | None = Query(default=None),
    view: str = Query(default="workbench"),
    device_token: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
):
    city = get_city_profile()
    query = (
        db.query(HazardPOI)
        .options(joinedload(HazardPOI.verification))
        .filter(HazardPOI.city_id == city.id)
    )
    if status:
        query = query.filter(HazardPOI.status == status)
    elif view == "citizen":
        query = query.filter(HazardPOI.status.in_(PUBLIC_STATUSES))

    pois = query.order_by(HazardPOI.priority_score.desc(), HazardPOI.created_at.desc()).all()
    votes_by_poi: dict[str, str] = {}
    token = device_token.strip() if device_token else ""
    if token:
        vote_rows = (
            db.query(POIVote)
            .filter(POIVote.device_token == token)
            .all()
        )
        votes_by_poi = {row.poi_id: row.vote for row in vote_rows}
    return [_serialize_poi(p, user_vote=votes_by_poi.get(p.id)) for p in pois]


@app.get("/api/pois/{poi_id}", response_model=HazardPOIRead)
def get_poi(
    poi_id: str,
    device_token: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
):
    poi = (
        db.query(HazardPOI)
        .options(joinedload(HazardPOI.verification))
        .filter(HazardPOI.id == poi_id)
        .first()
    )
    if not poi:
        raise HTTPException(status_code=404, detail="POI not found")
    token = device_token.strip() if device_token else ""
    user_vote: str | None = None
    if token:
        existing = (
            db.query(POIVote)
            .filter(POIVote.poi_id == poi.id, POIVote.device_token == token)
            .first()
        )
        if existing:
            user_vote = existing.vote
    return _serialize_poi(poi, user_vote=user_vote)


@app.post("/api/pois", response_model=HazardPOIRead, status_code=201)
async def create_poi(
    title: str = Form(...),
    description: str = Form(""),
    latitude: float = Form(...),
    longitude: float = Form(...),
    reported_depth_cm: int = Form(25),
    reporter_name: str = Form("Anonymous Citizen"),
    photo: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    city = get_city_profile()
    if not city.check_bounds(latitude, longitude):
        raise HTTPException(
            status_code=422,
            detail=f"Coordinates ({latitude}, {longitude}) lie outside configured '{city.id}' city bounds.",
        )

    image_bytes: bytes | None = None
    image_mime = "image/jpeg"
    saved_filename: str | None = None
    if photo and photo.filename:
        image_bytes = await photo.read()
        image_mime = photo.content_type or "image/jpeg"
        ext = Path(photo.filename).suffix.lower()
        if ext not in {".jpg", ".jpeg", ".png", ".webp"}:
            ext = ".jpg"
        saved_filename = f"{uuid4().hex}{ext}"
        (settings.resolved_upload_dir / saved_filename).write_bytes(image_bytes)

    existing_hashes = [
        (row.id, row.photo_dhash)
        for row in db.query(HazardPOI.id, HazardPOI.photo_dhash)
        .filter(HazardPOI.city_id == city.id, HazardPOI.photo_dhash.is_not(None))
        .all()
    ]
    forensics = analyze_image_bytes(image_bytes, existing_hashes)
    risk_zone = city.match_risk_zone(latitude, longitude)
    weather = await fetch_live_weather(city, latitude=latitude, longitude=longitude)

    city_name_en = str(city.config.get("name", {}).get("en", city.id))
    triage = await run_ai_triage(
        city_name_en=city_name_en,
        title=title.strip(),
        description=description.strip(),
        latitude=latitude,
        longitude=longitude,
        reported_depth_cm=reported_depth_cm,
        risk_zone=risk_zone,
        weather=weather,
        forensics=forensics,
        image_bytes=image_bytes,
        image_mime=image_mime,
    )

    priority_score = min(
        100,
        max(
            15,
            35
            + (triage.estimated_depth_cm // 2)
            + triage.risk_boost
            + (triage.credibility_score // 5),
        ),
    )

    poi = HazardPOI(
        city_id=city.id,
        title=title.strip(),
        description=description.strip(),
        latitude=latitude,
        longitude=longitude,
        reported_depth_cm=reported_depth_cm,
        status="pending_review",
        reporter_name=reporter_name.strip() or "Anonymous Citizen",
        photo_filename=saved_filename,
        photo_dhash=forensics.dhash,
        confirm_count=1,
        receded_count=0,
        risk_zone_id=risk_zone.zone_id if risk_zone else None,
        risk_zone_name_en=risk_zone.name_en if risk_zone else None,
        risk_zone_name_zh=risk_zone.name_zh if risk_zone else None,
        risk_level=risk_zone.risk_level if risk_zone else "normal",
        priority_score=priority_score,
        is_demo_seed=False,
    )
    db.add(poi)
    db.flush()

    verification = AIVerification(
        poi_id=poi.id,
        provider=triage.provider,
        model=triage.model,
        used_vision=triage.used_vision,
        credibility_score=triage.credibility_score,
        authenticity_status=triage.authenticity_status,
        estimated_depth_cm=triage.estimated_depth_cm,
        risk_boost=triage.risk_boost,
        weather_precipitation_mm=float(weather.get("current_precipitation_mm", 0.0) or 0.0),
        exif_present=forensics.exif_present,
        duplicate_detected=bool(forensics.duplicate_poi_id),
        duplicate_poi_id=forensics.duplicate_poi_id,
        forensics_json=json.dumps(forensics.to_dict()),
        summary_en=triage.summary_en,
        summary_zh=triage.summary_zh,
        recommended_action_en=triage.recommended_action_en,
        recommended_action_zh=triage.recommended_action_zh,
        fallback_reason=triage.fallback_reason,
    )
    db.add(verification)

    db.add(
        AuditLog(
            poi_id=poi.id,
            actor_role="citizen",
            actor_name=poi.reporter_name,
            action="submit_report",
            from_status=None,
            to_status="pending_review",
            note=f"Submitted report; AI triage ({triage.provider}) score={triage.credibility_score}.",
        )
    )
    db.commit()
    db.refresh(poi)
    return _serialize_poi(poi)


@app.post("/api/pois/{poi_id}/corroborate", response_model=HazardPOIRead)
def corroborate_poi(
    poi_id: str,
    body: CorroborateRequest,
    db: Session = Depends(get_db),
):
    poi = (
        db.query(HazardPOI)
        .options(joinedload(HazardPOI.verification))
        .filter(HazardPOI.id == poi_id)
        .first()
    )
    if not poi:
        raise HTTPException(status_code=404, detail="POI not found")

    token = body.device_token.strip() if body.device_token else ""
    resulting_vote: str | None = body.action
    audit_action = f"corroborate_{body.action}"
    note = ""

    if token:
        existing = (
            db.query(POIVote)
            .filter(POIVote.poi_id == poi.id, POIVote.device_token == token)
            .first()
        )
        if existing is None:
            db.add(POIVote(poi_id=poi.id, device_token=token, vote=body.action))
            if body.action == "confirm":
                poi.confirm_count += 1
                poi.priority_score = min(100, poi.priority_score + 2)
            else:
                poi.receded_count += 1
            resulting_vote = body.action
            audit_action = f"corroborate_{body.action}"
            note = f"Citizen marked '{body.action}' (confirm={poi.confirm_count}, receded={poi.receded_count})."
        elif existing.vote == body.action:
            db.delete(existing)
            if body.action == "confirm":
                poi.confirm_count = max(0, poi.confirm_count - 1)
                poi.priority_score = max(0, poi.priority_score - 2)
            else:
                poi.receded_count = max(0, poi.receded_count - 1)
            resulting_vote = None
            audit_action = f"corroborate_cancel_{body.action}"
            note = f"Citizen cancelled '{body.action}' (confirm={poi.confirm_count}, receded={poi.receded_count})."
        else:
            prev_vote = existing.vote
            existing.vote = body.action
            if body.action == "receded":
                poi.confirm_count = max(0, poi.confirm_count - 1)
                poi.receded_count += 1
                poi.priority_score = max(0, poi.priority_score - 2)
            else:
                poi.receded_count = max(0, poi.receded_count - 1)
                poi.confirm_count += 1
                poi.priority_score = min(100, poi.priority_score + 2)
            resulting_vote = body.action
            audit_action = f"corroborate_switch_{body.action}"
            note = (
                f"Citizen switched '{prev_vote}' -> '{body.action}' "
                f"(confirm={poi.confirm_count}, receded={poi.receded_count})."
            )
    else:
        if body.action == "confirm":
            poi.confirm_count += 1
            poi.priority_score = min(100, poi.priority_score + 2)
        else:
            poi.receded_count += 1
        note = f"Citizen marked '{body.action}' (confirm={poi.confirm_count}, receded={poi.receded_count})."

    db.add(
        AuditLog(
            poi_id=poi.id,
            actor_role="citizen",
            actor_name=body.actor_name.strip() or "Nearby Citizen",
            action=audit_action,
            from_status=poi.status,
            to_status=poi.status,
            note=note,
        )
    )
    db.commit()
    db.refresh(poi)
    return _serialize_poi(poi, user_vote=resulting_vote)


@app.patch("/api/pois/{poi_id}/review", response_model=HazardPOIRead)
def review_poi(
    poi_id: str,
    body: ReviewRequest,
    db: Session = Depends(get_db),
):
    poi = (
        db.query(HazardPOI)
        .options(joinedload(HazardPOI.verification))
        .filter(HazardPOI.id == poi_id)
        .first()
    )
    if not poi:
        raise HTTPException(status_code=404, detail="POI not found")

    prev_status = poi.status
    poi.status = body.status
    if body.assigned_unit is not None:
        poi.assigned_unit = body.assigned_unit.strip()

    db.add(
        AuditLog(
            poi_id=poi.id,
            actor_role=body.actor_role,
            actor_name=body.actor_name.strip() or "Moderator",
            action="status_transition",
            from_status=prev_status,
            to_status=body.status,
            note=body.note.strip() or f"Transitioned status {prev_status} -> {body.status}.",
        )
    )

    if prev_status == "pending_review" and body.status == "verified" and body.auto_broadcast:
        depth_cm = (
            poi.verification.estimated_depth_cm
            if poi.verification
            else poi.reported_depth_cm
        )
        verifier_label = body.actor_name.strip() or "Field Verifier"
        auto_adv = build_auto_verification_advisory(
            poi_title=poi.title,
            zone_name_en=poi.risk_zone_name_en,
            zone_name_zh=poi.risk_zone_name_zh,
            depth_cm=depth_cm,
            verifier_name=verifier_label,
        )
        db.add(
            ResidentAdvisory(
                city_id=poi.city_id,
                zone_id=poi.risk_zone_id,
                zone_name_en=poi.risk_zone_name_en,
                zone_name_zh=poi.risk_zone_name_zh,
                poi_id=poi.id,
                severity=auto_adv["severity"],
                title=auto_adv["title_en"],
                title_en=auto_adv["title_en"],
                title_zh=auto_adv["title_zh"],
                message=auto_adv["message_en"],
                message_en=auto_adv["message_en"],
                message_zh=auto_adv["message_zh"],
                source_role="ai_auto",
                audience="citizens_and_field",
                issued_by_unit=f"AI Auto-Alert ({verifier_label})",
            )
        )
        db.add(
            AuditLog(
                poi_id=poi.id,
                actor_role="ai_auto",
                actor_name="AI Broadcast Engine",
                action="ai_auto_broadcast",
                from_status=prev_status,
                to_status="verified",
                note=f"Auto-broadcast regional safety alert for citizens & field teams: {auto_adv['title_en']}",
            )
        )

    db.commit()
    db.refresh(poi)
    return _serialize_poi(poi)


@app.post("/api/pois/{poi_id}/retriage", response_model=HazardPOIRead)
async def retriage_poi(poi_id: str, db: Session = Depends(get_db)):
    city = get_city_profile()
    poi = (
        db.query(HazardPOI)
        .options(joinedload(HazardPOI.verification))
        .filter(HazardPOI.id == poi_id)
        .first()
    )
    if not poi:
        raise HTTPException(status_code=404, detail="POI not found")

    image_bytes: bytes | None = None
    if poi.photo_filename:
        photo_path = settings.resolved_upload_dir / poi.photo_filename
        if photo_path.exists():
            image_bytes = photo_path.read_bytes()

    existing_hashes = [
        (row.id, row.photo_dhash)
        for row in db.query(HazardPOI.id, HazardPOI.photo_dhash)
        .filter(
            HazardPOI.city_id == city.id,
            HazardPOI.id != poi.id,
            HazardPOI.photo_dhash.is_not(None),
        )
        .all()
    ]
    forensics = analyze_image_bytes(image_bytes, existing_hashes)
    risk_zone = city.match_risk_zone(poi.latitude, poi.longitude)
    weather = await fetch_live_weather(city, latitude=poi.latitude, longitude=poi.longitude)
    city_name_en = str(city.config.get("name", {}).get("en", city.id))

    triage = await run_ai_triage(
        city_name_en=city_name_en,
        title=poi.title,
        description=poi.description,
        latitude=poi.latitude,
        longitude=poi.longitude,
        reported_depth_cm=poi.reported_depth_cm,
        risk_zone=risk_zone,
        weather=weather,
        forensics=forensics,
        image_bytes=image_bytes,
    )

    if poi.verification is None:
        poi.verification = AIVerification(poi_id=poi.id)
    v = poi.verification
    v.provider = triage.provider
    v.model = triage.model
    v.used_vision = triage.used_vision
    v.credibility_score = triage.credibility_score
    v.authenticity_status = triage.authenticity_status
    v.estimated_depth_cm = triage.estimated_depth_cm
    v.risk_boost = triage.risk_boost
    v.weather_precipitation_mm = float(weather.get("current_precipitation_mm", 0.0) or 0.0)
    v.exif_present = forensics.exif_present
    v.duplicate_detected = bool(forensics.duplicate_poi_id)
    v.duplicate_poi_id = forensics.duplicate_poi_id
    v.forensics_json = json.dumps(forensics.to_dict())
    v.summary_en = triage.summary_en
    v.summary_zh = triage.summary_zh
    v.recommended_action_en = triage.recommended_action_en
    v.recommended_action_zh = triage.recommended_action_zh
    v.fallback_reason = triage.fallback_reason

    db.add(
        AuditLog(
            poi_id=poi.id,
            actor_role="command_admin",
            actor_name="AI Gateway",
            action="retriage",
            from_status=poi.status,
            to_status=poi.status,
            note=f"Re-ran AI triage with {triage.provider}/{triage.model} (score={triage.credibility_score}).",
        )
    )
    db.commit()
    db.refresh(poi)
    return _serialize_poi(poi)


@app.get("/api/audit-logs", response_model=list[AuditLogRead])
def list_audit_logs(limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)):
    logs = (
        db.query(AuditLog)
        .options(joinedload(AuditLog.poi))
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        AuditLogRead(
            id=log.id,
            poi_id=log.poi_id,
            poi_title=log.poi.title if log.poi else None,
            actor_role=log.actor_role,
            actor_name=log.actor_name,
            action=log.action,
            from_status=log.from_status,
            to_status=log.to_status,
            note=log.note,
            created_at=log.created_at,
        )
        for log in logs
    ]


def _serialize_advisory(item: ResidentAdvisory) -> ResidentAdvisoryRead:
    t_en = (item.title_en or item.title or "").strip()
    t_zh = (item.title_zh or item.title or t_en).strip()
    m_en = (item.message_en or item.message or "").strip()
    m_zh = (item.message_zh or item.message or m_en).strip()
    return ResidentAdvisoryRead(
        id=item.id,
        city_id=item.city_id,
        zone_id=item.zone_id,
        zone_name_en=item.zone_name_en,
        zone_name_zh=item.zone_name_zh,
        poi_id=item.poi_id,
        severity=item.severity,
        title=item.title or t_en,
        title_en=t_en,
        title_zh=t_zh,
        message=item.message or m_en,
        message_en=m_en,
        message_zh=m_zh,
        source_role=item.source_role or "rescue_unit",
        audience=item.audience or "citizens_and_field",
        issued_by_unit=item.issued_by_unit,
        created_at=item.created_at,
    )


@app.get("/api/advisories", response_model=list[ResidentAdvisoryRead])
def list_advisories(
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
):
    city = get_city_profile()
    items = (
        db.query(ResidentAdvisory)
        .filter(ResidentAdvisory.city_id == city.id)
        .order_by(ResidentAdvisory.created_at.desc())
        .limit(limit)
        .all()
    )
    return [_serialize_advisory(item) for item in items]


@app.post("/api/advisories/draft", response_model=AdvisoryDraftResponse)
async def draft_advisory(
    body: AdvisoryDraftRequest,
    db: Session = Depends(get_db),
):
    city = get_city_profile()
    matched_zone = None
    if body.zone_id:
        for z in city.risk_zones:
            if z.zone_id == body.zone_id:
                matched_zone = z
                break

    poi_query = db.query(HazardPOI).filter(HazardPOI.city_id == city.id)
    all_pois = poi_query.all()
    scoped_pois = (
        [p for p in all_pois if p.risk_zone_id == matched_zone.zone_id]
        if matched_zone
        else all_pois
    )
    active_pois = [p for p in scoped_pois if p.status in ("verified", "responding")]
    pending_pois = [p for p in scoped_pois if p.status == "pending_review"]
    max_depth = max(
        [
            (p.verification.estimated_depth_cm if p.verification else p.reported_depth_cm)
            for p in active_pois
        ],
        default=0,
    )
    top_titles = [
        p.title
        for p in sorted(active_pois, key=lambda x: x.priority_score, reverse=True)[:3]
    ]
    weather = await fetch_live_weather(city)
    result = await draft_advisory_with_ai(
        city_name_en=city.config.get("name", {}).get("en", city.id),
        city_name_zh=city.config.get("name", {}).get("zh", city.id),
        zone_name_en=matched_zone.name_en if matched_zone else None,
        zone_name_zh=matched_zone.name_zh if matched_zone else None,
        severity=body.severity,
        source_role=body.source_role,
        active_count=len(active_pois),
        pending_count=len(pending_pois),
        max_depth_cm=max_depth,
        precip_mm_h=float(weather.get("current_precipitation_mm", 0.0) or 0.0),
        peak_12h_mm=float(weather.get("peak_next_12h_mm", 0.0) or 0.0),
        top_titles=top_titles,
    )
    return AdvisoryDraftResponse(**result)


@app.post("/api/advisories", response_model=ResidentAdvisoryRead, status_code=201)
def create_advisory(body: ResidentAdvisoryCreate, db: Session = Depends(get_db)):
    city = get_city_profile()
    matched_zone = None
    if body.zone_id:
        for z in city.risk_zones:
            if z.zone_id == body.zone_id:
                matched_zone = z
                break

    t_en = (body.title_en or body.title or body.title_zh).strip()
    t_zh = (body.title_zh or body.title or body.title_en).strip()
    m_en = (body.message_en or body.message or body.message_zh).strip()
    m_zh = (body.message_zh or body.message or body.message_en).strip()
    if not t_en or not m_en:
        raise HTTPException(
            status_code=422,
            detail="Advisory title and message must be provided in at least one language.",
        )

    item = ResidentAdvisory(
        city_id=city.id,
        zone_id=matched_zone.zone_id if matched_zone else body.zone_id,
        zone_name_en=matched_zone.name_en if matched_zone else None,
        zone_name_zh=matched_zone.name_zh if matched_zone else None,
        poi_id=body.poi_id,
        severity=body.severity,
        title=t_en[:200],
        title_en=t_en[:200],
        title_zh=t_zh[:200],
        message=m_en,
        message_en=m_en,
        message_zh=m_zh,
        source_role=body.source_role,
        audience=body.audience,
        issued_by_unit=body.issued_by_unit.strip() or "Emergency Rescue Unit",
    )
    db.add(item)
    db.add(
        AuditLog(
            poi_id=body.poi_id,
            actor_role=body.source_role,
            actor_name=item.issued_by_unit,
            action="resident_advisory",
            from_status=None,
            to_status=body.severity,
            note=f"[{body.source_role}/{body.severity}] {item.title_en}",
        )
    )
    db.commit()
    db.refresh(item)
    return _serialize_advisory(item)


@app.get("/api/settings/ai", response_model=AISettingsRead)
def get_ai_settings():
    cfg = load_runtime_ai_config()
    return AISettingsRead(
        provider=cfg.provider,
        base_url=cfg.base_url,
        model=cfg.model,
        supports_vision=cfg.supports_vision,
        api_key_configured=bool(cfg.api_key),
        api_key_masked=mask_api_key(cfg.api_key),
        presets=AI_PROVIDER_PRESETS,
    )


@app.put("/api/settings/ai", response_model=AISettingsRead)
def update_ai_settings(body: AISettingsUpdate):
    cfg = save_runtime_ai_config(
        provider=body.provider,
        base_url=body.base_url,
        model=body.model,
        api_key=body.api_key,
        supports_vision=body.supports_vision,
    )
    return AISettingsRead(
        provider=cfg.provider,
        base_url=cfg.base_url,
        model=cfg.model,
        supports_vision=cfg.supports_vision,
        api_key_configured=bool(cfg.api_key),
        api_key_masked=mask_api_key(cfg.api_key),
        presets=AI_PROVIDER_PRESETS,
    )


@app.post("/api/settings/ai/test", response_model=AITestResponse)
async def test_ai_settings(body: AISettingsUpdate | None = None):
    current = load_runtime_ai_config()
    if body is not None:
        from app.settings import RuntimeAIConfig

        cfg = RuntimeAIConfig(
            provider=body.provider,
            base_url=body.base_url.strip().rstrip("/"),
            model=body.model.strip(),
            api_key=(current.api_key if body.api_key is None else body.api_key.strip()),
            supports_vision=body.supports_vision,
        )
    else:
        cfg = current

    ok, message, latency_ms = await test_ai_connection(cfg)
    return AITestResponse(
        ok=ok,
        provider=cfg.provider,
        model=cfg.model,
        message=message,
        latency_ms=latency_ms,
    )


@app.post("/api/demo/reset")
def reset_demo_data(db: Session = Depends(get_db)):
    city = get_city_profile(reload=True)
    count = seed_city_demo_data(db, city, force_reset=True)
    return {"status": "reset", "city_profile": city.id, "seeded_count": count}
