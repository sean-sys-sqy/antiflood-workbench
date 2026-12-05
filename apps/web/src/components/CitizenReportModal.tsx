"use client";

import React, { useState } from "react";
import { Camera, Crosshair, MapPin, PhoneCall, Siren, X } from "lucide-react";
import type { CityProfileConfig, HazardPOI, ReportTrack } from "@/lib/types";
import { ApiError, api, getOrCreateDeviceToken } from "@/lib/api";
import { compressImageForUpload } from "@/lib/imageCompress";
import { enqueueOfflineReport, fileToDataUrl } from "@/lib/offlineQueue";
import { useI18n } from "@/i18n/context";

interface CitizenReportModalProps {
  profile: CityProfileConfig;
  coords: { lat: number; lng: number };
  userLocation?: { lat: number; lng: number } | null;
  hidden?: boolean;
  theme?: "light" | "dark";
  onRequestMapPick: () => void;
  onUpdateCoords: (coords: { lat: number; lng: number }) => void;
  onClose: () => void;
  onCreated: (poi: HazardPOI) => void;
  onQueuedOffline?: () => void;
}

const DEPTH_PRESETS = [
  { labelEn: "< 15 cm (Ankle)", labelZh: "< 15 cm（没过脚踝）", value: 12 },
  { labelEn: "15–40 cm (Wheel Hub)", labelZh: "15–40 cm（没过轮毂）", value: 30 },
  { labelEn: "40–80 cm (Knee / Bumper)", labelZh: "40–80 cm（及膝/保险杠）", value: 55 },
  { labelEn: "> 80 cm (Deep Hazard)", labelZh: "> 80 cm（深水危险）", value: 90 },
];

