"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ArrowUpRight, Bot, Building2, CloudSun, House, Play, ShieldCheck, Sparkles, Sun, Zap } from "lucide-react";
import SolarHouse from "@/components/SolarHouse";

type SceneMode = "day" | "sunset" | "night";

function SolarVillaScene({ mode }: { mode: SceneMode }) {
  const night = mode === "night";
  const dusk = mode === "sunset";
  return (
    <svg viewBox="0 0 1000 680" className="absolute inset-0 h-full w-full" aria-label="Illustration of a solar-powered home in a mountain neighborhood">
      <defs>
        <linearGradient id="landing-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#0b1321" : dusk ? "#542d58" : "#62b9e8"} /><stop offset="1" stopColor={night ? "#263549" : dusk ? "#f59e0b" : "#d4f1ff"} /></linearGradient>
        <linearGradient id="landing-ground" x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#202b2a" : "#8fae8d"} /><stop offset="1" stopColor={night ? "#111a1b" : "#d6dcc4"} /></linearGradient>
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
      <SolarHouse ox={525} oy={355} s={22} mode={mode} idPrefix="landing" activeFlow={!night} />
      <path d="M0 668h1000" stroke={night ? "#f59e0b" : "#f8fafc"} strokeWidth="5" opacity=".55" />
    </svg>
  );
}

