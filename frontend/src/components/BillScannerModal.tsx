"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FileImage, ScanLine, Upload, X } from "lucide-react";
import { scanBill } from "@/lib/api";
import type { BillAuditResponse } from "@/types/grid";

export default function BillScannerModal({ open, onClose, notify, inline = false, onAuditComplete }: { open: boolean; onClose: () => void; notify: (message: string, type?: "success" | "error") => void; inline?: boolean; onAuditComplete?: (result: BillAuditResponse) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BillAuditResponse | null>(null);

  if (!open) return null;
  const submit = async (params: { file?: File; sampleId?: "pesco_1" | "lesco_1" }) => {
    setLoading(true);
    try { const data = await scanBill(params); setResult(data); onAuditComplete?.(data); notify("Bill audited; guardrails and digital twin personalized"); }
    catch (error) { notify(error instanceof Error ? error.message : "Bill scan failed", "error"); }
    finally { setLoading(false); }
  };
  const selectFile = (selected: File) => {
    setFile(selected); setPreview(URL.createObjectURL(selected)); setResult(null);
  };

  const isProsumer = (result?.exported_solar_kwh ?? 0) > 0;
  const formatPkr = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 0 });

  return (
    <div className={inline ? "relative w-full" : "fixed inset-0 z-[70] grid place-items-center bg-slate-950/80 p-4 backdrop-blur-sm"} role="dialog" aria-modal={!inline}>
      <div className={`solis-panel w-full overflow-y-auto rounded-2xl border shadow-2xl ${inline ? "" : "max-h-[90vh] max-w-3xl"}`}>
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--solis-border)" }}><div className="flex items-center gap-2"><ScanLine className="h-5 w-5 text-orange-500" /><div><p className="text-sm font-bold">Join as a Resident / Audit Your Bill</p><p className="text-[9px] solis-muted">Gemini VLM • 2026 net-billing analysis</p></div></div><button onClick={onClose} className="solis-muted hover:text-orange-500"><X className="h-5 w-5" /></button></div>
        <div className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <button onClick={() => inputRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const dropped = event.dataTransfer.files[0]; if (dropped) selectFile(dropped); }} className="solis-subtle relative grid h-44 w-full place-items-center rounded-xl border border-dashed text-center hover:border-orange-500/50" style={{ borderColor: "var(--solis-border)" }}>
                {preview ? <Image src={preview} alt="Bill preview" fill unoptimized className="rounded-xl object-contain" /> : <div><Upload className="mx-auto h-7 w-7 solis-muted" /><p className="mt-2 text-xs">Drop JPG, PNG or WebP bill</p><p className="mt-1 text-[9px] solis-muted">or click to browse</p></div>}
              </button>
              <input ref={inputRef} type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={event => { const selected = event.target.files?.[0]; if (selected) selectFile(selected); }} />
              <button onClick={() => file && submit({ file })} disabled={!file || loading} className="mt-3 w-full rounded-lg bg-orange-500 py-2.5 text-xs font-bold text-white disabled:opacity-40">{loading ? "Auditing..." : "Audit Uploaded Bill"}</button>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => submit({ sampleId: "pesco_1" })} disabled={loading} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-[10px] hover:border-emerald-400/50" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><FileImage className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><div><p className="font-semibold">PESCO 10kW Solar Bill</p><p className="text-[9px] solis-muted">House 14-A • Swabi Prosumer</p></div></button>
                <button onClick={() => submit({ sampleId: "lesco_1" })} disabled={loading} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-[10px] hover:border-orange-400/50" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}><FileImage className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" /><div><p className="font-semibold">LESCO Commercial Workshop</p><p className="text-[9px] solis-muted">Plaza Shop 4-B • Consumer</p></div></button>
              </div>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
              {!result ? <div className="grid h-full min-h-52 place-items-center text-center"><div><ScanLine className="mx-auto h-8 w-8 text-slate-700" /><p className="mt-3 text-xs text-slate-500">Upload or choose a sample bill to begin.</p></div></div> : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-[10px]"><div className="solis-panel rounded p-2"><p className="solis-muted">Provider / Month</p><b>{result.utility_provider} • {result.billing_month}</b><p className="mt-0.5 text-[9px] solis-muted">{isProsumer ? "Solar Prosumer" : "Commercial Consumer"}</p></div><div className="solis-panel rounded p-2"><p className="solis-muted">{isProsumer ? "Consumed / Exported" : "Units"}</p><b>{result.peak_units_kwh} peak / {result.off_peak_units_kwh} off-peak kWh</b>{isProsumer && <p className="mt-0.5 text-[9px] text-emerald-500">{result.exported_solar_kwh} kWh solar exported</p>}</div></div>
                  <div className="grid grid-cols-2 gap-2 text-[10px]"><div className="solis-panel rounded p-2"><p className="solis-muted">Current bill</p><b>Rs. {formatPkr(result.total_bill_pkr)}</b></div><div className="solis-panel rounded p-2"><p className="solis-muted">{isProsumer ? "Net-billing export loss" : "Effective grid tariff"}</p><b className={isProsumer ? "text-red-500" : "text-orange-500"}>{isProsumer ? `Rs. ${formatPkr(result.net_billing_loss_pkr)}` : `Rs. ${result.effective_tariff_pkr.toFixed(1)}/kWh`}</b></div></div>
                  <div className="rounded border border-emerald-500/20 bg-emerald-500/5 p-3"><p className="text-[9px] text-emerald-500">{isProsumer ? "Projected Echo-Grid Prosumer Earnings Gain" : "Projected Echo-Grid Consumer Savings"}</p><p className="font-mono text-lg font-bold text-emerald-500">{isProsumer ? "+" : ""}Rs. {formatPkr(result.estimated_echogrid_monthly_savings_pkr)} / month</p></div>
                  <div className="rounded border border-cyan-500/20 bg-cyan-500/5 p-3 text-[10px]"><b className="text-cyan-500">Applied Agent Guardrails</b><p className="mt-1 solis-muted">Battery ≥ {result.recommended_guardrails.min_battery_guardrail}% • Workshop max Rs. {result.recommended_guardrails.max_buy_price_pkr}/kWh</p></div>
                  <div className="rounded border border-orange-500/20 bg-orange-500/5 p-3 text-[10px]"><b className="text-orange-500">Digital twin personalized automatically</b><p className="mt-1 solis-muted">{result.target_house === "house_a" ? "House 14-A" : "Plaza Shop 4-B"} • {result.digital_twin_profile.system_kw.toFixed(1)} kW estimated solar • {result.digital_twin_profile.daily_production_kwh.toFixed(1)} kWh/day production • {result.digital_twin_profile.daily_consumption_kwh.toFixed(1)} kWh/day consumption</p><p className="mt-1 text-[9px] solis-muted">Bill-derived estimates now configure the live simulation and day-demo profile.</p></div>
                  <p className="text-[10px] leading-5 solis-muted">{result.summary}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
