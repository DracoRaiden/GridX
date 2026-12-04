"use client";

import { useState } from "react";
import { CloudSun, Flame, MoonStar, ShieldAlert, Trash2 } from "lucide-react";
import { triggerScenario } from "@/lib/api";
import { useActionCooldown } from "@/hooks/useActionCooldown";
import type { ActiveScenario, ScenarioType, WeatherLocation } from "@/types/grid";

export default function ChaosControlBar({ active, notify, weatherLocation }: {
  active: ActiveScenario;
  notify: (message: string, type?: "success" | "error") => void;
  weatherLocation: WeatherLocation;
}) {
  const [loading, setLoading] = useState<ScenarioType | null>(null);
  const { remainingSeconds, startCooldown } = useActionCooldown();
  const items = [
    { type: "CLOUD_DROP" as const, title: "Cloud Drop", sub: "-60% Solar Yield", icon: CloudSun, cls: "border-sky-400/20 text-sky-300" },
    { type: "PEAK_SPIKE" as const, title: "Peak Tariff", sub: "Rs. 65/kWh Grid", icon: Flame, cls: "border-amber-400/20 text-amber-300" },
    { type: "KUNDA_THEFT" as const, title: "Inject Kunda", sub: "Kirchhoff Audit", icon: ShieldAlert, cls: "border-rose-400/20 text-rose-300" },
    { type: "MASJID_MODE" as const, title: "3 PM Masjid", sub: "Route Surplus Charity", icon: MoonStar, cls: "border-emerald-400/20 text-emerald-300" },
  ];
  const run = async (type: ScenarioType) => {
    if (loading !== null || remainingSeconds > 0) return;
    setLoading(type);
    startCooldown(3);
    try { const result = await triggerScenario(type, weatherLocation); notify(result.message || "Scenario updated"); }
    catch (error) { notify(error instanceof Error ? error.message : "Scenario failed", "error"); }
    finally { setLoading(null); }
  };
  return (
    <div className="grid grid-cols-2 gap-2 xl:grid-cols-5">
      {items.map(({ type, title, sub, icon: Icon, cls }) => (
        <button key={type} onClick={() => run(type)} disabled={loading !== null || remainingSeconds > 0} className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${cls} ${active === type ? "ring-1 ring-current" : "hover:bg-orange-500/[.04]"}`} style={{ background: "var(--solis-panel)", borderColor: active === type ? undefined : "var(--solis-border)" }}>
          <Icon className={`h-4 w-4 shrink-0 ${loading === type ? "animate-spin" : ""}`} /><div><p className="text-xs font-bold">{title}</p><p className="text-[9px] solis-muted">{loading === type ? "Applying…" : remainingSeconds > 0 ? `Wait ${remainingSeconds}s` : sub}</p></div>
        </button>
      ))}
      <button type="button" onClick={() => run("CLEAR")} disabled={loading !== null || remainingSeconds > 0} className="col-span-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold solis-muted hover:border-orange-500/40 hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-60 xl:col-span-1" style={{ background: "var(--solis-panel)", borderColor: active === "NONE" ? "#f97316" : "var(--solis-border)" }}><Trash2 className="h-4 w-4" />{remainingSeconds > 0 ? `Wait ${remainingSeconds}s` : "Clear Scenario"}</button>
    </div>
  );
}
