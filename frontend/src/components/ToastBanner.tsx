"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";

export type ToastType = "success" | "error";
export interface ToastState { id: number; type: ToastType; message: string }

export default function ToastBanner({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  if (!toast) return null;
  const success = toast.type === "success";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`solis-panel fixed left-3 right-3 top-16 z-[80] flex items-start gap-3 rounded-xl border px-3.5 py-3 shadow-2xl sm:left-auto sm:right-5 sm:top-20 sm:max-w-sm ${
        success ? "border-emerald-500/30" : "border-red-500/30"
      }`}
    >
      {success ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />}
      <p className="min-w-0 flex-1 text-xs sm:text-sm">{toast.message}</p>
      <button type="button" onClick={onClose} aria-label="Close notification" className="ml-1 shrink-0 cursor-pointer p-0.5 solis-muted hover:text-orange-500"><X className="h-4 w-4" /></button>
    </div>
  );
}
