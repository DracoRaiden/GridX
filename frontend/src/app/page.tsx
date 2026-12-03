"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, Bot, Building2, House, ShieldCheck, Sun, Zap } from "lucide-react";

type SceneMode = "day" | "sunset" | "night";

function SolarVillaScene({ mode }: { mode: SceneMode }) {
  const night = mode === "night";
  const dusk = mode === "sunset";
  return (
    <svg viewBox="0 0 1000 680" className="absolute inset-0 h-full w-full" aria-label="Illustration of a solar-powered home in a mountain neighborhood">
      <defs>
        <linearGradient id="landing-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#0b1321" : dusk ? "#542d58" : "#62b9e8"} /><stop offset="1" stopColor={night ? "#263549" : dusk ? "#f59e0b" : "#d4f1ff"} /></linearGradient>
        <linearGradient id="landing-house" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#39414c" : "#ffffff"} /><stop offset="1" stopColor={night ? "#222a35" : dusk ? "#f6dfc9" : "#dce7ed"} /></linearGradient>
        <linearGradient id="landing-ground" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#202b2a" : "#8fae8d"} /><stop offset="1" stopColor={night ? "#111a1b" : "#d6dcc4"} /></linearGradient>
        <clipPath id="landing-pv-roof"><path d="m291 341 202-114 188 103-202 114Z" /></clipPath>
        <filter id="window-glow"><feGaussianBlur stdDeviation="11" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <rect width="1000" height="680" fill="url(#landing-sky)" />
      {night && <g fill="#f8fafc" opacity=".8"><circle cx="92" cy="85" r="2" /><circle cx="205" cy="127" r="1.5" /><circle cx="366" cy="68" r="2" /><circle cx="612" cy="102" r="1.5" /><circle cx="842" cy="67" r="2" /><circle cx="925" cy="161" r="1.2" /><circle cx="738" cy="199" r="1.5" /></g>}
      <circle cx={night ? "828" : "810"} cy="102" r={night ? "28" : "49"} fill={night ? "#fef3c7" : dusk ? "#fb923c" : "#fde68a"} opacity=".96" />
      <path d="M0 400 160 246l115 88 164-194 151 175 128-140 282 228v126H0Z" fill={night ? "#27384b" : dusk ? "#79657a" : "#5c8e91"} opacity=".83" />
      <path d="M0 440 172 330l142 78 151-101 165 102 153-87 217 122v102H0Z" fill={night ? "#1d2b37" : dusk ? "#9a807d" : "#477a77"} opacity=".92" />
      <path d="M0 485h1000v195H0Z" fill="url(#landing-ground)" />
      <g opacity={night ? ".8" : ".95"} fill={night ? "#18251f" : "#315c48"}>
        {[74,135,864,927].map((x, i) => <g key={x} transform={`translate(${x} ${i % 2 ? 300 : 320})`}><path d="M0 125 35 45 70 125Zm4-36L35 18l31 71ZM28 122h14v45H28Z" /></g>)}
      </g>
      <path d="m244 369 251-142 264 143-257 141Z" fill={night ? "#202835" : "#334155"} stroke={night ? "#64748b" : "#f8fafc"} strokeWidth="5" />
      <path d="m244 369 258 142v161L244 520Z" fill="url(#landing-house)" stroke={night ? "#64748b" : "#f8fafc"} strokeWidth="4" />
      <path d="m502 511 257-141v155L502 672Z" fill={night ? "#252d38" : dusk ? "#d5bba5" : "#cbd5df"} stroke={night ? "#64748b" : "#94a3b8"} strokeWidth="4" />
      <path d="m291 341 202-114 188 103-202 114Z" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="4" />
      <g clipPath="url(#landing-pv-roof)" fill="none" stroke="#7dd3fc" strokeWidth="2" opacity=".84">
        <path d="m276 313 224 123m-205-136 224 123m-205-136 224 123m-205-136 224 123" />
        <path d="m346 272 155 201m-111-226 155 201m-111-226 155 201m-111-226 155 201" />
      </g>
      <path d="m266 355 238 131" stroke={night ? "#7c8797" : "#f8fafc"} strokeWidth="7" />
      <path d="m493 227 24-37 25 36m-25-36v36" fill={night ? "#475569" : "#94a3b8"} stroke={night ? "#64748b" : "#f8fafc"} strokeWidth="4" />
      <path d="m277 389 46 25v59l-46-25Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#f8fafc" strokeWidth="5" filter={night || dusk ? "url(#window-glow)" : undefined} />
      <path d="m341 424 47 26v61l-47-26Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#f8fafc" strokeWidth="5" filter={night || dusk ? "url(#window-glow)" : undefined} />
      <path d="m399 456 44 24v61l-44-24Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#f8fafc" strokeWidth="5" filter={night || dusk ? "url(#window-glow)" : undefined} />
      <path d="m290 396 0 42m8-38v42m52 27v42m9-37v42m48-5v42m8-38v42" stroke="#e0f2fe" strokeWidth="2" opacity=".8" />
      <path d="m444 477 42 23v91l-42-23Z" fill={night || dusk ? "#713f24" : "#8b5e3c"} stroke={night ? "#d6a56f" : "#6b442d"} strokeWidth="4" />
      <path d="m451 487 28 15v70l-28-15Z" fill="none" stroke={night || dusk ? "#fbbf24" : "#c89b72"} strokeWidth="3" />
      <circle cx="471" cy="544" r="3" fill="#fbbf24" />
      <path d="m436 578 55 31 16-9-56-31Z" fill={night ? "#475569" : "#94a3b8"} />
      <path d="m555 488 59-33v69l-59 33Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#f8fafc" strokeWidth="5" filter={night || dusk ? "url(#window-glow)" : undefined} />
      <path d="m638 443 60-33v70l-60 33Z" fill={night || dusk ? "#fbbf24" : "#93c5fd"} stroke="#f8fafc" strokeWidth="5" filter={night || dusk ? "url(#window-glow)" : undefined} />
      <path d="m574 485 0 58m-9-54v59m83-98v58m-9-54v58" stroke="#e0f2fe" strokeWidth="2" opacity=".8" />
      <path d="m705 490 82 43v-98l-82-44Z" fill={night ? "#f8fafc" : "#fff"} stroke="#64748b" strokeWidth="4" />
      <rect x="720" y="461" width="50" height="48" rx="5" fill="#1e293b" stroke="#f97316" strokeWidth="4" />
      <circle cx="755" cy="475" r="5" fill="#fdba74" filter="url(#window-glow)" />
      <rect x="721" y="514" width="48" height="48" rx="5" fill="#334155" stroke="#cbd5e1" strokeWidth="3" />
      <path d="M731 527h28m-28 10h28m-28 10h20" stroke="#34d399" strokeWidth="3" />
      <path d="m179 657 370-105 360 112-366 16Z" fill={night ? "#46515c" : "#c5c6bd"} opacity=".75" />
      <path d="m495 369 264 143" stroke={night ? "#64748b" : "#e2e8f0"} strokeWidth="7" />
      <path d="M0 642h1000" stroke={night ? "#f59e0b" : "#f8fafc"} strokeWidth="5" opacity=".55" />
    </svg>
  );
}

