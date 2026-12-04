"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BatteryCharging,
  BatteryLow,
  CheckCircle2,
  Coins,
  Cpu,
  FileSearch,
  Gauge,
  House,
  Mic,
  Play,
  ScanLine,
  Sparkles,
  Sun,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { clearSyncedBill, useSyncedBill } from "@/lib/billSync";
import { WEATHER_LOCATIONS, type BillAuditResponse, type DigitalTwinProfile, type FirebaseRootState, type WeatherLocation } from "@/types/grid";
import { useGridRealtime } from "@/hooks/useGridRealtime";
import type { DashboardView } from "@/lib/dashboard";
import type { ToastState } from "@/components/ToastBanner";
import type { ZoomLevel } from "@/components/HouseMicrogridStage";
import { getSocietyNodes } from "@/lib/societyNodes";
import SolisSidebar from "@/components/SolisSidebar";
import TopControlBar from "@/components/TopControlBar";
import SocietyOverviewCards from "@/components/SocietyOverviewCards";
import HouseMicrogridStage from "@/components/HouseMicrogridStage";
import HouseDailyBreakdown from "@/components/HouseDailyBreakdown";
import SocietyNodeTable from "@/components/SocietyNodeTable";
import ChaosControlBar from "@/components/ChaosControlBar";
import AgentReasoningTerminal from "@/components/AgentReasoningTerminal";
import StakeholderCards from "@/components/StakeholderCards";
import BillScannerModal from "@/components/BillScannerModal";
import ToastBanner from "@/components/ToastBanner";
import DaySimulationPanel from "@/components/DaySimulationPanel";
import DemoDocumentation from "@/components/DemoDocumentation";
import VoiceCommandBar from "@/components/VoiceCommandBar";
import GuidedTourOverlay, { type GuidedTourStep } from "@/components/GuidedTourOverlay";

const viewTitles: Record<DashboardView, string> = {
  overview: "Dashboard",
  simulator: "Try it Yourself",
  nodes: "Control Center",
  agents: "Transaction History",
  "bill-audit": "Electricity Bill",
  assistant: "Talk to Assistant",
  docs: "Help and Walkthrough",
};

function isDashboardView(value: string | null): value is DashboardView {
  return (
    value === "overview" ||
    value === "nodes" ||
    value === "agents" ||
    value === "bill-audit" ||
    value === "simulator" ||
    value === "assistant" ||
    value === "docs"
  );
}

function isWeatherLocation(value: string | null): value is WeatherLocation {
  return WEATHER_LOCATIONS.some(location => location === value);
}

