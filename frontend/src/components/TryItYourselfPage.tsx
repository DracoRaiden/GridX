"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BatteryCharging,
  BatteryLow,
  CheckCircle2,
  Cloud,
  FileUp,
  HandCoins,
  HeartHandshake,
  House,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Zap,
} from "lucide-react";
import { scanBill } from "@/lib/api";
import type { DigitalTwinProfile } from "@/types/grid";
import {
  DEMO_PROFILE,
  ECON,
  USER_ID,
  simulateDay,
  type DayResult,
  type NodeSpec,
  type UserProfile,
} from "@/lib/sim/engine";
import { pkr } from "@/lib/sim/settlement";
import {
  scoreNeighborAgents,
  simulateComparison,
  summarizeTradeValue,
  type NeighborAgentMatch,
  type SimulationMode,
} from "@/lib/sim/tryItModel";

export interface HouseholdGuardrails {
  minBatteryGuardrail: number;
  maxBuyPricePkr: number;
  masjidDonationKwh: number;
  sourceLabel?: string;
}

interface GuardrailValues {
  minBatteryPct: number;
  maxBuyPricePkr: number;
  masjidDonationKwh: number;
}

interface Props {
  notify: (message: string, type?: "success" | "error") => void;
  digitalTwinProfile?: DigitalTwinProfile | null;
  onDigitalTwinProfileChange?: (profile: DigitalTwinProfile) => void;
  pauseRequested?: boolean;
  houseName?: string;
  guardrails?: HouseholdGuardrails;
}

type NumericProfileField =
  | "systemKw"
  | "batteryKwh"
  | "startingBatteryPct"
  | "dailyProductionKwh"
  | "dailyConsumptionKwh"
  | "p2pImportLimitKwh"
  | "p2pExportLimitKwh";
type Horizon = "24h" | "7d";

const LAST_STEP = ECON.STEPS - 1;
const FIELD_MAX: Record<NumericProfileField, number> = {
  systemKw: 100,
  batteryKwh: 200,
  startingBatteryPct: 100,
  dailyProductionKwh: 500,
  dailyConsumptionKwh: 500,
  p2pImportLimitKwh: 500,
  p2pExportLimitKwh: 500,
};

const MAP_POSITIONS: Record<string, { column: number; row: number }> = {
  h15a: { column: 1, row: 1 },
  h16c: { column: 2, row: 1 },
  h17d: { column: 3, row: 1 },
  [USER_ID]: { column: 1, row: 2 },
  shop4b: { column: 3, row: 2 },
  h14b: { column: 1, row: 3 },
  h18a: { column: 2, row: 3 },
  masjid: { column: 3, row: 3 },
};

const MAP_SPOKES = [
  [500, 250, 166, 83],
  [500, 250, 500, 83],
  [500, 250, 833, 83],
  [500, 250, 166, 250],
  [500, 250, 833, 250],
  [500, 250, 166, 417],
  [500, 250, 500, 417],
  [500, 250, 833, 417],
];

function boundedNumber(value: string, maximum: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(0, parsed)) : 0;
}

