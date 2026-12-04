import {
  ECON,
  USER_ID,
  simulateDay,
  type DayResult,
  type NodeSpec,
  type Scenario,
  type UserProfile,
} from "./engine";
import {
  settleNode,
  settleSociety,
  type NodeTotals,
  type SocietyTotals,
} from "./settlement";

export type SimulationMode = "online" | "offline";

export interface SimulationWindow {
  days: number;
  dayResults: DayResult[];
  totals: NodeTotals;
  society: SocietyTotals;
  savingsPkr: number;
  fallbackApplied: boolean;
}

export interface SimulationComparison {
  daily: SimulationWindow;
  weekly: SimulationWindow;
}

export interface SavingsPeriod {
  id: "overnight" | "morning" | "solar" | "peak";
  label: string;
  hours: string;
  savingsPkr: number;
  tradedKwh: number;
}

export interface TradeValueStreams {
  salePremiumPkr: number;
  avoidedGridCostPkr: number;
  peakValuePkr: number;
  p2pKwh: number;
  donationKwh: number;
  periods: SavingsPeriod[];
}

export interface NeighborAgentMatch {
  node: NodeSpec;
  score: number;
  onlinePct: number;
  matchedKwh: number;
  expectedKwh: number;
  offerPricePkr: number;
  likelyRole: string;
}

const periodDefinitions: Array<Pick<SavingsPeriod, "id" | "label" | "hours">> = [
  { id: "overnight", label: "Overnight", hours: "22:00–05:00" },
  { id: "morning", label: "Morning", hours: "05:00–10:00" },
  { id: "solar", label: "Solar hours", hours: "10:00–17:00" },
  { id: "peak", label: "Evening peak", hours: "17:00–22:00" },
];

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function sumNodeTotals(totals: readonly NodeTotals[]): NodeTotals {
  const sum = (pick: (value: NodeTotals) => number) => round(totals.reduce((total, value) => total + pick(value), 0));
  return {
    produced: sum(value => value.produced),
    consumed: sum(value => value.consumed),
    selfConsumed: sum(value => value.selfConsumed),
    donated: sum(value => value.donated),
    soldP2P: sum(value => value.soldP2P),
    boughtP2P: sum(value => value.boughtP2P),
    exportedGrid: sum(value => value.exportedGrid),
    importedGrid: sum(value => value.importedGrid),
    totalExported: sum(value => value.totalExported),
    baselineExportIncome: sum(value => value.baselineExportIncome),
    baselineImportCost: sum(value => value.baselineImportCost),
    baselineNet: sum(value => value.baselineNet),
    p2pIncome: sum(value => value.p2pIncome),
    p2pCost: sum(value => value.p2pCost),
    gridExportIncome: sum(value => value.gridExportIncome),
    gridImportCost: sum(value => value.gridImportCost),
    actualNet: sum(value => value.actualNet),
    profit: sum(value => value.profit),
    tradeCount: sum(value => value.tradeCount),
    faultyTrades: sum(value => value.faultyTrades),
  };
}

function sumSocietyTotals(dayResults: readonly DayResult[]): SocietyTotals {
  const totals = dayResults.map(day => settleSociety(day));
  return {
    tradedKwh: round(totals.reduce((sum, value) => sum + value.tradedKwh, 0)),
    tradeCount: totals.reduce((sum, value) => sum + value.tradeCount, 0),
    societyRevenue: round(totals.reduce((sum, value) => sum + value.societyRevenue, 0), 4),
    platformRevenue: round(totals.reduce((sum, value) => sum + value.platformRevenue, 0), 4),
    communitySavings: round(totals.reduce((sum, value) => sum + value.communitySavings, 0)),
    co2Kg: round(totals.reduce((sum, value) => sum + value.co2Kg, 0), 1),
    peakTransformerPct: Math.max(...totals.map(value => value.peakTransformerPct)),
  };
}

function createScenario(mode: SimulationMode, cloudy: boolean, safeMode: boolean): Scenario {
  return {
    cloudy,
    hallucination: false,
    userOffline: mode === "offline",
    marketOffline: mode === "offline",
    safeMode,
  };
}

function runWindow(
  profile: UserProfile,
  mode: SimulationMode,
  cloudy: boolean,
  days: number,
): SimulationWindow {
  const buildDays = (safeMode: boolean) =>
    Array.from({ length: days }, () => simulateDay(profile, createScenario(mode, cloudy, safeMode)));
  let dayResults = buildDays(false);
  let totals = sumNodeTotals(dayResults.map(day => settleNode(day, USER_ID)));
  let fallbackApplied = false;

  if (mode === "online" && totals.profit < -0.01) {
    dayResults = buildDays(true);
    totals = sumNodeTotals(dayResults.map(day => settleNode(day, USER_ID)));
    fallbackApplied = true;
  }

  return {
    days,
    dayResults,
    totals,
    society: sumSocietyTotals(dayResults),
    savingsPkr: Math.max(0, totals.profit),
    fallbackApplied,
  };
}

