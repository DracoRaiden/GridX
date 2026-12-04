import { BookOpen, Building2, CircleHelp, CloudSun, FileSearch, Gauge, House, ListTree, Mic, Play, ShieldCheck, Sun } from "lucide-react";

const walkthrough = [
  { icon: Gauge, title: "Microgrid overview", text: "The society control room. Follow the neighborhood energy map, current grid status, agent activity, and shared society totals. Select a connected node to inspect its energy view." },
  { icon: ListTree, title: "Society nodes", text: "An operator's directory of homes and equipment. The neighborhood map shows online nodes only; an offline node cannot trade. The operator directory keeps its last reported details and clearly labeled energy estimates for administration." },
  { icon: ShieldCheck, title: "Agent operations", text: "An operator's safety desk. Review grid scenarios, transformer loading, and the latest reported protection alerts. This workspace does not replace a utility protection system." },
  { icon: FileSearch, title: "Bill audit", text: "Upload an electricity bill or try a sample. The configured API extracts units, credits, and estimated savings. You can also ask the voice agent about energy controls." },
  { icon: Play, title: "Day simulation", text: "Edit system size and daily energy totals, or import an estimated profile from a bill. Play the 24-hour demo to compare ordinary net-metering with illustrative local trades." },
  { icon: CloudSun, title: "Live weather grounding", text: "The dashboard badge shows current Open-Meteo cloud cover and shortwave radiation. Click it to change between Swabi, Peshawar, Lahore, and Islamabad. The matching hourly forecast grounds the backend prosumer profile; if unavailable, the deterministic curve stays unchanged." },
  { icon: Mic, title: "Voice agent", text: "Ask about the demo or submit an energy command in English, Urdu, or Roman Urdu. Commands depend on the configured backend and its supported guardrails." },
];

export default function DemoDocumentation({ resident = false }: { resident?: boolean }) {
  return (
    <div className="space-y-4">
      <section className="solis-card p-5 sm:p-6">
        <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><BookOpen className="h-5 w-5" /></span><div><p className="text-[9px] font-bold uppercase tracking-[.18em] text-orange-500">Echo-Grid • quick guide</p><h2 className="mt-1 text-xl font-black">A plain-language walkthrough</h2><p className="mt-2 max-w-3xl text-xs leading-5 solis-muted">This demo shows how a society could coordinate rooftop solar. The live dashboard uses the configured backend/Firebase connection; the day timelapse is a separate, local illustration and does not send trades to the grid.</p></div></div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {walkthrough.filter(item => !resident || !["Society nodes", "Agent operations"].includes(item.title)).map(({ icon: Icon, title, text }, index) => <article key={title} className="solis-card p-4"><div className="flex items-center justify-between"><span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-500/10 text-cyan-600"><Icon className="h-4 w-4" /></span><span className="font-mono text-[9px] solis-muted">0{index + 1}</span></div><h3 className="mt-3 text-xs font-bold">{title}</h3><p className="mt-2 text-[10px] leading-5 solis-muted">{text}</p></article>)}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="solis-card p-5">
          <div className="flex items-center gap-2"><Building2 className="h-4 w-4 text-orange-500" /><h3 className="text-sm font-bold">{resident ? "Your resident workspace" : "Two different workspaces"}</h3></div>
          <div className="mt-4 space-y-3">
            <div className="flex gap-3 rounded-xl border p-3" style={{ borderColor: "var(--solis-border)" }}><House className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><p className="text-[10px] leading-5 solis-muted"><b className="text-[var(--solis-text)]">Resident:</b> focus on your home&apos;s solar, usage, battery and wallet; scan a bill, run the private day demo, and ask questions. Society-wide controls are reserved for operators.</p></div>
            {!resident && <div className="flex gap-3 rounded-xl border p-3" style={{ borderColor: "var(--solis-border)" }}><Building2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" /><p className="text-[10px] leading-5 solis-muted"><b className="text-[var(--solis-text)]">Admin/operator:</b> see the neighborhood node directory, shared metrics, transformer status and reported grid events. Offline nodes cannot trade; operator views can retain their last reported readings.</p></div>}
          </div>
        </section>
        <section className="solis-card p-5">
          <div className="flex items-center gap-2"><Sun className="h-4 w-4 text-amber-500" /><h3 className="text-sm font-bold">Prices, safeguards &amp; demo limits</h3></div>
          <ul className="mt-3 space-y-2 text-[10px] leading-5 solis-muted">
            <li>• A buyer pays Rs. 40/kWh for a local trade. The seller receives Rs. 30.50; Rs. 8 goes to society transit and Rs. 1.50 to the platform.</li>
            <li>• The comparison uses Rs. 65/kWh for grid energy and Rs. 11/kWh for exported solar. These are demo contract assumptions, not a current tariff quote.</li>
            <li>• Live agent ticks use the Open-Meteo hourly cloud and shortwave forecast matching the simulated timestamp to adjust House 14-A&apos;s deterministic solar profile. The 24-hour day simulation remains a separate local illustration.</li>
            <li>• If Open-Meteo is unavailable, the dashboard labels weather unavailable and the backend retains the unadjusted deterministic solar profile.</li>
            <li>• The local day simulation uses estimated neighbor availability and typical time-of-day curves. Its results are illustrative, not measured or guaranteed.</li>
            <li>• If the modeled result is negative, the demo reverts the displayed result to baseline. It cannot contact the team; production escalation requires a configured backend.</li>
            <li>• Bill and voice features require the API to be running. Do not upload sensitive bills to an untrusted deployment.</li>
          </ul>
        </section>
      </div>
      <section className="flex items-start gap-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-cyan-600" /><p className="text-[10px] leading-5 solis-muted"><b className="text-[var(--solis-text)]">Need a quick answer?</b> Open Voice Agent and ask what it can do, how the trading price is split, or how the demo calculates savings. Live commands require a healthy API.</p></section>
    </div>
  );
}
