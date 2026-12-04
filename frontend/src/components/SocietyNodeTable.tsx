"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Search, ZoomIn } from "lucide-react";
import type { GridState, HousesState } from "@/types/grid";
import { getSocietyNodes, type SocietyNode, weatherFor } from "@/lib/societyNodes";

type StatusFilter = "Total" | "Online" | "Alarm / Kunda" | "Offline";
type RoleFilter = "All" | "Prosumer" | "Consumer" | "Community";

function matchesIsolatedNode(node: SocietyNode, isolatedNode: string | null): boolean {
  const target = (isolatedNode || "").trim().toLowerCase();
  if (!target) return false;
  const candidates = [node.id, node.nodeId, node.name].map(value => value.trim().toLowerCase());
  return candidates.some(candidate => candidate === target || target.includes(candidate));
}

export default function SocietyNodeTable({ grid, houses, firebaseConnected, onInspect }: { grid: GridState; houses: HousesState; firebaseConnected: boolean; onInspect: (id: string) => void }) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Total");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("All");
  const [search, setSearch] = useState("");
  const nodes = useMemo(() => getSocietyNodes(houses, grid), [houses, grid]);
  const kundaDetected = grid.kunda_alert.detected;
  const isolatedLabel = grid.kunda_alert.isolated_node?.trim() || "Feeder Tap C";
  const leakSummary = `${isolatedLabel} · ${grid.kunda_alert.leak_kw.toFixed(1)} kW leak`;
  const kundaTooltip = grid.kunda_alert.explanation ? `${leakSummary} — ${grid.kunda_alert.explanation}` : leakSummary;
  const matchedNodeIds = useMemo(
    () => new Set(kundaDetected ? nodes.filter(node => matchesIsolatedNode(node, grid.kunda_alert.isolated_node)).map(node => node.id) : []),
    [kundaDetected, nodes, grid.kunda_alert.isolated_node]
  );
  const isFeederLevelAlarm = kundaDetected && matchedNodeIds.size === 0;
  const isAlarm = (id: string) => matchedNodeIds.has(id);
  const onlineCount = nodes.filter(node => node.source === "NEIGHBOR SYNC" || firebaseConnected).length;
  const alarmCount = matchedNodeIds.size + (isFeederLevelAlarm ? 1 : 0);
  const totalCount = nodes.length + (isFeederLevelAlarm ? 1 : 0);
  const filters: Array<{ name: StatusFilter; count: number }> = [{ name: "Total", count: totalCount }, { name: "Online", count: onlineCount }, { name: "Alarm / Kunda", count: alarmCount }, { name: "Offline", count: nodes.length - onlineCount }];
  const feederSearchMatch = `sector c feeder transformer distribution bus sec-xfmr-c ${isolatedLabel} kunda`.toLowerCase().includes(search.toLowerCase());
  const showFeederAlarmRow = isFeederLevelAlarm && (statusFilter === "Total" || statusFilter === "Alarm / Kunda") && (roleFilter === "All" || statusFilter === "Alarm / Kunda") && feederSearchMatch;
  const filtered = nodes.filter(node => {
    const statusMatch = statusFilter === "Total" || statusFilter === "Alarm / Kunda" && isAlarm(node.id) || statusFilter === "Online" && (node.source === "NEIGHBOR SYNC" || firebaseConnected) || statusFilter === "Offline" && node.source === "LIVE SYNC" && !firebaseConnected;
    const roleMatch = roleFilter === "All" || roleFilter.toLowerCase() === node.kind;
    const searchMatch = `${node.name} ${node.subtitle} ${node.nodeId}`.toLowerCase().includes(search.toLowerCase());
    return statusMatch && roleMatch && searchMatch;
  });
  return (
    <section className="solis-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4" style={{ borderColor: "var(--solis-border)" }}><div><h2 className="text-sm font-bold">Society Nodes &amp; Devices</h2><p className="mt-1 text-[10px] solis-muted">Live contract nodes and clearly identified simulated neighbors</p></div><div className="flex gap-2"><label className="relative"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 solis-muted" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search house, plaza, or node ID..." className="solis-input h-9 w-56 rounded-lg pl-8 pr-2 text-[10px] outline-none focus:border-orange-500" /></label><select value={roleFilter} onChange={event => setRoleFilter(event.target.value as RoleFilter)} className="solis-input rounded-lg px-2 text-[10px] outline-none"><option>All</option><option>Prosumer</option><option>Consumer</option><option>Community</option></select></div></header>
      <div className="flex flex-wrap gap-2 border-b p-3" style={{ borderColor: "var(--solis-border)" }}>{filters.map(({ name, count }) => <button key={name} onClick={() => setStatusFilter(name)} className={`rounded-full border px-3 py-1.5 text-[9px] font-semibold ${statusFilter === name ? "border-orange-500/60 bg-orange-500/10 text-orange-500" : name === "Alarm / Kunda" && count > 0 ? "border-red-500/50 bg-red-500/10 text-red-500" : "solis-muted"}`}>{name} ({count})</button>)}</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-[10px]">
          <thead className="solis-muted"><tr>{["Status","Node Name & ID","Weather","Live PV / Load (kW)","Battery","Daily P2P / Savings","Operation"].map(column => <th key={column} className="px-4 py-3 font-semibold">{column}</th>)}</tr></thead>
          <tbody>
            {showFeederAlarmRow && (
              <tr key="feeder-kunda-alarm" className="border-t bg-red-500/[.06] transition hover:bg-red-500/[.1]" style={{ borderColor: "var(--solis-border)" }}>
                <td className="px-4 py-3"><span title={kundaTooltip} className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2 py-1 text-[8px] font-bold text-red-500 alert-pulse"><i className="h-1.5 w-1.5 rounded-full bg-red-500" />ALARM</span></td>
                <td className="px-4 py-3"><b>Sector C Feeder / Transformer</b><span className="ml-2 solis-muted">SEC-XFMR-C</span><span title={kundaTooltip} className="ml-2 inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[8px] font-semibold text-red-500"><AlertTriangle className="h-2.5 w-2.5" />{leakSummary}</span><p className="mt-0.5 text-[8px] solis-muted">Distribution Bus • LIVE SYNC{grid.kunda_alert.explanation ? ` • ${grid.kunda_alert.explanation}` : ""}</p></td>
                <td className="px-4 py-3 solis-muted">{weatherFor(grid)}</td>
                <td className="px-4 py-3 font-mono"><span className="text-red-500">+{grid.kunda_alert.leak_kw.toFixed(1)} kW leak</span> / {grid.transformer_load_pct.toFixed(1)}%</td>
                <td className="px-4 py-3 font-mono text-red-500">ISOLATED</td>
                <td className="px-4 py-3 font-mono text-red-500">P2P Halted</td>
                <td className="px-4 py-3"><button onClick={() => onInspect("house_a")} className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 px-2.5 py-1.5 font-semibold text-red-500 hover:bg-red-500/10"><ZoomIn className="h-3 w-3" />Inspect &amp; Zoom</button></td>
              </tr>
            )}
            {filtered.map(node => {
            const alarm = isAlarm(node.id);
            const online = node.source === "NEIGHBOR SYNC" || firebaseConnected;
            return <tr key={node.id} className={`border-t transition ${alarm ? "bg-red-500/[.06] hover:bg-red-500/[.1]" : "hover:bg-orange-500/[.035]"}`} style={{ borderColor: "var(--solis-border)" }}>
              <td className="px-4 py-3"><span title={alarm ? kundaTooltip : undefined} className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[8px] font-bold ${alarm ? "bg-red-500/15 text-red-500 alert-pulse" : online ? "bg-emerald-500/10 text-emerald-500" : "bg-slate-500/10 solis-muted"}`}><i className={`h-1.5 w-1.5 rounded-full ${alarm ? "bg-red-500" : online ? "bg-emerald-500" : "bg-slate-400"}`} />{alarm ? "ALARM" : online ? "ONLINE" : "STANDBY"}</span></td>
              <td className="px-4 py-3"><b>{node.name}</b><span className="ml-2 solis-muted">{node.nodeId}</span>{alarm && <span title={kundaTooltip} className="ml-2 inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[8px] font-semibold text-red-500"><AlertTriangle className="h-2.5 w-2.5" />{leakSummary}</span>}<p className="mt-0.5 text-[8px] solis-muted">{node.subtitle} • {node.source}</p></td>
              <td className="px-4 py-3 solis-muted">{weatherFor(grid)}</td><td className="px-4 py-3 font-mono"><span className="text-orange-500">{node.solarKw.toFixed(2)}</span> / {node.loadKw.toFixed(2)}</td><td className="px-4 py-3 font-mono">{node.batteryPct.toFixed(0)}%</td><td className="px-4 py-3 font-mono text-emerald-500">Rs. {node.dailyValuePkr.toFixed(0)}</td>
              <td className="px-4 py-3"><button onClick={() => onInspect(node.id)} className="inline-flex items-center gap-1 rounded-lg border border-orange-500/40 px-2.5 py-1.5 font-semibold text-orange-500 hover:bg-orange-500/10"><ZoomIn className="h-3 w-3" />Inspect &amp; Zoom</button></td>
            </tr>;
          })}{filtered.length === 0 && !showFeederAlarmRow && <tr><td colSpan={7} className="px-4 py-10 text-center solis-muted">No nodes match these filters.</td></tr>}</tbody>
        </table>
      </div>
    </section>
  );
}
