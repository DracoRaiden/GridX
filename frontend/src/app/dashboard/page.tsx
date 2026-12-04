"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, BatteryCharging, Bot, CheckCircle2, Coins, FileSearch, Gauge, House, Landmark, Mic, Play, ScanLine, Sparkles, Sun, TrendingUp, X, Zap } from "lucide-react";
import { isFirebaseConfigured } from "@/lib/firebase";
import { clearSyncedBill, useSyncedBill } from "@/lib/billSync";
import { WEATHER_LOCATIONS, type BillAuditResponse, type DigitalTwinProfile, type WeatherLocation } from "@/types/grid";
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

const viewTitles: Record<DashboardView, string> = {
  overview: "Society Microgrid Overview",
  nodes: "Society Nodes & Devices",
  agents: "Agent Ops & O&M",
  "bill-audit": "Bill Audit & Urdu AI",
  simulator: "Interactive Day Simulation",
  docs: "Help & Demo Walkthrough",
};

function isDashboardView(value: string | null): value is DashboardView {
  return value === "overview" || value === "nodes" || value === "agents" || value === "bill-audit" || value === "simulator" || value === "docs";
}

function isWeatherLocation(value: string | null): value is WeatherLocation {
  return WEATHER_LOCATIONS.some(location => location === value);
}

