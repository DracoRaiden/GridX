"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { onValue, ref } from "firebase/database";
import {
  Activity,
  ArrowLeft,
  Cpu,
  Database as DatabaseIcon,
  ShieldAlert,
  Zap,
} from "lucide-react";

import { checkHealth } from "@/lib/api";
import { getRealtimeDb, isFirebaseConfigured } from "@/lib/firebase";
import { UNIT_ECONOMICS } from "@/types/grid";

type ApiStatus = "checking" | "online" | "offline";
type FirebaseStatus = "not_configured" | "connecting" | "connected" | "error";

export default function DashboardPage() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [apiMessage, setApiMessage] = useState<string>("Checking...");
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseStatus>(
    isFirebaseConfigured ? "connecting" : "not_configured"
  );

  useEffect(() => {
    let active = true;

    checkHealth()
      .then((res) => {
        if (!active) return;
        setApiStatus(res.status === "ok" ? "online" : "offline");
        setApiMessage(`${res.service} (${res.status})`);
      })
      .catch(() => {
        if (!active) return;
        setApiStatus("offline");
        setApiMessage("Backend unreachable");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const db = getRealtimeDb();
    if (!db) {
      return;
    }

    const connectedRef = ref(db, ".info/connected");
    const unsubscribe = onValue(
      connectedRef,
      (snapshot) => {
        setFirebaseStatus(snapshot.val() === true ? "connected" : "connecting");
      },
      () => {
        setFirebaseStatus("error");
      }
    );

    return () => unsubscribe();
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Home
            </Link>
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-emerald-400" />
              <span className="font-semibold tracking-tight text-white">
                Echo-Grid Society Dashboard
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5">
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
              <span className="text-slate-400">FastAPI:</span>
              <span
                className={
                  apiStatus === "online"
                    ? "font-medium text-emerald-400"
                    : apiStatus === "offline"
                      ? "font-medium text-rose-400"
                      : "font-medium text-amber-400"
                }
              >
                {apiMessage}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5">
              <DatabaseIcon className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-slate-400">Firebase RTDB:</span>
              <span
                className={
                  firebaseStatus === "connected"
                    ? "font-medium text-emerald-400"
                    : firebaseStatus === "not_configured"
                      ? "font-medium text-slate-400"
                      : firebaseStatus === "error"
                        ? "font-medium text-rose-400"
                        : "font-medium text-amber-400"
                }
              >
                {firebaseStatus === "connected"
                  ? "Connected"
                  : firebaseStatus === "not_configured"
                    ? "Not Configured"
                    : firebaseStatus === "error"
                      ? "Error"
                      : "Connecting..."}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Grid Peak Tariff</p>
            <p className="mt-1 text-2xl font-bold text-rose-400">
              {UNIT_ECONOMICS.WAPDA_TARIFF_PKR.toFixed(1)} PKR/kWh
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">P2P Clearing Rate</p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">
              {UNIT_ECONOMICS.P2P_CLEARING_PKR.toFixed(1)} PKR/kWh
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Net-Billing Export</p>
            <p className="mt-1 text-2xl font-bold text-amber-400">
              {UNIT_ECONOMICS.SOLAR_EXPORT_PKR.toFixed(1)} PKR/kWh
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs text-slate-400">Transformer Thermal Cap</p>
            <p className="mt-1 text-2xl font-bold text-sky-400">
              {UNIT_ECONOMICS.TRANSFORMER_CAP_PCT.toFixed(1)}%
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 lg:col-span-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="h-4 w-4 text-emerald-400" />
              Society Microgrid Topology &amp; P2P Flow
            </div>
            <p className="mt-2 text-sm text-slate-400">
              Dashboard shell ready for Developer B. Subscribe to root RTDB
              nodes (<code className="text-slate-200">grid</code>,{" "}
              <code className="text-slate-200">houses</code>,{" "}
              <code className="text-slate-200">active_trade</code>,{" "}
              <code className="text-slate-200">society_metrics</code>) using{" "}
              <code className="text-slate-200">src/types/grid.ts</code> and{" "}
              <code className="text-slate-200">src/lib/api.ts</code>.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Grid-Guardian Feed
            </div>
            <p className="mt-2 text-sm text-slate-400">
              Awaiting live RTDB <code className="text-slate-200">/logs</code>{" "}
              stream and scenario triggers.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
