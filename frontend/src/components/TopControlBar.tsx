"use client";

import { useState } from "react";
import { Moon, RotateCcw, Sparkles, Sun, SunMedium } from "lucide-react";
import { resetSim } from "@/lib/api";
import type { GridState, WeatherLocation } from "@/types/grid";
import WeatherPill from "./WeatherPill";

interface Props {
  grid: GridState;
  notify: (message: string, type?: "success" | "error") => void;
  title: string;
  theme: "dark" | "light";
  onThemeToggle: () => void;
  weatherLocation: WeatherLocation;
  onWeatherLocationChange: (location: WeatherLocation) => void;
  onGuidedTourStart: () => void;
  guidedTourActive: boolean;
  guidedTourStep: string | null;
}

export default function TopControlBar({
  grid,
  notify,
  title,
  theme,
  onThemeToggle,
  weatherLocation,
  onWeatherLocationChange,
  onGuidedTourStart,
  guidedTourActive,
  guidedTourStep,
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
    <header className="solis-sidebar sticky top-0 z-40 flex min-h-[64px] flex-wrap items-center justify-between gap-2 border-b px-4 py-2 lg:px-6">
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
        <p className="text-sm font-bold">{title}</p>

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

        <div
          data-tour-target="weather"
          className={guidedTourStep === "LIVE_WEATHER" ? "relative z-50 rounded-lg ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-950" : ""}
        >
          <WeatherPill
            weather={grid.weather}
            notify={notify}
            city={weatherLocation}
            onCityChange={onWeatherLocationChange}
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <span
          className={`rounded-full border px-2.5 py-1.5 text-[9px] font-bold ${statusClass}`}
        >
          {gridStatus}
        </span>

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
          onClick={onGuidedTourStart}
          disabled={guidedTourActive}
          data-tour-target="guided-tour-button"
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-bold transition disabled:cursor-default ${
            guidedTourStep ? "border-cyan-400/60 bg-cyan-400/10 text-cyan-300" : "border-orange-500/30 text-orange-500 hover:bg-orange-500/10"
          }`}
          style={{ borderColor: guidedTourStep ? undefined : "var(--solis-border)" }}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{guidedTourActive ? guidedTourStep ? "Guided Tour Live" : "Tour Review" : "Guided Tour"}</span>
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
    </header>
  );
}
