"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BatteryCharging, Bot, CheckCircle2, CloudSun, Coins, Cpu, HeartHandshake, House, Mic, Play, ScanLine, ShieldCheck, Sparkles, Sun, Wrench, XCircle, Zap } from "lucide-react";
import SolarHouse from "@/components/SolarHouse";
import Logo from "@/components/Logo";

type SceneMode = "day" | "sunset" | "night";

function SolarVillaScene({ mode }: { mode: SceneMode }) {
  const night = mode === "night";
  const dusk = mode === "sunset";
  return (
    <svg
      viewBox="0 0 1000 680"
      preserveAspectRatio="xMidYMid slice"
      className="block h-full w-full"
      aria-label="Illustration of a solar-powered home in a mountain neighborhood"
    >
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
      <SolarHouse ox={465} oy={365} s={21} mode={mode} idPrefix="landing" activeFlow={!night} />
      <path d="M0 668h1000" stroke={night ? "#f59e0b" : "#f8fafc"} strokeWidth="5" opacity=".55" />
    </svg>
  );
}

const architectureAgents = [
  {
    icon: Sun,
    name: "Prosumer Agent",
    role: "Rooftop Seller",
    text: "Checks your solar profile, battery level, and live Open-Meteo weather. Only sells extra power after locking in your home's battery reserve.",
    color: "text-amber-400",
    badge: "bg-amber-400/10 text-amber-300 border-amber-400/20",
  },
  {
    icon: House,
    name: "Consumer Agent",
    role: "Smart Neighbor Buyer",
    text: "Compares neighbor offers against the Rs. 11 grid rate and checks next-hour supply—choosing steady 50-unit sellers over small offers so you avoid pricey switches later.",
    color: "text-cyan-400",
    badge: "bg-cyan-400/10 text-cyan-300 border-cyan-400/20",
  },
  {
    icon: ShieldCheck,
    name: "Grid-Guardian Agent",
    role: "Safety Referee",
    text: "Runs Kirchhoff current-balance math on every tick to catch illegal kunda leaks, enforce the 80% transformer limit, and block unsafe trades in hard code.",
    color: "text-emerald-400",
    badge: "bg-emerald-400/10 text-emerald-300 border-emerald-400/20",
  },
  {
    icon: ScanLine,
    name: "Bill-Audit Vision Agent",
    role: "VLM Bill Scanner",
    text: "Reads PESCO & LESCO utility bills from a photo, calculates exact net-billing losses, and sets smart starter guardrails for your home.",
    color: "text-orange-400",
    badge: "bg-orange-400/10 text-orange-300 border-orange-400/20",
  },
  {
    icon: Mic,
    name: "Urdu / English Voice Agent",
    role: "Everyday Control",
    text: "Listens in Urdu, Roman Urdu, or English (Whisper + tool calling) so residents can simply say \"Meri battery 40% rakho\" to update live rules.",
    color: "text-violet-400",
    badge: "bg-violet-400/10 text-violet-300 border-violet-400/20",
  },
];

const withoutVsWithAgents = [
  {
    area: "Pricing & Supply",
    without: "Stuck with Rs. 11 export and Rs. 65 peak bills; simple static scripts can't weigh next-hour unit availability against price.",
    withAgents: "Agents negotiate Rs. 40/kWh local trades while looking ahead at next-hour supply to lock in reliable neighbors.",
  },
  {
    area: "Weather & Cloud Drops",
    without: "Blind to sudden cloud cover—rigid schedules drain home batteries or fail mid-hour.",
    withAgents: "Live Open-Meteo irradiance & cloud checks continuously adjust offers before shortages happen.",
  },
  {
    area: "Grid Safety & Theft",
    without: "Transformer overloads and kunda (illegal tap) leaks go unnoticed until equipment trips or monthly losses mount.",
    withAgents: "Grid-Guardian audits every trade with Kirchhoff physics, isolating leaks and enforcing the 80% transformer cap.",
  },
  {
    area: "Homeowner Control",
    without: "Complex inverter menus and dense utility bills that most families never configure.",
    withAgents: "Snap a bill photo or speak in Urdu/English—agents translate everyday intent directly into live trading rules.",
  },
];

