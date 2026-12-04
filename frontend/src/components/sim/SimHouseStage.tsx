"use client";

import { BatteryCharging, Home, Sun, Zap } from "lucide-react";
import SolarHouse from "@/components/SolarHouse";
import { timeMode, type NodeStep } from "@/lib/sim/engine";

interface Props {
  hour: number;
  node: NodeStep;
  price: number;
  tariff: number;
  cloudy?: boolean;
  minBatteryPct?: number;
  compact?: boolean;
  idPrefix?: string;
}

const kw = (kwhPerStep: number) => (kwhPerStep / 0.5).toFixed(2);

export function flowStatus(node: NodeStep, price: number, tariff: number) {
  if (!node.online) return { label: "Offline • normal net-metering", tone: "text-slate-400", dot: "bg-slate-400" };
  if (node.sold > 0.005) return { label: `Selling ${kw(node.sold)} kW to neighbours @ Rs ${price}`, tone: "text-emerald-400", dot: "bg-emerald-400" };
  if (node.bought > 0.005) return { label: `Buying ${kw(node.bought)} kW from neighbours @ Rs ${price}`, tone: "text-cyan-400", dot: "bg-cyan-400" };
  if (node.exported > 0.005) return { label: `Exporting ${kw(node.exported)} kW to WAPDA @ Rs 11`, tone: "text-amber-400", dot: "bg-amber-400" };
  if (node.imported > 0.005) return { label: `Importing ${kw(node.imported)} kW from WAPDA @ Rs ${tariff}`, tone: "text-rose-400", dot: "bg-rose-400" };
  return { label: "Self-powered • balanced", tone: "text-emerald-400", dot: "bg-emerald-400" };
}

