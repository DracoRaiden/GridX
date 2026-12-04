"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Send, Square } from "lucide-react";
import { sendVoiceCommand } from "@/lib/api";
import type { VoiceCommandResponse } from "@/types/grid";

export default function VoiceCommandBar({ notify }: { notify: (message: string, type?: "success" | "error") => void }) {
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<VoiceCommandResponse | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!recording) return;
    const interval = window.setInterval(() => setSeconds(value => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [recording]);

  const submitText = async (value: string) => {
    if (!value.trim()) return;
    const question = value.trim();
    const normalized = question.toLowerCase();
    if (/\b(help|what can you|what do you|how does|how is .*calculat|how do .*work|explain)\b/i.test(normalized)) {
      const reply = /price|split|settle|fee|cost/i.test(normalized)
        ? "A demo buyer pays Rs. 40 per kWh: Rs. 30.50 goes to the seller, Rs. 8 to society transit, and Rs. 1.50 to the platform. This is a stated demo assumption, not a live utility tariff."
        : "I can explain the energy dashboard, bill-audit workflow, local-trade price split, and day simulation. The text box can also submit battery or price guardrails, but this project's current backend returns demo/stub responses, so commands are not applied to a live system.";
      setResponse({ transcript: question, action_taken: "DEMO_HELP", reply, updated_guardrails: {} });
      notify("Showing Echo-Grid demo help");
      return;
    }
    setLoading(true);
    try { const data = await sendVoiceCommand({ text: question }); setResponse(data); notify("Voice / text command submitted"); }
    catch (error) { notify(error instanceof Error ? error.message : "Command failed", "error"); }
    finally { setLoading(false); }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm","audio/mp4","audio/ogg"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
        setLoading(true);
        try { const data = await sendVoiceCommand({ audio: blob }); setResponse(data); notify("Audio command processed"); }
        catch (error) { notify(error instanceof Error ? error.message : "Audio command failed", "error"); }
        finally { setLoading(false); setSeconds(0); }
      };
      recorder.start(); recorderRef.current = recorder; setSeconds(0); setRecording(true);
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
      <div className="flex items-center justify-between"><div><p className="text-xs font-bold">Urdu / Roman Urdu / English Agent</p><p className="text-[9px] solis-muted">Ask for help or submit a resident guardrail</p></div><button onClick={toggleRecording} aria-label={recording ? "Stop voice recording" : "Start voice recording"} className={`grid h-10 w-10 place-items-center rounded-full ${recording ? "bg-red-500 text-white alert-pulse" : "border border-orange-500/30 bg-orange-500/10 text-orange-500"}`}>{recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</button></div>
      {recording && <p className="mt-2 font-mono text-[10px] text-rose-400">Recording {seconds}s — tap stop to send</p>}
      <div className="mt-3 flex gap-2"><input value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === "Enter") submitText(text); }} placeholder="Meri battery 40% se neeche na jaye" className="solis-input min-w-0 flex-1 rounded-lg px-3 py-2.5 text-xs outline-none focus:border-orange-500" /><button onClick={() => submitText(text)} disabled={loading} className="grid h-9 w-9 place-items-center self-center rounded-lg bg-orange-500 text-white disabled:opacity-50"><Send className="h-4 w-4" /></button></div>
      <div className="mt-3 flex flex-wrap gap-2">{chips.map(chip => <button key={chip} onClick={() => submitText(chip)} disabled={loading} className="rounded-full border px-2.5 py-1.5 text-[9px] solis-muted hover:border-orange-500/40 hover:text-orange-500" style={{ borderColor: "var(--solis-border)" }}>{chip}</button>)}</div>
      {response && <div className="mt-3 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3"><div className="flex items-center justify-between gap-2"><p className="text-[10px] solis-muted">Transcript</p><span className="rounded bg-violet-500/10 px-2 py-1 text-[9px] font-bold text-violet-500">{response.action_taken}</span></div><p className="mt-1 text-xs">{response.transcript}</p><p className="mt-2 text-xs text-emerald-500">{response.reply}</p><div className="mt-2 flex flex-wrap gap-1">{Object.entries(response.updated_guardrails).map(([key,value]) => <span key={key} className="rounded-full border px-2 py-1 text-[9px] solis-muted" style={{ borderColor: "var(--solis-border)" }}>{key}: {String(value)}</span>)}</div></div>}
    </section>
  );
}
