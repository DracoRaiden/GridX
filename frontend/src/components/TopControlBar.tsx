"use client";

import { useState } from "react";
import { Menu, Moon, RotateCcw, Sun, SunMedium } from "lucide-react";
import { resetSim } from "@/lib/api";
import type { GridState } from "@/types/grid";
import WeatherPill from "./WeatherPill";

interface Props {
  grid: GridState;
  notify: (message: string, type?: "success" | "error") => void;
  title: string;
  theme: "dark" | "light";
  onThemeToggle: () => void;
  onMenuOpen?: () => void;
}

export default function TopControlBar({
  grid,
  notify,
  title,
  theme,
  onThemeToggle,
  onMenuOpen,
}: Props) {
  const [resetLoading, setResetLoading] = useState(false);
  const hour = Number(grid.sim_time.slice(0, 2));
  const isNight = hour >= 19 || hour < 6;

  const runReset = async () => {
    setResetLoading(true);
    try {
      await resetSim();
      notify("Simulation reset to 06:00");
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
    <header className="solis-sidebar sticky top-0 z-40 flex min-h-[58px] items-center justify-between gap-2 border-b px-3 py-2 sm:min-h-[64px] sm:px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        {onMenuOpen && (
          <button
            type="button"
            onClick={onMenuOpen}
            aria-label="Open navigation menu"
            className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-xl border solis-muted transition hover:border-orange-500/50 hover:text-orange-400 md:hidden"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <p className="truncate text-sm font-bold">{title}</p>

        <div
          className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 lg:flex"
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

        <div className="hidden sm:block">
          <WeatherPill weather={grid.weather} notify={notify} />
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
        <div className="sm:hidden">
          <WeatherPill weather={grid.weather} notify={notify} />
        </div>

        <span
          className={`hidden rounded-full border px-2.5 py-1.5 text-[9px] font-bold sm:inline-flex ${statusClass}`}
        >
          {gridStatus}
        </span>

        <button
          type="button"
          onClick={runReset}
          disabled={resetLoading}
          aria-label="Reset simulation"
          title="Reset simulation to 06:00"
          className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg border solis-muted transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:w-8"
          style={{ borderColor: "var(--solis-border)" }}
        >
          <RotateCcw className={`h-3.5 w-3.5 ${resetLoading ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={onThemeToggle}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={theme === "dark" ? "Switch to light brightness" : "Switch to dark brightness"}
          className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg border text-amber-400 transition hover:border-amber-400/60 hover:bg-amber-500/10 sm:h-8 sm:w-8"
          style={{ borderColor: "var(--solis-border)" }}
        >
          {theme === "dark" ? (
            <SunMedium className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4 text-indigo-500" />
          )}
        </button>
      </div>
    </header>
  );
}
