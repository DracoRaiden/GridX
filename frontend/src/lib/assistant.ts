/**
 * Echo-GRID helper assistant — explains the product in plain words.
 * Runs fully in the browser (works offline). Understands simple English and
 * Roman-Urdu phrasing, and can read the live simulation to answer
 * "how much did I earn?"-type questions.
 */
import type { NodeTotals } from "./sim/settlement";
import type { UserProfile } from "./sim/engine";

export interface AssistantContext {
  profile: UserProfile;
  totals?: NodeTotals;
  time?: string;
  batteryPct?: number;
  online?: boolean;
  safeMode?: boolean;
  role?: "resident" | "admin";
}

export type AssistantAction =
  | { type: "set-min-battery"; value: number }
  | { type: "set-max-buy"; value: number }
  | { type: "open-panel"; panel: string }
  | { type: "run-sim" };

export interface AssistantReply { text: string; action?: AssistantAction; }

const rs = (v: number) => `Rs ${Math.round(Math.abs(v)).toLocaleString("en-PK")}`;
const has = (q: string, ...words: string[]) => words.some(w => q.includes(w));

export const SUGGESTIONS = [
  "What can you do for me?",
  "How does Echo-GRID work?",
  "How much did I save today?",
  "Why sell to neighbours instead of WAPDA?",
  "What if the AI makes a mistake?",
  "Keep my battery above 40%",
];

