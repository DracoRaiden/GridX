"use client";

import { useState } from "react";
import { Terminal } from "lucide-react";
import type { AgentLog } from "@/types/grid";

type Filter = "ALL" | "GRID_GUARDIAN" | "PROSUMER" | "CONSUMER";

export default function AgentReasoningTerminal({ logs }: { logs: AgentLog[] }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const visible = filter === "ALL" ? logs : logs.filter(log => log.agent === filter);
  return (
    <section className="h-full rounded-xl border border-slate-800/80 bg-slate-950/80">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3"><div className="flex items-center gap-2"><Terminal className="h-4 w-4 text-sky-400" /><h2 className="text-xs font-bold">Agent Reasoning Terminal</h2></div><span className="h-2 w-2 rounded-full bg-emerald-400" /></div>
      <div className="flex gap-1 border-b border-slate-800 px-3 py-2">{(["ALL","GRID_GUARDIAN","PROSUMER","CONSUMER"] as Filter[]).map(item => <button key={item} onClick={() => setFilter(item)} className={`rounded px-2 py-1 text-[9px] font-bold ${filter === item ? "bg-slate-700 text-white" : "text-slate-500 hover:text-slate-300"}`}>{item}</button>)}</div>
      <div className="h-[286px] overflow-y-auto p-3 font-mono text-[10px]">
        {visible.length === 0 ? <div className="grid h-full place-items-center text-center text-slate-600"><p>Click Step +30m or Auto-Play to watch the agents negotiate live.</p></div> : visible.map((log, i) => {
          const agentClass = log.agent === "PROSUMER" ? "bg-emerald-400/10 text-emerald-400" : log.agent === "CONSUMER" ? "bg-sky-400/10 text-sky-400" : "bg-violet-400/10 text-violet-300";
          return <div key={`${log.time}-${log.action}-${i}`} className="grid grid-cols-[42px_110px_88px_1fr] gap-2 border-b border-slate-900 py-2 leading-5"><span className="text-slate-600">{log.time}</span><span className={`h-fit w-fit rounded px-1.5 ${agentClass}`}>{log.agent}</span><span className="text-amber-300">{log.action}</span><span className="text-slate-300">{log.message}</span></div>;
        })}
      </div>
    </section>
  );
}