export default function DashboardPage() {
  const realtime = useGridRealtime();
  const syncedBill = useSyncedBill();
  const [view, setView] = useState<DashboardView>("overview");
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>("house");
  const [selectedNodeId, setSelectedNodeId] = useState("house_a");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [roleLabel, setRoleLabel] = useState("Sector C Admin");
  const [weatherLocation, setWeatherLocation] = useState<WeatherLocation>("Swabi");
  const [digitalTwinProfile, setDigitalTwinProfile] = useState<DigitalTwinProfile | null>(null);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(() =>
    isFirebaseConfigured ? null : { id: 0, type: "error", message: "Firebase is not configured; showing safe baseline telemetry." }
  );
  const notify = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ id: Date.now(), type, message });
  }, []);
  const handleBillAuditComplete = useCallback((result: BillAuditResponse) => {
    setDigitalTwinProfile(result.digital_twin_profile);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      const initialView = params.get("view");
      const initialNode = params.get("node");
      if (initialView === "society") {
        setView("overview");
        setZoomLevel("neighborhood");
      } else if (initialView === "house") {
        setView("overview");
        setZoomLevel("house");
      } else if (isDashboardView(initialView)) {
        setView(initialView);
      }
      if (initialNode && ["house_a", "house_b", "masjid", "house_c", "house_d", "house_e"].includes(initialNode)) setSelectedNodeId(initialNode);
      const savedTheme = window.localStorage.getItem("echo-grid-theme");
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      const savedWeatherLocation = window.localStorage.getItem("echo-grid-weather-location");
      if (isWeatherLocation(savedWeatherLocation)) setWeatherLocation(savedWeatherLocation);
      const savedRole = window.sessionStorage.getItem("demoRole");
      if (savedRole) setRoleLabel(savedRole);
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
    setView("overview");
    window.history.replaceState(null, "", `/dashboard?view=house&node=${encodeURIComponent(nodeId)}`);
  };
  const selectNeighborhoodNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    window.history.replaceState(null, "", `/dashboard?view=house&node=${encodeURIComponent(nodeId)}`);
  };
  const goToView = (nextView: DashboardView) => {
    setView(nextView);
    setBillOpen(false);
  };
  const handleBillSynced = useCallback((audit: BillAuditResponse) => {
    const targetNode = audit.target_house === "house_b" || (audit.role === "CONSUMER" && (audit.exported_solar_kwh ?? 0) <= 0)
      ? "house_b"
      : "house_a";
    setSelectedNodeId(targetNode);
    setZoomLevel("house");
    setView("overview");
    setBillOpen(false);
  }, []);
  const nodes = getSocietyNodes(realtime.houses, realtime.grid);
  const storedProfiles = [realtime.houses.house_a.digital_twin_profile, realtime.houses.house_b.digital_twin_profile]
    .filter((profile): profile is DigitalTwinProfile => profile != null)
    .sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at));
  const activeDigitalTwinProfile = digitalTwinProfile ?? storedProfiles[0] ?? null;
  const isResident = roleLabel.toLowerCase().includes("owner");
  const dashboardTitle = isResident && view === "overview" ? "My Home Energy" : viewTitles[view];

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
      <SolisSidebar active={view} onNavigate={goToView} resident={isResident} />
      <div className="min-w-0 flex-1">
        <TopControlBar
          grid={realtime.grid}
          firebaseConnected={realtime.firebaseConnected}
          notify={notify}
          title={dashboardTitle}
          theme={theme}
          onThemeToggle={() => setTheme(value => value === "dark" ? "light" : "dark")}
          roleLabel={roleLabel}
          weatherLocation={weatherLocation}
          onWeatherLocationChange={setWeatherLocation}
          onBillAuditComplete={handleBillAuditComplete}
          onBillSynced={handleBillSynced}
        />
        <main className="mx-auto max-w-[1720px] space-y-4 p-4 lg:p-5">
          {view === "overview" && isResident && <>
            {syncedBillBanner}
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[{ label: "Solar generation", value: `${realtime.houses.house_a.solar_kw.toFixed(1)} kW`, icon: Zap, color: "text-amber-500" }, { label: "Home demand", value: `${realtime.houses.house_a.load_kw.toFixed(1)} kW`, icon: House, color: "text-cyan-500" }, { label: "Battery level", value: `${realtime.houses.house_a.battery_pct.toFixed(0)}%`, icon: Activity, color: "text-emerald-500" }, { label: "House wallet", value: `Rs. ${realtime.houses.house_a.wallet_pkr.toFixed(0)}`, icon: Landmark, color: "text-orange-500" }].map(({ label, value, icon: Icon, color }) => <article key={label} className="solis-card p-4"><div className="flex items-center justify-between"><span className="text-[10px] solis-muted">{label}</span><Icon className={`h-4 w-4 ${color}`} /></div><p className="mt-2 font-mono text-2xl font-bold">{value}</p><p className="mt-1 text-[9px] solis-muted">House 14-A • {realtime.firebaseConnected ? "Live reading" : "Last available reading"}</p></article>)}
            </section>
            <div className="grid items-start gap-4 xl:grid-cols-12">
              <div className="space-y-3 xl:col-span-7">
                <HouseMicrogridStage grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId="house_a" zoomLevel="house" firebaseConnected={realtime.firebaseConnected} onSelectNode={selectNeighborhoodNode} onZoomLevelChange={() => undefined} />
                <HouseDailyBreakdown grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId="house_a" firebaseConnected={realtime.firebaseConnected} />
              </div>
              <div className="space-y-3 xl:col-span-5">
                <section className="solis-card p-4"><h2 className="text-sm font-bold">Your energy controls</h2><p className="mt-2 text-[10px] leading-5 solis-muted">Try the separate day simulation with your own daily production and usage, or open the bill audit to review a bill and energy guardrails.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => goToView("simulator")} className="flex cursor-pointer items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white hover:bg-orange-400"><Play className="h-3.5 w-3.5" />Run day demo</button><button type="button" onClick={() => setBillOpen(true)} className="cursor-pointer rounded-lg border px-3 py-2 text-[10px] font-semibold transition hover:border-cyan-500/40 hover:text-cyan-400" style={{ borderColor: "var(--solis-border)" }}>Scan a bill</button></div></section>
                <a href="/voice-agent" className="solis-card flex items-center gap-3 p-4 transition hover:border-emerald-500/40"><span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500"><Mic className="h-4 w-4" /></span><span><b className="block text-xs">Open the Voice Agent</b><span className="mt-1 block text-[10px] solis-muted">Ask questions or set a household guardrail.</span></span></a>
              </div>
            </div>
          </>}

          {view === "overview" && !isResident && <>
            {syncedBillBanner}
            <SocietyOverviewCards grid={realtime.grid} houses={realtime.houses} metrics={realtime.societyMetrics} />
            <div className="grid items-start gap-4 xl:grid-cols-12">
              <div className="xl:col-span-7">
                <HouseMicrogridStage grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId={selectedNodeId} zoomLevel={zoomLevel} firebaseConnected={realtime.firebaseConnected} onSelectNode={selectNeighborhoodNode} onZoomLevelChange={setZoomLevel} />
              </div>
              <div className="xl:col-span-5">
                <HouseDailyBreakdown grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId={selectedNodeId} firebaseConnected={realtime.firebaseConnected} />
              </div>
            </div>
          </>}

          {view === "nodes" && <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[{ label: "Prosumers", count: nodes.filter(node => node.kind === "prosumer").length, icon: Zap, color: "text-orange-500" }, { label: "Consumers", count: nodes.filter(node => node.kind === "consumer").length, icon: House, color: "text-cyan-500" }, { label: "Transformers", count: 1, icon: Gauge, color: "text-amber-500" }, { label: "Smart Nodes", count: nodes.length, icon: Activity, color: "text-emerald-500" }].map(({ label, count, icon: Icon, color }) => <article key={label} className="solis-card p-4"><div className="flex items-center justify-between"><span className="text-[10px] solis-muted">{label}</span><Icon className={`h-4 w-4 ${color}`} /></div><p className="mt-2 font-mono text-2xl font-bold">{count}</p><p className="text-[9px] solis-muted">Sector C private society</p></article>)}
            </section>
            <SocietyNodeTable grid={realtime.grid} houses={realtime.houses} firebaseConnected={realtime.firebaseConnected} onInspect={inspectNode} />
          </>}

          {view === "simulator" && <DaySimulationPanel notify={notify} digitalTwinProfile={activeDigitalTwinProfile} onDigitalTwinProfileChange={setDigitalTwinProfile} />}

          {view === "docs" && <DemoDocumentation resident={isResident} />}

          {view === "agents" && <>
            <ChaosControlBar active={realtime.grid.active_scenario} notify={notify} weatherLocation={weatherLocation} />
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,.6fr)]">
              <AgentReasoningTerminal logs={realtime.logs} />
              <section className="solis-card p-5"><div className="flex items-center gap-2"><Gauge className="h-4 w-4 text-orange-500" /><h2 className="text-sm font-bold">Grid-Guardian Diagnostics</h2></div><p className="mt-1 text-[10px] solis-muted">Kirchhoff balance and transformer thermal protection</p><div className="mt-5 rounded-xl border p-4" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}><div className="flex items-baseline justify-between"><span className="text-xs solis-muted">Transformer Load</span><strong className={`font-mono text-2xl ${realtime.grid.transformer_load_pct >= 80 ? "text-red-500" : realtime.grid.transformer_load_pct >= 70 ? "text-amber-500" : "text-emerald-500"}`}>{realtime.grid.transformer_load_pct.toFixed(1)}%</strong></div><div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: "var(--solis-border)" }}><div className={`h-full rounded-full ${realtime.grid.transformer_load_pct >= 80 ? "bg-red-500" : realtime.grid.transformer_load_pct >= 70 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, realtime.grid.transformer_load_pct)}%` }} /></div><p className="mt-2 text-[9px] solis-muted">Thermal threshold: {realtime.grid.transformer_cap_pct.toFixed(1)}%</p></div><div className={`mt-3 rounded-xl border p-4 ${realtime.grid.kunda_alert.detected ? "border-red-500/30 bg-red-500/5" : ""}`} style={!realtime.grid.kunda_alert.detected ? { borderColor: "var(--solis-border)" } : undefined}><p className={`text-xs font-bold ${realtime.grid.kunda_alert.detected ? "text-red-500" : "text-emerald-500"}`}>{realtime.grid.kunda_alert.detected ? "KUNDA THEFT DETECTED" : "Kirchhoff audit clear"}</p><p className="mt-1 text-[10px] solis-muted">{realtime.grid.kunda_alert.detected ? `${realtime.grid.kunda_alert.leak_kw.toFixed(2)} kW leak • ${realtime.grid.kunda_alert.isolated_node || "Node isolated"} • ${realtime.grid.kunda_alert.explanation}` : "No live leakage alert reported by the Grid-Guardian."}</p></div><div className="mt-3"><StakeholderCards houses={realtime.houses} trade={realtime.activeTrade} /></div></section>
            </div>
          </>}

          {view === "bill-audit" && <>
            <div className="grid items-start gap-4 xl:grid-cols-2">
              <section className="space-y-3">
                {!billOpen && <div className="solis-card p-5"><div className="flex items-center gap-2"><FileSearch className="h-5 w-5 text-orange-500" /><div><h2 className="text-sm font-bold">Pakistani Bill Audit • VLM</h2><p className="text-[10px] solis-muted">Upload a PESCO / LESCO bill or run one of the sample audits.</p></div></div><div className="mt-5 rounded-xl border border-dashed p-6 text-center" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}><p className="text-xs font-semibold">Audit your 2026 net-billing losses</p><p className="mx-auto mt-2 max-w-md text-[10px] leading-5 solis-muted">Extract monthly units, export credits, and estimated local P2P savings. Your updated guardrails are reflected in the live house view when Firebase is connected.</p><button type="button" onClick={() => setBillOpen(true)} className="mt-4 cursor-pointer rounded-lg bg-orange-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-orange-400">Open Bill Scanner</button><div className="mt-4 flex flex-wrap justify-center gap-2 text-[9px] solis-muted"><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>PESCO sample</span><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>LESCO sample</span><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>JPG / PNG / WebP</span></div></div></div>}
                {billOpen && <BillScannerModal open inline onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} onSynced={handleBillSynced} />}
              </section>
              <div className="space-y-3"><div className="solis-card p-4"><div className="flex items-center gap-2"><Bot className="h-4 w-4 text-cyan-500" /><h3 className="text-xs font-bold">Guardrails stay in sync</h3></div><p className="mt-2 text-[10px] leading-5 solis-muted">Voice and bill-audit changes use the FastAPI endpoints. Watch the House 14-A and Workshop cards on Microgrid Overview for synchronized telemetry.</p><a href="/voice-agent" className="mt-3 inline-flex items-center gap-2 text-[10px] font-semibold text-emerald-500"><Mic className="h-3.5 w-3.5" />Open the Voice Agent</a><div className="mt-3 flex items-center gap-2 text-[9px] text-cyan-500"><Landmark className="h-3.5 w-3.5" />Resident • Society • Grid-Guardian</div></div></div>
            </div>
          </>}
        </main>
      </div>
      {view !== "bill-audit" && <BillScannerModal open={billOpen} onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} onSynced={handleBillSynced} />}
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
