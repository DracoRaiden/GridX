import type { GridState, HousesState } from "@/types/grid";
import { parseConsumerName } from "@/lib/billSync";

export type SocietyNodeKind = "prosumer" | "consumer" | "community";
export type SocietyNodeSource = "LIVE SYNC" | "NEIGHBOR SYNC";

export interface HouseNameOverride {
  name: string;
  subtitle?: string | null;
}

export type HouseNameOverrides = Partial<Record<"house_a" | "house_b", HouseNameOverride>>;

export interface SocietyNode {
  id: string;
  nodeId: string;
  name: string;
  subtitle: string;
  kind: SocietyNodeKind;
  source: SocietyNodeSource;
  solarKw: number;
  loadKw: number;
  intakeKw: number;
  exportKw: number;
  batteryPct: number;
  walletPkr: number;
  dailyValuePkr: number;
}

function hourOfDay(simTime: string): number {
  const [hours, minutes] = simTime.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 12;
  return hours + minutes / 60;
}

function sunFactor(hour: number): number {
  if (hour < 6 || hour > 18) return 0;
  return Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
}

function resolveNodeLabel(
  rawHouseName: string | undefined,
  override: HouseNameOverride | undefined,
  defaultName: string,
  defaultSubtitle: string
): { name: string; subtitle: string } {
  if (override?.name?.trim()) {
    return {
      name: override.name.trim(),
      subtitle: override.subtitle?.trim() || defaultSubtitle,
    };
  }
  const parsed = parseConsumerName(rawHouseName);
  if (parsed && parsed.displayName) {
    return {
      name: parsed.displayName,
      subtitle: parsed.locationDetail || defaultSubtitle,
    };
  }
  return { name: defaultName, subtitle: defaultSubtitle };
}

export function getSocietyNodes(
  houses: HousesState,
  grid: GridState,
  nameOverrides?: HouseNameOverrides
): SocietyNode[] {
  const hour = hourOfDay(grid.sim_time);
  const sunlight = sunFactor(hour) * (grid.active_scenario === "CLOUD_DROP" ? 0.4 : 1);
  const neighborSolar = houses.house_a.solar_kw;
  const houseCSolar = neighborSolar * 0.78;
  const houseCLoad = 1.4;
  const houseDLoad = 1.1 + (hour >= 17 || hour < 6 ? 1.7 : 0.5);
  const houseESolar = neighborSolar * 1.2;
  const houseELoad = 1.8;
  const houseALabel = resolveNodeLabel(
    houses.house_a.name,
    nameOverrides?.house_a,
    "House 14-A",
    "Solar Villa"
  );
  const houseBLabel = resolveNodeLabel(
    houses.house_b.name,
    nameOverrides?.house_b,
    "Plaza Shop 4-B",
    "Workshop"
  );

  return [
    {
      id: "house_a", nodeId: "SEC-14A", name: houseALabel.name, subtitle: houseALabel.subtitle,
      kind: "prosumer", source: "LIVE SYNC", solarKw: houses.house_a.solar_kw,
      loadKw: houses.house_a.load_kw,
      intakeKw: houses.house_a.intake_kw ?? Math.max(0, houses.house_a.load_kw - houses.house_a.solar_kw),
      exportKw: houses.house_a.export_kw ?? Math.max(0, houses.house_a.solar_kw - houses.house_a.load_kw),
      batteryPct: houses.house_a.battery_pct,
      walletPkr: houses.house_a.wallet_pkr,
      dailyValuePkr: Math.max(0, houses.house_a.wallet_pkr - houses.house_a.wapda_baseline_pkr),
    },
    {
      id: "house_b", nodeId: "SEC-PLZ-4B", name: houseBLabel.name, subtitle: houseBLabel.subtitle,
      kind: "consumer", source: "LIVE SYNC", solarKw: houses.house_b.solar_kw,
      loadKw: houses.house_b.load_kw,
      intakeKw: houses.house_b.intake_kw ?? Math.max(0, houses.house_b.load_kw - houses.house_b.solar_kw),
      exportKw: houses.house_b.export_kw ?? Math.max(0, houses.house_b.solar_kw - houses.house_b.load_kw),
      batteryPct: houses.house_b.battery_pct,
      walletPkr: houses.house_b.wallet_pkr, dailyValuePkr: houses.house_b.saved_vs_grid_pkr,
    },
    {
      id: "masjid", nodeId: "SEC-MASJID", name: "Sector C Jamia Masjid", subtitle: "Community Node",
      kind: "community", source: "LIVE SYNC", solarKw: 0,
      loadKw: hour >= 12 && hour <= 20 ? 1.1 : 0.35, intakeKw: hour >= 12 && hour <= 20 ? 1.1 : 0.35,
      exportKw: 0, batteryPct: 0,
      walletPkr: 0, dailyValuePkr: houses.masjid.total_donated_kwh * 40,
    },
    {
      id: "house_c", nodeId: "SEC-14B", name: "House 14-B", subtitle: "Tariq Residence • 8kW Hybrid",
      kind: "prosumer", source: "NEIGHBOR SYNC", solarKw: houseCSolar,
      loadKw: houseCLoad, intakeKw: Math.max(0, houseCLoad - houseCSolar),
      exportKw: Math.max(0, houseCSolar - houseCLoad), batteryPct: Math.min(95, 56 + sunlight * 12), walletPkr: 18500,
      dailyValuePkr: neighborSolar * sunlight * 0.78 * 30.5,
    },
    {
      id: "house_d", nodeId: "SEC-15A", name: "House 15-A", subtitle: "Usman Villa • Consumer",
      kind: "consumer", source: "NEIGHBOR SYNC", solarKw: 0,
      loadKw: houseDLoad, intakeKw: houseDLoad, exportKw: 0, batteryPct: 42,
      walletPkr: 12400, dailyValuePkr: Math.max(0, hour - 6) * 2.8 * 25,
    },
    {
      id: "house_e", nodeId: "SEC-16C", name: "House 16-C", subtitle: "Dr. Kamran • 12kW Solar",
      kind: "prosumer", source: "NEIGHBOR SYNC", solarKw: houseESolar,
      loadKw: houseELoad, intakeKw: Math.max(0, houseELoad - houseESolar),
      exportKw: Math.max(0, houseESolar - houseELoad), batteryPct: Math.min(96, 72 + sunlight * 10), walletPkr: 42800,
      dailyValuePkr: neighborSolar * sunlight * 1.2 * 30.5,
    },
  ];
}

export function timeOfDay(simTime: string): "dawn" | "day" | "dusk" | "night" {
  const [hoursRaw, minutesRaw] = simTime.split(":").map(Number);
  const value = Number.isFinite(hoursRaw) ? hoursRaw + (minutesRaw || 0) / 60 : 12;
  if (value >= 5.5 && value < 7.5) return "dawn";
  if (value >= 7.5 && value < 16.5) return "day";
  if (value >= 16.5 && value < 18.75) return "dusk";
  return "night";
}

export function weatherFor(grid: GridState): string {
  if (grid.active_scenario === "CLOUD_DROP") return "☁️ 24°C Cloudy";
  const mode = timeOfDay(grid.sim_time);
  if (mode === "night") return "🌙 19°C Night";
  if (mode === "dusk") return "🌆 27°C Dusk";
  if (mode === "dawn") return "🌅 22°C Dawn";
  return "☀️ 31°C Clear";
}
