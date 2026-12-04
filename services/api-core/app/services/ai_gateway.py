"""Pluggable OpenAI-compatible AI Triage Gateway (DeepSeek, OpenAI, Gemini, Qwen, Ollama, Rule-Only)."""

from __future__ import annotations

import base64
import json
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx

from app.city_loader import RiskZoneFeature
from app.services.forensics import ForensicsResult
from app.settings import RuntimeAIConfig, load_runtime_ai_config


@dataclass
class TriageOutput:
    provider: str
    model: str
    used_vision: bool
    credibility_score: int
    authenticity_status: str
    estimated_depth_cm: int
    risk_boost: int
    summary_en: str
    summary_zh: str
    recommended_action_en: str
    recommended_action_zh: str
    fallback_reason: str | None = None


def _extract_json_block(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL)
    if fenced:
        cleaned = fenced.group(1)
    else:
        brace_match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(0)
    return json.loads(cleaned)


def _deterministic_baseline(
    *,
    title: str,
    description: str,
    reported_depth_cm: int,
    risk_zone: RiskZoneFeature | None,
    weather: dict[str, Any],
    forensics: ForensicsResult,
) -> TriageOutput:
    score = 62
    if forensics.valid_image:
        score += 12
    if forensics.exif_present:
        score += 6
    if forensics.duplicate_poi_id:
        score -= 35

    precip = float(weather.get("current_precipitation_mm", 0.0) or 0.0)
    peak = float(weather.get("peak_next_12h_mm", 0.0) or 0.0)
    if max(precip, peak) >= 5.0:
        score += 8

    risk_boost = risk_zone.priority_boost if risk_zone else 0
    if risk_zone:
        score += min(12, risk_boost // 2)

    score = max(10, min(96, score))

    if forensics.duplicate_poi_id:
        auth_status = "duplicate_suspected"
    elif score >= 75:
        auth_status = "likely_authentic"
    elif score >= 50:
        auth_status = "needs_review"
    else:
        auth_status = "low_confidence"

    zone_en = risk_zone.name_en if risk_zone else "general urban zone"
    zone_zh = risk_zone.name_zh if risk_zone else "常规城区"
    dup_note_en = (
        f" Potential duplicate image matched (POI {forensics.duplicate_poi_id[:8]})."
        if forensics.duplicate_poi_id
        else ""
    )
    dup_note_zh = (
        f" 检测到疑似历史重复图片（关联点位 {forensics.duplicate_poi_id[:8]}）。"
        if forensics.duplicate_poi_id
        else ""
    )

    summary_en = (
        f"Rule-based triage for '{title}': located in {zone_en} "
        f"(+{risk_boost} priority boost), reported depth {reported_depth_cm} cm, "
        f"live rainfall {precip:.1f} mm/h.{dup_note_en}"
    )
    summary_zh = (
        f"规则初筛研判「{title}」：位于{zone_zh}（+{risk_boost} 优先级加权），"
        f"上报水深约 {reported_depth_cm} cm，实况降水 {precip:.1f} mm/h。{dup_note_zh}"
    )

    if reported_depth_cm >= 40:
        action_en = "Dispatch field verifier immediately; warn low-clearance vehicles and restrict underpass access."
        action_zh = "建议立即指派现场核验员复核并前置警示牌，提示低底盘车辆绕行地下通道与低洼路段。"
    elif reported_depth_cm >= 20:
        action_en = "Queue for district verifier check and monitor drainage grate clearance."
        action_zh = "推送至辖区核验队列复核，并排查周边雨水箅子是否堵塞。"
    else:
        action_en = "Monitor street runoff progression and invite nearby citizen corroboration."
        action_zh = "保持关注路面径流变化，可邀请周边市民点击互证确认是否退水。"

    return TriageOutput(
        provider="rule-only",
        model="deterministic-rules-v1",
        used_vision=False,
        credibility_score=score,
        authenticity_status=auth_status,
        estimated_depth_cm=reported_depth_cm,
        risk_boost=risk_boost,
        summary_en=summary_en,
        summary_zh=summary_zh,
        recommended_action_en=action_en,
        recommended_action_zh=action_zh,
    )


async def run_ai_triage(
    *,
    city_name_en: str,
    title: str,
    description: str,
    latitude: float,
    longitude: float,
    reported_depth_cm: int,
    risk_zone: RiskZoneFeature | None,
    weather: dict[str, Any],
    forensics: ForensicsResult,
    image_bytes: bytes | None = None,
    image_mime: str = "image/jpeg",
    config_override: RuntimeAIConfig | None = None,
) -> TriageOutput:
    """Run local forensics + weather + risk boost, then enrich via configured OpenAI-compatible AI."""
    baseline = _deterministic_baseline(
        title=title,
        description=description,
        reported_depth_cm=reported_depth_cm,
        risk_zone=risk_zone,
        weather=weather,
        forensics=forensics,
    )

    cfg = config_override or load_runtime_ai_config()
    if cfg.provider == "rule-only" or not cfg.base_url:
        return baseline

    if cfg.provider != "ollama" and not cfg.api_key:
        baseline.fallback_reason = (
            f"No API key configured for '{cfg.provider}'; executed Rule-Only fallback."
        )
        return baseline

    system_prompt = (
        "You are an urban flood triage specialist assisting civic emergency moderators. "
        "Evaluate the citizen report using the provided spatial risk zone, Open-Meteo rainfall, "
        "and local image forensics (note: mobile browsers commonly strip EXIF metadata, so missing EXIF "
        "alone does NOT mean a photo is fake). Return ONLY valid JSON with keys: "
        "credibility_score (integer 0-100), authenticity_status "
        "('likely_authentic' | 'needs_review' | 'duplicate_suspected' | 'low_confidence'), "
        "estimated_depth_cm (integer), summary_en (concise 1-2 sentences), "
        "summary_zh (concise 1-2 sentences in Simplified Chinese), "
        "recommended_action_en (1 actionable sentence), recommended_action_zh (1 actionable sentence in Chinese)."
    )

    evidence_payload = {
        "city": city_name_en,
        "report": {
            "title": title,
            "description": description,
            "coordinates": {"lat": latitude, "lng": longitude},
            "citizen_reported_depth_cm": reported_depth_cm,
        },
        "spatial_risk_zone": (
            {
                "zone_id": risk_zone.zone_id,
                "name_en": risk_zone.name_en,
                "risk_level": risk_zone.risk_level,
                "twi_score": risk_zone.twi_score,
                "priority_boost": risk_zone.priority_boost,
            }
            if risk_zone
            else None
        ),
        "live_weather": {
            "current_precipitation_mm": weather.get("current_precipitation_mm"),
            "peak_next_12h_mm": weather.get("peak_next_12h_mm"),
            "alert_tier": weather.get("alert_tier"),
        },
        "local_forensics": forensics.to_dict(),
    }

    user_text = (
        "Analyze this flood incident report and return strict JSON:\n"
        + json.dumps(evidence_payload, ensure_ascii=False)
    )

    use_vision = bool(cfg.supports_vision and image_bytes and forensics.valid_image)
    if use_vision and image_bytes is not None:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        user_content: Any = [
            {"type": "text", "text": user_text},
            {
                "type": "image_url",
                "image_url": {"url": f"data:{image_mime};base64,{b64}"},
            },
        ]
    else:
        user_content = user_text

    headers = {"Content-Type": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"

    request_body: dict[str, Any] = {
        "model": cfg.model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        "temperature": 0.2,
    }
    if cfg.provider in {"deepseek", "openai"}:
        request_body["response_format"] = {"type": "json_object"}

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                f"{cfg.base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json=request_body,
            )
            resp.raise_for_status()
            data = resp.json()

        raw_content = data["choices"][0]["message"]["content"]
        parsed = _extract_json_block(raw_content)

        return TriageOutput(
            provider=cfg.provider,
            model=cfg.model,
            used_vision=use_vision,
            credibility_score=max(
                0, min(100, int(parsed.get("credibility_score", baseline.credibility_score)))
            ),
            authenticity_status=str(
                parsed.get("authenticity_status", baseline.authenticity_status)
            ),
            estimated_depth_cm=max(
                0, min(500, int(parsed.get("estimated_depth_cm", baseline.estimated_depth_cm)))
            ),
            risk_boost=baseline.risk_boost,
            summary_en=str(parsed.get("summary_en") or baseline.summary_en),
            summary_zh=str(parsed.get("summary_zh") or baseline.summary_zh),
            recommended_action_en=str(
                parsed.get("recommended_action_en") or baseline.recommended_action_en
            ),
            recommended_action_zh=str(
                parsed.get("recommended_action_zh") or baseline.recommended_action_zh
            ),
            fallback_reason=None,
        )
    except Exception as exc:
        baseline.fallback_reason = (
            f"Provider '{cfg.provider}' ({cfg.model}) call failed ({exc}); used Rule-Only fallback."
        )
        return baseline


async def test_ai_connection(cfg: RuntimeAIConfig) -> tuple[bool, str, int]:
    """Perform a lightweight 1-turn OpenAI-compatible health ping."""
    if cfg.provider == "rule-only":
        return True, "Rule-Only mode active (no external AI API required).", 0

    if cfg.provider != "ollama" and not cfg.api_key:
        return False, f"API key is empty for provider '{cfg.provider}'.", 0

    headers = {"Content-Type": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"

    payload = {
        "model": cfg.model,
        "messages": [
            {"role": "user", "content": "Reply with exactly: OK"}
        ],
        "max_tokens": 8,
        "temperature": 0,
    }
    started = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{cfg.base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json=payload,
            )
            elapsed_ms = int((time.monotonic() - started) * 1000)
            if resp.status_code >= 400:
                return False, f"HTTP {resp.status_code}: {resp.text[:240]}", elapsed_ms
            data = resp.json()
            reply = data["choices"][0]["message"]["content"].strip()
            return True, f"Connected ({cfg.provider}/{cfg.model}): '{reply[:40]}'", elapsed_ms
    except Exception as exc:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return False, f"Connection error: {exc}", elapsed_ms


def depth_body_height_hint(depth_cm: int) -> tuple[str, str]:
    if depth_cm < 15:
        return ("ankle-deep", "约到脚踝高度")
    if depth_cm < 30:
        return ("mid-calf depth", "约到小腿肚位置")
    if depth_cm < 50:
        return ("knee-high", "约到成年人膝盖高度")
    return ("above-knee to waist-deep", "已超膝盖甚至齐腰深")


def build_auto_verification_advisory(
    *,
    poi_title: str,
    zone_name_en: str | None,
    zone_name_zh: str | None,
    depth_cm: int,
    verifier_name: str,
) -> dict[str, str]:
    body_en, body_zh = depth_body_height_hint(depth_cm)
    area_en = zone_name_en or "local drainage corridor"
    area_zh = zone_name_zh or "当前排水片区"
    severity = "evacuate" if depth_cm >= 50 else ("warning" if depth_cm >= 30 else "detour")

    title_en = f"Verified Flood Alert ({depth_cm} cm · {body_en}): {poi_title}"
    title_zh = f"AI 核实自动预警（{depth_cm} cm · {body_zh}）：{poi_title}"
    message_en = (
        f"Field verifier ({verifier_name}) confirmed ponding at {poi_title} in {area_en} "
        f"(est. {depth_cm} cm, {body_en}). Citizens: avoid entering and reroute. "
        f"Rescue & Field teams: coordinate pump deployment and perimeter cones."
    )
    message_zh = (
        f"经现场核验员（{verifier_name}）实地确认，{area_zh}「{poi_title}」存在积水"
        f"（约 {depth_cm} cm，{body_zh}）。请周边市民远离避开并提前绕行；"
        f"请辖区应急救援队及巡查人员注意现场防护并视情前往抽排警戒。"
    )
    return {
        "severity": severity,
        "title_en": title_en[:200],
        "title_zh": title_zh[:200],
        "message_en": message_en,
        "message_zh": message_zh,
    }


async def draft_advisory_with_ai(
    *,
    city_name_en: str,
    city_name_zh: str,
    zone_name_en: str | None,
    zone_name_zh: str | None,
    severity: str,
    source_role: str,
    active_count: int,
    pending_count: int,
    max_depth_cm: int,
    precip_mm_h: float,
    peak_12h_mm: float,
    top_titles: list[str],
) -> dict[str, Any]:
    area_en = zone_name_en or f"{city_name_en} Citywide"
    area_zh = zone_name_zh or f"{city_name_zh}全市"
    body_en, body_zh = depth_body_height_hint(max_depth_cm or 30)
    spots_str = "; ".join(top_titles[:3]) if top_titles else "key low-lying corridors"

    sev_en = {
        "evacuate": "Urgent Flood Avoidance & Vehicle Relocation",
        "warning": "Urban Waterlogging Safety Bulletin",
        "detour": "Traffic Detour & Drainage Operations Notice",
    }.get(severity, "Urban Flood Advisory")
    sev_zh = {
        "evacuate": "紧急避险与地库挪车通告",
        "warning": "城市内涝积水安全预警",
        "detour": "积水路段绕行与排涝提示",
    }.get(severity, "内涝安全广播")

    depth_part_en = (
        f"Peak flood depth has reached ~{max_depth_cm} cm ({body_en}) across corridors including {spots_str}."
        if active_count > 0
        else "Monitoring teams remain on standby across low-lying pockets."
    )
    depth_part_zh = (
        f"最大积水深度约 {max_depth_cm} cm（{body_zh}），重点涉及片区请查看地图活跃点位。"
        if active_count > 0
        else "各低洼易涝片区监测队伍已进入值守状态。"
    )

    draft_en = {
        "title_en": f"[{area_en}] {sev_en}",
        "title_zh": f"【{area_zh}】{sev_zh}",
        "message_en": (
            f"{active_count} active verified/responding flood spot(s) and {pending_count} pending verification in {area_en} "
            f"(live rain {precip_mm_h:.1f} mm/h, 12h peak {peak_12h_mm:.1f} mm). {depth_part_en} "
            "Avoid underpasses, stay clear of submerged manholes, and wait at least 1 hour after rain eases before passing."
        ),
        "message_zh": (
            f"{area_zh}当前共有 {active_count} 处活跃积水点（已核实或处置中）及 {pending_count} 处待核验上报"
            f"（实况降雨 {precip_mm_h:.1f} mm/h，12小时峰值 {peak_12h_mm:.1f} mm）。{depth_part_zh}"
            "请市民切勿涉水通过下穿涵洞，远离井盖与积水区域，建议雨势减弱排涝约 1 小时后再通行。"
        ),
    }

    cfg = load_runtime_ai_config()
    if cfg.provider == "rule-only" or (cfg.provider != "ollama" and not cfg.api_key):
        return {
            **draft_en,
            "severity": severity,
            "provider": "rule-only",
            "model": "deterministic-rules-v1",
            "fallback_reason": "No API key configured; generated deterministic draft."
            if cfg.provider != "rule-only"
            else None,
        }

    prompt = (
        f"Draft a concise bilingual (English + Simplified Chinese) urban flood emergency broadcast "
        f"issued by '{source_role}' for '{area_en}' / '{area_zh}' (severity='{severity}'). "
        f"Live data: active_verified_pois={active_count}, pending_reports={pending_count}, "
        f"max_depth_cm={max_depth_cm} ({body_en}), precip_mm_h={precip_mm_h:.1f}, peak_12h_mm={peak_12h_mm:.1f}, "
        f"hotspots={spots_str}. "
        'Return strict JSON only: {"title_en": str, "title_zh": str, "message_en": str, "message_zh": str}. '
        "Keep messages plain-spoken, clear about water height (ankle/knee), avoidance, and clear for residents & field crews."
    )
    headers = {"Content-Type": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"
    body_payload: dict[str, Any] = {
        "model": cfg.model,
        "messages": [
            {"role": "system", "content": "You are an urban flood emergency communications assistant. Output valid JSON only."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
    }
    if cfg.provider in {"deepseek", "openai"}:
        body_payload["response_format"] = {"type": "json_object"}

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                f"{cfg.base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json=body_payload,
            )
            resp.raise_for_status()
            raw = resp.json()["choices"][0]["message"]["content"]
            parsed = _extract_json_block(raw)
        return {
            "title_en": str(parsed.get("title_en") or draft_en["title_en"])[:200],
            "title_zh": str(parsed.get("title_zh") or draft_en["title_zh"])[:200],
            "message_en": str(parsed.get("message_en") or draft_en["message_en"]),
            "message_zh": str(parsed.get("message_zh") or draft_en["message_zh"]),
            "severity": severity,
            "provider": cfg.provider,
            "model": cfg.model,
            "fallback_reason": None,
        }
    except Exception as exc:
        return {
            **draft_en,
            "severity": severity,
            "provider": cfg.provider,
            "model": cfg.model,
            "fallback_reason": f"AI draft fallback ({cfg.provider}): {exc}",
        }
