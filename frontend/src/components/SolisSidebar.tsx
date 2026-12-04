"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Bot, ChevronLeft, ChevronRight, LayoutDashboard, ListTree, Mic, Play, Sun } from "lucide-react";
import type { DashboardView } from "@/lib/dashboard";

const items: Array<{ id: DashboardView; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Microgrid Overview", icon: LayoutDashboard },
  { id: "simulator", label: "Day Simulation Demo", icon: Play },
  { id: "nodes", label: "Society Nodes & Devices", icon: ListTree },
  { id: "agents", label: "Agent Ops & O&M", icon: Bot },
  { id: "bill-audit", label: "Bill Audit & Urdu AI", icon: Mic },
  { id: "docs", label: "Help & Walkthrough", icon: BookOpen },
];

export default function SolisSidebar({ active, onNavigate, resident = false }: { active: DashboardView; onNavigate: (view: DashboardView) => void; resident?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const visibleItems = items.filter(item => !resident || !["nodes", "agents"].includes(item.id));
  return (
    <aside data-collapsed={collapsed} className={`solis-sidebar solis-sidebar-shell flex shrink-0 flex-col border-r transition-[width] duration-300 ${collapsed ? "w-[68px]" : "w-[220px]"}`}>
      <Link href="/" className="flex h-[72px] items-center gap-3 border-b px-4" style={{ borderColor: "var(--solis-border)" }} title="Echo-Grid home">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Sun className="h-5 w-5" /></span>
        {!collapsed && <span><span className="block text-sm font-black tracking-[.14em]">echo-grid</span><span className="block text-[9px] solis-muted">Society Microgrid OS</span></span>}
      </Link>
      <nav className="flex-1 space-y-1 px-2 py-4">
        {!collapsed && <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[.16em] solis-muted">Workspace</p>}
        {visibleItems.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => onNavigate(id)} title={label} aria-label={label} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-xs font-semibold transition ${active === id ? "border-orange-500/55 bg-orange-500/10 text-orange-400" : "border-transparent solis-muted hover:border-[var(--solis-border)] hover:text-[var(--solis-text)]"}`}>
            <Icon className="h-4 w-4 shrink-0" />{!collapsed && <span>{label}</span>}
          </button>
        ))}
      </nav>
      <div className="space-y-2 border-t p-2" style={{ borderColor: "var(--solis-border)" }}>
        <Link href="/voice-agent" title="Voice Agent" className={`flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-xs font-semibold solis-muted hover:border-orange-500/40 hover:text-orange-400 ${collapsed ? "justify-center" : ""}`}><Mic className="h-4 w-4 shrink-0" />{!collapsed && <span>Voice Agent</span>}</Link>
        <button onClick={() => setCollapsed(value => !value)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-xs solis-muted hover:bg-black/5 ${collapsed ? "justify-center" : ""}`} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>{collapsed ? <ChevronRight className="h-4 w-4" /> : <><ChevronLeft className="h-4 w-4" /><span>Collapse menu</span></>}</button>
      </div>
    </aside>
  );
}
