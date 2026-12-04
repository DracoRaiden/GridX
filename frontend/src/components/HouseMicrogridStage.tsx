"use client";

import { useMemo } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Clock, House, Moon, RefreshCw, Sun, ZoomIn, ZoomOut, Zap } from "lucide-react";
import type { ActiveTrade, GridState, HousesState } from "@/types/grid";
import { getSocietyNodes, type HouseNameOverrides, timeOfDay, weatherFor } from "@/lib/societyNodes";
import SolarHouse, { houseAnchors, type HouseVariant } from "@/components/SolarHouse";

export type ZoomLevel = "house" | "neighborhood";

export interface DeviceRefreshControl {
  lastSyncDisplay: string;
  isRefreshing: boolean;
  autoRefresh: boolean;
  onRefresh: () => void;
  onToggleAutoRefresh: () => void;
}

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
  houseNameOverrides?: HouseNameOverrides;
  refreshControl?: DeviceRefreshControl;
}

// House placement inside the 1000x440 stage (shared by the scene and the leader-line overlay).
const HOUSE_OX = 470;
const HOUSE_OY = 208;
const HOUSE_S = 14;

function SkyWeatherWidget({
  mode,
  cloudCoverPct,
  irradianceWm2,
  activeScenario,
  temperatureC,
}: {
  mode: string;
  cloudCoverPct: number;
  irradianceWm2: number;
  activeScenario: string;
  temperatureC?: number;
}) {
  const isNight = mode === "night";
  const isRainy =
    activeScenario === "CLOUD_DROP" ||
    (!isNight && cloudCoverPct >= 88 && irradianceWm2 < 160) ||
    (isNight && cloudCoverPct >= 95);
  const isCloudy = !isRainy && cloudCoverPct >= 45;

  const conditionLabel = isRainy
    ? isNight
      ? "Rainy Night"
      : "Rainy"
    : isCloudy
      ? isNight
        ? "Cloudy Night"
        : "Cloudy"
      : isNight
        ? "Clear Night"
        : mode === "dawn"
          ? "Clear Dawn"
          : mode === "dusk"
            ? "Clear Dusk"
            : "Sunny";

  const pillAccent = isRainy
    ? "border-sky-400/35 text-sky-300"
    : isCloudy
      ? "border-slate-400/35 text-slate-300"
      : isNight
        ? "border-indigo-400/35 text-indigo-300"
        : "border-amber-400/40 text-amber-300";

  return (
    <div
      className={`absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border px-2.5 py-1 shadow-lg backdrop-blur-md sm:top-3 sm:gap-2.5 sm:px-3.5 sm:py-1.5 ${pillAccent}`}
      style={{ background: "color-mix(in srgb, var(--solis-panel) 84%, transparent)" }}
      aria-label={`Current sky condition: ${conditionLabel}`}
    >
      <svg viewBox="0 0 64 46" className="h-7 w-9 overflow-visible sm:h-9 sm:w-12" aria-hidden="true">
        {/* Sun (Day / Dawn / Dusk) */}
        {!isNight && (
          <g className={isCloudy || isRainy ? "opacity-85" : "opacity-100"}>
            <circle
              cx={isCloudy || isRainy ? 23 : 32}
              cy={isCloudy || isRainy ? 17 : 23}
              r={isCloudy || isRainy ? 9 : 11}
              fill={mode === "dusk" ? "#fb923c" : "#fbbf24"}
            />
            {!isRainy && (
              <g
                stroke={mode === "dusk" ? "#fb923c" : "#fcd34d"}
                strokeWidth="2.2"
                strokeLinecap="round"
                className="animate-pulse"
              >
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const cx = isCloudy ? 23 : 32;
                  const cy = isCloudy ? 17 : 23;
                  const r1 = isCloudy ? 12 : 14.5;
                  const r2 = isCloudy ? 15 : 18.5;
                  return (
                    <line
                      key={deg}
                      x1={cx + Math.cos(rad) * r1}
                      y1={cy + Math.sin(rad) * r1}
                      x2={cx + Math.cos(rad) * r2}
                      y2={cy + Math.sin(rad) * r2}
                    />
                  );
                })}
              </g>
            )}
          </g>
        )}

        {/* Moon & Twinkling Stars (Night) */}
        {isNight && (
          <g>
            <path
              d={
                isCloudy || isRainy
                  ? "M27 10a9.5 9.5 0 1 0 8.5 13.7A7.8 7.8 0 0 1 27 10Z"
                  : "M34 11a11 11 0 1 0 10 15.8A9 9 0 0 1 34 11Z"
              }
              fill="#fde68a"
            />
            {!isCloudy && !isRainy && (
              <g fill="#e0e7ff" className="animate-pulse">
                <circle cx="14" cy="14" r="1.4" />
                <circle cx="50" cy="13" r="1.6" />
                <circle cx="53" cy="28" r="1.1" />
                <circle cx="16" cy="31" r="1.2" />
              </g>
            )}
          </g>
        )}

        {/* Drifting Clouds (Cloudy or Rainy) */}
        {(isCloudy || isRainy) && (
          <g>
            <g className="weather-drift-slow" opacity={isRainy ? "0.85" : "0.7"}>
              <ellipse cx="42" cy="18" rx="11" ry="6.5" fill={isRainy ? "#64748b" : "#cbd5e1"} />
              <ellipse cx="35" cy="20" rx="8" ry="5.5" fill={isRainy ? "#64748b" : "#cbd5e1"} />
            </g>
            <g className="weather-drift">
              <path
                d="M17 31h29a7 7 0 0 0 1.2-13.9A10.5 10.5 0 0 0 27 14.5a8.5 8.5 0 0 0-10 8.3A7 7 0 0 0 17 31Z"
                fill={isRainy ? "#475569" : "#e2e8f0"}
                stroke={isRainy ? "#94a3b8" : "#f8fafc"}
                strokeWidth="0.9"
              />
            </g>
          </g>
        )}

        {/* Falling Rain Streaks (Rainy) */}
        {isRainy && (
          <g stroke="#38bdf8" strokeWidth="1.9" strokeLinecap="round">
            {[
              { x: 22, delay: "0s" },
              { x: 30, delay: "0.28s" },
              { x: 38, delay: "0.56s" },
              { x: 45, delay: "0.18s" },
            ].map(({ x, delay }) => (
              <line
                key={x}
                x1={x}
                y1="32"
                x2={x - 2.5}
                y2="39"
                className="rain-drop"
                style={{ animationDelay: delay }}
              />
            ))}
          </g>
        )}
      </svg>

      <div className="leading-tight">
        <p className="text-[11px] font-extrabold text-[var(--solis-text)]">{conditionLabel}</p>
        <p className="font-mono text-[9px] solis-muted">
          {Math.round(cloudCoverPct)}% clouds
          {typeof temperatureC === "number" ? ` • ${Math.round(temperatureC)}°C` : ""}
        </p>
      </div>
    </div>
  );
}

