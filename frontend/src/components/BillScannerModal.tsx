"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  CheckCircle2,
  Coins,
  FileImage,
  Loader2,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { scanBill } from "@/lib/api";
import { useActionCooldown } from "@/hooks/useActionCooldown";
import { parseConsumerName, saveSyncedBill } from "@/lib/billSync";
import type { BillAuditResponse } from "@/types/grid";

interface BillScannerModalProps {
  open: boolean;
  onClose: () => void;
  notify: (message: string, type?: "success" | "error") => void;
  inline?: boolean;
  onAuditComplete?: (result: BillAuditResponse) => void;
  onSynced?: (audit: BillAuditResponse) => void;
}

export default function BillScannerModal({
  open,
  onClose,
  notify,
  inline = false,
  onAuditComplete,
  onSynced,
}: BillScannerModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [preview, setPreview] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("Auditing bill...");
  const [result, setResult] = useState<BillAuditResponse | null>(null);
  const [synced, setSynced] = useState(false);
  const { remainingSeconds, startCooldown } = useActionCooldown();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (params: { file?: File; sampleId?: "pesco_1" | "lesco_1" }, label: string) => {
    if (loading || remainingSeconds > 0) return;
    setLoading(true);
    startCooldown(8);
    setLoadingLabel(label);
    setSynced(false);
    try {
      const data = await scanBill(params);
      setResult(data);
      setStep(2);
      onAuditComplete?.(data);
      notify("Bill audit complete — review your full breakdown");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Bill scan failed", "error");
    } finally {
      setLoading(false);
    }
  };

  const selectFile = (selected: File) => {
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
    setResult(null);
    setSynced(false);
  };

  const handleSyncToDashboard = () => {
    if (!result) return;
    saveSyncedBill(result);
    setSynced(true);
    notify("Bill data synced to your dashboard profile!");
    onSynced?.(result);
    if (!inline) {
      onClose();
    }
  };

  const handleScanAnother = () => {
    setStep(1);
    setSynced(false);
  };

  const isProsumer = result?.role === "PROSUMER" || (result?.exported_solar_kwh ?? 0) > 0;
  const formatPkr = (value: number) =>
    Math.round(value).toLocaleString("en-US", { maximumFractionDigits: 0 });

  const totalUnits =
    result && (result.monthly_units_kwh ?? 0) > 0
      ? Number(result.monthly_units_kwh)
      : result
        ? result.peak_units_kwh + result.off_peak_units_kwh
        : 0;

  const baselineAmount = result
    ? isProsumer
      ? (result.current_net_billing_income_pkr ?? Math.round(result.exported_solar_kwh * 11))
      : (result.current_grid_cost_pkr ?? result.total_bill_pkr)
    : 0;

  const echogridAmount = result
    ? isProsumer
      ? (result.echogrid_projected_income_pkr ?? Math.round(result.exported_solar_kwh * 30.5))
      : (result.echogrid_projected_cost_pkr ??
          Math.max(0, baselineAmount - result.estimated_echogrid_monthly_savings_pkr))
    : 0;

  const maxBar = Math.max(1, baselineAmount, echogridAmount);
  const baselineBarPct = Math.max(12, Math.round((baselineAmount / maxBar) * 100));
  const echogridBarPct = Math.max(12, Math.round((echogridAmount / maxBar) * 100));

  return (
    <div
      className={
        inline
          ? "relative w-full"
          : "fixed inset-0 z-[70] grid place-items-center bg-slate-950/80 p-2 backdrop-blur-md sm:p-4"
      }
      onClick={!inline ? (event) => { if (event.target === event.currentTarget) onClose(); } : undefined}
      role="dialog"
      aria-modal={!inline}
    >
      <div
        className={`solis-panel w-full overflow-y-auto rounded-2xl border shadow-2xl ${
          inline ? "" : "max-h-[94dvh] max-w-3xl"
        }`}
      >
        {/* Top Modal Header + Stepper */}
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-b px-3.5 py-3 sm:gap-3 sm:px-5 sm:py-4"
          style={{ borderColor: "var(--solis-border)" }}
        >
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-orange-500/20 to-amber-500/10 text-orange-500">
              <ScanLine className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold">Join as a Resident / Audit Your Bill</p>
              <p className="text-[10px] solis-muted">
                AI Vision OCR • 2026 NEPRA Net-Billing Savings Analyzer
              </p>
              <p className="mt-0.5 text-[9px] solis-muted">
                Review your bill audit and estimated digital-twin profile.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Multi-page Step Indicator */}
            <div
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
            >
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`cursor-pointer rounded-full px-2 py-0.5 transition ${
                  step === 1
                    ? "bg-orange-500 text-white"
                    : "text-emerald-400 hover:bg-emerald-500/10"
                }`}
              >
                1. Upload
              </button>
              <ArrowRight className="h-3 w-3 solis-muted" />
              <button
                type="button"
                onClick={() => result && setStep(2)}
                disabled={!result}
                className={`rounded-full px-2 py-0.5 transition ${
                  step === 2
                    ? "bg-emerald-500 text-white"
                    : result
                      ? "cursor-pointer solis-muted hover:text-emerald-400"
                      : "cursor-not-allowed solis-muted opacity-45"
                }`}
              >
                2. Summary &amp; Sync
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close bill scanner"
              className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg solis-muted transition hover:bg-white/5 hover:text-orange-500"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* PAGE 1: Upload & Quick Shortcuts */}
        {step === 1 && (
          <div className="space-y-5 p-5 sm:p-6">
            <div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const dropped = event.dataTransfer.files[0];
                  if (dropped) selectFile(dropped);
                }}
                className="solis-subtle group relative grid h-52 w-full cursor-pointer place-items-center rounded-2xl border-2 border-dashed text-center transition hover:border-orange-500/70 hover:bg-orange-500/5"
                style={{ borderColor: preview ? "rgba(249,115,22,0.55)" : "var(--solis-border)" }}
              >
                {preview ? (
                  <>
                    <Image
                      src={preview}
                      alt="Bill preview"
                      fill
                      unoptimized
                      className="rounded-2xl object-contain p-2"
                    />
                    <span className="absolute bottom-3 right-3 rounded-full bg-slate-950/80 px-3 py-1 text-[10px] font-semibold text-orange-400 backdrop-blur">
                      Click to change image
                    </span>
                  </>
                ) : (
                  <div className="px-4">
                    <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-400 transition group-hover:scale-105 group-hover:bg-orange-500/20">
                      <Upload className="h-6 w-6" />
                    </span>
                    <p className="mt-3 text-sm font-bold">
                      Drop your PESCO / LESCO / IESCO bill here
                    </p>
                    <p className="mt-1 text-xs solis-muted">
                      or click anywhere in this box to browse (JPG, PNG, WebP)
                    </p>
                  </div>
                )}
              </button>

              <input
                ref={inputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) selectFile(selected);
                }}
              />

              <button
                type="button"
                onClick={() => file && submit({ file }, "Auditing uploaded bill...")}
                disabled={!file || loading || remainingSeconds > 0}
                className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-3 text-xs font-bold text-white shadow-lg shadow-orange-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{loadingLabel}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>{remainingSeconds > 0 ? `Scan available in ${remainingSeconds}s` : "Audit Uploaded Bill & View Full Report"}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>

            {/* Quick Sample Shortcuts */}
            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider solis-muted">
                  Quick Sample Shortcuts
                </p>
                <span className="text-[10px] solis-muted">Click to audit instantly</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => submit({ sampleId: "pesco_1" }, "Auditing PESCO 10kW Solar Bill...")}
                  disabled={loading || remainingSeconds > 0}
                  className="group flex cursor-pointer items-start gap-3 rounded-xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent p-3.5 text-left transition hover:border-emerald-400/70 hover:from-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-400 transition group-hover:scale-105">
                    <FileImage className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-emerald-400">{remainingSeconds > 0 ? `Wait ${remainingSeconds}s to scan` : "PESCO 10kW Solar Bill"}</p>
                      <ArrowRight className="h-3.5 w-3.5 text-emerald-400 opacity-60 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                    </div>
                    <p className="mt-0.5 text-[10px] solis-muted">
                      House 14-A • Swabi Solar Prosumer (750 kWh export)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    submit({ sampleId: "lesco_1" }, "Auditing LESCO Commercial Workshop Bill...")
                  }
                  disabled={loading || remainingSeconds > 0}
                  className="group flex cursor-pointer items-start gap-3 rounded-xl border border-orange-500/25 bg-gradient-to-br from-orange-500/10 via-amber-500/5 to-transparent p-3.5 text-left transition hover:border-orange-400/70 hover:from-orange-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-500/15 text-orange-400 transition group-hover:scale-105">
                    <FileImage className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-orange-400">{remainingSeconds > 0 ? `Wait ${remainingSeconds}s to scan` : "LESCO Commercial Workshop"}</p>
                      <ArrowRight className="h-3.5 w-3.5 text-orange-400 opacity-60 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                    </div>
                    <p className="mt-0.5 text-[10px] solis-muted">
                      Plaza Shop 4-B • Peak-tariff Consumer (750 kWh/mo)
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {result && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:underline"
                >
                  <span>Return to latest audit summary</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* PAGE 2: Full Vibrant Audit Summary & Sync */}
        {step === 2 && result && (
          <div className="space-y-4 p-5 sm:p-6">
            {/* Hero Gradient Banner */}
            <div
              className={`relative overflow-hidden rounded-2xl border p-5 ${
                isProsumer
                  ? "border-emerald-500/40 bg-gradient-to-br from-emerald-500/20 via-teal-500/10 to-cyan-500/10"
                  : "border-orange-500/40 bg-gradient-to-br from-orange-500/20 via-amber-500/10 to-rose-500/10"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        isProsumer
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-orange-500 text-white"
                      }`}
                    >
                      {isProsumer ? <Sun className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                      {isProsumer ? "Solar Prosumer" : "Commercial Consumer"}
                    </span>
                    <span className="rounded-full border border-white/15 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] font-semibold">
                      {result.utility_provider} • {result.billing_month}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-lg font-extrabold tracking-tight">
                    {result.consumer_name ||
                      (isProsumer ? "House 14-A (Solar Villa)" : "Plaza Shop 4-B (Workshop)")}
                  </h3>
                  <p className="mt-1 text-xs solis-muted">
                    Audited under 2026 NEPRA Net-Billing Rules (Rs. 11 export vs Rs. 65 peak import)
                  </p>
                </div>

                <div className="rounded-2xl border border-emerald-400/35 bg-slate-950/65 px-4 py-3 text-right backdrop-blur">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    {isProsumer ? "Projected Extra Monthly Income" : "Projected Monthly Savings"}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-black text-emerald-400">
                    {isProsumer ? "+" : ""}Rs. {formatPkr(result.estimated_echogrid_monthly_savings_pkr)}
                    <span className="text-xs font-semibold text-emerald-300/80"> / mo</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Vibrant 4-Card Breakdown Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-amber-300">Current Monthly Bill</span>
                  <Coins className="h-4 w-4 text-amber-400" />
                </div>
                <p className="mt-2 font-mono text-lg font-black">
                  Rs. {formatPkr(result.total_bill_pkr)}
                </p>
                <p className="mt-1 text-[10px] solis-muted">
                  Effective tariff Rs. {result.effective_tariff_pkr.toFixed(1)}/kWh
                </p>
              </div>

              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-cyan-300">Energy Consumed</span>
                  <Zap className="h-4 w-4 text-cyan-400" />
                </div>
                <p className="mt-2 font-mono text-lg font-black">{totalUnits.toFixed(0)} kWh</p>
                <p className="mt-1 text-[10px] solis-muted">
                  {result.peak_units_kwh} peak • {result.off_peak_units_kwh} off-peak
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  isProsumer
                    ? "border-rose-500/30 bg-rose-500/10"
                    : "border-orange-500/30 bg-orange-500/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[10px] font-semibold ${
                      isProsumer ? "text-rose-300" : "text-orange-300"
                    }`}
                  >
                    {isProsumer ? "2026 Net-Billing Loss" : "Grid Peak Rate"}
                  </span>
                  <TrendingUp
                    className={`h-4 w-4 ${isProsumer ? "text-rose-400" : "text-orange-400"}`}
                  />
                </div>
                <p
                  className={`mt-2 font-mono text-lg font-black ${
                    isProsumer ? "text-rose-400" : "text-orange-400"
                  }`}
                >
                  {isProsumer
                    ? `-Rs. ${formatPkr(result.net_billing_loss_pkr)}`
                    : `Rs. ${(result.peak_tariff_pkr ?? 65).toFixed(1)}/kWh`}
                </p>
                <p className="mt-1 text-[10px] solis-muted">
                  {isProsumer
                    ? `${result.exported_solar_kwh} kWh exported @ Rs. 11`
                    : "vs Rs. 40.0/kWh local P2P"}
                </p>
              </div>

              <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-violet-300">AI Guardrails</span>
                  <BatteryCharging className="h-4 w-4 text-violet-400" />
                </div>
                <p className="mt-2 font-mono text-lg font-black text-violet-300">
                  {isProsumer
                    ? `≥ ${result.recommended_guardrails.min_battery_guardrail}%`
                    : `≤ Rs. ${result.recommended_guardrails.max_buy_price_pkr}`}
                </p>
                <p className="mt-1 text-[10px] solis-muted">
                  Batt ≥ {result.recommended_guardrails.min_battery_guardrail}% • Max Buy Rs.{" "}
                  {result.recommended_guardrails.max_buy_price_pkr}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-orange-500/25 bg-orange-500/5 p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-orange-400">
                <Sparkles className="h-4 w-4" />
                <span>Digital twin personalized automatically</span>
              </div>
              <p className="mt-2 text-[10px] leading-5 solis-muted">
                {parseConsumerName(result.consumer_name)?.displayName ||
                  (result.target_house === "house_a" ? "House 14-A" : "Plaza Shop 4-B")}{" "}
                •{" "}
                {result.digital_twin_profile.system_kw.toFixed(1)} kW estimated solar •{" "}
                {result.digital_twin_profile.daily_production_kwh.toFixed(1)} kWh/day production •{" "}
                {result.digital_twin_profile.daily_consumption_kwh.toFixed(1)} kWh/day consumption.
                These bill-derived estimates now configure the simulation profile.
              </p>
            </div>

            {/* Visual Utility vs Echo-Grid Comparison */}
            <div
              className="rounded-xl border p-4"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-bold">
                  {isProsumer
                    ? "Monthly Solar Export Earnings Comparison"
                    : "Monthly Electricity Cost Comparison"}
                </p>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                  {isProsumer ? "2.77x Seller Return" : "38.5% Lower Cost"}
                </span>
              </div>
              <div className="space-y-3">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="solis-muted">
                      {isProsumer
                        ? `${result.utility_provider} 2026 Net-Billing (@ Rs. 11/kWh)`
                        : `${result.utility_provider} Peak Tariff (@ Rs. 65/kWh)`}
                    </span>
                    <span className="font-mono font-bold">Rs. {formatPkr(baselineAmount)}/mo</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-800/70">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-500 transition-all duration-500"
                      style={{ width: `${baselineBarPct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-emerald-400">
                      {isProsumer
                        ? "Echo-Grid Local P2P (@ Rs. 30.50 seller net)"
                        : "Echo-Grid Local P2P (@ Rs. 40.00/kWh)"}
                    </span>
                    <span className="font-mono font-bold text-emerald-400">
                      Rs. {formatPkr(echogridAmount)}/mo
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-800/70">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-500"
                      style={{ width: `${echogridBarPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Full Audit Summary Narrative */}
            <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                <ShieldCheck className="h-4 w-4" />
                <span>Full Audit Analysis</span>
              </div>
              <p className="mt-2 text-xs leading-6">{result.summary}</p>
            </div>

            {/* Footer Controls */}
            <div
              className="flex flex-col-reverse gap-2.5 border-t pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3"
              style={{ borderColor: "var(--solis-border)" }}
            >
              <button
                type="button"
                onClick={handleScanAnother}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold solis-muted transition hover:border-orange-500/50 hover:text-orange-400 sm:w-auto"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Upload Another Bill</span>
              </button>

              <button
                type="button"
                onClick={handleSyncToDashboard}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 sm:w-auto"
              >
                {synced ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Synced to Dashboard</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    <span>Sync Bill to Dashboard</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
