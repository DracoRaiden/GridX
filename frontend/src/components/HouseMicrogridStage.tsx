"use client";

import { useMemo } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BatteryCharging, Cloud, House, Moon, Sun, ZoomIn, ZoomOut, Zap } from "lucide-react";
import type { ActiveTrade, GridState, HousesState } from "@/types/grid";
import { getSocietyNodes, timeOfDay, weatherFor } from "@/lib/societyNodes";
import SolarHouse, { houseAnchors, type HouseVariant } from "@/components/SolarHouse";

export type ZoomLevel = "house" | "neighborhood";

interface Props {
  grid: GridState;
  houses: HousesState;
  trade: ActiveTrade;
  selectedNodeId: string;
  zoomLevel: ZoomLevel;
  firebaseConnected: boolean;
  onSelectNode: (id: string) => void;
  onZoomLevelChange: (level: ZoomLevel) => void;
  hideZoomToggle?: boolean;
}

// House placement inside the 1000x440 stage (shared by the scene and the leader-line overlay).
const HOUSE_OX = 470;
const HOUSE_OY = 208;
const HOUSE_S = 14;

function IsometricHouse({ mode, nodeKind, storm, activeFlow }: { mode: string; nodeKind: string; storm: boolean; activeFlow: boolean }) {
  const night = mode === "night";
  const dusk = mode === "dusk";
  const variant: HouseVariant = nodeKind === "community" ? "community" : nodeKind === "consumer" ? "workshop" : "home";
  return (
    <svg viewBox="0 0 1000 440" className="absolute inset-0 h-full w-full" aria-label="Isometric home solar energy system">
      <defs>
        <linearGradient id="solis-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#0b0f17" : dusk ? "#7c3f5b" : mode === "dawn" ? "#f6b88b" : "#9fd3f2"} /><stop offset="1" stopColor={night ? "#1a1f29" : dusk ? "#f2a66f" : mode === "dawn" ? "#ffe0ae" : "#eef6fb"} /></linearGradient>
        <linearGradient id="solis-ground" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#1c2420" : "#c9dccb"} /><stop offset="1" stopColor={night ? "#121715" : "#e9efe6"} /></linearGradient>
      </defs>
      <rect width="1000" height="440" fill="url(#solis-sky)" />
      {night && <g fill="#fff7d6" opacity=".8"><circle cx="92" cy="58" r="1.5" /><circle cx="174" cy="104" r="1" /><circle cx="303" cy="43" r="1.5" /><circle cx="682" cy="54" r="1" /><circle cx="866" cy="117" r="1.5" /><circle cx="585" cy="29" r="1" /><circle cx="940" cy="40" r="1.2" /></g>}
      <circle cx={night ? "850" : "835"} cy={night ? "62" : "70"} r={night ? "24" : "32"} fill={night ? "#f8e6bf" : dusk ? "#fb923c" : "#fde68a"} opacity=".9" />
      {!night && <g fill="#fff" opacity=".7"><ellipse cx="150" cy="70" rx="60" ry="14" /><ellipse cx="190" cy="62" rx="34" ry="16" /><ellipse cx="760" cy="140" rx="70" ry="12" /></g>}
      {storm && <g className="slow-cloud" fill={night ? "#111827" : "#64748b"} opacity=".6"><ellipse cx="145" cy="85" rx="72" ry="25" /><ellipse cx="196" cy="82" rx="45" ry="31" /><ellipse cx="105" cy="88" rx="35" ry="24" /><ellipse cx="815" cy="126" rx="87" ry="27" /><ellipse cx="860" cy="119" rx="48" ry="34" /></g>}
      <path d="M0 245 150 140l117 80 183-134 140 116 131-99 279 164v40H0Z" fill={night ? "#1d2633" : dusk ? "#916e78" : "#a9c6c4"} opacity=".7" />
      <path d="M0 268 211 195l117 71 178-85 132 74 164-94 198 113v34H0Z" fill={night ? "#161e28" : dusk ? "#a78381" : "#8db3ae"} opacity=".76" />
      <path d="M0 290h1000v150H0Z" fill="url(#solis-ground)" />
      <path d="M0 418h1000" stroke={night ? "#f59e0b" : "#94a3b8"} strokeWidth="4" opacity=".4" />
      <SolarHouse ox={HOUSE_OX} oy={HOUSE_OY} s={HOUSE_S} mode={mode} idPrefix="stage" variant={variant} activeFlow={activeFlow} />
    </svg>
  );
}

