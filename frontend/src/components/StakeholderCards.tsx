import { Battery, ShieldAlert, ShieldCheck, Sun } from "lucide-react";
import { parseConsumerName } from "@/lib/billSync";
import type { HouseNameOverrides } from "@/lib/societyNodes";
import type { ActiveTrade, HousesState } from "@/types/grid";

export default function StakeholderCards({
  houses,
  trade,
  houseNameOverrides,
}: {
  houses: HousesState;
  trade: ActiveTrade;
  houseNameOverrides?: HouseNameOverrides;
}) {
  const a = houses.house_a;
  const b = houses.house_b;
  const gain = a.wallet_pkr - a.wapda_baseline_pkr;
  const houseAName =
    houseNameOverrides?.house_a?.name ||
    parseConsumerName(a.name)?.displayName ||
    "House 14-A";
  const houseBName =
    houseNameOverrides?.house_b?.name ||
    parseConsumerName(b.name)?.displayName ||
    "Plaza Shop 4-B";
  const nameToLabel = (key: string) =>
    key === "house_a" ? houseAName : key === "house_b" ? houseBName : "Jamia Masjid";
  return (
    <section className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="solis-card highlight-ring min-w-0 p-4">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold">{houseAName}</p><p className="text-[9px] text-emerald-400">PROSUMER</p></div><Sun className="h-5 w-5 text-emerald-400" /></div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2"><div className="min-w-0"><p className="text-[9px] solis-muted">Live Wallet</p><p className="whitespace-nowrap font-mono text-xl font-bold">Rs. {a.wallet_pkr.toFixed(0)}</p></div><span className="max-w-full rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 font-mono text-[9px] leading-4 text-emerald-500">+Rs. {gain.toFixed(0)} vs Net-Billing</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-[10px]"><p>Solar <b className="text-emerald-500">{a.solar_kw.toFixed(2)} kW</b></p><p>Local load <b>{a.load_kw.toFixed(2)} kW</b></p></div>
        <div className="mt-3"><div className="flex items-center justify-between text-[9px] solis-muted"><span>Battery</span><span>{a.battery_pct.toFixed(0)}%</span></div><div className="relative mt-1 h-2 rounded-full" style={{ background: "var(--solis-border)" }}><div className="absolute top-0 h-full rounded-full bg-emerald-500" style={{width:`${a.battery_pct}%`}} /><div className="absolute top-[-3px] h-4 w-px bg-amber-500" style={{left:`${a.min_battery_guardrail}%`}} /></div></div>
        <p className="mt-3 text-[9px] solis-muted">Masjid donation <b className="text-amber-500">{a.masjid_donation_kwh.toFixed(1)} kWh</b></p>
      </div>
      <div className="solis-card min-w-0 p-4">
        <div className="flex items-start justify-between"><div><p className="text-xs font-bold">{houseBName}</p><p className="text-[9px] text-sky-400">CONSUMER</p></div><Battery className="h-5 w-5 text-sky-400" /></div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2"><div className="min-w-0"><p className="text-[9px] solis-muted">Live Wallet</p><p className="whitespace-nowrap font-mono text-xl font-bold">Rs. {b.wallet_pkr.toFixed(0)}</p></div><span className="max-w-full rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 font-mono text-[9px] leading-4 text-emerald-500">Rs. {b.saved_vs_grid_pkr.toFixed(0)} saved • 38.5%</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 text-[10px]"><p>Load <b className="text-cyan-500">{b.load_kw.toFixed(2)} kW</b></p><p>Battery <b>{b.battery_pct.toFixed(0)}%</b></p></div>
        <div className="mt-4 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-3 py-2 text-[10px] text-cyan-600 dark:text-cyan-300">Max buy guardrail <b className="float-right font-mono">Rs. {b.max_buy_price_pkr.toFixed(0)}/kWh</b></div>
      </div>
      <div className="solis-card lg:col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0"><p className="text-[9px] solis-muted">LATEST ACTIVE SETTLEMENT</p><p className="mt-1 break-words font-mono text-sm"><span className="text-emerald-500">{nameToLabel(trade.from)}</span> <span className="solis-muted">→</span> <span className="text-cyan-500">{nameToLabel(trade.to)}</span> <span className="ml-2">{trade.kwh.toFixed(4)} kWh @ Rs. {trade.clearing_price_pkr.toFixed(0)}</span></p></div>
        {trade.approved_by_guardian ? <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[10px] font-bold text-emerald-500"><ShieldCheck className="h-3.5 w-3.5" />Approved by Grid-Guardian</span> : <span className="flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[10px] font-bold text-red-500"><ShieldAlert className="h-3.5 w-3.5" />Blocked by Grid-Guardian</span>}
      </div>
    </section>
  );
}
