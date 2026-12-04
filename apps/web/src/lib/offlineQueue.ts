/** Persistent localStorage offline report queue for disconnected or disaster-zone networks. */

import type { HazardPOI } from "./types";

const OFFLINE_QUEUE_KEY = "antiflood_offline_report_queue_v1";

export interface QueuedReport {
  id: string;
  createdAt: string;
  title: string;
  description: string;
  latitude: number;
  longitude: number;
  reported_depth_cm: number;
  reporter_name: string;
  report_track: "standard_flood" | "sos_emergency";
  contact_phone?: string;
  device_token?: string;
  photoDataUrl?: string | null;
  photoName?: string | null;
}

export function getOfflineQueue(): QueuedReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedReport[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: QueuedReport[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items.slice(0, 25)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function fileToDataUrl(file: File): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  } catch {
    return null;
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(",");
    if (parts.length !== 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function enqueueOfflineReport(item: Omit<QueuedReport, "id" | "createdAt">): QueuedReport[] {
  const next: QueuedReport[] = [
    ...getOfflineQueue(),
    {
      ...item,
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    },
  ];
  saveOfflineQueue(next);
  return next;
}

export function removeOfflineReport(id: string): QueuedReport[] {
  const next = getOfflineQueue().filter((entry) => entry.id !== id);
  saveOfflineQueue(next);
  return next;
}

export async function flushOfflineQueue(
  submitFn: (formData: FormData) => Promise<HazardPOI>
): Promise<{ flushed: number; remaining: number }> {
  const current = getOfflineQueue();
  if (current.length === 0) return { flushed: 0, remaining: 0 };

  let flushed = 0;
  const remaining: QueuedReport[] = [];

  for (let i = 0; i < current.length; i++) {
    const entry = current[i];
    const formData = new FormData();
    formData.append("title", entry.title);
    formData.append("description", entry.description);
    formData.append("latitude", String(entry.latitude));
    formData.append("longitude", String(entry.longitude));
    formData.append("reported_depth_cm", String(entry.reported_depth_cm));
    formData.append("reporter_name", entry.reporter_name);
    formData.append("report_track", entry.report_track);
    if (entry.contact_phone) formData.append("contact_phone", entry.contact_phone);
    if (entry.device_token) formData.append("device_token", entry.device_token);
    if (entry.photoDataUrl) {
      const blob = dataUrlToBlob(entry.photoDataUrl);
      if (blob) {
        formData.append("photo", blob, entry.photoName || "offline_flood.jpg");
      }
    }

    try {
      await submitFn(formData);
      flushed += 1;
    } catch {
      remaining.push(...current.slice(i));
      break;
    }
  }

  saveOfflineQueue(remaining);
  return { flushed, remaining: remaining.length };
}
