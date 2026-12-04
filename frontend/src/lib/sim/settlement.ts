/**
 * Settlement & audit — intentionally plain, hard-coded arithmetic (no AI).
 *
 * 1. Baseline ("business as usual" net-metering): every unit you did not use
 *    yourself is exported at Rs 11; every unit you lacked is bought from WAPDA
 *    at the time-of-use tariff.
 * 2. Actual (Echo-Grid): each settled trade is re-priced from its own record,
 *    plus whatever still went to / came from WAPDA.
 * 3. Profit = Actual − Baseline. If negative → failsafe.
 */
import { ECON, type DayResult, type Trade } from "./engine";

export interface NodeTotals {
  produced: number;
  consumed: number;
  selfConsumed: number;
  donated: number;
  soldP2P: number;
  boughtP2P: number;
  exportedGrid: number;
  importedGrid: number;
  /** Units that left the house (P2P + grid). */
  totalExported: number;
  baselineExportIncome: number;
  baselineImportCost: number;
  baselineNet: number;
  p2pIncome: number;
  p2pCost: number;
  gridExportIncome: number;
  gridImportCost: number;
  actualNet: number;
  profit: number;
  tradeCount: number;
  faultyTrades: number;
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function settleNode(day: DayResult, nodeId: string, uptoStep = day.steps.length - 1): NodeTotals {
  const t: NodeTotals = {
    produced: 0, consumed: 0, selfConsumed: 0, donated: 0, soldP2P: 0, boughtP2P: 0, exportedGrid: 0, importedGrid: 0, totalExported: 0,
    baselineExportIncome: 0, baselineImportCost: 0, baselineNet: 0, p2pIncome: 0, p2pCost: 0,
    gridExportIncome: 0, gridImportCost: 0, actualNet: 0, profit: 0, tradeCount: 0, faultyTrades: 0,
  };
  for (const s of day.steps.slice(0, uptoStep + 1)) {
    const n = s.nodes[nodeId];
    if (!n) continue;
    t.produced += n.gen;
    t.consumed += n.use;
    t.selfConsumed += n.selfConsumed;
    t.donated += n.donated;
    t.soldP2P += n.sold;
    t.boughtP2P += n.bought;
    t.exportedGrid += n.exported;
    t.importedGrid += n.imported;

    // (1) Baseline: what today's normal net-metering would have paid / charged.
    t.baselineExportIncome += (n.sold + n.exported) * ECON.EXPORT_PKR;
    t.baselineImportCost += (n.bought + n.imported) * s.tariff;

    // (2) Actual: re-price every settled trade from its own record.
    for (const tr of s.trades) {
      if (tr.seller === nodeId) { t.p2pIncome += tr.kwh * tr.sellerNet; t.tradeCount++; if (tr.faulty) t.faultyTrades++; }
      if (tr.buyer === nodeId) { t.p2pCost += tr.kwh * tr.price; t.tradeCount++; if (tr.faulty) t.faultyTrades++; }
    }
    t.gridExportIncome += n.exported * ECON.EXPORT_PKR;
    t.gridImportCost += n.imported * s.tariff;
  }
  t.totalExported = t.soldP2P + t.exportedGrid;
  t.baselineNet = t.baselineExportIncome - t.baselineImportCost;
  t.actualNet = t.p2pIncome + t.gridExportIncome - t.p2pCost - t.gridImportCost;
  // (3) Profit
  t.profit = t.actualNet - t.baselineNet;
  (Object.keys(t) as Array<keyof NodeTotals>).forEach(k => { t[k] = round(t[k]); });
  return t;
}

export interface SocietyTotals {
  tradedKwh: number;
  tradeCount: number;
  societyRevenue: number;
  platformRevenue: number;
  communitySavings: number;
  co2Kg: number;
  peakTransformerPct: number;
}

export function settleSociety(day: DayResult, uptoStep = day.steps.length - 1): SocietyTotals {
  const trades: Trade[] = day.steps.slice(0, uptoStep + 1).flatMap(s => s.trades);
  const tradedKwh = trades.reduce((s, t) => s + t.kwh, 0);
  const communitySavings = day.nodes.reduce((s, n) => s + settleNode(day, n.id, uptoStep).profit, 0);
  return {
    tradedKwh: round(tradedKwh),
    tradeCount: trades.length,
    societyRevenue: round(trades.reduce((s, t) => s + t.kwh * t.societyFee, 0), 4),
    platformRevenue: round(trades.reduce((s, t) => s + t.kwh * t.platformFee, 0), 4),
    communitySavings: round(communitySavings),
    co2Kg: round(tradedKwh * 0.45, 1),
    peakTransformerPct: Math.max(...day.steps.slice(0, uptoStep + 1).map(s => s.transformerPct)),
  };
}

export const pkr = (v: number, signed = false) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}Rs ${Math.abs(v).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
export const kwh = (v: number) => `${v.toFixed(1)} units`;
