"use client";

import { useState } from "react";
import { History } from "lucide-react";
import type { AgentLog } from "@/types/grid";

type Filter = "ALL" | "GRID_GUARDIAN" | "PROSUMER" | "CONSUMER";

interface Props {
  logs: AgentLog[];
  title?: string;
  subtitle?: string;
  showAgentFilters?: boolean;
  emptyMessage?: string;
}

export default function AgentReasoningTerminal({
  logs,
  title = "Society Network Transaction History",
  subtitle,
  showAgentFilters = true,
  emptyMessage = "No transactions recorded yet.",
}: Props) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const visible =
    !showAgentFilters || filter === "ALL"
      ? logs
      : logs.filter((log) => log.agent === filter);

  return (
    <section className="solis-card h-full">
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: "var(--solis-border)" }}
      >
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-cyan-500" />
          <div>
            <h2 className="text-xs font-bold">{title}</h2>
            {subtitle && <p className="text-[10px] solis-muted">{subtitle}</p>}
          </div>
        </div>
        <span className="font-mono text-[10px] solis-muted">
          {visible.length} record{visible.length === 1 ? "" : "s"}
        </span>
      </div>

      {showAgentFilters && (
        <div
          className="flex flex-wrap gap-1 border-b px-3 py-2"
          style={{ borderColor: "var(--solis-border)" }}
        >
          {(["ALL", "GRID_GUARDIAN", "PROSUMER", "CONSUMER"] as Filter[]).map((item) => (
            <button
              type="button"
              key={item}
              onClick={() => setFilter(item)}
              className={`cursor-pointer rounded px-2 py-1 text-[9px] font-bold transition ${
                filter === item
                  ? "bg-orange-500/10 text-orange-500"
                  : "solis-muted hover:text-[var(--solis-text)]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      )}

      <div className="max-h-[460px] min-h-[260px] overflow-y-auto p-3 font-mono text-[10px] sm:h-[360px]">
        {visible.length === 0 ? (
          <div className="grid h-full min-h-[200px] place-items-center text-center solis-muted">
            <p className="max-w-sm leading-5">{emptyMessage}</p>
          </div>
        ) : (
          visible.map((log, i) => {
            const agentClass =
              log.agent === "PROSUMER" || log.agent === "PROSUMER_14A"
                ? "bg-emerald-500/10 text-emerald-500"
                : log.agent === "CONSUMER"
                  ? "bg-cyan-500/10 text-cyan-500"
                  : log.agent === "VOICE_AGENT" || log.agent === "BILL_AUDITOR"
                    ? "bg-amber-500/10 text-amber-500"
                    : "bg-violet-500/10 text-violet-500";
            return (
              <div
                key={log.id ?? `${log.time}-${log.action}-${i}`}
                className="flex flex-col gap-1.5 border-b py-2.5 leading-5 sm:grid sm:grid-cols-[44px_112px_116px_1fr] sm:gap-2"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <div className="flex flex-wrap items-center gap-1.5 sm:contents">
                  <span className="solis-muted">{log.time}</span>
                  <span className={`h-fit w-fit rounded px-1.5 py-0.5 ${agentClass}`}>
                    {log.agent}
                  </span>
                  <span className="truncate font-semibold text-orange-500">{log.action}</span>
                </div>
                <span className="break-words text-[11px] sm:text-[10px]">{log.message}</span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
