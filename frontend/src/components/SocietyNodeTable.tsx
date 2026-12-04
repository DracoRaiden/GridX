"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Search, ZoomIn } from "lucide-react";
import type { GridState, HousesState } from "@/types/grid";
import { getSocietyNodes, type HouseNameOverrides, type SocietyNode, weatherFor } from "@/lib/societyNodes";

type StatusFilter = "Total" | "Online" | "Alarm / Kunda" | "Offline";
type RoleFilter = "All" | "Prosumer" | "Consumer" | "Community";

function matchesIsolatedNode(node: SocietyNode, isolatedNode: string | null): boolean {
  const target = (isolatedNode || "").trim().toLowerCase();
  if (!target) return false;
  const candidates = [node.id, node.nodeId, node.name].map(value => value.trim().toLowerCase());
  return candidates.some(candidate => candidate === target || target.includes(candidate));
}

export default function SocietyNodeTable({
  grid,
  houses,
  firebaseConnected,
  onInspect,
  houseNameOverrides,
}: {
  grid: GridState;
  houses: HousesState;
  firebaseConnected: boolean;
  onInspect: (id: string) => void;
  houseNameOverrides?: HouseNameOverrides;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("Total");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("All");
  const [search, setSearch] = useState("");
  const nodes = useMemo(
    () => getSocietyNodes(houses, grid, houseNameOverrides),
    [houses, grid, houseNameOverrides]
  );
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
      <header className="flex flex-col gap-3 border-b p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4" style={{ borderColor: "var(--solis-border)" }}>
        <div>
          <h2 className="text-sm font-bold">Society Nodes &amp; Devices</h2>
          <p className="mt-1 text-[10px] solis-muted">Live contract nodes and clearly identified simulated neighbors</p>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <label className="relative min-w-0 flex-1 sm:flex-none">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 solis-muted" />
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search house, plaza, or node ID..." className="solis-input h-9 w-full rounded-lg pl-8 pr-2 text-xs outline-none focus:border-orange-500 sm:w-56 sm:text-[10px]" />
          </label>
          <select value={roleFilter} onChange={event => setRoleFilter(event.target.value as RoleFilter)} className="solis-input h-9 shrink-0 rounded-lg px-2 text-xs outline-none sm:text-[10px]">
            <option>All</option>
            <option>Prosumer</option>
            <option>Consumer</option>
            <option>Community</option>
          </select>
        </div>
      </header>
      <div className="flex flex-wrap gap-1.5 border-b p-3 sm:gap-2" style={{ borderColor: "var(--solis-border)" }}>{filters.map(({ name, count }) => <button type="button" key={name} onClick={() => setStatusFilter(name)} className={`cursor-pointer rounded-full border px-3 py-1.5 text-[10px] font-semibold sm:text-[9px] ${statusFilter === name ? "border-orange-500/60 bg-orange-500/10 text-orange-500" : name === "Alarm / Kunda" && count > 0 ? "border-red-500/50 bg-red-500/10 text-red-500" : "solis-muted"}`}>{name} ({count})</button>)}</div>

      {/* Mobile Card List */}
      <div className="divide-y md:hidden" style={{ borderColor: "var(--solis-border)" }}>
        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs solis-muted">No nodes match these filters.</p>
        ) : (
          filtered.map((node) => {
            const alarm = isAlarm(node.id);
            const online = node.source === "NEIGHBOR SYNC" || firebaseConnected;
            return (
              <div key={`m-${node.id}`} className="space-y-2.5 p-3.5" style={{ borderColor: "var(--solis-border)" }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{node.name} <span className="font-normal solis-muted">• {node.nodeId}</span></p>
                    <p className="truncate text-[10px] solis-muted">{node.subtitle} • {node.source}</p>
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-[9px] font-bold ${alarm ? "bg-red-500/10 text-red-500" : online ? "bg-emerald-500/10 text-emerald-500" : "bg-slate-500/10 solis-muted"}`}>
                    <i className={`h-1.5 w-1.5 rounded-full ${alarm ? "bg-red-500" : online ? "bg-emerald-500" : "bg-slate-400"}`} />
                    {alarm ? "ALARM" : online ? "ONLINE" : "STANDBY"}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl border p-2.5 text-[10px]" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                  <div>
                    <span className="block text-[9px] solis-muted">PV / Load</span>
                    <span className="font-mono font-bold"><span className="text-orange-500">{node.solarKw.toFixed(1)}</span>/{node.loadKw.toFixed(1)} kW</span>
                  </div>
                  <div>
                    <span className="block text-[9px] solis-muted">Battery</span>
                    <span className="font-mono font-bold">{node.batteryPct.toFixed(0)}%</span>
                  </div>
                  <div>
                    <span className="block text-[9px] solis-muted">Daily Value</span>
                    <span className="font-mono font-bold text-emerald-500">Rs. {node.dailyValuePkr.toFixed(0)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onInspect(node.id)}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-orange-500/40 px-3 py-2 text-[11px] font-semibold text-orange-500 transition hover:bg-orange-500/10"
                >
                  <ZoomIn className="h-3.5 w-3.5" />Inspect &amp; Zoom
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[900px] text-left text-[10px]">
          <thead className="solis-muted"><tr>{["Status","Node Name & ID","Weather","Live PV / Load (kW)","Battery","Daily P2P / Savings","Operation"].map(column => <th key={column} className="px-4 py-3 font-semibold">{column}</th>)}</tr></thead>
          <tbody>{filtered.map(node => {
            const alarm = isAlarm(node.id);
            const online = node.source === "NEIGHBOR SYNC" || firebaseConnected;
            return <tr key={node.id} className="border-t transition hover:bg-orange-500/[.035]" style={{ borderColor: "var(--solis-border)" }}>
              <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[8px] font-bold ${alarm ? "bg-red-500/10 text-red-500" : online ? "bg-emerald-500/10 text-emerald-500" : "bg-slate-500/10 solis-muted"}`}><i className={`h-1.5 w-1.5 rounded-full ${alarm ? "bg-red-500" : online ? "bg-emerald-500" : "bg-slate-400"}`} />{alarm ? "ALARM" : online ? "ONLINE" : "STANDBY"}</span></td>
              <td className="px-4 py-3"><b>{node.name}</b><span className="ml-2 solis-muted">{node.nodeId}</span><p className="mt-0.5 text-[8px] solis-muted">{node.subtitle} • {node.source}</p></td>
              <td className="px-4 py-3 solis-muted">{weatherFor(grid)}</td><td className="px-4 py-3 font-mono"><span className="text-orange-500">{node.solarKw.toFixed(2)}</span> / {node.loadKw.toFixed(2)}</td><td className="px-4 py-3 font-mono">{node.batteryPct.toFixed(0)}%</td><td className="px-4 py-3 font-mono text-emerald-500">Rs. {node.dailyValuePkr.toFixed(0)}</td>
              <td className="px-4 py-3"><button type="button" onClick={() => onInspect(node.id)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-orange-500/40 px-2.5 py-1.5 font-semibold text-orange-500 hover:bg-orange-500/10"><ZoomIn className="h-3 w-3" />Inspect &amp; Zoom</button></td>
            </tr>;
          })}{filtered.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center solis-muted">No nodes match these filters.</td></tr>}</tbody>
        </table>
      </div>
      <p className="border-t px-3.5 py-3 text-[9px] leading-4 solis-muted sm:px-4" style={{ borderColor: "var(--solis-border)" }}>* Daily consumption and returned energy are rough projections from the latest available kW reading (load × 24h; positive PV surplus × 12 daylight hours). They remain visible to the operator while a node is offline, but are not meter-verified totals.</p>
    </section>
  );
}
