"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, BatteryCharging, CheckCircle2, Coins, FileUp, HeartHandshake, HelpCircle, Pause, Play, RotateCcw, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { scanBill } from "@/lib/api";
import type { DigitalTwinProfile } from "@/types/grid";
import { simulateDay, simulationSummary } from "@/lib/daySimulation";

export interface HouseholdGuardrails {
  minBatteryGuardrail: number;
  maxBuyPricePkr: number;
  masjidDonationKwh: number;
  sourceLabel?: string;
}

interface GuardrailValues {
  minBatteryGuardrailPct: number;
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

const DEMO_VALUES = { systemKw: 8, dailyProductionKwh: 32, dailyConsumptionKwh: 18 };

function money(value: number): string {
  return `Rs. ${Math.round(value).toLocaleString("en-PK")}`;
}

function clockTime(step: number): string {
  const minutes = (6 * 60 + step * 30) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export default function DaySimulationPanel({
  notify,
  digitalTwinProfile,
  onDigitalTwinProfileChange,
  pauseRequested = false,
  houseName,
  guardrails,
}: Props) {
  const [inputs, setInputs] = useState(DEMO_VALUES);
  const [inputSource, setInputSource] = useState("Demo values");
  const [billGuardrailDefaults, setBillGuardrailDefaults] = useState<GuardrailValues | null>(null);
  const [guardrailOverrides, setGuardrailOverrides] = useState<Partial<GuardrailValues>>({});
  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(false);
  const [billLoading, setBillLoading] = useState(false);
  const [missingSolarNotice, setMissingSolarNotice] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const appliedProfileRef = useRef<string | null>(null);

  const syncedMinBatt = guardrails?.minBatteryGuardrail ?? 30;
  const syncedMaxBuy = guardrails?.maxBuyPricePkr ?? 45;
  const syncedCharity = guardrails?.masjidDonationKwh ?? 0;
  const minBatteryGuardrailPct =
    guardrailOverrides.minBatteryGuardrailPct ??
    billGuardrailDefaults?.minBatteryGuardrailPct ??
    syncedMinBatt;
  const maxBuyPricePkr =
    guardrailOverrides.maxBuyPricePkr ?? billGuardrailDefaults?.maxBuyPricePkr ?? syncedMaxBuy;
  const masjidDonationKwh =
    guardrailOverrides.masjidDonationKwh ??
    billGuardrailDefaults?.masjidDonationKwh ??
    syncedCharity;
  const guardrailCustomized = Object.keys(guardrailOverrides).length > 0;

  const result = useMemo(
    () =>
      simulateDay({
        ...inputs,
        minBatteryGuardrailPct,
        maxBuyPricePkr,
        masjidDonationKwh,
      }),
    [inputs, minBatteryGuardrailPct, maxBuyPricePkr, masjidDonationKwh]
  );
  const finished = step >= 48;
  const shouldPausePlayback = pauseRequested || billLoading;
  const isPlaying = running && !finished && !shouldPausePlayback;
  const visibleTransactions = result.transactions.filter(transaction => transaction.step < step).reverse();

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setStep(current => Math.min(48, current + 1));
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  useEffect(() => {
    if (!digitalTwinProfile || appliedProfileRef.current === digitalTwinProfile.updated_at) return;
    appliedProfileRef.current = digitalTwinProfile.updated_at;
    setInputs({
      systemKw: digitalTwinProfile.system_kw,
      dailyProductionKwh: digitalTwinProfile.daily_production_kwh,
      dailyConsumptionKwh: digitalTwinProfile.daily_consumption_kwh,
    });
    setInputSource(`Bill estimate • ${digitalTwinProfile.utility_provider}`);
    setRunning(false);
    setStep(0);
  }, [digitalTwinProfile]);

  const start = () => {
    if (shouldPausePlayback) return;
    if (finished) setStep(0);
    setRunning(true);
  };
  const reset = () => {
    setRunning(false);
    setStep(0);
  };
  const useDemoValues = () => {
    setInputs(DEMO_VALUES);
    setInputSource("Demo values");
    setMissingSolarNotice(false);
    reset();
    notify("Demo household values loaded");
  };
  const updateInput = (field: keyof typeof inputs, value: string) => {
    const parsed = Math.max(0, Number(value) || 0);
    setInputs(current => ({ ...current, [field]: parsed }));
    if ((field === "systemKw" || field === "dailyProductionKwh") && parsed > 0) {
      setMissingSolarNotice(false);
    }
    setInputSource("Your values");
    reset();
  };

  const importBill = async (file?: File, sampleId?: "pesco_1" | "lesco_1") => {
    setBillLoading(true);
    try {
      const bill = await scanBill({ file, sampleId });
      onDigitalTwinProfileChange?.(bill.digital_twin_profile);
      const sysKw = bill.digital_twin_profile.system_kw;
      const dailyYield = bill.digital_twin_profile.daily_production_kwh;
      setInputs({
        systemKw: sysKw,
        dailyProductionKwh: dailyYield,
        dailyConsumptionKwh: bill.digital_twin_profile.daily_consumption_kwh,
      });
      setBillGuardrailDefaults({
        minBatteryGuardrailPct: bill.recommended_guardrails.min_battery_guardrail,
        maxBuyPricePkr: bill.recommended_guardrails.max_buy_price_pkr,
        masjidDonationKwh: syncedCharity,
      });
      setGuardrailOverrides({});
      setInputSource(`Bill estimate • ${bill.digital_twin_profile.utility_provider}`);
      reset();
      if (!(sysKw > 0) || !(dailyYield > 0)) {
        setMissingSolarNotice(true);
        notify(
          "This bill did not include your solar system size or expected daily yield. Please enter them manually.",
          "error"
        );
      } else {
        setMissingSolarNotice(false);
        notify("Bill totals and AI guardrails loaded into simulator");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Bill scan failed", "error");
    } finally {
      setBillLoading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const lastVisibleTransaction = visibleTransactions[0];
  const agentStatus = finished
    ? "Day complete • reconciliation ready"
    : isPlaying
      ? lastVisibleTransaction
        ? `${lastVisibleTransaction.direction === "SOLD" ? "Matched local surplus" : "Sourced local energy"} at ${lastVisibleTransaction.time}`
        : "Forecasting household demand and solar output"
      : "Ready • configure a household profile to begin";

  return (
    <div className="space-y-4">
      <section className="solis-card overflow-hidden">
        <div className="border-b p-5 sm:p-6" style={{ borderColor: "var(--solis-border)" }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <p className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.18em] text-orange-500"><Activity className="h-3.5 w-3.5" /> Interactive day demo{houseName ? ` • ${houseName}` : ""}</p>
              <h2 className="mt-2 text-xl font-black sm:text-2xl">See a day of local energy trading</h2>
              <p className="mt-2 text-xs leading-5 solis-muted">Set a household profile, tune your AI guardrails, or upload a bill, then watch a simulated 24-hour day. Existing live controls and telemetry are unchanged.</p>
            </div>
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[9px] font-semibold text-amber-600">LOCAL DEMO • NOT LIVE SETTLEMENT</span>
          </div>
        </div>

        <div className="grid gap-5 p-5 sm:p-6 xl:grid-cols-[minmax(280px,.8fr)_minmax(0,1.2fr)]">
          <section aria-labelledby="profile-title" className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div><h3 id="profile-title" className="text-sm font-bold">1. Set up a household</h3><p className="mt-1 text-[10px] solis-muted">{inputSource}</p></div>
              <button type="button" onClick={useDemoValues} className="cursor-pointer rounded-lg border px-3 py-2 text-[10px] font-semibold hover:border-orange-500/40 hover:text-orange-500" style={{ borderColor: "var(--solis-border)" }}>Use demo values</button>
            </div>
            {missingSolarNotice && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-[10px] leading-4 text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>Solar system size or expected daily yield was not found on this bill. Please enter those values manually below before running.</span>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
              {([
                ["systemKw", "Solar system size", "kW"],
                ["dailyProductionKwh", "Solar produced per day", "kWh/day"],
                ["dailyConsumptionKwh", "Home use per day", "kWh/day"],
              ] as const).map(([field, label, unit]) => (
                <label key={field} className="block">
                  <span className="mb-1.5 block text-[10px] font-medium solis-muted">{label}</span>
                  <span className="flex items-center gap-2 rounded-xl border px-3 py-2.5 focus-within:border-orange-500/60" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                    <input type="number" min="0" max="999" step="0.5" value={inputs[field]} onChange={event => updateInput(field, event.target.value)} className="w-full min-w-0 bg-transparent font-mono text-sm outline-none" aria-label={`${label} in ${unit}`} />
                    <span className="shrink-0 text-[9px] solis-muted">{unit}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="text-[9px] leading-4 solis-muted">Bill import estimates daily use/export from monthly totals ÷ 30. The solar size is an estimate based on 4.5 kWh per kW per day. Review and edit before running.</p>
            <div className="flex flex-wrap gap-2">
              <input ref={fileInput} type="file" accept="image/*,.pdf" className="sr-only" onChange={event => { const file = event.target.files?.[0]; if (file) void importBill(file); }} />
              <button type="button" onClick={() => fileInput.current?.click()} disabled={billLoading} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-[10px] font-semibold hover:border-cyan-500/40 hover:text-cyan-500 disabled:cursor-not-allowed disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}><FileUp className="h-3.5 w-3.5" />{billLoading ? "Scanning bill…" : "Upload electricity bill"}</button>
              <button type="button" onClick={() => void importBill(undefined, "pesco_1")} disabled={billLoading} className="cursor-pointer rounded-lg border px-3 py-2.5 text-[10px] font-semibold solis-muted hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>Try PESCO sample</button>
              <button type="button" onClick={() => void importBill(undefined, "lesco_1")} disabled={billLoading} className="cursor-pointer rounded-lg border px-3 py-2.5 text-[10px] font-semibold solis-muted hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-50" style={{ borderColor: "var(--solis-border)" }}>Try LESCO sample</button>
            </div>
          </section>

          <section aria-labelledby="timelapse-title" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5"><div><h3 id="timelapse-title" className="text-sm font-bold">2. Run the day</h3><p className="mt-1 text-[10px] solis-muted">48 half-hour steps • 06:00 to 05:30</p></div><div className="flex w-full gap-2 sm:w-auto">
              <button type="button" onClick={reset} title="Reset day" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg border solis-muted hover:text-orange-500 sm:h-9 sm:w-9" style={{ borderColor: "var(--solis-border)" }}><RotateCcw className="h-3.5 w-3.5" /></button>
              <button type="button" disabled={shouldPausePlayback} onClick={() => isPlaying ? setRunning(false) : start()} className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-orange-500 px-4 py-2.5 text-[11px] font-bold text-white hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:text-[10px]">{isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{shouldPausePlayback ? "Paused for Guided Flow" : isPlaying ? "Pause" : finished ? "Replay day" : step > 0 ? "Resume day" : "Run day simulation"}</button>
            </div></div>
            <div className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
              <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[9px] font-bold uppercase tracking-widest solis-muted">Simulated local time</p><p className="mt-1 font-mono text-3xl font-black">{clockTime(step)}</p></div><div className="text-right"><p className="text-[9px] solis-muted">{step} / 48 half-hour steps</p><p className="mt-1 text-xs font-bold">{Math.round((step / 48) * 100)}% complete</p></div></div>
              <div className="mt-4 h-2 overflow-hidden rounded-full" style={{ background: "var(--solis-border)" }}><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-orange-400 to-amber-300 transition-[width] duration-200" style={{ width: `${(step / 48) * 100}%` }} /></div>
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" /><div><p className="text-[10px] font-bold text-cyan-600">Illustrative agent activity</p><p className="mt-1 text-[10px] leading-5 solis-muted">{agentStatus}</p></div></div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
              {[["Solar produced", `${result.producedKwh.toFixed(1)} kWh`, "text-amber-500"], ["Home consumed", `${result.consumedKwh.toFixed(1)} kWh`, "text-cyan-500"], ["Sold locally", `${result.p2pSoldKwh.toFixed(1)} kWh`, "text-emerald-500"], ["Total exported", `${(result.p2pSoldKwh + result.exportedToGridKwh).toFixed(1)} kWh`, "text-teal-500"], ["Grid import", `${result.gridImportedKwh.toFixed(1)} kWh`, "text-violet-500"]].map(([label, value, color]) => <div key={label} className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><p className="text-[9px] solis-muted">{label}</p><p className={`mt-1 font-mono text-sm font-bold ${color}`}>{value}</p></div>)}
            </div>
          </section>
        </div>
      </section>

      {/* Household AI Guardrails Panel (moved here from Dashboard) */}
      <section className="solis-card p-5">
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b pb-3.5"
          style={{ borderColor: "var(--solis-border)" }}
        >
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/15 text-violet-400">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold">
                Household AI Guardrails{houseName ? ` • ${houseName}` : ""}
              </h3>
              <p className="text-[10px] solis-muted">
                {guardrailCustomized
                  ? "Custom simulation guardrails active — adjust sliders to test trading impact"
                  : guardrails?.sourceLabel || "Synced from live household device & bill profile"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[10px] font-bold text-violet-300">
              {guardrailCustomized ? "Custom Test" : "Synced Guardrails"}
            </span>
            {guardrailCustomized && (
              <button
                type="button"
                onClick={() => {
                  setGuardrailOverrides({});
                  setBillGuardrailDefaults(null);
                  reset();
                  notify("Guardrails restored to synced defaults");
                }}
                className="cursor-pointer rounded-lg border px-2.5 py-1 text-[10px] font-semibold solis-muted transition hover:border-violet-400/50 hover:text-violet-300"
                style={{ borderColor: "var(--solis-border)" }}
              >
                Reset to Synced
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                <BatteryCharging className="h-3.5 w-3.5" />
                Min Battery Reserve
              </span>
              <span className="font-mono text-base font-black text-violet-300">
                ≥ {minBatteryGuardrailPct.toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={90}
              step={5}
              value={minBatteryGuardrailPct}
              onChange={(event) => {
                setGuardrailOverrides(current => ({
                  ...current,
                  minBatteryGuardrailPct: Number(event.target.value),
                }));
                reset();
              }}
              aria-label="Minimum battery reserve guardrail percentage"
              className="mt-3 w-full cursor-pointer accent-violet-400"
            />
            <div className="mt-1 flex justify-between text-[9px] solis-muted">
              <span>10%</span>
              <span>Reserve floor before selling surplus</span>
              <span>90%</span>
            </div>
          </div>

          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                <Coins className="h-3.5 w-3.5" />
                Max Buy Price Cap
              </span>
              <span className="font-mono text-base font-black text-cyan-300">
                ≤ Rs. {maxBuyPricePkr.toFixed(0)}/kWh
              </span>
            </div>
            <input
              type="range"
              min={25}
              max={65}
              step={1}
              value={maxBuyPricePkr}
              onChange={(event) => {
                setGuardrailOverrides(current => ({
                  ...current,
                  maxBuyPricePkr: Number(event.target.value),
                }));
                reset();
              }}
              aria-label="Maximum buy price guardrail in PKR per kWh"
              className="mt-3 w-full cursor-pointer accent-cyan-400"
            />
            <div className="mt-1 flex justify-between text-[9px] solis-muted">
              <span>Rs. 25</span>
              <span>{maxBuyPricePkr < 40 ? "Below Rs. 40 P2P rate (blocks buys)" : "Clears local P2P @ Rs. 40"}</span>
              <span>Rs. 65</span>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <HeartHandshake className="h-3.5 w-3.5" />
                Masjid Charity Pledge
              </span>
              <span className="font-mono text-base font-black text-amber-300">
                {masjidDonationKwh.toFixed(1)} kWh/day
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={masjidDonationKwh}
              onChange={(event) => {
                setGuardrailOverrides(current => ({
                  ...current,
                  masjidDonationKwh: Number(event.target.value),
                }));
                reset();
              }}
              aria-label="Masjid charity donation pledge in kWh per day"
              className="mt-3 w-full cursor-pointer accent-amber-400"
            />
            <div className="mt-1 flex justify-between text-[9px] solis-muted">
              <span>0 kWh</span>
              <span>Routed during peak afternoon solar</span>
              <span>10 kWh</span>
            </div>
          </div>
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <section className="solis-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold">Settled energy trades</h3><p className="mt-1 text-[10px] solis-muted">Complete ledger • newest first • demo counterparties are estimated, not live neighborhood nodes.</p></div><Zap className="h-4 w-4 shrink-0 text-orange-500" /></div>
          {visibleTransactions.length ? <div className="mt-4 max-h-80 overflow-auto"><table className="w-full min-w-[360px] text-left text-[10px]"><thead className="sticky top-0 solis-muted" style={{ background: "var(--solis-panel)" }}><tr><th className="pb-2 font-medium">Time</th><th className="pb-2 font-medium">Action</th><th className="pb-2 text-right font-medium">Units</th><th className="pb-2 text-right font-medium">Rate</th><th className="pb-2 text-right font-medium">Cashflow</th></tr></thead><tbody>{visibleTransactions.map((transaction, index) => <tr key={`${transaction.step}-${transaction.direction}-${index}`} className="border-t" style={{ borderColor: "var(--solis-border)" }}><td className="py-2.5 font-mono">{transaction.time}</td><td className={transaction.direction === "SOLD" ? "py-2.5 font-bold text-emerald-500" : "py-2.5 font-bold text-cyan-500"}>{transaction.direction}</td><td className="py-2.5 text-right font-mono">{transaction.kwh.toFixed(2)} kWh</td><td className="py-2.5 text-right font-mono">Rs. {transaction.pricePkr.toFixed(2)}</td><td className="py-2.5 text-right font-mono">{transaction.direction === "SOLD" ? `+${money(transaction.sellerNetPkr)}` : `-${money(transaction.kwh * transaction.pricePkr)}`}</td></tr>)}</tbody></table></div> : <div className="mt-4 rounded-xl border border-dashed p-5 text-center text-[10px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>Run the timelapse to reveal simulated settled trades.</div>}
        </section>

        <section className="solis-card p-4 sm:p-5">
          <div className="flex items-center gap-2"><HelpCircle className="h-4 w-4 text-orange-500" /><h3 className="text-sm font-bold">End-of-day comparison</h3></div>
          {!finished ? <div className="mt-4 rounded-xl border border-dashed p-5 text-center text-[10px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>Complete all 48 steps to reconcile the net-metering baseline against the simulated trades.</div> : <>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}><p className="text-[9px] solis-muted">Normal grid / net-metering</p><p className="mt-1 font-mono text-lg font-bold">{money(result.baselineNetPkr)}</p><p className="mt-1 text-[9px] solis-muted">Compared with grid imports and Rs. 11 export credit</p></div>
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3"><p className="text-[9px] solis-muted">Simulated local trading</p><p className="mt-1 font-mono text-lg font-bold">{money(result.finalNetPkr)}</p><p className="mt-1 text-[9px] solis-muted">After the stated trading fees</p></div>
            </div>
            <div className={`mt-3 flex items-start gap-2 rounded-xl border p-3 ${result.safetyFallback ? "border-red-500/25 bg-red-500/5" : "border-emerald-500/25 bg-emerald-500/5"}`}>
              {result.safetyFallback ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />}
              <div><p className={`text-xs font-bold ${result.safetyFallback ? "text-red-500" : "text-emerald-600"}`}>{result.safetyFallback ? "Safety fallback: baseline mode" : `Illustrative difference: ${money(result.modeledProfitPkr)}`}</p><p className="mt-1 text-[9px] leading-4 solis-muted">{result.safetyFallback ? "The demo discards the negative modeled outcome and reports the baseline instead. No team alert is sent by this frontend-only demo; connect an operations escalation service for real alerts." : "This is a rules-based comparison of modeled energy flows, not a guaranteed saving, utility bill, or actual agent settlement."}</p></div>
            </div>
            <p className="mt-3 text-[10px] leading-5 solis-muted">{simulationSummary(result)}</p>
          </>}
        </section>
      </div>

      <section className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
        <p className="text-[10px] font-bold">How the demo does the maths</p>
        <p className="mt-1 text-[9px] leading-5 solis-muted">The model spreads your entered daily solar and home-use totals across a typical 48-step day. It prioritizes self-use, then matches surplus to a small estimated local demand pool and remaining units to the Rs. 11/kWh grid export rate. Deficits use estimated daytime neighbor supply before Rs. 65/kWh grid imports. P2P buyers pay Rs. 40/kWh; sellers receive Rs. 30.50, with Rs. 8 society transit and Rs. 1.50 platform fees. Neighbor availability and the time-of-day profile are demo assumptions, not Firebase telemetry.</p>
      </section>
    </div>
  );
}
