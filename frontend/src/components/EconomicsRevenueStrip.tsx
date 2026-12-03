import { Coins, Leaf, Landmark, Zap } from "lucide-react";
import type { SocietyMetrics } from "@/types/grid";

export default function EconomicsRevenueStrip({ metrics }: { metrics: SocietyMetrics }) {
  const cards = [
    { label: "Society Transit Revenue", value: `Rs. ${metrics.society_transit_revenue_pkr.toFixed(2)}`, sub: "@ Rs. 8.00/kWh", icon: Landmark, color: "text-sky-400" },
    { label: "Echo-Grid Commission", value: `Rs. ${metrics.echogrid_platform_fee_pkr.toFixed(2)}`, sub: "@ Rs. 1.50/kWh take-rate", icon: Coins, color: "text-violet-400" },
    { label: "Total P2P Energy Cleared", value: `${metrics.total_kwh_traded.toFixed(1)} kWh`, sub: "Behind-the-meter trades", icon: Zap, color: "text-emerald-400" },
    { label: "CO2 Displaced", value: `${metrics.co2_saved_kg.toFixed(1)} kg`, sub: "vs. diesel / thermal", icon: Leaf, color: "text-emerald-400" },
  ];
  return (
    <section className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{cards.map(({ label, value, sub, icon: Icon, color }) => (
        <div key={label} className="rounded-xl border border-slate-800/80 bg-slate-900/70 p-4"><div className="flex items-center justify-between"><p className="text-[10px] text-slate-500">{label}</p><Icon className={`h-4 w-4 ${color}`} /></div><p className="mt-2 font-mono text-lg font-bold text-white">{value}</p><p className="mt-1 text-[9px] text-slate-500">{sub}</p></div>
      ))}</div>
      <div className="overflow-hidden rounded-xl border border-slate-800">
        <div className="flex h-10 text-[10px] font-bold"><div className="flex w-[76.25%] items-center px-3 bg-emerald-500 text-slate-950">Rs. 30.50 Seller</div><div className="flex w-[20%] items-center px-3 bg-sky-500 text-slate-950">Rs. 8 Society</div><div className="flex w-[3.75%] min-w-10 items-center justify-center bg-violet-500 text-white" title="Rs. 1.50 Echo-Grid">1.5</div></div>
      </div>
    </section>
  );
}
