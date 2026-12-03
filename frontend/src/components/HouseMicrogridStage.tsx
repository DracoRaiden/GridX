"use client";

import { useMemo } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BatteryCharging, Cloud, House, Moon, Sun, ZoomIn, ZoomOut, Zap } from "lucide-react";
import type { ActiveTrade, GridState, HousesState } from "@/types/grid";
import { getSocietyNodes, timeOfDay, weatherFor } from "@/lib/societyNodes";

export type ZoomLevel = "house" | "neighborhood";

interface Props {
  grid: GridState;
  houses: HousesState;
  trade: ActiveTrade;
  selectedNodeId: string;
  zoomLevel: ZoomLevel;
  onSelectNode: (id: string) => void;
  onZoomLevelChange: (level: ZoomLevel) => void;
}

function IsometricHouse({ mode, nodeKind, storm, activeFlow }: { mode: string; nodeKind: string; storm: boolean; activeFlow: boolean }) {
  const night = mode === "night";
  const dusk = mode === "dusk";
  const wall = night ? "#353943" : dusk ? "#f5d6b7" : "#f8fafc";
  const sideWall = night ? "#272b33" : dusk ? "#c99571" : "#cbd5e1";
  const roof = night ? "#202631" : "#475569";
  const isMosque = nodeKind === "community";
  const isCommercial = nodeKind === "consumer";
  return (
    <svg viewBox="0 0 900 440" className="absolute inset-0 h-full w-full" aria-label="Isometric home solar energy system">
      <defs>
        <linearGradient id="solis-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#0f172a" : dusk ? "#7c3f5b" : mode === "dawn" ? "#f6b88b" : "#8ed9ff"} /><stop offset="1" stopColor={night ? "#17212d" : dusk ? "#f2a66f" : mode === "dawn" ? "#ffe0ae" : "#e4f6ff"} /></linearGradient>
        <linearGradient id="solis-ground" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#26313c" : "#b9d7c6"} /><stop offset="1" stopColor={night ? "#1c252d" : "#e2ebdf"} /></linearGradient>
        <linearGradient id="solis-roof" x1="0" x2="1" y1="0" y2="1"><stop stopColor={night ? "#303746" : "#64748b"} /><stop offset="1" stopColor={night ? "#171d27" : "#334155"} /></linearGradient>
        <linearGradient id="solis-glass" x1="0" x2="1" y1="0" y2="1"><stop stopColor={night || dusk ? "#fbbf24" : "#bfdbfe"} /><stop offset="1" stopColor={night || dusk ? "#92400e" : "#60a5fa"} /></linearGradient>
        <filter id="warm-glow"><feGaussianBlur stdDeviation="9" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <clipPath id="solis-pv-roof"><path d="m307 197 109-55 103 55-109 57Z" /></clipPath>
      </defs>
      <rect width="900" height="440" fill="url(#solis-sky)" />
      {night && <g fill="#fff7d6" opacity=".8"><circle cx="92" cy="58" r="1.5" /><circle cx="174" cy="104" r="1" /><circle cx="303" cy="53" r="1.5" /><circle cx="682" cy="64" r="1" /><circle cx="786" cy="117" r="1.5" /><circle cx="545" cy="39" r="1" /></g>}
      <circle cx={night ? "748" : "735"} cy={night ? "68" : "78"} r={night ? "26" : "34"} fill={night ? "#f8e6bf" : dusk ? "#fb923c" : "#fde68a"} opacity=".9" />
      {storm && <g className="slow-cloud" fill={night ? "#111827" : "#64748b"} opacity=".6"><ellipse cx="145" cy="85" rx="72" ry="25" /><ellipse cx="196" cy="82" rx="45" ry="31" /><ellipse cx="105" cy="88" rx="35" ry="24" /><ellipse cx="735" cy="126" rx="87" ry="27" /><ellipse cx="780" cy="119" rx="48" ry="34" /></g>}
      <path d="M0 235 135 130l105 80 165-134 126 116 118-99 251 154v55H0Z" fill={night ? "#263449" : dusk ? "#916e78" : "#79a9a0"} opacity=".7" />
      <path d="M0 258 190 185l105 71 160-85 119 74 148-94 178 113v38H0Z" fill={night ? "#1c2838" : dusk ? "#a78381" : "#61918a"} opacity=".76" />
      <path d="M0 282h900v158H0Z" fill="url(#solis-ground)" />
      <path d="m137 369 360-100 275 102-345 69Z" fill={night ? "#49515b" : "#d4d7d1"} opacity=".75" />
      <path d="m250 210 184-94 197 94-184 102Z" fill="url(#solis-roof)" stroke={night ? "#64748b" : "#334155"} strokeWidth="5" />
      <path d="m250 210 197 102v91L250 297Z" fill={wall} stroke={night ? "#475569" : "#94a3b8"} strokeWidth="3" />
      <path d="m447 312 184-102v90L447 403Z" fill={sideWall} stroke={night ? "#475569" : "#94a3b8"} strokeWidth="3" />
      {!isMosque && <>
        <path d="m307 197 109-55 103 55-109 57Z" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="3" />
        <g clipPath="url(#solis-pv-roof)" fill="none" stroke="#7dd3fc" strokeWidth="1.5" opacity=".82">
          <path d="m295 173 129 72m-112-85 129 72m-112-85 129 72m-112-85 129 72" />
          <path d="m337 113 116 169m-87-184 116 169m-87-184 116 169m-87-184 116 169" />
        </g>
        <path d="m278 229 31 16v35l-31-16Z" fill="url(#solis-glass)" stroke="#dbeafe" strokeWidth="4" filter={night || dusk ? "url(#warm-glow)" : undefined} />
        <path d="m329 256 32 17v36l-32-17Z" fill="url(#solis-glass)" stroke="#dbeafe" strokeWidth="4" filter={night || dusk ? "url(#warm-glow)" : undefined} />
        <path d="m380 282 32 17v36l-32-17Z" fill="url(#solis-glass)" stroke="#dbeafe" strokeWidth="4" filter={night || dusk ? "url(#warm-glow)" : undefined} />
        <path d="m285 234 0 30m7-27v31m44-5v31m8-27v31m43-4v31m8-27v31" stroke="#e0f2fe" strokeWidth="1.5" opacity=".72" />
        <path d="m405 293 29 15v58l-29-15Z" fill={night || dusk ? "#713f24" : "#8b5e3c"} stroke={night ? "#d6a56f" : "#6b442d"} strokeWidth="3" />
        <path d="m411 300 18 10v43l-18-10Z" fill="none" stroke={night || dusk ? "#fbbf24" : "#c89b72"} strokeWidth="2" />
        <circle cx="426" cy="331" r="2" fill="#fbbf24" />
        <path d="m400 359 38 20 18-10-39-21Z" fill={night ? "#475569" : "#94a3b8"} />
        <path d="m475 286 39-22v44l-39 22Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#e2e8f0" strokeWidth="4" filter={night || dusk ? "url(#warm-glow)" : undefined} />
        <path d="m527 258 39-22v44l-39 22Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#e2e8f0" strokeWidth="4" filter={night || dusk ? "url(#warm-glow)" : undefined} />
        <path d="m489 289v34m-7-30v34m52-60v34m-7-30v34" stroke="#e0f2fe" strokeWidth="1.5" opacity=".72" />
        <path d="m461 312 184-102" stroke={night ? "#64748b" : "#e2e8f0"} strokeWidth="5" />
        <path d="m250 210 197 102" stroke={night ? "#64748b" : "#e2e8f0"} strokeWidth="5" />
        <path d="m447 116 14-22 14 22m-14-22v22" fill={night ? "#475569" : "#94a3b8"} stroke={night ? "#64748b" : "#e2e8f0"} strokeWidth="3" />
        <path d="m452 318 24-13v67l-24 13Z" fill={night ? "#17212d" : "#64748b"} stroke={night ? "#94a3b8" : "#cbd5e1"} strokeWidth="3" />
        <path d="m458 327 12-6m-12 15 12-6m-12 15 12-6" stroke="#f97316" strokeWidth="2" />
      </>}
      {isMosque && <>
        <path d="m286 281 160-84 150 77-150 83Z" fill={wall} stroke="#94a3b8" strokeWidth="3" />
        <path d="m304 279 142-72 129 67-130 68Z" fill={roof} />
        <path d="M386 219a60 48 0 0 1 120 0v18H386Z" fill="#fbbf24" stroke="#fde68a" strokeWidth="3" />
        <path d="M441 196v-24m-10 9 10-10 10 10" fill="none" stroke="#f59e0b" strokeWidth="4" />
        <path d="M329 277v62m234-61v54" stroke="#fbbf24" strokeWidth="7" />
      </>}
      {isCommercial && <>
        <path d="m472 302 151-84v68l-151 84Z" fill="#0f172a" stroke="#38bdf8" strokeWidth="4" />
        <path d="m490 311 111-62m-111 89 111-62m-111 89 111-62" stroke="#7dd3fc" strokeWidth="4" />
        <text x="487" y="221" fill="#f97316" fontSize="16" fontWeight="bold">WORKSHOP</text>
      </>}
      {!isMosque && <>
        <path d="m629 271 68 36v-94l-68-37Z" fill={night ? "#e2e8f0" : "#f8fafc"} stroke="#64748b" strokeWidth="3" />
        <path d="m642 250 42 22v47l-42-22Z" fill="#1e293b" stroke="#f97316" strokeWidth="4" />
        <circle cx="674" cy="270" r="4" fill="#fdba74" filter="url(#warm-glow)" />
        <path d="m643 305 40 21v37l-40-21Z" fill="#334155" stroke="#cbd5e1" strokeWidth="3" />
        <path d="m650 315 25 13m-25-3 25 13m-25-3 18 9" stroke="#34d399" strokeWidth="3" />
        <path d="m632 253-10-5v39l19 10m-18 17 20 10" fill="none" stroke="#f97316" strokeWidth="3" className={activeFlow ? "conduit-flow" : ""} />
      </>}
      <path d="M0 392h900" stroke={night ? "#f59e0b" : "#94a3b8"} strokeWidth="5" opacity=".55" />
      <path d="M160 384h128m73 0h90m240 0h104" stroke="#f8fafc" strokeWidth="4" strokeDasharray="20 18" opacity=".55" />
      {activeFlow && <g fill="#f97316" filter="url(#warm-glow)"><circle cx="394" cy="167" r="5" /><circle cx="585" cy="298" r="5" /></g>}
    </svg>
  );
}

