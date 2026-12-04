import type { DigitalTwinProfile, GridState } from "@/types/grid";

export type UsageGranularity = "day" | "week" | "month";

export interface ChartDataPoint {
  label: string;
  fullLabel: string;
  xRatio: number;
  pvKw: number;
  gridKw: number;      // + import from grid, - export to grid/P2P
  batteryKw: number;   // + charging, - discharging
  socPct: number;      // 0..100 %
  totalLoadKw: number; // total household load kW
}

export interface UsageTotals {
  yieldKwh: number;
  consumptionKwh: number;
  chargeKwh: number;
  dischargeKwh: number;
  importKwh: number;
  exportKwh: number;
}

export interface UsageDataset {
  points: ChartDataPoint[];
  totals: UsageTotals;
  xTicks: Array<{ label: string; xRatio: number }>;
  isTodayPartial: boolean;
  nowRatio: number | null;
  nowLabel: string | null;
  periodSummaryLabel: string;
}

export interface LiveTelemetryAnchor {
  isProsumer: boolean;
  liveSolarKw: number;
  liveLoadKw: number;
  liveBatteryPct: number;
  minGuardrailPct: number;
  grid: GridState;
  digitalTwinProfile?: DigitalTwinProfile | null;
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatIsoMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return new Date(2026, 0, 1);
  }
  return new Date(y, m - 1, d);
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + deltaDays);
  return formatIsoDate(date);
}

