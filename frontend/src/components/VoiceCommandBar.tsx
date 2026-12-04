"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, Mic, Send, Square, Volume2, VolumeX } from "lucide-react";
import { sendVoiceCommand } from "@/lib/api";
import { playVoiceReply, stopVoiceReply } from "@/lib/speech";
import type { VoiceCommandResponse } from "@/types/grid";

const TTS_STORAGE_KEY = "echogrid_tts_enabled";
const TTS_CHANGE_EVENT = "echogrid:tts-pref-change";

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

export default function VoiceCommandBar({ notify }: { notify: (message: string, type?: "success" | "error") => void }) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [response, setResponse] = useState<VoiceCommandResponse | null>(null);
  const ttsEnabled = useSyncExternalStore(
    subscribeTtsPref,
    getTtsPrefSnapshot,
    getTtsPrefServerSnapshot
  );
  const ttsEnabledRef = useRef(ttsEnabled);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      stopVoiceReply();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [recording]);

  const handleStopSpeaking = useCallback(() => {
    stopVoiceReply();
    setSpeaking(false);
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

  const handlePlayReply = useCallback((res: VoiceCommandResponse) => {
    playVoiceReply(res, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  }, []);

  const toggleTtsEnabled = () => {
    const next = !ttsEnabled;
    persistTtsPref(next);
    if (!next) {
      handleStopSpeaking();
    }
  };

  const submitText = async (value: string) => {
    const question = value.trim();
    if (!question || loading) return;
    const shouldSpeak = ttsEnabledRef.current;
    handleStopSpeaking();
    const normalized = question.toLowerCase();
    if (/\b(help|what can you|what do you|how does|how is .*calculat|how do .*work|explain)\b/i.test(normalized)) {
      const reply = /price|split|settle|fee|cost/i.test(normalized)
        ? "A demo buyer pays Rs. 40 per kWh: Rs. 30.50 goes to the seller, Rs. 8 to society transit, and Rs. 1.50 to the platform. This is a stated demo assumption, not a live utility tariff."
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
      setResponse(helpResponse);
      notify("Showing Echo-Grid help");
      if (shouldSpeak) {
        handlePlayReply(helpResponse);
      }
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
      setResponse(data);
      notify("Voice / text command applied");
      if (shouldSpeak) {
        handlePlayReply(data);
      }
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
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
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
          setResponse(data);
          notify("Audio command processed");
          if (shouldSpeak) {
            handlePlayReply(data);
          }
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) return;
          notify(error instanceof Error ? error.message : "Audio command failed", "error");
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
            setLoading(false);
          }
          setSeconds(0);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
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

  return (
    <section id="voice-command" className="solis-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold">Urdu / Roman Urdu / English Agent</p>
          <p className="text-[9px] solis-muted">Ask for help, speak, or type a resident guardrail</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTtsEnabled}
            aria-label={ttsEnabled ? "Mute voice replies" : "Enable voice replies"}
            aria-pressed={ttsEnabled}
            title={ttsEnabled ? "Voice replies ON (click to mute)" : "Voice replies muted (click to unmute)"}
            className={`grid h-8 w-8 place-items-center rounded-full border transition ${
              ttsEnabled
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                : "border-slate-500/30 bg-slate-500/10 solis-muted hover:text-orange-500"
            }`}
          >
            {ttsEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={toggleRecording}
            disabled={loading && !recording}
            aria-label={recording ? "Stop voice recording" : "Start voice recording"}
            className={`grid h-10 w-10 place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50 ${
              recording
                ? "bg-red-500 text-white alert-pulse"
                : "border border-orange-500/30 bg-orange-500/10 text-orange-500"
            }`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {recording && (
        <p className="mt-2 font-mono text-[10px] text-rose-400">
          Recording {seconds}s — tap stop to send
        </p>
      )}

      <div className="mt-3 flex items-center gap-2">
        <input
          value={text}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && !loading) void submitText(text); }}
          disabled={loading || recording}
          placeholder="Meri battery 40% se neeche na jaye"
          className="solis-input min-w-0 flex-1 rounded-lg px-3 py-2.5 text-xs outline-none focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60"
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
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-400 transition hover:bg-rose-500/25"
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
            className="grid h-9 w-9 shrink-0 place-items-center self-center rounded-lg bg-orange-500 text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {chips.map(chip => (
          <button
            type="button"
            key={chip}
            onClick={() => handleChipClick(chip)}
            disabled={loading || recording}
            className="rounded-full border px-2.5 py-1.5 text-[9px] solis-muted hover:border-orange-500/40 hover:text-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ borderColor: "var(--solis-border)" }}
          >
            {chip}
          </button>
        ))}
      </div>

      {response && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] solis-muted">Transcript</p>
            <div className="flex items-center gap-1.5">
              {speaking ? (
                <button
                  type="button"
                  onClick={handleStopSpeaking}
                  aria-label="Stop spoken reply"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-400 hover:bg-emerald-500/25"
                >
                  <span className="inline-flex items-end gap-0.5" aria-hidden="true">
                    <span className="h-2 w-0.5 animate-pulse rounded-full bg-emerald-400" />
                    <span className="h-2.5 w-0.5 animate-pulse rounded-full bg-emerald-400" />
                    <span className="h-1.5 w-0.5 animate-pulse rounded-full bg-emerald-400" />
                  </span>
                  <span>Speaking</span>
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handlePlayReply(response)}
                  aria-label="Replay spoken reply"
                  title="Replay spoken reply"
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] solis-muted transition hover:border-emerald-500/40 hover:text-emerald-400"
                  style={{ borderColor: "var(--solis-border)" }}
                >
                  <Volume2 className="h-3 w-3" />
                  <span>Replay</span>
                </button>
              )}
              <span className="rounded bg-violet-500/10 px-2 py-1 text-[9px] font-bold text-violet-500">
                {response.action_taken}
              </span>
            </div>
          </div>
          <p className="mt-1 text-xs">{response.transcript}</p>
          <p className="mt-2 text-xs text-emerald-500">{response.reply}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {Object.entries(response.updated_guardrails).map(([key, value]) => (
              <span
                key={key}
                className="rounded-full border px-2 py-1 text-[9px] solis-muted"
                style={{ borderColor: "var(--solis-border)" }}
              >
                {key}: {String(value)}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
