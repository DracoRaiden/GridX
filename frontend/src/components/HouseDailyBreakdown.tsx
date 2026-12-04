"use client";

import { useState } from "react";
import { BatteryCharging, Coins, Gauge, TrendingUp, Zap } from "lucide-react";
import type { ActiveTrade, GridState, HousesState } from "@/types/grid";
import { getSocietyNodes } from "@/lib/societyNodes";

type Tab = "Generation" | "Battery" | "P2P & Grid" | "Load & Earnings";

export default function HouseDailyBreakdown({ grid, houses, trade, selectedNodeId, firebaseConnected }: { grid: GridState; houses: HousesState; trade: ActiveTrade; selectedNodeId: string; firebaseConnected: boolean }) {
  const [tab, setTab] = useState<Tab>("Generation");
  const nodes = getSocietyNodes(houses, grid);
  const node = nodes.find(item => item.id === selectedNodeId) || nodes[0];
  const nodeOnline = node.source === "NEIGHBOR SYNC" || firebaseConnected;
  const syncLabel = node.source === "NEIGHBOR SYNC" ? "PEER ONLINE" : firebaseConnected ? "LIVE SYNC" : "OFFLINE • LAST SYNC";
  const isProsumer = node.kind === "prosumer";
  const dailyKwh = isProsumer ? Math.max(node.solarKw * 2.4, trade.kwh) : Math.max(trade.kwh, node.loadKw * 0.8);
  const netValue = node.dailyValuePkr || (isProsumer ? dailyKwh * 30.5 : dailyKwh * 25);
  const liveHouseA = selectedNodeId === "house_a";
  const liveHouseB = selectedNodeId === "house_b";
  const guardrail = liveHouseA ? `Min Battery ${houses.house_a.min_battery_guardrail.toFixed(0)}%` : liveHouseB ? `Max Buy Rs. ${houses.house_b.max_buy_price_pkr.toFixed(0)}/kWh` : node.kind === "prosumer" ? "Min Battery 30%" : "Max Buy Rs. 45/kWh";
  const hour = Number(grid.sim_time.slice(0, 2)) || 6;
  const bars = Array.from({ length: 24 }, (_, index) => {
    const daylight = Math.max(0, Math.sin(((index - 6) / 12) * Math.PI));
    const progress = index <= hour ? 1 : 0.28;
    return Math.max(8, Math.round((isProsumer ? daylight : (index >= 17 || index < 7 ? .72 : .38)) * progress * 84));
  });
  const tabs: Tab[] = ["Generation", "Battery", "P2P & Grid", "Load & Earnings"];
  const chartTitle = tab === "Generation" ? "Solar energy profile" : tab === "Battery" ? "Battery charge / discharge" : tab === "P2P & Grid" ? "Society energy exchange" : "Load & earnings profile";
  const batteryCharge = isProsumer ? Math.max(0, node.solarKw - node.loadKw) * .5 : 0;
  const batteryDischarge = !isProsumer ? Math.min(node.loadKw, .4) : Math.max(0, node.loadKw - node.solarKw) * .25;
  return (
    <section className="solis-card">
      <header className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--solis-border)" }}><div><h2 className="text-xs font-bold">Daily Data • {node.name}</h2><p className="mt-1 text-[9px] solis-muted">{nodeOnline ? "Latest reading with a modeled time-of-day profile" : "Offline • last available reading with a modeled profile"} through {grid.sim_time}</p></div><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${nodeOnline ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-600"}`}>{syncLabel}</span></header>
      <div className="grid gap-4 p-4 lg:grid-cols-[1.05fr_.95fr]">
        <div className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
          <div className="flex items-start justify-between gap-4"><div><p className="text-[9px] solis-muted">{isProsumer ? "DAILY YIELD / ENERGY TRADED" : "DAILY ENERGY / SAVINGS"}</p><p className="mt-1 font-mono text-3xl font-black">{dailyKwh.toFixed(1)} <span className="text-sm font-semibold solis-muted">kWh</span></p><p className="mt-2 text-[10px] font-semibold text-emerald-500">Rs. {netValue.toFixed(0)} {isProsumer ? "net earnings" : "estimated savings"}</p></div><TrendingUp className="h-5 w-5 text-orange-500" /></div>
          <div className="mt-4 flex h-16 items-end gap-1">{bars.map((height, index) => <div key={index} className={`flex-1 rounded-t-sm ${index <= hour ? "bg-orange-500/75" : "bg-slate-400/20"}`} style={{ height: `${height}%` }} title={`${index}:00`} />)}</div>
          <div className="mt-1 flex justify-between text-[8px] solis-muted"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
          <p className="mt-3 inline-flex rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] font-bold text-emerald-500">{isProsumer ? "+2.77x vs Rs. 11 net-billing" : "-38.5% vs Rs. 65 grid"}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[{ icon: Coins, label: "Wallet Balance", value: `Rs. ${node.walletPkr.toFixed(0)}`, color: "text-orange-500" }, { icon: BatteryCharging, label: "Daily Battery", value: `${batteryCharge.toFixed(1)} / ${batteryDischarge.toFixed(1)} kWh`, color: "text-emerald-500" }, { icon: Zap, label: "Masjid Charity", value: `${liveHouseA ? houses.house_a.masjid_donation_kwh : selectedNodeId === "masjid" ? houses.masjid.total_donated_kwh : 0} kWh`, color: "text-amber-500" }, { icon: Gauge, label: "Active Guardrail", value: guardrail, color: "text-cyan-500" }].map(({ icon: Icon, label, value, color }) => <div key={label} className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><Icon className={`h-4 w-4 ${color}`} /><p className="mt-2 text-[9px] solis-muted">{label}</p><p className="mt-1 text-[10px] font-bold">{value}</p></div>)}
        </div>
      </div>
      <div className="px-4 pb-4">
        <div className="flex flex-wrap gap-1 border-b pb-2" style={{ borderColor: "var(--solis-border)" }}>{tabs.map(item => <button key={item} onClick={() => setTab(item)} className={`rounded-full border px-3 py-1.5 text-[9px] font-semibold transition ${tab === item ? "border-orange-500/70 bg-orange-500/10 text-orange-500" : "border-transparent solis-muted hover:border-[var(--solis-border)]"}`}>{item}</button>)}</div>
        <div className="grid gap-3 pt-3 sm:grid-cols-[1fr_auto] sm:items-center"><div><p className="text-[10px] font-bold">{chartTitle}</p><div className="mt-2 flex h-8 items-end gap-1">{bars.slice(0, 18).map((height, index) => <div key={index} className={`w-3 rounded-t ${tab === "Battery" ? "bg-emerald-500/70" : tab === "P2P & Grid" ? "bg-cyan-500/70" : "bg-orange-500/70"}`} style={{ height: `${Math.max(14, height * .38)}px` }} />)}</div></div><div className="flex flex-wrap gap-2 text-[9px] solis-muted"><span className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>Inverter <b className={nodeOnline ? "text-emerald-500" : "text-amber-600"}>{nodeOnline ? "Online" : "Offline"}</b></span><span className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>P2P rate <b className="text-orange-500">Rs. 40.00/kWh</b></span><span className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>Latest trade <b>{trade.kwh.toFixed(1)} kWh • {trade.timestamp}</b></span></div></div>
      </div>
    </section>
  );
}
