/**
 * Echo-Grid client-side day simulator.
 *
 * Deterministic: the same profile + scenario always produces the same day.
 * A full 24h day is computed up-front in 48 half-hour steps; the timelapse UI
 * simply reveals steps up to a cursor. Settlement maths lives in ./settlement.ts.
 */

export const ECON = {
  EXPORT_PKR: 11, // NEPRA 2026 net-billing buy-back rate
  PEAK_TARIFF_PKR: 65, // 17:00–22:00
  OFFPEAK_TARIFF_PKR: 48,
  BASE_CLEARING_PKR: 40,
  SOCIETY_FEE_PKR: 8,
  PLATFORM_FEE_PKR: 1.5,
  TRANSFORMER_KW: 40,
  TRANSFORMER_CAP_PCT: 80,
  STEP_HOURS: 0.5,
  STEPS: 48,
} as const;

export type NodeKind = "prosumer" | "consumer" | "community" | "commercial";
export type LoadShape = "home" | "shop" | "masjid";

export interface UserProfile {
  name: string;
  systemKw: number;
  batteryKwh: number;
  startingBatteryPct: number;
  dailyProductionKwh: number;
  dailyConsumptionKwh: number;
  minBatteryPct: number;
  maxBuyPricePkr: number;
  p2pImportLimitKwh: number;
  p2pExportLimitKwh: number;
  masjidDonationKwh: number;
  source: "demo" | "manual" | "bill";
}

export const DEMO_PROFILE: UserProfile = {
  name: "House 14-A",
  systemKw: 10,
  batteryKwh: 10,
  startingBatteryPct: 50,
  dailyProductionKwh: 43,
  dailyConsumptionKwh: 24,
  minBatteryPct: 30,
  maxBuyPricePkr: 45,
  p2pImportLimitKwh: 30,
  p2pExportLimitKwh: 30,
  masjidDonationKwh: 1,
  source: "demo",
};

/** Typical Pakistani yield ≈ 4.3 kWh per installed kW per day. */
export const estimateProduction = (systemKw: number) => Math.round(systemKw * 4.3 * 10) / 10;

export interface NodeSpec {
  id: string;
  name: string;
  owner: string;
  kind: NodeKind;
  systemKw: number;
  batteryKwh: number;
  dailyProductionKwh: number;
  dailyConsumptionKwh: number;
  minBatteryPct: number;
  maxBuyPricePkr: number;
  loadShape: LoadShape;
  /** Hour ranges [start, end) during which the smart node is online. */
  online: Array<[number, number]>;
  isUser?: boolean;
}

export interface Scenario {
  cloudy: boolean;
  hallucination: boolean;
  userOffline: boolean;
  marketOffline?: boolean;
  /** Failsafe: user's agent is disabled and the house uses plain net-metering. */
  safeMode: boolean;
}

export const DEFAULT_SCENARIO: Scenario = { cloudy: false, hallucination: false, userOffline: false, marketOffline: false, safeMode: false };

export interface NodeStep {
  gen: number;
  use: number;
  selfConsumed: number;
  donated: number;
  charged: number;
  discharged: number;
  batteryPct: number;
  online: boolean;
  sold: number;
  bought: number;
  exported: number;
  imported: number;
}

export interface Trade {
  id: string;
  step: number;
  time: string;
  seller: string;
  buyer: string;
  kwh: number;
  price: number;
  sellerNet: number;
  societyFee: number;
  platformFee: number;
  faulty?: boolean;
}

export type AgentName = "PROSUMER" | "CONSUMER" | "GUARDIAN" | "MARKET" | "SYSTEM";
export interface Decision {
  step: number;
  time: string;
  agent: AgentName;
  nodeId?: string;
  message: string;
  tone: "info" | "good" | "warn" | "bad";
}

export interface StepResult {
  step: number;
  time: string;
  hour: number;
  price: number;
  tariff: number;
  transformerPct: number;
  nodes: Record<string, NodeStep>;
  trades: Trade[];
  decisions: Decision[];
}

export interface DayResult {
  nodes: NodeSpec[];
  steps: StepResult[];
  scenario: Scenario;
}

export const USER_ID = "you";

