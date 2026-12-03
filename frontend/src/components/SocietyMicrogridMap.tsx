"use client";

import { Sun, ShieldAlert, Store, Zap } from "lucide-react";
import type { ActiveTrade, GridState, HousesState } from "@/types/grid";

export default function SocietyMicrogridMap({ grid, houses, trade }: { grid: GridState; houses: HousesState; trade: ActiveTrade }) {
  const thermalHigh = grid.transformer_load_pct >= 70;
  const critical = grid.transformer_load_pct >= grid.transformer_cap_pct || grid.kunda_alert.detected;
  const activeFlow = trade.kwh > 0 && trade.approved_by_guardian;
  const masjidActive = grid.active_scenario === "MASJID_MODE" || trade.to === "masjid";

  return (
    <section className="relative h-[430px] overflow-hidden rounded-xl border border-slate-800/80 bg-[radial-gradient(circle_at_center,_rgba(16,185,129,.06),_transparent_55%),linear-gradient(rgba(15,23,42,.75),rgba(2,6,23,.9))]">
      {grid.kunda_alert.detected && (
        <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-rose-400/40 bg-rose-950/90 px-4 py-2 text-rose-300 shadow-xl alert-pulse">
          <ShieldAlert className="h-5 w-5" /><div><p className="text-xs font-black">KUNDA THEFT DETECTED / NODE ISOLATED</p><p className="text-[9px]">{grid.kunda_alert.leak_kw.toFixed(2)} kW leak • {grid.kunda_alert.isolated_node || "unknown"} • {grid.kunda_alert.explanation}</p></div>
        </div>
      )}
      <svg viewBox="0 0 900 430" className="absolute inset-0 h-full w-full" aria-label="Sector C society microgrid topology">
        <line x1="180" y1="215" x2="450" y2="215" stroke={grid.kunda_alert.detected ? "#f43f5e" : "#10b981"} strokeWidth="3" className={grid.kunda_alert.detected ? "alert-pulse" : activeFlow ? "flow-dash" : ""} />
        <line x1="450" y1="215" x2="720" y2="215" stroke={activeFlow ? "#34d399" : "#475569"} strokeWidth="3" className={activeFlow ? "flow-dash" : ""} />
        <line x1="450" y1="215" x2="720" y2="350" stroke={masjidActive ? "#fbbf24" : "#475569"} strokeWidth="3" className={activeFlow || masjidActive ? "flow-dash" : ""} />
        {[180,450,720].map(x => <circle key={x} cx={x} cy={215} r="5" fill="#64748b" />)}
      </svg>

      <div className="absolute left-[5%] top-[37%] w-[180px] rounded-xl border border-emerald-400/30 bg-slate-900/95 p-3 shadow-xl">
        <div className="flex items-center justify-between"><div><p className="text-xs font-bold">House 14-A</p><p className="text-[9px] text-emerald-400">SOLAR VILLA • PROSUMER</p></div><Sun className="h-5 w-5 text-emerald-400" /></div>
        <p className="mt-3 font-mono text-lg font-bold text-emerald-400">{houses.house_a.solar_kw.toFixed(2)} <span className="text-[9px] text-slate-500">kW</span></p>
        <p className="mt-1 text-[9px] text-slate-400">Load {houses.house_a.load_kw.toFixed(2)} kW</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-emerald-400" style={{ width: `${houses.house_a.battery_pct}%` }} /></div>
        <p className="mt-1 text-[9px] text-slate-500">Battery {houses.house_a.battery_pct.toFixed(0)}% • Guard {houses.house_a.min_battery_guardrail.toFixed(0)}%</p>
      </div>

      <div className={`absolute left-1/2 top-[42%] z-10 grid h-[150px] w-[150px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-4 bg-slate-950/95 ${critical ? "border-rose-500 alert-pulse" : thermalHigh ? "border-amber-400" : "border-sky-400"}`}>
        <div className="text-center"><Zap className={`mx-auto h-6 w-6 ${critical ? "text-rose-400" : "text-sky-400"}`} /><p className="mt-1 text-[10px] font-bold">Society Transformer</p><p className="mt-1 font-mono text-2xl font-black">{grid.transformer_load_pct.toFixed(1)}%</p><p className="text-[9px] text-slate-500">Cap {grid.transformer_cap_pct.toFixed(0)}%</p></div>
      </div>

      <div className="absolute right-[5%] top-[37%] w-[180px] rounded-xl border border-sky-400/30 bg-slate-900/95 p-3 shadow-xl">
        <div className="flex items-center justify-between"><div><p className="text-xs font-bold">Plaza Shop 4-B</p><p className="text-[9px] text-sky-400">WORKSHOP • CONSUMER</p></div><Store className="h-5 w-5 text-sky-400" /></div>
        <p className="mt-3 font-mono text-lg font-bold text-sky-400">{houses.house_b.load_kw.toFixed(2)} <span className="text-[9px] text-slate-500">kW</span></p>
        <p className="mt-1 text-[9px] text-slate-400">Max buy Rs. {houses.house_b.max_buy_price_pkr.toFixed(0)}/kWh</p>
        <p className="mt-2 text-[9px] text-emerald-400">{activeFlow ? "IMPORTING P2P ENERGY" : "AWAITING LOCAL SURPLUS"}</p>
      </div>

      {activeFlow && <div className="absolute left-1/2 top-[14%] -translate-x-1/2 rounded-full border border-emerald-400/30 bg-emerald-400 px-3 py-1.5 font-mono text-[10px] font-bold text-slate-950">{trade.kwh.toFixed(1)} kWh @ Rs. {trade.clearing_price_pkr.toFixed(0)}/kWh</div>}

      <div className={`absolute bottom-[3%] right-[5%] w-[180px] rounded-xl border p-3 shadow-xl ${masjidActive ? "border-amber-400/50 bg-amber-400/10" : "border-slate-700 bg-slate-900/95"}`}>
        <p className="text-xs font-bold">Sector C Jamia Masjid</p><p className="mt-2 font-mono text-lg font-bold text-amber-400">{houses.masjid.total_donated_kwh.toFixed(1)} kWh</p><p className="text-[9px] text-slate-500">Community donated energy</p>
      </div>
    </section>
  );
}
