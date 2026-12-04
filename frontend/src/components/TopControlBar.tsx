"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  Database,
  Moon,
  RotateCcw,
  ScanLine,
  Sun,
  SunMedium,
  UserRound,
} from "lucide-react";
import { checkHealth, resetSim } from "@/lib/api";
import type { BillAuditResponse, GridState, WeatherLocation } from "@/types/grid";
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
  onBillAuditComplete,
  onBillSynced,
}: Props) {
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">("checking");
  const [resetLoading, setResetLoading] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const hour = Number(grid.sim_time.slice(0, 2));
  const isNight = hour >= 19 || hour < 6;

  useEffect(() => {
    let active = true;
    checkHealth()
      .then(() => {
        if (active) setApiStatus("online");
      })
      .catch(() => {
        if (active) setApiStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  const runReset = async () => {
    setResetLoading(true);
    try {
      await resetSim();
      notify("Society simulation reset to 06:00");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Reset failed", "error");
    } finally {
      setResetLoading(false);
    }
  };

  const gridStatus = grid.kunda_alert.detected
    ? "KUNDA_LOCK"
    : grid.active_scenario === "PEAK_SPIKE"
      ? "PEAK"
      : grid.status === "NORMAL"
        ? "NORMAL"
        : grid.status;

  const statusClass =
    gridStatus === "NORMAL"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
      : gridStatus === "PEAK" || gridStatus === "WARNING"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
        : "border-red-500/30 bg-red-500/10 text-red-500 alert-pulse";

  return (
    <>
      <header className="solis-sidebar sticky top-0 z-40 flex min-h-[68px] flex-wrap items-center justify-between gap-2 border-b px-4 py-2 lg:px-6">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div>
            <p className="text-sm font-bold">{title}</p>
            <p className="text-[9px] solis-muted">
              Sector C Private Society • Grid {gridStatus}
            </p>
          </div>

          <div
            className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 sm:flex"
            style={{ borderColor: "var(--solis-border)" }}
          >
            {isNight ? (
              <Moon className="h-3.5 w-3.5 text-indigo-400" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-orange-500" />
            )}
            <span className="font-mono text-xs font-bold">{grid.sim_time}</span>
            <span className="text-[8px] solis-muted">STEP {grid.step_index}/48</span>
          </div>

          <WeatherPill weather={grid.weather} notify={notify} />

          <span
            className={`hidden rounded-full border px-2.5 py-1.5 text-[9px] font-bold md:block ${statusClass}`}
          >
            {gridStatus}
          </span>

          {/* Reset Simulation + Brightness Theme Widget right next to NORMAL label */}
          <button
            type="button"
            onClick={runReset}
            disabled={resetLoading}
            aria-label="Reset simulation"
            title="Reset simulation to 06:00"
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border solis-muted transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetLoading ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={onThemeToggle}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light brightness" : "Switch to dark brightness"}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg border text-amber-400 transition hover:border-amber-400/60 hover:bg-amber-500/10"
            style={{ borderColor: "var(--solis-border)" }}
          >
            {theme === "dark" ? (
              <SunMedium className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4 text-indigo-500" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setBillOpen(true)}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-orange-500/30 px-2.5 text-[10px] font-semibold text-orange-500 transition hover:border-orange-400 hover:bg-orange-500/15"
          >
            <ScanLine className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Scan Bill</span>
          </button>

          <span
            className="hidden items-center gap-1 rounded-lg border px-2 py-2 sm:flex"
            title={`API ${apiStatus}`}
            style={{ borderColor: "var(--solis-border)" }}
          >
            <i
              className={`h-2 w-2 rounded-full ${
                apiStatus === "online"
                  ? "bg-emerald-500"
                  : apiStatus === "offline"
                    ? "bg-red-500"
                    : "bg-amber-500"
              }`}
            />
            <span className="text-[9px] solis-muted">API</span>
          </span>

          <span
            className="grid h-9 w-9 place-items-center rounded-lg border"
            title={firebaseConnected ? "Firebase Live Sync" : "Firebase Standby"}
            style={{ borderColor: "var(--solis-border)" }}
          >
            <Database
              className={`h-3.5 w-3.5 ${firebaseConnected ? "text-emerald-500" : "solis-muted"}`}
            />
          </span>

          <Link
            href="/"
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-semibold solis-muted transition hover:border-orange-500/40 hover:text-orange-500"
            title="Change demo role"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <UserRound className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{roleLabel}</span>
            <ChevronDown className="hidden h-3 w-3 xl:block" />
          </Link>
        </div>
      </header>
      <BillScannerModal
        open={billOpen}
        onClose={() => setBillOpen(false)}
        notify={notify}
        onAuditComplete={onBillAuditComplete}
        onSynced={onBillSynced}
      />
    </>
  );
}
