"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Bot, FileSearch, Gauge, House, Landmark, Mic, Play, Zap } from "lucide-react";
import { isFirebaseConfigured } from "@/lib/firebase";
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
  const nodes = getSocietyNodes(realtime.houses, realtime.grid);
  const storedProfiles = [realtime.houses.house_a.digital_twin_profile, realtime.houses.house_b.digital_twin_profile]
    .filter((profile): profile is DigitalTwinProfile => profile != null)
    .sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at));
  const activeDigitalTwinProfile = digitalTwinProfile ?? storedProfiles[0] ?? null;
  const isResident = roleLabel.toLowerCase().includes("owner");
  const dashboardTitle = isResident && view === "overview" ? "My Home Energy" : viewTitles[view];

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
        />
        <main className="mx-auto max-w-[1720px] space-y-4 p-4 lg:p-5">
          {view === "overview" && isResident && <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[{ label: "Solar generation", value: `${realtime.houses.house_a.solar_kw.toFixed(1)} kW`, icon: Zap, color: "text-amber-500" }, { label: "Home demand", value: `${realtime.houses.house_a.load_kw.toFixed(1)} kW`, icon: House, color: "text-cyan-500" }, { label: "Battery level", value: `${realtime.houses.house_a.battery_pct.toFixed(0)}%`, icon: Activity, color: "text-emerald-500" }, { label: "House wallet", value: `Rs. ${realtime.houses.house_a.wallet_pkr.toFixed(0)}`, icon: Landmark, color: "text-orange-500" }].map(({ label, value, icon: Icon, color }) => <article key={label} className="solis-card p-4"><div className="flex items-center justify-between"><span className="text-[10px] solis-muted">{label}</span><Icon className={`h-4 w-4 ${color}`} /></div><p className="mt-2 font-mono text-2xl font-bold">{value}</p><p className="mt-1 text-[9px] solis-muted">House 14-A • {realtime.firebaseConnected ? "Live reading" : "Last available reading"}</p></article>)}
            </section>
            <div className="grid items-start gap-4 xl:grid-cols-12">
              <div className="space-y-3 xl:col-span-7">
                <HouseMicrogridStage grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId="house_a" zoomLevel="house" firebaseConnected={realtime.firebaseConnected} onSelectNode={selectNeighborhoodNode} onZoomLevelChange={() => undefined} />
                <HouseDailyBreakdown grid={realtime.grid} houses={realtime.houses} trade={realtime.activeTrade} selectedNodeId="house_a" firebaseConnected={realtime.firebaseConnected} />
              </div>
              <div className="space-y-3 xl:col-span-5">
                <section className="solis-card p-4"><h2 className="text-sm font-bold">Your energy controls</h2><p className="mt-2 text-[10px] leading-5 solis-muted">Try the separate day simulation with your own daily production and usage, or open the bill audit to review a bill and energy guardrails.</p><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => goToView("simulator")} className="flex items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white"><Play className="h-3.5 w-3.5" />Run day demo</button><button onClick={() => goToView("bill-audit")} className="rounded-lg border px-3 py-2 text-[10px] font-semibold hover:border-cyan-500/40" style={{ borderColor: "var(--solis-border)" }}>Scan a bill</button></div></section>
                <a href="/voice-agent" className="solis-card flex items-center gap-3 p-4 transition hover:border-emerald-500/40"><span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500"><Mic className="h-4 w-4" /></span><span><b className="block text-xs">Open the Voice Agent</b><span className="mt-1 block text-[10px] solis-muted">Ask questions or set a household guardrail.</span></span></a>
              </div>
            </div>
          </>}

          {view === "overview" && !isResident && <>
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
                {!billOpen && <div className="solis-card p-5"><div className="flex items-center gap-2"><FileSearch className="h-5 w-5 text-orange-500" /><div><h2 className="text-sm font-bold">Pakistani Bill Audit • VLM</h2><p className="text-[10px] solis-muted">Upload a PESCO / LESCO bill or run one of the sample audits.</p></div></div><div className="mt-5 rounded-xl border border-dashed p-6 text-center" style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}><p className="text-xs font-semibold">Audit your 2026 net-billing losses</p><p className="mx-auto mt-2 max-w-md text-[10px] leading-5 solis-muted">Extract monthly units, export credits, and estimated local P2P savings. Your updated guardrails are reflected in the live house view when Firebase is connected.</p><button onClick={() => setBillOpen(true)} className="mt-4 rounded-lg bg-orange-500 px-4 py-2.5 text-xs font-bold text-white hover:bg-orange-400">Open Bill Scanner</button><div className="mt-4 flex flex-wrap justify-center gap-2 text-[9px] solis-muted"><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>PESCO sample</span><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>LESCO sample</span><span className="rounded-full border px-2 py-1" style={{ borderColor: "var(--solis-border)" }}>JPG / PNG / WebP</span></div></div></div>}
                {billOpen && <BillScannerModal open inline onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} />}
              </section>
              <div className="space-y-3"><div className="solis-card p-4"><div className="flex items-center gap-2"><Bot className="h-4 w-4 text-cyan-500" /><h3 className="text-xs font-bold">Guardrails stay in sync</h3></div><p className="mt-2 text-[10px] leading-5 solis-muted">Voice and bill-audit changes use the FastAPI endpoints. Watch the House 14-A and Workshop cards on Microgrid Overview for synchronized telemetry.</p><a href="/voice-agent" className="mt-3 inline-flex items-center gap-2 text-[10px] font-semibold text-emerald-500"><Mic className="h-3.5 w-3.5" />Open the Voice Agent</a><div className="mt-3 flex items-center gap-2 text-[9px] text-cyan-500"><Landmark className="h-3.5 w-3.5" />Resident • Society • Grid-Guardian</div></div></div>
            </div>
          </>}
        </main>
      </div>
      {view !== "bill-audit" && <BillScannerModal open={billOpen} onClose={() => setBillOpen(false)} notify={notify} onAuditComplete={handleBillAuditComplete} />}
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
