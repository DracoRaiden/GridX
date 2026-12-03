"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";

export type ToastType = "success" | "error";
export interface ToastState { id: number; type: ToastType; message: string }

export default function ToastBanner({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  if (!toast) return null;
  const success = toast.type === "success";
  return (
    <div className={`fixed right-5 top-20 z-[80] flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl ${success ? "border-emerald-400/30 bg-slate-900" : "border-rose-400/30 bg-slate-900"}`}>
      {success ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-400" /> : <AlertCircle className="mt-0.5 h-4 w-4 text-rose-400" />}
      <p className="text-sm text-slate-200">{toast.message}</p>
      <button onClick={onClose} aria-label="Close notification" className="ml-2 text-slate-500 hover:text-white"><X className="h-4 w-4" /></button>
    </div>
  );
}
