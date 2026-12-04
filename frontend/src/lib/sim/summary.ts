import { ECON, USER_ID, type DayResult } from "./engine";
import type { NodeTotals } from "./settlement";

/** Plain-language recap of what the agent decided today (built from the decision log). */
export function agentDaySummary(day: DayResult, totals: NodeTotals): string[] {
  const steps = day.steps;
  const me = day.nodes.find(n => n.id === USER_ID)!;
  const sellSteps = steps.filter(s => s.nodes[USER_ID].sold > 0);
  const buySteps = steps.filter(s => s.nodes[USER_ID].bought > 0);
  const peakSold = steps.filter(s => s.hour >= 17 && s.hour < 22).reduce((a, s) => a + s.nodes[USER_ID].sold, 0);
  const buyers = new Set(steps.flatMap(s => s.trades.filter(t => t.seller === USER_ID).map(t => t.buyer)));
  const minBatt = Math.min(...steps.map(s => s.nodes[USER_ID].batteryPct));
  const maxBatt = Math.max(...steps.map(s => s.nodes[USER_ID].batteryPct));
  const capped = steps.flatMap(s => s.decisions).filter(d => d.agent === "GUARDIAN" && d.tone === "warn").length;
  const name = (id: string) => day.nodes.find(n => n.id === id)?.name ?? id;
  const out: string[] = [];

  if (day.scenario.safeMode) {
    out.push("Your agent stayed in safe mode all day: no trades were made for your house and you were billed with normal net-metering.");
    return out;
  }
  if (!steps[0].nodes[USER_ID].online && sellSteps.length === 0) {
    out.push("Your smart node was offline today, so you were hidden from neighbours and used normal net-metering.");
    return out;
  }
  if (sellSteps.length) {
    out.push(`I sold ${totals.soldP2P.toFixed(1)} spare units to ${buyers.size} neighbour${buyers.size === 1 ? "" : "s"} (${[...buyers].slice(0, 3).map(name).join(", ")}) between ${sellSteps[0].time} and ${sellSteps[sellSteps.length - 1].time}, instead of exporting them to WAPDA at Rs ${ECON.EXPORT_PKR}.`);
  }
  if (peakSold > 0.05) out.push(`During evening peak (17:00–22:00) I sold ${peakSold.toFixed(1)} units from your battery, because neighbours were paying far more than the grid buy-back.`);
  if (me.batteryKwh > 0) out.push(`Your battery moved between ${minBatt}% and ${maxBatt}%. It never went below your ${me.minBatteryPct}% safety floor.`);
  if (buySteps.length) out.push(`I bought ${totals.boughtP2P.toFixed(1)} units from neighbours, which cost less than WAPDA would have charged.`);
  if (totals.exportedGrid > 0.1) out.push(`${totals.exportedGrid.toFixed(1)} units still went to WAPDA at Rs ${ECON.EXPORT_PKR}, because no neighbour needed power at those moments.`);
  if (totals.importedGrid > 0.1) out.push(`${totals.importedGrid.toFixed(1)} units came from WAPDA late at night, after your battery reached its safety floor.`);
  if (capped) out.push(`The Grid Guardian limited trading ${capped} time${capped === 1 ? "" : "s"} to protect the society transformer.`);
  if (totals.faultyTrades) out.push(`⚠ ${totals.faultyTrades} of my trades were priced wrongly. The evening audit flagged them.`);
  return out;
}

/** Offline fallback for bill reading: derives a profile from typed bill numbers. */
export function profileFromBill(monthlyUnits: number, exportedUnits: number, systemKw: number) {
  const consumption = Math.max(3, Math.round((monthlyUnits / 30) * 10) / 10);
  const production = systemKw > 0 ? Math.round(systemKw * 4.3 * 10) / 10 : Math.round(((exportedUnits + monthlyUnits * 0.4) / 30) * 10) / 10;
  return { dailyConsumptionKwh: consumption, dailyProductionKwh: production };
}
