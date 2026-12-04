"use client";

import { useState } from "react";
import { History } from "lucide-react";
import type { AgentLog, AgentToolCallReceipt } from "@/types/grid";

type Filter = "ALL" | "GRID_GUARDIAN" | "PROSUMER" | "CONSUMER";

interface Props {
  logs: AgentLog[];
  title?: string;
  subtitle?: string;
  showAgentFilters?: boolean;
  emptyMessage?: string;
  spotlight?: boolean;
}

export default function AgentReasoningTerminal({
  logs,
  title = "Society Network Transaction History",
  subtitle,
  showAgentFilters = true,
  emptyMessage = "No transactions recorded yet.",
  spotlight = false,
}: Props) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const visible =
    !showAgentFilters || filter === "ALL"
      ? logs
      : logs.filter((log) => log.agent === filter);

  return (
    <section data-tour-target="agent-terminal" className={`solis-card h-full transition-shadow ${spotlight ? "relative z-50 ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-950 shadow-[0_0_30px_rgba(34,211,238,.18)]" : ""}`}>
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
            const rawToolCalls = log.receipt?.tool_calls;
            const toolCalls: AgentToolCallReceipt[] = Array.isArray(rawToolCalls)
              ? rawToolCalls
              : rawToolCalls && typeof rawToolCalls === "object"
                ? (Object.values(rawToolCalls) as AgentToolCallReceipt[])
                : [];
            return (
              <div
                key={log.id ?? `${log.time}-${log.action}-${i}`}
                className="border-b py-2.5"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <div className="flex min-w-0 flex-col gap-1.5 leading-5 sm:grid sm:grid-cols-[44px_112px_116px_minmax(0,1fr)] sm:gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:contents">
                    <span className="solis-muted">{log.time}</span>
                    <span className={`h-fit w-fit rounded px-1.5 py-0.5 ${agentClass}`}>
                      {log.agent}
                    </span>
                    <span className="truncate font-semibold text-orange-500">{log.action}</span>
                  </div>
                  <span className="min-w-0 break-words text-[11px] sm:text-[10px]">{log.message}</span>
                </div>
                {log.transaction && (
                  <section className="mt-2 min-w-0 rounded-lg border p-2.5" style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-[9px] font-bold text-emerald-500">Settled energy transaction</p>
                      <p className="font-mono text-[8px] solis-muted">{log.time} • Transformer {log.transaction.transformer_load_pct.toFixed(1)}%</p>
                    </div>
                    <p className="mt-1 break-words text-[10px] font-semibold">
                      {log.transaction.seller_name} <span className="text-orange-500">sold to</span> {log.transaction.buyer_name}
                    </p>
                    <dl className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {[
                        { label: "Energy", value: `${log.transaction.energy_kwh.toFixed(4)} kWh` },
                        { label: "Price", value: `Rs ${log.transaction.price_per_kwh_pkr.toFixed(2)}/kWh` },
                        { label: "Buyer paid", value: `Rs ${log.transaction.buyer_paid_pkr.toFixed(4)}` },
                        { label: "Seller received", value: `Rs ${log.transaction.seller_received_pkr.toFixed(4)}` },
                        { label: "Society received", value: `Rs ${log.transaction.society_received_pkr.toFixed(4)} • Rs ${log.transaction.society_fee_per_kwh_pkr.toFixed(2)}/kWh` },
                        { label: "Echo-Grid received", value: `Rs ${log.transaction.platform_received_pkr.toFixed(4)} • Rs ${log.transaction.platform_fee_per_kwh_pkr.toFixed(2)}/kWh` },
                        { label: "Society total to date", value: `Rs ${log.transaction.society_revenue_total_pkr.toFixed(4)}` },
                      ].map(item => (
                        <div key={item.label} className={`min-w-0 rounded-md p-1.5 ${item.label === "Society received" ? "bg-cyan-500/10" : "bg-white/[.03]"}`}>
                          <dt className="text-[7px] solis-muted">{item.label}</dt>
                          <dd className={`mt-0.5 break-words font-mono text-[8px] font-bold ${item.label === "Society received" ? "text-cyan-500" : ""}`}>{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-1.5 text-[8px] solis-muted">Buyer payment reconciles to seller proceeds + Society transit + Echo-Grid fee.</p>
                  </section>
                )}
                {log.receipt && (
                  <details className="mt-2 rounded-lg border px-3 py-2 text-[9px]" style={{ borderColor: "var(--solis-border)" }}>
                    <summary className="cursor-pointer font-bold text-cyan-500">
                      Tool-call receipt • {toolCalls.length} tool call{toolCalls.length === 1 ? "" : "s"} • {log.receipt.status}
                    </summary>
                    <div className="mt-2 space-y-2 leading-4">
                      <p><b>Agent:</b> {log.receipt.agent} · <b>At:</b> {log.receipt.timestamp}</p>
                      <p><b>Rationale:</b> {log.receipt.rationale}</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <p className="font-bold text-slate-400">Inputs</p>
                          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-black/10 p-2">{JSON.stringify(log.receipt.inputs ?? {}, null, 2)}</pre>
                        </div>
                        <div>
                          <p className="font-bold text-slate-400">Outputs</p>
                          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-black/10 p-2">{JSON.stringify(log.receipt.outputs ?? {}, null, 2)}</pre>
                        </div>
                      </div>
                      {toolCalls.map((call, callIndex) => (
                        <details key={`${call.tool_name}-${callIndex}`} className="rounded border p-2" style={{ borderColor: "var(--solis-border)" }}>
                          <summary className="cursor-pointer font-semibold">{call.tool_name} · {call.status}</summary>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify(call.inputs ?? {}, null, 2)}</pre>
                            <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify(call.outputs ?? {}, null, 2)}</pre>
                          </div>
                        </details>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
