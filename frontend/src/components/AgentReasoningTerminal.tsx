"use client";

import { useState } from "react";
import { Terminal } from "lucide-react";
import type { AgentLog } from "@/types/grid";

type Filter = "ALL" | "GRID_GUARDIAN" | "PROSUMER" | "CONSUMER";

export default function AgentReasoningTerminal({ logs }: { logs: AgentLog[] }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const visible = filter === "ALL" ? logs : logs.filter(log => log.agent === filter);
  return (
    <section className="solis-card h-full">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--solis-border)" }}><div className="flex items-center gap-2"><Terminal className="h-4 w-4 text-cyan-500" /><h2 className="text-xs font-bold">Agent Reasoning Terminal</h2></div><span className="h-2 w-2 rounded-full bg-emerald-500" /></div>
      <div className="flex flex-wrap gap-1 border-b px-3 py-2" style={{ borderColor: "var(--solis-border)" }}>{(["ALL","GRID_GUARDIAN","PROSUMER","CONSUMER"] as Filter[]).map(item => <button key={item} onClick={() => setFilter(item)} className={`rounded px-2 py-1 text-[9px] font-bold ${filter === item ? "bg-orange-500/10 text-orange-500" : "solis-muted hover:text-[var(--solis-text)]"}`}>{item}</button>)}</div>
      <div className="h-[286px] overflow-y-auto p-3 font-mono text-[10px]">
        {visible.length === 0 ? <div className="grid h-full place-items-center text-center solis-muted"><p>Click Step +30m or Auto-Play to watch the agents negotiate live.</p></div> : visible.map((log, i) => {
          const agentClass = log.agent === "PROSUMER" ? "bg-emerald-500/10 text-emerald-500" : log.agent === "CONSUMER" ? "bg-cyan-500/10 text-cyan-500" : "bg-violet-500/10 text-violet-500";
          return <div key={log.id ?? `${log.time}-${log.action}-${i}`} className="grid grid-cols-[42px_110px_88px_1fr] gap-2 border-b py-2 leading-5" style={{ borderColor: "var(--solis-border)" }}><span className="solis-muted">{log.time}</span><span className={`h-fit w-fit rounded px-1.5 ${agentClass}`}>{log.agent}</span><span className="text-orange-500">{log.action}</span><span>{log.message}</span></div>;
        })}
      </div>
    </section>
  );
}
