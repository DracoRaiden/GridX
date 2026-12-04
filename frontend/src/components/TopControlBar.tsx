"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Activity, ChevronDown, CloudSun, Database, Moon, Pause, Play, RotateCcw, ScanLine, StepForward, Sun, UserRound } from "lucide-react";
import { checkHealth, getCurrentWeather, resetSim, tickSim } from "@/lib/api";
import { WEATHER_LOCATIONS, type BillAuditResponse, type GridState, type WeatherLocation, type WeatherResponse } from "@/types/grid";
import BillScannerModal from "./BillScannerModal";
import WeatherPill from "./WeatherPill";

interface Props {
  grid: GridState;
  firebaseConnected: boolean;
  notify: (message: string, type?: "success" | "error") => void;
  title: string;
  theme: "dark" | "light";
  onThemeToggle: () => void;
  roleLabel: string;
  weatherLocation: WeatherLocation;
  onWeatherLocationChange: (location: WeatherLocation) => void;
  onBillAuditComplete: (result: BillAuditResponse) => void;
  onBillSynced?: (audit: BillAuditResponse) => void;
}

export default function TopControlBar({
  grid,
  firebaseConnected,
  notify,
  title,
  theme,
  onThemeToggle,
  roleLabel,
  weatherLocation,
  onWeatherLocationChange,
  onBillAuditComplete,
  onBillSynced,
}: Props) {
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">("checking");
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [weatherError, setWeatherError] = useState<{ location: WeatherLocation; message: string } | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [tickLoading, setTickLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const inFlightRef = useRef(false);
  const hour = Number(grid.sim_time.slice(0, 2));
  const isNight = hour >= 19 || hour < 6;

  useEffect(() => {
    let active = true;
    checkHealth().then(() => { if (active) setApiStatus("online"); }).catch(() => { if (active) setApiStatus("offline"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshWeather = async () => {
      try {
        const result = await getCurrentWeather(weatherLocation);
        if (active) {
          setWeather(result);
          setWeatherError(null);
        }
      } catch (error) {
        if (active) {
          setWeather(null);
          setWeatherError({
            location: weatherLocation,
            message: error instanceof Error ? error.message : "Weather service unavailable",
          });
        }
      }
    };
    void refreshWeather();
    const interval = window.setInterval(() => void refreshWeather(), 300000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [weatherLocation]);

  useEffect(() => {
    if (!autoPlay) return;
    const interval = window.setInterval(async () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setTickLoading(true);
      try { await tickSim(1, weatherLocation); } catch (error) { notify(error instanceof Error ? error.message : "Simulation tick failed", "error"); }
      finally { inFlightRef.current = false; setTickLoading(false); }
    }, 4500);
    return () => window.clearInterval(interval);
  }, [autoPlay, notify, weatherLocation]);

  const runTick = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setTickLoading(true);
    try { await tickSim(1, weatherLocation); notify("Simulation advanced 30 minutes"); }
    catch (error) { notify(error instanceof Error ? error.message : "Simulation tick failed", "error"); }
    finally { inFlightRef.current = false; setTickLoading(false); }
  };

  const runReset = async () => {
    setResetLoading(true);
    try { await resetSim(); notify("Society simulation reset to 06:00"); }
    catch (error) { notify(error instanceof Error ? error.message : "Reset failed", "error"); }
    finally { setResetLoading(false); }
  };

  const gridStatus = grid.kunda_alert.detected ? "KUNDA_LOCK" : grid.active_scenario === "PEAK_SPIKE" ? "PEAK" : grid.status === "NORMAL" ? "NORMAL" : grid.status;
  const statusClass = gridStatus === "NORMAL" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" : gridStatus === "PEAK" || gridStatus === "WARNING" ? "border-amber-500/30 bg-amber-500/10 text-amber-500" : "border-red-500/30 bg-red-500/10 text-red-500 alert-pulse";
  const currentWeather = weather?.location === weatherLocation ? weather : null;
  const currentWeatherError = weatherError?.location === weatherLocation ? weatherError.message : null;
  const weatherIsLive = currentWeather?.status === "live";
  const cycleWeatherLocation = () => {
    const currentIndex = WEATHER_LOCATIONS.indexOf(weatherLocation);
    onWeatherLocationChange(WEATHER_LOCATIONS[(currentIndex + 1) % WEATHER_LOCATIONS.length]);
  };
  const weatherTitle = currentWeatherError
    ? currentWeatherError
    : weatherIsLive
      ? `${currentWeather?.location}: ${currentWeather?.cloud_cover_pct}% clouds, ${currentWeather?.shortwave_radiation_w_m2} W/m² shortwave radiation at ${currentWeather?.observed_at} (${currentWeather?.source})`
      : currentWeather?.message || "Live weather unavailable; the deterministic solar profile is retained.";

  return (
    <>
      <header className="solis-sidebar sticky top-0 z-40 flex min-h-[68px] flex-wrap items-center justify-between gap-2 border-b px-4 py-2 lg:px-6">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3"><div><p className="text-sm font-bold">{title}</p><p className="text-[9px] solis-muted">Sector C Private Society • Grid {gridStatus}</p></div><div className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 sm:flex" style={{ borderColor: "var(--solis-border)" }}>{isNight ? <Moon className="h-3.5 w-3.5 text-indigo-400" /> : <Sun className="h-3.5 w-3.5 text-orange-500" />}<span className="font-mono text-xs font-bold">{grid.sim_time}</span><span className="text-[8px] solis-muted">STEP {grid.step_index}/48</span></div><WeatherPill weather={grid.weather} notify={notify} /><span className={`hidden rounded-full border px-2.5 py-1.5 text-[9px] font-bold md:block ${statusClass}`}>{gridStatus}</span></div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {!roleLabel.toLowerCase().includes("owner") && <div className="flex items-center rounded-xl border p-1" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
            <button onClick={runReset} disabled={resetLoading} className="grid h-8 w-8 place-items-center rounded-lg solis-muted hover:bg-orange-500/10 hover:text-orange-500" title="Reset simulation"><RotateCcw className={`h-3.5 w-3.5 ${resetLoading ? "animate-spin" : ""}`} /></button>
            <button onClick={runTick} disabled={tickLoading} className="grid h-8 w-8 place-items-center rounded-lg text-cyan-500 hover:bg-cyan-500/10" title="Step +30 minutes"><StepForward className={`h-3.5 w-3.5 ${tickLoading ? "animate-pulse" : ""}`} /></button>
            <button onClick={() => setAutoPlay(value => !value)} className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-bold ${autoPlay ? "bg-orange-500 text-white" : "solis-muted hover:bg-orange-500/10 hover:text-orange-500"}`} title="Auto-play">{autoPlay ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}<span className="hidden sm:inline">{autoPlay ? "Pause" : "Auto"}</span></button>
          </div>}
          <Link href="/dashboard?view=simulator" className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-orange-500/30 px-2.5 text-[10px] font-semibold text-orange-500 hover:bg-orange-500/10"><Play className="h-3.5 w-3.5" /><span className="hidden sm:inline">Day Demo</span></Link>
          <button type="button" onClick={() => setBillOpen(true)} className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-orange-500/30 px-2.5 text-[10px] font-semibold text-orange-500 transition hover:border-orange-400 hover:bg-orange-500/15"><ScanLine className="h-3.5 w-3.5" /><span className="hidden sm:inline">Scan Bill</span></button>
          <Link href="/voice-agent" className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/30 px-2.5 text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/10"><Activity className="h-3.5 w-3.5" /><span className="hidden sm:inline">Urdu Voice</span></Link>
          <button
            onClick={cycleWeatherLocation}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-semibold ${weatherIsLive ? "border-emerald-500/30 text-emerald-500" : "border-amber-500/30 text-amber-500"}`}
            style={{ borderColor: "var(--solis-border)" }}
            title={`${weatherTitle} • Click to change location`}
            aria-label={`Weather for ${weatherLocation}: ${weatherIsLive ? `${currentWeather?.cloud_cover_pct}% clouds, live` : "unavailable"}. Change location.`}
          >
            <CloudSun className="h-3.5 w-3.5" />
            <span>{weatherLocation}</span>
            <span className="text-[8px]">{weatherIsLive ? `${currentWeather?.cloud_cover_pct}% · LIVE` : currentWeatherError ? "OFFLINE" : currentWeather ? "WEATHER N/A" : "CHECKING"}</span>
          </button>
          <button onClick={onThemeToggle} className="flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[10px] font-semibold text-orange-500 hover:bg-orange-500/10" style={{ borderColor: "var(--solis-border)" }}>{theme === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}<span className="hidden sm:inline">{theme === "dark" ? "Dark" : "Light"}</span><ChevronDown className="h-3 w-3" /></button>
          <span className="hidden items-center gap-1 rounded-lg border px-2 py-2 sm:flex" title={`API ${apiStatus}`} style={{ borderColor: "var(--solis-border)" }}><i className={`h-2 w-2 rounded-full ${apiStatus === "online" ? "bg-emerald-500" : apiStatus === "offline" ? "bg-red-500" : "bg-amber-500"}`} /><span className="text-[9px] solis-muted">API</span></span>
          <span className="grid h-9 w-9 place-items-center rounded-lg border" title={firebaseConnected ? "Firebase Live Sync" : "Firebase Standby"} style={{ borderColor: "var(--solis-border)" }}><Database className={`h-3.5 w-3.5 ${firebaseConnected ? "text-emerald-500" : "solis-muted"}`} /></span>
          <Link href="/" className="flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-semibold solis-muted hover:border-orange-500/40 hover:text-orange-500" title="Change demo role"><UserRound className="h-3.5 w-3.5" /><span className="hidden xl:inline">{roleLabel}</span><ChevronDown className="hidden h-3 w-3 xl:block" /></Link>
        </div>
      </header>
      <BillScannerModal open={billOpen} onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={onBillAuditComplete} onSynced={onBillSynced} />
    </>
  );
}