export function buildNodes(profile: UserProfile, scenario: Scenario): NodeSpec[] {
  const nodes: NodeSpec[] = [
    {
      id: USER_ID, name: profile.name, owner: "You", kind: profile.systemKw > 0 ? "prosumer" : "consumer",
      systemKw: profile.systemKw, batteryKwh: profile.batteryKwh, dailyProductionKwh: profile.dailyProductionKwh,
      dailyConsumptionKwh: profile.dailyConsumptionKwh, minBatteryPct: profile.minBatteryPct, maxBuyPricePkr: profile.maxBuyPricePkr,
      loadShape: "home", online: scenario.userOffline ? [] : [[0, 24]], isUser: true,
    },
    { id: "h14b", name: "House 14-B", owner: "Tariq", kind: "prosumer", systemKw: 8, batteryKwh: 10, dailyProductionKwh: 34, dailyConsumptionKwh: 26, minBatteryPct: 35, maxBuyPricePkr: 45, loadShape: "home", online: [[0, 24]] },
    { id: "h16c", name: "House 16-C", owner: "Dr. Kamran", kind: "prosumer", systemKw: 12, batteryKwh: 15, dailyProductionKwh: 51, dailyConsumptionKwh: 30, minBatteryPct: 30, maxBuyPricePkr: 45, loadShape: "home", online: [[0, 24]] },
    { id: "h17d", name: "House 17-D", owner: "Ayesha", kind: "prosumer", systemKw: 5, batteryKwh: 0, dailyProductionKwh: 21, dailyConsumptionKwh: 15, minBatteryPct: 0, maxBuyPricePkr: 45, loadShape: "home", online: [[10, 24]] },
    { id: "h15a", name: "House 15-A", owner: "Usman", kind: "consumer", systemKw: 0, batteryKwh: 0, dailyProductionKwh: 0, dailyConsumptionKwh: 28, minBatteryPct: 0, maxBuyPricePkr: 46, loadShape: "home", online: [[0, 24]] },
    { id: "h18a", name: "House 18-A", owner: "Bilal", kind: "consumer", systemKw: 0, batteryKwh: 0, dailyProductionKwh: 0, dailyConsumptionKwh: 20, minBatteryPct: 0, maxBuyPricePkr: 44, loadShape: "home", online: [[0, 13], [16, 24]] },
    { id: "shop4b", name: "Plaza Shop 4-B", owner: "Workshop", kind: "commercial", systemKw: 0, batteryKwh: 0, dailyProductionKwh: 0, dailyConsumptionKwh: 34, minBatteryPct: 0, maxBuyPricePkr: 45, loadShape: "shop", online: [[0, 24]] },
    { id: "masjid", name: "Jamia Masjid", owner: "Community", kind: "community", systemKw: 0, batteryKwh: 0, dailyProductionKwh: 0, dailyConsumptionKwh: 12, minBatteryPct: 0, maxBuyPricePkr: 42, loadShape: "masjid", online: [[0, 24]] },
  ];
  return scenario.marketOffline ? nodes.map(node => ({ ...node, online: [] })) : nodes;
}

