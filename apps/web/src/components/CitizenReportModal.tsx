"use client";

import React, { useState } from "react";
import { Camera, Crosshair, MapPin, PhoneCall, X } from "lucide-react";
import type { CityProfileConfig, HazardPOI } from "@/lib/types";
import { api } from "@/lib/api";
import { useI18n } from "@/i18n/context";

interface CitizenReportModalProps {
  profile: CityProfileConfig;
  coords: { lat: number; lng: number };
  onRequestMapPick: () => void;
  onUpdateCoords: (coords: { lat: number; lng: number }) => void;
  onClose: () => void;
  onCreated: (poi: HazardPOI) => void;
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
  onRequestMapPick,
  onUpdateCoords,
  onClose,
  onCreated,
}: CitizenReportModalProps) {
  const { lang, t } = useI18n();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [depthCm, setDepthCm] = useState(30);
  const [reporterName, setReporterName] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setPhotoFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(file ? URL.createObjectURL(file) : null);
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setErrorMsg("Geolocation is unavailable in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setErrorMsg(null);
      },
      () => {
        onUpdateCoords({
          lat: profile.map.center[1],
          lng: profile.map.center[0],
        });
        setErrorMsg(
          lang === "zh"
            ? "未获取到浏览器 GPS 权限，已定位到城市中心，您可点击“在地图上选点”微调。"
            : "Browser GPS unavailable; centered on city map. Use 'Pick on Map' to adjust."
        );
      },
      { timeout: 5000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("latitude", String(coords.lat));
      formData.append("longitude", String(coords.lng));
      formData.append("reported_depth_cm", String(depthCm));
      formData.append(
        "reporter_name",
        reporterName.trim() || "Anonymous Citizen"
      );
      if (photoFile) {
        formData.append("photo", photoFile);
      }
      const created = await api.createPoi(formData);
      onCreated(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {t.reportModal.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t.reportModal.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Emergency Disclaimer Banner */}
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
            <div className="flex items-center gap-1.5 font-medium">
              <PhoneCall className="h-3.5 w-3.5 text-rose-600" />
              <span>{t.reportModal.disclaimer}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {profile.emergency_hotlines.map((item) => (
                <span
                  key={item.number}
                  className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200"
                >
                  {lang === "zh" ? item.label_zh : item.label_en}: {item.number}
                </span>
              ))}
            </div>
          </div>

          {/* Location Picker */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-sky-600" />
                {t.reportModal.coordsLabel}
              </span>
              <span className="font-mono text-slate-900">
                {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
              </span>
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={handleUseGps}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Crosshair className="h-3.5 w-3.5" />
                {t.reportModal.useGps}
              </button>
              <button
                type="button"
                onClick={onRequestMapPick}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
              >
                <MapPin className="h-3.5 w-3.5" />
                {t.reportModal.pickOnMap}
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {t.reportModal.fieldTitle} *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.reportModal.fieldTitlePlaceholder}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Depth Presets */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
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
                      ? "border-sky-600 bg-sky-50 text-sky-900"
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
            <label className="block text-xs font-medium text-slate-700">
              {t.reportModal.fieldPhoto}
            </label>
            <label className="mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-sky-400 hover:bg-sky-50/40">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="max-h-40 rounded-lg object-contain"
                />
              ) : (
                <>
                  <Camera className="h-6 w-6 text-slate-400" />
                  <span className="mt-1 text-xs text-slate-500">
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
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {t.reportModal.fieldDesc}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.reportModal.fieldDescPlaceholder}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Reporter Name */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {t.reportModal.fieldReporter}
            </label>
            <input
              type="text"
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
              placeholder={t.reportModal.fieldReporterPlaceholder}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {errorMsg && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {errorMsg}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.reportModal.cancelBtn}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {submitting ? t.reportModal.submitting : t.reportModal.submitBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
