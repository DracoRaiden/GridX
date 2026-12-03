"use client";

import { useState } from "react";
import { CloudSun, Flame, MoonStar, ShieldAlert, Trash2 } from "lucide-react";
import { triggerScenario } from "@/lib/api";
import type { ActiveScenario, ScenarioType } from "@/types/grid";

export default function ChaosControlBar({ active, notify }: { active: ActiveScenario; notify: (message: string, type?: "success" | "error") => void }) {
  const [loading, setLoading] = useState<ScenarioType | null>(null);
  const items = [
    { type: "CLOUD_DROP" as const, title: "Cloud Drop", sub: "-60% Solar Yield", icon: CloudSun, cls: "border-sky-400/20 text-sky-300" },
    { type: "PEAK_SPIKE" as const, title: "Peak Tariff", sub: "Rs. 65/kWh Grid", icon: Flame, cls: "border-amber-400/20 text-amber-300" },
    { type: "KUNDA_THEFT" as const, title: "Inject Kunda", sub: "Kirchhoff Audit", icon: ShieldAlert, cls: "border-rose-400/20 text-rose-300" },
    { type: "MASJID_MODE" as const, title: "3 PM Masjid", sub: "Route Surplus Charity", icon: MoonStar, cls: "border-emerald-400/20 text-emerald-300" },
  ];
  const run = async (type: ScenarioType) => {
    setLoading(type);
    try { const result = await triggerScenario(type); notify(result.message || "Scenario updated"); }
    catch (error) { notify(error instanceof Error ? error.message : "Scenario failed", "error"); }
    finally { setLoading(null); }
  };
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
      {items.map(({ type, title, sub, icon: Icon, cls }) => (
        <button key={type} onClick={() => run(type)} disabled={loading !== null} className={`flex items-center gap-2 rounded-xl border bg-slate-900/70 px-3 py-2.5 text-left transition ${cls} ${active === type ? "ring-1 ring-current" : "hover:bg-slate-900"}`}>
          <Icon className={`h-4 w-4 shrink-0 ${loading === type ? "animate-pulse" : ""}`} /><div><p className="text-xs font-bold">{title}</p><p className="text-[9px] text-slate-500">{sub}</p></div>
        </button>
      ))}
      <button onClick={() => run("CLEAR")} disabled={loading !== null} className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold ${active === "NONE" ? "border-slate-600 text-slate-300" : "border-slate-800 text-slate-500 hover:text-white"}`}><Trash2 className="h-4 w-4" />Clear Scenario</button>
    </div>
  );
}
