"use client";

/**
 * SolarHouse — a geometry-correct isometric two-storey solar villa.
 *
 * Every feature (walls, windows, door, PV panels, garage, battery, inverter)
 * is described in 3D world units and projected through a single isometric
 * transform, so all details sit exactly on their wall / roof planes.
 *
 * World axes:  +x → screen right-down,  +y → screen left-down,  +z → up.
 * Visible faces are those facing +x ("side"), +y ("front") and +z ("top").
 */

type V3 = [number, number, number];

export type HouseVariant = "home" | "community" | "workshop";

export function makeIso(ox: number, oy: number, s: number) {
  const p = (x: number, y: number, z: number): [number, number] => [ox + (x - y) * s, oy + (x + y) * s * 0.5 - z * s];
  const fmt = (pts: V3[]) => pts.map(([x, y, z]) => { const [a, b] = p(x, y, z); return `${a.toFixed(1)} ${b.toFixed(1)}`; });
  const poly = (pts: V3[]) => `M${fmt(pts).join("L")}Z`;
  const line = (pts: V3[]) => `M${fmt(pts).join("L")}`;
  /** Rectangle on a front-facing wall (y constant). */
  const fr = (y: number, x0: number, x1: number, z0: number, z1: number) => poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]);
  /** Rectangle on a side-facing wall (x constant). */
  const sr = (x: number, y0: number, y1: number, z0: number, z1: number) => poly([[x, y1, z0], [x, y0, z0], [x, y0, z1], [x, y1, z1]]);
  /** Rectangle on a horizontal plane (z constant). */
  const tr = (z: number, x0: number, x1: number, y0: number, y1: number) => poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
  return { p, poly, line, fr, sr, tr };
}

/** Screen-space anchor points (for callout leader lines) in the same coordinate system. */
export function houseAnchors(ox: number, oy: number, s: number) {
  const { p } = makeIso(ox, oy, s);
  return {
    panels: p(5, 5.4, 8.4),
    load: p(10, 5, 5.4),
    inverter: p(10.9, 6.4, 3.1),
    battery: p(9.4, 7.65, 1.75),
    meter: p(15.5, 3.1, 2.9),
  };
}

function palette(mode: string) {
  const night = mode === "night";
  const dusk = mode === "dusk" || mode === "sunset";
  const dawn = mode === "dawn";
  const glow = night || dusk;
  if (night) return {
    glow, night, front: "#2c3038", side: "#1f2228", trim: "#3d434d", edge: "#4b5260", roof: "#171a1f", roofEdge: "#2f343d",
    frame: "#121418", sill: "#454c57", panelA: "#1d2533", panelB: "#121821", panelLine: "#3c4a60", panelFrame: "#5b6676",
    slabTop: "#1f2a26", slabFront: "#161c1a", slabSide: "#111614", paving: "#2c3134", drive: "#272b2f",
    garageDoor: "#2a2e35", garageSlat: "#3a3f48", door: "#5a3822", doorPanel: "#7b4d2d", doorStroke: "#c79a6a",
    rail: "rgba(148,163,184,.18)", railStroke: "#64748b", shrub: "#1b2b22", shrubHi: "#24392d", shadow: "rgba(0,0,0,.45)",
  };
  if (dusk) return {
    glow, night, front: "#f1d9c3", side: "#cfa688", trim: "#fff1e2", edge: "#b08066", roof: "#3f4552", roofEdge: "#f6e3d1",
    frame: "#5b4636", sill: "#fff6ec", panelA: "#28466b", panelB: "#152a45", panelLine: "#f7b98a", panelFrame: "#e8d5c4",
    slabTop: "#9fae86", slabFront: "#7e8a69", slabSide: "#6c7759", paving: "#e3d2bf", drive: "#d1c0ad",
    garageDoor: "#d9bfa8", garageSlat: "#bf9f86", door: "#7a4a2b", doorPanel: "#9a6440", doorStroke: "#5a361f",
    rail: "rgba(255,237,213,.35)", railStroke: "#fff1e2", shrub: "#5f7a4d", shrubHi: "#7a9660", shadow: "rgba(80,40,30,.28)",
  };
  return {
    glow, night, front: dawn ? "#fbf1e6" : "#f7f9fb", side: dawn ? "#e4d2c2" : "#dbe2ea", trim: "#ffffff", edge: "#b6c2cf", roof: "#4b5563", roofEdge: "#eef2f6",
    frame: "#4b5563", sill: "#ffffff", panelA: "#2b5c8f", panelB: "#123257", panelLine: "#a9d1f5", panelFrame: "#dfe7ef",
    slabTop: "#b7d3a8", slabFront: "#94b285", slabSide: "#7e9c71", paving: "#eceee9", drive: "#dfe2dd",
    garageDoor: "#eef1f4", garageSlat: "#c9d1da", door: "#8b5a35", doorPanel: "#a8714a", doorStroke: "#5c3a22",
    rail: "rgba(191,219,254,.35)", railStroke: "#ffffff", shrub: "#5f9a62", shrubHi: "#7fb97d", shadow: "rgba(30,41,59,.18)",
  };
}