export function simulateComparison(
  profile: UserProfile,
  mode: SimulationMode,
  cloudy: boolean,
): SimulationComparison {
  return {
    daily: runWindow(profile, mode, cloudy, 1),
    weekly: runWindow(profile, mode, cloudy, 7),
  };
}

function periodForHour(hour: number): SavingsPeriod["id"] {
  if (hour >= 22 || hour < 5) return "overnight";
  if (hour < 10) return "morning";
  if (hour < 17) return "solar";
  return "peak";
}

export function summarizeTradeValue(window: SimulationWindow): TradeValueStreams {
  const amounts: Record<SavingsPeriod["id"], { savingsPkr: number; tradedKwh: number }> = {
    overnight: { savingsPkr: 0, tradedKwh: 0 },
    morning: { savingsPkr: 0, tradedKwh: 0 },
    solar: { savingsPkr: 0, tradedKwh: 0 },
    peak: { savingsPkr: 0, tradedKwh: 0 },
  };
  let salePremiumPkr = 0;
  let avoidedGridCostPkr = 0;
  let peakValuePkr = 0;
  let p2pKwh = 0;

  for (const day of window.dayResults) {
    for (const step of day.steps) {
      const period = periodForHour(step.hour);
      for (const trade of step.trades) {
        let valueAdded = 0;
        if (trade.seller === USER_ID) {
          valueAdded = trade.kwh * (trade.sellerNet - ECON.EXPORT_PKR);
          salePremiumPkr += valueAdded;
        } else if (trade.buyer === USER_ID) {
          valueAdded = trade.kwh * (step.tariff - trade.price);
          avoidedGridCostPkr += valueAdded;
        } else {
          continue;
        }
        amounts[period].savingsPkr += valueAdded;
        amounts[period].tradedKwh += trade.kwh;
        p2pKwh += trade.kwh;
        if (period === "peak") peakValuePkr += valueAdded;
      }
    }
  }

  return {
    salePremiumPkr: round(salePremiumPkr),
    avoidedGridCostPkr: round(avoidedGridCostPkr),
    peakValuePkr: round(peakValuePkr),
    p2pKwh: round(p2pKwh),
    donationKwh: window.totals.donated,
    periods: periodDefinitions.map(period => ({
      ...period,
      savingsPkr: round(amounts[period.id].savingsPkr),
      tradedKwh: round(amounts[period.id].tradedKwh),
    })),
  };
}

export function scoreNeighborAgents(day: DayResult, profile: UserProfile): NeighborAgentMatch[] {
  const userNet = profile.dailyProductionKwh - profile.dailyConsumptionKwh;
  const userNeed = Math.abs(userNet);

  return day.nodes
    .filter(node => !node.isUser)
    .map(node => {
      const onlineSteps = day.steps.filter(step => step.nodes[node.id]?.online).length;
      const onlinePct = onlineSteps / day.steps.length;
      const peerNet = node.dailyProductionKwh - node.dailyConsumptionKwh;
      const complementary = Math.sign(userNet) !== Math.sign(peerNet) && userNeed > 0 && peerNet !== 0
        ? clamp01(Math.min(userNeed, Math.abs(peerNet)) / Math.max(userNeed, Math.abs(peerNet)))
        : userNeed === 0
          ? 0.35
          : 0;
      let matchedKwh = 0;
      let priceWeighted = 0;
      let priceWeight = 0;

      for (const step of day.steps) {
        for (const trade of step.trades) {
          if (!((trade.seller === USER_ID && trade.buyer === node.id) || (trade.buyer === USER_ID && trade.seller === node.id))) {
            continue;
          }
          matchedKwh += trade.kwh;
          priceWeighted += trade.kwh * trade.price;
          priceWeight += trade.kwh;
        }
      }

      const expectedKwh = round(complementary * Math.min(userNeed, Math.abs(peerNet)) * onlinePct);
      const offerPricePkr = priceWeight > 0 ? round(priceWeighted / priceWeight, 1) : ECON.BASE_CLEARING_PKR;
      const matchedRatio = clamp01(matchedKwh / Math.max(0.5, expectedKwh));
      const unitBenefit = userNet < 0
        ? ECON.OFFPEAK_TARIFF_PKR - offerPricePkr
        : offerPricePkr - ECON.SOCIETY_FEE_PKR - ECON.PLATFORM_FEE_PKR - ECON.EXPORT_PKR;
      const priceValue = clamp01(unitBenefit / (ECON.PEAK_TARIFF_PKR - ECON.EXPORT_PKR));
      const score = Math.round(100 * (
        0.35 * onlinePct +
        0.35 * complementary +
        0.2 * priceValue +
        0.1 * matchedRatio
      ));

      return {
        node,
        score,
        onlinePct: round(onlinePct * 100),
        matchedKwh: round(matchedKwh),
        expectedKwh,
        offerPricePkr,
        likelyRole: peerNet > 0 ? "Likely energy seller" : peerNet < 0 ? "Likely energy buyer" : "Flexible energy node",
      };
    })
    .sort((left, right) => right.score - left.score || right.matchedKwh - left.matchedKwh);
}