export default function HomePage() {
  const [autoMode, setAutoMode] = useState<SceneMode>("day");
  const [manualMode, setManualMode] = useState<SceneMode | null>(null);
  useEffect(() => {
    if (manualMode) return;
    const cycle: SceneMode[] = ["day", "sunset", "night"];
    const timer = window.setInterval(() => setAutoMode(value => cycle[(cycle.indexOf(value) + 1) % cycle.length]), 4000);
    return () => window.clearInterval(timer);
  }, [manualMode]);
  const mode = manualMode || autoMode;

  return (
    <main className="min-h-screen bg-[#111315] text-slate-100">
      <section className={`landing-hero relative overflow-hidden bg-[#111315] transition-colors duration-1000 ${mode}`}>
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_25%,rgba(249,115,22,0.12),transparent_48%),radial-gradient(ellipse_at_85%_75%,rgba(16,185,129,0.1),transparent_45%)]" />

        <header className="relative z-10 mx-auto flex max-w-[1600px] items-center justify-between gap-2 px-4 py-4 sm:px-5 sm:py-5 lg:px-10">
          <Link href="/" className="cursor-pointer transition hover:opacity-90" aria-label="Echo-GRID Home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-2 md:flex"><a href="#problem" className="rounded-full border border-white/15 bg-slate-950/40 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">The Problem</a><a href="#economics" className="rounded-full border border-white/15 bg-slate-950/40 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Unit Economics</a><a href="#agents" className="rounded-full border border-white/15 bg-slate-950/40 px-4 py-2 text-xs text-white/85 backdrop-blur hover:border-orange-400/60">Agent Architecture</a><Link href="/demo" className="cursor-pointer rounded-full bg-orange-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-orange-950/30 transition hover:bg-orange-400">Live Demo <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link></nav>
          <Link href="/demo" className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-orange-500 px-3.5 py-2 text-xs font-bold text-white md:hidden"><span>Live Demo</span><ArrowRight className="h-3.5 w-3.5" /></Link>
        </header>

        {/* Mobile Quick Section Pills */}
        <nav aria-label="Page sections" className="no-scrollbar relative z-10 flex gap-2 overflow-x-auto px-4 pb-2 md:hidden">
          <a href="#problem" className="shrink-0 rounded-full border border-white/15 bg-slate-950/50 px-3 py-1.5 text-[11px] text-white/85">The Problem</a>
          <a href="#economics" className="shrink-0 rounded-full border border-white/15 bg-slate-950/50 px-3 py-1.5 text-[11px] text-white/85">Unit Economics</a>
          <a href="#market" className="shrink-0 rounded-full border border-white/15 bg-slate-950/50 px-3 py-1.5 text-[11px] text-white/85">Feasibility</a>
          <a href="#agents" className="shrink-0 rounded-full border border-white/15 bg-slate-950/50 px-3 py-1.5 text-[11px] text-white/85">Agents</a>
        </nav>

        {/* Split Hero: Left Half Text + CTA, Right Half Compact Solar Villa Visual */}
        <div className="relative z-10 mx-auto grid max-w-[1600px] items-center gap-8 px-4 pb-12 pt-5 sm:gap-10 sm:px-5 sm:pb-16 sm:pt-8 lg:min-h-[calc(100vh-88px)] lg:grid-cols-2 lg:gap-12 lg:px-10 lg:py-12">
          <div className="max-w-2xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-orange-300/30 bg-orange-500/10 px-3 py-1.5 text-[9px] font-semibold tracking-wide text-orange-200 sm:mb-5 sm:text-[10px]"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />SOLAR POWER, SHARED LOCALLY • PRIVATE SOCIETY MICROGRIDS</p>
            <h1 className="text-3xl font-black leading-[1.08] tracking-tight text-white sm:text-5xl xl:text-6xl">Echo-GRID: <span className="text-orange-400">Your Personal AI Agent for Energy Trading.</span></h1>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:mt-6 sm:text-base">Your rooftop makes the power. Your neighborhood can put it to work. Grid export earns <b className="text-amber-300">Rs. 11/kWh</b>, and peak grid energy costs <b className="text-rose-300">Rs. 65/kWh</b>. But what if we could trade it locally? Selling at <b className="text-emerald-300">Rs. 40/kWh</b>, you earn <b className="text-emerald-300">~Rs. 25/kWh</b> and your neighbor saves <b className="text-emerald-300">~Rs. 25/kWh</b>.</p>
            <div className="mt-6 flex flex-wrap gap-3 sm:mt-8">
              <Link href="/demo" className="inline-flex w-full cursor-pointer items-center justify-center rounded-xl bg-orange-500 px-6 py-3.5 text-sm font-bold text-white shadow-xl shadow-orange-950/40 transition hover:bg-orange-400 sm:w-auto">
                Live Demo <ArrowRight className="ml-2 inline h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="relative h-[280px] w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-[0_24px_80px_rgba(0,0,0,0.55)] sm:h-[400px] sm:rounded-3xl lg:h-[500px]">
            <SolarVillaScene mode={mode} />
            <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-1 rounded-full border border-white/20 bg-slate-950/70 p-1 backdrop-blur sm:bottom-4 sm:left-4">
              {(["day", "sunset", "night"] as SceneMode[]).map(item => <button type="button" key={item} onClick={() => setManualMode(item)} className={`cursor-pointer rounded-full px-2.5 py-1.5 text-[9px] font-semibold capitalize sm:px-3 ${mode === item ? "bg-orange-500 text-white" : "text-white/75 hover:text-white"}`}>{item}</button>)}
              <button type="button" onClick={() => setManualMode(null)} title="Resume automatic lighting cycle" className={`cursor-pointer rounded-full px-2.5 py-1.5 text-[9px] ${manualMode ? "text-white/60" : "bg-white/15 text-white"}`}>Auto 12s</button>
            </div>
          </div>
        </div>
      </section>

      <section id="problem" className="relative overflow-hidden border-y border-white/5 bg-[radial-gradient(ellipse_at_18%_20%,rgba(249,115,22,.12),transparent_38%),radial-gradient(ellipse_at_92%_78%,rgba(16,185,129,.1),transparent_42%),#111315]">
        <div className="pointer-events-none absolute -right-20 top-0 h-80 w-80 rounded-full bg-emerald-400/5 blur-3xl" />
        <div className="relative mx-auto grid max-w-[1440px] items-center gap-10 px-5 py-16 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:py-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-orange-500/20 bg-orange-500/5 px-3 py-1.5 text-[9px] font-bold tracking-[.18em] text-orange-400"><Sparkles className="h-3.5 w-3.5" />01 • THE WATTS NEXT DOOR</p>
            <h2 className="mt-5 max-w-xl text-3xl font-black leading-tight sm:text-4xl">Your solar has a neighbor.<br /><span className="text-emerald-400">Let the energy meet.</span></h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300/75">One home sells its extra solar power to the grid for very little, while a neighbor next door pays a much higher rate for the exact same electricity. Echo-Grid bridges that gap—letting neighbors share power safely and fairly.</p>
            <div className="mt-7 grid max-w-xl grid-cols-[1fr_auto_1fr] items-stretch gap-2 sm:gap-3">
              <article className="rounded-2xl border border-amber-300/15 bg-amber-300/[.06] p-3 sm:p-4"><div className="flex items-center gap-1.5 text-amber-300"><Sun className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" /><span className="text-[8px] font-bold uppercase tracking-wider sm:text-[9px]">Export credit</span></div><p className="mt-2.5 font-mono text-xl font-black text-white sm:mt-3 sm:text-3xl">Rs. 11<span className="ml-1 text-[9px] font-medium text-slate-400 sm:text-[10px]">/kWh</span></p><p className="mt-1 text-[9px] text-slate-400">Example demo rate</p></article>
              <div className="grid place-items-center text-emerald-300"><ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" /></div>
              <article className="rounded-2xl border border-rose-300/15 bg-rose-300/[.06] p-3 sm:p-4"><div className="flex items-center gap-1.5 text-rose-300"><Zap className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" /><span className="text-[8px] font-bold uppercase tracking-wider sm:text-[9px]">Grid energy</span></div><p className="mt-2.5 font-mono text-xl font-black text-white sm:mt-3 sm:text-3xl">Rs. 65<span className="ml-1 text-[9px] font-medium text-slate-400 sm:text-[10px]">/kWh</span></p><p className="mt-1 text-[9px] text-slate-400">Example peak rate</p></article>
            </div>
            <p className="mt-3 text-[9px] text-slate-500">Illustrative contract assumptions only—not a current tariff quote or a guaranteed saving.</p>
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-emerald-300/15 bg-[#151a1b]/90 p-5 shadow-[0_24px_100px_rgba(16,185,129,.09)] sm:p-7">
            <div className="absolute -right-14 -top-14 h-40 w-40 rounded-full border border-emerald-300/10" /><div className="absolute -right-6 -top-6 h-24 w-24 rounded-full border border-emerald-300/10" />
            <div className="relative flex items-center justify-between gap-3"><div><p className="text-[9px] font-bold tracking-[.2em] text-emerald-300">02 • THE ECHO-GRID APPROACH</p><h3 className="mt-2 text-xl font-black text-white sm:text-2xl">Power next door.<br />Keep every decision in view.</h3></div><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-emerald-300/20 bg-emerald-300/10 text-emerald-300"><ArrowUpRight className="h-6 w-6" /></span></div>
            <p className="relative mt-3 max-w-lg text-xs leading-6 text-slate-300/70">Once you&apos;re online and ready to trade, your personal AI agent checks your solar output, compares neighbor offers, and enforces every grid safety rule automatically.</p>
            <div className="relative mt-6 space-y-3">
              {[
                {
                  icon: Sun,
                  title: "Check your solar standing",
                  text: "Reads your current solar profile—plus live weather when available—to see where you stand and how much extra power you'll have.",
                },
                {
                  icon: House,
                  title: "Pick the smartest neighbor deal",
                  text: "Compares neighbors' offers against the Rs. 11 grid rate and next-hour supply—favoring steady units (e.g., one 50-unit seller over a 10-unit seller) to avoid pricier switches later.",
                },
                {
                  icon: ShieldCheck,
                  title: "Follow Echo-Grid safety rules",
                  text: "Every trade follows strict community standards, including the 80% transformer load limit, daily selling caps, and your battery reserve.",
                },
              ].map(({ icon: Icon, title, text }, index) => <div key={title} className="flex items-start gap-3 rounded-xl border border-white/[.07] bg-white/[.025] p-3.5"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${index === 0 ? "bg-amber-400/10 text-amber-300" : index === 1 ? "bg-cyan-400/10 text-cyan-300" : "bg-emerald-400/10 text-emerald-300"}`}><Icon className="h-4 w-4" /></span><span><b className="block text-xs text-white">{title}</b><small className="mt-1 block text-[11px] leading-[1.45] text-slate-400">{text}</small></span><span className="ml-auto font-mono text-[9px] text-slate-500">0{index + 1}</span></div>)}
            </div>
          </div>
        </div>
      </section>

      <section id="economics" className="mx-auto max-w-[1440px] px-5 py-14 lg:px-10">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[9px] font-bold tracking-[.2em] text-orange-500">A BETTER LOCAL ENERGY MARKET</p>
            <h2 className="mt-2 text-2xl font-black">See the price gap. Follow every rupee.</h2>
          </div>
        </div>
        <div className="grid overflow-hidden rounded-2xl border sm:grid-cols-3" style={{ borderColor: "var(--solis-border)" }}>
          {[["Export to Grid","Rs. 11","/kWh","text-amber-500"],["Peak Grid / Diesel","Rs. 65–95","/kWh","text-rose-500"],["Echo-Grid P2P","Rs. 40","/kWh","text-emerald-500"]].map(([title,value,unit,color])=><div key={title} className="border-b p-5 sm:border-b-0 sm:border-r last:border-0" style={{ background: "var(--solis-panel)", borderColor: "var(--solis-border)" }}><p className="text-xs solis-muted">{title}</p><p className={`mt-2 font-mono text-3xl font-black ${color}`}>{value}<span className="ml-1 text-xs solis-muted">{unit}</span></p></div>)}
        </div>
      </section>

      <section
        id="market"
        className="relative overflow-hidden border-t border-white/5 bg-[radial-gradient(ellipse_at_15%_20%,rgba(6,182,212,0.12),transparent_48%),radial-gradient(ellipse_at_85%_80%,rgba(16,185,129,0.10),transparent_48%),#111315] py-20 lg:flex lg:min-h-screen lg:items-center lg:py-24"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:28px_28px] opacity-60" />
        <div className="pointer-events-none absolute -left-24 top-16 h-80 w-80 rounded-full bg-cyan-500/[.09] blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-12 h-96 w-96 rounded-full bg-emerald-500/[.08] blur-3xl" />
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-5 lg:px-10">
          <div className="grid items-end gap-8 lg:grid-cols-[1.15fr_.85fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1.5 text-[10px] font-bold tracking-[.18em] text-cyan-300">
                03 • MARKET FEASIBILITY &amp; BUSINESS MODEL
              </p>
              <h2 className="mt-4 text-3xl font-black leading-tight text-white sm:text-4xl">
                Built for Pakistan&apos;s booming<br />
                <span className="text-cyan-400">rooftop solar market.</span>
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-300/80">
                Pakistan is one of the fastest-growing distributed solar markets in the world. Starting inside private housing societies (DHA, Bahria, Gulberg, campus &amp; gated communities), Echo-Grid connects homes whose internal feeders already link solar rooftops directly to paying neighbors.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="solis-card p-4 sm:p-5">
                <p className="font-mono text-2xl font-black text-cyan-300 sm:text-3xl">20+ GW</p>
                <p className="mt-1.5 text-[11px] leading-4 text-slate-400">Solar panels imported into Pakistan</p>
              </div>
              <div className="solis-card p-4 sm:p-5">
                <p className="font-mono text-2xl font-black text-emerald-300 sm:text-3xl">15–20 GW</p>
                <p className="mt-1.5 text-[11px] leading-4 text-slate-400">Distributed rooftop capacity coming online</p>
              </div>
              <div className="solis-card p-4 sm:p-5">
                <p className="font-mono text-2xl font-black text-orange-300 sm:text-3xl">300+</p>
                <p className="mt-1.5 text-[11px] leading-4 text-slate-400">Gated societies ready for local trading</p>
              </div>
            </div>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            <div className="solis-card border-cyan-400/20 p-6">
              <div className="flex items-center gap-2 text-cyan-300">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-cyan-500/15">
                  <Coins className="h-4 w-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider">Income Stream 1 • Commission</span>
              </div>
              <p className="mt-5 font-mono text-3xl font-black text-white">
                Rs. 1.50<span className="ml-1 text-xs font-medium text-slate-400">/kWh</span>
              </p>
              <p className="mt-2.5 text-xs leading-6 text-slate-400">
                A small platform commission on every unit traded locally between neighbors—scaling automatically as more homes join.
              </p>
            </div>

            <div className="solis-card border-emerald-400/20 p-6">
              <div className="flex items-center gap-2 text-emerald-300">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/15">
                  <Cpu className="h-4 w-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider">Income Stream 2 • Edge Hardware</span>
              </div>
              <p className="mt-5 font-mono text-3xl font-black text-white">
                Rs. 15,000<span className="ml-2 text-xs font-bold text-emerald-300">(~Rs. 7k margin)</span>
              </p>
              <p className="mt-2.5 text-xs leading-6 text-slate-400">
                Smart plug-in device attached to each home&apos;s inverter. Hardware unit cost is ~Rs. 8,000, creating healthy upfront margin on every installation.
              </p>
            </div>

            <div className="solis-card border-orange-400/20 p-6">
              <div className="flex items-center gap-2 text-orange-300">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-500/15">
                  <Wrench className="h-4 w-4" />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider">Income Stream 3 • Maintenance</span>
              </div>
              <p className="mt-5 font-mono text-3xl font-black text-white">
                Monthly<span className="ml-1.5 text-xs font-medium text-slate-400">subscription</span>
              </p>
              <p className="mt-2.5 text-xs leading-6 text-slate-400">
                Recurring monthly maintenance and SaaS care covering firmware updates, cloud AI agents, and society feeder health monitoring.
              </p>
            </div>
          </div>

          <div className="mt-8 rounded-2xl border border-indigo-400/25 bg-indigo-500/[.06] p-6 sm:p-7">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="max-w-4xl">
                <div className="flex items-center gap-2 text-indigo-300">
                  <BatteryCharging className="h-4 w-4 shrink-0" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Future Roadmap • Battery Banks &amp; Nighttime Trading</span>
                </div>
                <p className="mt-2.5 text-sm leading-6 text-slate-300">
                  Globally, homes are moving toward larger battery banks to store far more daytime solar energy—a shift that hasn&apos;t scaled in Pakistan yet. As bigger batteries become common here, Echo-Grid is built to take local trading a step further: letting residents store extra afternoon power and <b className="text-white">sell their solar energy at night during load-shedding hours</b>, when neighbors need reliable power the most.
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center rounded-full border border-indigo-400/30 bg-indigo-500/15 px-4 py-2 font-mono text-[11px] font-bold text-indigo-200">
                24/7 Local Energy Ready
              </span>
            </div>
          </div>
        </div>
      </section>

      <section
        id="residents"
        className="relative overflow-hidden border-t border-white/5 bg-[radial-gradient(ellipse_at_85%_20%,rgba(139,92,246,0.13),transparent_48%),radial-gradient(ellipse_at_15%_85%,rgba(16,185,129,0.11),transparent_48%),#111315] py-20 lg:flex lg:min-h-screen lg:items-center lg:py-24"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/35 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:28px_28px] opacity-60" />
        <div className="pointer-events-none absolute right-0 top-10 h-96 w-96 rounded-full bg-violet-500/[.10] blur-3xl" />
        <div className="pointer-events-none absolute -left-24 bottom-10 h-80 w-80 rounded-full bg-emerald-500/[.09] blur-3xl" />
        <div className="relative z-10 mx-auto grid w-full max-w-[1440px] items-center gap-10 px-5 lg:grid-cols-[0.95fr_1.05fr] lg:gap-12 lg:px-10">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3 py-1.5 text-[10px] font-bold tracking-[.18em] text-violet-300">
              04 • WHAT RESIDENTS GET
            </p>
            <h2 className="mt-4 text-3xl font-black leading-tight text-white sm:text-4xl">
              Higher earnings.<br />
              <span className="text-emerald-400">Full control of your electricity.</span>
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300/80">
              No confusing inverter menus and no watching your rooftop power get exported for pennies. Echo-Grid puts your household first while turning every extra unit into real value.
            </p>

            <div className="mt-7 space-y-3.5">
              <div className="flex items-start gap-3.5 rounded-2xl border border-white/[.08] bg-white/[.025] p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">2.7x better profits for solar owners</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-400">Earn ~Rs. 30.50/kWh net on local trades instead of settling for Rs. 11/kWh grid export.</p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 rounded-2xl border border-white/[.08] bg-white/[.025] p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Lower electricity bills for neighbors</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-400">Buy clean power next door at Rs. 40/kWh instead of paying Rs. 65/kWh during peak grid hours.</p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 rounded-2xl border border-white/[.08] bg-white/[.025] p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Total control in plain Urdu or English</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-400">Lock your minimum battery reserve, daily selling cap, and max buy price with a tap or simple voice command.</p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 rounded-2xl border border-amber-400/25 bg-gradient-to-r from-amber-500/[.08] via-emerald-500/[.05] to-transparent p-4">
                <HeartHandshake className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold text-white">Effortless daily charity for your local Masjid</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-300/90">Tell your agent once—by tap or Urdu voice—and it automatically donates your chosen units to the neighborhood Masjid every single day, turning your rooftop sunshine into effortless daily Sadaqah.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="solis-card border-emerald-400/20 p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Sample Home Scenario</p>
                <h3 className="mt-1 text-xl font-black text-white">Typical 10 kW Solar Home</h3>
              </div>
              <span className="rounded-full border border-emerald-400/25 bg-emerald-400/15 px-3 py-1 font-mono text-xs font-bold text-emerald-300">
                ~750 extra units / mo
              </span>
            </div>

            <p className="mt-3 text-xs leading-6 text-slate-300/80">
              A standard 10 kW rooftop system in Pakistan generates roughly 1,200–1,300 units per month. After running household loads during the day, it typically exports around <b className="text-white">750 extra units</b> every month:
            </p>

            <div className="mt-6 grid gap-3.5 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <p className="text-[11px] text-slate-400">Grid Export (Rs. 11)</p>
                <p className="mt-2 font-mono text-2xl font-bold text-amber-300">Rs. 8,250</p>
                <p className="mt-1 text-[10px] text-slate-500">per month</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
                <p className="text-[11px] text-slate-400">Echo-Grid Local Trade</p>
                <p className="mt-2 font-mono text-2xl font-bold text-emerald-300">Rs. 22,875</p>
                <p className="mt-1 text-[10px] text-slate-500">per month (Rs. 30.50 net)</p>
              </div>
              <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/15 p-4">
                <p className="text-[11px] font-semibold text-emerald-200">Extra Profit Earned</p>
                <p className="mt-2 font-mono text-2xl font-black text-emerald-300">+Rs. 14,625</p>
                <p className="mt-1 text-[10px] text-emerald-200/80">every single month</p>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-white/10 bg-white/[.02] p-4 text-xs leading-6 text-slate-300">
              That adds up to roughly <b className="text-emerald-300">+Rs. 1.75 lakh/year</b> in extra earnings—paying back the Rs. 15,000 Echo-Grid hardware device in about <b className="text-white">one month</b>. Meanwhile, a neighboring household buying those 750 units at Rs. 40 instead of Rs. 65 peak grid saves <b className="text-emerald-300">~Rs. 18,750/month</b>.
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
              <span className="text-xs text-slate-400">See how a full day plays out live with your own numbers:</span>
              <Link
                href="/dashboard?role=resident&view=simulator"
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-orange-950/30 transition hover:bg-orange-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Try the Short Live Demo
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section id="agents" className="relative overflow-hidden border-t border-white/5 bg-[radial-gradient(ellipse_at_15%_15%,rgba(249,115,22,0.12),transparent_48%),radial-gradient(ellipse_at_85%_85%,rgba(16,185,129,0.12),transparent_48%),#111315] py-20 lg:min-h-screen lg:py-24">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-orange-400/35 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:28px_28px] opacity-60" />
        <div className="pointer-events-none absolute -left-24 top-20 h-96 w-96 rounded-full bg-orange-500/[.09] blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-16 h-96 w-96 rounded-full bg-emerald-500/[.09] blur-3xl" />
        <div className="relative z-10 mx-auto max-w-[1440px] px-5 lg:px-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-3xl">
              <p className="inline-flex items-center gap-2 rounded-full border border-orange-500/25 bg-orange-500/10 px-3 py-1.5 text-[10px] font-bold tracking-[.18em] text-orange-300">
                <Bot className="h-3.5 w-3.5" />05 • TECH &amp; AGENT ARCHITECTURE • FOR THE BUILDATHON JUDGES
              </p>
              <h2 className="mt-4 text-3xl font-black leading-tight text-white sm:text-4xl">
                Five specialized AI agents.<br />
                <span className="text-emerald-400">Backed by real physics and hard safety code.</span>
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-300/80">
                Instead of one generic chatbot or fragile if-else scripts, Echo-Grid pairs fast Groq tool-calling agents with deterministic Python electrical physics, Open-Meteo live weather, and real-time Firebase state sync. Every decision is transparent, auditable, and strictly bounded by safety code.
              </p>
            </div>
            <Link
              href="/demo"
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-orange-950/30 transition hover:bg-orange-400"
            >
              Explore Full Live Demo <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {architectureAgents.map(({ icon: Icon, name, role, text, color, badge }) => (
              <article key={name} className="solis-card flex flex-col p-5">
                <div className="flex items-center justify-between gap-2">
                  <Icon className={`h-5 w-5 ${color}`} />
                  <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${badge}`}>{role}</span>
                </div>
                <h3 className="mt-4 text-sm font-bold text-white">{name}</h3>
                <p className="mt-2 text-xs leading-5 solis-muted">{text}</p>
              </article>
            ))}
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[.04] p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-rose-500/15 text-rose-400">
                  <XCircle className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300">Without AI Agents</p>
                  <h3 className="text-base font-black text-white">Static rules &amp; legacy net-billing</h3>
                </div>
              </div>
              <div className="mt-5 space-y-3">
                {withoutVsWithAgents.map((row) => (
                  <div key={row.area} className="rounded-xl border border-white/[.06] bg-black/20 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300/90">{row.area}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{row.without}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[.05] p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">With Echo-Grid Agents</p>
                  <h3 className="text-base font-black text-white">Adaptive, guarded neighborhood trading</h3>
                </div>
              </div>
              <div className="mt-5 space-y-3">
                {withoutVsWithAgents.map((row) => (
                  <div key={row.area} className="rounded-xl border border-emerald-400/15 bg-black/20 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">{row.area}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-200">{row.withAgents}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[.02] px-5 py-4 text-xs text-slate-300">
            <div className="flex flex-wrap items-center gap-2">
              <CloudSun className="h-4 w-4 text-sky-400" />
              <span><b className="text-white">Live Stack:</b> Next.js + Firebase RTDB + FastAPI + Groq (LLM / Vision / Whisper) + Open-Meteo Weather + Deterministic Kirchhoff Physics</span>
            </div>
            <Link href="/dashboard?role=manager&view=agents" className="font-bold text-orange-400 hover:text-orange-300">
              Inspect Live Agent Logs <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
