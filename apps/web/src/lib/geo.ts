import type { AuditLogItem, HazardPOI, ResidentAdvisory } from "./types";

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getPoiTitle(
  poi: Pick<HazardPOI, "title" | "title_zh">,
  lang: "en" | "zh"
): string {
  return lang === "zh" ? poi.title_zh || poi.title : poi.title;
}

export function getPoiDesc(
  poi: Pick<HazardPOI, "description" | "description_zh">,
  lang: "en" | "zh"
): string {
  return lang === "zh" ? poi.description_zh || poi.description : poi.description;
}

export function getPoiReporter(
  poi: Pick<HazardPOI, "reporter_name" | "reporter_name_zh">,
  lang: "en" | "zh"
): string {
  return lang === "zh" ? poi.reporter_name_zh || poi.reporter_name : poi.reporter_name;
}

export function getPoiUnit(
  poi: Pick<HazardPOI, "assigned_unit" | "assigned_unit_zh">,
  lang: "en" | "zh"
): string {
  return lang === "zh" ? poi.assigned_unit_zh || poi.assigned_unit : poi.assigned_unit;
}

export function getAdvisoryUnit(
  adv: Pick<ResidentAdvisory, "issued_by_unit" | "issued_by_unit_zh">,
  lang: "en" | "zh"
): string {
  if (lang !== "zh") return adv.issued_by_unit;
  if (adv.issued_by_unit_zh) return adv.issued_by_unit_zh;
  const fallbackMap: Record<string, string> = {
    "Emergency Rescue Unit": "应急排水救援队",
    "Flood Command Center": "城市防汛应急指挥中心",
    "Municipal Flood Command Center": "市防汛应急指挥中心",
    "AI Verifier Auto-Broadcast": "AI 核实自动广播",
  };
  return fallbackMap[adv.issued_by_unit] || adv.issued_by_unit;
}

export function localizeActorRole(role: string, lang: "en" | "zh"): string {
  if (lang !== "zh") return role;
  const map: Record<string, string> = {
    system_seed: "系统初始化",
    citizen: "市民上报",
    field_verifier: "现场核验员",
    rescue_unit: "应急救援队",
    command_admin: "防汛指挥部",
    governance: "政府指挥端",
    ai_triage: "AI 智能分诊",
    ai_auto: "AI 自动广播",
  };
  return map[role] || role;
}

export function localizeAuditLog(
  log: AuditLogItem,
  lang: "en" | "zh"
): { actor: string; role: string; poiTitle: string | null; note: string } {
  if (lang !== "zh") {
    return {
      actor: log.actor_name,
      role: log.actor_role,
      poiTitle: log.poi_title,
      note: log.note,
    };
  }
  const actorMap: Record<string, string> = {
    "AI Broadcast Engine": "AI 自动广播引擎",
    "City Profile Loader": "城市配置加载器",
  };
  return {
    actor: log.actor_name_zh || actorMap[log.actor_name] || log.actor_name,
    role: localizeActorRole(log.actor_role, "zh"),
    poiTitle: log.poi_title_zh || log.poi_title,
    note: log.note_zh || log.note,
  };
}

export function formatFallbackReason(
  reason: string | null | undefined,
  lang: "en" | "zh"
): string | null {
  if (!reason) return null;
  if (lang !== "zh") return reason;
  if (reason.includes("No API key configured")) {
    return "未配置大模型密钥，已由确定性规则引擎生成双语草稿。";
  }
  if (reason.includes("No AI API key configured")) {
    return "未配置大模型密钥，已自动采用确定性规则研判降级。";
  }
  if (reason.includes("Rule-Only fallback")) {
    return "外部模型调用受限，已自动降级为确定性规则研判。";
  }
  return reason;
}

export function formatDistance(meters: number, lang: "en" | "zh"): string {
  if (meters < 1000) {
    const rounded = Math.max(10, Math.round(meters / 10) * 10);
    return lang === "zh" ? `约 ${rounded} 米` : `~${rounded} m`;
  }
  const km = (meters / 1000).toFixed(1);
  return lang === "zh" ? `约 ${km} 公里` : `~${km} km`;
}

export interface CitizenDirectGuidance {
  depthCm: number;
  bodyHeightLabel: string;
  distanceMeters: number | null;
  distanceLabel: string | null;
  riskTone: "danger" | "caution" | "safe";
  headline: string;
  proximityAdvice: string;
}