function Callout({ className, label, value, detail, color = "text-orange-500" }: { className: string; label: string; value: string; detail: string; color?: string }) {
  const dotColor = color === "text-cyan-500" ? "bg-cyan-500" : color === "text-emerald-500" ? "bg-emerald-500" : color === "text-red-500" ? "bg-red-500" : "bg-orange-500";
  return <div className={`absolute z-10 rounded-xl border px-3 py-2 shadow-lg backdrop-blur-md ${className}`} style={{ background: "color-mix(in srgb, var(--solis-panel) 88%, transparent)", borderColor: "var(--solis-border)" }}><p className="flex items-center gap-1.5 text-[9px] solis-muted"><span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />{label}</p><p className={`mt-1 font-mono text-lg font-bold ${color}`}>{value}</p><p className="text-[9px] solis-muted">{detail}</p></div>;
}

export default function HouseMicrogridStage({ grid, houses, trade, selectedNodeId, zoomLevel, firebaseConnected, onSelectNode, onZoomLevelChange, hideZoomToggle = false }: Props) {
  const nodes = useMemo(() => getSocietyNodes(houses, grid), [houses, grid]);
  const visibleNodes = nodes.filter(node => node.source === "NEIGHBOR SYNC" || firebaseConnected);
  const selected = nodes.find(node => node.id === selectedNodeId) || nodes[0];
  const selectedOnline = selected.source === "NEIGHBOR SYNC" || firebaseConnected;
  const selectedSyncLabel = selected.source === "NEIGHBOR SYNC" ? "PEER ONLINE" : firebaseConnected ? "LIVE SYNC" : "OFFLINE • LAST SYNC";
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
  const anchors = houseAnchors(HOUSE_OX, HOUSE_OY, HOUSE_S);
  const pvLeader = `M215 112H${anchors.panels[0].toFixed(0)}V${anchors.panels[1].toFixed(0)}`;
  const loadLeader = `M790 128H${anchors.load[0].toFixed(0)}V${anchors.load[1].toFixed(0)}`;
  const batteryLeader = `M215 372H${anchors.battery[0].toFixed(0)}V${anchors.battery[1].toFixed(0)}`;
  const gridLeader = `M790 372H${anchors.meter[0].toFixed(0)}V${anchors.meter[1].toFixed(0)}`;

  return (
    <section className="solis-card">
      {kunda && <div className="absolute left-1/2 top-14 z-30 flex max-w-[90%] -translate-x-1/2 items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/90 px-4 py-3 text-white shadow-xl alert-pulse"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /><div><p className="text-xs font-black">GRID-GUARDIAN KIRCHHOFF THEFT ALERT</p><p className="mt-1 text-[10px]">{grid.kunda_alert.leak_kw.toFixed(2)} kW leak • {grid.kunda_alert.isolated_node || "Node isolated"} • {grid.kunda_alert.explanation}</p></div></div>}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${selectedOnline ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-600"}`}>{selectedSyncLabel}</span>
          <div><p className="text-xs font-bold">{selected.name} <span className="font-normal solis-muted">• ID: {selected.nodeId}</span></p><p className="text-[9px] solis-muted">{selected.subtitle}</p></div>
          <span className="rounded-full border px-2 py-1 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>{weatherFor(grid)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[9px] font-semibold solis-muted" style={{ borderColor: "var(--solis-border)" }}>{mode === "night" ? <Moon className="h-3 w-3 text-indigo-400" /> : <Sun className="h-3 w-3 text-orange-500" />}{grid.sim_time} • {mode === "night" ? "Night Mode" : mode === "dusk" ? "Golden Dusk" : mode === "dawn" ? "Dawn" : "Daytime"}</span>
          {!hideZoomToggle && (zoomLevel === "house" ? <button type="button" onClick={() => onZoomLevelChange("neighborhood")} className="solis-action flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomOut className="h-3.5 w-3.5" />Zoom Out • Sector C Map</button> : <button type="button" onClick={() => onZoomLevelChange("house")} className="solis-action flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomIn className="h-3.5 w-3.5" />Zoom In: {selected.name}</button>)}
        </div>
      </div>

      <div className={`relative h-[440px] overflow-hidden transition-all duration-500 ${mode} ${zoomLevel === "house" ? "stage-house-view" : "stage-neighborhood-view"}`} style={{ background: mode === "night" ? "#111827" : mode === "dusk" ? "#e6b29a" : mode === "dawn" ? "#f6d2b3" : "#dff4ff" }}>
        {zoomLevel === "house" ? <>
          <div className="absolute right-4 top-4 z-10 flex items-center gap-1 rounded-full border border-white/30 bg-slate-950/30 px-2.5 py-1 text-[9px] text-white backdrop-blur"><Cloud className="h-3 w-3" />{grid.active_scenario === "CLOUD_DROP" ? "Cloud Drop • -60% yield" : "Sector C • Clear skies"}</div>
          <IsometricHouse mode={mode} nodeKind={selected.kind} storm={grid.active_scenario === "CLOUD_DROP"} activeFlow={solar > 0 || activeTrade} />
          <svg viewBox="0 0 1000 440" className="pointer-events-none absolute inset-0 h-full w-full">
            <path d={pvLeader} fill="none" stroke="#f97316" strokeWidth="1.5" strokeDasharray="3 6" className={solar > 0 ? "conduit-flow" : ""} />
            <path d={loadLeader} fill="none" stroke="#06b6d4" strokeWidth="1.5" strokeDasharray="3 6" />
            <path d={batteryLeader} fill="none" stroke="#10b981" strokeWidth="1.5" strokeDasharray="3 6" className={batteryFlow !== 0 ? "conduit-flow" : ""} />
            <path d={gridLeader} fill="none" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="1.5" strokeDasharray="3 6" className={kunda ? "alert-pulse" : gridFlow > 0 || activeTrade ? "conduit-flow" : ""} />
            {[anchors.panels, anchors.load, anchors.battery, anchors.meter].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.5" fill="#fff" stroke={["#f97316", "#06b6d4", "#10b981", kunda ? "#ef4444" : "#10b981"][i]} strokeWidth="2" />)}
            {solar > 0 && !isMasjid && <circle r="4" fill="#f97316" className="orb-travel"><animateMotion dur="2.4s" repeatCount="indefinite" path={pvLeader} /></circle>}
          </svg>
          <Callout className="left-[3%] top-[8%]" label="PV GENERATION" value={`${solar.toFixed(2)} kW`} detail={solar > 0 ? "Rs. 30.50/kWh seller net" : "Solar standby"} />
          <Callout className="right-[3%] top-[15%]" label="LIVE LOAD" value={`${load.toFixed(2)} kW`} detail={isMasjid ? "Community load estimate" : "Household consumption"} color="text-cyan-500" />
          <Callout className="bottom-[7%] left-[3%]" label={`BATTERY ${battery.toFixed(0)}%`} value={`${Math.abs(batteryFlow).toFixed(2)} kW`} detail={`${batteryFlow > 0 ? "Charging" : batteryFlow < 0 ? "Discharging" : "Standby"} • Min ${isLiveA ? houses.house_a.min_battery_guardrail.toFixed(0) : "20"}%`} color="text-emerald-500" />
          <Callout className="bottom-[7%] right-[3%]" label="P2P / SOCIETY GRID" value={`${gridFlow.toFixed(2)} kW`} detail={flowLabel} color={kunda ? "text-red-500" : "text-orange-500"} />
          <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-slate-950/55 px-3 py-1.5 text-[9px] text-white backdrop-blur"><Zap className="h-3 w-3 text-orange-400" />{isMasjid ? `${houses.masjid.total_donated_kwh.toFixed(1)} kWh charity received` : activeTrade ? `${trade.kwh.toFixed(1)} kWh @ Rs. ${trade.clearing_price_pkr.toFixed(2)}/kWh P2P` : "PV → Inverter → Smart Meter → Society Grid"}</div>
        </> : <>
          <div className="absolute inset-0 bg-[linear-gradient(150deg,transparent_44%,rgba(100,116,139,.18)_44%,rgba(100,116,139,.18)_56%,transparent_56%),linear-gradient(30deg,transparent_45%,rgba(100,116,139,.13)_45%,rgba(100,116,139,.13)_55%,transparent_55%)]" />
          <svg viewBox="0 0 1000 440" className="absolute inset-0 h-full w-full"><path d="M100 220h800M500 35v370M175 77l650 285M175 365 825 75" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="3" strokeDasharray="7 12" opacity=".58" className={kunda ? "alert-pulse" : activeTrade ? "conduit-flow" : ""} /><circle cx="500" cy="220" r="59" fill="var(--solis-panel)" stroke={grid.transformer_load_pct >= 80 ? "#ef4444" : "#f97316"} strokeWidth="5" /><text x="500" y="211" fill="var(--solis-text)" fontSize="14" fontWeight="700" textAnchor="middle">TRANSFORMER</text><text x="500" y="237" fill="#f97316" fontSize="22" fontWeight="800" textAnchor="middle">{grid.transformer_load_pct.toFixed(1)}%</text><text x="500" y="256" fill="var(--solis-muted)" fontSize="10" textAnchor="middle">CAP {grid.transformer_cap_pct}%</text></svg>
          <div className="absolute left-1/2 top-[12%] -translate-x-1/2 rounded-full border border-orange-500/30 bg-[var(--solis-panel)] px-3 py-1.5 font-mono text-[10px] font-bold text-orange-500">P2P CLEARING • Rs. 40.00/kWh</div>
          <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-2 rounded-lg border px-3 py-2 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><span className={firebaseConnected ? "text-emerald-500" : "text-amber-600"}>{firebaseConnected ? "● LIVE SYNC" : "● CONTRACT NODES OFFLINE"}</span><span className="text-cyan-500">● NEIGHBOR DEMO</span><span className="text-red-500">● KUNDA ALERT</span></div>
          {visibleNodes.map((node, index) => {
            const positions = ["left-[5%] top-[24%]", "right-[5%] top-[24%]", "right-[5%] bottom-[10%]", "left-[5%] bottom-[10%]", "left-[27%] top-[8%]", "right-[27%] top-[8%]"];
            return <button type="button" key={node.id} onClick={() => { onSelectNode(node.id); onZoomLevelChange("house"); }} className={`group absolute z-10 w-[170px] cursor-pointer rounded-xl border p-3 text-left shadow-lg transition duration-300 hover:-translate-y-1 hover:scale-[1.03] hover:border-orange-500 ${positions[index]} ${selectedNodeId === node.id ? "border-orange-500 ring-2 ring-orange-500/20" : ""}`} style={{ background: "var(--solis-panel)", borderColor: selectedNodeId === node.id ? "#f97316" : "var(--solis-border)" }}>
              <span className={`absolute -right-1 -top-1 rounded-full px-1.5 py-0.5 text-[7px] font-black ${node.source === "LIVE SYNC" ? "bg-emerald-500 text-white" : "bg-cyan-600 text-white"}`}>{node.source === "LIVE SYNC" ? "LIVE" : "PEER"}</span>
              <span className="flex items-center justify-between"><House className="h-4 w-4 text-orange-500" /><span className="text-[8px] solis-muted">{node.nodeId}</span></span>
              <span className="mt-2 block text-[10px] font-bold">{node.name}</span><span className="block truncate text-[8px] solis-muted">{node.subtitle}</span>
              <span className="mt-2 block font-mono text-[9px]"><span className="text-orange-500">PV {node.solarKw.toFixed(1)}</span> • Load {node.loadKw.toFixed(1)} kW</span>
              <span className="mt-1 block text-[8px] text-emerald-500">Battery {node.batteryPct.toFixed(0)}% • Click to zoom in</span>
            </button>;
          })}
          <button type="button" onClick={() => onZoomLevelChange("house")} className="absolute bottom-3 right-3 z-10 flex cursor-pointer items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white shadow"><ZoomIn className="h-3.5 w-3.5" />Zoom In: {selected.name}</button>
        </>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex items-center gap-2"><ArrowLeftRight className="h-3.5 w-3.5 text-orange-500" />{zoomLevel === "house" ? `${selected.name} • Local energy balance` : `Sector C Private Society • ${visibleNodes.length} online nodes + transformer`}</div>
        <div className="flex items-center gap-3"><span><ArrowUpRight className="mr-1 inline h-3 w-3 text-emerald-500" />Export</span><span><ArrowDownLeft className="mr-1 inline h-3 w-3 text-cyan-500" />Import</span><span><BatteryCharging className="mr-1 inline h-3 w-3 text-orange-500" />Storage</span></div>
      </div>
    </section>
  );
}
