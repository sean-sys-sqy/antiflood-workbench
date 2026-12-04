"""End-to-end backend tests for city profile loading, spatial engine, forensics, AI fallback, and governance flow."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.city_loader import get_city_profile
from app.db import Base, get_db
from app.main import app
from app.services.seeder import seed_city_demo_data
from app.settings import RuntimeAIConfig, settings


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_antiflood.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    runtime_ai = tmp_path / "ai_runtime_config.json"

    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    monkeypatch.setattr(settings, "upload_dir", str(upload_dir))
    monkeypatch.setattr(
        "app.settings.Settings.runtime_ai_file",
        property(lambda self: runtime_ai),
    )
    monkeypatch.setattr(
        "app.services.ai_gateway.load_runtime_ai_config",
        lambda: RuntimeAIConfig(
            provider="rule-only",
            base_url="",
            model="deterministic-rules-v1",
            api_key="",
            supports_vision=False,
        ),
    )

    async def fake_weather(city, latitude=None, longitude=None):
        return {
            "source": "mock-weather",
            "offline_fallback": False,
            "latitude": latitude or 30.59,
            "longitude": longitude or 114.30,
            "temperature_c": 26.5,
            "wind_speed_kmh": 14.0,
            "current_precipitation_mm": 28.4,
            "rain_mm": 28.4,
            "peak_next_12h_mm": 34.0,
            "alert_tier": "warning",
            "thresholds_mm_h": city.rainfall_thresholds,
            "hourly_next_12h": [],
        }

    monkeypatch.setattr("app.main.fetch_live_weather", fake_weather)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    city = get_city_profile()
    db = TestingSession()
    seed_city_demo_data(db, city)
    db.close()

    with TestClient(app) as tc:
        yield tc

    app.dependency_overrides.clear()


def _make_sample_jpeg(color: tuple[int, int, int] = (30, 90, 160), draw_box: bool = True) -> bytes:
    img = Image.new("RGB", (320, 240), color)
    if draw_box:
        draw = ImageDraw.Draw(img)
        draw.rectangle([40, 120, 280, 220], fill=(10, 40, 90))
        draw.ellipse([120, 60, 200, 140], fill=(220, 220, 240))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def test_health_and_city_profile_loaded_from_yaml(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["city_profile"] == "wuhan"

    city_res = client.get("/api/config/city")
    assert city_res.status_code == 200
    payload = city_res.json()
    assert payload["profile"]["id"] == "wuhan"
    assert payload["profile"]["name"]["en"] == "Wuhan"
    assert len(payload["risk_zones"]["features"]) >= 5


def test_out_of_bounds_report_rejected(client: TestClient):
    res = client.post(
        "/api/pois",
        data={
            "title": "Far away flood",
            "description": "Outside city bbox",
            "latitude": 1.3521,
            "longitude": 103.8198,
            "reported_depth_cm": 30,
        },
    )
    assert res.status_code == 422


def test_report_upload_risk_match_dhash_dedup_and_governance_flow(client: TestClient):
    photo_bytes = _make_sample_jpeg()

    # 1. Submit inside Wuhan South Lake (Nanhu) high-risk polygon
    res1 = client.post(
        "/api/pois",
        data={
            "title": "Luoshi South Rd Bus Stop Ponding",
            "description": "Curb submerged after heavy storm",
            "latitude": 30.505,
            "longitude": 114.345,
            "reported_depth_cm": 42,
            "reporter_name": "Tester Alice",
        },
        files={"photo": ("flood1.jpg", photo_bytes, "image/jpeg")},
    )
    assert res1.status_code == 201
    poi1 = res1.json()
    assert poi1["status"] == "pending_review"
    assert poi1["risk_zone_id"].startswith("wh-nanhu")
    assert poi1["verification"]["risk_boost"] >= 30
    assert poi1["verification"]["duplicate_detected"] is False
    assert poi1["photo_url"].startswith("/uploads/")

    # 2. Citizen view hides pending_review until verified
    citizen_list = client.get("/api/pois?view=citizen").json()
    assert all(item["id"] != poi1["id"] for item in citizen_list)

    # 3. Uploading identical image triggers dHash duplicate detection
    res2 = client.post(
        "/api/pois",
        data={
            "title": "Re-uploaded old photo test",
            "description": "Testing duplicate image check",
            "latitude": 30.5500,
            "longitude": 114.3100,
            "reported_depth_cm": 25,
        },
        files={"photo": ("flood_dup.jpg", photo_bytes, "image/jpeg")},
    )
    assert res2.status_code == 201
    poi2 = res2.json()
    assert poi2["verification"]["duplicate_detected"] is True
    assert poi2["verification"]["duplicate_poi_id"] == poi1["id"]

    # 4. Moderator approves poi1 -> visible in citizen view -> citizen corroborates -> audit log recorded
    rev = client.patch(
        f"/api/pois/{poi1['id']}/review",
        json={
            "status": "verified",
            "actor_role": "field_verifier",
            "actor_name": "Verifier Bob",
            "note": "Confirmed on-site",
        },
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "verified"

    citizen_list_after = client.get("/api/pois?view=citizen").json()
    assert any(item["id"] == poi1["id"] for item in citizen_list_after)

    corr = client.post(
        f"/api/pois/{poi1['id']}/corroborate",
        json={"action": "confirm", "actor_name": "Nearby Driver"},
    )
    assert corr.status_code == 200
    assert corr.json()["confirm_count"] == 2

    logs = client.get("/api/audit-logs").json()
    assert any(l["poi_id"] == poi1["id"] and l["action"] == "status_transition" for l in logs)


def test_ai_settings_masks_api_key(client: TestClient):
    put_res = client.put(
        "/api/settings/ai",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
            "api_key": "sk-secret-demo-1234567890",
            "supports_vision": False,
        },
    )
    assert put_res.status_code == 200
    body = put_res.json()
    assert body["api_key_configured"] is True
    assert "1234567890" not in body["api_key_masked"]
    assert body["api_key_masked"].startswith("sk-s")


def test_resident_advisories_crud(client: TestClient):
    initial = client.get("/api/advisories")
    assert initial.status_code == 200
    assert isinstance(initial.json(), list)
    assert len(initial.json()) >= 2
    assert any(item["source_role"] == "governance" and item["title_zh"] for item in initial.json())

    # AI Draft endpoint produces bilingual EN+ZH title & message
    draft_res = client.post(
        "/api/advisories/draft",
        json={
            "zone_id": "wh-nanhu",
            "severity": "warning",
            "source_role": "governance",
            "audience": "all",
        },
    )
    assert draft_res.status_code == 200
    draft = draft_res.json()
    assert draft["title_en"] and draft["title_zh"]
    assert draft["message_en"] and draft["message_zh"]

    created = client.post(
        "/api/advisories",
        json={
            "zone_id": "wh-nanhu",
            "severity": "evacuate",
            "title_en": "Move vehicles out of South Lake basement garages",
            "title_zh": "南湖片区地库紧急挪车提示",
            "message_en": "Rising runoff detected; rescue boat crew deploying to Nanhu underpass.",
            "message_zh": "水位持续上涨，救援艇已赶赴南湖涵洞，请尽快将低洼地库车辆移至高处。",
            "source_role": "governance",
            "audience": "all",
            "issued_by_unit": "Flood Command Center",
        },
    )
    assert created.status_code == 201
    data = created.json()
    assert data["severity"] == "evacuate"
    assert data["zone_id"] == "wh-nanhu"
    assert data["source_role"] == "governance"
    assert data["title_zh"] == "南湖片区地库紧急挪车提示"

    listing = client.get("/api/advisories").json()
    assert any(item["id"] == data["id"] for item in listing)

    # Verifying a pending POI automatically emits an ai_auto bilingual broadcast
    pending_pois = [p for p in client.get("/api/pois?view=workbench").json() if p["status"] == "pending_review"]
    assert len(pending_pois) >= 1
    p_pending = pending_pois[0]
    ver_res = client.patch(
        f"/api/pois/{p_pending['id']}/review",
        json={
            "status": "verified",
            "actor_role": "field_verifier",
            "actor_name": "Grid Verifier #1",
        },
    )
    assert ver_res.status_code == 200
    after_advs = client.get("/api/advisories").json()
    assert any(a["poi_id"] == p_pending["id"] and a["source_role"] == "ai_auto" for a in after_advs)


def test_corroborate_mutual_exclusion_switch_and_cancel(client: TestClient):
    pois = client.get("/api/pois?view=citizen").json()
    assert len(pois) >= 1
    target = pois[0]
    poi_id = target["id"]
    c0 = target["confirm_count"]
    r0 = target["receded_count"]
    token = "dev-test-mutex-001"

    # 1. Confirm increments confirm_count and sets user_vote = 'confirm'
    r1 = client.post(
        f"/api/pois/{poi_id}/corroborate",
        json={"action": "confirm", "device_token": token},
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["confirm_count"] == c0 + 1
    assert d1["receded_count"] == r0
    assert d1["user_vote"] == "confirm"

    # 2. Switching to 'receded' decrements confirm_count (-1) and increments receded_count (+1)
    r2 = client.post(
        f"/api/pois/{poi_id}/corroborate",
        json={"action": "receded", "device_token": token},
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["confirm_count"] == c0
    assert d2["receded_count"] == r0 + 1
    assert d2["user_vote"] == "receded"

    # 3. Clicking 'receded' again toggles it off and decrements receded_count back to baseline
    r3 = client.post(
        f"/api/pois/{poi_id}/corroborate",
        json={"action": "receded", "device_token": token},
    )
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["confirm_count"] == c0
    assert d3["receded_count"] == r0
    assert d3["user_vote"] is None

    # 4. Voting again persists user_vote in GET /api/pois?device_token=...
    client.post(
        f"/api/pois/{poi_id}/corroborate",
        json={"action": "confirm", "device_token": token},
    )
    listed = client.get(f"/api/pois?view=citizen&device_token={token}").json()
    matched = next(item for item in listed if item["id"] == poi_id)
    assert matched["user_vote"] == "confirm"
    assert matched["confirm_count"] == c0 + 1


def test_spatial_temporal_clustering_within_100m(client: TestClient):
    res1 = client.post(
        "/api/pois",
        data={
            "title": "Clustered Intersection A",
            "description": "First citizen submission",
            "latitude": 30.5200,
            "longitude": 114.3600,
            "reported_depth_cm": 32,
            "reporter_name": "Resident #1",
        },
    )
    assert res1.status_code == 201
    p1 = res1.json()
    assert p1["clustered_into_existing"] is False
    assert p1["report_count"] == 1

    # Second submission ~35m away clusters into p1 instead of creating duplicate POI
    res2 = client.post(
        "/api/pois",
        data={
            "title": "Duplicate angle of Intersection A",
            "description": "Second photo 35m away",
            "latitude": 30.5203,
            "longitude": 114.3601,
            "reported_depth_cm": 48,
            "reporter_name": "Resident #2",
        },
    )
    assert res2.status_code == 201
    p2 = res2.json()
    assert p2["id"] == p1["id"]
    assert p2["clustered_into_existing"] is True
    assert p2["report_count"] == 2
    assert p2["confirm_count"] == 2
    assert p2["reported_depth_cm"] == 48

    reports = client.get(f"/api/pois/{p1['id']}/reports").json()
    assert len(reports) == 2


def test_sos_fast_track_priority_and_pii_masking(client: TestClient):
    sos = client.post(
        "/api/pois",
        data={
            "title": "Stalled van with elderly passenger",
            "description": "Water rising fast near subway ramp",
            "latitude": 30.5450,
            "longitude": 114.3300,
            "reported_depth_cm": 75,
            "reporter_name": "Caller Lin",
            "report_track": "sos_emergency",
            "contact_phone": "13812345678",
        },
    )
    assert sos.status_code == 201
    body = sos.json()
    assert body["report_track"] == "sos_emergency"
    assert body["priority_score"] == 100
    assert body["sla_escalated"] is True
    assert body["sos_contact_masked"] == "138****5678"

    # Public citizen view MUST strip sos_contact_masked even if SOS verified later
    client.patch(
        f"/api/pois/{body['id']}/review",
        json={"status": "verified", "actor_role": "field_verifier", "actor_name": "V1"},
    )
    citizen_list = client.get("/api/pois?view=citizen").json()
    pub_sos = next(p for p in citizen_list if p["id"] == body["id"])
    assert pub_sos["sos_contact_masked"] is None


def test_dispatch_optimistic_locking_409_and_release(client: TestClient):
    verified_pois = [
        p for p in client.get("/api/pois?view=workbench").json() if p["status"] == "verified"
    ]
    assert len(verified_pois) >= 1
    poi = verified_pois[0]
    v0 = poi["version"]

    # Rescue Unit 1 claims dispatch with expected_version = v0
    claim1 = client.patch(
        f"/api/pois/{poi['id']}/review",
        json={
            "status": "responding",
            "actor_role": "rescue_unit",
            "actor_name": "Squad Alpha",
            "assigned_unit": "Squad Alpha",
            "expected_version": v0,
        },
    )
    assert claim1.status_code == 200
    assert claim1.json()["version"] == v0 + 1

    # Stale concurrent claim with outdated expected_version = v0 fails with 409 Conflict
    stale_claim = client.patch(
        f"/api/pois/{poi['id']}/review",
        json={
            "status": "responding",
            "actor_role": "rescue_unit",
            "actor_name": "Squad Beta",
            "assigned_unit": "Squad Beta",
            "expected_version": v0,
        },
    )
    assert stale_claim.status_code == 409

    # Rescue Unit 1 releases dispatch back to verified pool using current version
    release = client.patch(
        f"/api/pois/{poi['id']}/review",
        json={
            "status": "verified",
            "actor_role": "rescue_unit",
            "actor_name": "Squad Alpha",
            "assigned_unit": "",
            "expected_version": v0 + 1,
        },
    )
    assert release.status_code == 200
    assert release.json()["status"] == "verified"
    assert release.json()["assigned_unit"] == ""


def test_receded_quorum_auto_resolution_and_responding_guard(client: TestClient):
    # Create & verify a fresh POI with confirm_count = 1
    created = client.post(
        "/api/pois",
        data={
            "title": "Shallow street receding test",
            "latitude": 30.5120,
            "longitude": 114.3710,
            "reported_depth_cm": 18,
        },
    ).json()
    client.patch(
        f"/api/pois/{created['id']}/review",
        json={"status": "verified", "actor_role": "field_verifier", "actor_name": "Verifier"},
    )

    # 3 distinct citizen devices mark receded (receded=3 > confirm=1) -> auto-resolves!
    for idx in range(3):
        res = client.post(
            f"/api/pois/{created['id']}/corroborate",
            json={"action": "receded", "device_token": f"quorum-dev-{idx}"},
        )
        assert res.status_code == 200
        last_body = res.json()

    assert last_body["receded_count"] == 3
    assert last_body["status"] == "resolved"

    # Guard: responding POI must NOT auto-close even with 3 receded votes
    responding = [
        p for p in client.get("/api/pois?view=workbench").json() if p["status"] == "responding"
    ][0]
    for idx in range(3):
        r_resp = client.post(
            f"/api/pois/{responding['id']}/corroborate",
            json={"action": "receded", "device_token": f"resp-guard-{idx}"},
        )
        assert r_resp.status_code == 200
        assert r_resp.json()["status"] == "responding"


def test_earth_layers_and_dynamic_impact_calculation(client: TestClient):
    layers = client.get("/api/earth/layers").json()
    assert layers["communities_count"] == 10
    assert layers["pop_grid_cells"] == 18
    assert layers["data_source"] == "city_profile"

    low = client.get("/api/earth/impact?return_period=5").json()
    med = client.get("/api/earth/impact?return_period=20").json()
    high = client.get("/api/earth/impact?return_period=100").json()
    assert (
        low["totals"]["exposed_households"]
        < med["totals"]["exposed_households"]
        < high["totals"]["exposed_households"]
    )
    assert high["totals"]["exposed_population"] > med["totals"]["exposed_population"]
    assert high["totals"]["exposed_communities"] >= low["totals"]["exposed_communities"]
    assert {p["period_years"] for p in high["by_return_period"]} == {5, 20, 100}

    rainy = client.get("/api/earth/impact?return_period=20&rain_mm=50").json()
    dry = client.get("/api/earth/impact?return_period=20&rain_mm=0").json()
    rainy_scores = {c["community_id"]: c["risk_score"] for c in rainy["communities"]}
    for c in dry["communities"]:
        assert rainy_scores[c["community_id"]] >= c["risk_score"]
    assert any(c["active_poi_count"] > 0 for c in dry["communities"])
    assert len(dry["communities_geojson"]["features"]) == 10
    assert len(dry["population_grid_geojson"]["features"]) == 18


def test_import_and_reset_custom_communities_geojson(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    override = tmp_path / "earth_overrides" / "communities.geojson"
    monkeypatch.setattr("app.city_loader.communities_override_path", lambda pid: override)
    monkeypatch.setattr("app.services.earth_intel.communities_override_path", lambda pid: override)

    good = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name_en": "Custom Estate", "households": 500, "population": 1400},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [[114.30, 30.50], [114.31, 30.50], [114.31, 30.51], [114.30, 30.51], [114.30, 30.50]]
                    ],
                },
            }
        ],
    }
    bad = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[1.0, 1.0], [1.1, 1.0], [1.1, 1.1], [1.0, 1.1], [1.0, 1.0]]],
                },
            }
        ],
    }
    try:
        assert client.post("/api/earth/import-communities", json=bad).status_code == 422
        res = client.post("/api/earth/import-communities", json=good)
        assert res.status_code == 200
        assert res.json()["communities_count"] == 1
        layers = client.get("/api/earth/layers").json()
        assert layers["communities_count"] == 1
        assert layers["data_source"] == "municipal_override"
    finally:
        reset = client.post("/api/earth/reset-communities")
        assert reset.status_code == 200
    assert client.get("/api/earth/layers").json()["communities_count"] == 10


def test_photo_privacy_sanitization_strips_exif_and_records_badge(client: TestClient):
    img = Image.new("RGB", (320, 240), (30, 90, 160))
    exif = Image.Exif()
    exif[0x010F] = "SecretCameraMaker"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    raw = buf.getvalue()
    assert len(Image.open(io.BytesIO(raw)).getexif()) > 0

    res = client.post(
        "/api/pois",
        data={
            "title": "Privacy test ponding",
            "description": "Photo with embedded EXIF",
            "latitude": 30.5500,
            "longitude": 114.3100,
            "reported_depth_cm": 20,
        },
        files={"photo": ("privacy.jpg", raw, "image/jpeg")},
    )
    assert res.status_code == 201
    poi = res.json()
    forensics = poi["verification"]["forensics"]
    assert forensics["privacy_sanitized"] is True
    assert forensics["exif_stripped"] is True
    stored = settings.resolved_upload_dir / poi["photo_url"].split("/")[-1]
    assert len(Image.open(stored).getexif()) == 0


def test_field_geofence_scope_enforcement(client: TestClient):
    pois = client.get("/api/pois").json()
    target = next(p for p in pois if p["status"] == "verified" and p["risk_zone_id"])

    blocked = client.patch(
        f"/api/pois/{target['id']}/review",
        json={
            "status": "responding",
            "actor_role": "rescue_unit",
            "actor_name": "Rescue Alpha",
            "actor_zone_id": "some-other-basin",
        },
    )
    assert blocked.status_code == 403

    admin = client.patch(
        f"/api/pois/{target['id']}/review",
        json={
            "status": "responding",
            "actor_role": "command_admin",
            "actor_name": "Admin",
            "actor_zone_id": "some-other-basin",
        },
    )
    assert admin.status_code == 200

    allowed = client.patch(
        f"/api/pois/{target['id']}/review",
        json={
            "status": "resolved",
            "actor_role": "rescue_unit",
            "actor_name": "Rescue Alpha",
            "actor_zone_id": target["risk_zone_id"],
        },
    )
    assert allowed.status_code == 200
