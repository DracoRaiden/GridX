"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  CircleHelp,
  CloudSun,
  FileSearch,
  Gauge,
  House,
  Languages,
  Loader2,
  Mic,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  Volume2,
} from "lucide-react";
import { synthesizeSpeech } from "@/lib/api";
import { playVoiceReply, stopVoiceReply } from "@/lib/speech";

type GuideLang = "en" | "ur";

interface WalkthroughItem {
  id: string;
  icon: typeof Gauge;
  adminOnly?: boolean;
  en: { title: string; text: string };
  ur: { title: string; text: string };
}

const WALKTHROUGH_ITEMS: WalkthroughItem[] = [
  {
    id: "dashboard",
    icon: Gauge,
    en: {
      title: "Dashboard",
      text: "Your personal home energy view. Inspect your solar house at the top, live and last synced device stats (daily yield, consumption, charge, discharge, import, and export), and your synced electricity bill summary below.",
    },
    ur: {
      title: "ڈیش بورڈ",
      text: "آپ کے گھر کی توانائی کا ذاتی منظر۔ اوپر اپنا سولر گھر دیکھیں، اس کے نیچے ڈیوائس سے تازہ ترین اعداد و شمار یعنی روزانہ پیداوار، استعمال، بیٹری چارج، ڈسچارج، امپورٹ اور ایکسپورٹ دیکھیں، اور نیچے اپنے سنک شدہ بجلی کے بل کا خلاصہ ملاحظہ کریں۔",
    },
  },
  {
    id: "try-it",
    icon: Play,
    en: {
      title: "Try it Yourself",
      text: "Configure your solar size and daily production/usage, or import a bill estimate, then run a 24-hour local trading simulation. The demo runs asynchronously in the background even when you switch tabs.",
    },
    ur: {
      title: "خود آزمائیں",
      text: "اپنے سولر سسٹم کا سائز اور روزانہ پیداوار یا استعمال درج کریں، یا بل سے اندازہ امپورٹ کریں، اور 24 گھنٹے کا مقامی ٹریڈنگ ڈیمو چلائیں۔ یہ ڈیمو ٹیب بدلنے پر بھی پس منظر میں جاری رہتا ہے۔",
    },
  },
  {
    id: "control-center",
    icon: SlidersHorizontal,
    adminOnly: true,
    en: {
      title: "Control Center",
      text: "The society admin workspace. Monitor the neighborhood transformer, shared society power and revenue metrics, interactive Sector C map, and the complete directory of connected homes and smart meters.",
    },
    ur: {
      title: "کنٹرول سینٹر",
      text: "سوسائٹی ایڈمن کے لیے مخصوص پینل۔ پورے محلے کے ٹرانسفارمر، سوسائٹی کی مجموعی بجلی اور آمدنی، سیکٹر سی کے نقشے اور تمام جڑے ہوئے گھروں اور اسمارٹ میٹرز کی نگرانی کریں۔",
    },
  },
  {
    id: "transactions",
    icon: ShieldCheck,
    en: {
      title: "Transaction History",
      text: "Track autonomous agent decisions, settled local P2P trades, transformer safety checks, and Kirchhoff leakage protection alerts in real time.",
    },
    ur: {
      title: "لین دین کی تاریخ",
      text: "خودکار ایجنٹ کے فیصلے، مقامی پی ٹو پی بجلی کی خرید و فروخت، ٹرانسفارمر کی حفاظت اور کرچوف لیکیج الرٹس کو حقیقی وقت میں دیکھیں۔",
    },
  },
  {
    id: "bill",
    icon: FileSearch,
    en: {
      title: "Electricity Bill",
      text: "Upload a Pakistani electricity bill photo or try a PESCO / LESCO sample. AI Vision audits your 2026 NEPRA net-billing impact and lets you sync the full breakdown to your Dashboard in one click.",
    },
    ur: {
      title: "بجلی کا بل",
      text: "اپنے بجلی کے بل کی تصویر اپ لوڈ کریں یا پیسکو اور لیسکو کے نمونے آزمائیں۔ اے آئی ویژن 2026 نیپرا نیٹ بلنگ کے اثرات کا حساب لگاتا ہے اور ایک کلک سے تمام تفصیلات ڈیش بورڈ پر سنک کر دیتا ہے۔",
    },
  },
  {
    id: "assistant",
    icon: Mic,
    en: {
      title: "Talk to Assistant",
      text: "Launch a live voice call with the bilingual male Energy Advisor. Speak or type in Urdu, Roman Urdu, or English to set battery reserves, Masjid donations, or max buy limits—and listen or read every logged message.",
    },
    ur: {
      title: "اسسٹنٹ سے بات کریں",
      text: "دو لسانی مرد انرجی ایڈوائزر کے ساتھ لائیو وائس کال شروع کریں۔ اردو، رومن اردو یا انگلش میں بول کر یا لکھ کر بیٹری ریزرو، مسجد عطیہ یا خریداری کی حد سیٹ کریں، اور ہر پیغام سنیں یا پڑھیں۔",
    },
  },
  {
    id: "weather",
    icon: CloudSun,
    en: {
      title: "Live Weather Grounding",
      text: "The live weather pill tracks Open-Meteo cloud cover and rooftop irradiance across Swabi, Peshawar, Islamabad, and Lahore so solar output responds to real Pakistani weather.",
    },
    ur: {
      title: "براہِ راست موسمی ڈیٹا",
      text: "موسمی بیج اوپن میٹیو سے صوابی، پشاور، اسلام آباد اور لاہور کے بادلوں اور دھوپ کی شدت حاصل کرتا ہے تاکہ سولر پیداوار حقیقی پاکستانی موسم کے مطابق کام کرے۔",
    },
  },
];