function NumberField({
  label,
  value,
  unit,
  min = 0,
  max = 500,
  step = 0.5,
  highlighted = false,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  highlighted?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label
      className={`block rounded-xl border p-3 transition ${
        highlighted ? "border-amber-400/80 ring-1 ring-amber-400/40" : ""
      }`}
      style={{
        borderColor: highlighted ? undefined : "var(--solis-border)",
        background: "var(--solis-canvas)",
      }}
    >
      <span className="mb-2 flex items-center justify-between gap-1 text-[10px] font-semibold solis-muted">
        <span>{label}</span>
        {highlighted && (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[8px] font-bold text-amber-400">
            Enter manually
          </span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={event => onChange(event.target.value)}
          className="w-full min-w-0 bg-transparent font-mono text-lg font-bold outline-none"
        />
        <span className="shrink-0 text-[9px] solis-muted">{unit}</span>
      </span>
    </label>
  );
}

function nodePower(value: number): string {
  return `${(value / ECON.STEP_HOURS).toFixed(1)} kW`;
}

function NetworkNodeCard({
  node,
  step,
  match,
  selected,
  onSelect,
}: {
  node: NodeSpec;
  step: DayResult["steps"][number];
  match?: NeighborAgentMatch;
  selected: boolean;
  onSelect: () => void;
}) {
  const state = step.nodes[node.id];
  const online = state?.online ?? false;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`min-w-0 rounded-xl border bg-slate-900/95 p-2 text-left text-white shadow-lg transition hover:border-orange-400/70 sm:p-2.5 ${
        selected ? "border-orange-400 ring-1 ring-orange-400/50" : "border-white/10"
      }`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className={`rounded-full px-1.5 py-0.5 text-[7px] font-black ${node.isUser ? "bg-orange-500/20 text-orange-300" : "bg-cyan-500/20 text-cyan-300"}`}>
          {node.isUser ? "YOUR HOME" : "PEER"}
        </span>
        <span className={`flex items-center gap-1 text-[7px] font-bold ${online ? "text-emerald-300" : "text-slate-400"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-400" : "bg-slate-500"}`} />
          {online ? "ONLINE" : "OFFLINE"}
        </span>
      </span>
      <span className="mt-1.5 block truncate text-[9px] font-bold sm:text-[10px]">{node.name}</span>
      <span className="mt-1 block truncate text-[7px] text-slate-400 sm:text-[8px]">{node.owner} • {node.kind}</span>
      <span className="mt-1.5 block truncate font-mono text-[7px] sm:text-[8px]">
        PV {nodePower(state?.gen ?? 0)} • Load {nodePower(state?.use ?? 0)}
      </span>
      <span className="mt-1 block truncate text-[7px] text-emerald-300 sm:text-[8px]">
        Batt {state?.batteryPct ?? 0}%{match ? ` • Score ${match.score}` : ""}
      </span>
    </button>
  );
}

function NeighborhoodMap({
  day,
  stepIndex,
  profile,
  selectedNodeId,
  onSelectNode,
}: {
  day: DayResult;
  stepIndex: number;
  profile: UserProfile;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
}) {
  const matches = useMemo(() => scoreNeighborAgents(day, profile), [day, profile]);
  const matchById = useMemo(() => new Map(matches.map(match => [match.node.id, match])), [matches]);
  const currentStep = day.steps[Math.min(stepIndex, LAST_STEP)];
  const selectedNode = day.nodes.find(node => node.id === selectedNodeId) ?? day.nodes[0];
  const selectedMatch = matchById.get(selectedNode.id);
  const topMatches = matches.slice(0, 3);

  return (
    <section className="solis-card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-5" style={{ borderColor: "var(--solis-border)" }}>
        <div>
          <p className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.16em] text-cyan-500"><MapPin className="h-3.5 w-3.5" /> Online neighborhood market</p>
          <h3 className="mt-1 text-sm font-bold">Compare neighboring house agents</h3>
          <p className="mt-1 text-[10px] solis-muted">Agent compatibility scores update from your profile and simulated trade matches.</p>
        </div>
        <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-[8px] font-bold text-amber-600">SIMULATED PEERS • NO LIVE TRADES</span>
      </div>
      <div className="grid gap-4 p-3 sm:p-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(220px,.5fr)]">
        <div className="relative min-h-[440px] overflow-hidden rounded-2xl border border-white/10 bg-[#111315] sm:min-h-[470px]">
          <svg viewBox="0 0 1000 500" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            {MAP_SPOKES.map(([x1, y1, x2, y2], index) => (
              <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#059669" strokeWidth="5" strokeDasharray="12 16" opacity=".65" />
            ))}
          </svg>
          <div className="relative grid min-h-[440px] grid-cols-3 grid-rows-3 gap-1.5 p-2 sm:min-h-[470px] sm:gap-3 sm:p-4">
            {day.nodes.map(node => {
              const position = MAP_POSITIONS[node.id];
              if (!position) return null;
              return (
                <div key={node.id} style={{ gridColumn: position.column, gridRow: position.row }} className="z-10 flex min-w-0 items-center">
                  <NetworkNodeCard
                    node={node}
                    step={currentStep}
                    match={matchById.get(node.id)}
                    selected={selectedNodeId === node.id}
                    onSelect={() => onSelectNode(node.id)}
                  />
                </div>
              );
            })}
            <div style={{ gridColumn: 2, gridRow: 2 }} className="z-10 flex items-center justify-center">
              <div className="grid aspect-square w-full max-w-[108px] place-items-center rounded-full border-[3px] border-orange-500 bg-slate-950/95 text-center text-white shadow-[0_0_30px_rgba(249,115,22,.18)] sm:max-w-[132px]">
                <div>
                  <p className="text-[8px] font-black sm:text-[9px]">TRANSFORMER</p>
                  <p className="mt-0.5 font-mono text-sm font-black text-orange-400 sm:text-xl">{currentStep.transformerPct.toFixed(1)}%</p>
                  <p className="text-[7px] text-slate-400 sm:text-[8px]">CAP {ECON.TRANSFORMER_CAP_PCT}%</p>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-white/10 bg-slate-950/90 px-2.5 py-1.5 text-[8px] text-slate-300">
            <span className="text-emerald-300">● ONLINE</span>
            <span className="text-cyan-300">● PEER AGENT</span>
            <span className="text-orange-300">● YOUR HOUSE</span>
            <span className="font-mono">{currentStep.time}</span>
          </div>
        </div>

        <aside className="space-y-3">
          <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
            <p className="text-[9px] font-bold uppercase tracking-wider solis-muted">Selected node</p>
            <p className="mt-1 text-sm font-bold">{selectedNode.name}</p>
            {selectedMatch ? (
              <>
                <p className="mt-1 text-[10px] font-semibold text-cyan-500">{selectedMatch.score}/100 match score • {selectedMatch.likelyRole}</p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[9px]">
                  <p className="rounded-lg border p-2" style={{ borderColor: "var(--solis-border)" }}>Offer rate <b className="block font-mono">Rs {selectedMatch.offerPricePkr}/kWh</b></p>
                  <p className="rounded-lg border p-2" style={{ borderColor: "var(--solis-border)" }}>Matched <b className="block font-mono">{selectedMatch.matchedKwh.toFixed(1)} kWh</b></p>
                  <p className="rounded-lg border p-2" style={{ borderColor: "var(--solis-border)" }}>Availability <b className="block font-mono">{selectedMatch.onlinePct.toFixed(0)}%</b></p>
                  <p className="rounded-lg border p-2" style={{ borderColor: "var(--solis-border)" }}>Potential fit <b className="block font-mono">{selectedMatch.expectedKwh.toFixed(1)} kWh</b></p>
                </div>
              </>
            ) : (
              <p className="mt-1 text-[10px] solis-muted">Your house is the market’s starting node. Select a peer to inspect its offer fit.</p>
            )}
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
            <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider solis-muted"><Sparkles className="h-3 w-3 text-orange-500" /> Best-fit agents</p>
            <div className="mt-2 space-y-2">
              {topMatches.map((match, index) => (
                <button
                  type="button"
                  key={match.node.id}
                  onClick={() => onSelectNode(match.node.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition hover:border-orange-500/50"
                  style={{ borderColor: "var(--solis-border)" }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[10px] font-semibold">{index + 1}. {match.node.name}</span>
                    <span className="block text-[8px] solis-muted">Rs {match.offerPricePkr}/kWh • {match.matchedKwh.toFixed(1)} kWh matched</span>
                  </span>
                  <span className="shrink-0 font-mono text-sm font-black text-emerald-500">{match.score}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[8px] leading-4 solis-muted">Score combines availability, energy-profile fit, estimated bill value, and simulated matches. Peer data is illustrative—not a live offer.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function OfflineMeterFlow({ profile, cloudy }: { profile: UserProfile; cloudy: boolean }) {
  return (
    <section className="solis-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-500/10 text-slate-500"><House className="h-5 w-5" /></span>
        <div>
          <h3 className="text-sm font-bold">Offline mode • normal net-metering</h3>
          <p className="mt-1 text-[10px] leading-5 solis-muted">The neighborhood market is disconnected. Solar serves your home and battery first; remaining energy exports at Rs {ECON.EXPORT_PKR}/kWh and shortages import at the WAPDA time-of-use tariff.</p>
        </div>
      </div>
      <div className="mt-4 grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
        <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
          <p className="text-[9px] font-bold text-orange-500">YOUR HOUSE</p>
          <p className="mt-1 text-xs font-bold">{profile.name}</p>
          <p className="mt-1 font-mono text-[9px] solis-muted">{profile.systemKw} kW solar • {profile.batteryKwh} kWh battery</p>
        </div>
        <ArrowLeftRight className="mx-auto h-4 w-4 text-slate-400" />
        <div className="rounded-xl border p-3 text-center" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
          <p className="text-[9px] font-bold text-slate-500">SMART METER</p>
          <p className="mt-1 text-[10px]">{cloudy ? "Cloudy solar forecast" : "Typical solar forecast"}</p>
        </div>
        <ArrowLeftRight className="mx-auto h-4 w-4 text-slate-400" />
        <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
          <p className="text-[9px] font-bold text-cyan-500">WAPDA GRID</p>
          <p className="mt-1 font-mono text-[9px]">Import Rs {ECON.OFFPEAK_TARIFF_PKR}–{ECON.PEAK_TARIFF_PKR}/kWh</p>
          <p className="mt-1 font-mono text-[9px]">Export Rs {ECON.EXPORT_PKR}/kWh</p>
        </div>
      </div>
    </section>
  );
}

export default function TryItYourselfPage({
  notify,
  digitalTwinProfile,
  onDigitalTwinProfileChange,
  pauseRequested = false,
  houseName,
  guardrails,
}: Props) {
  const [profile, setProfile] = useState<UserProfile>(() => ({
    ...DEMO_PROFILE,
    name: houseName || DEMO_PROFILE.name,
  }));
  const [mode, setMode] = useState<SimulationMode | null>(null);
  const [cloudy, setCloudy] = useState(false);
  const [inputSource, setInputSource] = useState("Demo values");
  const [billGuardrailDefaults, setBillGuardrailDefaults] = useState<GuardrailValues | null>(null);
  const [guardrailOverrides, setGuardrailOverrides] = useState<Partial<GuardrailValues>>({});
  const [billLoading, setBillLoading] = useState(false);
  const [missingSolarFields, setMissingSolarFields] = useState<{ systemKw: boolean; dailyProductionKwh: boolean } | null>(null);
  const [hasRun, setHasRun] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [horizon, setHorizon] = useState<Horizon>("24h");
  const [showAllTrades, setShowAllTrades] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState(USER_ID);
  const fileInput = useRef<HTMLInputElement>(null);
  const appliedProfileRef = useRef<string | null>(null);

  const syncedMinBattery = guardrails?.minBatteryGuardrail ?? 30;
  const syncedMaxBuy = guardrails?.maxBuyPricePkr ?? 45;
  const syncedDonation = guardrails?.masjidDonationKwh ?? 1;
  const minBatteryPct = guardrailOverrides.minBatteryPct ?? billGuardrailDefaults?.minBatteryPct ?? syncedMinBattery;
  const maxBuyPricePkr = guardrailOverrides.maxBuyPricePkr ?? billGuardrailDefaults?.maxBuyPricePkr ?? syncedMaxBuy;
  const masjidDonationKwh = guardrailOverrides.masjidDonationKwh ?? billGuardrailDefaults?.masjidDonationKwh ?? syncedDonation;
  const guardrailCustomized = Object.keys(guardrailOverrides).length > 0;
  const simulationProfile = useMemo<UserProfile>(() => ({
    ...profile,
    minBatteryPct,
    maxBuyPricePkr,
    masjidDonationKwh,
  }), [profile, minBatteryPct, maxBuyPricePkr, masjidDonationKwh]);
  const scenario = useMemo(() => ({
    cloudy,
    hallucination: false,
    userOffline: mode === "offline",
    marketOffline: mode === "offline",
    safeMode: false,
  }), [cloudy, mode]);
  const previewDay = useMemo(() => simulateDay(simulationProfile, scenario), [simulationProfile, scenario]);
  const comparison = useMemo(
    () => hasRun && mode ? simulateComparison(simulationProfile, mode, cloudy) : null,
    [hasRun, simulationProfile, mode, cloudy]
  );
  const displayedDay = comparison?.daily.dayResults[0] ?? previewDay;
  const simulationComplete = hasRun && cursor >= LAST_STEP && comparison !== null;
  const selectedWindow = comparison
    ? horizon === "24h" ? comparison.daily : comparison.weekly
    : null;
  const tradeValues = selectedWindow ? summarizeTradeValue(selectedWindow) : null;

  useEffect(() => {
    if (!digitalTwinProfile || appliedProfileRef.current === digitalTwinProfile.updated_at) return;
    appliedProfileRef.current = digitalTwinProfile.updated_at;
    setProfile(current => ({
      ...current,
      systemKw: digitalTwinProfile.system_kw,
      dailyProductionKwh: digitalTwinProfile.daily_production_kwh,
      dailyConsumptionKwh: digitalTwinProfile.daily_consumption_kwh,
      source: "bill",
    }));
    const missingSystem = !(digitalTwinProfile.system_kw > 0);
    const missingYield = !(digitalTwinProfile.daily_production_kwh > 0);
    setMissingSolarFields(
      missingSystem || missingYield
        ? { systemKw: missingSystem, dailyProductionKwh: missingYield }
        : null
    );
    setInputSource(`Bill estimate • ${digitalTwinProfile.utility_provider}`);
    setHasRun(false);
    setPlaying(false);
    setCursor(0);
  }, [digitalTwinProfile]);

  useEffect(() => {
    if (!playing || pauseRequested) return;
    const timer = window.setTimeout(() => {
      const nextCursor = Math.min(LAST_STEP, cursor + 1);
      setCursor(nextCursor);
      if (nextCursor >= LAST_STEP) setPlaying(false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [playing, pauseRequested, cursor]);

  const clearSimulation = () => {
    setHasRun(false);
    setPlaying(false);
    setCursor(0);
    setHorizon("24h");
    setShowAllTrades(false);
  };

  const updateProfileNumber = (field: NumericProfileField, value: string) => {
    const parsed = boundedNumber(value, FIELD_MAX[field]);
    setProfile(current => ({ ...current, [field]: parsed, source: "manual" }));
    if ((field === "systemKw" || field === "dailyProductionKwh") && parsed > 0) {
      setMissingSolarFields(current => {
        if (!current) return null;
        const next = { ...current, [field]: false };
        return next.systemKw || next.dailyProductionKwh ? next : null;
      });
    }
    setInputSource("Your values");
    clearSimulation();
  };

  const updateGuardrail = (field: keyof GuardrailValues, value: number) => {
    setGuardrailOverrides(current => ({ ...current, [field]: value }));
    clearSimulation();
  };

  const selectMode = (nextMode: SimulationMode) => {
    setMode(nextMode);
    setSelectedNodeId(USER_ID);
    clearSimulation();
  };

  const useDemoValues = () => {
    setProfile({ ...DEMO_PROFILE, name: houseName || DEMO_PROFILE.name });
    setInputSource("Demo values");
    setBillGuardrailDefaults(null);
    setGuardrailOverrides({});
    setMissingSolarFields(null);
    setCloudy(false);
    clearSimulation();
    notify("Demo household values loaded");
  };

  const importBill = async (file?: File, sampleId?: "pesco_1" | "lesco_1") => {
    setBillLoading(true);
    try {
      const bill = await scanBill({ file, sampleId });
      onDigitalTwinProfileChange?.(bill.digital_twin_profile);
      const sysKw = bill.digital_twin_profile.system_kw;
      const dailyYield = bill.digital_twin_profile.daily_production_kwh;
      setProfile(current => ({
        ...current,
        systemKw: sysKw,
        dailyProductionKwh: dailyYield,
        dailyConsumptionKwh: bill.digital_twin_profile.daily_consumption_kwh,
        source: "bill",
      }));
      setBillGuardrailDefaults({
        minBatteryPct: bill.recommended_guardrails.min_battery_guardrail,
        maxBuyPricePkr: bill.recommended_guardrails.max_buy_price_pkr,
        masjidDonationKwh,
      });
      setGuardrailOverrides({});
      setInputSource(`Bill estimate • ${bill.digital_twin_profile.utility_provider}`);
      clearSimulation();

      const missingSystem = !(sysKw > 0);
      const missingYield = !(dailyYield > 0);
      if (missingSystem || missingYield) {
        setMissingSolarFields({ systemKw: missingSystem, dailyProductionKwh: missingYield });
        notify(
          "This bill did not include your solar system size or expected daily yield. Please enter them manually below.",
          "error"
        );
      } else {
        setMissingSolarFields(null);
        notify("Bill-based energy profile loaded into this simulation");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Bill scan failed", "error");
    } finally {
      setBillLoading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const startSimulation = () => {
    if (!mode || billLoading) return;
    if (missingSolarFields && (missingSolarFields.systemKw || missingSolarFields.dailyProductionKwh)) {
      notify(
        "Please enter your Solar system size and Expected daily solar yield (or click Keep 0 if non-solar) before running.",
        "error"
      );
      return;
    }
    setHasRun(true);
    setHorizon("24h");
    setShowAllTrades(false);
    setCursor(0);
    setPlaying(true);
  };

  const currentStep = displayedDay.steps[Math.min(cursor, LAST_STEP)];
  const currentUserStep = currentStep.nodes[USER_ID];
  const metricsToCursor = useMemo(() => {
    const totals = { yieldKwh: 0, consumptionKwh: 0, chargeKwh: 0, dischargeKwh: 0, importKwh: 0, exportKwh: 0 };
    for (const step of displayedDay.steps.slice(0, cursor + 1)) {
      const node = step.nodes[USER_ID];
      if (!node) continue;
      totals.yieldKwh += node.gen;
      totals.consumptionKwh += node.use;
      totals.chargeKwh += node.charged;
      totals.dischargeKwh += node.discharged;
      totals.importKwh += node.imported + node.bought;
      totals.exportKwh += node.exported + node.sold;
    }
    return totals;
  }, [displayedDay, cursor]);
  const simulationMetricCards = [
    {
      label: "Daily Yield",
      value: `${metricsToCursor.yieldKwh.toFixed(2)} kWh`,
      sub: `Live PV ${(currentUserStep.gen / ECON.STEP_HOURS).toFixed(2)} kW`,
      icon: Sun,
      accent: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    },
    {
      label: "Consumption",
      value: `${metricsToCursor.consumptionKwh.toFixed(2)} kWh`,
      sub: `Home load ${(currentUserStep.use / ECON.STEP_HOURS).toFixed(2)} kW`,
      icon: Zap,
      accent: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
    },
    {
      label: "Charge",
      value: `${metricsToCursor.chargeKwh.toFixed(2)} kWh`,
      sub: `Battery ${currentUserStep.batteryPct}% • +${(currentUserStep.charged / ECON.STEP_HOURS).toFixed(2)} kW`,
      icon: BatteryCharging,
      accent: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    },
    {
      label: "Discharge",
      value: `${metricsToCursor.dischargeKwh.toFixed(2)} kWh`,
      sub: `Out ${(currentUserStep.discharged / ECON.STEP_HOURS).toFixed(2)} kW • SOC ${currentUserStep.batteryPct}%`,
      icon: BatteryLow,
      accent: "border-violet-500/30 bg-violet-500/10 text-violet-400",
    },
    {
      label: "Import",
      value: `${metricsToCursor.importKwh.toFixed(2)} kWh`,
      sub: `Grid / P2P in ${((currentUserStep.imported + currentUserStep.bought) / ECON.STEP_HOURS).toFixed(2)} kW`,
      icon: ArrowDownLeft,
      accent: "border-rose-500/30 bg-rose-500/10 text-rose-400",
    },
    {
      label: "Export",
      value: `${metricsToCursor.exportKwh.toFixed(2)} kWh`,
      sub: `P2P / Grid out ${((currentUserStep.exported + currentUserStep.sold) / ECON.STEP_HOURS).toFixed(2)} kW`,
      icon: ArrowUpRight,
      accent: "border-teal-500/30 bg-teal-500/10 text-teal-400",
    },
  ];
  const totalPeriodValue = tradeValues?.periods.reduce((sum, period) => sum + period.savingsPkr, 0) ?? 0;
  const maximumPeriodValue = Math.max(1, ...(tradeValues?.periods.map(period => Math.abs(period.savingsPkr)) ?? []));
  const tradeRows = selectedWindow
    ? selectedWindow.dayResults.flatMap(day => day.steps.flatMap(step => step.trades
      .filter(trade => trade.seller === USER_ID || trade.buyer === USER_ID)
      .map(trade => {
        const sellerName = day.nodes.find(node => node.id === trade.seller)?.name ?? trade.seller;
        const buyerName = day.nodes.find(node => node.id === trade.buyer)?.name ?? trade.buyer;
        const sold = trade.seller === USER_ID;
        const buyerPaidPkr = Math.round(trade.kwh * trade.price * 10000) / 10000;
        const societyFeePkr = Math.round(trade.kwh * trade.societyFee * 10000) / 10000;
        const platformFeePkr = Math.round(trade.kwh * trade.platformFee * 10000) / 10000;
        return {
          time: step.time,
          sellerName,
          buyerName,
          direction: sold ? "SOLD" : "BOUGHT",
          kwh: trade.kwh,
          price: trade.price,
          buyerPaidPkr,
          sellerReceivedPkr: Math.round((buyerPaidPkr - societyFeePkr - platformFeePkr) * 10000) / 10000,
          societyFeePkr,
          societyFeePerKwhPkr: trade.societyFee,
          platformFeePkr,
          platformFeePerKwhPkr: trade.platformFee,
        };
      })))
    : [];
  const visibleTradeRows = (showAllTrades ? tradeRows : tradeRows.slice(-20)).slice().reverse();
  const agentDecisions = selectedWindow
    ? selectedWindow.dayResults.flatMap(day => day.steps.flatMap(step => step.decisions
      .filter(decision => decision.nodeId === USER_ID || (decision.agent === "GUARDIAN" && decision.tone === "warn"))
      .map(decision => ({ ...decision }))))
      .slice(-8)
      .reverse()
    : [];

  return (
    <div className="space-y-4">
      <section className="solis-card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b p-5 sm:p-6" style={{ borderColor: "var(--solis-border)" }}>
          <div className="max-w-3xl">
            <p className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.18em] text-orange-500"><Activity className="h-3.5 w-3.5" /> Neighborhood energy twin</p>
            <h2 className="mt-2 text-xl font-black sm:text-2xl">Try it Yourself</h2>
            <p className="mt-2 text-xs leading-5 solis-muted">Choose how your home connects, enter its starting values, then compare a simulated 24-hour day with a 7-day projection.</p>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[9px] font-semibold text-amber-600">SIMULATION ONLY • NO LIVE SETTLEMENT</span>
        </div>
        <div className="p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-wider text-orange-500">Step 1</p>
              <h3 className="mt-1 text-sm font-bold">How should your house operate?</h3>
            </div>
            {mode && <span className="rounded-full border px-2.5 py-1 text-[9px] font-bold text-emerald-500" style={{ borderColor: "var(--solis-border)" }}>Mode selected: {mode === "online" ? "Online" : "Offline"}</span>}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <button
              type="button"
              onClick={() => selectMode("online")}
              aria-pressed={mode === "online"}
              className={`rounded-2xl border p-4 text-left transition hover:border-cyan-400/60 ${mode === "online" ? "border-cyan-400 bg-cyan-500/10 ring-1 ring-cyan-400/30" : ""}`}
              style={{ borderColor: mode === "online" ? undefined : "var(--solis-border)" }}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-bold"><Users className="h-4 w-4 text-cyan-500" /> Online neighborhood trading</span>
                {mode === "online" && <CheckCircle2 className="h-4 w-4 text-cyan-500" />}
              </span>
              <span className="mt-2 block text-[10px] leading-5 solis-muted">Connect your demo node to nearby agents, compare match scores and rates, share surplus, and buy local energy within your guardrails.</span>
            </button>
            <button
              type="button"
              onClick={() => selectMode("offline")}
              aria-pressed={mode === "offline"}
              className={`rounded-2xl border p-4 text-left transition hover:border-slate-400/70 ${mode === "offline" ? "border-slate-400 bg-slate-500/10 ring-1 ring-slate-400/30" : ""}`}
              style={{ borderColor: mode === "offline" ? undefined : "var(--solis-border)" }}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-bold"><Zap className="h-4 w-4 text-slate-500" /> Offline net-metering</span>
                {mode === "offline" && <CheckCircle2 className="h-4 w-4 text-slate-500" />}
              </span>
              <span className="mt-2 block text-[10px] leading-5 solis-muted">Keep the neighborhood market disconnected. Your solar, battery, WAPDA imports, and Rs {ECON.EXPORT_PKR}/kWh export credit follow a normal net-metering baseline.</span>
            </button>
          </div>
        </div>
      </section>

      {mode && (
        <>
          {mode === "online" ? (
            <NeighborhoodMap
              day={displayedDay}
              stepIndex={cursor}
              profile={simulationProfile}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          ) : (
            <OfflineMeterFlow profile={simulationProfile} cloudy={cloudy} />
          )}

          <section className="solis-card overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-5" style={{ borderColor: "var(--solis-border)" }}>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[.16em] text-orange-500">Step 2 • Household inputs</p>
                <h3 className="mt-1 text-sm font-bold">Set the starting values for {profile.name}</h3>
                <p className="mt-1 text-[10px] solis-muted">{inputSource} • Edit any estimate before running.</p>
              </div>
              <button type="button" onClick={useDemoValues} className="cursor-pointer rounded-lg border px-3 py-2 text-[9px] font-semibold transition hover:border-orange-500/50 hover:text-orange-500" style={{ borderColor: "var(--solis-border)" }}>Use demo values</button>
            </div>

            <div className="grid gap-4 p-4 sm:p-5">
              <label className="block max-w-xl">
                <span className="mb-1.5 block text-[10px] font-medium solis-muted">House name</span>
                <input
                  type="text"
                  maxLength={40}
                  value={profile.name}
                  onChange={event => {
                    setProfile(current => ({ ...current, name: event.target.value, source: "manual" }));
                    setInputSource("Your values");
                    clearSimulation();
                  }}
                  className="w-full rounded-xl border px-3 py-2.5 text-sm font-semibold outline-none focus:border-orange-500/60"
                  style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
                />
              </label>
              {missingSolarFields && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-[11px] leading-5 text-amber-200"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <p className="font-bold text-amber-300">Solar system size or expected yield not found on this bill</p>
                      <p className="mt-0.5 text-[10px] text-amber-200/85">
                        Please manually enter your{" "}
                        {missingSolarFields.systemKw && <b>Solar system size (kW)</b>}
                        {missingSolarFields.systemKw && missingSolarFields.dailyProductionKwh && " and "}
                        {missingSolarFields.dailyProductionKwh && <b>Expected daily solar yield (kWh/day)</b>}{" "}
                        in the highlighted field{missingSolarFields.systemKw && missingSolarFields.dailyProductionKwh ? "s" : ""} below so the simulation can run.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMissingSolarFields(null)}
                    className="cursor-pointer rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[10px] font-bold text-amber-200 transition hover:bg-amber-500/25"
                  >
                    Keep 0 (No Solar)
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <NumberField label="Solar system size" value={profile.systemKw} unit="kW" max={FIELD_MAX.systemKw} highlighted={Boolean(missingSolarFields?.systemKw)} onChange={value => updateProfileNumber("systemKw", value)} />
                <NumberField label="Expected daily solar yield" value={profile.dailyProductionKwh} unit="kWh/day" max={FIELD_MAX.dailyProductionKwh} highlighted={Boolean(missingSolarFields?.dailyProductionKwh)} onChange={value => updateProfileNumber("dailyProductionKwh", value)} />
                <NumberField label="Daily household consumption" value={profile.dailyConsumptionKwh} unit="kWh/day" max={FIELD_MAX.dailyConsumptionKwh} onChange={value => updateProfileNumber("dailyConsumptionKwh", value)} />
                <NumberField label="Battery storage capacity" value={profile.batteryKwh} unit="kWh" max={FIELD_MAX.batteryKwh} onChange={value => updateProfileNumber("batteryKwh", value)} />
                <NumberField label="Starting battery charge" value={profile.startingBatteryPct} unit="%" max={100} step={1} onChange={value => updateProfileNumber("startingBatteryPct", value)} />
                <NumberField label="Daily P2P import limit" value={profile.p2pImportLimitKwh} unit="kWh/day" max={FIELD_MAX.p2pImportLimitKwh} onChange={value => updateProfileNumber("p2pImportLimitKwh", value)} />
                <NumberField label="Daily P2P export limit" value={profile.p2pExportLimitKwh} unit="kWh/day" max={FIELD_MAX.p2pExportLimitKwh} onChange={value => updateProfileNumber("p2pExportLimitKwh", value)} />
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                  <input type="checkbox" checked={cloudy} onChange={event => { setCloudy(event.target.checked); clearSimulation(); }} className="h-4 w-4 accent-cyan-500" />
                  <span><span className="flex items-center gap-1.5 text-[10px] font-semibold"><Cloud className="h-3.5 w-3.5 text-cyan-500" /> Cloudy-day forecast</span><span className="mt-1 block text-[8px] solis-muted">Reduce daytime PV in the model</span></span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t pt-4" style={{ borderColor: "var(--solis-border)" }}>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*,.pdf"
                  className="sr-only"
                  onChange={event => { const file = event.target.files?.[0]; if (file) void importBill(file); }}
                />
                <button type="button" onClick={() => fileInput.current?.click()} disabled={billLoading} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-[9px] font-semibold transition hover:border-cyan-500/40 hover:text-cyan-500 disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>
                  <FileUp className="h-3.5 w-3.5" /> {billLoading ? "Scanning bill…" : "Upload electricity bill"}
                </button>
                <button type="button" onClick={() => void importBill(undefined, "pesco_1")} disabled={billLoading} className="cursor-pointer rounded-lg border px-3 py-2.5 text-[9px] font-semibold transition hover:text-orange-500 disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>Try PESCO sample</button>
                <button type="button" onClick={() => void importBill(undefined, "lesco_1")} disabled={billLoading} className="cursor-pointer rounded-lg border px-3 py-2.5 text-[9px] font-semibold transition hover:text-orange-500 disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>Try LESCO sample</button>
                <span className="text-[8px] solis-muted">Bill values stay editable and are used only for this simulation.</span>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-[10px] font-bold"><ShieldCheck className="h-3.5 w-3.5 text-violet-500" /> AI guardrails</p>
                    <p className="mt-1 text-[8px] solis-muted">{guardrailCustomized ? "Custom simulation values" : guardrails?.sourceLabel || "Synced from your household profile"}</p>
                  </div>
                  {guardrailCustomized && (
                    <button type="button" onClick={() => { setGuardrailOverrides({}); setBillGuardrailDefaults(null); clearSimulation(); }} className="cursor-pointer rounded-lg border px-2.5 py-1 text-[8px] font-semibold transition hover:text-violet-500" style={{ borderColor: "var(--solis-border)" }}>Reset to synced</button>
                  )}
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  <label className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                    <span className="flex items-center justify-between gap-2 text-[9px] font-semibold"><BatteryCharging className="h-3.5 w-3.5 text-violet-500" /> Minimum battery reserve <b>{minBatteryPct}%</b></span>
                    <input type="range" min={10} max={90} step={5} value={minBatteryPct} onChange={event => updateGuardrail("minBatteryPct", Number(event.target.value))} aria-label="Minimum battery reserve guardrail percentage" className="mt-3 w-full cursor-pointer accent-violet-500" />
                  </label>
                  <label className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                    <span className="flex items-center justify-between gap-2 text-[9px] font-semibold"><HandCoins className="h-3.5 w-3.5 text-cyan-500" /> Maximum buy price <b>Rs {maxBuyPricePkr}/kWh</b></span>
                    <input type="range" min={25} max={65} step={1} value={maxBuyPricePkr} onChange={event => updateGuardrail("maxBuyPricePkr", Number(event.target.value))} aria-label="Maximum buy price guardrail in PKR per kWh" className="mt-3 w-full cursor-pointer accent-cyan-500" />
                  </label>
                  <label className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                    <span className="flex items-center justify-between gap-2 text-[9px] font-semibold"><HeartHandshake className="h-3.5 w-3.5 text-amber-500" /> Masjid pledge <b>{masjidDonationKwh.toFixed(1)} kWh/day</b></span>
                    <input type="range" min={0} max={10} step={0.5} value={masjidDonationKwh} onChange={event => updateGuardrail("masjidDonationKwh", Number(event.target.value))} aria-label="Masjid charity donation pledge in kWh per day" className="mt-3 w-full cursor-pointer accent-amber-500" />
                  </label>
                </div>
              </div>
            </div>
          </section>

          <section className="solis-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5" style={{ borderColor: "var(--solis-border)" }}>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[.16em] text-orange-500">Step 3 • Run and compare</p>
                <h3 className="mt-1 text-sm font-bold">Simulate 24 hours and project one week</h3>
                <p className="mt-1 text-[9px] solis-muted">48 half-hour steps • peak tariff Rs {ECON.PEAK_TARIFF_PKR}/kWh • export credit Rs {ECON.EXPORT_PKR}/kWh</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {hasRun && (
                  <button type="button" onClick={() => { setCursor(0); setPlaying(false); setHorizon("24h"); setShowAllTrades(false); }} className="grid h-10 w-10 cursor-pointer place-items-center rounded-lg border solis-muted transition hover:text-orange-500" aria-label="Reset simulation" style={{ borderColor: "var(--solis-border)" }}>
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
                <button type="button" onClick={startSimulation} disabled={!mode || billLoading || playing} className="flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-[10px] font-bold text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50">
                  <Play className="h-3.5 w-3.5" /> {hasRun ? "Run again" : "Run my simulation"}
                </button>
              </div>
            </div>
            {hasRun && (
              <div className="space-y-4 p-4 sm:p-5">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6" aria-label="Simulation energy metrics">
                  {simulationMetricCards.map(({ label, value, sub, icon: Icon, accent }) => (
                    <article key={label} className={`rounded-xl border p-3.5 ${accent}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider">{label}</span>
                        <Icon className="h-4 w-4 shrink-0" />
                      </div>
                      <p className="mt-2 font-mono text-lg font-black text-[var(--solis-text)]">{value}</p>
                      <p className="mt-1 text-[10px] solis-muted">{sub}</p>
                    </article>
                  ))}
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-wider solis-muted">Simulated local time</p>
                    <p className="mt-1 font-mono text-3xl font-black">{currentStep.time}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!simulationComplete && (
                      <>
                        <span className="text-[9px] solis-muted">{cursor + 1} / {ECON.STEPS} steps</span>
                        <button type="button" onClick={() => playing ? setPlaying(false) : setPlaying(true)} disabled={pauseRequested} className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-[9px] font-semibold disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>
                          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          {pauseRequested ? "Paused for guided flow" : playing ? "Pause" : "Resume"}
                        </button>
                        <button type="button" onClick={() => { setCursor(LAST_STEP); setPlaying(false); }} className="cursor-pointer rounded-lg border px-3 py-2 text-[9px] font-semibold" style={{ borderColor: "var(--solis-border)" }}>Skip to results</button>
                      </>
                    )}
                    {simulationComplete && <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1.5 text-[9px] font-bold text-emerald-500"><CheckCircle2 className="h-3.5 w-3.5" /> 24-hour run complete</span>}
                  </div>
                </div>
                <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--solis-border)" }}>
                  <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-orange-400 to-emerald-400 transition-[width] duration-150" style={{ width: `${((cursor + 1) / ECON.STEPS) * 100}%` }} />
                </div>

                {simulationComplete && comparison && selectedWindow && tradeValues && (
                  <div className="space-y-4 border-t pt-4" style={{ borderColor: "var(--solis-border)" }}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-500">Step 4 • Results</p>
                        <h4 className="mt-1 text-base font-black">{horizon === "24h" ? "Your 24-hour result" : "Your 7-day projection"}</h4>
                      </div>
                      <div className="inline-flex rounded-xl border p-1" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                        <button type="button" aria-pressed={horizon === "24h"} onClick={() => { setHorizon("24h"); setShowAllTrades(false); }} className={`cursor-pointer rounded-lg px-3 py-2 text-[9px] font-bold ${horizon === "24h" ? "bg-orange-500 text-white" : "solis-muted"}`}>24 hours</button>
                        <button type="button" aria-pressed={horizon === "7d"} onClick={() => { setHorizon("7d"); setShowAllTrades(false); }} className={`cursor-pointer rounded-lg px-3 py-2 text-[9px] font-bold ${horizon === "7d" ? "bg-orange-500 text-white" : "solis-muted"}`}>7 days</button>
                      </div>
                    </div>

                    <div className="grid gap-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,.75fr)]">
                      <div className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-[var(--solis-panel)] to-cyan-500/10 p-4 sm:p-5">
                        <Sparkles className="absolute right-4 top-4 h-6 w-6 text-emerald-400/60" />
                        <p className="text-[9px] font-bold uppercase tracking-[.16em] text-emerald-500">{mode === "online" ? "Online vs normal net-metering" : "Offline net-metering baseline"}</p>
                        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <p className="font-mono text-3xl font-black text-emerald-500">{pkr(selectedWindow.savingsPkr)}</p>
                          <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-400">
                            ≈ {pkr(comparison.daily.savingsPkr * 30)}/month
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] solis-muted">
                          {horizon === "24h"
                            ? `Net value saved in the modeled day • Est. ${pkr(comparison.daily.savingsPkr * 30)} across a 30-day month`
                            : `Projected net value saved over 7 typical days • Est. ${pkr(comparison.daily.savingsPkr * 30)} across a 30-day month`}
                        </p>
                        <div className="mt-4 grid grid-cols-2 gap-2 text-[9px]">
                          <p className="rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)" }}>
                            Net-metering position
                            <b className="mt-1 block font-mono text-xs">{pkr(selectedWindow.totals.baselineNet, true)}</b>
                            <span className="mt-0.5 block font-mono text-[9px] solis-muted">≈ {pkr(comparison.daily.totals.baselineNet * 30, true)} / month</span>
                          </p>
                          <p className="rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)" }}>
                            Echo-GRID position
                            <b className="mt-1 block font-mono text-xs">{pkr(selectedWindow.totals.actualNet, true)}</b>
                            <span className="mt-0.5 block font-mono text-[9px] text-emerald-400/90">≈ {pkr(comparison.daily.totals.actualNet * 30, true)} / month</span>
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Metric label="Local P2P energy" value={`${tradeValues.p2pKwh.toFixed(1)} kWh`} icon={<ArrowLeftRight className="h-3.5 w-3.5" />} />
                        <Metric label="Trades involving your home" value={`${selectedWindow.totals.tradeCount}`} icon={<Zap className="h-3.5 w-3.5" />} />
                        <Metric label="Solar used at home" value={`${selectedWindow.totals.selfConsumed.toFixed(1)} kWh`} icon={<Sun className="h-3.5 w-3.5" />} />
                        <Metric label="Masjid contribution" value={`${selectedWindow.totals.donated.toFixed(1)} kWh`} icon={<HeartHandshake className="h-3.5 w-3.5" />} />
                      </div>
                    </div>

                    {selectedWindow.fallbackApplied && (
                      <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[10px] leading-5 text-amber-700">
                        The modeled online result was worse than its net-metering comparison. The household agent was automatically placed in safe mode; the displayed result uses the baseline instead.
                      </div>
                    )}
                    {mode === "offline" && (
                      <div className="rounded-xl border p-3 text-[10px] leading-5 solis-muted" style={{ borderColor: "var(--solis-border)" }}>
                        Offline mode keeps normal net-metering active and makes no neighborhood trades. Switch to Online to model peer offers and compare agent matches.
                      </div>
                    )}

                    <div className="grid gap-3 xl:grid-cols-2">
                      <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                        <div className="flex items-center gap-2"><Activity className="h-4 w-4 text-orange-500" /><h5 className="text-[11px] font-bold">Where the value comes from</h5></div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <ValueCard label="Higher-value local sales" value={pkr(tradeValues.salePremiumPkr)} detail={`${selectedWindow.totals.soldP2P.toFixed(1)} kWh sold above the Rs ${ECON.EXPORT_PKR} export credit`} />
                          <ValueCard label="Avoided grid purchase cost" value={pkr(tradeValues.avoidedGridCostPkr)} detail={`${selectedWindow.totals.boughtP2P.toFixed(1)} kWh bought locally below the time-of-use tariff`} />
                          <ValueCard label="Evening peak value" value={pkr(tradeValues.peakValuePkr)} detail="Included in total savings above; not counted twice" />
                          <ValueCard label="Grid fallback" value={`${selectedWindow.totals.importedGrid.toFixed(1)} in • ${selectedWindow.totals.exportedGrid.toFixed(1)} out`} detail="Remaining energy uses WAPDA import/export rates" />
                        </div>
                      </section>
                      <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                        <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-cyan-500" /><h5 className="text-[11px] font-bold">Value by time of day</h5></div>
                        <div className="mt-3 space-y-2.5">
                          {tradeValues.periods.map(period => (
                            <div key={period.id} className="grid grid-cols-[78px_1fr_auto] items-center gap-2">
                              <span className="text-[8px] font-semibold">{period.label}<span className="block font-normal solis-muted">{period.hours}</span></span>
                              <div className="h-2 overflow-hidden rounded-full" style={{ background: "var(--solis-border)" }}>
                                <div className={`h-full rounded-full ${period.savingsPkr < 0 ? "bg-rose-400" : "bg-gradient-to-r from-cyan-400 to-emerald-400"}`} style={{ width: `${Math.max(2, Math.abs(period.savingsPkr) / maximumPeriodValue * 100)}%` }} />
                              </div>
                              <span className="text-right font-mono text-[9px] font-bold">{pkr(period.savingsPkr)}</span>
                            </div>
                          ))}
                        </div>
                        <p className="mt-3 text-[8px] leading-4 solis-muted">Time-band values sum to {pkr(totalPeriodValue)}. Peak-hour value is a subset of local trade value.</p>
                      </section>
                    </div>

                    <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h5 className="text-[11px] font-bold">Neighborhood and grid impact</h5>
                          <p className="mt-1 text-[8px] solis-muted">{horizon === "24h" ? "Modeled day" : "Seven-day projection"} • simulated community, not metered totals</p>
                        </div>
                        <span className="rounded-full border px-2 py-1 text-[8px] font-bold text-emerald-500" style={{ borderColor: "var(--solis-border)" }}>Transformer peak {selectedWindow.society.peakTransformerPct.toFixed(1)}%</span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <Metric label="Community energy traded" value={`${selectedWindow.society.tradedKwh.toFixed(1)} kWh`} icon={<ArrowLeftRight className="h-3.5 w-3.5" />} />
                        <Metric label="Society transit revenue" value={`Rs ${selectedWindow.society.societyRevenue.toFixed(4)}`} icon={<HandCoins className="h-3.5 w-3.5" />} />
                        <Metric label="Platform revenue" value={`Rs ${selectedWindow.society.platformRevenue.toFixed(4)}`} icon={<Sparkles className="h-3.5 w-3.5" />} />
                        <Metric label="Estimated CO₂ avoided" value={`${selectedWindow.society.co2Kg.toFixed(1)} kg`} icon={<Cloud className="h-3.5 w-3.5" />} />
                      </div>
                    </section>
                    <div className="grid gap-3 xl:grid-cols-2">
                      <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <h5 className="text-[11px] font-bold">Your settled trade ledger</h5>
                            <p className="mt-1 text-[8px] solis-muted">
                              Simulated trades • {showAllTrades || tradeRows.length <= 20 ? `${tradeRows.length} shown` : `newest 20 of ${tradeRows.length}`}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {tradeRows.length > 20 && (
                              <button type="button" onClick={() => setShowAllTrades(current => !current)} className="cursor-pointer rounded-lg border px-2 py-1 text-[8px] font-semibold hover:text-orange-500" style={{ borderColor: "var(--solis-border)" }}>
                                {showAllTrades ? "Show fewer" : `Show all ${tradeRows.length}`}
                              </button>
                            )}
                            <ArrowLeftRight className="h-4 w-4 text-orange-500" />
                          </div>
                        </div>
                        {tradeRows.length ? (
                          <div className="mt-3 max-h-64 min-w-0 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
                            {visibleTradeRows.map((trade, index) => (
                              <article key={`${trade.time}-${trade.sellerName}-${trade.buyerName}-${index}`} className="min-w-0 rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
                                <div className="flex min-w-0 items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-[8px] font-bold uppercase tracking-wide solis-muted">{trade.time} • {trade.direction === "SOLD" ? "You sold" : "You bought"}</p>
                                    <p className="mt-1 break-words text-[9px] font-semibold">{trade.sellerName} <span className="text-orange-500">→</span> {trade.buyerName}</p>
                                  </div>
                                  <ArrowLeftRight className="mt-1 h-3.5 w-3.5 shrink-0 text-orange-500" />
                                </div>
                                <dl className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                                  {[
                                    { label: "Energy", value: `${trade.kwh.toFixed(4)} kWh` },
                                    { label: "Price", value: `Rs ${trade.price.toFixed(2)}/kWh` },
                                    { label: "Buyer pays", value: `Rs ${trade.buyerPaidPkr.toFixed(4)}` },
                                    { label: "Seller receives", value: `Rs ${trade.sellerReceivedPkr.toFixed(4)}` },
                                    { label: "Society receives", value: `Rs ${trade.societyFeePkr.toFixed(4)} • Rs ${trade.societyFeePerKwhPkr.toFixed(2)}/kWh` },
                                    { label: "Echo-Grid fee", value: `Rs ${trade.platformFeePkr.toFixed(4)} • Rs ${trade.platformFeePerKwhPkr.toFixed(2)}/kWh` },
                                  ].map(item => (
                                    <div key={item.label} className={`min-w-0 rounded-md p-1.5 ${item.label === "Society receives" ? "bg-cyan-500/10" : "bg-white/[.03]"}`}>
                                      <dt className="text-[7px] solis-muted">{item.label}</dt>
                                      <dd className={`mt-0.5 break-words font-mono text-[8px] font-bold ${item.label === "Society receives" ? "text-cyan-500" : ""}`}>{item.value}</dd>
                                    </div>
                                  ))}
                                </dl>
                                <p className="mt-1.5 text-[7px] solis-muted">Buyer total is split between seller proceeds, the Society transit fee, and Echo-Grid.</p>
                              </article>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-3 rounded-lg border border-dashed p-3 text-center text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>No local trades were settled in this window.</p>
                        )}
                      </section>
                      <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                        <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-orange-500" /><h5 className="text-[11px] font-bold">Agent reasoning highlights</h5></div>
                        {agentDecisions.length ? (
                          <ol className="mt-3 space-y-2">
                            {agentDecisions.map((decision, index) => (
                              <li key={`${decision.time}-${decision.agent}-${index}`} className="rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)" }}>
                                <p className="flex items-center justify-between gap-2 text-[8px] font-bold"><span>{decision.agent}</span><span className="font-mono solis-muted">{decision.time}</span></p>
                                <p className="mt-1 text-[9px] leading-4 solis-muted">{decision.message}</p>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p className="mt-3 text-[9px] solis-muted">No agent actions were needed for this profile.</p>
                        )}
                      </section>
                    </div>
                    <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                      <p className="text-[10px] font-bold">How the model works</p>
                      <p className="mt-1 text-[8px] leading-5 solis-muted">Energy is simulated in 48 half-hour steps. Solar first serves the home and battery; the online market then matches compatible neighbors within buy, export, battery, and transformer guardrails. Unmatched energy uses WAPDA rates. Seller income includes the Rs {ECON.SOCIETY_FEE_PKR} society and Rs {ECON.PLATFORM_FEE_PKR} platform fees. The weekly view repeats this representative day seven times; it is an estimate, not live metering.</p>
                    </section>
                    <p className="text-[8px] leading-4 solis-muted">The 7-day view repeats the same representative daily profile and selected weather condition. Tariffs, neighbor availability, and scores are modeled assumptions—not a guaranteed bill, real agent offer, or utility settlement.</p>
                  </div>
                )}
              </div>
            )}
            {!hasRun && (
              <div className="flex flex-wrap items-center gap-2 p-4 text-[9px] solis-muted sm:p-5">
                <Sparkles className="h-4 w-4 text-orange-500" />
                <span>Select Online or Offline, review your inputs, then run the simulation. The results compare your modeled energy flows against the same profile under net-metering.</span>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
      <p className="flex items-center gap-1.5 text-[8px] solis-muted">{icon}{label}</p>
      <p className="mt-1 font-mono text-sm font-bold">{value}</p>
    </div>
  );
}

function ValueCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
      <p className="text-[8px] solis-muted">{label}</p>
      <p className="mt-1 font-mono text-sm font-bold">{value}</p>
      <p className="mt-1 text-[8px] leading-4 solis-muted">{detail}</p>
    </div>
  );
}
