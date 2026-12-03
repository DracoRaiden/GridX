"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, Bot, ChevronDown, Mic2, ShieldCheck, Sun, Zap } from "lucide-react";

export default function HomePage() {
  const router = useRouter();
  const loginDemo = () => {
    sessionStorage.setItem("demoRole", "Sector C Society Admin");
    router.push("/dashboard");
  };
  return (
    <main className="min-h-screen overflow-hidden bg-slate-950 text-slate-100">
      <nav className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-5 lg:px-10">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg border border-emerald-400/30 bg-emerald-400/10"><Zap className="h-5 w-5 text-emerald-400" /></div>
          <div><p className="text-sm font-black tracking-[.22em]">ECHO-GRID</p><p className="text-[10px] text-slate-500">Private Society Microgrid OS</p></div>
        </div>
        <button onClick={loginDemo} className="inline-flex items-center gap-2 rounded-lg bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-300">Launch Live Demo <ArrowRight className="h-4 w-4" /></button>
      </nav>

      <section className="relative mx-auto grid max-w-[1440px] gap-10 px-6 pb-16 pt-14 lg:grid-cols-[1.15fr_.85fr] lg:px-10 lg:pt-20">
        <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-emerald-500/5 blur-[100px]" />
        <div className="relative">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-sky-400/20 bg-sky-400/5 px-3 py-1.5 text-xs font-semibold text-sky-300">Pakistan 2026 Net-Billing Solution <span className="text-slate-600">•</span> Behind-the-Master-Meter B2B</div>
          <h1 className="max-w-3xl text-5xl font-black leading-[1.02] tracking-tight text-white lg:text-7xl">The Airbnb of <span className="text-emerald-400">Electricity</span> for Private Societies.</h1>
          <p className="mt-7 max-w-2xl text-lg leading-8 text-slate-400">NEPRA&apos;s 2026 net-billing slashed rooftop solar buyback to <strong className="text-amber-300">Rs. 11/kWh</strong>, while peak grid power reached <strong className="text-rose-400">Rs. 65/kWh</strong>. Echo-Grid&apos;s autonomous agents clear surplus locally—with <strong className="text-slate-200">zero WAPDA approval required</strong>.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={loginDemo} className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-6 py-4 text-sm font-bold text-slate-950 shadow-[0_12px_40px_rgba(52,211,153,.18)] hover:bg-emerald-300">One-Click Society Admin Login <ArrowRight className="h-4 w-4" /></button>
            <a href="#economics" className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/60 px-6 py-4 text-sm font-semibold text-slate-200 hover:border-slate-600">See Unit Economics <ChevronDown className="h-4 w-4" /></a>
          </div>
        </div>
        <div className="relative hidden items-center justify-center lg:flex">
          <div className="absolute h-72 w-72 rounded-full border border-emerald-400/10" />
          <div className="absolute h-56 w-56 rounded-full border border-dashed border-sky-400/20" />
          <div className="grid h-44 w-44 place-items-center rounded-full border border-emerald-400/30 bg-slate-900/80 shadow-[0_0_80px_rgba(52,211,153,.12)]"><Zap className="h-16 w-16 text-emerald-400" /></div>
          {["Solar Villa","Plaza 4-B","Jamia Masjid","Society Hub"].map((name,i) => (
            <div key={name} className="absolute rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300" style={{transform:`translate(${i===0?'-190px,-130px':i===1?'190px,-130px':i===2?'-190px,150px':'190px,150px'})`}}>{name}</div>
          ))}
        </div>
      </section>

      <section id="economics" className="border-y border-slate-800/80 bg-slate-900/30 py-10">
        <div className="mx-auto max-w-[1440px] px-6 lg:px-10">
          <div className="grid gap-px overflow-hidden rounded-2xl border border-slate-800 bg-slate-800 sm:grid-cols-3">
            {[["Export to Grid","Rs. 11","/kWh","text-amber-400"],["Peak Grid / Diesel","Rs. 65–95","/kWh","text-rose-400"],["Echo-Grid P2P","Rs. 40","/kWh","text-emerald-400"]].map(([title,value,unit,color])=>(
              <div key={title} className="bg-slate-950 p-6"><p className="text-xs font-semibold text-slate-500">{title}</p><p className={`mt-2 font-mono text-3xl font-bold ${color}`}>{value}<span className="ml-1 text-sm text-slate-500">{unit}</span></p></div>
            ))}
          </div>
          <div className="mt-5 overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
            <div className="flex h-16"><div className="flex w-[76.25%] items-center px-5 bg-emerald-500/90 text-slate-950"><div><b>Rs. 30.50</b><p className="text-[10px]">Seller Net • 2.77x gain</p></div></div><div className="flex w-[20%] items-center px-4 bg-sky-500 text-slate-950"><div><b>Rs. 8.00</b><p className="text-[10px]">Society Transit</p></div></div><div className="flex w-[3.75%] min-w-10 items-center justify-center bg-violet-500" title="Rs. 1.50 Echo-Grid Commission"><Zap className="h-4 w-4 text-white" /></div></div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1440px] px-6 py-16 lg:px-10">
        <p className="text-xs font-bold tracking-[.2em] text-emerald-400">AGENTIC AI &amp; MULTIMODAL ARCHITECTURE</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[{icon:Bot,title:"Prosumer & Consumer Agents",text:"15-minute solar forecasting and bilateral negotiation under resident battery and price guardrails.",color:"text-emerald-400"},{icon:ShieldCheck,title:"Grid-Guardian Checker",text:"Live Kirchhoff auditing, kunda theft isolation, and 80% transformer thermal protection.",color:"text-violet-400"},{icon:Sun,title:"VLM Bill Onboarding",text:"Audit PESCO or LESCO bills and auto-configure 2026 net-billing guardrails.",color:"text-amber-400"},{icon:Mic2,title:"Urdu & English Voice",text:'Natural spoken control, including “Meri battery 40% se neeche na jaye”.',color:"text-sky-400"}].map(({icon:Icon,title,text,color})=>(
            <div key={title} className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"><Icon className={`h-5 w-5 ${color}`} /><h3 className="mt-4 text-sm font-bold text-white">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-400">{text}</p></div>
          ))}
        </div>
      </section>
    </main>
  );
}
