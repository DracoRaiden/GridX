"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  History,
  LayoutDashboard,
  Menu,
  Mic,
  Play,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/Logo";
import type { DashboardView } from "@/lib/dashboard";

const items: Array<{
  id: DashboardView;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  roles: Array<"resident" | "manager">;
  primaryMobile?: boolean;
}> = [
  { id: "overview", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard, roles: ["resident"], primaryMobile: true },
  { id: "simulator", label: "Try it Yourself", shortLabel: "Try it", icon: Play, roles: ["resident"], primaryMobile: true },
  { id: "nodes", label: "Control Center", shortLabel: "Control", icon: SlidersHorizontal, roles: ["manager"], primaryMobile: true },
  { id: "agents", label: "Transaction History", shortLabel: "History", icon: History, roles: ["resident", "manager"], primaryMobile: false },
  { id: "bill-audit", label: "Electricity Bill", shortLabel: "Bill", icon: FileText, roles: ["resident"], primaryMobile: true },
  { id: "assistant", label: "Talk to Assistant", shortLabel: "Voice", icon: Mic, roles: ["resident"], primaryMobile: true },
  { id: "docs", label: "Help and Walkthrough", shortLabel: "Help", icon: BookOpen, roles: ["resident"], primaryMobile: false },
];

export default function SolisSidebar({
  active,
  onNavigate,
  role = "resident",
  residentName,
  mobileOpen = false,
  onMobileOpen,
  onMobileClose,
}: {
  active: DashboardView;
  onNavigate: (view: DashboardView) => void;
  role?: "resident" | "manager";
  residentName?: string;
  mobileOpen?: boolean;
  onMobileOpen?: () => void;
  onMobileClose?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const visibleItems = items.filter((item) => item.roles.includes(role));
  const mobileBarItems =
    role === "manager"
      ? visibleItems
      : visibleItems.filter((item) => item.primaryMobile);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMobileClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onMobileClose]);

  const handleSelect = (view: DashboardView) => {
    onNavigate(view);
    onMobileClose?.();
  };

  return (
    <>
      {/* Desktop & Tablet Collapsible Sidebar */}
      <aside
        data-collapsed={collapsed}
        className={`solis-sidebar solis-sidebar-shell sticky top-0 hidden h-screen shrink-0 flex-col border-r transition-[width] duration-300 md:flex ${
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

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4">
          {!collapsed && (
            <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[.16em] solis-muted">
              Navigation
            </p>
          )}
          {visibleItems.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              onClick={() => handleSelect(id)}
              title={label}
              aria-label={label}
              className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-left text-xs font-semibold transition ${
                active === id
                  ? "border-orange-500/55 bg-orange-500/10 text-orange-400"
                  : "border-transparent solis-muted hover:border-[var(--solis-border)] hover:bg-white/5 hover:text-[var(--solis-text)]"
              } ${collapsed ? "justify-center px-0" : ""}`}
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

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[65] md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => onMobileClose?.()}
            className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"
          />
          <aside
            className="solis-sidebar relative flex h-full w-[272px] max-w-[84vw] flex-col border-r shadow-2xl"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <div
              className="flex h-[60px] items-center justify-between gap-2 border-b px-4"
              style={{ borderColor: "var(--solis-border)" }}
            >
              <Link href="/" onClick={() => onMobileClose?.()} className="flex items-center gap-2.5">
                <LogoMark className="h-8 w-8 shrink-0" />
                <span className="leading-tight">
                  <b className="block text-sm font-black tracking-tight">
                    Echo<span className="text-orange-500">-GRID</span>
                  </b>
                  <span className="block max-w-[150px] truncate text-[10px] solis-muted">
                    {role === "manager" ? "Society Manager" : residentName || "Residential User"}
                  </span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => onMobileClose?.()}
                aria-label="Close menu"
                className="grid h-9 w-9 cursor-pointer place-items-center rounded-xl border solis-muted transition hover:text-orange-400"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[.16em] solis-muted">
                Navigation
              </p>
              {visibleItems.map(({ id, label, icon: Icon }) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => handleSelect(id)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-xs font-semibold transition ${
                    active === id
                      ? "border-orange-500/55 bg-orange-500/12 text-orange-400"
                      : "border-transparent solis-muted hover:border-[var(--solis-border)] hover:bg-white/5 hover:text-[var(--solis-text)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>

            <div className="border-t p-3 pb-safe" style={{ borderColor: "var(--solis-border)" }}>
              <Link
                href="/demo"
                onClick={() => onMobileClose?.()}
                className="flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-xs font-semibold solis-muted transition hover:border-orange-500/40 hover:text-orange-400"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <ArrowLeftRight className="h-4 w-4 shrink-0" />
                <span>Switch Role</span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile primary navigation"
        className="solis-sidebar pb-safe fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t px-1 pt-1.5 shadow-[0_-8px_24px_rgba(0,0,0,0.28)] backdrop-blur md:hidden"
        style={{ borderColor: "var(--solis-border)" }}
      >
        {mobileBarItems.map(({ id, shortLabel, label, icon: Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelect(id)}
              aria-label={label}
              className={`flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                isActive ? "text-orange-400" : "solis-muted hover:text-[var(--solis-text)]"
              }`}
            >
              <span
                className={`grid h-7 w-10 place-items-center rounded-full transition ${
                  isActive ? "bg-orange-500/15" : ""
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="truncate">{shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onMobileOpen?.()}
          aria-label="Open full navigation menu"
          className={`flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
            mobileOpen || active === "agents" && role === "resident" || active === "docs"
              ? "text-orange-400"
              : "solis-muted hover:text-[var(--solis-text)]"
          }`}
        >
          <span className="grid h-7 w-10 place-items-center rounded-full">
            <Menu className="h-4 w-4" />
          </span>
          <span className="truncate">More</span>
        </button>
      </nav>
    </>
  );
}
