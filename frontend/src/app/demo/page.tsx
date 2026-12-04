"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Building2, House, ShieldCheck, Sun } from "lucide-react";

export default function DemoRoleSelectPage() {
  const router = useRouter();

  const selectRole = (role: "resident" | "manager") => {
    const label = role === "resident" ? "Residential User" : "Society Manager";
    try {
      sessionStorage.setItem("demoRole", label);
      localStorage.setItem("echogrid_role", role);
    } catch {
      // Ignore storage errors in private browsing
    }
    router.push(
      role === "resident"
        ? "/dashboard?role=resident&view=overview"
        : "/dashboard?role=manager&view=nodes"
    );
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-[#111315] px-5 py-12 text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_25%_20%,rgba(16,185,129,0.12),transparent_45%),radial-gradient(ellipse_at_80%_75%,rgba(249,115,22,0.12),transparent_45%)]" />

      <div className="relative z-10 w-full max-w-4xl">
        <div className="mb-8 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-white/25 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Home</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-orange-500/35 bg-orange-500/10 text-orange-400">
              <Sun className="h-5 w-5" />
            </span>
            <span className="text-sm font-black tracking-[.18em]">ECHO-GRID</span>
          </div>
        </div>

        <div className="text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-orange-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            Live Interactive Demo
          </p>
          <h1 className="mt-4 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Who are you entering as?
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-6 text-slate-400 sm:text-sm">
            Select your role to launch the dedicated workspace. No login required.
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {/* Residential User Card */}
          <button
            type="button"
            onClick={() => selectRole("resident")}
            className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-slate-900/90 to-slate-950 p-6 text-left shadow-xl transition hover:-translate-y-1 hover:border-emerald-400/80 hover:shadow-[0_18px_50px_rgba(16,185,129,0.16)]"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-2xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                  <House className="h-6 w-6" />
                </span>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
                  Homeowner
                </span>
              </div>

              <h2 className="mt-5 text-xl font-extrabold text-white">Residential User</h2>
              <p className="mt-2 text-xs leading-6 text-slate-300/85">
                View your own solar house and device stats, run Try it Yourself simulations, scan &amp; sync your electricity bill, talk to the Urdu/English assistant, and review your own transactions.
              </p>

              <ul className="mt-4 space-y-1.5 text-[11px] text-slate-400">
                <li>• Personal Home Dashboard &amp; Device Stats</li>
                <li>• Try it Yourself • Electricity Bill • Talk to Assistant</li>
                <li>• Personal Transaction History &amp; Walkthrough</li>
              </ul>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-xs font-bold text-emerald-400">
              <span>Enter Residential Workspace</span>
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
            </div>
          </button>

          {/* Society Manager Card */}
          <button
            type="button"
            onClick={() => selectRole("manager")}
            className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-orange-500/30 bg-gradient-to-br from-orange-500/10 via-slate-900/90 to-slate-950 p-6 text-left shadow-xl transition hover:-translate-y-1 hover:border-orange-400/80 hover:shadow-[0_18px_50px_rgba(249,115,22,0.16)]"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-12 w-12 place-items-center rounded-2xl border border-orange-500/30 bg-orange-500/15 text-orange-400">
                  <Building2 className="h-6 w-6" />
                </span>
                <span className="rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 text-[10px] font-bold text-orange-300">
                  Admin / Operator
                </span>
              </div>

              <h2 className="mt-5 text-xl font-extrabold text-white">Society Manager</h2>
              <p className="mt-2 text-xs leading-6 text-slate-300/85">
                Operate the Society Control Center with the full Sector C neighborhood map, transformer capacity, society transit revenue, and complete network transaction history across all homes.
              </p>

              <ul className="mt-4 space-y-1.5 text-[11px] text-slate-400">
                <li>• Control Center (Society Map, Metrics &amp; Node Directory)</li>
                <li>• Complete Society Network Transaction History</li>
                <li>• Grid-Guardian Diagnostics &amp; Live Feeder Controls</li>
              </ul>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4 text-xs font-bold text-orange-400">
              <span>Enter Society Control Center</span>
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
            </div>
          </button>
        </div>
      </div>
    </main>
  );
}
