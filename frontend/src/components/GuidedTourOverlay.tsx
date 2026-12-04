"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronRight, LoaderCircle, Pause, Play, RotateCcw, X } from "lucide-react";
import {
  ApiRequestError,
  getCurrentWeather,
  getSimSnapshot,
  restoreSim,
  scanBill,
  sendVoiceCommand,
  setLocation,
  tickSim,
  triggerScenario,
} from "@/lib/api";
import { playVoiceReply, stopVoiceReply } from "@/lib/speech";
import type {
  ActiveTrade,
  AgentLog,
  BillAuditResponse,
  DispatchTicket,
  FirebaseRootState,
  VoiceCommandResponse,
  WeatherLocation,
  WeatherResponse,
} from "@/types/grid";
import type { DashboardView } from "@/lib/dashboard";

type TourStatus = "idle" | "starting" | "running" | "paused" | "restore_offer" | "restoring";
export type GuidedTourStep = "LIVE_WEATHER" | "BILL_AUDIT" | "VOICE_ASSISTANT" | "AI_DISPATCH" | "GRID_GUARDIAN";

interface Props {
  startToken: number;
  currentView: DashboardView;
  activeTrade: ActiveTrade;
  logs: AgentLog[];
  dispatchTickets: DispatchTicket[];
  onNavigate: (view: DashboardView) => void;
  onWeatherLocationChange: (location: WeatherLocation) => void;
  onTourStateChange: (active: boolean, step: GuidedTourStep | null) => void;
  onRestoreComplete: (state: FirebaseRootState) => void;
  notify: (message: string, type?: "success" | "error") => void;
}

const STEPS: { id: GuidedTourStep; title: string; description: string; duration: number }[] = [
  { id: "LIVE_WEATHER", title: "Ground the forecast in live weather", description: "Fetch real cloud cover and solar irradiance, then apply Swabi's live conditions to the grid.", duration: 1800 },
  { id: "BILL_AUDIT", title: "Turn a bill into a digital twin", description: "Audit a sample PESCO bill and automatically derive household production, usage, and guardrails.", duration: 5000 },
  { id: "VOICE_ASSISTANT", title: "Ask the assistant to help", description: "Submit a real voice-agent request and hear its reply when audio playback is available.", duration: 9000 },
  { id: "AI_DISPATCH", title: "Let the agent make a live decision", description: "Advance one real simulation interval and inspect the resulting trade and reasoning receipts.", duration: 2200 },
  { id: "GRID_GUARDIAN", title: "Watch the Grid-Guardian self-heal", description: "Trigger a theft alert, verify isolation and its dispatch ticket, then clear the incident.", duration: 7000 },
];

