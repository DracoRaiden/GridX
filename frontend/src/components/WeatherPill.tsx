"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Cloud, CloudSun, Loader2, MapPin, Sun } from "lucide-react";
import { setLocation } from "@/lib/api";
import type { CityId, WeatherLocation, WeatherSnapshot } from "@/types/grid";

interface Props {
  weather?: WeatherSnapshot | null;
  notify: (message: string, type?: "success" | "error") => void;
  city?: WeatherLocation;
  onCityChange?: (city: WeatherLocation) => void;
}

const CITY_OPTIONS: ReadonlyArray<{ id: CityId; label: string; name: WeatherLocation; short: string }> = [
  { id: "swabi", label: "Swabi (KP)", name: "Swabi", short: "Swabi" },
  { id: "peshawar", label: "Peshawar (KP)", name: "Peshawar", short: "Peshawar" },
  { id: "islamabad", label: "Islamabad", name: "Islamabad", short: "Islamabad" },
  { id: "lahore", label: "Lahore", name: "Lahore", short: "Lahore" },
];

function isCityId(value: string | undefined): value is CityId {
  return value === "swabi" || value === "peshawar" || value === "islamabad" || value === "lahore";
}

function getShortCityName(weather: WeatherSnapshot): string {
  const match = CITY_OPTIONS.find((item) => item.id === weather.city);
  if (match) return match.short;
  return weather.city_label.split("/")[0].split("(")[0].trim() || "Swabi";
}

function WeatherConditionIcon({ cloudPct }: { cloudPct: number }) {
  if (cloudPct < 30) return <Sun className="h-3.5 w-3.5 shrink-0 text-orange-500" />;
  if (cloudPct <= 70) return <CloudSun className="h-3.5 w-3.5 shrink-0 text-amber-500" />;
  return <Cloud className="h-3.5 w-3.5 shrink-0 text-slate-400" />;
}

