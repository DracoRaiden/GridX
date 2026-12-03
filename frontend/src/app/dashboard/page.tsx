"use client";

import { useCallback, useEffect, useState } from "react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { useGridRealtime } from "@/hooks/useGridRealtime";
import TopControlBar from "@/components/TopControlBar";
import SocietyMicrogridMap from "@/components/SocietyMicrogridMap";
import ChaosControlBar from "@/components/ChaosControlBar";
import EconomicsRevenueStrip from "@/components/EconomicsRevenueStrip";
import StakeholderCards from "@/components/StakeholderCards";
import AgentReasoningTerminal from "@/components/AgentReasoningTerminal";
import VoiceCommandBar from "@/components/VoiceCommandBar";
import ToastBanner, { ToastState } from "@/components/ToastBanner";

export default function DashboardPage() {
  const realtime = useGridRealtime();
  const [toast, setToast] = useState<ToastState | null>(() =>
    isFirebaseConfigured
      ? null
      : { id: 0, type: "error", message: "Firebase is not configured; showing safe baseline telemetry." }
  );
  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ id: Date.now(), type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopControlBar grid={realtime.grid} firebaseConnected={realtime.firebaseConnected} notify={notify} />
      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-4 lg:px-6">
        <ChaosControlBar active={realtime.grid.active_scenario} notify={notify} />
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <SocietyMicrogridMap grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} />
          <AgentReasoningTerminal logs={realtime.logs} />
        </div>
        <EconomicsRevenueStrip metrics={realtime.societyMetrics} />
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <StakeholderCards houses={realtime.houses} trade={realtime.activeTrade} />
          <VoiceCommandBar notify={notify} />
        </div>
      </main>
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
