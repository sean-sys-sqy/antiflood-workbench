"""City demo seeder loading exclusively from active city profile's demo-seed.json."""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app.city_loader import CityProfile
from app.models import AIVerification, AuditLog, HazardPOI, POIVote, ResidentAdvisory


def seed_city_demo_data(db: Session, city: CityProfile, force_reset: bool = False) -> int:
    if force_reset:
        db.query(POIVote).delete()
        db.query(AuditLog).delete()
        db.query(AIVerification).delete()
        db.query(HazardPOI).delete()
        db.query(ResidentAdvisory).delete()
        db.commit()

    existing_count = db.query(HazardPOI).filter(HazardPOI.city_id == city.id).count()
    created = 0
    if existing_count == 0:
        for item in city.demo_seed:
            lat = float(item["latitude"])
            lng = float(item["longitude"])
            depth = int(item.get("reported_depth_cm", 20))
            zone = city.match_risk_zone(lat, lng)
            risk_boost = zone.priority_boost if zone else 0
            priority_score = min(100, 45 + (depth // 2) + risk_boost)

            poi = HazardPOI(
                city_id=city.id,
                title=str(item["title"]),
                description=str(item.get("description", "")),
                latitude=lat,
                longitude=lng,
                reported_depth_cm=depth,
                status=str(item.get("status", "verified")),
                reporter_name=str(item.get("reporter_name", "Demo Citizen")),
                assigned_unit=str(item.get("assigned_unit", "")),
                confirm_count=int(item.get("confirm_count", 1)),
                receded_count=int(item.get("receded_count", 0)),
                risk_zone_id=zone.zone_id if zone else None,
                risk_zone_name_en=zone.name_en if zone else None,
                risk_zone_name_zh=zone.name_zh if zone else None,
                risk_level=zone.risk_level if zone else "normal",
                priority_score=priority_score,
                is_demo_seed=True,
            )
            db.add(poi)
            db.flush()

            verification = AIVerification(
                poi_id=poi.id,
                provider="demo-seed",
                model="city-profile-baseline",
                used_vision=False,
                credibility_score=int(item.get("credibility_score", 85)),
                authenticity_status=str(item.get("authenticity_status", "likely_authentic")),
                estimated_depth_cm=depth,
                risk_boost=risk_boost,
                weather_precipitation_mm=18.5,
                exif_present=bool(item.get("exif_present", False)),
                duplicate_detected=bool(item.get("duplicate_detected", False)),
                forensics_json=json.dumps(item.get("forensics", {"demo_seed": True})),
                summary_en=str(item.get("ai_summary_en", "")),
                summary_zh=str(item.get("ai_summary_zh", "")),
                recommended_action_en=str(item.get("recommended_action_en", "")),
                recommended_action_zh=str(item.get("recommended_action_zh", "")),
            )
            db.add(verification)

            db.add(
                AuditLog(
                    poi_id=poi.id,
                    actor_role="system_seed",
                    actor_name="City Profile Loader",
                    action="seed_demo_poi",
                    from_status=None,
                    to_status=poi.status,
                    note=f"Loaded sample POI from profile '{city.id}'.",
                )
            )
            created += 1

    existing_advisories = (
        db.query(ResidentAdvisory).filter(ResidentAdvisory.city_id == city.id).count()
    )
    if existing_advisories == 0 and city.risk_zones:
        high_zones = [
            z
            for z in city.risk_zones
            if z.properties.get("risk_tier", z.risk_level) in ("very_high", "high")
        ]
        target_zone = sorted(
            high_zones or city.risk_zones,
            key=lambda z: z.priority_boost,
            reverse=True,
        )[0]
        db.add(
            ResidentAdvisory(
                city_id=city.id,
                zone_id=target_zone.zone_id,
                zone_name_en=target_zone.name_en,
                zone_name_zh=target_zone.name_zh,
                severity="detour",
                title=f"Low-Clearance Detour: {target_zone.name_en}",
                message=(
                    f"Drainage crews are monitoring ponding in {target_zone.name_en}. "
                    "Avoid underpasses and move parked vehicles from basement ramps."
                ),
                issued_by_unit="Emergency Rescue Unit",
            )
        )

    db.commit()
    return created