const COPY = {
  en: {
    eyebrow: "Echo-Grid • Quick Guide",
    heading: "Help and Walkthrough",
    intro:
      "Learn how Echo-Grid turns rooftop solar into local peer-to-peer savings inside a Pakistani private society. Switch between English and Urdu anytime, or click Read Aloud to listen.",
    readAll: "Read Aloud",
    loadingAudio: "Preparing Audio...",
    stopAudio: "Stop Reading",
    listenCard: "Listen",
    workspacesTitleResident: "Your Residential Dashboard",
    workspacesTitleAdmin: "Dashboard vs. Control Center",
    residentBoxLabel: "Dashboard (Single Resident):",
    residentBoxText:
      "Shows only your own home, live inverter and smart-meter stats (daily yield, consumption, charge, discharge, import, export), and your synced electricity bill at the bottom.",
    adminBoxLabel: "Control Center (Society Admin):",
    adminBoxText:
      "Dedicated to society operators: neighborhood energy map, transformer thermal cap, society B2B transit revenue, and full directory of connected houses.",
    rulesTitle: "Prices, Safeguards & Assumptions",
    rules: [
      "A local P2P buyer pays Rs. 40/kWh: Rs. 30.50 goes to the solar seller, Rs. 8.00 to society wire transit, and Rs. 1.50 to Echo-Grid.",
      "Comparisons use Rs. 65/kWh peak utility import and Rs. 11/kWh under 2026 NEPRA net-billing export rules.",
      "Live weather data from Open-Meteo adjusts rooftop solar yield; if offline, a deterministic Pakistani solar curve is retained.",
      "Grid-Guardian enforces an 80% transformer thermal cap and isolates unmetered Kunda line leaks automatically.",
    ],
    footerLead: "Need a quick answer?",
    footerBody:
      "Open Talk to Assistant from the left menu and speak or type in Urdu or English for instant spoken guidance.",
  },
  ur: {
    eyebrow: "ایکو گرڈ • رہنما",
    heading: "مدد اور مکمل رہنمائی",
    intro:
      "جانیں کہ ایکو گرڈ پاکستانی نجی سوسائٹی میں چھت کے سولر کو مقامی پی ٹو پی بچت میں کیسے بدلتا ہے۔ کسی بھی وقت اردو یا انگلش منتخب کریں، یا سننے کے لیے بلند آواز سے پڑھیں پر کلک کریں۔",
    readAll: "بلند آواز سے پڑھیں",
    loadingAudio: "آواز تیار ہو رہی ہے...",
    stopAudio: "آواز بند کریں",
    listenCard: "سنیں",
    workspacesTitleResident: "آپ کا ذاتی رہائشی ڈیش بورڈ",
    workspacesTitleAdmin: "ڈیش بورڈ بمقابلہ کنٹرول سینٹر",
    residentBoxLabel: "ڈیش بورڈ (انفرادی رہائشی):",
    residentBoxText:
      "صرف آپ کا اپنا گھر، انورٹر اور اسمارٹ میٹر کے تازہ ترین اعداد و شمار (روزانہ پیداوار، استعمال، چارج، ڈسچارج، امپورٹ، ایکسپورٹ) اور نیچے آپ کا سنک شدہ بجلی کا بل دکھاتا ہے۔",
    adminBoxLabel: "کنٹرول سینٹر (سوسائٹی ایڈمن):",
    adminBoxText:
      "سوسائٹی آپریٹرز کے لیے مخصوص: پورے محلے کا نقشہ، ٹرانسفارمر لوڈ کی حد، سوسائٹی کی ٹرانزٹ آمدنی اور تمام جڑے ہوئے گھروں کی فہرست۔",
    rulesTitle: "قیمتیں، تحفظات اور اصول",
    rules: [
      "مقامی پی ٹو پی خریدار 40 روپے فی یونٹ ادا کرتا ہے: 30.50 روپے سولر بیچنے والے کو، 8 روپے سوسائٹی ٹرانزٹ فیس اور 1.50 روپے ایکو گرڈ کو ملتے ہیں۔",
      "موازنہ 65 روپے فی یونٹ پیک گرڈ ٹیرف اور 2026 نیپرا نیٹ بلنگ کے 11 روپے فی یونٹ ایکسپورٹ ریٹ پر مبنی ہے۔",
      "اوپن میٹیو کا لائیو موسمی ڈیٹا سولر پیداوار کو ایڈجسٹ کرتا ہے؛ آف لائن ہونے پر معیاری پاکستانی سولر پروفائل استعمال ہوتا ہے۔",
      "گرڈ گارڈین 80 فیصد ٹرانسفارمر حد کی حفاظت کرتا ہے اور غیر قانونی کنڈا چوری کی صورت میں لائن کو خودکار طور پر الگ کر دیتا ہے۔",
    ],
    footerLead: "فوری جواب چاہیے؟",
    footerBody:
      "بائیں مینو سے اسسٹنٹ سے بات کریں کھولیں اور اردو یا انگلش میں بول کر یا لکھ کر فوری آواز میں رہنمائی حاصل کریں۔",
  },
} as const;

