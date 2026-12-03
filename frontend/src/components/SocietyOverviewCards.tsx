import { Activity, Coins, Leaf, Sun, Zap } from "lucide-react";
import type { GridState, HousesState, SocietyMetrics } from "@/types/grid";

function MiniGraphic({ kind }: { kind: "solar" | "trade" | "revenue" | "green" }) {
  if (kind === "solar") return <svg viewBox="0 0 90 70" className="h-16 w-20" aria-hidden="true"><path d="M10 45 45 25 80 45 45 65Z" fill="#0f766e" /><path d="m18 41 27-15 27 15-27 15Z" fill="#fb923c" stroke="#fdba74" /><path d="m30 35 27 15M42 29v27M54 35 27 50" stroke="#7dd3fc" strokeWidth="1.5" /><path d="M45 25v-9M41 20l4-4 4 4" stroke="#f97316" strokeWidth="2" /></svg>;
  if (kind === "trade") return <svg viewBox="0 0 90 70" className="h-16 w-20" aria-hidden="true"><rect x="17" y="12" width="56" height="48" rx="8" fill="#26303c" stroke="#485564" /><path d="M17 25h56" stroke="#64748b" /><path d="M30 35h9v9h-9zm19 0h9v9h-9z" fill="#fb923c" /><path d="m43 52 6-7-6-7" fill="none" stroke="#34d399" strokeWidth="3" /></svg>;
  if (kind === "revenue") return <svg viewBox="0 0 90 70" className="h-16 w-20" aria-hidden="true"><ellipse cx="46" cy="50" rx="27" ry="9" fill="#0e7490" /><path d="M19 39c0-5 12-9 27-9s27 4 27 9v11c0 5-12 9-27 9s-27-4-27-9Z" fill="#0891b2" /><ellipse cx="46" cy="39" rx="27" ry="9" fill="#22d3ee" /><path d="M46 34v12m-5-8c0-3 10-3 10 0s-10 3-10 6 10 3 10 0" fill="none" stroke="#164e63" strokeWidth="2" /></svg>;
  return <svg viewBox="0 0 90 70" className="h-16 w-20" aria-hidden="true"><path d="M15 49 45 22l30 27v12H15Z" fill="#14532d" /><path d="M27 48a18 18 0 0 1 36 0" fill="#f59e0b" /><path d="M35 48v13m20-13v13" stroke="#fde68a" strokeWidth="3" /><path d="M44 16c-6 7-5 12 1 13 3-6 5-10-1-13Zm3 12c-2 7 1 10 6 7-1-5-2-8-6-7Z" fill="#4ade80" /></svg>;
}

export default function SocietyOverviewCards({ grid, houses, metrics }: { grid: GridState; houses: HousesState; metrics: SocietyMetrics }) {
  const totalSolar = houses.house_a.solar_kw + houses.house_b.solar_kw;
  const cards = [
    { title: "Society Power & Capacity", primary: `${totalSolar.toFixed(2)} kW`, primaryLabel: "Live Solar Generation", secondary: `${grid.transformer_load_pct.toFixed(1)}%`, secondaryLabel: `Transformer Load / ${grid.transformer_cap_pct}% cap`, icon: Sun, graphic: "solar" as const, color: "text-orange-500" },
    { title: "Active P2P Clearing", primary: `${metrics.total_kwh_traded.toFixed(1)} kWh`, primaryLabel: "Session Traded", secondary: "Rs. 40.00/kWh", secondaryLabel: "vs Rs. 65 Grid Peak", icon: Zap, graphic: "trade" as const, color: "text-emerald-500" },
    { title: "Society B2B Revenue", primary: `Rs. ${metrics.society_transit_revenue_pkr.toFixed(2)}`, primaryLabel: "Society Transit @ Rs. 8/kWh", secondary: `Rs. ${metrics.echogrid_platform_fee_pkr.toFixed(2)}`, secondaryLabel: "Echo-Grid @ Rs. 1.50/kWh", icon: Coins, graphic: "revenue" as const, color: "text-cyan-500" },
    { title: "Community & Green Impact", primary: `${houses.masjid.total_donated_kwh.toFixed(1)} kWh`, primaryLabel: "Jamia Masjid Donated", secondary: `${metrics.co2_saved_kg.toFixed(1)} kg CO₂`, secondaryLabel: "Diesel Offset", icon: Leaf, graphic: "green" as const, color: "text-emerald-500" },
  ];
  return (
    <section className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
      {cards.map(({ title, primary, primaryLabel, secondary, secondaryLabel, icon: Icon, graphic, color }) => (
        <article key={title} className="solis-card min-h-[150px] p-4">
          <div className="flex items-start justify-between"><div><p className="text-[10px] font-semibold solis-muted">{title}</p><p className={`mt-2 font-mono text-xl font-bold ${color}`}>{primary}</p><p className="text-[9px] solis-muted">{primaryLabel}</p></div><MiniGraphic kind={graphic} /></div>
          <div className="mt-3 flex items-center gap-1.5 border-t pt-2 text-[10px]" style={{ borderColor: "var(--solis-border)" }}><Icon className={`h-3 w-3 ${color}`} /><span className="font-mono font-bold">{secondary}</span><span className="solis-muted">{secondaryLabel}</span></div>
        </article>
      ))}
      <div className="col-span-full flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-2 font-mono text-[10px] solis-muted" style={{ borderColor: "var(--solis-border)", background: "var(--solis-sidebar)" }}>
        <Activity className="h-3.5 w-3.5 text-orange-500" /><strong className="text-orange-500">Rs. 40.00 / kWh</strong><span>Rs. 30.50 Seller Net</span><span>+</span><span className="text-cyan-500">Rs. 8.00 Society Transit</span><span>+</span><span>Rs. 1.50 Echo-Grid</span><span>= Rs. 40.00</span>
      </div>
    </section>
  );
}