function Callout({ className, label, value, detail, color = "text-orange-500" }: { className: string; label: string; value: string; detail: string; color?: string }) {
  const dotColor = color === "text-cyan-500" ? "bg-cyan-500" : color === "text-emerald-500" ? "bg-emerald-500" : color === "text-red-500" ? "bg-red-500" : "bg-orange-500";
  return <div className={`absolute z-10 rounded-xl border px-3 py-2 shadow-lg backdrop-blur-md ${className}`} style={{ background: "color-mix(in srgb, var(--solis-panel) 88%, transparent)", borderColor: "var(--solis-border)" }}><p className="flex items-center gap-1.5 text-[9px] solis-muted"><span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />{label}</p><p className={`mt-1 font-mono text-lg font-bold ${color}`}>{value}</p><p className="text-[9px] solis-muted">{detail}</p></div>;
}

export default function HouseMicrogridStage({ grid, houses, trade, selectedNodeId, zoomLevel, onSelectNode, onZoomLevelChange }: Props) {
  const nodes = useMemo(() => getSocietyNodes(houses, grid), [houses, grid]);
  const selected = nodes.find(node => node.id === selectedNodeId) || nodes[0];
  const mode = timeOfDay(grid.sim_time);
  const isLiveA = selected.id === "house_a";
  const isMasjid = selected.id === "masjid";
  const solar = selected.solarKw;
  const load = selected.loadKw;
  const battery = selected.batteryPct;
  const batteryFlow = solar > load && battery < 98 ? solar - load : load > solar && battery > (isLiveA ? houses.house_a.min_battery_guardrail : 20) ? -Math.min(load - solar, 0.6) : 0;
  const gridFlow = solar > load ? solar - load - Math.max(0, batteryFlow) : Math.max(0, load - solar - Math.abs(Math.min(0, batteryFlow)));
  const activeTrade = trade.kwh > 0 && trade.approved_by_guardian;
  const nodeInTrade = activeTrade && (trade.from === selected.id || trade.to === selected.id);
  const flowLabel = grid.kunda_alert.detected
    ? "Kunda Locked"
    : nodeInTrade
      ? trade.from === selected.id ? "Exporting @ Rs. 40" : "Importing @ Rs. 40"
      : solar > load ? "Exporting @ Rs. 40" : "Grid Backup @ Rs. 65";
  const kunda = grid.kunda_alert.detected;

  return (
    <section className="solis-card">
      {kunda && <div className="absolute left-1/2 top-14 z-30 flex max-w-[90%] -translate-x-1/2 items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/90 px-4 py-3 text-white shadow-xl alert-pulse"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /><div><p className="text-xs font-black">GRID-GUARDIAN KIRCHHOFF THEFT ALERT</p><p className="mt-1 text-[10px]">{grid.kunda_alert.leak_kw.toFixed(2)} kW leak • {grid.kunda_alert.isolated_node || "Node isolated"} • {grid.kunda_alert.explanation}</p></div></div>}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${selected.source === "LIVE SYNC" ? "bg-emerald-500/10 text-emerald-500" : "bg-cyan-500/10 text-cyan-500"}`}>{selected.source}</span>
          <div><p className="text-xs font-bold">{selected.name} <span className="font-normal solis-muted">• ID: {selected.nodeId}</span></p><p className="text-[9px] solis-muted">{selected.subtitle}</p></div>
          <span className="rounded-full border px-2 py-1 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>{weatherFor(grid)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[9px] font-semibold solis-muted" style={{ borderColor: "var(--solis-border)" }}>{mode === "night" ? <Moon className="h-3 w-3 text-indigo-400" /> : <Sun className="h-3 w-3 text-orange-500" />}{grid.sim_time} • {mode === "night" ? "Night Mode" : mode === "dusk" ? "Golden Dusk" : mode === "dawn" ? "Dawn" : "Daytime"}</span>
          {zoomLevel === "house" ? <button onClick={() => onZoomLevelChange("neighborhood")} className="solis-action flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomOut className="h-3.5 w-3.5" />Zoom Out • Sector C Map</button> : <button onClick={() => onZoomLevelChange("house")} className="solis-action flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomIn className="h-3.5 w-3.5" />Zoom In: {selected.name}</button>}
        </div>
      </div>

      <div className={`relative h-[440px] overflow-hidden transition-all duration-500 ${mode} ${zoomLevel === "house" ? "stage-house-view" : "stage-neighborhood-view"}`} style={{ background: mode === "night" ? "#111827" : mode === "dusk" ? "#e6b29a" : mode === "dawn" ? "#f6d2b3" : "#dff4ff" }}>
        {zoomLevel === "house" ? <>
          <div className="absolute right-4 top-4 z-10 flex items-center gap-1 rounded-full border border-white/30 bg-slate-950/30 px-2.5 py-1 text-[9px] text-white backdrop-blur"><Cloud className="h-3 w-3" />{grid.active_scenario === "CLOUD_DROP" ? "Cloud Drop • -60% yield" : "Sector C • Clear skies"}</div>
          <IsometricHouse mode={mode} nodeKind={selected.kind} storm={grid.active_scenario === "CLOUD_DROP"} activeFlow={solar > 0 || activeTrade} />
          <svg viewBox="0 0 1000 440" className="pointer-events-none absolute inset-0 h-full w-full">
            <path d="M282 115h100v76" fill="none" stroke="#f97316" strokeWidth="2" strokeDasharray="3 7" className={solar > 0 ? "conduit-flow" : ""} />
            <path d="M500 100v76h36" fill="none" stroke="#06b6d4" strokeWidth="2" strokeDasharray="3 7" />
            <path d="M252 375h150v-66" fill="none" stroke="#10b981" strokeWidth="2" strokeDasharray="3 7" className={batteryFlow !== 0 ? "conduit-flow" : ""} />
            <path d="M745 376h-120v-80" fill="none" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="2" strokeDasharray="3 7" className={kunda ? "alert-pulse" : gridFlow > 0 || activeTrade ? "conduit-flow" : ""} />
            {solar > 0 && <circle r="5" fill="#f97316" className="orb-travel"><animateMotion dur="2.4s" repeatCount="indefinite" path="M282 115h100v76" /></circle>}
          </svg>
          <Callout className="left-[3%] top-[8%]" label="PV GENERATION" value={`${solar.toFixed(2)} kW`} detail={solar > 0 ? "Rs. 30.50/kWh seller net" : "Solar standby"} />
          <Callout className="left-[42%] top-[6%]" label="LIVE LOAD" value={`${load.toFixed(2)} kW`} detail={isMasjid ? "Community load estimate" : "Household consumption"} color="text-cyan-500" />
          <Callout className="bottom-[7%] left-[3%]" label={`BATTERY ${battery.toFixed(0)}%`} value={`${Math.abs(batteryFlow).toFixed(2)} kW`} detail={`${batteryFlow > 0 ? "Charging" : batteryFlow < 0 ? "Discharging" : "Standby"} • Min ${isLiveA ? houses.house_a.min_battery_guardrail.toFixed(0) : "20"}%`} color="text-emerald-500" />
          <Callout className="bottom-[7%] right-[3%]" label="P2P / SOCIETY GRID" value={`${gridFlow.toFixed(2)} kW`} detail={flowLabel} color={kunda ? "text-red-500" : "text-orange-500"} />
          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-slate-950/55 px-3 py-1.5 text-[9px] text-white backdrop-blur"><Zap className="h-3 w-3 text-orange-400" />{isMasjid ? `${houses.masjid.total_donated_kwh.toFixed(1)} kWh charity received` : activeTrade ? `${trade.kwh.toFixed(1)} kWh @ Rs. ${trade.clearing_price_pkr.toFixed(2)}/kWh P2P` : "PV → Inverter → Smart Meter → Society Grid"}</div>
        </> : <>
          <div className="absolute inset-0 bg-[linear-gradient(150deg,transparent_44%,rgba(100,116,139,.18)_44%,rgba(100,116,139,.18)_56%,transparent_56%),linear-gradient(30deg,transparent_45%,rgba(100,116,139,.13)_45%,rgba(100,116,139,.13)_55%,transparent_55%)]" />
          <svg viewBox="0 0 1000 440" className="absolute inset-0 h-full w-full"><path d="M100 220h800M500 35v370M175 77l650 285M175 365 825 75" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="3" strokeDasharray="7 12" opacity=".58" className={kunda ? "alert-pulse" : activeTrade ? "conduit-flow" : ""} /><circle cx="500" cy="220" r="59" fill="var(--solis-panel)" stroke={grid.transformer_load_pct >= 80 ? "#ef4444" : "#f97316"} strokeWidth="5" /><text x="500" y="211" fill="var(--solis-text)" fontSize="14" fontWeight="700" textAnchor="middle">TRANSFORMER</text><text x="500" y="237" fill="#f97316" fontSize="22" fontWeight="800" textAnchor="middle">{grid.transformer_load_pct.toFixed(1)}%</text><text x="500" y="256" fill="var(--solis-muted)" fontSize="10" textAnchor="middle">CAP {grid.transformer_cap_pct}%</text></svg>
          <div className="absolute left-1/2 top-[12%] -translate-x-1/2 rounded-full border border-orange-500/30 bg-[var(--solis-panel)] px-3 py-1.5 font-mono text-[10px] font-bold text-orange-500">P2P CLEARING • Rs. 40.00/kWh</div>
          <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-2 rounded-lg border px-3 py-2 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><span className="text-emerald-500">● LIVE SYNC</span><span className="text-cyan-500">● NEIGHBOR SYNC</span><span className="text-red-500">● KUNDA ALERT</span></div>
          {nodes.map((node, index) => {
            const positions = ["left-[5%] top-[24%]", "right-[5%] top-[24%]", "right-[5%] bottom-[10%]", "left-[5%] bottom-[10%]", "left-[27%] top-[8%]", "right-[27%] top-[8%]"];
            return <button key={node.id} onClick={() => { onSelectNode(node.id); onZoomLevelChange("house"); }} className={`group absolute z-10 w-[170px] rounded-xl border p-3 text-left shadow-lg transition duration-300 hover:-translate-y-1 hover:scale-[1.03] hover:border-orange-500 ${positions[index]} ${selectedNodeId === node.id ? "border-orange-500 ring-2 ring-orange-500/20" : ""}`} style={{ background: "var(--solis-panel)", borderColor: selectedNodeId === node.id ? "#f97316" : "var(--solis-border)" }}>
              <span className={`absolute -right-1 -top-1 rounded-full px-1.5 py-0.5 text-[7px] font-black ${node.source === "LIVE SYNC" ? "bg-emerald-500 text-white" : "bg-cyan-600 text-white"}`}>{node.source === "LIVE SYNC" ? "LIVE" : "PEER"}</span>
              <span className="flex items-center justify-between"><House className="h-4 w-4 text-orange-500" /><span className="text-[8px] solis-muted">{node.nodeId}</span></span>
              <span className="mt-2 block text-[10px] font-bold">{node.name}</span><span className="block truncate text-[8px] solis-muted">{node.subtitle}</span>
              <span className="mt-2 block font-mono text-[9px]"><span className="text-orange-500">PV {node.solarKw.toFixed(1)}</span> • Load {node.loadKw.toFixed(1)} kW</span>
              <span className="mt-1 block text-[8px] text-emerald-500">Battery {node.batteryPct.toFixed(0)}% • Click to zoom in</span>
            </button>;
          })}
          <button onClick={() => onZoomLevelChange("house")} className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white shadow"><ZoomIn className="h-3.5 w-3.5" />Zoom In: {selected.name}</button>
        </>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex items-center gap-2"><ArrowLeftRight className="h-3.5 w-3.5 text-orange-500" />{zoomLevel === "house" ? `${selected.name} • Local energy balance` : "Sector C Private Society • 6 nodes + transformer"}</div>
        <div className="flex items-center gap-3"><span><ArrowUpRight className="mr-1 inline h-3 w-3 text-emerald-500" />Export</span><span><ArrowDownLeft className="mr-1 inline h-3 w-3 text-cyan-500" />Import</span><span><BatteryCharging className="mr-1 inline h-3 w-3 text-orange-500" />Storage</span></div>
      </div>
    </section>
  );
}