const capabilityCards = [
  { icon: Bot, title: "Prosumer & Consumer Negotiation", text: "Autonomous solar forecasts and bilateral trades within resident battery and price guardrails.", color: "text-emerald-500" },
  { icon: ShieldCheck, title: "Grid-Guardian Kirchhoff Audit", text: "Live current-balance checks, kunda isolation, and protection under the 80% transformer cap.", color: "text-violet-500" },
  { icon: Sun, title: "VLM Bill Scanner", text: "Audit PESCO / LESCO bills against Rs. 11 export and Rs. 65 peak grid economics.", color: "text-orange-500" },
  { icon: Zap, title: "Urdu Voice Agent", text: "Set everyday battery and price guardrails in Urdu, Roman Urdu, or English.", color: "text-cyan-500" },
  { icon: CloudSun, title: "Weather-Grounded Solar", text: "Live Open-Meteo cloud and irradiance readings inform the forecast when available; the demo labels fallback data.", color: "text-sky-500" },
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
  const enterSimulation = () => {
    sessionStorage.setItem("demoRole", "Sector C Society Admin");
    router.push("/dashboard?view=simulator");
  };

  return (
    <main className="min-h-screen bg-[#111315] text-slate-100">
      <section className={`landing-hero relative min-h-[760px] overflow-hidden transition-colors duration-1000 lg:h-screen lg:min-h-[860px] ${mode}`}>
        <SolarVillaScene mode={mode} />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/25 to-slate-950/55" />
        <header className="relative z-10 mx-auto flex max-w-[1600px] items-center justify-between px-5 py-5 lg:px-10">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl border border-orange-400/40 bg-slate-950/40 text-orange-400 backdrop-blur"><Sun className="h-5 w-5" /></span><span><b className="block text-sm font-black tracking-[.2em]">ECHO-GRID</b><small className="text-[10px] text-slate-300/75">Private Society Virtual Microgrid OS</small></span></div>
          <nav className="hidden items-center gap-2 md:flex"><a href="#problem" className="rounded-full border border-white/15 bg-slate-950/25 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">The Problem</a><a href="#economics" className="rounded-full border border-white/15 bg-slate-950/25 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Unit Economics</a><a href="#agents" className="rounded-full border border-white/15 bg-slate-950/25 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Agent Architecture</a><button onClick={enterSimulation} className="rounded-full border border-orange-400/40 px-4 py-2 text-xs font-bold text-orange-200 hover:bg-orange-500/10"><Play className="mr-1 inline h-3.5 w-3.5" />Day Demo</button><button onClick={() => enterDemo("admin")} className="rounded-full bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-orange-950/30 hover:bg-orange-400">Live Demo <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></button></nav>
          <button onClick={() => enterDemo("admin")} className="rounded-full bg-orange-500 px-4 py-2 text-xs font-bold md:hidden">Live Demo</button>
        </header>

        <div className="relative z-10 mx-auto grid max-w-[1600px] items-center gap-10 px-5 pb-20 pt-10 lg:h-[calc(100%-80px)] lg:grid-cols-[1fr_420px] lg:px-10 lg:pb-24 lg:pt-0">
          <div className="max-w-3xl self-center">
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-300/30 bg-slate-950/35 px-3 py-1.5 text-[10px] font-semibold tracking-wide text-orange-100 backdrop-blur"><span className="h-1.5 w-1.5 rounded-full bg-orange-400" />SOLAR POWER, SHARED LOCALLY • PRIVATE SOCIETY MICROGRIDS</p>
            <h1 className="max-w-3xl text-4xl font-black leading-[1.04] tracking-tight text-white sm:text-5xl lg:text-7xl">Echo-GRID: <span className="text-orange-400">Power, Shared Locally.</span></h1>
            <p className="mt-6 max-w-2xl text-sm leading-7 text-slate-200/85 sm:text-base">Your rooftop makes the power. Your neighborhood can put it to work. In our demo assumptions, grid export earns <b className="text-amber-300">Rs. 11/kWh</b>, peak grid energy costs <b className="text-rose-300">Rs. 65/kWh</b>, and a local trade clears at <b className="text-emerald-300">Rs. 40/kWh</b>—with every fee and safety check in view.</p>
            <div className="mt-7 flex flex-wrap gap-3"><button onClick={() => enterDemo("admin")} className="rounded-xl bg-orange-500 px-5 py-3 text-xs font-bold text-white shadow-xl shadow-orange-950/40 hover:bg-orange-400">Launch Live Society Demo <ArrowRight className="ml-2 inline h-4 w-4" /></button><button onClick={enterSimulation} className="rounded-xl border border-emerald-300/35 bg-emerald-400/10 px-5 py-3 text-xs font-semibold text-emerald-100 backdrop-blur hover:bg-emerald-400/20"><Play className="mr-2 inline h-3.5 w-3.5" />Run a Day Timelapse</button></div>
          </div>
          <section className="rounded-2xl border border-white/15 bg-slate-950/65 p-5 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-6 lg:translate-y-14 xl:translate-y-20">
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

      <section id="problem" className="relative overflow-hidden border-y border-white/5 bg-[radial-gradient(ellipse_at_18%_20%,rgba(249,115,22,.12),transparent_38%),radial-gradient(ellipse_at_92%_78%,rgba(16,185,129,.1),transparent_42%),#111315]">
        <div className="pointer-events-none absolute -right-20 top-0 h-80 w-80 rounded-full bg-emerald-400/5 blur-3xl" />
        <div className="relative mx-auto grid max-w-[1440px] items-center gap-10 px-5 py-16 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:py-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-orange-500/20 bg-orange-500/5 px-3 py-1.5 text-[9px] font-bold tracking-[.18em] text-orange-400"><Sparkles className="h-3.5 w-3.5" />01 • THE WATTS NEXT DOOR</p>
            <h2 className="mt-5 max-w-xl text-3xl font-black leading-tight sm:text-4xl">Your solar has a neighbor.<br /><span className="text-emerald-400">Let the energy meet.</span></h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300/75">A home can export surplus for a modest credit while another home nearby buys grid power at a higher modeled rate. Echo-Grid makes that mismatch visible—and explores a safer way to coordinate local energy.</p>
            <div className="mt-7 grid max-w-xl grid-cols-[1fr_auto_1fr] items-stretch gap-2 sm:gap-3">
              <article className="rounded-2xl border border-amber-300/15 bg-amber-300/[.06] p-3 sm:p-4"><div className="flex items-center gap-2 text-amber-300"><Sun className="h-4 w-4" /><span className="text-[9px] font-bold uppercase tracking-wider">Export credit</span></div><p className="mt-3 font-mono text-2xl font-black text-white sm:text-3xl">Rs. 11<span className="ml-1 text-[10px] font-medium text-slate-400">/kWh</span></p><p className="mt-1 text-[9px] text-slate-400">Example demo rate</p></article>
              <div className="grid place-items-center text-emerald-300"><ArrowRight className="h-5 w-5" /></div>
              <article className="rounded-2xl border border-rose-300/15 bg-rose-300/[.06] p-3 sm:p-4"><div className="flex items-center gap-2 text-rose-300"><Zap className="h-4 w-4" /><span className="text-[9px] font-bold uppercase tracking-wider">Grid energy</span></div><p className="mt-3 font-mono text-2xl font-black text-white sm:text-3xl">Rs. 65<span className="ml-1 text-[10px] font-medium text-slate-400">/kWh</span></p><p className="mt-1 text-[9px] text-slate-400">Example peak assumption</p></article>
            </div>
            <p className="mt-3 text-[9px] text-slate-500">Illustrative contract assumptions only—not a current tariff quote or a guaranteed saving.</p>
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-emerald-300/15 bg-[#151a1b]/90 p-5 shadow-[0_24px_100px_rgba(16,185,129,.09)] sm:p-7">
            <div className="absolute -right-14 -top-14 h-40 w-40 rounded-full border border-emerald-300/10" /><div className="absolute -right-6 -top-6 h-24 w-24 rounded-full border border-emerald-300/10" />
            <div className="relative flex items-center justify-between gap-3"><div><p className="text-[9px] font-bold tracking-[.2em] text-emerald-300">02 • THE ECHO-GRID APPROACH</p><h3 className="mt-2 text-xl font-black text-white sm:text-2xl">Power next door.<br />Keep every decision in view.</h3></div><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-emerald-300/20 bg-emerald-300/10 text-emerald-300"><ArrowUpRight className="h-6 w-6" /></span></div>
            <p className="relative mt-3 max-w-lg text-xs leading-6 text-slate-300/70">A proposed behind-the-master-meter marketplace pairs rooftop surplus with nearby demand, with agents coordinating the forecast, offer, and feeder checks.</p>
            <div className="relative mt-6 space-y-3">
              {[{ icon: Sun, title: "Forecast the roof", text: "Start with the solar profile; use live weather when available." }, { icon: House, title: "Find the nearby need", text: "Match an offer to demand within the resident's price guardrails." }, { icon: ShieldCheck, title: "Protect the shared line", text: "Apply code-enforced battery, trade, and transformer safeguards." }].map(({ icon: Icon, title, text }, index) => <div key={title} className="flex items-center gap-3 rounded-xl border border-white/[.07] bg-white/[.025] p-3"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${index === 0 ? "bg-amber-400/10 text-amber-300" : index === 1 ? "bg-cyan-400/10 text-cyan-300" : "bg-emerald-400/10 text-emerald-300"}`}><Icon className="h-4 w-4" /></span><span><b className="block text-xs text-white">{title}</b><small className="mt-1 block text-[10px] leading-4 text-slate-400">{text}</small></span><span className="ml-auto font-mono text-[9px] text-slate-500">0{index + 1}</span></div>)}
            </div>
            <p className="relative mt-5 border-t border-white/[.07] pt-4 text-[9px] leading-5 text-amber-200/75">Buildathon demo: no actual utility trades are settled and no physical equipment is controlled.</p>
          </div>
        </div>
      </section>

      <section id="economics" className="mx-auto max-w-[1440px] px-5 py-14 lg:px-10">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[9px] font-bold tracking-[.2em] text-orange-500">A BETTER LOCAL ENERGY MARKET</p><h2 className="mt-2 text-2xl font-black">See the price gap. Follow every rupee.</h2></div><p className="text-xs solis-muted">Example assumptions • Transparent economics</p></div>
        <div className="grid overflow-hidden rounded-2xl border sm:grid-cols-3" style={{ borderColor: "var(--solis-border)" }}>
          {[["Export to Grid","Rs. 11","/kWh","text-amber-500"],["Peak Grid / Diesel","Rs. 65–95","/kWh","text-rose-500"],["Echo-Grid P2P","Rs. 40","/kWh","text-emerald-500"]].map(([title,value,unit,color])=><div key={title} className="border-b p-5 sm:border-b-0 sm:border-r last:border-0" style={{ background: "var(--solis-panel)", borderColor: "var(--solis-border)" }}><p className="text-xs solis-muted">{title}</p><p className={`mt-2 font-mono text-3xl font-black ${color}`}>{value}<span className="ml-1 text-xs solis-muted">{unit}</span></p></div>)}
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border" style={{ borderColor: "var(--solis-border)" }}><div className="flex h-14 text-[10px] font-bold"><div className="flex w-[76.25%] items-center bg-emerald-500 px-4 text-slate-950">Rs. 30.50 Seller Net • 2.77x gain</div><div className="flex w-[20%] items-center bg-cyan-500 px-3 text-slate-950">Rs. 8 Society</div><div className="flex min-w-10 flex-1 items-center justify-center bg-orange-500 text-white" title="Rs. 1.50 Echo-Grid fee">1.5</div></div><p className="px-4 py-2 text-right font-mono text-[9px] solis-muted">Rs. 30.50 + Rs. 8.00 + Rs. 1.50 = Rs. 40.00 / kWh</p></div>
      </section>
      <section id="market" className="mx-auto grid max-w-[1440px] gap-4 px-5 pb-14 md:grid-cols-2 lg:px-10">
        <article className="solis-card p-5"><p className="text-[9px] font-bold tracking-[.2em] text-cyan-600">03 • MARKET FEASIBILITY</p><h2 className="mt-2 text-lg font-bold">Start where the meters already meet.</h2><p className="mt-2 text-xs leading-6 solis-muted">Private societies offer a bounded place to test shared solar matching, resident opt-in, and transparent energy accounting. A real rollout still needs utility/regulatory review, accurate meter data, cybersecurity, and operating partners.</p></article>
        <article className="solis-card p-5"><p className="text-[9px] font-bold tracking-[.2em] text-violet-500">04 • WHAT RESIDENTS GET</p><h2 className="mt-2 text-lg font-bold">More clarity, less energy guesswork.</h2><p className="mt-2 text-xs leading-6 solis-muted">Residents see their own household energy and controls; society operators see shared network status and node availability. The demo timelapse compares user-entered values with explicit rates instead of promising guaranteed savings.</p></article>
      </section>
      <section id="judges" className="mx-auto max-w-[1440px] px-5 pb-14 lg:px-10">
        <div className="solis-card grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7"><div><p className="text-[9px] font-bold tracking-[.2em] text-orange-500">05 • FOR THE BUILDATHON JUDGES</p><h2 className="mt-2 text-xl font-black">Try the economics, not just the pitch.</h2><p className="mt-2 max-w-3xl text-xs leading-6 solis-muted">Choose a demo role, edit daily solar and consumption, run the 24-hour walkthrough, inspect trade assumptions, and compare the modeled outcome with the normal net-metering baseline.</p></div><button onClick={enterSimulation} className="rounded-xl bg-orange-500 px-5 py-3 text-xs font-bold text-white hover:bg-orange-400"><Play className="mr-2 inline h-4 w-4" />Open Day Demo</button></div>
      </section>
      <section id="agents" className="mx-auto max-w-[1440px] px-5 pb-16 lg:px-10"><p className="text-[9px] font-bold tracking-[.2em] text-orange-500">THREE AGENTS. ONE SHARED GRID. CLEAR GUARDRAILS.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{capabilityCards.map(({ icon: Icon, title, text, color })=><article key={title} className="solis-card p-5"><Icon className={`h-5 w-5 ${color}`} /><h3 className="mt-4 text-sm font-bold">{title}</h3><p className="mt-2 text-xs leading-5 solis-muted">{text}</p></article>)}</div></section>
    </main>
  );
}