export function addMonthsIso(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split("-").map(Number);
  const date = new Date(Number.isFinite(y) ? y : 2026, (Number.isFinite(m) ? m - 1 : 0) + deltaMonths, 1);
  return formatIsoMonth(date);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function solarProfileAtHour(hour: number, peakKw: number, cloudFactor: number): number {
  if (hour <= 5.75 || hour >= 18.25) return 0;
  const bell = Math.pow(Math.max(0, Math.sin(((hour - 5.75) / 12.5) * Math.PI)), 1.35);
  return Math.max(0, peakKw * bell * cloudFactor);
}

function loadProfileAtHour(hour: number, baseLoadKw: number, seed: number): number {
  const morningBump = Math.exp(-Math.pow((hour - 8.2) / 1.8, 2)) * 0.85;
  const middayDip = Math.exp(-Math.pow((hour - 13.5) / 2.2, 2)) * 0.35;
  const eveningPeak = Math.exp(-Math.pow((hour - 19.5) / 2.4, 2)) * 1.45;
  const ripple = Math.sin(hour * 1.7 + seed * 12) * 0.14;
  return Math.max(0.35, baseLoadKw * (0.58 + morningBump + middayDip + eveningPeak) + ripple);
}

function simulateSingleDayPoints(
  dateIso: string,
  maxMinutes: number,
  isToday: boolean,
  anchor: LiveTelemetryAnchor
): { points: ChartDataPoint[]; totals: UsageTotals } {
  const seed = hashSeed(dateIso);
  const twinSystemKw = anchor.digitalTwinProfile?.system_kw;
  const peakSolarKw = anchor.isProsumer
    ? Math.max(4.5, twinSystemKw ? twinSystemKw * 0.86 : 7.8)
    : 0;
  const baseLoadKw = anchor.digitalTwinProfile?.daily_consumption_kwh
    ? Math.max(0.8, anchor.digitalTwinProfile.daily_consumption_kwh / 16)
    : anchor.isProsumer
      ? 1.35
      : 2.1;

  const cloudDip =
    isToday && anchor.grid.active_scenario === "CLOUD_DROP"
      ? 0.45
      : isToday && typeof anchor.grid.weather?.cloud_cover_pct === "number"
        ? Math.max(0.38, 1 - (anchor.grid.weather.cloud_cover_pct / 100) * 0.55)
        : 0.72 + seed * 0.28;

  const minSoc = Math.max(10, Math.min(85, anchor.minGuardrailPct || 25));
  const batteryCapacityKwh = anchor.isProsumer ? 10.0 : 5.0;

  // Build 30-minute timestamps up to maxMinutes, plus exact current time if today
  const minuteMarks: number[] = [];
  for (let m = 0; m <= maxMinutes; m += 30) {
    minuteMarks.push(m);
  }
  if (minuteMarks.length === 0 || minuteMarks[minuteMarks.length - 1] < maxMinutes) {
    minuteMarks.push(maxMinutes);
  }

  let soc = Math.min(85, Math.max(minSoc + 8, 42 + (seed - 0.5) * 18));
  const points: ChartDataPoint[] = [];
  let yieldKwh = 0;
  let consumptionKwh = 0;
  let chargeKwh = 0;
  let dischargeKwh = 0;
  let importKwh = 0;
  let exportKwh = 0;

  for (let i = 0; i < minuteMarks.length; i += 1) {
    const mins = minuteMarks[i];
    const dtHours = i === 0 ? 0.5 : Math.max(0.05, (mins - minuteMarks[i - 1]) / 60);
    const hour = mins / 60;
    const isLastLivePoint = isToday && i === minuteMarks.length - 1;

    const transientCloud = 1 - Math.max(0, Math.sin(hour * 1.1 + seed * 9) * 0.12);
    let pvKw = solarProfileAtHour(hour, peakSolarKw, cloudDip * transientCloud);
    let totalLoadKw = loadProfileAtHour(hour, baseLoadKw, seed);

    if (isLastLivePoint) {
      // Blend toward actual live readings from device telemetry when available
      if (anchor.liveSolarKw > 0 || (hour < 6 || hour > 18.5)) {
        pvKw = anchor.liveSolarKw;
      }
      if (anchor.liveLoadKw > 0) {
        totalLoadKw = anchor.liveLoadKw;
      }
      if (anchor.liveBatteryPct > 0) {
        soc = anchor.liveBatteryPct;
      }
    }

    const net = pvKw - totalLoadKw; // + surplus, - deficit
    let batteryKw = 0;
    let gridKw = 0;

    if (net >= 0) {
      // Surplus PV: charge battery up to 98% SOC (max 3.2 kW charge), export the rest
      if (soc < 98) {
        const headroomKwh = ((98 - soc) / 100) * batteryCapacityKwh;
        batteryKw = Math.min(net, 3.2, headroomKwh / dtHours);
      }
      gridKw = -(Math.max(0, net - batteryKw)); // negative = export
    } else {
      // Deficit: discharge battery above minSoc guardrail (max 2.6 kW discharge), import remainder
      const deficit = -net;
      if (soc > minSoc) {
        const availableKwh = ((soc - minSoc) / 100) * batteryCapacityKwh;
        const discharge = Math.min(deficit, 2.6, availableKwh / dtHours);
        batteryKw = -discharge;
      }
      gridKw = Math.max(0, deficit + batteryKw); // positive = import
    }

    if (!isLastLivePoint) {
      soc = Math.min(100, Math.max(minSoc, soc + ((batteryKw * dtHours) / batteryCapacityKwh) * 100));
    }

    const clampedHours = i === 0 ? 0 : dtHours;
    yieldKwh += pvKw * clampedHours;
    consumptionKwh += totalLoadKw * clampedHours;
    if (batteryKw > 0) chargeKwh += batteryKw * clampedHours;
    if (batteryKw < 0) dischargeKwh += Math.abs(batteryKw) * clampedHours;
    if (gridKw > 0) importKwh += gridKw * clampedHours;
    if (gridKw < 0) exportKwh += Math.abs(gridKw) * clampedHours;

    const hh = String(Math.floor(mins / 60)).padStart(2, "0");
    const mm = String(Math.floor(mins % 60)).padStart(2, "0");
    const timeLabel = `${hh}:${mm}`;

    points.push({
      label: timeLabel,
      fullLabel: `${dateIso} • ${timeLabel}`,
      xRatio: Math.min(1, mins / 1440),
      pvKw: Number(pvKw.toFixed(2)),
      gridKw: Number(gridKw.toFixed(2)),
      batteryKw: Number(batteryKw.toFixed(2)),
      socPct: Number(soc.toFixed(1)),
      totalLoadKw: Number(totalLoadKw.toFixed(2)),
    });
  }

  return {
    points,
    totals: {
      yieldKwh: Number(yieldKwh.toFixed(2)),
      consumptionKwh: Number(consumptionKwh.toFixed(2)),
      chargeKwh: Number(chargeKwh.toFixed(2)),
      dischargeKwh: Number(dischargeKwh.toFixed(2)),
      importKwh: Number(importKwh.toFixed(2)),
      exportKwh: Number(exportKwh.toFixed(2)),
    },
  };
}

export function buildUsageDataset(params: {
  granularity: UsageGranularity;
  selectedDate: string;
  rangeStart: string;
  rangeEnd: string;
  selectedMonth: string;
  now: Date;
  anchor: LiveTelemetryAnchor;
}): UsageDataset {
  const { granularity, selectedDate, rangeStart, rangeEnd, selectedMonth, now, anchor } = params;
  const todayIso = formatIsoDate(now);
  const nowMinutes = Math.max(15, now.getHours() * 60 + now.getMinutes());
  const nowLabel = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  if (granularity === "day") {
    const effectiveDate = selectedDate > todayIso ? todayIso : selectedDate;
    const isToday = effectiveDate === todayIso;
    const maxMinutes = isToday ? nowMinutes : 1440;
    const { points, totals } = simulateSingleDayPoints(effectiveDate, maxMinutes, isToday, anchor);
    const xTicks = [0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => ({
      label: `${String(h).padStart(2, "0")}:00`,
      xRatio: h / 24,
    }));
    const displayDate = parseIsoDate(effectiveDate).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return {
      points,
      totals,
      xTicks,
      isTodayPartial: isToday,
      nowRatio: isToday ? nowMinutes / 1440 : null,
      nowLabel: isToday ? nowLabel : null,
      periodSummaryLabel: isToday
        ? `Today (${displayDate}) • 00:00 – ${nowLabel}`
        : `${displayDate} • 00:00 – 24:00`,
    };
  }

  // Build multi-day list for Week or Month
  const dayList: string[] = [];
  let totalSlots = 1;

  if (granularity === "week") {
    const start = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const end = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    const startDate = parseIsoDate(start);
    const endDate = parseIsoDate(end);
    const diffDays = Math.min(31, Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1));
    totalSlots = diffDays;
    for (let i = 0; i < diffDays; i += 1) {
      const iso = addDaysIso(start, i);
      if (iso <= todayIso) dayList.push(iso);
    }
    if (dayList.length === 0) dayList.push(todayIso);
  } else {
    const [yRaw, mRaw] = selectedMonth.split("-").map(Number);
    const year = Number.isFinite(yRaw) ? yRaw : now.getFullYear();
    const monthIndex = Number.isFinite(mRaw) ? mRaw - 1 : now.getMonth();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    totalSlots = daysInMonth;
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (iso <= todayIso) dayList.push(iso);
    }
    if (dayList.length === 0) {
      dayList.push(`${year}-${String(monthIndex + 1).padStart(2, "0")}-01`);
    }
  }

  const aggTotals: UsageTotals = {
    yieldKwh: 0,
    consumptionKwh: 0,
    chargeKwh: 0,
    dischargeKwh: 0,
    importKwh: 0,
    exportKwh: 0,
  };

  const points: ChartDataPoint[] = dayList.map((iso, index) => {
    const isToday = iso === todayIso;
    const { points: dayPts, totals: dayTotals } = simulateSingleDayPoints(
      iso,
      isToday ? nowMinutes : 1440,
      isToday,
      anchor
    );
    aggTotals.yieldKwh += dayTotals.yieldKwh;
    aggTotals.consumptionKwh += dayTotals.consumptionKwh;
    aggTotals.chargeKwh += dayTotals.chargeKwh;
    aggTotals.dischargeKwh += dayTotals.dischargeKwh;
    aggTotals.importKwh += dayTotals.importKwh;
    aggTotals.exportKwh += dayTotals.exportKwh;

    // Summarize representative power (kW) & average SOC for the day
    const avg = (fn: (p: ChartDataPoint) => number) =>
      dayPts.reduce((sum, p) => sum + fn(p), 0) / Math.max(1, dayPts.length);
    const peakPv = Math.max(...dayPts.map((p) => p.pvKw));
    const avgLoad = avg((p) => p.totalLoadKw);
    const avgGrid = avg((p) => p.gridKw);
    const avgBatt = avg((p) => p.batteryKw);
    const avgSoc = avg((p) => p.socPct);

    const parsed = parseIsoDate(iso);
    const shortLabel =
      granularity === "week"
        ? parsed.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })
        : `${parsed.getDate()}`;
    const fullLabel = parsed.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    return {
      label: shortLabel,
      fullLabel: isToday ? `${fullLabel} (Today till ${nowLabel})` : fullLabel,
      xRatio: totalSlots <= 1 ? 0.5 : index / (totalSlots - 1),
      pvKw: Number((peakPv * 0.65).toFixed(2)),
      gridKw: Number(avgGrid.toFixed(2)),
      batteryKw: Number(avgBatt.toFixed(2)),
      socPct: Number(avgSoc.toFixed(1)),
      totalLoadKw: Number(avgLoad.toFixed(2)),
    };
  });

  const roundedTotals: UsageTotals = {
    yieldKwh: Number(aggTotals.yieldKwh.toFixed(2)),
    consumptionKwh: Number(aggTotals.consumptionKwh.toFixed(2)),
    chargeKwh: Number(aggTotals.chargeKwh.toFixed(2)),
    dischargeKwh: Number(aggTotals.dischargeKwh.toFixed(2)),
    importKwh: Number(aggTotals.importKwh.toFixed(2)),
    exportKwh: Number(aggTotals.exportKwh.toFixed(2)),
  };

  // Build clean x-axis ticks
  const tickCount = Math.min(totalSlots, granularity === "week" ? 7 : 8);
  const xTicks: Array<{ label: string; xRatio: number }> = [];
  if (granularity === "week") {
    const start = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    for (let i = 0; i < totalSlots; i += Math.max(1, Math.ceil(totalSlots / 7))) {
      const iso = addDaysIso(start, i);
      const parsed = parseIsoDate(iso);
      xTicks.push({
        label: parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        xRatio: totalSlots <= 1 ? 0.5 : i / (totalSlots - 1),
      });
    }
  } else {
    const [yRaw, mRaw] = selectedMonth.split("-").map(Number);
    const monthShort = new Date(yRaw || 2026, (mRaw || 1) - 1, 1).toLocaleDateString("en-US", {
      month: "short",
    });
    const step = Math.max(1, Math.floor((totalSlots - 1) / Math.max(1, tickCount - 1)));
    for (let i = 0; i < totalSlots; i += step) {
      xTicks.push({
        label: `${monthShort} ${i + 1}`,
        xRatio: totalSlots <= 1 ? 0.5 : i / (totalSlots - 1),
      });
    }
    if (xTicks[xTicks.length - 1]?.xRatio < 0.96) {
      xTicks.push({ label: `${monthShort} ${totalSlots}`, xRatio: 1 });
    }
  }

  const includesToday = dayList[dayList.length - 1] === todayIso && dayList.length < totalSlots;
  const firstLabel = parseIsoDate(dayList[0]).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const lastLabel = parseIsoDate(dayList[dayList.length - 1]).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return {
    points,
    totals: roundedTotals,
    xTicks,
    isTodayPartial: includesToday,
    nowRatio: includesToday && totalSlots > 1 ? (dayList.length - 1) / (totalSlots - 1) : null,
    nowLabel: includesToday ? "Today" : null,
    periodSummaryLabel:
      granularity === "month"
        ? `${new Date(
            Number(selectedMonth.slice(0, 4)) || now.getFullYear(),
            (Number(selectedMonth.slice(5, 7)) || now.getMonth() + 1) - 1,
            1
          ).toLocaleDateString("en-US", { month: "long", year: "numeric" })} • ${dayList.length} day${dayList.length === 1 ? "" : "s"}`
        : `${firstLabel} – ${lastLabel}`,
  };
}
