"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";

export type ToastType = "success" | "error";
export interface ToastState { id: number; type: ToastType; message: string }

export default function ToastBanner({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  if (!toast) return null;
  const success = toast.type === "success";
  return (
    <div className={`solis-panel fixed right-5 top-20 z-[80] flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl ${success ? "border-emerald-500/30" : "border-red-500/30"}`}>
      {success ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-500" /> : <AlertCircle className="mt-0.5 h-4 w-4 text-red-500" />}
      <p className="text-sm">{toast.message}</p>
      <button onClick={onClose} aria-label="Close notification" className="ml-2 solis-muted hover:text-orange-500"><X className="h-4 w-4" /></button>
    </div>
  );
}
