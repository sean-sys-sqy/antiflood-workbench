"use client";

import React from "react";
import {
  ArrowRight,
  CheckCircle2,
  Droplets,
  Globe,
  HardHat,
  Landmark,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useI18n } from "@/i18n/context";
import type { CityConfigResponse } from "@/lib/types";

export type UserTier = "citizen" | "field" | "governance";

interface RoleGateProps {
  cityConfig: CityConfigResponse;
  onSelectTier: (tier: UserTier) => void;
}

export function RoleGate({ cityConfig, onSelectTier }: RoleGateProps) {
  const { lang, setLang, t } = useI18n();
  const cityName =
    lang === "zh" ? cityConfig.profile.name.zh : cityConfig.profile.name.en;

  const tiers: Array<{
    key: UserTier;
    icon: React.ComponentType<{ className?: string }>;
    accentBorder: string;
    accentBg: string;
    badgeCls: string;
    ctaCls: string;
  }> = [
    {
      key: "citizen",
      icon: Users,
      accentBorder: "hover:border-sky-500 border-slate-200",
      accentBg: "bg-sky-50 text-sky-700",
      badgeCls: "bg-sky-100 text-sky-800",
      ctaCls: "bg-[#0284c7] text-white hover:bg-sky-700",
    },
    {
      key: "field",
      icon: HardHat,
      accentBorder: "hover:border-teal-600 border-slate-200",
      accentBg: "bg-teal-50 text-teal-800",
      badgeCls: "bg-teal-100 text-teal-900",
      ctaCls: "bg-[#0e7490] text-white hover:bg-teal-800",
    },
    {
      key: "governance",
      icon: Landmark,
      accentBorder: "hover:border-[#d93848] border-slate-200",
      accentBg: "bg-rose-50 text-[#d93848]",
      badgeCls: "bg-rose-100 text-rose-900",
      ctaCls: "bg-[#d93848] text-white hover:bg-rose-700",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
      {/* Top Identity Strip */}
      <header className="border-b border-slate-200 bg-white px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#164e87] text-white">
              <Droplets className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                {t.appName}
              </span>
              <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-[#164e87] ring-1 ring-slate-200">
                {cityName}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLang(lang === "en" ? "zh" : "en")}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Globe className="h-3.5 w-3.5 text-[#164e87]" />
            <span>{lang === "en" ? "EN / 中文" : "中文 / EN"}</span>
          </button>
        </div>
      </header>

      {/* Main Selection Grid */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-8">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#164e87] shadow-xs ring-1 ring-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-[#d93848]" />
            <span>{t.roleGate.eyebrow}</span>
          </div>
          <h1 className="mt-3 font-serif text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
            {t.roleGate.headline}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {t.roleGate.subtitle}{" "}
            <strong className="font-semibold text-slate-900">{cityName}</strong>
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {tiers.map((item) => {
            const Icon = item.icon;
            const copy = t.roleGate.tiers[item.key];
            return (
              <div
                key={item.key}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-6 shadow-sm transition hover:shadow-md ${item.accentBorder}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl ${item.accentBg}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${item.badgeCls}`}
                    >
                      {copy.badge}
                    </span>
                  </div>

                  <h2 className="mt-4 text-lg font-bold text-slate-900">
                    {copy.title}
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">
                    {copy.desc}
                  </p>

                  <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                    {copy.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        className="flex items-center gap-2 text-xs font-medium text-slate-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectTier(item.key)}
                  className={`mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition ${item.ctaCls}`}
                >
                  <span>{copy.cta}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>

        <p className="mx-auto mt-8 max-w-3xl text-center text-xs leading-relaxed text-slate-600">
          {t.roleGate.baselineNote}
        </p>
      </main>
    </div>
  );
}