export const fmtTime = (step: number) => {
  const minutes = step * 30;
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

export function timeMode(hour: number): "dawn" | "day" | "dusk" | "night" {
  if (hour >= 5.5 && hour < 7.5) return "dawn";
  if (hour >= 7.5 && hour < 16.5) return "day";
  if (hour >= 16.5 && hour < 18.75) return "dusk";
  return "night";
}

export const tariffAt = (hour: number) => (hour >= 17 && hour < 22 ? ECON.PEAK_TARIFF_PKR : ECON.OFFPEAK_TARIFF_PKR);

const solarShape = (h: number) => (h < 6 || h > 18 ? 0 : Math.pow(Math.sin((Math.PI * (h - 6)) / 12), 1.3));
function loadShape(shape: LoadShape, h: number) {
  if (shape === "shop") return h >= 9 && h < 19 ? 1 : 0.08;
  if (shape === "masjid") return 0.35 + (Math.abs(h - 13.3) < 0.75 || Math.abs(h - 19.5) < 0.75 || Math.abs(h - 5) < 0.5 ? 1.6 : 0) + (h >= 12 && h < 17 ? 0.4 : 0);
  // home: base + morning bump + strong evening (AC/lights) peak
  return 0.45 + 0.55 * Math.exp(-((h - 8) ** 2) / 2) + 1.4 * Math.exp(-((h - 20.5) ** 2) / 5) + (h >= 12 && h < 17 ? 0.35 : 0);
}
const centers = Array.from({ length: ECON.STEPS }, (_, i) => i * ECON.STEP_HOURS + 0.25);
const solarNorm = centers.reduce((sum, h) => sum + solarShape(h), 0);
const loadNorms: Record<LoadShape, number> = {
  home: centers.reduce((s, h) => s + loadShape("home", h), 0),
  shop: centers.reduce((s, h) => s + loadShape("shop", h), 0),
  masjid: centers.reduce((s, h) => s + loadShape("masjid", h), 0),
};

const isOnline = (node: NodeSpec, h: number) => node.online.some(([a, b]) => h >= a && h < b);
const r2 = (v: number) => Math.round(v * 1000) / 1000;
const nodeName = (nodes: NodeSpec[], id: string) => nodes.find(n => n.id === id)?.name ?? id;

export function simulateDay(profile: UserProfile, scenario: Scenario = DEFAULT_SCENARIO): DayResult {
  const nodes = buildNodes(profile, scenario);
  const startingBatteryPct = Math.min(100, Math.max(0, profile.startingBatteryPct));
  const soc: Record<string, number> = Object.fromEntries(
    nodes.map(n => [n.id, n.batteryKwh * (n.isUser ? startingBatteryPct : 50) / 100])
  );
  const wasOnline: Record<string, boolean> = Object.fromEntries(nodes.map(n => [n.id, isOnline(n, 0)]));
  const steps: StepResult[] = [];
  let tradeSeq = 0;
  let remainingP2pImportKwh = Math.max(0, profile.p2pImportLimitKwh);
  let remainingP2pExportKwh = Math.max(0, profile.p2pExportLimitKwh);
  let remainingDonationKwh = Math.min(10, Math.max(0, profile.masjidDonationKwh));

  // Per-node per-step generation/consumption.
  const genAt = (n: NodeSpec, i: number) => {
    const h = centers[i];
    const cloud = scenario.cloudy && h >= 11 && h < 15.5 ? 0.35 : 1;
    return (n.dailyProductionKwh * solarShape(h) / solarNorm) * cloud;
  };
  const useAt = (n: NodeSpec, i: number) => (n.dailyConsumptionKwh * loadShape(n.loadShape, centers[i])) / loadNorms[n.loadShape];

  for (let i = 0; i < ECON.STEPS; i++) {
    const hour = i * ECON.STEP_HOURS;
    const time = fmtTime(i);
    const tariff = tariffAt(hour);
    const decisions: Decision[] = [];
    const ns: Record<string, NodeStep> = {};
    const surplus: Record<string, number> = {};
    const deficit: Record<string, number> = {};
    const marketSurplus: Record<string, number> = {};
    const marketDeficit: Record<string, number> = {};

    for (const n of nodes) {
      const online = isOnline(n, hour + 0.01);
      if (online !== wasOnline[n.id] && i > 0) {
        decisions.push(online
          ? { step: i, time, agent: "SYSTEM", nodeId: n.id, tone: "good", message: `${n.name} (${n.owner}) came online — now visible to the whole neighbourhood and ready to trade.` }
          : { step: i, time, agent: "SYSTEM", nodeId: n.id, tone: "warn", message: `${n.name} went offline — hidden from neighbours. It falls back to the normal WAPDA meter until it reconnects.` });
      }
      wasOnline[n.id] = online;

      const gen = genAt(n, i);
      const use = useAt(n, i);
      const selfConsumed = Math.min(gen, use);
      let net = gen - use;
      const cap = n.batteryKwh;
      const minKwh = (cap * n.minBatteryPct) / 100;
      const rate = cap * 0.5 * ECON.STEP_HOURS; // 0.5C
      let charged = 0;
      let discharged = 0;
      if (cap > 0) {
        if (net > 0) {
          charged = Math.min(net, cap - soc[n.id], rate);
          soc[n.id] += charged;
          net -= charged;
        } else if (net < 0) {
          discharged = Math.min(-net, Math.max(0, soc[n.id] - minKwh), rate);
          soc[n.id] -= discharged;
          net += discharged;
        }
      }
      let donated = 0;
      if (n.isUser && online && hour >= 13 && hour < 16 && net > 0 && remainingDonationKwh > 0) {
        donated = Math.min(net, remainingDonationKwh);
        net -= donated;
        remainingDonationKwh -= donated;
      }
      // Evening peak: the agent sells spare battery energy it forecasts it will not need tonight.
      if (online && !(scenario.safeMode && n.id === USER_ID) && cap > 0 && hour >= 17 && hour < 22 && net >= 0) {
        let needTonight = 0;
        for (let k = i + 1; k < ECON.STEPS; k++) needTonight += Math.max(0, useAt(n, k) - genAt(n, k));
        const spare = soc[n.id] - minKwh - needTonight * 0.9;
        if (spare > 0.05) {
          const s = Math.min(spare, rate);
          soc[n.id] -= s;
          net += s;
          discharged += s;
        }
      }
      ns[n.id] = { gen: r2(gen), use: r2(use), selfConsumed: r2(selfConsumed), donated: r2(donated), charged: r2(charged), discharged: r2(discharged), batteryPct: cap > 0 ? Math.round((soc[n.id] / cap) * 100) : 0, online, sold: 0, bought: 0, exported: 0, imported: 0 };
      if (net > 0) {
        surplus[n.id] = net;
        marketSurplus[n.id] = n.isUser ? Math.min(net, remainingP2pExportKwh) : net;
      } else if (net < 0) {
        deficit[n.id] = -net;
        marketDeficit[n.id] = n.isUser ? Math.min(-net, remainingP2pImportKwh) : -net;
      }
    }

    // --- Market clearing (online nodes only) ---
    const tradable = (id: string) => ns[id].online && !(scenario.safeMode && id === USER_ID);
    const sellers = Object.keys(marketSurplus).filter(tradable);
    const supply = sellers.reduce((s, id) => s + marketSurplus[id], 0);
    const demandAll = Object.keys(marketDeficit).filter(tradable).reduce((s, id) => s + marketDeficit[id], 0);
    const scarcity = supply > 0 ? demandAll / supply : 2;
    const price = Math.round(Math.min(42, Math.max(38, 38 + 2 * Math.min(scarcity, 2))) * 2) / 2;
    const buyers = Object.keys(marketDeficit).filter(id => tradable(id) && (nodes.find(n => n.id === id)!.maxBuyPricePkr >= price));
    const demand = buyers.reduce((s, id) => s + marketDeficit[id], 0);
    const loadKw = nodes.reduce((s, n) => s + ns[n.id].use, 0) / ECON.STEP_HOURS;
    let transformerPct = Math.round((loadKw / ECON.TRANSFORMER_KW) * 1000) / 10;
    const trades: Trade[] = [];

    const capKwh = Math.max(0, ((ECON.TRANSFORMER_CAP_PCT - Math.min(transformerPct, ECON.TRANSFORMER_CAP_PCT)) / 100) * ECON.TRANSFORMER_KW * ECON.STEP_HOURS + 6);
    let volume = Math.min(supply, demand, capKwh);
    if (supply > 0 && demand > 0 && Math.min(supply, demand) > capKwh) {
      decisions.push({ step: i, time, agent: "GUARDIAN", tone: "warn", message: `Transformer protection: limited P2P flow to ${capKwh.toFixed(1)} kWh this half-hour to stay under the 80% thermal cap.` });
    }
    if (volume > 0.01) {
      // Pro-rata allocation: every seller gets a fair share of every buyer.
      for (const b of buyers) {
        const bShare = (marketDeficit[b] / demand) * volume;
        for (const s of sellers) {
          let kwh = (marketSurplus[s] / supply) * bShare;
          if (kwh < 0.005) continue;
          kwh = r2(kwh);
          let p = price;
          let faulty = false;
          if (scenario.hallucination && s === USER_ID && hour >= 10 && hour < 15) { p = 5; faulty = true; }
          if (scenario.hallucination && b === USER_ID && hour >= 17) { p = 72; faulty = true; }
          const fees = ECON.SOCIETY_FEE_PKR + ECON.PLATFORM_FEE_PKR;
          trades.push({ id: `t${++tradeSeq}`, step: i, time, seller: s, buyer: b, kwh, price: p, sellerNet: Math.max(0, p - fees), societyFee: p > fees ? ECON.SOCIETY_FEE_PKR : 0, platformFee: p > fees ? ECON.PLATFORM_FEE_PKR : 0, faulty });
          ns[s].sold += kwh; ns[b].bought += kwh;
        }
      }
      transformerPct = Math.round(transformerPct * 0.92 * 10) / 10; // local power avoids upstream transformer import
    } else volume = 0;

    remainingP2pExportKwh = Math.max(0, remainingP2pExportKwh - ns[USER_ID].sold);
    remainingP2pImportKwh = Math.max(0, remainingP2pImportKwh - ns[USER_ID].bought);

    // Residual energy goes to / comes from WAPDA.
    for (const n of nodes) {
      const st = ns[n.id];
      if (surplus[n.id]) st.exported = r2(Math.max(0, surplus[n.id] - st.sold));
      if (deficit[n.id]) st.imported = r2(Math.max(0, deficit[n.id] - st.bought));
      st.sold = r2(st.sold); st.bought = r2(st.bought);
    }

    // --- Human-readable agent reasoning for the user's node and the market ---
    const you = ns[USER_ID];
    const youSpec = nodes[0];
    if (you.online && scenario.safeMode) {
      if (i % 8 === 0) decisions.push({ step: i, time, agent: "SYSTEM", nodeId: USER_ID, tone: "warn", message: "Safe mode: your agent is paused while our team investigates. Your house uses normal net-metering — nothing is lost." });
    } else if (you.online) {
      if (surplus[USER_ID] && you.sold > 0) {
        const myTrades = trades.filter(t => t.seller === USER_ID);
        const avg = myTrades.reduce((s, t) => s + t.price * t.kwh, 0) / Math.max(0.001, you.sold);
        decisions.push(myTrades.some(t => t.faulty)
          ? { step: i, time, agent: "PROSUMER", nodeId: USER_ID, tone: "bad", message: `⚠ Agent priced your surplus at Rs ${avg.toFixed(0)}/unit — below the Rs 11 export rate. This looks like a model error; settlement audit will catch it.` }
          : { step: i, time, agent: "PROSUMER", nodeId: USER_ID, tone: "good", message: `Sold ${you.sold.toFixed(2)} units to ${[...new Set(myTrades.map(t => nodeName(nodes, t.buyer)))].join(", ")} at Rs ${avg.toFixed(1)} instead of Rs 11 export (battery ${you.batteryPct}%).` });
      } else if (surplus[USER_ID] && i % 2 === 0) {
        decisions.push({ step: i, time, agent: "PROSUMER", nodeId: USER_ID, tone: "info", message: `Battery ${you.batteryPct}% full; no neighbour needs power right now, so ${you.exported.toFixed(2)} spare units go to WAPDA at Rs 11.` });
      }
      if (deficit[USER_ID] && you.bought > 0) {
        const myTrades = trades.filter(t => t.buyer === USER_ID);
        const avg = myTrades.reduce((s, t) => s + t.price * t.kwh, 0) / Math.max(0.001, you.bought);
        decisions.push(myTrades.some(t => t.faulty)
          ? { step: i, time, agent: "CONSUMER", nodeId: USER_ID, tone: "bad", message: `⚠ Agent bought ${you.bought.toFixed(2)} units at Rs ${avg.toFixed(0)} — more than the Rs ${tariff} grid price. Flagged for audit.` }
          : { step: i, time, agent: "CONSUMER", nodeId: USER_ID, tone: "good", message: `Bought ${you.bought.toFixed(2)} units from neighbours at Rs ${avg.toFixed(1)} instead of Rs ${tariff} from WAPDA.` });
      } else if (deficit[USER_ID] && youSpec.batteryKwh > 0 && you.batteryPct <= youSpec.minBatteryPct + 1 && i % 3 === 0) {
        decisions.push({ step: i, time, agent: "CONSUMER", nodeId: USER_ID, tone: "info", message: `Battery is at your ${youSpec.minBatteryPct}% safety floor — protecting it and drawing ${you.imported.toFixed(2)} units from the grid.` });
      }
      if (hour === 17) decisions.push({ step: i, time, agent: "MARKET", tone: "info", message: `Peak hours started: WAPDA now costs Rs ${ECON.PEAK_TARIFF_PKR}/unit. Agents switch batteries to evening-sale mode.` });
    } else if (i % 6 === 0) {
      decisions.push({ step: i, time, agent: "SYSTEM", nodeId: USER_ID, tone: "warn", message: "Your smart node is offline — using normal net-metering (Rs 11 export / WAPDA import)." });
    }
    if (trades.length && i % 2 === 0) {
      const vol = trades.reduce((s, t) => s + t.kwh, 0);
      decisions.push({ step: i, time, agent: "GUARDIAN", tone: "info", message: `Approved ${trades.length} trades (${vol.toFixed(1)} units) at Rs ${price}. Transformer ${transformerPct}% < 80% cap.` });
    }

    steps.push({ step: i, time, hour, price, tariff, transformerPct, nodes: ns, trades, decisions });
  }

  return { nodes, steps, scenario };
}
