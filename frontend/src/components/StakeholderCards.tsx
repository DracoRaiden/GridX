import { Battery, ShieldAlert, ShieldCheck, Sun } from "lucide-react";
import type { ActiveTrade, HousesState } from "@/types/grid";

export default function StakeholderCards({ houses, trade }: { houses: HousesState; trade: ActiveTrade }) {
  const a = houses.house_a;
  const b = houses.house_b;
  const gain = a.wallet_pkr - a.wapda_baseline_pkr;
  const nameToLabel = (key: string) => key === "house_a" ? "House 14-A" : key === "house_b" ? "Plaza Shop 4-B" : "Jamia Masjid";
  return (
    <section className="grid gap-3 lg:grid-cols-[1fr_1fr]">
      <div className="highlight-ring rounded-xl border border-emerald-400/20 bg-slate-900/70 p-4">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold">House 14-A — Solar Villa</p><p className="text-[9px] text-emerald-400">PROSUMER</p></div><Sun className="h-5 w-5 text-emerald-400" /></div>
        <div className="mt-3 flex items-end justify-between"><div><p className="text-[9px] text-slate-500">Live Wallet</p><p className="font-mono text-xl font-bold">Rs. {a.wallet_pkr.toFixed(0)}</p></div><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 font-mono text-[9px] text-emerald-400">+Rs. {gain.toFixed(0)} vs Net-Billing</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-[10px]"><p>Solar <b className="text-emerald-400">{a.solar_kw.toFixed(2)} kW</b></p><p>Local load <b>{a.load_kw.toFixed(2)} kW</b></p></div>
        <div className="mt-3"><div className="flex items-center justify-between text-[9px] text-slate-500"><span>Battery</span><span>{a.battery_pct.toFixed(0)}%</span></div><div className="relative mt-1 h-2 rounded-full bg-slate-800"><div className="absolute top-0 h-full rounded-full bg-emerald-400" style={{width:`${a.battery_pct}%`}} /><div className="absolute top-[-3px] h-4 w-px bg-amber-400" style={{left:`${a.min_battery_guardrail}%`}} /></div></div>
        <p className="mt-3 text-[9px] text-slate-500">Masjid donation <b className="text-amber-400">{a.masjid_donation_kwh.toFixed(1)} kWh</b></p>
      </div>
      <div className="rounded-xl border border-sky-400/20 bg-slate-900/70 p-4">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold">Plaza Shop 4-B — Workshop</p><p className="text-[9px] text-sky-400">CONSUMER</p></div><Battery className="h-5 w-5 text-sky-400" /></div>
        <div className="mt-3 flex items-end justify-between"><div><p className="text-[9px] text-slate-500">Live Wallet</p><p className="font-mono text-xl font-bold">Rs. {b.wallet_pkr.toFixed(0)}</p></div><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 font-mono text-[9px] text-emerald-400">Rs. {b.saved_vs_grid_pkr.toFixed(0)} saved • 38.5%</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-[10px]"><p>Load <b className="text-sky-400">{b.load_kw.toFixed(2)} kW</b></p><p>Battery <b>{b.battery_pct.toFixed(0)}%</b></p></div>
        <div className="mt-4 rounded-lg border border-sky-400/20 bg-sky-400/5 px-3 py-2 text-[10px] text-sky-300">Max buy guardrail <b className="float-right font-mono">Rs. {b.max_buy_price_pkr.toFixed(0)}/kWh</b></div>
      </div>
      <div className="lg:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
        <div><p className="text-[9px] text-slate-500">LATEST ACTIVE SETTLEMENT</p><p className="mt-1 font-mono text-sm"><span className="text-emerald-400">{nameToLabel(trade.from)}</span> <span className="text-slate-500">→</span> <span className="text-sky-400">{nameToLabel(trade.to)}</span> <span className="ml-2 text-white">{trade.kwh.toFixed(1)} kWh @ Rs. {trade.clearing_price_pkr.toFixed(0)}</span></p></div>
        {trade.approved_by_guardian ? <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-[10px] font-bold text-emerald-400"><ShieldCheck className="h-3.5 w-3.5" />Approved by Grid-Guardian</span> : <span className="flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1.5 text-[10px] font-bold text-rose-400"><ShieldAlert className="h-3.5 w-3.5" />Blocked by Grid-Guardian</span>}
      </div>
    </section>
  );
}