function IsometricHouse({ mode, nodeKind, activeFlow }: { mode: string; nodeKind: string; activeFlow: boolean }) {
  const variant: HouseVariant = nodeKind === "community" ? "community" : nodeKind === "consumer" ? "workshop" : "home";
  return (
    <svg viewBox="0 0 1000 440" className="absolute inset-0 h-full w-full" aria-label="Isometric home solar energy system">
      <defs>
        <radialGradient id="house-floor-glow" cx="50%" cy="62%" r="36%">
          <stop offset="0%" stopColor="rgba(249, 115, 22, 0.14)" />
          <stop offset="100%" stopColor="rgba(249, 115, 22, 0)" />
        </radialGradient>
      </defs>
      <ellipse cx="500" cy="296" rx="250" ry="96" fill="url(#house-floor-glow)" />
      <SolarHouse ox={HOUSE_OX} oy={HOUSE_OY} s={HOUSE_S} mode={mode} idPrefix="stage" variant={variant} activeFlow={activeFlow} />
    </svg>
  );
}

function Callout({ className, label, value, detail, color = "text-orange-500" }: { className: string; label: string; value: string; detail: string; color?: string }) {
  const dotColor = color === "text-cyan-500" ? "bg-cyan-500" : color === "text-emerald-500" ? "bg-emerald-500" : color === "text-red-500" ? "bg-red-500" : "bg-orange-500";
  return <div className={`absolute z-10 rounded-xl border px-3 py-2 shadow-lg backdrop-blur-md ${className}`} style={{ background: "color-mix(in srgb, var(--solis-panel) 88%, transparent)", borderColor: "var(--solis-border)" }}><p className="flex items-center gap-1.5 text-[9px] solis-muted"><span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />{label}</p><p className={`mt-1 font-mono text-lg font-bold ${color}`}>{value}</p><p className="text-[9px] solis-muted">{detail}</p></div>;
}