export default function SimHouseStage({ hour, node, price, tariff, cloudy = false, minBatteryPct = 30, compact = false, idPrefix = "sim" }: Props) {
  const mode = timeMode(hour);
  const night = mode === "night";
  const dusk = mode === "dusk";
  const dawn = mode === "dawn";
  const sunT = Math.min(1, Math.max(0, (hour - 6) / 12));
  const sunX = 90 + sunT * 820;
  const sunY = 250 - Math.sin(sunT * Math.PI) * 190;
  const selling = node.online && node.sold > 0.005;
  const buying = node.online && node.bought > 0.005;
  const exporting = node.exported > 0.005;
  const importing = node.imported > 0.005;
  const status = flowStatus(node, price, tariff);
  const g = (id: string) => `${idPrefix}-${id}`;

  const chips = [
    { icon: Sun, label: "Solar", value: `${kw(node.gen)} kW`, color: "text-orange-400" },
    { icon: Home, label: "Home use", value: `${kw(node.use)} kW`, color: "text-cyan-400" },
    { icon: BatteryCharging, label: `Battery (min ${minBatteryPct}%)`, value: `${node.batteryPct}%`, color: "text-emerald-400" },
  ];

  return (
    <div className="relative w-full overflow-hidden rounded-2xl">
      <svg viewBox="0 0 1000 560" className="block h-auto w-full" role="img" aria-label={`House at ${Math.floor(hour)}:00 — ${status.label}`}>
        <defs>
          <linearGradient id={g("sky")} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={night ? "#070b14" : dusk ? "#5b2a4e" : dawn ? "#f4a77a" : "#5fb4e6"} style={{ transition: "stop-color 1s" }} />
            <stop offset="1" stopColor={night ? "#172033" : dusk ? "#f59e5b" : dawn ? "#ffe1b0" : "#d9f1ff"} style={{ transition: "stop-color 1s" }} />
          </linearGradient>
          <linearGradient id={g("ground")} x1="0" x2="0" y1="0" y2="1"><stop stopColor={night ? "#17211d" : "#a9c9a4"} /><stop offset="1" stopColor={night ? "#0e1412" : "#dfe9d8"} /></linearGradient>
          <filter id={g("blur")}><feGaussianBlur stdDeviation="14" /></filter>
        </defs>
        <rect width="1000" height="560" fill={`url(#${g("sky")})`} />
        {night && <g fill="#fff7d6">{[[80, 60], [190, 120], [330, 40], [470, 90], [610, 50], [720, 130], [860, 70], [940, 160], [260, 180], [560, 170]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 ? 1.2 : 1.9} opacity={0.5 + (i % 4) * 0.12} />)}</g>}
        {/* sun / moon */}
        {hour >= 6 && hour <= 18.5 ? <g style={{ transition: "transform .7s linear" }} transform={`translate(${sunX} ${sunY})`}>
          <circle r="70" fill={dusk || dawn ? "#fdba74" : "#fde68a"} opacity=".25" filter={`url(#${g("blur")})`} />
          <circle r="34" fill={dusk || dawn ? "#fb923c" : "#fde68a"} />
        </g> : <g transform="translate(830 90)"><circle r="26" fill="#f8e6bf" /><circle cx="11" cy="-7" r="23" fill="#0b1220" opacity=".85" /></g>}
        {(cloudy && hour >= 10 && hour < 16) && <g fill={night ? "#1f2937" : "#94a3b8"} opacity=".85" className="slow-cloud"><ellipse cx="240" cy="110" rx="90" ry="28" /><ellipse cx="300" cy="95" rx="60" ry="34" /><ellipse cx="520" cy="80" rx="110" ry="30" /><ellipse cx="590" cy="66" rx="64" ry="36" /></g>}
        {!night && !cloudy && <g fill="#fff" opacity=".65"><ellipse cx="200" cy="90" rx="70" ry="15" /><ellipse cx="240" cy="80" rx="40" ry="18" /><ellipse cx="760" cy="170" rx="80" ry="13" /></g>}
        <path d="M0 330 150 215l120 85 180-140 150 125 130-100 270 170v45H0Z" fill={night ? "#1b2433" : dusk ? "#8a6575" : "#8fb7b2"} opacity=".75" />
        <path d="M0 350 210 280l120 70 180-85 140 75 160-95 190 110v40H0Z" fill={night ? "#141c27" : dusk ? "#a7807d" : "#78a29b"} opacity=".8" />
        <path d="M0 370h1000v190H0Z" fill={`url(#${g("ground")})`} />

        {/* WAPDA pylon (left) */}
        <g stroke={night ? "#64748b" : "#475569"} strokeWidth="3" fill="none" opacity=".9">
          <path d="M70 470 95 330l25 140M80 410h30M86 375h18M70 345h50M95 330v-10" />
          <path d="M120 345c80 30 140 60 210 95" strokeWidth="1.5" opacity=".6" />
        </g>
        <text x="95" y="500" textAnchor="middle" fontSize="15" fontWeight="700" fill={night ? "#94a3b8" : "#334155"}>WAPDA</text>
        {/* Neighbour houses (right) */}
        <g opacity=".95">
          {[[880, 420], [935, 462]].map(([x, y], i) => <g key={i} transform={`translate(${x} ${y})`}>
            <path d="M-26 0v-26l26-18 26 18V0Z" fill={night ? "#2c3038" : "#f1f5f9"} stroke={night ? "#475569" : "#94a3b8"} strokeWidth="2" />
            <rect x="-14" y="-20" width="9" height="9" fill={night ? "#fbbf24" : "#93c5fd"} /><rect x="5" y="-20" width="9" height="9" fill={night ? "#fbbf24" : "#93c5fd"} />
          </g>)}
        </g>
        <text x="905" y="500" textAnchor="middle" fontSize="15" fontWeight="700" fill={night ? "#94a3b8" : "#334155"}>Neighbours</text>

        {/* energy flow lines */}
        <path d="M335 445 C 230 470, 170 470, 120 450" fill="none" stroke={importing ? "#fb7185" : exporting ? "#fbbf24" : "transparent"} strokeWidth="4" className="conduit-flow" style={{ animationDirection: importing ? "reverse" : "normal" }} />
        <path d="M690 450 C 760 470, 820 465, 860 440" fill="none" stroke={selling ? "#34d399" : buying ? "#22d3ee" : "transparent"} strokeWidth="4" className="conduit-flow" style={{ animationDirection: buying ? "reverse" : "normal" }} />

        <SolarHouse ox={451} oy={262} s={17} mode={mode} idPrefix={g("house")} activeFlow={node.gen > 0.01 || selling} />
        {!node.online && <g><rect x="380" y="20" width="240" height="40" rx="20" fill="#0f172a" opacity=".8" /><text x="500" y="46" textAnchor="middle" fontSize="16" fontWeight="700" fill="#cbd5e1">● Node offline</text></g>}
      </svg>

      {/* Live readings */}
      <div className={`${compact ? "grid" : "grid sm:absolute sm:left-3 sm:top-3 sm:w-[190px]"} grid-cols-3 gap-2 p-2 sm:grid-cols-1 sm:p-0`}>
        {chips.map(({ icon: Icon, label, value, color }) => (
          <div key={label} className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-white shadow-lg backdrop-blur">
            <p className="flex items-center gap-1.5 text-[10px] text-slate-300"><Icon className={`h-3 w-3 ${color}`} /><span className="truncate">{label}</span></p>
            <p className={`font-mono text-sm font-bold sm:text-base ${color}`}>{value}</p>
          </div>
        ))}
      </div>
      <div className="mx-2 mb-2 flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-[11px] text-white backdrop-blur sm:absolute sm:bottom-3 sm:left-1/2 sm:mx-0 sm:mb-0 sm:-translate-x-1/2 sm:whitespace-nowrap">
        <span className={`h-2 w-2 shrink-0 rounded-full ${status.dot} ${node.online ? "animate-pulse" : ""}`} />
        <Zap className={`h-3.5 w-3.5 shrink-0 ${status.tone}`} />
        <span className={`font-semibold ${status.tone}`}>{status.label}</span>
      </div>
    </div>
  );
}