export default function DashboardPage() {
  const realtime = useGridRealtime();
  const syncedBill = useSyncedBill();
  const [role, setRole] = useState<"resident" | "manager">("resident");
  const [view, setView] = useState<DashboardView>("overview");
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>("neighborhood");
  const [selectedNodeId, setSelectedNodeId] = useState("house_a");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [weatherLocation, setWeatherLocation] = useState<WeatherLocation>("Swabi");
  const [digitalTwinProfile, setDigitalTwinProfile] = useState<DigitalTwinProfile | null>(null);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [tourStartToken, setTourStartToken] = useState(0);
  const [guidedTourActive, setGuidedTourActive] = useState(false);
  const [guidedTourStep, setGuidedTourStep] = useState<GuidedTourStep | null>(null);
  const [toast, setToast] = useState<ToastState | null>(() =>
    isFirebaseConfigured ? null : { id: 0, type: "error", message: "Firebase is not configured; showing safe baseline telemetry." }
  );
  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ id: Date.now(), type, message });
  }, []);
  const handleBillAuditComplete = useCallback((result: BillAuditResponse) => {
    setDigitalTwinProfile(result.digital_twin_profile);
  }, []);
  const handleTourStateChange = useCallback((active: boolean, step: GuidedTourStep | null) => {
    setGuidedTourActive(active);
    setGuidedTourStep(step);
  }, []);
  const handleTourRestore = useCallback((state: FirebaseRootState) => {
    const cityKey = state.grid.weather?.city?.toLowerCase();
    const restoredCity: Record<string, WeatherLocation> = {
      swabi: "Swabi",
      peshawar: "Peshawar",
      lahore: "Lahore",
      islamabad: "Islamabad",
    };
    if (cityKey && restoredCity[cityKey]) setWeatherLocation(restoredCity[cityKey]);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      const paramRole = params.get("role");
      const savedRole = window.sessionStorage.getItem("demoRole") || "";
      const storedRole = window.localStorage.getItem("echogrid_role");

      let resolvedRole: "resident" | "manager" = "resident";
      if (paramRole === "manager" || paramRole === "admin") {
        resolvedRole = "manager";
      } else if (paramRole === "resident") {
        resolvedRole = "resident";
      } else if (storedRole === "manager" || storedRole === "resident") {
        resolvedRole = storedRole;
      } else if (/manager|admin|operator/i.test(savedRole)) {
        resolvedRole = "manager";
      }
      setRole(resolvedRole);

      const initialView = params.get("view");
      const initialNode = params.get("node");
      if (resolvedRole === "manager") {
        if (initialView === "agents") {
          setView("agents");
        } else {
          setView("nodes");
          setZoomLevel("neighborhood");
        }
      } else {
        if (initialView === "house" || initialView === "overview") {
          setView("overview");
        } else if (isDashboardView(initialView) && initialView !== "nodes") {
          setView(initialView);
        } else {
          setView("overview");
        }
      }

      if (initialNode && ["house_a", "house_b", "masjid", "house_c", "house_d", "house_e"].includes(initialNode)) {
        setSelectedNodeId(initialNode);
      }
      const savedTheme = window.localStorage.getItem("echo-grid-theme");
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      const savedWeatherLocation = window.localStorage.getItem("echo-grid-weather-location");
      if (isWeatherLocation(savedWeatherLocation)) setWeatherLocation(savedWeatherLocation);
      setPreferencesLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("echo-grid-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (preferencesLoaded) window.localStorage.setItem("echo-grid-weather-location", weatherLocation);
  }, [weatherLocation, preferencesLoaded]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const inspectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setZoomLevel("house");
    setView("nodes");
    window.history.replaceState(null, "", `/dashboard?view=nodes&node=${encodeURIComponent(nodeId)}`);
  };
  const selectNeighborhoodNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    window.history.replaceState(null, "", `/dashboard?view=nodes&node=${encodeURIComponent(nodeId)}`);
  };
  const goToView = useCallback((nextView: DashboardView) => {
    setView(nextView);
    setBillOpen(false);
  }, []);
  const handleBillSynced = useCallback((audit: BillAuditResponse) => {
    const targetNode = audit.target_house === "house_b" || (audit.role === "CONSUMER" && (audit.exported_solar_kwh ?? 0) <= 0)
      ? "house_b"
      : "house_a";
    setSelectedNodeId(targetNode);
    setView("overview");
    setBillOpen(false);
  }, []);
  const nodes = getSocietyNodes(realtime.houses, realtime.grid);
  const storedProfiles = [realtime.houses.house_a.digital_twin_profile, realtime.houses.house_b.digital_twin_profile]
    .filter((profile): profile is DigitalTwinProfile => profile != null)
    .sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at));
  const activeDigitalTwinProfile = digitalTwinProfile ?? storedProfiles[0] ?? null;
  const isManager = role === "manager";
  const isResident = !isManager;
  const dashboardTitle = viewTitles[view];

  // Single-residential-user house & last synced device telemetry (House 14-A by default, or synced consumer home)
  const residentNodeId =
    syncedBill?.audit.target_house === "house_b" ||
    (syncedBill?.audit.role === "CONSUMER" && (syncedBill.audit.exported_solar_kwh ?? 0) <= 0)
      ? "house_b"
      : "house_a";
  const residentIsHouseA = residentNodeId === "house_a";
  const residentHouse = residentIsHouseA ? realtime.houses.house_a : realtime.houses.house_b;
  const elapsedDayHours = Math.max(0.5, (realtime.grid.step_index + 1) * 0.5);
  const liveSolarKw = residentHouse.solar_kw;
  const liveLoadKw = residentHouse.load_kw;
  const liveBatteryPct = residentHouse.battery_pct;
  const liveMinGuardrail = residentIsHouseA ? realtime.houses.house_a.min_battery_guardrail : 20;
  const liveChargeKw =
    liveSolarKw > liveLoadKw && liveBatteryPct < 98 ? Math.max(0, liveSolarKw - liveLoadKw) : 0;
  const liveDischargeKw =
    liveLoadKw > liveSolarKw && liveBatteryPct > liveMinGuardrail
      ? Math.min(liveLoadKw - liveSolarKw, 1.2)
      : 0;
  const liveExportKw = Math.max(0, liveSolarKw - liveLoadKw - liveChargeKw);
  const liveImportKw = Math.max(0, liveLoadKw - liveSolarKw - liveDischargeKw);

  const syncedDailyYieldKwh = Number(
    (
      Math.max(
        liveSolarKw * Math.min(6.0, elapsedDayHours * 0.6),
        residentIsHouseA ? realtime.societyMetrics.total_kwh_traded + liveSolarKw * 0.5 : 0
      )
    ).toFixed(2)
  );
  const syncedConsumptionKwh = Number(
    Math.max(liveLoadKw * Math.min(12.0, elapsedDayHours * 0.65), liveLoadKw * 0.5).toFixed(2)
  );
  const syncedChargeKwh = Number(
    Math.max(liveChargeKw * 0.5, residentIsHouseA ? Math.max(0, (liveBatteryPct - 35) * 0.12) : 0).toFixed(2)
  );
  const syncedDischargeKwh = Number(
    Math.max(liveDischargeKw * 0.5, residentIsHouseA ? Math.max(0, (65 - liveBatteryPct) * 0.08) : liveLoadKw * 0.25).toFixed(2)
  );
  const syncedExportKwh = Number(
    (
      residentIsHouseA
        ? Math.max(realtime.societyMetrics.total_kwh_traded, liveExportKw * 0.5)
        : liveExportKw * 0.5
    ).toFixed(2)
  );
  const syncedImportKwh = Number(
    Math.max(
      liveImportKw * Math.min(8.0, elapsedDayHours * 0.5),
      !residentIsHouseA ? realtime.societyMetrics.total_kwh_traded : 0
    ).toFixed(2)
  );
  const lastSyncDisplay = realtime.lastUpdatedAt
    ? new Date(realtime.lastUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : realtime.grid.sim_time;

  // Filter Transaction History strictly to this residential user's own trades & actions
  const residentLogs = realtime.logs.filter((entry) => {
    const agent = (entry.agent || "").toUpperCase();
    const action = (entry.action || "").toUpperCase();
    const msg = (entry.message || "").toLowerCase();
    if (agent === "VOICE_AGENT" || agent === "BILL_AUDITOR") return true;
    if (residentIsHouseA) {
      if (agent === "PROSUMER" || agent === "PROSUMER_14A") return true;
      if (action === "P2P_SETTLED" && (msg.includes("house 14-a") || msg.includes("house_a"))) return true;
      if (action === "MASJID_DONATION") return true;
      return false;
    }
    if (agent === "CONSUMER") return true;
    if (action === "P2P_SETTLED" && (msg.includes("plaza 4-b") || msg.includes("shop 4-b") || msg.includes("house_b"))) return true;
    return false;
  });

  const syncedBillBanner = syncedBill ? (() => {
    const audit = syncedBill.audit;
    const syncedProsumer = audit.role === "PROSUMER" || audit.exported_solar_kwh > 0;
    const totalUnits = (audit.monthly_units_kwh ?? 0) > 0
      ? Number(audit.monthly_units_kwh)
      : audit.peak_units_kwh + audit.off_peak_units_kwh;
    const fmt = (value: number) => Math.round(value).toLocaleString("en-US", { maximumFractionDigits: 0 });
    return (
      <section className="relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-orange-500/15 p-4 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${syncedProsumer ? "bg-emerald-500/20 text-emerald-400" : "bg-orange-500/20 text-orange-400"}`}>
              {syncedProsumer ? <Sun className="h-5 w-5" /> : <Zap className="h-5 w-5" />}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />Synced Resident Bill
                </span>
                <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 font-mono text-[10px] font-semibold">
                  {audit.utility_provider} • {audit.billing_month}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${syncedProsumer ? "bg-teal-500/20 text-teal-300" : "bg-amber-500/20 text-amber-300"}`}>
                  {syncedProsumer ? "Solar Prosumer" : "Commercial Consumer"}
                </span>
              </div>
              <p className="mt-1 text-sm font-extrabold">
                {audit.consumer_name || (syncedProsumer ? "House 14-A (Solar Villa)" : "Plaza Shop 4-B (Workshop)")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBillOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/15 px-3 py-1.5 text-[10px] font-bold text-orange-400 transition hover:bg-orange-500/25"
            >
              <ScanLine className="h-3.5 w-3.5" />Re-scan Bill
            </button>
            <button
              type="button"
              onClick={() => {
                clearSyncedBill();
                notify("Cleared synced bill details");
              }}
              aria-label="Clear synced bill"
              title="Clear synced bill"
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-white/15 solis-muted transition hover:border-rose-500/50 hover:text-rose-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-amber-500/30 bg-slate-950/35 p-3">
            <div className="flex items-center justify-between text-[10px] font-semibold text-amber-300">
              <span>Monthly Utility Bill</span>
              <Coins className="h-3.5 w-3.5 text-amber-400" />
            </div>
            <p className="mt-1 font-mono text-base font-black">Rs. {fmt(audit.total_bill_pkr)}</p>
            <p className="text-[10px] solis-muted">Effective Rs. {audit.effective_tariff_pkr.toFixed(1)}/kWh</p>
          </div>

          <div className="rounded-xl border border-cyan-500/30 bg-slate-950/35 p-3">
            <div className="flex items-center justify-between text-[10px] font-semibold text-cyan-300">
              <span>Units &amp; Solar Export</span>
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
            </div>
            <p className="mt-1 font-mono text-base font-black">{totalUnits.toFixed(0)} kWh</p>
            <p className="text-[10px] solis-muted">
              {syncedProsumer
                ? `${audit.exported_solar_kwh} kWh exported • ${audit.peak_units_kwh} peak`
                : `${audit.peak_units_kwh} peak • ${audit.off_peak_units_kwh} off-peak`}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-slate-950/35 p-3">
            <div className="flex items-center justify-between text-[10px] font-semibold text-emerald-300">
              <span>{syncedProsumer ? "Echo-Grid Earnings Gain" : "Echo-Grid Monthly Savings"}</span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <p className="mt-1 font-mono text-base font-black text-emerald-400">
              {syncedProsumer ? "+" : ""}Rs. {fmt(audit.estimated_echogrid_monthly_savings_pkr)}/mo
            </p>
            <p className="text-[10px] solis-muted">
              {syncedProsumer ? `Recovers Rs. ${fmt(audit.net_billing_loss_pkr)} net-billing loss` : "vs Rs. 65/kWh peak grid"}
            </p>
          </div>

          <div className="rounded-xl border border-violet-500/35 bg-slate-950/35 p-3">
            <div className="flex items-center justify-between text-[10px] font-semibold text-violet-300">
              <span>Synced AI Guardrails</span>
              <BatteryCharging className="h-3.5 w-3.5 text-violet-400" />
            </div>
            <p className="mt-1 font-mono text-base font-black text-violet-300">
              Batt ≥ {audit.recommended_guardrails.min_battery_guardrail}%
            </p>
            <p className="text-[10px] solis-muted">
              Max Buy ≤ Rs. {audit.recommended_guardrails.max_buy_price_pkr}/kWh
            </p>
          </div>
        </div>
      </section>
    );
  })() : null;

  return (
    <div data-theme={theme} className="solis-app flex">
      <SolisSidebar active={view} onNavigate={goToView} role={role} />
      <div className="min-w-0 flex-1">
        <TopControlBar
          grid={realtime.grid}
          notify={notify}
          title={dashboardTitle}
          theme={theme}
          onThemeToggle={() => setTheme(value => value === "dark" ? "light" : "dark")}
          weatherLocation={weatherLocation}
          onWeatherLocationChange={setWeatherLocation}
          onGuidedTourStart={() => setTourStartToken(token => token + 1)}
          guidedTourActive={guidedTourActive}
          guidedTourStep={guidedTourStep}
        />
        <main className="mx-auto max-w-[1720px] space-y-4 p-4 lg:p-5">
          {/* DASHBOARD: Strictly for Residential User (House -> Device Stats -> Synced Bill at bottom) */}
          {isResident && view === "overview" && (
            <div className="space-y-4">
              {/* 1. User's House at the Top */}
              <HouseMicrogridStage
                grid={realtime.grid}
                houses={realtime.houses}
                trade={realtime.activeTrade}
                selectedNodeId={residentNodeId}
                zoomLevel="house"
                firebaseConnected={realtime.firebaseConnected}
                onSelectNode={() => undefined}
                onZoomLevelChange={() => undefined}
                hideZoomToggle
              />

              {/* 2. Current Stats & Last Synced Device Data Under the House */}
              <section className="solis-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: "var(--solis-border)" }}>
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-cyan-500/15 text-cyan-400">
                      <Cpu className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold">Current Device Stats • {residentHouse.name}</h2>
                      <p className="text-[10px] solis-muted">
                        Last synced data from smart inverter &amp; meter • {realtime.firebaseConnected ? `Live sync (${lastSyncDisplay})` : `Last synced at ${lastSyncDisplay}`}
                      </p>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold ${realtime.firebaseConnected ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400" : "border-amber-500/35 bg-amber-500/10 text-amber-400"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${realtime.firebaseConnected ? "bg-emerald-400" : "bg-amber-400"}`} />
                    {realtime.firebaseConnected ? "DEVICE ONLINE • LIVE" : "LAST SYNCED READING"}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                  {[
                    {
                      label: "Daily Yield",
                      value: `${syncedDailyYieldKwh.toFixed(2)} kWh`,
                      sub: `Live PV ${liveSolarKw.toFixed(2)} kW`,
                      icon: Sun,
                      accent: "border-amber-500/30 bg-amber-500/10 text-amber-400",
                    },
                    {
                      label: "Consumption",
                      value: `${syncedConsumptionKwh.toFixed(2)} kWh`,
                      sub: `Home load ${liveLoadKw.toFixed(2)} kW`,
                      icon: Zap,
                      accent: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
                    },
                    {
                      label: "Charge",
                      value: `${syncedChargeKwh.toFixed(2)} kWh`,
                      sub: `Battery ${liveBatteryPct.toFixed(0)}% • +${liveChargeKw.toFixed(2)} kW`,
                      icon: BatteryCharging,
                      accent: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
                    },
                    {
                      label: "Discharge",
                      value: `${syncedDischargeKwh.toFixed(2)} kWh`,
                      sub: `Out ${liveDischargeKw.toFixed(2)} kW • Min ${liveMinGuardrail.toFixed(0)}%`,
                      icon: BatteryLow,
                      accent: "border-violet-500/30 bg-violet-500/10 text-violet-400",
                    },
                    {
                      label: "Import",
                      value: `${syncedImportKwh.toFixed(2)} kWh`,
                      sub: `Grid / P2P in ${liveImportKw.toFixed(2)} kW`,
                      icon: ArrowDownLeft,
                      accent: "border-rose-500/30 bg-rose-500/10 text-rose-400",
                    },
                    {
                      label: "Export",
                      value: `${syncedExportKwh.toFixed(2)} kWh`,
                      sub: `P2P / Grid out ${liveExportKw.toFixed(2)} kW`,
                      icon: ArrowUpRight,
                      accent: "border-teal-500/30 bg-teal-500/10 text-teal-400",
                    },
                  ].map(({ label, value, sub, icon: Icon, accent }) => (
                    <article key={label} className={`rounded-xl border p-3.5 ${accent}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider">{label}</span>
                        <Icon className="h-4 w-4 shrink-0" />
                      </div>
                      <p className="mt-2 font-mono text-lg font-black text-[var(--solis-text)]">{value}</p>
                      <p className="mt-1 text-[10px] solis-muted">{sub}</p>
                    </article>
                  ))}
                </div>
              </section>

              {/* Personal Daily Profile & Quick Controls */}
              <div className="grid items-start gap-4 xl:grid-cols-12">
                <div className="xl:col-span-8">
                  <HouseDailyBreakdown
                    grid={realtime.grid}
                    houses={realtime.houses}
                    trade={realtime.activeTrade}
                    selectedNodeId={residentNodeId}
                    firebaseConnected={realtime.firebaseConnected}
                  />
                </div>
                <div className="space-y-3 xl:col-span-4">
                  <section className="solis-card p-4">
                    <h3 className="text-sm font-bold">Your Home Quick Actions</h3>
                    <p className="mt-1.5 text-[10px] leading-5 solis-muted">
                      Test a 24-hour energy day with your own solar profile, audit your electricity bill, or talk live with the Urdu/English assistant.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => goToView("simulator")}
                        className="flex cursor-pointer items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white transition hover:bg-orange-400"
                      >
                        <Play className="h-3.5 w-3.5" />Try it Yourself
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillOpen(true)}
                        className="cursor-pointer rounded-lg border px-3 py-2 text-[10px] font-semibold transition hover:border-cyan-500/40 hover:text-cyan-400"
                        style={{ borderColor: "var(--solis-border)" }}
                      >
                        Scan a Bill
                      </button>
                    </div>
                  </section>

                  <button
                    type="button"
                    onClick={() => goToView("assistant")}
                    className="solis-card flex w-full cursor-pointer items-center gap-3 p-4 text-left transition hover:border-emerald-500/40"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500">
                      <Mic className="h-4 w-4" />
                    </span>
                    <span>
                      <b className="block text-xs">Talk to Assistant</b>
                      <span className="mt-1 block text-[10px] solis-muted">
                        Live Urdu &amp; English voice call to manage household guardrails.
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {/* 3. Synced Bill Moved to the Bottom of the Dashboard */}
              {syncedBillBanner || (
                <section
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed p-4"
                  style={{ borderColor: "var(--solis-border)", background: "var(--solis-panel)" }}
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-500/10 text-orange-500">
                      <ScanLine className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-xs font-bold">No Electricity Bill Synced Yet</p>
                      <p className="mt-0.5 text-[10px] solis-muted">
                        Scan your PESCO or LESCO bill and click Sync Bill to Dashboard to display your full monthly tariff and savings breakdown here.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBillOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-orange-400"
                  >
                    <ScanLine className="h-3.5 w-3.5" />Scan &amp; Sync Bill
                  </button>
                </section>
              )}
            </div>
          )}

          {/* CONTROL CENTER: Society-wide widgets & Sector C neighborhood map for Society Manager */}
          {isManager && view === "nodes" && (
            <div className="space-y-4">
              <SocietyOverviewCards
                grid={realtime.grid}
                houses={realtime.houses}
                metrics={realtime.societyMetrics}
              />
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: "Prosumers", count: nodes.filter(node => node.kind === "prosumer").length, icon: Zap, color: "text-orange-500" },
                  { label: "Consumers", count: nodes.filter(node => node.kind === "consumer").length, icon: House, color: "text-cyan-500" },
                  { label: "Transformers", count: 1, icon: Gauge, color: "text-amber-500" },
                  { label: "Smart Nodes", count: nodes.length, icon: Activity, color: "text-emerald-500" },
                ].map(({ label, count, icon: Icon, color }) => (
                  <article key={label} className="solis-card p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] solis-muted">{label}</span>
                      <Icon className={`h-4 w-4 ${color}`} />
                    </div>
                    <p className="mt-2 font-mono text-2xl font-bold">{count}</p>
                    <p className="text-[9px] solis-muted">Sector C private society</p>
                  </article>
                ))}
              </section>
              <HouseMicrogridStage
                grid={realtime.grid}
                houses={realtime.houses}
                trade={realtime.activeTrade}
                selectedNodeId={selectedNodeId}
                zoomLevel={zoomLevel}
                firebaseConnected={realtime.firebaseConnected}
                onSelectNode={selectNeighborhoodNode}
                onZoomLevelChange={setZoomLevel}
              />
              <SocietyNodeTable
                grid={realtime.grid}
                houses={realtime.houses}
                firebaseConnected={realtime.firebaseConnected}
                onInspect={inspectNode}
              />
            </div>
          )}

          {/* Keep Try it Yourself mounted across tabs for Residential Users so the day demo runs asynchronously without resetting */}
          {isResident && (
            <div className={view === "simulator" ? "block" : "hidden"} aria-hidden={view !== "simulator"}>
              <DaySimulationPanel
                notify={notify}
                digitalTwinProfile={activeDigitalTwinProfile}
                onDigitalTwinProfileChange={setDigitalTwinProfile}
                pauseRequested={guidedTourActive || billOpen || voiceBusy}
              />
            </div>
          )}

          {isResident && view === "docs" && <DemoDocumentation resident />}

          {view === "agents" && (
            isManager ? (
              <>
                <ChaosControlBar active={realtime.grid.active_scenario} notify={notify} weatherLocation={weatherLocation} />
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,.6fr)]">
                  <AgentReasoningTerminal
                    logs={realtime.logs}
                    title="Complete Society Transaction History"
                    subtitle="All P2P trades, agent decisions, and feeder events across the society network"
                    showAgentFilters
                    spotlight={guidedTourStep === "AI_DISPATCH" || guidedTourStep === "GRID_GUARDIAN"}
                  />
                  <section
                    data-tour-target="guardian-diagnostics"
                    className={`solis-card p-5 ${guidedTourStep === "GRID_GUARDIAN" ? "relative z-50 ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-950" : ""}`}
                  >
                    <div className="flex items-center gap-2"><Gauge className="h-4 w-4 text-orange-500" /><h2 className="text-sm font-bold">Grid-Guardian Diagnostics</h2></div>
                    <p className="mt-1 text-[10px] solis-muted">Kirchhoff balance and transformer thermal protection</p>
                    <div className="mt-5 rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs solis-muted">Transformer Load</span>
                        <strong className={`font-mono text-2xl ${realtime.grid.transformer_load_pct >= 80 ? "text-red-500" : realtime.grid.transformer_load_pct >= 70 ? "text-amber-500" : "text-emerald-500"}`}>{realtime.grid.transformer_load_pct.toFixed(1)}%</strong>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: "var(--solis-border)" }}>
                        <div className={`h-full rounded-full ${realtime.grid.transformer_load_pct >= 80 ? "bg-red-500" : realtime.grid.transformer_load_pct >= 70 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, realtime.grid.transformer_load_pct)}%` }} />
                      </div>
                      <p className="mt-2 text-[9px] solis-muted">Thermal threshold: {realtime.grid.transformer_cap_pct.toFixed(1)}%</p>
                    </div>
                    <div className={`mt-3 rounded-xl border p-4 ${realtime.grid.kunda_alert.detected ? "border-red-500/30 bg-red-500/5" : ""}`} style={!realtime.grid.kunda_alert.detected ? { borderColor: "var(--solis-border)" } : undefined}>
                      <p className={`text-xs font-bold ${realtime.grid.kunda_alert.detected ? "text-red-500" : "text-emerald-500"}`}>{realtime.grid.kunda_alert.detected ? "KUNDA THEFT DETECTED" : "Kirchhoff audit clear"}</p>
                      <p className="mt-1 text-[10px] solis-muted">{realtime.grid.kunda_alert.detected ? `${realtime.grid.kunda_alert.leak_kw.toFixed(2)} kW leak • ${realtime.grid.kunda_alert.isolated_node || "Node isolated"} • ${realtime.grid.kunda_alert.explanation}` : "No live leakage alert reported by the Grid-Guardian."}</p>
                    </div>
                    <div className="mt-3 rounded-xl border p-4" style={{ borderColor: "var(--solis-border)" }}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider">Dispatch tickets</p>
                        <span className="text-[9px] solis-muted">{realtime.dispatchTickets.length}/10 retained</span>
                      </div>
                      {realtime.dispatchTickets.length ? (
                        <ul className="mt-2 space-y-2">
                          {realtime.dispatchTickets.map(ticket => (
                            <li key={ticket.incident_id} className="flex flex-wrap items-start justify-between gap-2 text-[9px]">
                              <span><b>{ticket.incident_type}</b> · {ticket.details}</span>
                              <span className={ticket.status === "ACTIVE" ? "font-bold text-rose-500" : "text-emerald-500"}>{ticket.status}</span>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="mt-2 text-[9px] solis-muted">No grid incidents have been ticketed.</p>}
                    </div>
                    <div className="mt-3"><StakeholderCards houses={realtime.houses} trade={realtime.activeTrade} /></div>
                  </section>
                </div>
              </>
            ) : (
              <div className="mx-auto max-w-5xl">
                <AgentReasoningTerminal
                  logs={residentLogs}
                  title={`My Transaction History • ${residentHouse.name}`}
                  subtitle="Showing only trades, donations, bill audits, and assistant actions carried out by your household"
                  showAgentFilters={false}
                  emptyMessage="No personal transactions yet. Your P2P energy sales, purchases, donations, and guardrail updates will appear here."
                  spotlight={guidedTourStep === "AI_DISPATCH" || guidedTourStep === "GRID_GUARDIAN"}
                />
              </div>
            )
          )}

          {isResident && view === "bill-audit" && (
            <section className="mx-auto max-w-4xl space-y-3">
              {!billOpen && (
                <div className="solis-card p-6">
                  <div className="flex items-center gap-2">
                    <FileSearch className="h-5 w-5 text-orange-500" />
                    <div>
                      <h2 className="text-sm font-bold">Electricity Bill Audit</h2>
                      <p className="text-[10px] solis-muted">Upload a PESCO / LESCO bill or run one of the sample audits.</p>
                    </div>
                  </div>
                  <div className="mt-5 rounded-xl border border-dashed p-6 text-center" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}>
                    <p className="text-xs font-semibold">Audit your 2026 net-billing losses</p>
                    <p className="mx-auto mt-2 max-w-md text-[10px] leading-5 solis-muted">Extract monthly units, export credits, and estimated local P2P savings. Sync the audited bill to your Dashboard with one click.</p>
                    <button type="button" onClick={() => setBillOpen(true)} className="mt-4 cursor-pointer rounded-lg bg-orange-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-orange-400">Open Bill Scanner</button>
                    <div className="mt-4 flex flex-wrap justify-center gap-2 text-[9px] solis-muted">
                      <span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>PESCO sample</span>
                      <span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>LESCO sample</span>
                      <span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>JPG / PNG / WebP</span>
                    </div>
                  </div>
                </div>
              )}
              {billOpen && <BillScannerModal open inline onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} onSynced={handleBillSynced} />}
            </section>
          )}

          {isResident && view === "assistant" && <VoiceCommandBar notify={notify} onBusyChange={setVoiceBusy} />}
        </main>
      </div>
      {view !== "bill-audit" && <BillScannerModal open={billOpen} onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} onSynced={handleBillSynced} />}
      <GuidedTourOverlay
        startToken={tourStartToken}
        currentView={view}
        activeTrade={realtime.activeTrade}
        logs={realtime.logs}
        dispatchTickets={realtime.dispatchTickets}
        onNavigate={goToView}
        onWeatherLocationChange={setWeatherLocation}
        onTourStateChange={handleTourStateChange}
        onRestoreComplete={handleTourRestore}
        notify={notify}
      />
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