export default function HouseMicrogridStage({
  grid,
  houses,
  trade,
  selectedNodeId,
  zoomLevel,
  firebaseConnected,
  onSelectNode,
  onZoomLevelChange,
  hideZoomToggle = false,
  houseNameOverrides,
  refreshControl,
}: Props) {
  const nodes = useMemo(
    () => getSocietyNodes(houses, grid, houseNameOverrides),
    [houses, grid, houseNameOverrides]
  );
  const visibleNodes = nodes;
  const onlineNodeCount = visibleNodes.filter(node => node.source === "LIVE SYNC" && firebaseConnected).length;
  const offlineNodeCount = visibleNodes.filter(node => node.source === "LIVE SYNC" && !firebaseConnected).length;
  const demoNodeCount = visibleNodes.filter(node => node.source === "NEIGHBOR SYNC").length;
  const selected = nodes.find(node => node.id === selectedNodeId) || nodes[0];
  const selectedOnline = selected.source === "NEIGHBOR SYNC" || firebaseConnected;
  const selectedSyncLabel = selected.source === "NEIGHBOR SYNC" ? "NEIGHBOR DEMO" : firebaseConnected ? "ONLINE • LIVE SYNC" : "OFFLINE • LAST DATA";
  const selectedSyncClass = selected.source === "NEIGHBOR SYNC"
    ? "bg-cyan-500/10 text-cyan-500"
    : selectedOnline ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-600";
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
      {kunda && <div className="absolute left-1/2 top-14 z-30 flex max-w-[92%] -translate-x-1/2 items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/90 px-3 py-2.5 text-white shadow-xl alert-pulse sm:px-4 sm:py-3"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /><div><p className="text-[11px] font-black sm:text-xs">GRID-GUARDIAN KIRCHHOFF THEFT ALERT</p><p className="mt-1 text-[10px]">{grid.kunda_alert.leak_kw.toFixed(2)} kW leak • {grid.kunda_alert.isolated_node || "Node isolated"} • {grid.kunda_alert.explanation}</p></div></div>}
      <div className="relative flex flex-col gap-2.5 border-b px-3 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${selectedSyncClass}`}>{selectedSyncLabel}</span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold sm:text-sm">
              {selected.name} <span className="font-normal solis-muted">• ID: {selected.nodeId}</span>
            </p>
            <p className="truncate text-[10px] solis-muted">{selected.subtitle}</p>
          </div>
          <span className="hidden rounded-full border px-2 py-1 text-[9px] solis-muted sm:inline-flex" style={{ borderColor: "var(--solis-border)" }}>{weatherFor(grid)}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          {refreshControl && (
            <div
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 sm:w-auto sm:justify-start sm:py-1"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
            >
              <span className="inline-flex items-center gap-1.5 text-[10px] solis-muted">
                <Clock className="h-3 w-3 shrink-0 text-cyan-400" />
                <span>Sync:</span>
                <b suppressHydrationWarning className="font-mono text-[var(--solis-text)]">
                  {refreshControl.lastSyncDisplay}
                </b>
              </span>
              <div className="flex items-center gap-2">
                <span className="hidden h-3.5 w-px bg-white/10 sm:inline-block" aria-hidden="true" />
                <button
                  type="button"
                  onClick={refreshControl.onRefresh}
                  disabled={refreshControl.isRefreshing}
                  aria-label="Pull latest device data"
                  title="Pull latest data from smart inverter & meter"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-orange-500/15 px-2.5 py-1 text-[10px] font-bold text-orange-400 transition hover:bg-orange-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshControl.isRefreshing ? "animate-spin" : ""}`} />
                  <span>{refreshControl.isRefreshing ? "Syncing..." : "Refresh"}</span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={refreshControl.autoRefresh}
                  onClick={refreshControl.onToggleAutoRefresh}
                  title="Toggle automatic live device refresh"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1 py-0.5 text-[10px] font-semibold transition hover:opacity-90"
                >
                  <span className="solis-muted">Auto</span>
                  <span
                    className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                      refreshControl.autoRefresh ? "bg-emerald-500" : "bg-slate-600/70"
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform ${
                        refreshControl.autoRefresh ? "translate-x-3.5" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          )}
          <span className="hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[9px] font-semibold solis-muted sm:flex" style={{ borderColor: "var(--solis-border)" }}>{mode === "night" ? <Moon className="h-3 w-3 text-indigo-400" /> : <Sun className="h-3 w-3 text-orange-500" />}{grid.sim_time} • {mode === "night" ? "Night Mode" : mode === "dusk" ? "Golden Dusk" : mode === "dawn" ? "Dawn" : "Daytime"}</span>
          {!hideZoomToggle && (zoomLevel === "house" ? <button type="button" onClick={() => onZoomLevelChange("neighborhood")} className="solis-action flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomOut className="h-3.5 w-3.5" /><span>Sector C Map</span></button> : <button type="button" onClick={() => onZoomLevelChange("house")} className="solis-action flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold"><ZoomIn className="h-3.5 w-3.5" /><span>Zoom In: {selected.name}</span></button>)}
        </div>
      </div>

      <div className={`relative overflow-hidden transition-all duration-500 ${mode} ${zoomLevel === "house" ? "h-[250px] sm:h-[310px] md:h-[440px] stage-house-view" : "h-[230px] sm:h-[280px] md:h-[440px] stage-neighborhood-view"}`} style={{ background: "var(--solis-canvas)" }}>
        {zoomLevel === "house" ? <>
          <SkyWeatherWidget
            mode={mode}
            cloudCoverPct={grid.weather?.cloud_cover_pct ?? (grid.active_scenario === "CLOUD_DROP" ? 92 : 12)}
            irradianceWm2={grid.weather?.irradiance_wm2 ?? (solar * 120)}
            activeScenario={grid.active_scenario}
            temperatureC={grid.weather?.temperature_c}
          />
          <IsometricHouse mode={mode} nodeKind={selected.kind} activeFlow={solar > 0 || activeTrade} />
          <svg viewBox="0 0 1000 440" className="pointer-events-none absolute inset-0 hidden h-full w-full md:block">
            <path d={pvLeader} fill="none" stroke="#f97316" strokeWidth="1.5" strokeDasharray="3 6" className={solar > 0 ? "conduit-flow" : ""} />
            <path d={loadLeader} fill="none" stroke="#06b6d4" strokeWidth="1.5" strokeDasharray="3 6" />
            <path d={batteryLeader} fill="none" stroke="#10b981" strokeWidth="1.5" strokeDasharray="3 6" className={batteryFlow !== 0 ? "conduit-flow" : ""} />
            <path d={gridLeader} fill="none" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="1.5" strokeDasharray="3 6" className={kunda ? "alert-pulse" : gridFlow > 0 || activeTrade ? "conduit-flow" : ""} />
            {[anchors.panels, anchors.load, anchors.battery, anchors.meter].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.5" fill="#fff" stroke={["#f97316", "#06b6d4", "#10b981", kunda ? "#ef4444" : "#10b981"][i]} strokeWidth="2" />)}
            {solar > 0 && !isMasjid && <circle r="4" fill="#f97316" className="orb-travel"><animateMotion dur="2.4s" repeatCount="indefinite" path={pvLeader} /></circle>}
          </svg>
          <Callout className="left-[3%] top-[8%] hidden md:block" label="PV GENERATION" value={`${solar.toFixed(2)} kW`} detail={solar > 0 ? "Rs. 30.50/kWh seller net" : "Solar standby"} />
          <Callout className="right-[3%] top-[15%] hidden md:block" label="LIVE LOAD" value={`${load.toFixed(2)} kW`} detail={isMasjid ? "Community load estimate" : "Household consumption"} color="text-cyan-500" />
          <Callout className="bottom-[7%] left-[3%] hidden md:block" label={`BATTERY ${battery.toFixed(0)}%`} value={`${Math.abs(batteryFlow).toFixed(2)} kW`} detail={`${batteryFlow > 0 ? "Charging" : batteryFlow < 0 ? "Discharging" : "Standby"} • Min ${isLiveA ? houses.house_a.min_battery_guardrail.toFixed(0) : "20"}%`} color="text-emerald-500" />
          <Callout className="bottom-[7%] right-[3%] hidden md:block" label="P2P / SOCIETY GRID" value={`${gridFlow.toFixed(2)} kW`} detail={flowLabel} color={kunda ? "text-red-500" : "text-orange-500"} />
          <div className="absolute bottom-2.5 left-1/2 z-10 flex max-w-[92%] -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/60 px-3 py-1 text-[9px] text-white backdrop-blur sm:bottom-3 sm:gap-2 sm:py-1.5"><Zap className="h-3 w-3 shrink-0 text-orange-400" /><span className="truncate">{isMasjid ? `${houses.masjid.total_donated_kwh.toFixed(1)} kWh charity received` : activeTrade ? `${trade.kwh.toFixed(1)} kWh @ Rs. ${trade.clearing_price_pkr.toFixed(2)}/kWh P2P` : "PV → Inverter → Smart Meter → Society Grid"}</span></div>
        </> : <>
          <div className="absolute inset-0 bg-[linear-gradient(150deg,transparent_44%,rgba(100,116,139,.18)_44%,rgba(100,116,139,.18)_56%,transparent_56%),linear-gradient(30deg,transparent_45%,rgba(100,116,139,.13)_45%,rgba(100,116,139,.13)_55%,transparent_55%)]" />
          <svg viewBox="0 0 1000 440" className="absolute inset-0 h-full w-full"><path d="M100 220h800M500 35v370M175 77l650 285M175 365 825 75" stroke={kunda ? "#ef4444" : "#10b981"} strokeWidth="3" strokeDasharray="7 12" opacity=".58" className={kunda ? "alert-pulse" : activeTrade ? "conduit-flow" : ""} /><circle cx="500" cy="220" r="59" fill="var(--solis-panel)" stroke={grid.transformer_load_pct >= 80 ? "#ef4444" : "#f97316"} strokeWidth="5" /><text x="500" y="211" fill="var(--solis-text)" fontSize="14" fontWeight="700" textAnchor="middle">TRANSFORMER</text><text x="500" y="237" fill="#f97316" fontSize="22" fontWeight="800" textAnchor="middle">{grid.transformer_load_pct.toFixed(1)}%</text><text x="500" y="256" fill="var(--solis-muted)" fontSize="10" textAnchor="middle">CAP {grid.transformer_cap_pct}%</text></svg>
          <div className="absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full border border-orange-500/30 bg-[var(--solis-panel)] px-3 py-1 font-mono text-[9px] font-bold text-orange-500 md:top-[12%] md:py-1.5 md:text-[10px]">P2P CLEARING • Rs. {grid.p2p_clearing_pkr.toFixed(2)}/kWh • {grid.sim_time}</div>
          <div className="absolute bottom-2.5 left-2.5 z-10 hidden flex-wrap gap-2 rounded-lg border px-3 py-2 text-[9px] solis-muted md:flex" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
            <span className="text-emerald-500">● ONLINE ({onlineNodeCount})</span>
            <span className="text-amber-500">● OFFLINE ({offlineNodeCount}) • LAST DATA</span>
            <span className="text-cyan-500">● NEIGHBOR DEMO ({demoNodeCount})</span>
            <span className="text-red-500">● KUNDA ALERT</span>
          </div>
          {visibleNodes.map((node, index) => {
            const positions = ["left-[5%] top-[24%]", "right-[5%] top-[24%]", "right-[5%] bottom-[10%]", "left-[5%] bottom-[10%]", "left-[27%] top-[8%]", "right-[27%] top-[8%]"];
            const nodeOnline = node.source === "NEIGHBOR SYNC" || firebaseConnected;
            const hasLiveMeterFlow = node.id === "house_a" || node.id === "house_b";
            const statusClass = node.source === "NEIGHBOR SYNC"
              ? "bg-cyan-600 text-white"
              : nodeOnline ? "bg-emerald-500 text-white" : "bg-amber-600 text-white";
            const statusLabel = node.source === "NEIGHBOR SYNC" ? "DEMO" : nodeOnline ? "ONLINE" : "OFFLINE";
            return <button type="button" key={node.id} onClick={() => { onSelectNode(node.id); onZoomLevelChange("house"); }} className={`group absolute z-10 hidden w-[170px] cursor-pointer rounded-xl border p-3 text-left shadow-lg transition duration-300 hover:-translate-y-1 hover:scale-[1.03] hover:border-orange-500 md:block ${positions[index]} ${selectedNodeId === node.id ? "border-orange-500 ring-2 ring-orange-500/20" : ""}`} style={{ background: "var(--solis-panel)", borderColor: selectedNodeId === node.id ? "#f97316" : "var(--solis-border)" }}>
              <span className={`absolute -right-1 -top-1 rounded-full px-1.5 py-0.5 text-[7px] font-black ${statusClass}`}>{statusLabel}</span>
              <span className="flex items-center justify-between"><House className="h-4 w-4 text-orange-500" /><span className="text-[8px] solis-muted">{node.nodeId}</span></span>
              <span className="mt-2 block truncate text-[10px] font-bold">{node.name}</span><span className="block truncate text-[8px] solis-muted">{node.subtitle}</span>
              <span className="mt-2 grid grid-cols-2 gap-1 font-mono text-[8px]">
                <span><span className="text-cyan-500">IN</span> {node.intakeKw.toFixed(2)} kW</span>
                <span><span className="text-emerald-500">OUT</span> {node.exportKw.toFixed(2)} kW</span>
              </span>
              <span className="mt-1 block text-[7px] solis-muted">{hasLiveMeterFlow ? `Meter step ${grid.sim_time}` : "Demo estimate"} • Click to inspect</span>
            </button>;
          })}
          <button type="button" onClick={() => onZoomLevelChange("house")} className="absolute bottom-2.5 right-2.5 z-10 hidden cursor-pointer items-center gap-1.5 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white shadow md:flex"><ZoomIn className="h-3.5 w-3.5" />Zoom In: {selected.name}</button>
        </>}
      </div>

      {/* Mobile-Optimized Telemetry Grid (replaces floating SVG overlays on phones/small tablets) */}
      {zoomLevel === "house" ? (
        <div
          className="grid grid-cols-2 gap-2 border-t p-3 md:hidden"
          style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}
        >
          {[
            {
              label: "PV GENERATION",
              value: `${solar.toFixed(2)} kW`,
              detail: solar > 0 ? "Rs. 30.50/kWh net" : "Solar standby",
              color: "text-orange-500",
              dot: "bg-orange-500",
            },
            {
              label: "LIVE LOAD",
              value: `${load.toFixed(2)} kW`,
              detail: isMasjid ? "Community load" : "Household load",
              color: "text-cyan-500",
              dot: "bg-cyan-500",
            },
            {
              label: `BATTERY ${battery.toFixed(0)}%`,
              value: `${Math.abs(batteryFlow).toFixed(2)} kW`,
              detail: `${batteryFlow > 0 ? "Charging" : batteryFlow < 0 ? "Discharging" : "Standby"}`,
              color: "text-emerald-500",
              dot: "bg-emerald-500",
            },
            {
              label: "P2P / GRID",
              value: `${gridFlow.toFixed(2)} kW`,
              detail: flowLabel,
              color: kunda ? "text-red-500" : "text-orange-500",
              dot: kunda ? "bg-red-500" : "bg-orange-500",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border p-2.5"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
            >
              <p className="flex items-center gap-1.5 text-[9px] font-semibold solis-muted">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dot}`} />
                <span className="truncate">{item.label}</span>
              </p>
              <p className={`mt-1 font-mono text-base font-bold ${item.color}`}>{item.value}</p>
              <p className="truncate text-[9px] solis-muted">{item.detail}</p>
            </div>
          ))}
        </div>
      ) : (
        <div
          className="grid grid-cols-2 gap-2 border-t p-3 md:hidden"
          style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}
        >
          {visibleNodes.map((node) => {
            const hasLiveMeterFlow = node.id === "house_a" || node.id === "house_b";
            return <button
              type="button"
              key={node.id}
              onClick={() => {
                onSelectNode(node.id);
                onZoomLevelChange("house");
              }}
              className={`relative cursor-pointer rounded-xl border p-2.5 text-left transition ${
                selectedNodeId === node.id ? "border-orange-500 ring-1 ring-orange-500/30" : ""
              }`}
              style={{
                background: "var(--solis-canvas)",
                borderColor: selectedNodeId === node.id ? "#f97316" : "var(--solis-border)",
              }}
            >
              <span className="flex items-center justify-between gap-1">
                <House className="h-3.5 w-3.5 text-orange-500" />
                <span className={`rounded-full px-1.5 py-0.5 text-[7px] font-black text-white ${node.source === "NEIGHBOR SYNC" ? "bg-cyan-600" : firebaseConnected ? "bg-emerald-500" : "bg-amber-600"}`}>
                  {node.source === "NEIGHBOR SYNC" ? "DEMO" : firebaseConnected ? "ONLINE" : "OFFLINE"}
                </span>
              </span>
              <p className="mt-1.5 truncate text-[11px] font-bold">{node.name}</p>
              <p className="truncate text-[9px] solis-muted">{node.subtitle}</p>
              <p className="mt-1.5 grid grid-cols-2 gap-1 font-mono text-[8px]">
                <span><span className="text-cyan-500">IN</span> {node.intakeKw.toFixed(2)} kW</span>
                <span><span className="text-emerald-500">OUT</span> {node.exportKw.toFixed(2)} kW</span>
              </p>
              <p className="mt-0.5 text-[8px] solis-muted">{hasLiveMeterFlow ? `Meter step ${grid.sim_time}` : "Demo estimate"}</p>
            </button>
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5 text-[9px] solis-muted sm:px-4" style={{ borderColor: "var(--solis-border)" }}>
        <div className="flex min-w-0 items-center gap-2"><ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-orange-500" /><span className="truncate">{zoomLevel === "house" ? `${selected.name} • Local energy balance` : `Sector C • ${onlineNodeCount} online, ${offlineNodeCount} offline, ${demoNodeCount} demos • ${grid.sim_time} • step ${grid.step_index + 1}/48`}</span></div>
        <div className="flex items-center gap-3"><span><ArrowUpRight className="mr-1 inline h-3 w-3 text-emerald-500" />Export</span><span><ArrowDownLeft className="mr-1 inline h-3 w-3 text-cyan-500" />Intake</span></div>
      </div>
    </section>
  );
}
