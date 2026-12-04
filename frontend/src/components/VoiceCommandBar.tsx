"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Bot,
  Loader2,
  Mic,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ApiRequestError, sendVoiceCommand } from "@/lib/api";
import { playVoiceReply, stopVoiceReply } from "@/lib/speech";
import { useActionCooldown } from "@/hooks/useActionCooldown";
import type { VoiceCommandResponse } from "@/types/grid";

const TTS_STORAGE_KEY = "echogrid_tts_enabled";
const TTS_CHANGE_EVENT = "echogrid:tts-pref-change";

interface CallLogEntry {
  id: string;
  sender: "user" | "agent";
  text: string;
  timestamp: string;
  via?: "voice" | "text";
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

const INITIAL_GREETING: CallLogEntry = {
  id: "welcome-greeting",
  sender: "agent",
  text: "Assalam-o-Alaikum! Speak or type in Urdu, Roman Urdu, or English to manage your battery reserve, Masjid donations, or workshop buy limits.",
  timestamp: "Now",
  voicePayload: {
    transcript: "Greeting",
    action_taken: "CALL_READY",
    reply:
      "Assalam-o-Alaikum! Speak or type in Urdu or English to manage your battery reserve, Masjid donations, or workshop buy limits.",
    updated_guardrails: {},
    reply_language: "en",
    speech_text:
      "Assalam-o-Alaikum! Speak or type in Urdu or English to manage your battery reserve, Masjid donations, or workshop buy limits.",
    tts_provider: "browser-fallback",
  },
};

export default function VoiceCommandBar({
  notify,
  onBusyChange,
  houseName,
}: {
  notify: (message: string, type?: "success" | "error") => void;
  onBusyChange?: (busy: boolean) => void;
  houseName?: string;
}) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [playingEntryId, setPlayingEntryId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CallLogEntry[]>([INITIAL_GREETING]);
  const { remainingSeconds, startCooldown } = useActionCooldown();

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

  // Live microphone silence-detection refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const speechFramesRef = useRef(0);
  const recordStartedAtRef = useRef(0);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  useEffect(() => {
    onBusyChange?.(recording || loading);
    return () => onBusyChange?.(false);
  }, [loading, onBusyChange, recording]);

  const cleanupAudioMeter = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      void ctx.close().catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudioMeter();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      stopVoiceReply();
    };
  }, [cleanupAudioMeter]);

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
    setText("");
    notify("Request stopped");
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

  const appendNothingSpoken = useCallback(() => {
    const now = formatClockTime();
    const id = `a-silent-${Date.now()}`;
    const silentReply: VoiceCommandResponse = {
      transcript: "",
      action_taken: "NO_SPEECH",
      reply: "Nothing was spoken.",
      updated_guardrails: {},
      reply_language: "en",
      speech_text: "Nothing was spoken.",
      tts_provider: "browser-fallback",
    };
    setMessages((prev) => [
      ...prev,
      {
        id,
        sender: "agent",
        text: "Nothing was spoken.",
        timestamp: now,
        voicePayload: silentReply,
      },
    ]);
    notify("Nothing was spoken", "error");
    if (ttsEnabledRef.current) {
      handlePlayReply(silentReply, id);
    }
  }, [handlePlayReply, notify]);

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
        ? "A buyer pays Rs. 40 per kWh: Rs. 30.50 goes to the seller, Rs. 8 to society transit, and Rs. 1.50 to Echo-Grid."
        : "I can explain how Echo-Grid works, or update your battery reserve, Masjid donations, and workshop buy limits in Roman Urdu or English.";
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
      setText("");
      return;
    }
    if (remainingSeconds > 0) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    startCooldown(4);
    try {
      const data = await sendVoiceCommand({
        text: question,
        ttsEnabled: shouldSpeak,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      appendExchange(data.transcript || question, "text", data, shouldSpeak);
      notify("Command applied");
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      if (error instanceof ApiRequestError && error.cooldownRemainingSeconds) {
        startCooldown(error.cooldownRemainingSeconds);
      }
      notify(error instanceof Error ? error.message : "Command failed", "error");
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setLoading(false);
      }
      setText("");
    }
  };

  const handleChipClick = (chip: string) => {
    if (loading || recording || remainingSeconds > 0) return;
    setText(chip);
    void submitText(chip);
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (loading || remainingSeconds > 0) return;
    handleStopSpeaking();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Start lightweight real-time silence detector
      speechFramesRef.current = 0;
      recordStartedAtRef.current = Date.now();
      cleanupAudioMeter();
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          const samples = new Float32Array(analyser.fftSize);
          meterTimerRef.current = window.setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            let peak = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const amp = Math.abs(samples[i]);
              if (amp > peak) peak = amp;
            }
            if (peak > 0.025) {
              speechFramesRef.current += 1;
            }
          }, 75);
        }
      } catch {
        // If Web Audio API is unavailable, allow backend silence check to run
        speechFramesRef.current = 2;
      }

      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        cleanupAudioMeter();
        stream.getTracks().forEach((track) => track.stop());
        const durationMs = Date.now() - recordStartedAtRef.current;
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        setRecordSeconds(0);

        // If nothing was spoken, do NOT forward to the backend agent
        if (durationMs < 350 || blob.size < 1200 || speechFramesRef.current < 2) {
          appendNothingSpoken();
          return;
        }

        const shouldSpeak = ttsEnabledRef.current;
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setLoading(true);
        startCooldown(4);
        try {
          const data = await sendVoiceCommand({
            audio: blob,
            ttsEnabled: shouldSpeak,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (!data.transcript || !data.transcript.trim()) {
            appendNothingSpoken();
            return;
          }
          appendExchange(data.transcript, "voice", data, shouldSpeak);
          notify("Voice command applied");
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) return;
          if (error instanceof ApiRequestError && error.cooldownRemainingSeconds) {
            startCooldown(error.cooldownRemainingSeconds);
          }
          const msg = error instanceof Error ? error.message : "Audio command failed";
          if (/no speech detected|too short/i.test(msg)) {
            appendNothingSpoken();
            return;
          }
          notify(msg, "error");
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
            setLoading(false);
          }
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
    } catch {
      notify("Microphone permission denied. Use the message box below instead.", "error");
    }
  };

  const chips = [
    "Meri battery 40% se neeche na jaye",
    "Aaj 3 baje 2 unit masjid ko donate kar do",
    "Shop ka max buy price 42 rupees rakho",
    "Aaj kitni bijli trade hui hai?",
  ];

  const statusLabel = recording
    ? `Listening ${recordSeconds}s...`
    : loading
      ? "Processing..."
      : speaking
        ? "Speaking..."
        : "Connected";

  const statusDot = recording
    ? "bg-rose-500"
    : loading
      ? "bg-amber-400"
      : speaking
        ? "bg-emerald-400"
        : "bg-emerald-500";

  return (
    <section id="voice-command" className="mx-auto max-w-3xl space-y-4">
      {/* Simple, Clean Video Call Stage */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 px-5 py-6 text-slate-100 shadow-lg">
        {/* Minimal top-left live status pill */}
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-3 py-1 text-[10px] font-semibold text-slate-200">
            <span className={`h-2 w-2 rounded-full ${statusDot} ${recording || speaking || loading ? "animate-pulse" : ""}`} />
            <span>{statusLabel}</span>
          </span>
        </div>

        {/* Center Avatar */}
        <div className="my-5 flex flex-col items-center text-center">
          <div className="relative grid place-items-center">
            {(speaking || recording) && (
              <span
                aria-hidden="true"
                className={`absolute h-28 w-28 animate-ping rounded-full opacity-20 ${
                  recording ? "bg-rose-500" : "bg-emerald-400"
                }`}
              />
            )}
            <div
              className={`relative grid h-20 w-20 place-items-center rounded-full border border-white/15 bg-slate-800/80 shadow-xl ring-4 transition ${
                recording
                  ? "ring-rose-500/45"
                  : speaking
                    ? "ring-emerald-400/50"
                    : loading
                      ? "ring-amber-400/45"
                      : "ring-white/10"
              }`}
            >
              {loading ? (
                <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
              ) : (
                <Bot
                  className={`h-8 w-8 ${
                    recording ? "text-rose-300" : speaking ? "text-emerald-300" : "text-cyan-300"
                  }`}
                />
              )}
            </div>
          </div>

          <h2 className="mt-3 text-sm font-bold text-white">
            Echo-Grid Assistant{houseName ? ` • ${houseName}` : ""}
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {recording
              ? "Tap the red stop button when you finish speaking"
              : "Tap the mic to speak in Urdu or English"}
          </p>
        </div>

        {/* Minimal Call Controls */}
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={toggleTtsEnabled}
            aria-label={ttsEnabled ? "Mute voice replies" : "Enable voice replies"}
            aria-pressed={ttsEnabled}
            title={ttsEnabled ? "Mute speaker" : "Unmute speaker"}
            className={`grid h-10 w-10 cursor-pointer place-items-center rounded-full border transition ${
              ttsEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-slate-700 bg-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={toggleRecording}
            disabled={(loading || remainingSeconds > 0) && !recording}
            aria-label={recording ? "Stop voice recording" : "Start voice recording"}
            title={recording ? "Stop recording" : remainingSeconds > 0 ? `Wait ${remainingSeconds}s before the next voice command` : "Start speaking"}
            className={`grid h-12 w-12 cursor-pointer place-items-center rounded-full shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50 ${
              recording
                ? "bg-rose-500 text-white alert-pulse hover:bg-rose-400"
                : "bg-orange-500 text-white hover:bg-orange-400"
            }`}
          >
            {recording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-5 w-5" />}
          </button>

          {(loading || speaking) && (
            <button
              type="button"
              onClick={loading ? handleCancelRequest : handleStopSpeaking}
              aria-label={loading ? "Stop processing" : "Stop speaking"}
              title={loading ? "Stop request" : "Stop audio"}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/45 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          )}
        </div>
      </div>

      {/* Chat Log & Composer Moved Cleanly Below */}
      <div className="solis-card overflow-hidden">
        <div
          className="flex items-center justify-between border-b px-4 py-2.5"
          style={{ borderColor: "var(--solis-border)" }}
        >
          <p className="text-xs font-bold">Conversation</p>
          {messages.length > 1 && (
            <button
              type="button"
              onClick={() => {
                handleStopSpeaking();
                setMessages([INITIAL_GREETING]);
              }}
              aria-label="Clear conversation"
              className="inline-flex cursor-pointer items-center gap-1 text-[10px] solis-muted transition hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Scrollable Messages */}
        <div
          role="log"
          aria-live="polite"
          className="max-h-72 space-y-2.5 overflow-y-auto p-4"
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
                  className={`max-w-[88%] rounded-2xl border px-3.5 py-2 text-xs ${
                    isUser
                      ? "rounded-br-sm border-orange-500/30 bg-orange-500/10"
                      : "rounded-bl-sm border-emerald-500/25 bg-emerald-500/5"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 text-[9px] solis-muted">
                    <span className="font-semibold">
                      {isUser ? "You" : "Assistant"}
                    </span>
                    <span className="font-mono">{entry.timestamp}</span>
                  </div>

                  <p className="leading-relaxed">{entry.text}</p>

                  {!isUser &&
                    entry.updatedGuardrails &&
                    Object.keys(entry.updatedGuardrails).length > 0 && (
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
                    <div className="mt-1.5 flex justify-end">
                      {isEntryPlaying ? (
                        <button
                          type="button"
                          onClick={handleStopSpeaking}
                          aria-label="Stop spoken reply"
                          className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-emerald-400 hover:text-emerald-300"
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
                          aria-label="Listen to reply"
                          className="inline-flex cursor-pointer items-center gap-1 text-[10px] solis-muted transition hover:text-emerald-400"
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
                <span>Thinking...</span>
              </div>
            </div>
          )}
          <div ref={logEndRef} />
        </div>

        {/* Quick Replies + Input */}
        <div className="border-t p-3 sm:p-3.5" style={{ borderColor: "var(--solis-border)" }}>
          <div className="no-scrollbar mb-2.5 flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            {chips.map((chip) => (
              <button
                type="button"
                key={chip}
                onClick={() => handleChipClick(chip)}
                disabled={loading || recording || remainingSeconds > 0}
                className="shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[10px] solis-muted transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-50 sm:py-1"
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
                if (event.key === "Enter" && !loading && remainingSeconds === 0) void submitText(text);
              }}
              disabled={loading || recording || remainingSeconds > 0}
              placeholder={remainingSeconds > 0 ? `Ready in ${remainingSeconds}s...` : "Type in Roman Urdu or English..."}
              className="solis-input min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60 sm:text-xs"
            />
            {loading ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled
                  aria-label="Processing message"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-orange-500/80 px-3 text-xs font-semibold text-white"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Processing</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelRequest}
                  aria-label="Stop processing"
                  className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/25"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void submitText(text)}
                disabled={recording || !text.trim() || remainingSeconds > 0}
                aria-label="Send message"
                className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl bg-orange-500 text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {remainingSeconds > 0 ? <span className="text-[9px] font-bold">{remainingSeconds}s</span> : <Send className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
