/** Echo-GRID brand mark: a house roofline whose ridge is a lightning bolt, wrapped in "echo" rings. */
export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="eg-logo-bg" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#fb923c" /><stop offset="1" stopColor="#ea580c" /></linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="url(#eg-logo-bg)" />
      <path d="M11 24.5 24 13l13 11.5" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 23v11.5h18V23" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinejoin="round" opacity=".95" />
      <path d="m25.6 20.5-5 7.4h4.2l-2 6.3 6.1-8.4h-4.3l1-5.3Z" fill="#fff7d6" />
      <path d="M38.5 31.5a17 17 0 0 0 0-15M41.8 34.5a21.5 21.5 0 0 0 0-21" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}

export default function Logo({ subtitle = true, className = "" }: { subtitle?: boolean; className?: string }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      <span className="leading-tight">
        <b className="block text-[15px] font-black tracking-tight">Echo<span className="text-orange-500">-GRID</span></b>
        {subtitle && <small className="block text-[10px] font-medium opacity-60">Power, Shared Locally</small>}
      </span>
    </span>
  );
}
