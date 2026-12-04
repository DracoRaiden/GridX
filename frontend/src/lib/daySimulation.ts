import {
  UNIT_ECONOMICS,
} from "@/types/grid";

export interface DaySimulationInputs {
  systemKw: number;
  dailyProductionKwh: number;
  dailyConsumptionKwh: number;
  minBatteryGuardrailPct?: number;
  maxBuyPricePkr?: number;
  masjidDonationKwh?: number;
}

export interface EnergyTransaction {
  step: number;
  time: string;
  direction: "SOLD" | "BOUGHT";
  kwh: number;
  pricePkr: number;
  sellerNetPkr: number;
  societyFeePkr: number;
  platformFeePkr: number;
}

export interface DaySimulationResult {
  producedKwh: number;
  consumedKwh: number;
  selfConsumedKwh: number;
  exportedToGridKwh: number;
  gridImportedKwh: number;
  p2pSoldKwh: number;
  p2pBoughtKwh: number;
  baselineNetPkr: number;
  modeledNetPkr: number;
  modeledProfitPkr: number;
  finalNetPkr: number;
  safetyFallback: boolean;
  transactions: EnergyTransaction[];
}

const HALF_HOURS = 48;

function distributionWeights(input: (hour: number) => number): number[] {
  const weights = Array.from({ length: HALF_HOURS }, (_, step) => input(step / 2));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

function solarShape(hour: number): number {
  if (hour < 6 || hour >= 18) return 0;
  return Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
}

function loadShape(hour: number): number {
  const morning = hour >= 6 && hour < 10 ? 1.45 : 0;
  const evening = hour >= 17 && hour < 23 ? 1.65 : 0;
  const daytime = hour >= 10 && hour < 17 ? 0.8 : 0;
  const overnight = hour < 6 || hour >= 23 ? 0.62 : 0;
  return Math.max(morning, evening, daytime, overnight);
}

function clampInput(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function simulateDay(inputs: DaySimulationInputs): DaySimulationResult {
  const systemKw = clampInput(inputs.systemKw);
  const dailyProductionKwh = clampInput(inputs.dailyProductionKwh);
  const dailyConsumptionKwh = clampInput(inputs.dailyConsumptionKwh);
  const minBatteryGuardrailPct = Math.min(90, Math.max(10, inputs.minBatteryGuardrailPct ?? 30));
  const maxBuyPricePkr = Math.min(65, Math.max(25, inputs.maxBuyPricePkr ?? 45));
  const masjidDonationKwh = Math.min(10, Math.max(0, inputs.masjidDonationKwh ?? 0));
  const productionWeights = distributionWeights(step => solarShape((step + 6) % 24));
  const consumptionWeights = distributionWeights(step => loadShape((step + 6) % 24));
  const transactions: EnergyTransaction[] = [];

  let selfConsumedKwh = 0;
  let exportedToGridKwh = 0;
  let gridImportedKwh = 0;
  let p2pSoldKwh = 0;
  let p2pBoughtKwh = 0;
  let remainingCharityKwh = masjidDonationKwh;

  // Higher battery reserve holds back a modest fraction of daytime surplus for backup
  const sellableSurplusRatio = Math.max(0.35, 1 - Math.max(0, minBatteryGuardrailPct - 20) / 140);
  const canBuyP2p = maxBuyPricePkr >= UNIT_ECONOMICS.P2P_CLEARING_PKR;

  let baselineNetPkr = 0;
  let modeledNetPkr = 0;

  for (let step = 0; step < HALF_HOURS; step += 1) {
    const produced = dailyProductionKwh * productionWeights[step];
    const consumed = dailyConsumptionKwh * consumptionWeights[step];
    const selfConsumed = Math.min(produced, consumed);
    let surplus = Math.max(0, produced - consumed);
    const deficit = Math.max(0, consumed - produced);
    const hour = (step / 2 + 6) % 24;
    const daylight = solarShape(hour);

    // Optional Masjid charity pledge routed during afternoon solar hours (13:00-16:00)
    if (remainingCharityKwh > 0 && hour >= 13 && hour < 16 && surplus > 0) {
      const donated = Math.min(surplus * 0.5, remainingCharityKwh);
      surplus -= donated;
      remainingCharityKwh -= donated;
    }

    // The local pool is a transparent demo assumption, not live neighborhood telemetry.
    const simulatedNeighborDemand = Math.max(0.12, systemKw * 0.035);
    const simulatedNeighborSupply = Math.max(0.08, systemKw * 0.022) * daylight;
    const p2pSold = Math.min(surplus * sellableSurplusRatio, simulatedNeighborDemand);
    const p2pBought = canBuyP2p ? Math.min(deficit, simulatedNeighborSupply) : 0;
    const gridExport = surplus - p2pSold;
    const gridImport = deficit - p2pBought;

    selfConsumedKwh += selfConsumed;
    exportedToGridKwh += gridExport;
    gridImportedKwh += gridImport;
    p2pSoldKwh += p2pSold;
    p2pBoughtKwh += p2pBought;

    baselineNetPkr += selfConsumed * UNIT_ECONOMICS.WAPDA_TARIFF_PKR
      + gridExport * UNIT_ECONOMICS.SOLAR_EXPORT_PKR
      - gridImport * UNIT_ECONOMICS.WAPDA_TARIFF_PKR;
    modeledNetPkr += selfConsumed * UNIT_ECONOMICS.WAPDA_TARIFF_PKR
      + p2pSold * UNIT_ECONOMICS.SELLER_NET_PKR
      + gridExport * UNIT_ECONOMICS.SOLAR_EXPORT_PKR
      - p2pBought * UNIT_ECONOMICS.P2P_CLEARING_PKR
      - gridImport * UNIT_ECONOMICS.WAPDA_TARIFF_PKR;

    const timeMinutes = (step * 30 + 360) % (24 * 60);
    const time = `${String(Math.floor(timeMinutes / 60)).padStart(2, "0")}:${String(timeMinutes % 60).padStart(2, "0")}`;
    if (p2pSold > 0.001) {
      transactions.push({
        step, time, direction: "SOLD", kwh: p2pSold,
        pricePkr: UNIT_ECONOMICS.P2P_CLEARING_PKR,
        sellerNetPkr: p2pSold * UNIT_ECONOMICS.SELLER_NET_PKR,
        societyFeePkr: p2pSold * UNIT_ECONOMICS.SOCIETY_FEE_PKR,
        platformFeePkr: p2pSold * UNIT_ECONOMICS.PLATFORM_FEE_PKR,
      });
    } else if (p2pBought > 0.001) {
      transactions.push({
        step, time, direction: "BOUGHT", kwh: p2pBought,
        pricePkr: UNIT_ECONOMICS.P2P_CLEARING_PKR,
        sellerNetPkr: p2pBought * UNIT_ECONOMICS.SELLER_NET_PKR,
        societyFeePkr: p2pBought * UNIT_ECONOMICS.SOCIETY_FEE_PKR,
        platformFeePkr: p2pBought * UNIT_ECONOMICS.PLATFORM_FEE_PKR,
      });
    }
  }

  const modeledProfitPkr = modeledNetPkr - baselineNetPkr;
  const safetyFallback = modeledProfitPkr < 0;
  return {
    producedKwh: dailyProductionKwh,
    consumedKwh: dailyConsumptionKwh,
    selfConsumedKwh,
    exportedToGridKwh,
    gridImportedKwh,
    p2pSoldKwh,
    p2pBoughtKwh,
    baselineNetPkr,
    modeledNetPkr,
    modeledProfitPkr,
    finalNetPkr: safetyFallback ? baselineNetPkr : modeledNetPkr,
    safetyFallback,
    transactions,
  };
}

export function simulationSummary(result: DaySimulationResult): string {
  const activity = result.p2pSoldKwh > 0
    ? `The agent matched ${result.p2pSoldKwh.toFixed(1)} kWh of surplus with neighborhood demand.`
    : result.p2pBoughtKwh > 0
      ? `The agent sourced ${result.p2pBoughtKwh.toFixed(1)} kWh locally before using grid power.`
      : "No local trade was available in this profile, so the baseline grid/export path was retained.";
  return `${activity} It prioritized self-use, settled trades at Rs. 40.00/kWh, paid sellers Rs. 30.50/kWh, and accounted for the Rs. 8.00 society transit and Rs. 1.50 platform fees. This is an illustrative rules-based demo, not an actual AI or utility settlement.`;
}