interface Props {
  ox: number;
  oy: number;
  s: number;
  mode: string;
  idPrefix: string;
  variant?: HouseVariant;
  activeFlow?: boolean;
}

export default function SolarHouse({ ox, oy, s, mode, idPrefix, variant = "home", activeFlow = false }: Props) {
  const { p, poly, line, fr, sr, tr } = makeIso(ox, oy, s);
  const c = palette(mode);
  const id = (name: string) => `${idPrefix}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;
  const glassFill = c.glow ? url("glass-warm") : url("glass-day");
  const glowFilter = c.glow ? url("glow") : undefined;
  const sw = Math.max(1, s * 0.09);
  const hasSolar = variant !== "community";

  // ---------- window builders ----------
  const frontWindow = (y: number, x0: number, x1: number, z0: number, z1: number, cols = 1, transom = false) => {
    const f = 0.14;
    const mullions: string[] = [];
    for (let i = 1; i < cols; i++) { const x = x0 + ((x1 - x0) * i) / cols; mullions.push(line([[x, y, z0 + f], [x, y, z1 - f]])); }
    if (transom) { const z = z0 + (z1 - z0) * 0.72; mullions.push(line([[x0 + f, y, z], [x1 - f, y, z]])); }
    const w = x1 - x0, h = z1 - z0;
    return (
      <g key={`fw-${x0}-${z0}-${y}`}>
        {c.glow && <path d={poly([[x0 - 0.3, y + 3, 0], [x1 + 0.3, y + 3, 0], [x1, y, 0], [x0, y, 0]])} fill="#fbbf24" opacity={z0 < 2 ? 0.16 : 0} filter={url("soft")} />}
        <path d={fr(y, x0, x1, z0, z1)} fill={c.frame} />
        <path d={fr(y, x0 + f, x1 - f, z0 + f, z1 - f)} fill={glassFill} filter={glowFilter} />
        {!c.glow && <path d={poly([[x0 + f, y, z1 - f], [x0 + f + w * 0.45, y, z1 - f], [x0 + f, y, z1 - f - h * 0.55]])} fill="#fff" opacity=".35" />}
        <path d={fr(y, x0 + f, x1 - f, z1 - f - 0.12, z1 - f)} fill="#000" opacity=".18" />
        {mullions.length > 0 && <path d={mullions.join("")} stroke={c.frame} strokeWidth={sw * 1.2} />}
        <path d={fr(y + 0.12, x0 - 0.12, x1 + 0.12, z0 - 0.16, z0)} fill={c.sill} />
      </g>
    );
  };
  const sideWindow = (x: number, y0: number, y1: number, z0: number, z1: number, cols = 1) => {
    const f = 0.14;
    const mullions: string[] = [];
    for (let i = 1; i < cols; i++) { const y = y0 + ((y1 - y0) * i) / cols; mullions.push(line([[x, y, z0 + f], [x, y, z1 - f]])); }
    return (
      <g key={`sw-${y0}-${z0}-${x}`}>
        <path d={sr(x, y0, y1, z0, z1)} fill={c.frame} />
        <path d={sr(x, y0 + f, y1 - f, z0 + f, z1 - f)} fill={glassFill} filter={glowFilter} opacity={c.glow ? 1 : 0.9} />
        {!c.glow && <path d={poly([[x, y1 - f, z1 - f], [x, y1 - f - (y1 - y0) * 0.45, z1 - f], [x, y1 - f, z1 - f - (z1 - z0) * 0.55]])} fill="#fff" opacity=".3" />}
        {mullions.length > 0 && <path d={mullions.join("")} stroke={c.frame} strokeWidth={sw * 1.2} />}
        <path d={sr(x + 0.12, y0 - 0.12, y1 + 0.12, z0 - 0.16, z0)} fill={c.sill} />
      </g>
    );
  };

  // ---------- roof geometry (gable, ridge along x) ----------
  const eaveZ = 6.57, ridgeZ = 10, ridgeY = 3.5, frontEaveY = 7.5, rx0 = -0.4, rx1 = 10.4;
  const slope = (x: number, t: number): V3 => [x, frontEaveY - (frontEaveY - ridgeY) * t, eaveZ + (ridgeZ - eaveZ) * t];

  // Solar panel array on the front roof slope: 6 columns x 3 rows.
  const panels: { d: string; cells: string }[] = [];
  if (hasSolar) {
    const cols = 6, rows = 3, xa = 0.5, xb = 9.5, ta = 0.1, tb = 0.9, gx = 0.12, gt = 0.025;
    const pw = (xb - xa) / cols, ph = (tb - ta) / rows;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const x0 = xa + k * pw + gx / 2, x1 = x0 + pw - gx;
      const t0 = ta + r * ph + gt / 2, t1 = t0 + ph - gt;
      const cells = [1, 2, 3].map(i => line([slope(x0 + ((x1 - x0) * i) / 4, t0), slope(x0 + ((x1 - x0) * i) / 4, t1)])).join("")
        + [1, 2].map(i => line([slope(x0, t0 + ((t1 - t0) * i) / 3), slope(x1, t0 + ((t1 - t0) * i) / 3)])).join("");
      panels.push({ d: poly([slope(x0, t0), slope(x1, t0), slope(x1, t1), slope(x0, t1)]), cells });
    }
  }

  // Arched gable window on the x=10 gable wall.
  const arch: V3[] = [[10, 2.95, 7.5], [10, 4.05, 7.5]];
  for (let i = 0; i <= 16; i++) { const a = (Math.PI * i) / 16; arch.push([10, 3.5 + 0.55 * Math.cos(a), 8.35 + 0.55 * Math.sin(a)]); }
  const archInner: V3[] = [[10, 3.08, 7.62], [10, 3.92, 7.62]];
  for (let i = 0; i <= 16; i++) { const a = (Math.PI * i) / 16; archInner.push([10, 3.5 + 0.42 * Math.cos(a), 8.35 + 0.42 * Math.sin(a)]); }

  const [knobX, knobY] = p(3.25, 7, 1.55);
  const [lampX, lampY] = p(2.8, 7.9, 3.25);
  const [invX, invY] = p(10.9, 6.6, 2.3);
  const [domeCx, domeCy] = p(12.75, 3.6, 3.8);

  return (
    <g>
      <defs>
        <linearGradient id={id("glass-day")} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#e0f2fe" /><stop offset=".55" stopColor="#93c5fd" /><stop offset="1" stopColor="#3b6ea8" /></linearGradient>
        <linearGradient id={id("glass-warm")} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#fff4cc" /><stop offset=".5" stopColor="#fcd34d" /><stop offset="1" stopColor="#d97706" /></linearGradient>
        <linearGradient id={id("panel")} x1="0" x2="1" y1="0" y2="1"><stop stopColor={c.panelA} /><stop offset="1" stopColor={c.panelB} /></linearGradient>
        <linearGradient id={id("roof")} x1="0" x2="1" y1="0" y2="0"><stop stopColor={c.roof} /><stop offset="1" stopColor={c.night ? "#1f232a" : "#5b6573"} /></linearGradient>
        <linearGradient id={id("battery")} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#ffffff" /><stop offset="1" stopColor="#d7dee6" /></linearGradient>
        <filter id={id("glow")} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={s * 0.45} result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <filter id={id("soft")} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={s * 0.6} /></filter>
      </defs>

      {/* ground shadow + plot slab */}
      <path d={tr(-0.35, -0.6, 17.4, -0.4, 11.4)} fill={c.shadow} filter={url("soft")} />
      <path d={tr(0, -1.2, 16.5, -1, 10.5)} fill={c.slabTop} />
      <path d={fr(10.5, -1.2, 16.5, -0.35, 0)} fill={c.slabFront} />
      <path d={sr(16.5, -1, 10.5, -0.35, 0)} fill={c.slabSide} />
      <path d={tr(0, 2.1, 3.5, 8.4, 10.5)} fill={c.paving} />
      <path d={tr(0, 11.6, 15.3, 6.4, 10.5)} fill={c.drive} />
      {[0.5, 4.5, 8.5].map(x => <path key={x} d={tr(0, x, x + 2.4, 7.25, 7.6)} fill={c.shrub} opacity=".6" />)}

      {/* main two-storey block: x 0..10, y 0..7, z 0..7 */}
      <path d={fr(7, 0, 10, 0, 7)} fill={c.front} stroke={c.edge} strokeWidth={sw} strokeLinejoin="round" />
      <path d={sr(10, 0, 7, 0, 7)} fill={c.side} stroke={c.edge} strokeWidth={sw} strokeLinejoin="round" />
      <path d={fr(7.05, 0, 10, 3.45, 3.7)} fill={c.trim} opacity=".9" />
      <path d={sr(10.05, 0, 7, 3.45, 3.7)} fill={c.trim} opacity=".6" />
      {/* plinth */}
      <path d={fr(7.02, 0, 10, 0, 0.3)} fill={c.night ? "#22262c" : "#9aa5b1"} opacity=".7" />

      {/* side windows (upper floor, above garage roof) */}
      {sideWindow(10, 1.1, 2.9, 4.4, 6.0, 2)}
      {sideWindow(10, 4.1, 5.9, 4.4, 6.0, 2)}

      {/* gable wall + arched window */}
      <path d={poly([[10, 0, 7], [10, 7, 7], [10, ridgeY, ridgeZ]])} fill={c.side} stroke={c.edge} strokeWidth={sw} strokeLinejoin="round" />
      <path d={poly(arch)} fill={c.frame} />
      <path d={poly(archInner)} fill={glassFill} filter={glowFilter} />
      <path d={line([[10, 3.5, 7.62], [10, 3.5, 8.77]]) + line([[10, 3.08, 8.35], [10, 3.92, 8.35]])} stroke={c.frame} strokeWidth={sw} />

      {/* front windows: upper row + large ground-floor glazing */}
      {frontWindow(7, 0.9, 2.7, 4.2, 6.0, 2, true)}
      {frontWindow(7, 4.1, 5.9, 4.2, 6.0, 2, true)}
      {frontWindow(7, 7.3, 9.1, 4.2, 6.0, 2, true)}
      {frontWindow(7, 5.0, 8.7, 0.55, 3.0, 3)}

      {/* entrance: door frame, brown door with panels, side light */}
      <path d={tr(0.25, 1.5, 4.4, 7, 8.5)} fill={c.paving} />
      <path d={fr(8.5, 1.5, 4.4, 0, 0.25)} fill={c.night ? "#3a4048" : "#cfd5db"} />
      <path d={sr(4.4, 7, 8.5, 0, 0.25)} fill={c.night ? "#2b3036" : "#b8c0c8"} />
      <path d={fr(7, 1.85, 3.75, 0.25, 3.15)} fill={c.trim} />
      <path d={fr(7, 2.0, 3.55, 0.25, 3.0)} fill={c.door} stroke={c.doorStroke} strokeWidth={sw} />
      <path d={fr(7, 2.2, 3.35, 1.85, 2.8) + fr(7, 2.2, 3.35, 0.45, 1.6)} fill={c.doorPanel} stroke={c.doorStroke} strokeWidth={sw * 0.8} />
      <circle cx={knobX} cy={knobY} r={s * 0.11} fill="#fbbf24" stroke="#92400e" strokeWidth={sw * 0.5} />
      <path d={fr(7, 3.85, 4.35, 0.6, 3.0)} fill={c.frame} />
      <path d={fr(7, 3.95, 4.25, 0.7, 2.9)} fill={glassFill} filter={glowFilter} />

      {/* chimney (behind ridge, drawn before front slope) */}
      {variant !== "community" && <>
        <path d={fr(2.5, 1.4, 2.5, 8.0, 11.3)} fill={c.front} stroke={c.edge} strokeWidth={sw} />
        <path d={sr(2.5, 1.5, 2.5, 8.0, 11.3)} fill={c.side} stroke={c.edge} strokeWidth={sw} />
        <path d={tr(11.3, 1.3, 2.6, 1.4, 2.6)} fill={c.roofEdge} stroke={c.edge} strokeWidth={sw * 0.6} />
      </>}

      {/* front roof slope */}
      <path d={poly([slope(rx0, 0), slope(rx1, 0), slope(rx1, 1), slope(rx0, 1)])} fill={url("roof")} stroke={c.roofEdge} strokeWidth={sw} strokeLinejoin="round" />
      {/* solar panels */}
      {panels.map((pn, i) => <g key={i}><path d={pn.d} fill={url("panel")} stroke={c.panelFrame} strokeWidth={sw} strokeLinejoin="round" /><path d={pn.cells} stroke={c.panelLine} strokeWidth={sw * 0.45} opacity=".75" /></g>)}
      {hasSolar && !c.night && <path d={poly([slope(1.2, 0.85), slope(4.2, 0.85), slope(2.6, 0.2), slope(0.9, 0.2)])} fill="#fff" opacity=".12" />}
      {/* fascias */}
      <path d={poly([[rx0, frontEaveY, eaveZ], [rx1, frontEaveY, eaveZ], [rx1, frontEaveY, eaveZ - 0.3], [rx0, frontEaveY, eaveZ - 0.3]])} fill={c.roofEdge} />
      <path d={poly([[rx1, frontEaveY, eaveZ], [rx1, ridgeY, ridgeZ], [rx1, ridgeY, ridgeZ - 0.3], [rx1, frontEaveY, eaveZ - 0.3]])} fill={c.roofEdge} />
      <path d={poly([[rx1, ridgeY, ridgeZ], [rx1, -0.5, eaveZ], [rx1, -0.5, eaveZ - 0.3], [rx1, ridgeY, ridgeZ - 0.3]])} fill={c.night ? "#262a31" : "#d5dce4"} />
      <path d={line([[rx0, ridgeY, ridgeZ], [rx1, ridgeY, ridgeZ]])} stroke={c.roofEdge} strokeWidth={sw * 2} strokeLinecap="round" />

      {/* garage wing: x 10..15.5, y 0.8..6.4, z 0..3.8 with glass terrace rail */}
      <path d={fr(6.4, 10, 15.5, 0, 3.8)} fill={c.front} stroke={c.edge} strokeWidth={sw} strokeLinejoin="round" />
      <path d={sr(15.5, 0.8, 6.4, 0, 3.8)} fill={c.side} stroke={c.edge} strokeWidth={sw} strokeLinejoin="round" />
      <path d={tr(3.8, 10, 15.5, 0.8, 6.4)} fill={c.night ? "#23272e" : "#c4ccd5"} stroke={c.edge} strokeWidth={sw} />
      <path d={fr(6.4, 11.8, 15.1, 0, 3.0)} fill={c.trim} />
      <path d={fr(6.4, 11.95, 14.95, 0, 2.85)} fill={c.garageDoor} />
      <path d={Array.from({ length: 8 }, (_, i) => line([[11.95, 6.4, 0.35 * (i + 1)], [14.95, 6.4, 0.35 * (i + 1)]])).join("")} stroke={c.garageSlat} strokeWidth={sw} />
      {variant === "workshop" && <text x={p(13.45, 6.4, 3.25)[0]} y={p(13.45, 6.4, 3.25)[1]} fill="#f97316" fontSize={s * 0.55} fontWeight="800" textAnchor="middle" transform={`rotate(26.57 ${p(13.45, 6.4, 3.25)[0]} ${p(13.45, 6.4, 3.25)[1]})`}>WORKSHOP</text>}
      {/* terrace glass rails */}
      <path d={fr(6.4, 10, 15.5, 3.8, 4.6)} fill={c.rail} stroke={c.railStroke} strokeWidth={sw} />
      <path d={sr(15.5, 0.8, 6.4, 3.8, 4.6)} fill={c.rail} stroke={c.railStroke} strokeWidth={sw} />
      <path d={[11.4, 12.8, 14.2].map(x => line([[x, 6.4, 3.8], [x, 6.4, 4.6]])).join("") + [2.2, 3.6, 5].map(y => line([[15.5, y, 3.8], [15.5, y, 4.6]])).join("")} stroke={c.railStroke} strokeWidth={sw} opacity=".7" />

      {/* smart meter on garage side wall */}
      <path d={sr(15.5, 2.6, 3.6, 1.5, 2.9)} fill="#1e293b" stroke="#cbd5e1" strokeWidth={sw} />
      <path d={[1.85, 2.15, 2.45].map(z => line([[15.5, 3.4, z], [15.5, 2.8, z]])).join("")} stroke="#34d399" strokeWidth={sw * 1.4} />

      {/* inverter on garage front wall */}
      <path d={fr(6.6, 10.35, 11.45, 1.5, 3.1)} fill={url("battery")} stroke="#94a3b8" strokeWidth={sw} />
      <path d={sr(11.45, 6.4, 6.6, 1.5, 3.1)} fill="#c7d0da" />
      <circle cx={invX} cy={invY} r={s * 0.24} fill="none" stroke="#f97316" strokeWidth={sw * 2} filter={c.glow ? url("glow") : undefined} />
      <path d={fr(6.6, 10.55, 11.25, 2.65, 2.95)} fill="#334155" />

      {/* battery unit (free-standing) */}
      <path d={fr(8.0, 8.9, 9.9, 0, 1.75)} fill={url("battery")} stroke="#94a3b8" strokeWidth={sw} />
      <path d={sr(9.9, 7.3, 8.0, 0, 1.75)} fill="#c7d0da" stroke="#94a3b8" strokeWidth={sw} />
      <path d={tr(1.75, 8.9, 9.9, 7.3, 8.0)} fill="#f1f5f9" stroke="#94a3b8" strokeWidth={sw} />
      <path d={line([[9.1, 8.0, 1.35], [9.7, 8.0, 1.35]])} stroke="#22c55e" strokeWidth={sw * 1.6} strokeLinecap="round" filter={url("glow")} />

      {/* entrance canopy + pillars */}
      <path d={fr(8.4, 1.7, 1.9, 0.25, 3.3) + fr(8.4, 4.0, 4.2, 0.25, 3.3)} fill={c.trim} stroke={c.edge} strokeWidth={sw * 0.6} />
      <path d={fr(8.7, 1.4, 4.6, 3.3, 3.6)} fill={c.trim} stroke={c.edge} strokeWidth={sw * 0.6} />
      <path d={sr(4.6, 7, 8.7, 3.3, 3.6)} fill={c.side} stroke={c.edge} strokeWidth={sw * 0.6} />
      <path d={tr(3.6, 1.4, 4.6, 7, 8.7)} fill={c.night ? "#2a2f37" : "#e7ecf1"} stroke={c.edge} strokeWidth={sw * 0.6} />
      {c.glow && <>
        <path d={poly([[2.3, 7.9, 3.3], [3.3, 7.9, 3.3], [4.0, 8.6, 0.25], [1.6, 8.6, 0.25]])} fill="#fde68a" opacity=".18" filter={url("soft")} />
        <circle cx={lampX} cy={lampY} r={s * 0.16} fill="#fff7d6" filter={url("glow")} />
      </>}

      {/* community dome + minaret */}
      {variant === "community" && <>
        <path d={`M${domeCx - s * 1.6} ${domeCy}a${s * 1.6} ${s * 1.5} 0 0 1 ${s * 3.2} 0Z`} fill="#fbbf24" stroke="#fde68a" strokeWidth={sw} filter={c.glow ? url("glow") : undefined} />
        <path d={`M${domeCx} ${domeCy - s * 1.5}v${-s * 0.8}`} stroke="#f59e0b" strokeWidth={sw * 1.5} />
        <path d={fr(9.6, 15.6, 16.2, 0, 7.5)} fill={c.front} stroke={c.edge} strokeWidth={sw} />
        <path d={sr(16.2, 9.0, 9.6, 0, 7.5)} fill={c.side} stroke={c.edge} strokeWidth={sw} />
        <path d={poly([[15.5, 9.7, 7.5], [16.3, 9.7, 7.5], [15.9, 9.3, 9]])} fill="#fbbf24" />
      </>}

      {/* shrubs */}
      {[[-0.4, 8.8], [6.2, 9.4], [16, 5.5]].map(([x, y]) => { const [cx, cy] = p(x, y, 0.55); return <g key={`${x}-${y}`}><ellipse cx={cx} cy={cy} rx={s * 0.75} ry={s * 0.55} fill={c.shrub} /><ellipse cx={cx - s * 0.2} cy={cy - s * 0.18} rx={s * 0.4} ry={s * 0.28} fill={c.shrubHi} /></g>; })}

      {/* conduits: PV → inverter, inverter → battery, inverter → meter */}
      <path d={line([[10, 6.9, 6.25], [10, 6.9, 3.4], [10, 6.45, 3.4], [10.9, 6.45, 3.4], [10.9, 6.45, 3.1]])} fill="none" stroke="#f97316" strokeWidth={sw * 1.4} strokeDasharray={`${s * 0.25} ${s * 0.25}`} className={activeFlow ? "conduit-flow" : ""} />
      <path d={line([[10.9, 6.6, 1.5], [10.9, 6.6, 1.05], [10, 6.6, 1.05], [10, 7.65, 1.05], [9.9, 7.65, 1.05]])} fill="none" stroke="#f97316" strokeWidth={sw * 1.4} strokeDasharray={`${s * 0.25} ${s * 0.25}`} className={activeFlow ? "conduit-flow" : ""} />
      <path d={line([[11.45, 6.45, 3.35], [15.5, 6.45, 3.35], [15.5, 3.1, 3.35], [15.5, 3.1, 2.9]])} fill="none" stroke="#10b981" strokeWidth={sw * 1.4} strokeDasharray={`${s * 0.25} ${s * 0.25}`} className={activeFlow ? "conduit-flow" : ""} />
    </g>
  );
}
