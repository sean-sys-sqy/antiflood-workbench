"""City demo seeder loading exclusively from active city profile's demo-seed.json."""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app.city_loader import CityProfile
from app.models import (
    AIVerification,
    AuditLog,
    CitizenReport,
    HazardPOI,
    POIVote,
    ResidentAdvisory,
)


def seed_city_demo_data(db: Session, city: CityProfile, force_reset: bool = False) -> int:
    if force_reset:
        db.query(POIVote).delete()
        db.query(CitizenReport).delete()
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
                title_zh=str(item["title_zh"]) if item.get("title_zh") else None,
                description=str(item.get("description", "")),
                description_zh=str(item["description_zh"]) if item.get("description_zh") else None,
                latitude=lat,
                longitude=lng,
                reported_depth_cm=depth,
                status=str(item.get("status", "verified")),
                reporter_name=str(item.get("reporter_name", "Demo Citizen")),
                reporter_name_zh=str(item["reporter_name_zh"]) if item.get("reporter_name_zh") else None,
                assigned_unit=str(item.get("assigned_unit", "")),
                assigned_unit_zh=str(item["assigned_unit_zh"]) if item.get("assigned_unit_zh") else None,
                confirm_count=int(item.get("confirm_count", 1)),
                receded_count=int(item.get("receded_count", 0)),
                risk_zone_id=zone.zone_id if zone else None,
                risk_zone_name_en=zone.name_en if zone else None,
                risk_zone_name_zh=zone.name_zh if zone else None,
                risk_level=zone.risk_level if zone else "normal",
                priority_score=priority_score,
                is_demo_seed=True,
                report_track=str(item.get("report_track", "standard_flood")),
                report_count=1,
                version=1,
            )
            db.add(poi)
            db.flush()

            db.add(
                CitizenReport(
                    poi_id=poi.id,
                    reporter_name=poi.reporter_name,
                    description=poi.description,
                    latitude=lat,
                    longitude=lng,
                    reported_depth_cm=depth,
                    report_track=poi.report_track,
                )
            )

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
                    actor_name_zh="城市配置加载器",
                    action="seed_demo_poi",
                    from_status=None,
                    to_status=poi.status,
                    note=f"Loaded sample POI from profile '{city.id}'.",
                    note_zh=f"已从城市配置包「{city.id}」初始化演示积水点位。",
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
        city_en = city.config.get("name", {}).get("en", city.id)
        city_zh = city.config.get("name", {}).get("zh", city_en)
        gov_title_en = f"[{city_en}] Municipal Flood Readiness & Basin Watch"
        gov_title_zh = f"【{city_zh}】城市防涝指挥部强降雨与低洼片区值守通告"
        gov_msg_en = (
            f"Priority monitoring is active across {target_zone.name_en} and adjacent low-lying basins. "
            "Field verifiers and drainage crews are deployed; citizens please report curb ponding and avoid flooded underpasses."
        )
        gov_msg_zh = (
            f"{target_zone.name_zh}及周边易涝低洼片区已启动重点值守。一线核验员与市政排涝队伍正在协同排查，"
            "请市民注意出行安全、远离积水涵洞并随时上报新发现的积水点。"
        )
        db.add(
            ResidentAdvisory(
                city_id=city.id,
                zone_id=target_zone.zone_id,
                zone_name_en=target_zone.name_en,
                zone_name_zh=target_zone.name_zh,
                severity="warning",
                title=gov_title_en,
                title_en=gov_title_en,
                title_zh=gov_title_zh,
                message=gov_msg_en,
                message_en=gov_msg_en,
                message_zh=gov_msg_zh,
                source_role="governance",
                audience="all",
                issued_by_unit="Flood Command Center",
                issued_by_unit_zh="城市防汛应急指挥中心",
            )
        )

        rescue_title_en = f"Low-Clearance Detour: {target_zone.name_en}"
        rescue_title_zh = f"低底盘绕行与地库挪车提示：{target_zone.name_zh}"
        rescue_msg_en = (
            f"Drainage crews are monitoring ponding in {target_zone.name_en}. "
            "Avoid underpasses and move parked vehicles from basement ramps."
        )
        rescue_msg_zh = (
            f"救援排涝力量正在{target_zone.name_zh}持续抽排作业。请车辆避开下穿通道，"
            "低洼地库车主注意提前挪车。"
        )
        db.add(
            ResidentAdvisory(
                city_id=city.id,
                zone_id=target_zone.zone_id,
                zone_name_en=target_zone.name_en,
                zone_name_zh=target_zone.name_zh,
                severity="detour",
                title=rescue_title_en,
                title_en=rescue_title_en,
                title_zh=rescue_title_zh,
                message=rescue_msg_en,
                message_en=rescue_msg_en,
                message_zh=rescue_msg_zh,
                source_role="rescue_unit",
                audience="citizens_and_field",
                issued_by_unit="Emergency Rescue Unit",
                issued_by_unit_zh="应急排水救援队",
            )
        )

    db.commit()
    return created
