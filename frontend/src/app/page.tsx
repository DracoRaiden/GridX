import Link from "next/link";
import { ArrowRight, ShieldCheck, Sun, Zap } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center px-6 py-16">
      <div className="max-w-3xl w-full space-y-8 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-300">
          <Zap className="h-3.5 w-3.5" />
          Echo-Grid Digital Twin • 2026 Private Society Microgrid
        </div>

        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white">
          Autonomous P2P Energy Trading for Pakistani Societies
        </h1>

        <p className="text-slate-400 text-base sm:text-lg max-w-2xl mx-auto">
          Prosumer, Consumer, and Grid-Guardian AI agents settle local solar
          surplus at{" "}
          <span className="text-emerald-400 font-semibold">40.0 PKR/kWh</span>
          —beating the{" "}
          <span className="text-rose-400 font-semibold">65.0 PKR</span> grid
          peak tariff and{" "}
          <span className="text-amber-400 font-semibold">11.0 PKR</span>{" "}
          net-billing export rate.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
              <Sun className="h-4 w-4" />
              30.5 PKR Seller Net
            </div>
            <p className="mt-1 text-xs text-slate-400">
              House 14-A earns 2.77x more than utility net-billing export.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-sky-400 text-sm font-semibold">
              <Zap className="h-4 w-4" />
              8.0 PKR Society Fee
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Private society transit revenue + 1.5 PKR Echo-Grid platform fee.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-amber-400 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4" />
              80% Thermal Cap
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Grid-Guardian blocks overloads, detects kunda theft, and powers
              Masjid loads.
            </p>
          </div>
        </div>

        <div className="pt-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            Launch Live Society Demo
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </main>
  );
}