export function buildCitizenDirectGuidance(
  poi: HazardPOI,
  userLoc: { lat: number; lng: number } | null,
  lang: "en" | "zh"
): CitizenDirectGuidance {
  const depthCm = poi.verification?.estimated_depth_cm ?? poi.reported_depth_cm;
  const distanceMeters = userLoc
    ? haversineMeters(userLoc.lat, userLoc.lng, poi.latitude, poi.longitude)
    : null;
  const distanceLabel =
    distanceMeters !== null ? formatDistance(distanceMeters, lang) : null;

  let bodyHeightLabel: string;
  if (depthCm < 15) {
    bodyHeightLabel = lang === "zh" ? "约到脚踝高度" : "ankle-deep";
  } else if (depthCm < 30) {
    bodyHeightLabel = lang === "zh" ? "约到小腿位置" : "mid-calf depth";
  } else if (depthCm < 50) {
    bodyHeightLabel = lang === "zh" ? "约到膝盖高度" : "knee-high";
  } else {
    bodyHeightLabel =
      lang === "zh" ? "超过膝盖甚至齐腰" : "above-knee to waist-deep";
  }

  if (poi.status === "resolved") {
    return {
      depthCm,
      bodyHeightLabel,
      distanceMeters,
      distanceLabel,
      riskTone: "safe",
      headline:
        lang === "zh"
          ? `此前约 ${depthCm} cm 积水已基本退去（可谨慎通行）`
          : `Peak ~${depthCm} cm ponding has largely drained`,
      proximityAdvice:
        lang === "zh"
          ? distanceLabel
            ? `您距离该点位${distanceLabel}。现场已完成退水核实，当前可小心通过，但仍请留意路面湿滑及雨水口。`
            : "该点位已核实退水，目前可谨慎通行，请注意减速避让路边雨水口。"
          : distanceLabel
          ? `You are ${distanceLabel} away. Drainage is verified clear — pass carefully while watching wet curb edges.`
          : "Drainage is verified complete. You may pass cautiously while watching wet curb edges.",
    };
  }

  const isDeep = depthCm >= 30;
  const riskTone: "danger" | "caution" = isDeep ? "danger" : "caution";

  const headline =
    lang === "zh"
      ? `积水约 ${depthCm} cm（${bodyHeightLabel}）— ${
          isDeep ? "请尽量避开，切勿涉水通过！" : "注意安全，低底盘车尽量绕行"
        }`
      : `~${depthCm} cm flood (${bodyHeightLabel}) — ${
          isDeep ? "Avoid this road!" : "Stay cautious & detour if low-clearance"
        }`;

  let proximityAdvice: string;
  if (distanceMeters !== null && distanceLabel) {
    if (distanceMeters <= 500) {
      proximityAdvice =
        lang === "zh"
          ? `您当前距离此积水点仅${distanceLabel}，属于紧邻危险区，请立即远离并停止向前通行！${
              isDeep
                ? "预计强排抽水约 1 小时以上才具备通行条件。"
                : "建议先在安全处停留或绕行，约 1 小时退水后可过。"
            }`
          : `You are only ${distanceLabel} away — do NOT wade or drive toward this spot! Stay clear and allow ~1+ hour for drainage before passing.`;
    } else if (distanceMeters <= 2000) {
      proximityAdvice =
        lang === "zh"
          ? `您距离此处${distanceLabel}，位于受影响出行圈内。建议提前从外围干道绕行；如须前往该方向，请留意雨势并在强排约 1 小时后再通行。`
          : `You are ${distanceLabel} away inside the local detour radius. Take an outer arterial detour or wait ~1 hour after pumping/rain eases.`;
    } else {
      proximityAdvice =
        lang === "zh"
          ? `您距离该积水点${distanceLabel}，当前所在位置相对安全。外出规划路线时请避开该积水路段即可。`
          : `You are ${distanceLabel} away (outside the immediate hazard pocket). Simply avoid routing through this street.`;
    }
  } else {
    proximityAdvice =
      lang === "zh"
        ? `当前积水${bodyHeightLabel}（约 ${depthCm} cm），${
            isDeep
              ? "小轿车易熄火、行人有跌落井盖风险，请务必避开；建议强排退水约 1 小时后再确认能否通行。"
              : "骑行与低底盘车辆请减速避让，预计雨歇后约 1 小时逐步退水可过。"
          } 点击顶部「我的位置」可获得基于距离的精准提示。`
        : `Water is ${bodyHeightLabel} (~${depthCm} cm). ${
            isDeep
              ? "Do not drive sedans or wade through; wait ~1+ hour for pumping."
              : "Watch hidden curb edges; expect passage ~1 hour after rain eases."
          } Set "My Location" at the top for personalized distance alerts.`;
  }

  return {
    depthCm,
    bodyHeightLabel,
    distanceMeters,
    distanceLabel,
    riskTone,
    headline,
    proximityAdvice,
  };
}