export default function GuidedTourOverlay({
  startToken,
  currentView,
  activeTrade,
  logs,
  dispatchTickets,
  onNavigate,
  onWeatherLocationChange,
  onTourStateChange,
  onRestoreComplete,
  notify,
}: Props) {
  const [status, setStatus] = useState<TourStatus>("idle");
  const [step, setStep] = useState<GuidedTourStep | null>(null);
  const [stepIndex, setStepIndex] = useState(-1);
  const [message, setMessage] = useState("");
  const [weatherResult, setWeatherResult] = useState<WeatherResponse | null>(null);
  const [billResult, setBillResult] = useState<BillAuditResponse | null>(null);
  const [voiceResult, setVoiceResult] = useState<VoiceCommandResponse | null>(null);
  const [tourTrade, setTourTrade] = useState<ActiveTrade | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const statusRef = useRef(status);
  const seenStartTokenRef = useRef(startToken);
  const snapshotRef = useRef<FirebaseRootState | null>(null);
  const originalViewRef = useRef<DashboardView>("overview");
  const controllerRef = useRef<AbortController | null>(null);
  const waitTimerRef = useRef<number | null>(null);
  const waitResolverRef = useRef<((finished: boolean) => void) | null>(null);
  const resumeResolverRef = useRef<(() => void) | null>(null);
  const ttsFinishedRef = useRef<(() => void) | null>(null);
  const finishForRestoreRef = useRef<(messageText: string) => void>(() => undefined);
  const pausedRef = useRef(false);
  const exitRef = useRef(false);
  const skipRef = useRef(false);
  const deadlineRef = useRef<number | null>(null);
  const remainingMsRef = useRef(60_000);
  const deadlineTimerRef = useRef<number | null>(null);

  const active = status !== "idle";

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    onTourStateChange(active, active ? step : null);
  }, [active, onTourStateChange, step]);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
  }, []);

  const wakeWait = useCallback((finished: boolean) => {
    clearWaitTimer();
    const resolve = waitResolverRef.current;
    waitResolverRef.current = null;
    resolve?.(finished);
  }, [clearWaitTimer]);

  const clearDeadline = useCallback(() => {
    if (deadlineTimerRef.current !== null) {
      window.clearTimeout(deadlineTimerRef.current);
      deadlineTimerRef.current = null;
    }
    deadlineRef.current = null;
  }, []);

  const wait = async (durationMs: number): Promise<boolean> => {
    let remaining = durationMs;
    while (remaining > 0) {
      if (exitRef.current || statusRef.current === "restore_offer" || statusRef.current === "idle") return false;
      if (skipRef.current) {
        skipRef.current = false;
        return false;
      }
      if (pausedRef.current) {
        await new Promise<void>(resolve => {
          resumeResolverRef.current = resolve;
        });
        if (exitRef.current) return false;
        continue;
      }

      const startedAt = Date.now();
      const elapsed = await new Promise<boolean>(resolve => {
        waitResolverRef.current = resolve;
        waitTimerRef.current = window.setTimeout(() => {
          waitTimerRef.current = null;
          waitResolverRef.current = null;
          resolve(true);
        }, Math.min(remaining, 200));
      });
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
      if (!elapsed) continue;
    }
    return !exitRef.current;
  };

  const finishForRestore = useCallback((messageText: string) => {
    exitRef.current = true;
    pausedRef.current = false;
    clearDeadline();
    controllerRef.current?.abort();
    controllerRef.current = null;
    stopVoiceReply();
    ttsFinishedRef.current?.();
    ttsFinishedRef.current = null;
    wakeWait(false);
    resumeResolverRef.current?.();
    resumeResolverRef.current = null;
    setMessage(messageText);
    setStatus(snapshotRef.current ? "restore_offer" : "idle");
    onNavigate(originalViewRef.current);
  }, [clearDeadline, onNavigate, wakeWait]);

  useEffect(() => {
    finishForRestoreRef.current = finishForRestore;
  }, [finishForRestore]);

  const startDeadline = () => {
    deadlineRef.current = Date.now() + remainingMsRef.current;
    deadlineTimerRef.current = window.setTimeout(() => {
      finishForRestore("The 60-second tour limit was reached. Restore the original grid state or keep the demo results.");
      notify("Guided Tour finished at the 60-second limit");
    }, remainingMsRef.current);
  };

  const callApi = async <T,>(action: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    while (!exitRef.current) {
      if (skipRef.current) return null;
      const controller = new AbortController();
      controllerRef.current = controller;
      const request = action(controller.signal);
      try {
        return await request;
      } catch (error) {
        if (controller.signal.aborted || exitRef.current) return null;
        if (error instanceof ApiRequestError && error.cooldownRemainingSeconds !== undefined) {
          setMessage(`Waiting ${error.cooldownRemainingSeconds.toFixed(1)}s for the backend safety cooldown…`);
          const elapsed = await wait((error.cooldownRemainingSeconds + 0.15) * 1000);
          if (elapsed) continue;
          return null;
        }
        throw error;
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    }
    return null;
  };

  const runTour = async () => {
    if (snapshotRef.current) {
      notify("Restore or keep the previous Guided Tour before starting another.", "error");
      return;
    }

    originalViewRef.current = currentView;
    exitRef.current = false;
    pausedRef.current = false;
    skipRef.current = false;
    remainingMsRef.current = 60_000;
    setErrorMessage(null);
    setWeatherResult(null);
    setBillResult(null);
    setVoiceResult(null);
    setTourTrade(null);
    setStepIndex(-1);
    setMessage("Saving your current grid state…");
    setStatus("starting");

    try {
      const snapshot = await callApi(getSimSnapshot);
      if (!snapshot || exitRef.current) return;
      snapshotRef.current = snapshot.state;
      setStatus("running");
      startDeadline();

      for (let index = 0; index < STEPS.length; index += 1) {
        if (exitRef.current) break;
        if (pausedRef.current) await wait(1);
        if (exitRef.current) break;
        const currentStep = STEPS[index];
        setStep(currentStep.id);
        setStepIndex(index);
        setMessage(currentStep.description);

        if (currentStep.id === "LIVE_WEATHER") {
          const weather = await callApi(signal => getCurrentWeather("Swabi", signal));
          if (!weather || exitRef.current) continue;
          setWeatherResult(weather);
          const location = await callApi(signal => setLocation("swabi", true, signal));
          if (location) onWeatherLocationChange("Swabi");
        } else if (currentStep.id === "BILL_AUDIT") {
          const bill = await callApi(signal => scanBill({ sampleId: "pesco_1", signal }));
          if (bill) setBillResult(bill);
        } else if (currentStep.id === "VOICE_ASSISTANT") {
          const voice = await callApi(signal =>
            sendVoiceCommand({
              text: "Set my minimum battery reserve to 25 percent and explain how the grid protects my home.",
              ttsEnabled: true,
              signal,
            })
          );
          if (voice) {
            setVoiceResult(voice);
            if (pausedRef.current) await wait(1);
            let speechFinished = false;
            ttsFinishedRef.current = () => {
              speechFinished = true;
            };
            playVoiceReply(voice, {
              onEnd: () => {
                speechFinished = true;
              },
              onError: () => {
                speechFinished = true;
              },
            });
            const speechStartedAt = Date.now();
            while (!speechFinished && Date.now() - speechStartedAt < currentStep.duration && !exitRef.current) {
              const continued = await wait(200);
              if (!continued && skipRef.current) break;
            }
            ttsFinishedRef.current = null;
            stopVoiceReply();
          }
        } else if (currentStep.id === "AI_DISPATCH") {
          onNavigate("agents");
          const trade = await callApi(signal => tickSim(1, "Swabi", signal));
          if (trade) setTourTrade(trade.active_trade);
        } else {
          onNavigate("agents");
          const incident = await callApi(signal => triggerScenario("KUNDA_THEFT", "Swabi", signal));
          if (incident && !exitRef.current) {
            setMessage("KUNDA alert active: the Guardian isolates the node and creates a dispatch ticket.");
            await wait(3200);
            if (!exitRef.current) {
              await callApi(signal => triggerScenario("CLEAR", "Swabi", signal));
              setMessage("Incident cleared. The latest dispatch ticket is retained for review.");
            }
          }
        }

        if (index < STEPS.length - 1) await wait(currentStep.duration);
      }

      if (!exitRef.current) {
        clearDeadline();
        stopVoiceReply();
        onNavigate(originalViewRef.current);
        setMessage("Guided Tour complete. Restore your saved grid state, or keep the tour results.");
        setStatus("restore_offer");
        notify("Guided Tour complete — all actions used live endpoints");
      }
    } catch (error) {
      if (!exitRef.current) {
        setErrorMessage(error instanceof Error ? error.message : "Guided Tour failed.");
        finishForRestore("The Guided Tour stopped because an action failed.");
        notify(error instanceof Error ? error.message : "Guided Tour failed.", "error");
      }
    }
  };

  useEffect(() => {
    if (startToken === seenStartTokenRef.current) return;
    seenStartTokenRef.current = startToken;
    void runTour();
  // A new token intentionally snapshots the latest view and callbacks.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startToken]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || statusRef.current === "idle") return;
      event.preventDefault();
      if (statusRef.current === "restore_offer") {
        snapshotRef.current = null;
        setStatus("idle");
        return;
      }
      finishForRestoreRef.current("Tour exited. Restore your saved grid state or keep the changes made during the tour.");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => () => {
    clearDeadline();
    clearWaitTimer();
    stopVoiceReply();
  }, [clearDeadline, clearWaitTimer]);

  const pauseTour = () => {
    if (statusRef.current !== "running") return;
    pausedRef.current = true;
    if (deadlineRef.current !== null) {
      remainingMsRef.current = Math.max(0, deadlineRef.current - Date.now());
      clearDeadline();
    }
    stopVoiceReply();
    ttsFinishedRef.current?.();
    wakeWait(false);
    setStatus("paused");
  };

  const resumeTour = () => {
    if (statusRef.current !== "paused") return;
    pausedRef.current = false;
    setStatus("running");
    startDeadline();
    resumeResolverRef.current?.();
    resumeResolverRef.current = null;
  };

  const nextStep = () => {
    skipRef.current = true;
    controllerRef.current?.abort();
    wakeWait(false);
    ttsFinishedRef.current?.();
    stopVoiceReply();
  };

  const restoreOriginalState = async () => {
    const snapshot = snapshotRef.current;
    if (!snapshot) return;
    setStatus("restoring");
    setErrorMessage(null);
    try {
      const result = await restoreSim(snapshot);
      snapshotRef.current = null;
      onRestoreComplete(result.state);
      setStatus("idle");
      setStep(null);
      notify("Original simulation state restored");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not restore the saved grid state.");
      setStatus("restore_offer");
    }
  };

  const keepTourResults = () => {
    snapshotRef.current = null;
    setStatus("idle");
    setStep(null);
    notify("Tour results kept; the simulation remains at its current state");
  };

  if (status === "idle") return null;

  const latestReceipt = [...logs].reverse().find(log => log.receipt);
  const activeTickets = dispatchTickets.filter(ticket => ticket.status === "ACTIVE");
  const currentStep = STEPS.find(item => item.id === step);
  const showControls = status === "running" || status === "paused";

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/35 p-2 pb-safe backdrop-blur-[1px] sm:items-center sm:p-3" role="dialog" aria-modal="true" aria-labelledby="guided-tour-title">
      <section className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-cyan-400/30 bg-slate-950 p-4 text-slate-100 shadow-2xl shadow-cyan-950/30 sm:p-6">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-cyan-300">Echo-Grid • Guided Tour</p>
            <h2 id="guided-tour-title" className="mt-1 text-lg font-bold">
              {status === "restore_offer" ? "The grid is ready for its debrief" : "A live 60-second walkthrough"}
            </h2>
            <p className="mt-1 text-[10px] leading-5 text-slate-400">{message}</p>
          </div>
          <button type="button" onClick={() => status === "restore_offer" ? keepTourResults() : finishForRestore("Tour exited. Restore your saved grid state or keep the changes made during the tour.")} aria-label="Exit guided tour" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-slate-700 text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </header>

        {showControls && (
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-cyan-200">Step {Math.max(1, stepIndex + 1)} of {STEPS.length} • {currentStep?.title}</span>
              <span className="text-[9px] text-slate-500">{status === "paused" ? "Paused" : "Esc to exit"}</span>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1">
              {STEPS.map((item, index) => <span key={item.id} className={`h-1 rounded-full ${index <= stepIndex ? "bg-cyan-400" : "bg-slate-800"}`} />)}
            </div>
          </div>
        )}

        {status === "starting" && <div className="mt-5 flex items-center gap-2 text-xs text-cyan-200"><LoaderCircle className="h-4 w-4 animate-spin" />Saving state before the demo…</div>}
        {status === "restoring" && <div className="mt-5 flex items-center gap-2 text-xs text-cyan-200"><LoaderCircle className="h-4 w-4 animate-spin" />Restoring your simulation…</div>}
        {errorMessage && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-[10px] text-rose-200">{errorMessage}</p>}

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <article data-tour-target="tour-weather" className={`rounded-xl border p-3 ${step === "LIVE_WEATHER" ? "border-cyan-400/70 bg-cyan-400/5" : "border-slate-800 bg-slate-900/50"}`}>
            <p className="text-[9px] font-bold uppercase text-cyan-300">Live weather • {weatherResult?.location ?? "Swabi"}</p>
            <p className="mt-1 text-xs font-semibold">{weatherResult?.status === "live" ? `${weatherResult.cloud_cover_pct ?? "—"}% cloud cover • ${weatherResult.shortwave_radiation_w_m2 ?? "—"} W/m²` : weatherResult?.message ?? "Waiting for live Open-Meteo data…"}</p>
          </article>
          <article data-tour-target="tour-bill" className={`rounded-xl border p-3 ${step === "BILL_AUDIT" ? "border-cyan-400/70 bg-cyan-400/5" : "border-slate-800 bg-slate-900/50"}`}>
            <p className="text-[9px] font-bold uppercase text-amber-300">Bill → digital twin</p>
            <p className="mt-1 text-xs font-semibold">{billResult ? `${billResult.digital_twin_profile.system_kw} kW • ${billResult.digital_twin_profile.daily_production_kwh} kWh/day produced • ${billResult.digital_twin_profile.daily_consumption_kwh} kWh/day used` : "PESCO sample audit will run during the tour."}</p>
          </article>
          <article data-tour-target="tour-voice" className={`rounded-xl border p-3 ${step === "VOICE_ASSISTANT" ? "border-cyan-400/70 bg-cyan-400/5" : "border-slate-800 bg-slate-900/50"}`}>
            <p className="text-[9px] font-bold uppercase text-violet-300">Voice assistant</p>
            <p className="mt-1 text-xs font-semibold">{voiceResult?.reply ?? "The assistant will explain the safety reserve in simple terms."}</p>
          </article>
          <article data-tour-target="tour-trade" className={`rounded-xl border p-3 ${step === "AI_DISPATCH" ? "border-cyan-400/70 bg-cyan-400/5" : "border-slate-800 bg-slate-900/50"}`}>
            <p className="text-[9px] font-bold uppercase text-emerald-300">Live AI dispatch</p>
            <p className="mt-1 text-xs font-semibold">{tourTrade ? `${tourTrade.from} → ${tourTrade.to} • ${tourTrade.kwh.toFixed(2)} kWh • Rs. ${tourTrade.clearing_price_pkr}/kWh` : activeTrade.kwh > 0 ? `${activeTrade.from} → ${activeTrade.to} • ${activeTrade.kwh.toFixed(2)} kWh` : "Waiting for a real simulation decision…"}</p>
          </article>
          <article data-tour-target="tour-guardian" className={`rounded-xl border p-3 sm:col-span-2 ${step === "GRID_GUARDIAN" ? "border-cyan-400/70 bg-cyan-400/5" : "border-slate-800 bg-slate-900/50"}`}>
            <p className="text-[9px] font-bold uppercase text-rose-300">Grid-Guardian • dispatch tickets</p>
            <p className="mt-1 text-xs font-semibold">{activeTickets.length ? activeTickets.map(ticket => `${ticket.incident_type}: ${ticket.details}`).join(" • ") : "No active dispatch ticket; the KUNDA alert and auto-ticket will appear in the final step."}</p>
            {dispatchTickets.length > 0 && <p className="mt-1 text-[9px] text-slate-500">{dispatchTickets.length} retained ticket(s), including cleared incidents.</p>}
          </article>
          <details data-tour-target="tour-receipts" className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 sm:col-span-2">
            <summary className="cursor-pointer text-[9px] font-bold uppercase text-slate-300">Latest real tool-call receipt</summary>
            {latestReceipt ? (
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[9px] leading-4 text-slate-400">{JSON.stringify(latestReceipt.receipt, null, 2)}</pre>
            ) : <p className="mt-2 text-[9px] text-slate-500">The latest receipt will appear when the agent makes a decision.</p>}
          </details>
        </div>

        {showControls ? (
          <footer className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            {status === "running" ? (
              <button type="button" onClick={pauseTour} className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2.5 text-[11px] font-semibold hover:bg-slate-800 sm:w-auto sm:py-2 sm:text-[10px]"><Pause className="h-3.5 w-3.5" />Pause</button>
            ) : (
              <button type="button" onClick={resumeTour} className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-cyan-400/50 px-3 py-2.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-400/10 sm:w-auto sm:py-2 sm:text-[10px]"><Play className="h-3.5 w-3.5" />Resume</button>
            )}
            <button type="button" onClick={nextStep} disabled={status !== "running"} className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-2.5 text-[11px] font-bold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-2 sm:text-[10px]">Next step<ChevronRight className="h-3.5 w-3.5" /></button>
          </footer>
        ) : status === "restore_offer" ? (
          <footer className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <button type="button" onClick={keepTourResults} className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2.5 text-[11px] font-semibold hover:bg-slate-800 sm:w-auto sm:py-2 sm:text-[10px]"><Check className="h-3.5 w-3.5" />Keep tour results</button>
            <button type="button" onClick={restoreOriginalState} className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-2.5 text-[11px] font-bold text-slate-950 hover:bg-cyan-300 sm:w-auto sm:py-2 sm:text-[10px]"><RotateCcw className="h-3.5 w-3.5" />Restore previous state</button>
          </footer>
        ) : null}
      </section>
    </div>
  );
}