const capabilityCards = [
  { icon: Bot, title: "Prosumer & Consumer Negotiation", text: "Autonomous solar forecasts and bilateral trades within resident battery and price guardrails.", color: "text-emerald-500" },
  { icon: ShieldCheck, title: "Grid-Guardian Kirchhoff Audit", text: "Live current-balance checks, kunda isolation, and protection under the 80% transformer cap.", color: "text-violet-500" },
  { icon: Sun, title: "VLM Bill Scanner", text: "Audit PESCO / LESCO bills against Rs. 11 export and Rs. 65 peak grid economics.", color: "text-orange-500" },
  { icon: Zap, title: "Urdu Voice Agent", text: "Set everyday battery and price guardrails in Urdu, Roman Urdu, or English.", color: "text-cyan-500" },
];

export default function HomePage() {
  const router = useRouter();
  const [autoMode, setAutoMode] = useState<SceneMode>("day");
  const [manualMode, setManualMode] = useState<SceneMode | null>(null);
  useEffect(() => {
    if (manualMode) return;
    const cycle: SceneMode[] = ["day", "sunset", "night"];
    const timer = window.setInterval(() => setAutoMode(value => cycle[(cycle.indexOf(value) + 1) % cycle.length]), 4000);
    return () => window.clearInterval(timer);
  }, [manualMode]);
  const mode = manualMode || autoMode;
  const enterDemo = (role: "admin" | "resident") => {
    const resident = role === "resident";
    sessionStorage.setItem("demoRole", resident ? "House 14-A Owner" : "Sector C Society Admin");
    router.push(resident ? "/dashboard?view=house&node=house_a" : "/dashboard?view=society");
  };

  return (
    <main className="min-h-screen bg-[#111315] text-slate-100">
      <section className={`landing-hero relative min-h-[760px] overflow-hidden transition-colors duration-1000 lg:h-screen lg:min-h-[760px] ${mode}`}>
        <SolarVillaScene mode={mode} />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/25 to-slate-950/55" />
        <header className="relative z-10 mx-auto flex max-w-[1600px] items-center justify-between px-5 py-5 lg:px-10">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl border border-orange-400/40 bg-slate-950/40 text-orange-400 backdrop-blur"><Sun className="h-5 w-5" /></span><span><b className="block text-sm font-black tracking-[.2em]">ECHO-GRID</b><small className="text-[10px] text-slate-300/75">Private Society Virtual Microgrid OS</small></span></div>
          <nav className="hidden items-center gap-2 md:flex"><a href="#economics" className="rounded-full border border-white/15 bg-slate-950/25 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Unit Economics</a><a href="#agents" className="rounded-full border border-white/15 bg-slate-950/25 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Agent Architecture</a><button onClick={() => enterDemo("admin")} className="rounded-full bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-orange-950/30 hover:bg-orange-400">Live Demo <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></button></nav>
          <button onClick={() => enterDemo("admin")} className="rounded-full bg-orange-500 px-4 py-2 text-xs font-bold md:hidden">Live Demo</button>
        </header>

        <div className="relative z-10 mx-auto grid max-w-[1600px] items-center gap-10 px-5 pb-20 pt-10 lg:h-[calc(100%-80px)] lg:grid-cols-[1fr_420px] lg:px-10 lg:pb-24 lg:pt-0">
          <div className="max-w-3xl self-center">
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-300/30 bg-slate-950/35 px-3 py-1.5 text-[10px] font-semibold tracking-wide text-orange-100 backdrop-blur"><span className="h-1.5 w-1.5 rounded-full bg-orange-400" />PAKISTAN 2026 NET-BILLING • BEHIND-THE-MASTER-METER B2B</p>
            <h1 className="max-w-3xl text-4xl font-black leading-[1.04] tracking-tight text-white sm:text-5xl lg:text-7xl">The Airbnb of <span className="text-orange-400">Electricity</span> for Private Societies.</h1>
            <p className="mt-6 max-w-2xl text-sm leading-7 text-slate-200/85 sm:text-base">NEPRA&apos;s 2026 net-billing has reduced solar export to <b className="text-amber-300">Rs. 11/kWh</b>, while peak grid power costs <b className="text-rose-300">Rs. 65/kWh</b>. Echo-Grid agents clear local rooftop power at <b className="text-emerald-300">Rs. 40/kWh</b>—with zero WAPDA approval required.</p>
            <div className="mt-7 flex flex-wrap gap-3"><button onClick={() => enterDemo("admin")} className="rounded-xl bg-orange-500 px-5 py-3 text-xs font-bold text-white shadow-xl shadow-orange-950/40 hover:bg-orange-400">Launch Live Society Demo <ArrowRight className="ml-2 inline h-4 w-4" /></button><a href="#economics" className="rounded-xl border border-white/20 bg-slate-950/25 px-5 py-3 text-xs font-semibold text-white backdrop-blur hover:border-white/40">See Unit Economics <ArrowDown className="ml-2 inline h-3.5 w-3.5" /></a></div>
          </div>
          <section className="rounded-2xl border border-white/15 bg-slate-950/65 p-5 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-6">
            <div className="mb-5 flex items-center justify-between"><div><p className="text-[9px] font-bold uppercase tracking-[.18em] text-orange-300">Step 1 • Select Workspace</p><h2 className="mt-1 text-xl font-bold text-white">Enter Sector C Live Microgrid</h2></div><span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[9px] font-semibold text-emerald-300">No password required</span></div>
            <div className="space-y-3">
              <button onClick={() => enterDemo("admin")} className="group w-full rounded-xl border border-white/10 bg-white/[.04] p-4 text-left transition hover:border-orange-400/70 hover:bg-orange-500/[.08] hover:shadow-[0_0_30px_rgba(249,115,22,.12)]"><span className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-orange-500/15 text-orange-400"><Building2 className="h-5 w-5" /></span><span className="flex-1"><b className="block text-sm text-white">Society Admin / Operator</b><small className="mt-1 block text-[10px] leading-5 text-slate-300/70">Manage transformer, monitor Rs. 8/kWh transit revenue, and run Kirchhoff kunda audits.</small></span><ArrowRight className="mt-1 h-4 w-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-orange-400" /></span></button>
              <button onClick={() => enterDemo("resident")} className="group w-full rounded-xl border border-white/10 bg-white/[.04] p-4 text-left transition hover:border-orange-400/70 hover:bg-orange-500/[.08] hover:shadow-[0_0_30px_rgba(249,115,22,.12)]"><span className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400"><House className="h-5 w-5" /></span><span className="flex-1"><b className="block text-sm text-white">Resident / Solar Owner</b><small className="mt-1 block text-[10px] leading-5 text-slate-300/70">Monitor House 14-A, scan PESCO / LESCO bills, and set Urdu energy guardrails.</small></span><ArrowRight className="mt-1 h-4 w-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-orange-400" /></span></button>
            </div>
            <p className="mt-4 text-center text-[9px] text-slate-400">Instant demo access • Your data stays in this browser session</p>
          </section>
        </div>
        <div className="absolute bottom-5 left-5 z-20 flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/50 p-1 backdrop-blur lg:left-10">
          {(["day", "sunset", "night"] as SceneMode[]).map(item => <button key={item} onClick={() => setManualMode(item)} className={`rounded-full px-3 py-1.5 text-[9px] font-semibold capitalize ${mode === item ? "bg-orange-500 text-white" : "text-white/70 hover:text-white"}`}>{item}</button>)}
          <button onClick={() => setManualMode(null)} title="Resume automatic lighting cycle" className={`rounded-full px-2 py-1.5 text-[9px] ${manualMode ? "text-white/60" : "bg-white/15 text-white"}`}>Auto 12s</button>
        </div>
      </section>

      <section id="economics" className="mx-auto max-w-[1440px] px-5 py-14 lg:px-10">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[9px] font-bold tracking-[.2em] text-orange-500">A BETTER LOCAL ENERGY MARKET</p><h2 className="mt-2 text-2xl font-black">The Rs. 54/kWh arbitrage</h2></div><p className="text-xs solis-muted">Transparent economics, down to the rupee</p></div>
        <div className="grid overflow-hidden rounded-2xl border sm:grid-cols-3" style={{ borderColor: "var(--solis-border)" }}>
          {[["Export to Grid","Rs. 11","/kWh","text-amber-500"],["Peak Grid / Diesel","Rs. 65–95","/kWh","text-rose-500"],["Echo-Grid P2P","Rs. 40","/kWh","text-emerald-500"]].map(([title,value,unit,color])=><div key={title} className="border-b p-5 sm:border-b-0 sm:border-r last:border-0" style={{ background: "var(--solis-panel)", borderColor: "var(--solis-border)" }}><p className="text-xs solis-muted">{title}</p><p className={`mt-2 font-mono text-3xl font-black ${color}`}>{value}<span className="ml-1 text-xs solis-muted">{unit}</span></p></div>)}
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border" style={{ borderColor: "var(--solis-border)" }}><div className="flex h-14 text-[10px] font-bold"><div className="flex w-[76.25%] items-center bg-emerald-500 px-4 text-slate-950">Rs. 30.50 Seller Net • 2.77x gain</div><div className="flex w-[20%] items-center bg-cyan-500 px-3 text-slate-950">Rs. 8 Society</div><div className="flex min-w-10 flex-1 items-center justify-center bg-orange-500 text-white" title="Rs. 1.50 Echo-Grid fee">1.5</div></div><p className="px-4 py-2 text-right font-mono text-[9px] solis-muted">Rs. 30.50 + Rs. 8.00 + Rs. 1.50 = Rs. 40.00 / kWh</p></div>
      </section>
      <section id="agents" className="mx-auto max-w-[1440px] px-5 pb-16 lg:px-10"><p className="text-[9px] font-bold tracking-[.2em] text-orange-500">AGENTIC AI &amp; MULTIMODAL ARCHITECTURE</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{capabilityCards.map(({ icon: Icon, title, text, color })=><article key={title} className="solis-card p-5"><Icon className={`h-5 w-5 ${color}`} /><h3 className="mt-4 text-sm font-bold">{title}</h3><p className="mt-2 text-xs leading-5 solis-muted">{text}</p></article>)}</div></section>
    </main>
  );
}
