"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Bot,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  Radio,
  Send,
  Square,
  Trash2,
  UserRound,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import { sendVoiceCommand } from "@/lib/api";
import { playVoiceReply, stopVoiceReply } from "@/lib/speech";
import type { VoiceCommandResponse } from "@/types/grid";

const TTS_STORAGE_KEY = "echogrid_tts_enabled";
const TTS_CHANGE_EVENT = "echogrid:tts-pref-change";

interface CallLogEntry {
  id: string;
  sender: "user" | "agent";
  text: string;
  timestamp: string;
  via?: "voice" | "text";
  actionTaken?: string;
  updatedGuardrails?: Record<string, number | string | boolean>;
  voicePayload?: VoiceCommandResponse;
}

function subscribeTtsPref(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TTS_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(TTS_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(TTS_CHANGE_EVENT, callback);
  };
}

function getTtsPrefSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(TTS_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function getTtsPrefServerSnapshot(): boolean {
  return true;
}

function persistTtsPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TTS_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage quota or private-mode errors
  }
  window.dispatchEvent(new Event(TTS_CHANGE_EVENT));
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function formatClockTime(): string {
  try {
    return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "Now";
  }
}

function formatCallDuration(totalSeconds: number): string {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

const INITIAL_GREETING: CallLogEntry = {
  id: "welcome-greeting",
  sender: "agent",
  text: "Assalam-o-Alaikum! I am your Echo-Grid Energy Advisor. Speak in Urdu, Roman Urdu, or English — or tap a quick command below — and you can listen or read every reply here.",
  timestamp: "Live",
  actionTaken: "CALL_READY",
  voicePayload: {
    transcript: "Greeting",
    action_taken: "CALL_READY",
    reply:
      "Assalam-o-Alaikum! I am your Echo-Grid Energy Advisor. Speak in Urdu or English to manage your battery reserve, Masjid donations, or workshop buy limits.",
    updated_guardrails: {},
    reply_language: "en",
    speech_text:
      "Assalam-o-Alaikum! I am your Echo-Grid Energy Advisor. Speak in Urdu or English to manage your battery reserve, Masjid donations, or workshop buy limits.",
    tts_provider: "browser-fallback",
  },
};

export default function VoiceCommandBar({
  notify,
}: {
  notify: (message: string, type?: "success" | "error") => void;
}) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [callSeconds, setCallSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [playingEntryId, setPlayingEntryId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CallLogEntry[]>([INITIAL_GREETING]);

  const ttsEnabled = useSyncExternalStore(
    subscribeTtsPref,
    getTtsPrefSnapshot,
    getTtsPrefServerSnapshot
  );
  const ttsEnabledRef = useRef(ttsEnabled);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  useEffect(() => {
    const interval = window.setInterval(() => setCallSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      stopVoiceReply();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => setRecordSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [recording]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, loading]);

  const handleStopSpeaking = useCallback(() => {
    stopVoiceReply();
    setSpeaking(false);
    setPlayingEntryId(null);
  }, []);

  const handleCancelRequest = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    handleStopSpeaking();
    setLoading(false);
    notify("Voice command stopped");
  }, [handleStopSpeaking, notify]);

  const handlePlayReply = useCallback((res: VoiceCommandResponse, entryId: string) => {
    setPlayingEntryId(entryId);
    playVoiceReply(res, {
      onStart: () => {
        setSpeaking(true);
        setPlayingEntryId(entryId);
      },
      onEnd: () => {
        setSpeaking(false);
        setPlayingEntryId((current) => (current === entryId ? null : current));
      },
      onError: () => {
        setSpeaking(false);
        setPlayingEntryId((current) => (current === entryId ? null : current));
      },
    });
  }, []);

  const toggleTtsEnabled = () => {
    const next = !ttsEnabled;
    persistTtsPref(next);
    if (!next) {
      handleStopSpeaking();
    }
  };

  const appendExchange = useCallback(
    (
      userText: string,
      via: "voice" | "text",
      data: VoiceCommandResponse,
      shouldAutoPlay: boolean
    ) => {
      const now = formatClockTime();
      const baseId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const userEntry: CallLogEntry = {
        id: `u-${baseId}`,
        sender: "user",
        text: userText,
        timestamp: now,
        via,
      };
      const agentId = `a-${baseId}`;
      const agentEntry: CallLogEntry = {
        id: agentId,
        sender: "agent",
        text: data.reply,
        timestamp: now,
        actionTaken: data.action_taken,
        updatedGuardrails: data.updated_guardrails,
        voicePayload: data,
      };
      setMessages((prev) => [...prev, userEntry, agentEntry]);
      if (shouldAutoPlay) {
        handlePlayReply(data, agentId);
      }
    },
    [handlePlayReply]
  );

  const submitText = async (value: string) => {
    const question = value.trim();
    if (!question || loading) return;
    const shouldSpeak = ttsEnabledRef.current;
    handleStopSpeaking();
    const normalized = question.toLowerCase();
    if (
      /\b(help|what can you|what do you|how does|how is .*calculat|how do .*work|explain)\b/i.test(
        normalized
      )
    ) {
      const reply = /price|split|settle|fee|cost/i.test(normalized)
        ? "A buyer pays Rs. 40 per kWh: Rs. 30.50 goes to the seller, Rs. 8 to society transit, and Rs. 1.50 to the Echo-Grid platform."
        : "I can explain the energy dashboard, bill-audit workflow, local-trade price split, and day simulation. You can also speak or type battery reserve, Masjid donation, or shop price guardrails.";
      const helpResponse: VoiceCommandResponse = {
        transcript: question,
        action_taken: "DEMO_HELP",
        reply,
        updated_guardrails: {},
        reply_language: "en",
        speech_text: reply,
        tts_provider: "browser-fallback",
      };
      appendExchange(question, "text", helpResponse, shouldSpeak);
      notify("Showing Echo-Grid help");
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    try {
      const data = await sendVoiceCommand({
        text: question,
        ttsEnabled: shouldSpeak,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      appendExchange(data.transcript || question, "text", data, shouldSpeak);
      notify("Voice / text command applied");
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      notify(error instanceof Error ? error.message : "Command failed", "error");
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setLoading(false);
      }
    }
  };

  const handleChipClick = (chip: string) => {
    if (loading || recording) return;
    setText(chip);
    void submitText(chip);
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (loading) return;
    handleStopSpeaking();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        const shouldSpeak = ttsEnabledRef.current;
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setLoading(true);
        try {
          const data = await sendVoiceCommand({
            audio: blob,
            ttsEnabled: shouldSpeak,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          appendExchange(data.transcript || "Spoken audio command", "voice", data, shouldSpeak);
          notify("Audio command processed");
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) return;
          notify(error instanceof Error ? error.message : "Audio command failed", "error");
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
            setLoading(false);
          }
          setRecordSeconds(0);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
    } catch {
      notify("Microphone permission denied. Use the text command box instead.", "error");
    }
  };

  const chips = [
    "What can you do?",
    "How is the trade price split?",
    "Meri battery 40% se neeche na jaye",
    "Aaj 3 baje 2 unit masjid ko donate kar do",
    "Set max workshop buy price to 42 PKR",
  ];

  const latestAgentMessage = [...messages].reverse().find((m) => m.sender === "agent");

  const callStatus = recording
    ? { label: `LISTENING ${recordSeconds}s`, dot: "bg-rose-500", ring: "ring-rose-500/40", glow: "from-rose-500/20 via-orange-500/10 to-transparent" }
    : loading
      ? { label: "PROCESSING", dot: "bg-amber-400", ring: "ring-amber-400/40", glow: "from-amber-500/20 via-orange-500/10 to-transparent" }
      : speaking
        ? { label: "SPEAKING", dot: "bg-emerald-400", ring: "ring-emerald-400/50", glow: "from-emerald-500/25 via-cyan-500/10 to-transparent" }
        : { label: "LIVE CALL", dot: "bg-emerald-500", ring: "ring-cyan-400/30", glow: "from-cyan-500/15 via-violet-500/10 to-transparent" };

  return (
    <section id="voice-command" className="solis-card overflow-hidden p-4 sm:p-5">
      <div className="grid gap-4 lg:grid-cols-[1.08fr_0.92fr]">
        {/* Left: Live AI Video Call Stage */}
        <div className="relative flex min-h-[420px] flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-4 text-slate-100 shadow-xl">
          {/* Ambient radial glow */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 bg-radial ${callStatus.glow} transition-all duration-500`}
          />

          {/* Top Call Status Overlay */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3 py-1 backdrop-blur-md">
              <span className={`h-2 w-2 rounded-full ${callStatus.dot} ${speaking || recording || loading ? "animate-ping" : ""}`} />
              <span className="font-mono text-[10px] font-bold tracking-wider text-slate-100">
                {callStatus.label}
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {formatCallDuration(callSeconds)}
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-2.5 py-1 text-[10px] text-slate-300 backdrop-blur-md">
              <Video className="h-3 w-3 text-emerald-400" />
              <span>Male Voice • UR / EN</span>
            </div>
          </div>

          {/* Center AI Advisor Avatar + Live Waveform */}
          <div className="relative z-10 my-6 flex flex-col items-center justify-center text-center">
            <div className="relative grid place-items-center">
              {(speaking || recording) && (
                <>
                  <span
                    aria-hidden="true"
                    className={`absolute h-36 w-36 animate-ping rounded-full opacity-20 ${
                      recording ? "bg-rose-500" : "bg-emerald-400"
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`absolute h-32 w-32 animate-pulse rounded-full border-2 ${
                      recording ? "border-rose-400/50" : "border-emerald-400/50"
                    }`}
                  />
                </>
              )}
              <div
                className={`relative grid h-24 w-24 place-items-center rounded-full border-2 border-white/15 bg-gradient-to-br from-emerald-500/25 via-cyan-500/20 to-slate-900 shadow-2xl ring-8 ${callStatus.ring} transition-all duration-300`}
              >
                {loading ? (
                  <Loader2 className="h-10 w-10 animate-spin text-amber-400" />
                ) : (
                  <Bot className={`h-10 w-10 ${speaking ? "text-emerald-300" : recording ? "text-rose-300" : "text-cyan-300"}`} />
                )}
              </div>
            </div>

            <h2 className="mt-4 text-sm font-bold tracking-wide text-white">
              Echo-Grid Energy Advisor
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Bilingual Microgrid Voice Agent • Male Neural Audio
            </p>

            {/* Audio Waveform Visualizer */}
            <div className="mt-4 flex h-7 items-center justify-center gap-1" aria-hidden="true">
              {[10, 18, 26, 16, 28, 22, 14, 24, 18, 12].map((barHeight, idx) => (
                <span
                  key={idx}
                  style={{
                    height: speaking || recording ? `${barHeight}px` : "5px",
                    animationDelay: `${idx * 90}ms`,
                  }}
                  className={`w-1 rounded-full transition-all duration-300 ${
                    recording
                      ? "animate-pulse bg-rose-400"
                      : speaking
                        ? "animate-pulse bg-emerald-400"
                        : loading
                          ? "animate-pulse bg-amber-400"
                          : "bg-slate-600/60"
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Live Subtitles + Self PiP Tile */}
          <div className="relative z-10 space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div
                role="status"
                aria-live="polite"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/55 px-3.5 py-2.5 backdrop-blur-md"
              >
                <p className="text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
                  {recording
                    ? "Listening to you..."
                    : loading
                      ? "Agent is analyzing..."
                      : "Live Captions"}
                </p>
                <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-100">
                  {recording
                    ? "Speak clearly in Urdu, Roman Urdu, or English, then tap Stop to send."
                    : loading
                      ? "Processing command and synthesizing voice reply..."
                      : latestAgentMessage?.text}
                </p>
              </div>

              {/* Resident Self PiP Tile */}
              <div
                className={`hidden w-24 shrink-0 flex-col items-center justify-center rounded-xl border p-2.5 text-center backdrop-blur-md sm:flex ${
                  recording
                    ? "border-rose-500/60 bg-rose-500/15"
                    : "border-white/10 bg-black/45"
                }`}
              >
                <div className="grid h-8 w-8 place-items-center rounded-full bg-white/10">
                  <UserRound className="h-4 w-4 text-slate-200" />
                </div>
                <span className="mt-1.5 text-[9px] font-semibold text-slate-200">You</span>
                <span className="mt-0.5 inline-flex items-center gap-1 text-[8px] text-slate-400">
                  {recording ? (
                    <>
                      <Radio className="h-2.5 w-2.5 text-rose-400" />
                      <span className="text-rose-300">Mic Live</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="h-2.5 w-2.5" />
                      <span>Standby</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Video-Call Control Dock */}
            <div className="flex items-center justify-center gap-3 rounded-2xl border border-white/10 bg-black/55 px-4 py-2.5 backdrop-blur-md">
              <button
                type="button"
                onClick={toggleTtsEnabled}
                aria-label={ttsEnabled ? "Mute voice replies" : "Enable voice replies"}
                aria-pressed={ttsEnabled}
                title={ttsEnabled ? "Voice replies ON (click to mute)" : "Voice replies muted (click to unmute)"}
                className={`grid h-10 w-10 cursor-pointer place-items-center rounded-full border transition ${
                  ttsEnabled
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                    : "border-slate-600/60 bg-slate-800/80 text-slate-400 hover:text-white"
                }`}
              >
                {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={toggleRecording}
                disabled={loading && !recording}
                aria-label={recording ? "Stop voice recording" : "Start voice recording"}
                title={recording ? "Stop & send recording" : "Speak to agent"}
                className={`grid h-12 w-12 cursor-pointer place-items-center rounded-full shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  recording
                    ? "bg-rose-500 text-white alert-pulse hover:bg-rose-400"
                    : "bg-gradient-to-br from-orange-500 to-amber-500 text-white hover:brightness-110"
                }`}
              >
                {recording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-5 w-5" />}
              </button>

              {loading ? (
                <button
                  type="button"
                  onClick={handleCancelRequest}
                  aria-label="Stop processing voice command"
                  title="Stop processing"
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/50 bg-rose-500/20 px-3.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/30"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : speaking ? (
                <button
                  type="button"
                  onClick={handleStopSpeaking}
                  aria-label="Stop spoken reply"
                  title="Stop agent speaking"
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-500/50 bg-emerald-500/20 px-3.5 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/30"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Mute Now</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    latestAgentMessage?.voicePayload &&
                    handlePlayReply(latestAgentMessage.voicePayload, latestAgentMessage.id)
                  }
                  disabled={!latestAgentMessage?.voicePayload}
                  aria-label="Replay last spoken reply"
                  title="Replay last spoken reply"
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-400/50 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Replay</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Logged Transcript (Listen or Read) + Quickchat & Input */}
        <div
          className="flex min-h-[420px] flex-col rounded-2xl border"
          style={{ borderColor: "var(--solis-border)", background: "var(--solis-canvas)" }}
        >
          {/* Transcript Header */}
          <div
            className="flex items-center justify-between gap-2 border-b px-4 py-3"
            style={{ borderColor: "var(--solis-border)" }}
          >
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-emerald-500" />
              <div>
                <p className="text-xs font-bold">Call Transcript &amp; Message Log</p>
                <p className="text-[9px] solis-muted">Listen to any reply or read full history</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="rounded-full border px-2 py-0.5 font-mono text-[9px] solis-muted"
                style={{ borderColor: "var(--solis-border)" }}
              >
                {messages.length} msg{messages.length === 1 ? "" : "s"}
              </span>
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    handleStopSpeaking();
                    setMessages([INITIAL_GREETING]);
                  }}
                  aria-label="Clear call transcript"
                  title="Clear log"
                  className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg border solis-muted transition hover:border-rose-500/40 hover:text-rose-400"
                  style={{ borderColor: "var(--solis-border)" }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Message Log */}
          <div
            role="log"
            aria-live="polite"
            className="flex-1 space-y-3 overflow-y-auto p-3.5"
            style={{ maxHeight: "300px" }}
          >
            {messages.map((entry) => {
              const isUser = entry.sender === "user";
              const isEntryPlaying = speaking && playingEntryId === entry.id;
              return (
                <div
                  key={entry.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl border px-3.5 py-2.5 text-xs ${
                      isUser
                        ? "rounded-br-sm border-orange-500/30 bg-orange-500/10"
                        : "rounded-bl-sm border-emerald-500/25 bg-emerald-500/5"
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[9px] font-bold uppercase tracking-wider solis-muted">
                        {isUser
                          ? `You (${entry.via === "voice" ? "Mic" : "Text"})`
                          : "Energy Advisor"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {entry.actionTaken && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[8px] font-bold text-violet-400">
                            {entry.actionTaken}
                          </span>
                        )}
                        <span className="font-mono text-[8px] solis-muted">{entry.timestamp}</span>
                      </div>
                    </div>

                    <p className="leading-relaxed">{entry.text}</p>

                    {!isUser && entry.updatedGuardrails && Object.keys(entry.updatedGuardrails).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {Object.entries(entry.updatedGuardrails).map(([key, value]) => (
                          <span
                            key={key}
                            className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[9px] text-cyan-400"
                          >
                            {key}: {String(value)}
                          </span>
                        ))}
                      </div>
                    )}

                    {!isUser && entry.voicePayload && (
                      <div className="mt-2 flex items-center justify-end">
                        {isEntryPlaying ? (
                          <button
                            type="button"
                            onClick={handleStopSpeaking}
                            aria-label="Stop spoken reply"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-0.5 text-[9px] font-semibold text-emerald-400 hover:bg-emerald-500/30"
                          >
                            <Square className="h-2.5 w-2.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              entry.voicePayload && handlePlayReply(entry.voicePayload, entry.id)
                            }
                            aria-label="Listen to this reply"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[9px] solis-muted transition hover:border-emerald-500/40 hover:text-emerald-400"
                            style={{ borderColor: "var(--solis-border)" }}
                          >
                            <Volume2 className="h-3 w-3" />
                            <span>Listen</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Agent is preparing your reply...</span>
                </div>
              </div>
            )}
            <div ref={logEndRef} />
          </div>

          {/* Quickchat Shortcuts & Text Input */}
          <div className="border-t p-3" style={{ borderColor: "var(--solis-border)" }}>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <button
                  type="button"
                  key={chip}
                  onClick={() => handleChipClick(chip)}
                  disabled={loading || recording}
                  className="cursor-pointer rounded-full border px-2.5 py-1 text-[9px] solis-muted transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ borderColor: "var(--solis-border)" }}
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !loading) void submitText(text);
                }}
                disabled={loading || recording}
                placeholder="Type in Urdu, Roman Urdu, or English..."
                className="solis-input min-w-0 flex-1 rounded-lg px-3 py-2 text-xs outline-none focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60"
              />
              {loading ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled
                    aria-label="Processing voice command"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-orange-500/80 px-3 text-[11px] font-semibold text-white opacity-90"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Processing</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRequest}
                    aria-label="Stop processing voice command"
                    title="Stop request"
                    className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-400 transition hover:bg-rose-500/25"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void submitText(text)}
                  disabled={recording || !text.trim()}
                  aria-label="Send voice command text"
                  className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg bg-orange-500 text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
