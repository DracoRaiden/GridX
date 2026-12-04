"use client";

import { useCallback, useEffect, useState } from "react";
import { get, limitToLast, onValue, query, ref } from "firebase/database";
import { fetchLiveState } from "@/lib/api";
import { getRealtimeDb } from "@/lib/firebase";
import type {
  ActiveTrade,
  AgentLog,
  DispatchTicket,
  FirebaseRootState,
  GridState,
  HousesState,
  SocietyMetrics,
} from "@/types/grid";

const baselineGrid: GridState = {
  sim_time: "06:00", step_index: 0, wapda_tariff_pkr: 65, solar_export_pkr: 11,
  p2p_clearing_pkr: 40, transformer_load_pct: 35, transformer_cap_pct: 80,
  status: "NORMAL", active_scenario: "NONE",
  kunda_alert: { detected: false, leak_kw: 0, isolated_node: null, explanation: "" },
  weather: null,
};

const baselineHouses: HousesState = {
  house_a: { name: "House 14-A (Solar Villa)", role: "PROSUMER", solar_kw: 0, load_kw: 0.8, intake_kw: 0, export_kw: 0, battery_pct: 50, min_battery_guardrail: 30, wallet_pkr: 1000, wapda_baseline_pkr: 1000, masjid_donation_kwh: 0 },
  house_b: { name: "Plaza Shop 4-B (Workshop)", role: "CONSUMER", solar_kw: 0, load_kw: 1.5, intake_kw: 0, export_kw: 0, battery_pct: 20, max_buy_price_pkr: 45, wallet_pkr: 5000, saved_vs_grid_pkr: 0 },
  masjid: { name: "Sector C Jamia Masjid", total_donated_kwh: 0 },
};

const baselineMetrics: SocietyMetrics = { total_kwh_traded: 0, society_transit_revenue_pkr: 0, echogrid_platform_fee_pkr: 0, co2_saved_kg: 0 };
const baselineTrade: ActiveTrade = { from: "house_a", to: "house_b", kwh: 0, clearing_price_pkr: 40, seller_net_pkr: 30.5, society_fee_pkr: 8, platform_fee_pkr: 1.5, approved_by_guardian: true, timestamp: "06:00" };

function parseLogsMap(value: Record<string, AgentLog> | null | undefined): AgentLog[] {
  if (!value) return [];
  return Object.entries(value)
    .filter(([, entry]) => Boolean(entry))
    .sort(([keyA], [keyB]) => keyB.localeCompare(keyA))
    .slice(0, 25)
    .map(([key, entry]) => ({ ...entry, id: key }));
}

function parseDispatchTickets(
  value: DispatchTicket[] | Record<string, DispatchTicket> | null | undefined
): DispatchTicket[] {
  const tickets = Array.isArray(value) ? value : Object.values(value ?? {});
  return tickets
    .filter((ticket): ticket is DispatchTicket => Boolean(ticket?.incident_id))
    .sort((left, right) => right.created_at.localeCompare(left.created_at))
    .slice(0, 10);
}

