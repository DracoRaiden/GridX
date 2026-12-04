"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  History,
  LayoutDashboard,
  Mic,
  Play,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import type { DashboardView } from "@/lib/dashboard";

const items: Array<{
  id: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "simulator", label: "Try it Yourself", icon: Play },
  { id: "nodes", label: "Control Center", icon: SlidersHorizontal, adminOnly: true },
  { id: "agents", label: "Transaction History", icon: History },
  { id: "bill-audit", label: "Electricity Bill", icon: FileText },
  { id: "assistant", label: "Talk to Assistant", icon: Mic },
  { id: "docs", label: "Help and Walkthrough", icon: BookOpen },
];

export default function SolisSidebar({
  active,
  onNavigate,
  resident = false,
}: {
  active: DashboardView;
  onNavigate: (view: DashboardView) => void;
  resident?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const visibleItems = items.filter((item) => !resident || !item.adminOnly);

  return (
    <aside
      data-collapsed={collapsed}
      className={`solis-sidebar solis-sidebar-shell flex shrink-0 flex-col border-r transition-[width] duration-300 ${
        collapsed ? "w-[68px]" : "w-[228px]"
      }`}
    >
      <Link
        href="/"
        className="flex h-[72px] cursor-pointer items-center gap-3 border-b px-4"
        style={{ borderColor: "var(--solis-border)" }}
        title="Echo-Grid home"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500">
          <Sun className="h-5 w-5" />
        </span>
        {!collapsed && (
          <span>
            <span className="block text-sm font-black tracking-[.14em]">echo-grid</span>
            <span className="block text-[9px] solis-muted">Society Microgrid OS</span>
          </span>
        )}
      </Link>

      <nav className="flex-1 space-y-1 px-2 py-4">
        {!collapsed && (
          <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[.16em] solis-muted">
            Navigation
          </p>
        )}
        {visibleItems.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            onClick={() => onNavigate(id)}
            title={label}
            aria-label={label}
            className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-left text-xs font-semibold transition ${
              active === id
                ? "border-orange-500/55 bg-orange-500/10 text-orange-400"
                : "border-transparent solis-muted hover:border-[var(--solis-border)] hover:bg-white/5 hover:text-[var(--solis-text)]"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed && <span>{label}</span>}
          </button>
        ))}
      </nav>

      <div className="border-t p-2" style={{ borderColor: "var(--solis-border)" }}>
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs solis-muted transition hover:bg-white/5 hover:text-[var(--solis-text)] ${
            collapsed ? "justify-center" : ""
          }`}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Collapse menu</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