export default function DemoDocumentation({ resident = false }: { resident?: boolean }) {
  const [lang, setLang] = useState<GuideLang>("en");
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runTokenRef = useRef(0);

  const visibleWalkthrough = WALKTHROUGH_ITEMS.filter((item) => !resident || !item.adminOnly);
  const copy = COPY[lang];
  const isUrdu = lang === "ur";

  const stopReading = useCallback(() => {
    runTokenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    stopVoiceReply();
    setSpeakingId(null);
    setLoadingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopReading();
    };
  }, [stopReading]);

  const switchLang = (nextLang: GuideLang) => {
    if (nextLang === lang) return;
    stopReading();
    setLang(nextLang);
  };

  const speakChunks = useCallback(
    async (id: string, chunks: string[], targetLang: GuideLang) => {
      stopReading();
      const myToken = runTokenRef.current;

      for (const rawChunk of chunks) {
        const chunk = rawChunk.trim();
        if (!chunk || runTokenRef.current !== myToken) return;

        setLoadingId(id);
        const controller = new AbortController();
        abortRef.current = controller;

        let audioBase64: string | null = null;
        let audioMimeType: string | null = null;
        let ttsProvider: string | null = "browser-fallback";

        try {
          const tts = await synthesizeSpeech(chunk, targetLang, controller.signal);
          if (runTokenRef.current !== myToken) return;
          audioBase64 = tts.audio_base64;
          audioMimeType = tts.audio_mime_type;
          ttsProvider = tts.tts_provider;
        } catch {
          if (runTokenRef.current !== myToken) return;
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        }

        if (runTokenRef.current !== myToken) return;
        setLoadingId(null);
        setSpeakingId(id);

        await new Promise<void>((resolve) => {
          playVoiceReply(
            {
              transcript: chunk,
              action_taken: "READ_ALOUD",
              reply: chunk,
              updated_guardrails: {},
              reply_language: targetLang,
              speech_text: chunk,
              audio_base64: audioBase64,
              audio_mime_type: audioMimeType,
              tts_provider: ttsProvider,
            },
            {
              onStart: () => {
                if (runTokenRef.current === myToken) setSpeakingId(id);
              },
              onEnd: () => resolve(),
              onError: () => resolve(),
            }
          );
        });
      }

      if (runTokenRef.current === myToken) {
        setSpeakingId(null);
        setLoadingId(null);
      }
    },
    [stopReading]
  );

  const handleReadFullGuide = () => {
    if (speakingId === "full" || loadingId === "full") {
      stopReading();
      return;
    }
    const chunks = [
      `${copy.heading}. ${copy.intro}`,
      ...visibleWalkthrough.map((item) => `${item[lang].title}. ${item[lang].text}`),
      `${copy.rulesTitle}. ${copy.rules.join(" ")}`,
    ];
    void speakChunks("full", chunks, lang);
  };

  const handleReadCard = (item: WalkthroughItem) => {
    if (speakingId === item.id || loadingId === item.id) {
      stopReading();
      return;
    }
    const content = item[lang];
    void speakChunks(item.id, [`${content.title}. ${content.text}`], lang);
  };

  const isReadingFull = speakingId === "full" || loadingId === "full";

  return (
    <div dir={isUrdu ? "rtl" : "ltr"} className="space-y-4">
      <section className="solis-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[.18em] text-orange-500">
                {copy.eyebrow}
              </p>
              <h2 className="mt-1 text-xl font-black">{copy.heading}</h2>
              <p className="mt-2 max-w-3xl text-xs leading-6 solis-muted">{copy.intro}</p>
            </div>
          </div>

          {/* Language Toggle (English / Urdu) + Read Aloud Controls */}
          <div dir="ltr" className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div
              className="inline-flex flex-1 items-center justify-center rounded-xl border p-1 sm:flex-none"
              style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
              role="group"
              aria-label="Guide language"
            >
              <span className="px-2 solis-muted">
                <Languages className="h-3.5 w-3.5" />
              </span>
              <button
                type="button"
                onClick={() => switchLang("en")}
                className={`flex-1 cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-bold transition sm:flex-none ${
                  lang === "en"
                    ? "bg-orange-500 text-white"
                    : "solis-muted hover:text-[var(--solis-text)]"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => switchLang("ur")}
                className={`flex-1 cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-bold transition sm:flex-none ${
                  lang === "ur"
                    ? "bg-emerald-500 text-slate-950"
                    : "solis-muted hover:text-[var(--solis-text)]"
                }`}
              >
                اردو
              </button>
            </div>

            <button
              type="button"
              onClick={handleReadFullGuide}
              className={`inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-3.5 text-[11px] font-bold transition sm:h-9 sm:w-auto ${
                isReadingFull
                  ? "border-rose-500/50 bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
                  : "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              }`}
            >
              {loadingId === "full" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{copy.loadingAudio}</span>
                </>
              ) : speakingId === "full" ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>{copy.stopAudio}</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4" />
                  <span>{copy.readAll}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visibleWalkthrough.map((item, index) => {
          const Icon = item.icon;
          const content = item[lang];
          const isCardSpeaking = speakingId === item.id;
          const isCardLoading = loadingId === item.id;

          return (
            <article
              key={item.id}
              className={`solis-card flex flex-col justify-between p-4 transition ${
                isCardSpeaking ? "border-emerald-500/60 ring-2 ring-emerald-500/20" : ""
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-500/10 text-cyan-500">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReadCard(item)}
                      aria-label={`${copy.listenCard}: ${content.title}`}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9px] font-semibold transition ${
                        isCardSpeaking || isCardLoading
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-400"
                          : "solis-muted hover:border-emerald-500/40 hover:text-emerald-400"
                      }`}
                      style={
                        isCardSpeaking || isCardLoading
                          ? undefined
                          : { borderColor: "var(--solis-border)" }
                      }
                    >
                      {isCardLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : isCardSpeaking ? (
                        <Square className="h-2.5 w-2.5 fill-current" />
                      ) : (
                        <Volume2 className="h-3 w-3" />
                      )}
                      <span>{isCardSpeaking ? copy.stopAudio : copy.listenCard}</span>
                    </button>
                    <span className="font-mono text-[9px] solis-muted">0{index + 1}</span>
                  </div>
                </div>
                <h3 className="mt-3 text-xs font-bold">{content.title}</h3>
                <p className="mt-2 text-[11px] leading-6 solis-muted">{content.text}</p>
              </div>
            </article>
          );
        })}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="solis-card p-5">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-orange-500" />
            <h3 className="text-sm font-bold">
              {resident ? copy.workspacesTitleResident : copy.workspacesTitleAdmin}
            </h3>
          </div>
          <div className="mt-4 space-y-3">
            <div
              className="flex gap-3 rounded-xl border p-3"
              style={{ borderColor: "var(--solis-border)" }}
            >
              <House className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <p className="text-[11px] leading-6 solis-muted">
                <b className="text-[var(--solis-text)]">{copy.residentBoxLabel}</b>{" "}
                {copy.residentBoxText}
              </p>
            </div>
            {!resident && (
              <div
                className="flex gap-3 rounded-xl border p-3"
                style={{ borderColor: "var(--solis-border)" }}
              >
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
                <p className="text-[11px] leading-6 solis-muted">
                  <b className="text-[var(--solis-text)]">{copy.adminBoxLabel}</b>{" "}
                  {copy.adminBoxText}
                </p>
              </div>
            )}
          </div>
        </section>

        <section className="solis-card p-5">
          <div className="flex items-center gap-2">
            <Sun className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-bold">{copy.rulesTitle}</h3>
          </div>
          <ul className="mt-3 space-y-2 text-[11px] leading-6 solis-muted">
            {copy.rules.map((rule) => (
              <li key={rule}>• {rule}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="flex items-start gap-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
        <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
        <p className="text-[11px] leading-6 solis-muted">
          <b className="text-[var(--solis-text)]">{copy.footerLead}</b> {copy.footerBody}
        </p>
      </section>
    </div>
  );
}
