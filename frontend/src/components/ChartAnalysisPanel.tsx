"use client";

import { useMemo, useState } from "react";
import { Activity, Eye, EyeOff } from "lucide-react";
import type { ChartDataPoint, UsageDataset, UsageGranularity } from "@/lib/usageTelemetry";

type SeriesKey = "pvKw" | "gridKw" | "batteryKw" | "socPct" | "totalLoadKw";

interface SeriesConfig {
  key: SeriesKey;
  label: string;
  color: string;
  unit: "kW" | "%";
  axis: "kw" | "soc";
  description: string;
}

const SERIES_CONFIG: SeriesConfig[] = [
  {
    key: "pvKw",
    label: "PV",
    color: "#f59e0b",
    unit: "kW",
    axis: "kw",
    description: "Solar PV generation",
  },
  {
    key: "gridKw",
    label: "GRID",
    color: "#06b6d4",
    unit: "kW",
    axis: "kw",
    description: "Net grid (+import / -export)",
  },
  {
    key: "batteryKw",
    label: "Battery",
    color: "#10b981",
    unit: "kW",
    axis: "kw",
    description: "Battery (+charge / -discharge)",
  },
  {
    key: "socPct",
    label: "SOC",
    color: "#a855f7",
    unit: "%",
    axis: "soc",
    description: "Battery state of charge",
  },
  {
    key: "totalLoadKw",
    label: "Total Load",
    color: "#f43f5e",
    unit: "kW",
    axis: "kw",
    description: "Household total load",
  },
];

interface ChartAnalysisPanelProps {
  dataset: UsageDataset;
  granularity: UsageGranularity;
  houseName: string;
}

const SVG_W = 960;
const SVG_H = 330;
const PAD_L = 62;
const PAD_R = 54;
const PAD_T = 22;
const PAD_B = 42;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function buildSmoothPath(coords: Array<[number, number]>): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  let path = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return path;
}

function formatSeriesValue(series: SeriesConfig, value: number): string {
  if (series.unit === "%") return `${value.toFixed(0)}%`;
  if (series.key === "gridKw") {
    if (value < -0.02) return `${value.toFixed(2)} kW (Export)`;
    if (value > 0.02) return `+${value.toFixed(2)} kW (Import)`;
    return "0.00 kW";
  }
  if (series.key === "batteryKw") {
    if (value > 0.02) return `+${value.toFixed(2)} kW (Charge)`;
    if (value < -0.02) return `${value.toFixed(2)} kW (Discharge)`;
    return "0.00 kW";
  }
  return `${value.toFixed(2)} kW`;
}