export function CitizenReportModal({
  profile,
  coords,
  userLocation = null,
  hidden = false,
  theme = "light",
  onRequestMapPick,
  onUpdateCoords,
  onClose,
  onCreated,
  onQueuedOffline,
}: CitizenReportModalProps) {
  const { lang, t } = useI18n();
  const [reportTrack, setReportTrack] = useState<ReportTrack>("standard_flood");
  const [contactPhone, setContactPhone] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [depthCm, setDepthCm] = useState(30);
  const [reporterName, setReporterName] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressionInfo, setCompressionInfo] = useState<{
    origKb: number;
    compKb: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isDark = theme === "dark";

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null;
    if (!rawFile) {
      setPhotoFile(null);
      setCompressionInfo(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      return;
    }
    const compressed = await compressImageForUpload(rawFile, 1280, 0.82);
    setPhotoFile(compressed.file);
    setCompressionInfo({
      origKb: Math.max(1, Math.round(compressed.originalBytes / 1024)),
      compKb: Math.max(1, Math.round(compressed.compressedBytes / 1024)),
    });
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(compressed.file));
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      if (userLocation) {
        onUpdateCoords(userLocation);
        setErrorMsg(t.v021.gpsFallbackUsedLocation);
      } else {
        setErrorMsg("Geolocation is unavailable in this browser. Use 'Pick on Map' to adjust.");
      }
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setErrorMsg(t.v021.gpsCenteredNotice);
      },
      () => {
        if (userLocation) {
          onUpdateCoords(userLocation);
          setErrorMsg(t.v021.gpsFallbackUsedLocation);
          return;
        }
        onUpdateCoords({
          lat: profile.map.center[1],
          lng: profile.map.center[0],
        });
        setErrorMsg(
          lang === "zh"
            ? "未获取到浏览器 GPS 权限，已定位到城市中心，可点击“在地图上选点”微调。"
            : "Browser GPS unavailable; centered on city map. Use 'Pick on Map' to adjust."
        );
      },
      { timeout: 4000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (reportTrack === "sos_emergency" && !contactPhone.trim()) {
      setErrorMsg(t.v021.sosPhoneRequired);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);

    const deviceToken = getOrCreateDeviceToken();
    const cleanName = reporterName.trim() || "Anonymous Citizen";
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("latitude", String(coords.lat));
      formData.append("longitude", String(coords.lng));
      formData.append("reported_depth_cm", String(depthCm));
      formData.append("reporter_name", cleanName);
      formData.append("report_track", reportTrack);
      if (reportTrack === "sos_emergency" && contactPhone.trim()) {
        formData.append("contact_phone", contactPhone.trim());
      }
      if (deviceToken) {
        formData.append("device_token", deviceToken);
      }
      if (photoFile) {
        formData.append("photo", photoFile);
      }
      const created = await api.createPoi(formData);
      onCreated(created);
    } catch (err) {
      if (!(err instanceof ApiError)) {
        const photoDataUrl = photoFile ? await fileToDataUrl(photoFile) : null;
        enqueueOfflineReport({
          title: title.trim(),
          description: description.trim(),
          latitude: coords.lat,
          longitude: coords.lng,
          reported_depth_cm: depthCm,
          reporter_name: cleanName,
          report_track: reportTrack,
          contact_phone:
            reportTrack === "sos_emergency" ? contactPhone.trim() : undefined,
          device_token: deviceToken || undefined,
          photoDataUrl,
          photoName: photoFile?.name || null,
        });
        onQueuedOffline?.();
        return;
      }
      setErrorMsg(err.message || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={
        hidden
          ? "hidden"
          : "fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      }
    >
      <div
        className={`hud-scroll max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border shadow-2xl ${
          isDark
            ? "border-slate-700 bg-[#0f1f33] text-slate-100"
            : "border-slate-200 bg-white text-slate-900"
        }`}
      >
        <div
          className={`flex items-start justify-between border-b px-5 py-4 ${
            isDark ? "border-slate-700/60" : "border-slate-100"
          }`}
        >
          <div>
            <h2 className="text-base font-bold">{t.reportModal.title}</h2>
            <p
              className={`mt-0.5 text-xs ${
                isDark ? "text-slate-400" : "text-slate-500"
              }`}
            >
              {t.reportModal.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.v021.close}
            className={`rounded-lg p-1.5 ${
              isDark
                ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Emergency Disclaimer Banner */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              isDark
                ? "border-rose-500/40 bg-rose-950/50 text-rose-100"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <PhoneCall className="h-3.5 w-3.5 text-rose-500" />
              <span>{t.reportModal.disclaimer}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {profile.emergency_hotlines.map((item) => (
                <a
                  key={item.number}
                  href={`tel:${item.number}`}
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold underline-offset-2 hover:underline ${
                    isDark
                      ? "bg-rose-900/60 text-rose-100 ring-1 ring-rose-400/30"
                      : "bg-white text-rose-700 ring-1 ring-rose-200"
                  }`}
                >
                  {lang === "zh" ? item.label_zh : item.label_en}: {item.number}
                </a>
              ))}
            </div>
          </div>

          {/* v0.2 Urgency Track Switch (Standard Flood vs SOS Emergency) */}
          <div>
            <label className="block text-xs font-semibold">
              {t.v02.trackLabel}
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReportTrack("standard_flood")}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  reportTrack === "standard_flood"
                    ? isDark
                      ? "border-sky-500 bg-[#0369a1] text-white"
                      : "border-[#0369a1] bg-[#0369a1] text-white"
                    : isDark
                    ? "border-slate-700 bg-slate-900/60 text-slate-300 hover:bg-slate-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {t.v02.trackStandard}
              </button>
              <button
                type="button"
                onClick={() => setReportTrack("sos_emergency")}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  reportTrack === "sos_emergency"
                    ? "border-[#b91c1c] bg-[#b91c1c] text-white shadow-sm"
                    : isDark
                    ? "border-rose-500/40 bg-rose-950/30 text-rose-200 hover:bg-rose-900/40"
                    : "border-rose-300 bg-rose-50 text-[#991b1b] hover:bg-rose-100"
                }`}
              >
                <Siren className="h-3.5 w-3.5" />
                <span>{t.v02.trackSos}</span>
              </button>
            </div>
            {reportTrack === "sos_emergency" && (
              <div
                className={`mt-2 space-y-2 rounded-xl p-3 text-xs ${
                  isDark
                    ? "bg-rose-950/60 text-rose-100"
                    : "bg-rose-50 text-[#991b1b]"
                }`}
              >
                <p className="leading-relaxed font-medium">{t.v02.sosHint}</p>
                <div>
                  <label className="block text-[11px] font-bold">
                    {t.v02.sosPhoneLabel}
                  </label>
                  <input
                    type="tel"
                    required={reportTrack === "sos_emergency"}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder={t.v02.sosPhonePlaceholder}
                    className={`mt-1 w-full rounded-lg border px-3 py-1.5 text-base focus:border-rose-500 focus:outline-none sm:text-sm ${
                      isDark
                        ? "border-rose-400/40 bg-slate-900 text-white placeholder:text-slate-400"
                        : "border-rose-300 bg-white text-slate-900 placeholder:text-slate-500"
                    }`}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Location Picker */}
          <div
            className={`rounded-xl p-3 ${
              isDark ? "bg-slate-900/70" : "bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#0369a1]" />
                <span>{t.reportModal.coordsLabel}</span>
              </span>
              <span className="font-mono font-semibold text-[#0369a1] tabular-nums">
                {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
              </span>
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={handleUseGps}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
                  isDark
                    ? "border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>{t.reportModal.useGps}</span>
              </button>
              <button
                type="button"
                onClick={onRequestMapPick}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                  isDark
                    ? "border-slate-600 bg-slate-800 text-cyan-200 hover:bg-slate-700"
                    : "border-[#0369a1]/40 bg-white text-[#0369a1] hover:bg-sky-50"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>{t.reportModal.pickOnMap}</span>
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-medium">
              {t.reportModal.fieldTitle} *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.reportModal.fieldTitlePlaceholder}
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-base focus:border-sky-500 focus:outline-none sm:text-sm ${
                isDark
                  ? "border-slate-700 bg-[var(--surface-input)] text-white placeholder:text-slate-400"
                  : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-500"
              }`}
            />
          </div>

          {/* Depth Presets */}
          <div>
            <label className="block text-xs font-medium">
              {t.reportModal.fieldDepth}
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {DEPTH_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setDepthCm(preset.value)}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition ${
                    depthCm === preset.value
                      ? isDark
                        ? "border-[var(--accent-cyan)] bg-sky-500/20 text-cyan-200"
                        : "border-sky-600 bg-sky-50 text-sky-900"
                      : isDark
                      ? "border-slate-700 bg-slate-900/60 text-slate-300 hover:bg-slate-800"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {lang === "zh" ? preset.labelZh : preset.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Photo Upload */}
          <div>
            <label className="block text-xs font-medium">
              {t.reportModal.fieldPhoto}
            </label>
            <label
              className={`mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-4 text-center ${
                isDark
                  ? "border-slate-600 bg-slate-900/60 hover:border-[var(--accent-cyan)]"
                  : "border-slate-300 bg-slate-50 hover:border-sky-500 hover:bg-sky-50/40"
              }`}
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="max-h-40 rounded-lg object-contain"
                />
              ) : (
                <>
                  <Camera className="h-6 w-6 text-slate-400" />
                  <span className="mt-1.5 text-xs text-slate-500">
                    {t.reportModal.uploadHint}
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
            </label>
            {compressionInfo && (
              <p className="mt-1 text-[11px] font-medium text-emerald-700">
                {t.v02.compressedCaption} ({compressionInfo.origKb} KB →{" "}
                {compressionInfo.compKb} KB)
              </p>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium">
              {t.reportModal.fieldDesc}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.reportModal.fieldDescPlaceholder}
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-base focus:border-sky-500 focus:outline-none sm:text-sm ${
                isDark
                  ? "border-slate-700 bg-[var(--surface-input)] text-white placeholder:text-slate-400"
                  : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-500"
              }`}
            />
          </div>

          {/* Reporter Name */}
          <div>
            <label className="block text-xs font-medium">
              {t.reportModal.fieldReporter}
            </label>
            <input
              type="text"
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
              placeholder={t.reportModal.fieldReporterPlaceholder}
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-base focus:border-sky-500 focus:outline-none sm:text-sm ${
                isDark
                  ? "border-slate-700 bg-[var(--surface-input)] text-white placeholder:text-slate-400"
                  : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-500"
              }`}
            />
          </div>

          {errorMsg && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {errorMsg}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${
                isDark
                  ? "border-slate-600 text-slate-300 hover:bg-slate-800"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {t.reportModal.cancelBtn}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                reportTrack === "sos_emergency"
                  ? "bg-[#b91c1c] hover:bg-red-800"
                  : "bg-[#0369a1] hover:bg-[#0c4a6e]"
              }`}
            >
              {submitting
                ? t.reportModal.submitting
                : reportTrack === "sos_emergency"
                ? t.v021.sosSubmitBtn
                : t.reportModal.submitBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