export function answer(raw: string, ctx: AssistantContext): AssistantReply {
  const q = raw.toLowerCase().trim();
  const t = ctx.totals;

  // --- Commands ---
  const num = Number((q.match(/(\d{1,3}(?:\.\d+)?)/) || [])[1]);
  if (Number.isFinite(num) && has(q, "battery", "betri", "bateri") && has(q, "above", "below", "neeche", "kam", "min", "keep", "rakho", "floor")) {
    const v = Math.max(10, Math.min(90, Math.round(num)));
    return { text: `Done. I will never let your battery drop below ${v}%. Anything above that I may sell to neighbours when it pays more than the grid.`, action: { type: "set-min-battery", value: v } };
  }
  if (Number.isFinite(num) && has(q, "price", "buy", "khareed", "rate") && num >= 20 && num <= 80) {
    return { text: `Okay — I will never buy power from neighbours above Rs ${num} per unit. If nobody sells cheaper, you simply use WAPDA like normal.`, action: { type: "set-max-buy", value: num } };
  }
  if (has(q, "run", "start", "play", "chalao", "simulation", "timelapse")) {
    return { text: "Starting the day timelapse. Watch the house: the sun comes up, your panels produce, and I trade spare units with neighbours. I will show you the profit at the end.", action: { type: "run-sim" } };
  }

  // --- Capabilities ---
  if (has(q, "what can you", "capable", "help me", "kya kar", "what do you do", "abilities", "features")) {
    return { text: "I am your energy helper. I can: 1) explain how Echo-GRID works in simple words, 2) tell you how much you earned or saved today, 3) set safety rules like 'keep my battery above 40%' or 'never buy above Rs 42', 4) start the day simulation, and 5) open any panel for you. The trading itself is automatic — you don't have to do anything." };
  }

  // --- Live numbers ---
  if (has(q, "save", "saving", "earn", "profit", "bachat", "kamai", "kitna", "how much", "money", "paisa")) {
    if (!t || (t.produced === 0 && t.consumed === 0)) return { text: "The day hasn't started yet. Press Play on the timelapse and I'll count your earnings live.", action: { type: "run-sim" } };
    if (ctx.safeMode) return { text: `Your agent is in safe mode right now, so you are on normal net-metering — same as before Echo-GRID. You haven't lost anything: your net so far is ${rs(t.actualNet)}.` };
    return { text: t.profit >= 0
      ? `So far today (until ${ctx.time}) you made ${rs(t.profit)} more than normal net-metering. You sold ${t.soldP2P.toFixed(1)} units to neighbours at about Rs 30.5 each instead of Rs 11 from WAPDA.`
      : `Until ${ctx.time} the result is ${rs(t.profit)} below normal net-metering. If the day ends negative, I automatically switch you back to normal metering and our team is alerted.` };
  }
  if (has(q, "battery", "betri") ) {
    return { text: `Your battery is at ${ctx.batteryPct ?? 50}%. Your safety floor is ${ctx.profile.minBatteryPct}% — I never sell below that, so you always have backup for load-shedding.` };
  }

  // --- Concepts ---
  if (has(q, "how does", "how it works", "kaise", "explain", "samjha", "what is echo", "kya hai")) {
    return { text: "Simple: your solar panels often make more electricity than you use in the afternoon. Today WAPDA pays only Rs 11 for that extra unit — but your neighbour pays Rs 48–65 for the same unit from the grid. Echo-GRID's AI agents connect you: your neighbour buys your spare unit for Rs 40, you keep Rs 30.5, the society gets Rs 8 for maintaining the wires, and we take Rs 1.5. Everyone wins, and it all happens automatically." };
  }
  if (has(q, "why", "wapda", "neighbour", "neighbor", "padosi", "instead")) {
    return { text: "Because WAPDA buys your extra unit for only Rs 11 but sells it back at night for up to Rs 65. Selling to a neighbour at Rs 40 gives you almost 3× more (Rs 30.5 net) and saves them Rs 8–25 per unit. The power still flows through the society's own wires." };
  }
  if (has(q, "mistake", "wrong", "hallucinat", "galat", "error", "safe", "trust", "risk", "fail")) {
    return { text: "Good question. Every evening a plain calculator (not AI) re-checks every trade: what you would have earned with normal net-metering vs what you actually got. If the AI ever makes you lose money, it is switched off for your house immediately, you go back to normal metering, and our team is alerted to investigate. You can never end up worse off for long." };
  }
  if (has(q, "net meter", "net-meter", "net billing", "net-billing", "export rate", "rs 11")) {
    return { text: "Net-metering is the normal system: your extra solar goes to WAPDA and they pay you. Under the 2026 net-billing rules that is only about Rs 11 per unit, while you pay Rs 48–65 when you buy. Echo-GRID keeps that value inside your society instead." };
  }
  if (has(q, "online", "offline", "visible", "connect")) {
    return { text: "When your smart meter is online, your house appears on the neighbourhood map and can trade. If it goes offline, you are hidden from neighbours and simply use normal net-metering. The society admin can still see your total units used and returned, for billing." };
  }
  if (has(q, "admin", "society", "transformer", "guardian")) {
    return { text: "The society admin sees every house on the network, the transformer load and the Rs 8 per unit the society earns. A 'Grid Guardian' agent makes sure total flow never pushes the transformer above 80%, and spots electricity theft (kunda) by checking that power in equals power out." };
  }
  if (has(q, "bill", "upload", "scan")) {
    return { text: "Upload a photo of your PESCO, LESCO or other electricity bill in the setup or the Bill panel. I read the units you used and exported, and fill in your profile automatically.", action: { type: "open-panel", panel: "bill" } };
  }
  if (has(q, "do i need", "do anything", "kuch karna", "manual", "effort")) {
    return { text: "No. Once you're set up, the AI decides everything: when to charge the battery, when to sell, to whom and at what price — always inside your safety rules. You just check the summary at the end of the day." };
  }
  if (has(q, "hello", "hi", "salam", "assalam", "hey")) {
    return { text: "Wa alaikum assalam! I'm the Echo-GRID helper. Ask me how things work, how much you saved, or tell me a rule like 'keep my battery above 40%'." };
  }
  if (has(q, "thank", "shukria", "shukriya")) return { text: "You're welcome! I'm here whenever you need me." };

  return { text: "I'm not sure I understood. You can ask me: 'How does Echo-GRID work?', 'How much did I save today?', 'What if the AI makes a mistake?', or tell me 'Keep my battery above 40%'." };
}