export default function WeatherPill({ weather, notify, city = "Swabi", onCityChange }: Props) {
  const [open, setOpen] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<string | null>(null);
  const [localWeather, setLocalWeather] = useState<WeatherSnapshot | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeWeather = weather ?? localWeather;
  const activeCity: CityId = isCityId(activeWeather?.city)
    ? activeWeather.city
    : CITY_OPTIONS.find(option => option.name === city)?.id ?? "swabi";
  const isLiveMode = activeWeather ? activeWeather.source === "open-meteo-live" : true;
  const isClearSkyDemo = activeWeather?.source === "clear-sky-demo";
  const isBusy = pendingTarget !== null;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const applyLocation = async (city: CityId, useLiveWeather: boolean, targetKey: string) => {
    if (isBusy) return;
    setPendingTarget(targetKey);
    try {
      const response = await setLocation(city, useLiveWeather);
      setLocalWeather(response.weather);
      onCityChange?.(CITY_OPTIONS.find(option => option.id === response.city)?.name ?? "Swabi");
      const modeLabel = response.weather.source === "open-meteo-live" ? "Live Open-Meteo" : "Clear-Sky Demo";
      const cityShort = getShortCityName(response.weather);
      notify(
        `${cityShort} · ${modeLabel} (${Math.round(response.weather.irradiance_wm2)} W/m², ${response.house_a_solar_kw.toFixed(2)} kW)`
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to switch weather location", "error");
    } finally {
      setPendingTarget(null);
    }
  };

  const trendClass =
    activeWeather?.trend === "RISING"
      ? "text-emerald-500"
      : activeWeather?.trend === "DROPPING"
        ? "text-amber-500"
        : "solis-muted";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[10px] font-semibold transition-colors hover:border-orange-500/40"
        style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
        title={
          activeWeather
            ? `${activeWeather.city_label} • ${activeWeather.source} • Click to change city or live/demo sky`
            : "Live Open-Meteo Weather • Click to select city"
        }
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-orange-500" />
        ) : activeWeather ? (
          <WeatherConditionIcon cloudPct={activeWeather.cloud_cover_pct} />
        ) : (
          <CloudSun className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        )}

        {activeWeather ? (
          <>
            <span className="font-bold">{getShortCityName(activeWeather)}</span>
            <span className="hidden font-mono text-[9px] solis-muted sm:inline">
              {Math.round(activeWeather.cloud_cover_pct)}%
            </span>
            <span className="hidden font-mono text-[9px] font-semibold md:inline">
              {Math.round(activeWeather.irradiance_wm2)} W/m²
            </span>
            <span className="hidden font-mono text-[9px] solis-muted xl:inline">
              {activeWeather.temperature_c.toFixed(1)}°C
            </span>
            <span
              className={`hidden items-center gap-1 rounded-full px-1.5 py-0.5 text-[8px] font-bold tracking-wide sm:flex ${
                isLiveMode
                  ? "bg-emerald-500/15 text-emerald-500"
                  : "bg-amber-500/15 text-amber-500"
              }`}
            >
              <i
                className={`h-1.5 w-1.5 rounded-full ${
                  isLiveMode ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {isLiveMode ? "LIVE" : "DEMO"}
            </span>
          </>
        ) : (
          <span className="font-medium solis-muted">Swabi</span>
        )}
        <ChevronDown
          className={`h-3 w-3 shrink-0 solis-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Live weather location controls"
          className="solis-panel fixed left-3 right-3 top-16 z-50 rounded-xl border p-3 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-64"
          style={{ borderColor: "var(--solis-border)" }}
        >
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="flex items-center gap-1.5 text-[10px] font-bold">
              <MapPin className="h-3 w-3 text-orange-500" />
              Society Irradiance
            </span>
            <span className="font-mono text-[9px] solis-muted">
              {activeWeather ? `${activeWeather.temperature_c.toFixed(1)}°C · ${Math.round(activeWeather.cloud_cover_pct)}%` : "Open-Meteo"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {CITY_OPTIONS.map((option) => {
              const selected = activeCity === option.id;
              const loadingThis = pendingTarget === `city:${option.id}`;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => applyLocation(option.id, !isClearSkyDemo, `city:${option.id}`)}
                  className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-left text-[10px] font-semibold transition-colors disabled:opacity-60 ${
                    selected
                      ? "border-orange-500/40 bg-orange-500/10 text-orange-500"
                      : "solis-muted hover:border-orange-500/30 hover:text-orange-500"
                  }`}
                  style={!selected ? { borderColor: "var(--solis-border)", background: "var(--solis-canvas)" } : undefined}
                >
                  <span className="truncate">{option.label}</span>
                  {loadingThis && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                </button>
              );
            })}
          </div>

          <div
            className="mt-2.5 flex items-center justify-between rounded-lg border px-2.5 py-2"
            style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-bold">
                {isClearSkyDemo ? "Clear-Sky Demo" : "Live Open-Meteo"}
              </p>
              <p className="text-[8px] solis-muted">
                {isClearSkyDemo ? "Sunny synthetic PV curve" : "Real-time tilted irradiance"}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!isClearSkyDemo}
              disabled={isBusy}
              onClick={() => applyLocation(activeCity, isClearSkyDemo, "mode-toggle")}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                !isClearSkyDemo ? "bg-emerald-500" : "bg-amber-500"
              }`}
              title="Toggle Live Open-Meteo vs Clear-Sky Demo"
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                  !isClearSkyDemo ? "translate-x-4.5" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div
            className="mt-2 flex items-center justify-between border-t pt-2 font-mono text-[9px]"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <span className="solis-muted">
              Next hr:{" "}
              {activeWeather ? `${Math.round(activeWeather.next_hour_irradiance_wm2)} W/m²` : "--"}
            </span>
            <span className={`font-bold ${trendClass}`}>
              {activeWeather ? activeWeather.trend : "READY"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
