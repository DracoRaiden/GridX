"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Database, Mic, Pause, Play, RotateCcw, ScanLine, StepForward, Zap } from "lucide-react";
import { checkHealth, resetSim, tickSim } from "@/lib/api";
import type { GridState } from "@/types/grid";
import BillScannerModal from "./BillScannerModal";

interface Props {
  grid: GridState;
  firebaseConnected: boolean;
  notify: (message: string, type?: "success" | "error") => void;
}

export default function TopControlBar({ grid, firebaseConnected, notify }: Props) {
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">("checking");
  const [autoPlay, setAutoPlay] = useState(false);
  const [tickLoading, setTickLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    checkHealth().then(() => { if (active) setApiStatus("online"); }).catch(() => { if (active) setApiStatus("offline"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!autoPlay) return;
    const interval = window.setInterval(async () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setTickLoading(true);
      try { await tickSim(1); } catch (error) { notify(error instanceof Error ? error.message : "Simulation tick failed", "error"); }
      finally { inFlightRef.current = false; setTickLoading(false); }
    }, 4500);
    return () => window.clearInterval(interval);
  }, [autoPlay, notify]);

  const runTick = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true; setTickLoading(true);
    try { await tickSim(1); notify("Simulation advanced 30 minutes"); }
    catch (error) { notify(error instanceof Error ? error.message : "Simulation tick failed", "error"); }
    finally { inFlightRef.current = false; setTickLoading(false); }
  };

  const runReset = async () => {
    setResetLoading(true);
    try { await resetSim(); notify("Society simulation reset to 06:00"); }
    catch (error) { notify(error instanceof Error ? error.message : "Reset failed", "error"); }
    finally { setResetLoading(false); }
  };

  const gridStatus = grid.kunda_alert.detected
    ? "KUNDA_LOCK"
    : grid.active_scenario === "PEAK_SPIKE"
      ? "PEAK"
      : grid.status === "NORMAL"
        ? "NORMAL"
        : grid.status;
  const statusClass = gridStatus === "NORMAL" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-400" : gridStatus === "PEAK" || gridStatus === "WARNING" ? "border-amber-400/30 bg-amber-400/10 text-amber-400" : "border-rose-400/30 bg-rose-400/10 text-rose-400 alert-pulse";

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-16 max-w-[1440px] items-center gap-3 px-4 lg:px-6">
          <Link href="/" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-800 text-slate-400 hover:text-white" aria-label="Back to landing"><ArrowLeft className="h-4 w-4" /></Link>
          <Link href="/" aria-label="Echo-Grid home" title="Back to main page" className="hidden items-center gap-2 border-r border-slate-800 pr-4 transition-opacity hover:opacity-75 sm:flex"><Zap className="h-5 w-5 text-emerald-400" /><div><p className="text-sm font-black tracking-[.16em]">ECHO-GRID</p><p className="text-[9px] text-slate-500">Sector C Private Society • Admin</p></div></Link>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 md:block"><p className="font-mono text-sm font-bold text-white">{grid.sim_time}</p><p className="text-[9px] text-slate-500">Step {grid.step_index}/48</p></div>
            <div className={`hidden rounded-full border px-2.5 py-1.5 text-[10px] font-bold md:block ${statusClass}`}>{gridStatus}</div>
            <Link href="/voice-agent" className="flex h-9 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-400/20" title="Open voice command page"><Mic className="h-4 w-4" /><span className="hidden xl:inline">Voice Agent</span></Link>
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-800 px-2.5 py-2 text-[10px] text-slate-400 lg:flex"><span className={`h-1.5 w-1.5 rounded-full ${apiStatus === "online" ? "bg-emerald-400" : apiStatus === "offline" ? "bg-rose-400" : "bg-amber-400"}`} />API {apiStatus}</div>
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-800 px-2.5 py-2 text-[10px] text-slate-400 xl:flex"><Database className="h-3 w-3" />{firebaseConnected ? "Live Sync" : "Standby"}</div>
            <button onClick={runReset} disabled={resetLoading} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-800 text-slate-400 hover:text-white" title="Reset"><RotateCcw className={`h-4 w-4 ${resetLoading ? "animate-spin" : ""}`} /></button>
            <button onClick={runTick} disabled={tickLoading} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-800 text-sky-400 hover:bg-slate-900" title="Step 30m"><StepForward className={`h-4 w-4 ${tickLoading ? "animate-pulse" : ""}`} /></button>
            <button onClick={() => setAutoPlay(v => !v)} className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold ${autoPlay ? "bg-amber-400 text-slate-950" : "border border-slate-800 text-slate-300"}`}>{autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}<span className="hidden sm:inline">{autoPlay ? "Pause" : "Auto"}</span></button>
            <button onClick={() => setBillOpen(true)} className="hidden h-9 items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 text-xs font-semibold text-sky-300 xl:flex"><ScanLine className="h-4 w-4" />Scan Bill</button>
          </div>
        </div>
      </header>
      <BillScannerModal open={billOpen} onClose={() => setBillOpen(false)} notify={notify} />
    </>
  );
}