export function useGridRealtime() {
  const [grid, setGrid] = useState<GridState>(baselineGrid);
  const [houses, setHouses] = useState<HousesState>(baselineHouses);
  const [societyMetrics, setSocietyMetrics] = useState<SocietyMetrics>(baselineMetrics);
  const [activeTrade, setActiveTrade] = useState<ActiveTrade>(baselineTrade);
  const [logs, setLogs] = useState<AgentLog[]>([]);
  const [dispatchTickets, setDispatchTickets] = useState<DispatchTicket[]>([]);
  const [firebaseConnected, setFirebaseConnected] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const applyRootState = useCallback((root: Partial<FirebaseRootState> | null | undefined) => {
    if (!root) return;
    if (root.grid) setGrid({ ...baselineGrid, ...root.grid });
    if (root.houses) {
      setHouses({
        house_a: { ...baselineHouses.house_a, ...root.houses.house_a },
        house_b: { ...baselineHouses.house_b, ...root.houses.house_b },
        masjid: { ...baselineHouses.masjid, ...root.houses.masjid },
      });
    }
    if (root.society_metrics) setSocietyMetrics({ ...baselineMetrics, ...root.society_metrics });
    if (root.active_trade) setActiveTrade({ ...baselineTrade, ...root.active_trade });
    if (root.logs) setLogs(parseLogsMap(root.logs));
    if (root.dispatch_tickets) setDispatchTickets(parseDispatchTickets(root.dispatch_tickets));
    setLastUpdatedAt(new Date().toISOString());
  }, []);

  useEffect(() => {
    const db = getRealtimeDb();
    if (!db) return;

    const subscriptions: Array<() => void> = [];
    subscriptions.push(onValue(ref(db, "grid"), snap => { if (snap.val()) setGrid({ ...baselineGrid, ...snap.val() }); setLastUpdatedAt(new Date().toISOString()); }));
    subscriptions.push(onValue(ref(db, "houses"), snap => {
      if (snap.val()) {
        const val = snap.val() as Partial<HousesState>;
        setHouses({
          house_a: { ...baselineHouses.house_a, ...val.house_a },
          house_b: { ...baselineHouses.house_b, ...val.house_b },
          masjid: { ...baselineHouses.masjid, ...val.masjid },
        });
        setLastUpdatedAt(new Date().toISOString());
      }
    }));
    subscriptions.push(onValue(ref(db, "society_metrics"), snap => { if (snap.val()) setSocietyMetrics({ ...baselineMetrics, ...snap.val() }); }));
    subscriptions.push(onValue(ref(db, "active_trade"), snap => { if (snap.val()) setActiveTrade({ ...baselineTrade, ...snap.val() }); }));
    subscriptions.push(onValue(query(ref(db, "logs"), limitToLast(25)), snap => {
      setLogs(parseLogsMap(snap.val() as Record<string, AgentLog> | null));
    }));
    subscriptions.push(onValue(ref(db, "dispatch_tickets"), snap => {
      setDispatchTickets(
        parseDispatchTickets(snap.val() as DispatchTicket[] | Record<string, DispatchTicket> | null)
      );
    }));
    subscriptions.push(onValue(ref(db, ".info/connected"), snap => setFirebaseConnected(snap.val() === true)));

    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, []);

  const refresh = useCallback(async (): Promise<{ ok: true; syncedAt: string; source: "firebase" | "api" }> => {
    setIsRefreshing(true);
    try {
      const db = getRealtimeDb();
      let firebaseError: unknown;
      if (db) {
        try {
          const [gridSnap, housesSnap, metricsSnap, tradeSnap, logsSnap, ticketsSnap] = await Promise.all([
            get(ref(db, "grid")),
            get(ref(db, "houses")),
            get(ref(db, "society_metrics")),
            get(ref(db, "active_trade")),
            get(query(ref(db, "logs"), limitToLast(25))),
            get(ref(db, "dispatch_tickets")),
          ]);
          const hasData = gridSnap.exists() || housesSnap.exists();
          if (hasData) {
            applyRootState({
              grid: gridSnap.val() ?? undefined,
              houses: housesSnap.val() ?? undefined,
              society_metrics: metricsSnap.val() ?? undefined,
              active_trade: tradeSnap.val() ?? undefined,
              logs: logsSnap.val() ?? undefined,
              dispatch_tickets: parseDispatchTickets(
                ticketsSnap.val() as DispatchTicket[] | Record<string, DispatchTicket> | null
              ),
            });
            return { ok: true, syncedAt: new Date().toISOString(), source: "firebase" };
          }
        } catch (error) {
          firebaseError = error;
        }
      }

      try {
        const res = await fetchLiveState();
        if (!res.state) throw new Error("Backend returned no live state.");
        applyRootState(res.state);
        return { ok: true, syncedAt: new Date().toISOString(), source: "api" };
      } catch (error) {
        const apiMessage = error instanceof Error ? error.message : "Unknown backend refresh error";
        const firebaseMessage =
          firebaseError instanceof Error ? ` Firebase refresh also failed: ${firebaseError.message}` : "";
        throw new Error(`Could not refresh telemetry: ${apiMessage}.${firebaseMessage}`);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [applyRootState]);

  return {
    grid,
    houses,
    societyMetrics,
    activeTrade,
    logs,
    dispatchTickets,
    firebaseConnected,
    lastUpdatedAt,
    isRefreshing,
    refresh,
  };
}
