"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { FileImage, ScanLine, Upload, X } from "lucide-react";
import { scanBill } from "@/lib/api";
import type { BillAuditResponse } from "@/types/grid";

export default function BillScannerModal({ open, onClose, notify }: { open: boolean; onClose: () => void; notify: (message: string, type?: "success" | "error") => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BillAuditResponse | null>(null);

  if (!open) return null;
  const submit = async (params: { file?: File; sampleId?: "pesco_1" | "lesco_1" }) => {
    setLoading(true);
    try { const data = await scanBill(params); setResult(data); notify("Bill audited and guardrails applied"); }
    catch (error) { notify(error instanceof Error ? error.message : "Bill scan failed", "error"); }
    finally { setLoading(false); }
  };
  const selectFile = (selected: File) => {
    setFile(selected); setPreview(URL.createObjectURL(selected)); setResult(null);
  };

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4"><div className="flex items-center gap-2"><ScanLine className="h-5 w-5 text-sky-400" /><div><p className="text-sm font-bold">Join as a Resident / Audit Your Bill</p><p className="text-[9px] text-slate-500">Gemini VLM • 2026 net-billing analysis</p></div></div><button onClick={onClose} className="text-slate-500 hover:text-white"><X className="h-5 w-5" /></button></div>
        <div className="p-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <button onClick={() => inputRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const dropped = event.dataTransfer.files[0]; if (dropped) selectFile(dropped); }} className="grid h-44 w-full place-items-center rounded-xl border border-dashed border-slate-700 bg-slate-900/50 text-center hover:border-sky-400/50">
                {preview ? <Image src={preview} alt="Bill preview" fill unoptimized className="rounded-xl object-contain" /> : <div><Upload className="mx-auto h-7 w-7 text-slate-500" /><p className="mt-2 text-xs text-slate-300">Drop JPG, PNG or WebP bill</p><p className="mt-1 text-[9px] text-slate-600">or click to browse</p></div>}
              </button>
              <input ref={inputRef} type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={event => { const selected = event.target.files?.[0]; if (selected) selectFile(selected); }} />
              <button onClick={() => file && submit({ file })} disabled={!file || loading} className="mt-3 w-full rounded-lg bg-sky-400 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40">{loading ? "Auditing..." : "Audit Uploaded Bill"}</button>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => submit({ sampleId: "pesco_1" })} disabled={loading} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-left text-[10px] hover:border-amber-400/30"><FileImage className="h-4 w-4 text-amber-400" />PESCO Commercial Bill</button>
                <button onClick={() => submit({ sampleId: "lesco_1" })} disabled={loading} className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-left text-[10px] hover:border-emerald-400/30"><FileImage className="h-4 w-4 text-emerald-400" />LESCO 10kW Solar Bill</button>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              {!result ? <div className="grid h-full min-h-52 place-items-center text-center"><div><ScanLine className="mx-auto h-8 w-8 text-slate-700" /><p className="mt-3 text-xs text-slate-500">Upload or choose a sample bill to begin.</p></div></div> : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-[10px]"><div className="rounded bg-slate-950 p-2"><p className="text-slate-500">Provider / Month</p><b>{result.utility_provider} • {result.billing_month}</b></div><div className="rounded bg-slate-950 p-2"><p className="text-slate-500">Units</p><b>{result.peak_units_kwh} peak / {result.off_peak_units_kwh} off-peak kWh</b></div></div>
                  <div className="grid grid-cols-2 gap-2 text-[10px]"><div className="rounded bg-slate-950 p-2"><p className="text-slate-500">Current bill</p><b>Rs. {result.total_bill_pkr.toFixed(0)}</b></div><div className="rounded bg-slate-950 p-2"><p className="text-slate-500">Net-billing loss</p><b className="text-rose-400">Rs. {result.net_billing_loss_pkr.toFixed(0)}</b></div></div>
                  <div className="rounded border border-emerald-400/20 bg-emerald-400/5 p-3"><p className="text-[9px] text-emerald-400">Projected Echo-Grid savings</p><p className="font-mono text-lg font-bold text-emerald-300">Rs. {result.estimated_echogrid_monthly_savings_pkr.toFixed(0)} / month</p></div>
                  <div className="rounded border border-sky-400/20 bg-sky-400/5 p-3 text-[10px]"><b className="text-sky-300">Applied Agent Guardrails</b><p className="mt-1 text-slate-400">Battery ≥ {result.recommended_guardrails.min_battery_guardrail}% • Workshop max Rs. {result.recommended_guardrails.max_buy_price_pkr}/kWh</p></div>
                  <p className="text-[10px] leading-5 text-slate-400">{result.summary}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
