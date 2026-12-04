import { Activity, Coins, Leaf, Sun, Zap } from "lucide-react";
import type { GridState, HousesState, SocietyMetrics } from "@/types/grid";

export default function SocietyOverviewCards({ grid, houses, metrics }: { grid: GridState; houses: HousesState; metrics: SocietyMetrics }) {
  const totalSolar = houses.house_a.solar_kw + houses.house_b.solar_kw;
  const cards = [
    { title: "Society Power & Capacity", primary: `${totalSolar.toFixed(2)} kW`, primaryLabel: "Live Solar Generation", secondary: `${grid.transformer_load_pct.toFixed(1)}%`, secondaryLabel: `Transformer Load / ${grid.transformer_cap_pct}% cap`, icon: Sun, color: "text-orange-500" },
    { title: "Active P2P Clearing", primary: `${metrics.total_kwh_traded.toFixed(1)} kWh`, primaryLabel: "Session Traded", secondary: "Rs. 40.00/kWh", secondaryLabel: "vs Rs. 65 Grid Peak", icon: Zap, color: "text-emerald-500" },
    { title: "Society B2B Revenue", primary: `Rs. ${metrics.society_transit_revenue_pkr.toFixed(2)}`, primaryLabel: "Society Transit @ Rs. 8/kWh", secondary: `Rs. ${metrics.echogrid_platform_fee_pkr.toFixed(2)}`, secondaryLabel: "Echo-Grid @ Rs. 1.50/kWh", icon: Coins, color: "text-cyan-500" },
    { title: "Community & Green Impact", primary: `${houses.masjid.total_donated_kwh.toFixed(1)} kWh`, primaryLabel: "Jamia Masjid Donated", secondary: `${metrics.co2_saved_kg.toFixed(1)} kg CO₂`, secondaryLabel: "Diesel Offset", icon: Leaf, color: "text-emerald-500" },
  ];
  return (
    <section className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
      {cards.map(({ title, primary, primaryLabel, secondary, secondaryLabel, icon: Icon, color }) => (
        <article key={title} className="solis-card min-h-[150px] p-4">
          <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold solis-muted">{title}</p><p className={`mt-2 font-mono text-xl font-bold ${color}`}>{primary}</p><p className="text-[9px] solis-muted">{primaryLabel}</p></div><Icon aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} strokeWidth={1.8} /></div>
          <div className="mt-3 flex items-center gap-1.5 border-t pt-2 text-[10px]" style={{ borderColor: "var(--solis-border)" }}><Icon className={`h-3 w-3 ${color}`} /><span className="font-mono font-bold">{secondary}</span><span className="solis-muted">{secondaryLabel}</span></div>
        </article>
      ))}
      <div className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-2 font-mono text-[10px] solis-muted" style={{ borderColor: "var(--solis-border)", background: "var(--solis-sidebar)" }}>
        <Activity className="h-3.5 w-3.5 text-orange-500" /><strong className="text-orange-500">Rs. 40.00 / kWh</strong><span>Rs. 30.50 Seller Net</span><span>+</span><span className="text-cyan-500">Rs. 8.00 Society Transit</span><span>+</span><span>Rs. 1.50 Echo-Grid</span><span>= Rs. 40.00</span>
      </div>
    </section>
  );
}
