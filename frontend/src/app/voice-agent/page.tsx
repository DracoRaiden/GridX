"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { LogoMark } from "@/components/Logo";
import VoiceCommandBar from "@/components/VoiceCommandBar";
import ToastBanner, { ToastState } from "@/components/ToastBanner";

export default function VoiceAgentPage() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-3xl">
        <Link href="/dashboard" className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-300 transition hover:border-slate-600 hover:text-white">
          <ArrowLeft className="h-4 w-4" />Back to Dashboard
        </Link>
        <header className="my-5 flex items-center gap-3">
          <LogoMark className="h-10 w-10 shrink-0" />
          <div><p className="text-[10px] font-bold tracking-[.18em] text-orange-400">ECHO-GRID</p><h1 className="text-xl font-bold">Talk to Assistant</h1></div>
        </header>
        <VoiceCommandBar notify={notify} />
      </div>
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </main>
  );
}