export default function ChartAnalysisPanel({
  dataset,
  granularity,
  houseName,
}: ChartAnalysisPanelProps) {
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    pvKw: true,
    gridKw: true,
    batteryKw: true,
    socPct: true,
    totalLoadKw: true,
  });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const toggleSeries = (key: SeriesKey) => {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // Keep at least one series visible
      if (!Object.values(next).some(Boolean)) return prev;
      return next;
    });
  };

  const { points, xTicks, isTodayPartial, nowRatio, nowLabel, periodSummaryLabel } = dataset;

  const { kwMin, kwMax, kwTicks } = useMemo(() => {
    let minVal = 0;
    let maxVal = 4;
    for (const p of points) {
      if (visible.pvKw) maxVal = Math.max(maxVal, p.pvKw);
      if (visible.totalLoadKw) maxVal = Math.max(maxVal, p.totalLoadKw);
      if (visible.gridKw) {
        minVal = Math.min(minVal, p.gridKw);
        maxVal = Math.max(maxVal, p.gridKw);
      }
      if (visible.batteryKw) {
        minVal = Math.min(minVal, p.batteryKw);
        maxVal = Math.max(maxVal, p.batteryKw);
      }
    }
    const ceilMax = Math.max(2, Math.ceil(maxVal * 1.15));
    const floorMin = minVal < -0.1 ? Math.floor(minVal * 1.15) : 0;
    const span = ceilMax - floorMin;
    const stepCount = 4;
    const ticks = Array.from({ length: stepCount + 1 }, (_, i) =>
      Number((floorMin + (span * i) / stepCount).toFixed(1))
    );
    return { kwMin: floorMin, kwMax: ceilMax, kwTicks: ticks };
  }, [points, visible]);

  const xForRatio = (ratio: number) => PAD_L + Math.max(0, Math.min(1, ratio)) * PLOT_W;
  const yForKw = (val: number) => {
    const ratio = (val - kwMin) / Math.max(0.001, kwMax - kwMin);
    return PAD_T + PLOT_H - ratio * PLOT_H;
  };
  const yForSoc = (pct: number) => {
    const ratio = Math.max(0, Math.min(100, pct)) / 100;
    return PAD_T + PLOT_H - ratio * PLOT_H;
  };

  const yForSeries = (series: SeriesConfig, p: ChartDataPoint) =>
    series.axis === "soc" ? yForSoc(p.socPct) : yForKw(p[series.key]);

  const latestPoint = points[points.length - 1] ?? null;
  const activePoint = hoverIndex !== null && points[hoverIndex] ? points[hoverIndex] : null;
  const peakPv = points.length ? Math.max(...points.map((p) => p.pvKw)) : 0;
  const peakLoad = points.length ? Math.max(...points.map((p) => p.totalLoadKw)) : 0;

  const zeroY = kwMin < 0 && kwMax > 0 ? yForKw(0) : null;

  const inspectAtClientX = (clientX: number, rect: DOMRect) => {
    if (!points.length || rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
    const ratio = (svgX - PAD_L) / PLOT_W;
    if (ratio < -0.02 || ratio > 1.02) {
      setHoverIndex(null);
      return;
    }
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      const dist = Math.abs(points[i].xRatio - ratio);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoverIndex(bestIdx);
  };

  const handlePointerMove = (event: React.MouseEvent<SVGSVGElement>) => {
    inspectAtClientX(event.clientX, event.currentTarget.getBoundingClientRect());
  };

  const handleTouchInspect = (event: React.TouchEvent<SVGSVGElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    inspectAtClientX(touch.clientX, event.currentTarget.getBoundingClientRect());
  };

  return (
    <section className="solis-card p-4 sm:p-5">
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5"
        style={{ borderColor: "var(--solis-border)" }}
      >
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-500/15 text-orange-400">
            <Activity className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold">Chart Analysis • {houseName}</h2>
            <p className="text-[10px] solis-muted">
              {periodSummaryLabel} •{" "}
              {granularity === "day"
                ? "Real-time power curves (kW) & battery SOC (%)"
                : "Daily power profile (kW) & average SOC (%)"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <span
            className="rounded-lg border px-2.5 py-1 solis-muted"
            style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
          >
            Peak PV <b className="ml-1 font-mono text-amber-400">{peakPv.toFixed(2)} kW</b>
          </span>
          <span
            className="rounded-lg border px-2.5 py-1 solis-muted"
            style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
          >
            Peak Load <b className="ml-1 font-mono text-rose-400">{peakLoad.toFixed(2)} kW</b>
          </span>
          {latestPoint && (
            <span
              className="rounded-lg border px-2.5 py-1 solis-muted"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
            >
              Latest SOC <b className="ml-1 font-mono text-violet-400">{latestPoint.socPct.toFixed(0)}%</b>
            </span>
          )}
        </div>
      </div>

      {/* Interactive Legend Toggles */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {SERIES_CONFIG.map((series) => {
            const isOn = visible[series.key];
            const val = (activePoint ?? latestPoint)?.[series.key];
            return (
              <button
                key={series.key}
                type="button"
                aria-pressed={isOn}
                onClick={() => toggleSeries(series.key)}
                title={`Toggle ${series.label} (${series.description})`}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[10px] font-semibold transition ${
                  isOn ? "opacity-100" : "opacity-45 hover:opacity-75"
                }`}
                style={{
                  borderColor: isOn ? `${series.color}66` : "var(--solis-border)",
                  background: isOn ? `${series.color}14` : "var(--solis-canvas)",
                }}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: series.color }}
                />
                <span>{series.label}</span>
                {typeof val === "number" && (
                  <span className="font-mono font-bold" style={{ color: series.color }}>
                    {series.unit === "%" ? `${val.toFixed(0)}%` : `${val.toFixed(2)} kW`}
                  </span>
                )}
                {isOn ? (
                  <Eye className="h-3 w-3 opacity-60" />
                ) : (
                  <EyeOff className="h-3 w-3 opacity-60" />
                )}
              </button>
            );
          })}
        </div>

        <span className="text-[10px] solis-muted">
          <span className="hidden sm:inline">Hover chart to inspect values • Click legend items to toggle lines</span>
          <span className="sm:hidden">Tap chart to inspect • Swipe horizontally if needed</span>
        </span>
      </div>

      {/* Mobile Inline Inspection Strip (prevents tooltip clipping on small screens) */}
      {activePoint && (
        <div
          className="mt-3 rounded-xl border p-2.5 sm:hidden"
          style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
        >
          <p className="font-mono text-[10px] font-bold">{activePoint.fullLabel}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
            {SERIES_CONFIG.filter((s) => visible[s.key]).map((series) => (
              <div key={`m-${series.key}`} className="flex items-center justify-between gap-1 text-[10px]">
                <span className="flex items-center gap-1 solis-muted">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: series.color }} />
                  {series.label}
                </span>
                <span className="font-mono font-bold" style={{ color: series.color }}>
                  {series.unit === "%"
                    ? `${activePoint[series.key].toFixed(0)}%`
                    : `${activePoint[series.key].toFixed(2)} kW`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Series SVG Line Chart */}
      <div
        className="relative mt-3 overflow-x-auto rounded-xl border p-2 sm:mt-4 sm:p-3"
        style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
      >
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="h-auto min-w-[540px] w-full select-none sm:min-w-0"
          role="img"
          aria-label={`Chart Analysis line graph for ${houseName} showing PV, GRID, Battery, SOC, and Total Load`}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIndex(null)}
          onTouchStart={handleTouchInspect}
          onTouchMove={handleTouchInspect}
        >
          <defs>
            <linearGradient id="chart-pv-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.20" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="chart-load-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Left Y-Axis (kW) */}
          {kwTicks.map((tick) => {
            const y = yForKw(tick);
            return (
              <g key={`kw-${tick}`}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={PAD_L + PLOT_W}
                  y2={y}
                  stroke="var(--solis-border)"
                  strokeWidth="1"
                  strokeDasharray={tick === 0 ? undefined : "3 5"}
                />
                <text
                  x={PAD_L - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--solis-muted)"
                  className="font-mono"
                >
                  {tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Left Y-Axis Unit Label (kW) */}
          <text
            x={16}
            y={PAD_T + PLOT_H / 2}
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill="var(--solis-text)"
            transform={`rotate(-90 16 ${PAD_T + PLOT_H / 2})`}
          >
            Power (kW)
          </text>

          {/* Right Y-Axis Labels (SOC %) */}
          {visible.socPct &&
            [0, 25, 50, 75, 100].map((pct) => {
              const y = yForSoc(pct);
              return (
                <text
                  key={`soc-${pct}`}
                  x={PAD_L + PLOT_W + 10}
                  y={y + 3.5}
                  textAnchor="start"
                  fontSize="10"
                  fill="#a855f7"
                  opacity="0.85"
                  className="font-mono"
                >
                  {pct}%
                </text>
              );
            })}
          {visible.socPct && (
            <text
              x={SVG_W - 10}
              y={PAD_T + PLOT_H / 2}
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#a855f7"
              transform={`rotate(90 ${SVG_W - 10} ${PAD_T + PLOT_H / 2})`}
            >
              SOC (%)
            </text>
          )}

          {/* Zero Baseline (if Grid/Battery goes negative for export/discharge) */}
          {zeroY !== null && (
            <line
              x1={PAD_L}
              y1={zeroY}
              x2={PAD_L + PLOT_W}
              y2={zeroY}
              stroke="var(--solis-muted)"
              strokeWidth="1.2"
              strokeDasharray="6 4"
              opacity="0.65"
            />
          )}

          {/* Vertical Gridlines & X-Axis Time/Date Labels */}
          {xTicks.map((tick) => {
            const x = xForRatio(tick.xRatio);
            return (
              <g key={`x-${tick.label}-${tick.xRatio}`}>
                <line
                  x1={x}
                  y1={PAD_T}
                  x2={x}
                  y2={PAD_T + PLOT_H}
                  stroke="var(--solis-border)"
                  strokeWidth="1"
                  opacity="0.45"
                />
                <text
                  x={x}
                  y={PAD_T + PLOT_H + 18}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--solis-muted)"
                  className="font-mono"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Subtle shaded future region on today's chart */}
          {isTodayPartial && nowRatio !== null && nowRatio < 0.995 && (
            <rect
              x={xForRatio(nowRatio)}
              y={PAD_T}
              width={Math.max(0, PAD_L + PLOT_W - xForRatio(nowRatio))}
              height={PLOT_H}
              fill="var(--solis-border)"
              opacity="0.14"
            />
          )}

          {/* Subtle area fills under PV and Total Load */}
          {visible.pvKw && points.length > 1 && (
            <path
              d={`${buildSmoothPath(
                points.map((p) => [xForRatio(p.xRatio), yForKw(p.pvKw)])
              )} L ${xForRatio(points[points.length - 1].xRatio).toFixed(1)} ${yForKw(
                Math.max(0, kwMin)
              ).toFixed(1)} L ${xForRatio(points[0].xRatio).toFixed(1)} ${yForKw(
                Math.max(0, kwMin)
              ).toFixed(1)} Z`}
              fill="url(#chart-pv-fill)"
            />
          )}
          {visible.totalLoadKw && points.length > 1 && (
            <path
              d={`${buildSmoothPath(
                points.map((p) => [xForRatio(p.xRatio), yForKw(p.totalLoadKw)])
              )} L ${xForRatio(points[points.length - 1].xRatio).toFixed(1)} ${yForKw(
                Math.max(0, kwMin)
              ).toFixed(1)} L ${xForRatio(points[0].xRatio).toFixed(1)} ${yForKw(
                Math.max(0, kwMin)
              ).toFixed(1)} Z`}
              fill="url(#chart-load-fill)"
            />
          )}

          {/* Plot Axes Border */}
          <line
            x1={PAD_L}
            y1={PAD_T + PLOT_H}
            x2={PAD_L + PLOT_W}
            y2={PAD_T + PLOT_H}
            stroke="var(--solis-border)"
            strokeWidth="1.2"
          />

          {/* 5 Color-Coded Data Lines */}
          {SERIES_CONFIG.map((series) => {
            if (!visible[series.key] || points.length === 0) return null;
            const coords: Array<[number, number]> = points.map((p) => [
              xForRatio(p.xRatio),
              yForSeries(series, p),
            ]);
            const d = buildSmoothPath(coords);
            const lastCoord = coords[coords.length - 1];
            return (
              <g key={series.key}>
                <path
                  d={d}
                  fill="none"
                  stroke={series.color}
                  strokeWidth={series.key === "socPct" ? "2.1" : "2.4"}
                  strokeDasharray={series.key === "socPct" ? "5 3" : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {lastCoord && (
                  <circle
                    cx={lastCoord[0]}
                    cy={lastCoord[1]}
                    r="3.5"
                    fill={series.color}
                    stroke="var(--solis-panel)"
                    strokeWidth="1.5"
                  />
                )}
              </g>
            );
          })}

          {/* Current-Time Vertical Marker */}
          {isTodayPartial && nowRatio !== null && (
            <g>
              <line
                x1={xForRatio(nowRatio)}
                y1={PAD_T}
                x2={xForRatio(nowRatio)}
                y2={PAD_T + PLOT_H}
                stroke="#f97316"
                strokeWidth="1.4"
                strokeDasharray="4 4"
                opacity="0.85"
              />
              <rect
                x={Math.min(PAD_L + PLOT_W - 64, Math.max(PAD_L, xForRatio(nowRatio) - 32))}
                y={PAD_T - 18}
                width="64"
                height="16"
                rx="8"
                fill="#f97316"
              />
              <text
                x={Math.min(PAD_L + PLOT_W - 32, Math.max(PAD_L + 32, xForRatio(nowRatio)))}
                y={PAD_T - 7}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="#ffffff"
                className="font-mono"
              >
                {nowLabel || "NOW"}
              </text>
            </g>
          )}

          {/* Hover Crosshair & Highlight Dots */}
          {activePoint && (
            <g>
              <line
                x1={xForRatio(activePoint.xRatio)}
                y1={PAD_T}
                x2={xForRatio(activePoint.xRatio)}
                y2={PAD_T + PLOT_H}
                stroke="var(--solis-text)"
                strokeWidth="1"
                strokeDasharray="3 3"
                opacity="0.45"
              />
              {SERIES_CONFIG.map((series) => {
                if (!visible[series.key]) return null;
                return (
                  <circle
                    key={`hover-${series.key}`}
                    cx={xForRatio(activePoint.xRatio)}
                    cy={yForSeries(series, activePoint)}
                    r="4.8"
                    fill={series.color}
                    stroke="var(--solis-canvas)"
                    strokeWidth="2"
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Floating Tooltip Card on Desktop Hover */}
        {activePoint && (
          <div
            className="pointer-events-none absolute top-3 z-20 hidden min-w-[205px] rounded-xl border p-3 shadow-xl backdrop-blur-md sm:block"
            style={{
              left:
                activePoint.xRatio > 0.62
                  ? "16px"
                  : `min(calc(${(activePoint.xRatio * 100).toFixed(1)}% + 36px), calc(100% - 225px))`,
              borderColor: "var(--solis-border)",
              background: "color-mix(in srgb, var(--solis-panel) 94%, transparent)",
            }}
          >
            <p className="border-b pb-1.5 font-mono text-[10px] font-bold" style={{ borderColor: "var(--solis-border)" }}>
              {activePoint.fullLabel}
            </p>
            <div className="mt-2 space-y-1">
              {SERIES_CONFIG.filter((s) => visible[s.key]).map((series) => (
                <div key={series.key} className="flex items-center justify-between gap-3 text-[10px]">
                  <span className="flex items-center gap-1.5 solis-muted">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: series.color }}
                    />
                    {series.label}
                  </span>
                  <span className="font-mono font-bold" style={{ color: series.color }}>
                    {formatSeriesValue(series, activePoint[series.key])}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
