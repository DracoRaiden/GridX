"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  History,
  LayoutDashboard,
  Mic,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import type { DashboardView } from "@/lib/dashboard";

const items: Array<{
  id: DashboardView;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<"resident" | "manager">;
}> = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard, roles: ["resident"] },
  { id: "simulator", label: "Try it Yourself", icon: Play, roles: ["resident"] },
  { id: "nodes", label: "Control Center", icon: SlidersHorizontal, roles: ["manager"] },
  { id: "agents", label: "Transaction History", icon: History, roles: ["resident", "manager"] },
  { id: "bill-audit", label: "Electricity Bill", icon: FileText, roles: ["resident"] },
  { id: "assistant", label: "Talk to Assistant", icon: Mic, roles: ["resident"] },
  { id: "docs", label: "Help and Walkthrough", icon: BookOpen, roles: ["resident"] },
];

export default function SolisSidebar({
  active,
  onNavigate,
  role = "resident",
  residentName,
}: {
  active: DashboardView;
  onNavigate: (view: DashboardView) => void;
  role?: "resident" | "manager";
  residentName?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const visibleItems = items.filter((item) => item.roles.includes(role));

  return (
    <aside
      data-collapsed={collapsed}
      className={`solis-sidebar solis-sidebar-shell flex shrink-0 flex-col border-r transition-[width] duration-300 ${
        collapsed ? "w-[68px]" : "w-[228px]"
      }`}
    >
      <Link
        href="/"
        className="flex h-[64px] cursor-pointer items-center gap-2.5 border-b px-4 transition hover:opacity-90"
        style={{ borderColor: "var(--solis-border)" }}
        title="Echo-GRID home"
      >
        <LogoMark className="h-9 w-9 shrink-0" />
        {!collapsed && (
          <span className="leading-tight">
            <b className="block text-[15px] font-black tracking-tight">
              Echo<span className="text-orange-500">-GRID</span>
            </b>
            <span className="block max-w-[140px] truncate text-[9px] solis-muted">
              {role === "manager" ? "Society Manager" : residentName || "Residential User"}
            </span>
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

      <div className="space-y-1 border-t p-2" style={{ borderColor: "var(--solis-border)" }}>
        <Link
          href="/demo"
          title="Switch Role"
          className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs solis-muted transition hover:bg-white/5 hover:text-orange-400 ${
            collapsed ? "justify-center" : ""
          }`}
        >
          <ArrowLeftRight className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Switch Role</span>}
        </Link>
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
