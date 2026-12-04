import type {
  BillAuditResponse,
  CityId,
  FirebaseRootState,
  HealthResponse,
  LocationResponse,
  ScenarioResponse,
  ScenarioType,
  SimRestoreResponse,
  SimResetResponse,
  SimSnapshotResponse,
  SimTickResponse,
  VoiceCommandResponse,
  WeatherLocation,
  WeatherResponse,
} from "@/types/grid";

function resolveApiBaseUrl(raw?: string): string {
  const trimmed = (raw || "").trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    return "http://localhost:8000";
  }
  // Guard against accidentally pasted Markdown links like [https://real.onrender.com](https://...)
  const mdMatch = trimmed.match(/^\[(https?:\/\/[^\]\s]+)\]\((https?:\/\/[^)\s]+)\)$/i);
  const candidate = mdMatch ? mdMatch[1] : trimmed;
  return candidate.replace(/\/+$/, "");
}

const API_BASE_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

function formatApiErrorDetail(status: number, path: string, rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return `API ${status} on ${path}`;
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as { detail?: unknown };
      if (typeof parsed.detail === "string" && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
    } catch {
      // Fall through to plain text formatting
    }
  }
  if (/^<!doctype\s+html|^<html/i.test(trimmed)) {
    return `API ${status} on ${path} (${API_BASE_URL}): received HTML instead of FastAPI JSON. Verify NEXT_PUBLIC_API_URL points to the FastAPI backend.`;
  }
  return `API ${status} on ${path}: ${trimmed.slice(0, 240)}`;
}

export class ApiRequestError extends Error {
  constructor(message: string, public readonly cooldownRemainingSeconds?: number) {
    super(message);
    this.name = "ApiRequestError";
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
  });

  if (!response.ok) {
    const rawDetail = await response.text().catch(() => response.statusText);
    let cooldownRemainingSeconds: number | undefined;
    try {
      const body = JSON.parse(rawDetail) as { cooldown_remaining_s?: unknown };
      if (typeof body.cooldown_remaining_s === "number") {
        cooldownRemainingSeconds = body.cooldown_remaining_s;
      }
    } catch {
      // Keep plain-text API errors readable.
    }
    throw new ApiRequestError(
      formatApiErrorDetail(response.status, path, rawDetail),
      cooldownRemainingSeconds
    );
  }

  return (await response.json()) as T;
}

export function checkHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health", { method: "GET" });
}

export interface LiveStateResponse {
  status: string;
  firebase_connected: boolean;
  state: FirebaseRootState;
}

export function fetchLiveState(signal?: AbortSignal): Promise<LiveStateResponse> {
  return requestJson<LiveStateResponse>("/api/state", { method: "GET", signal });
}

export function getCurrentWeather(location: WeatherLocation, signal?: AbortSignal): Promise<WeatherResponse> {
  const params = new URLSearchParams({ location });
  return requestJson<WeatherResponse>(`/api/weather?${params.toString()}`, {
    method: "GET",
    signal,
  });
}

export function setLocation(
  city: CityId,
  useLiveWeather: boolean,
  signal?: AbortSignal,
): Promise<LocationResponse> {
  return requestJson<LocationResponse>("/api/sim/location", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city, use_live_weather: useLiveWeather }),
    signal,
  });
}

export function resetSim(hardReset = false): Promise<SimResetResponse> {
  return requestJson<SimResetResponse>("/api/sim/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hard_reset: hardReset }),
  });
}

export function getSimSnapshot(signal?: AbortSignal): Promise<SimSnapshotResponse> {
  return requestJson<SimSnapshotResponse>("/api/sim/snapshot", {
    method: "GET",
    signal,
  });
}

export function restoreSim(state: FirebaseRootState, signal?: AbortSignal): Promise<SimRestoreResponse> {
  return requestJson<SimRestoreResponse>("/api/sim/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state }),
    signal,
  });
}

export function tickSim(
  stepDelta = 1,
  weatherLocation?: WeatherLocation,
  signal?: AbortSignal
): Promise<SimTickResponse> {
  const body: { step_delta: number; weather_location?: WeatherLocation } = { step_delta: stepDelta };
  if (weatherLocation) body.weather_location = weatherLocation;
  return requestJson<SimTickResponse>("/api/sim/tick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function triggerScenario(
  type: ScenarioType,
  weatherLocation?: WeatherLocation,
  signal?: AbortSignal
): Promise<ScenarioResponse> {
  const body: { type: ScenarioType; weather_location?: WeatherLocation } = { type };
  if (weatherLocation) body.weather_location = weatherLocation;
  return requestJson<ScenarioResponse>("/api/sim/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function scanBill(params: {
  file?: File;
  sampleId?: "pesco_1" | "lesco_1";
  signal?: AbortSignal;
}): Promise<BillAuditResponse> {
  const formData = new FormData();
  if (params.file) {
    formData.append("file", params.file);
  }
  if (params.sampleId) {
    formData.append("sample_id", params.sampleId);
  }
  return requestJson<BillAuditResponse>("/api/agent/bill-scan", {
    method: "POST",
    body: formData,
    signal: params.signal,
  });
}

const VALID_AUDIO_EXTENSIONS = [".webm", ".wav", ".mp4", ".m4a", ".ogg", ".mp3"] as const;

export function getAudioFilename(blob: Blob): string {
  const maybeFileName =
    "name" in blob && typeof (blob as File).name === "string"
      ? (blob as File).name.trim()
      : "";
  if (maybeFileName) {
    const lowerName = maybeFileName.toLowerCase();
    if (
      lowerName !== "blob" &&
      VALID_AUDIO_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
    ) {
      return maybeFileName;
    }
  }

  const baseMime = (blob.type || "").split(";")[0].trim().toLowerCase();
  switch (baseMime) {
    case "audio/webm":
      return "command.webm";
    case "audio/mp4":
    case "audio/x-m4a":
      return "command.mp4";
    case "audio/ogg":
      return "command.ogg";
    case "audio/wav":
    case "audio/wave":
      return "command.wav";
    case "audio/mpeg":
    case "audio/mp3":
      return "command.mp3";
    default:
      return "command.webm";
  }
}

export interface TtsResponse {
  audio_base64: string | null;
  audio_mime_type: string | null;
  tts_provider: string | null;
}

export function synthesizeSpeech(
  text: string,
  lang: "ur" | "en" = "en",
  signal?: AbortSignal
): Promise<TtsResponse> {
  return requestJson<TtsResponse>("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang }),
    signal,
  });
}

export function sendVoiceCommand(
  params: {
    audio?: Blob | File;
    text?: string;
    ttsEnabled?: boolean;
    signal?: AbortSignal;
  },
  ttsEnabled = true
): Promise<VoiceCommandResponse> {
  const formData = new FormData();
  if (params.audio) {
    formData.append("audio", params.audio, getAudioFilename(params.audio));
  }
  if (params.text) {
    formData.append("text", params.text);
  }
  const resolvedTtsEnabled = params.ttsEnabled ?? ttsEnabled;
  formData.append("tts_enabled", String(resolvedTtsEnabled));
  return requestJson<VoiceCommandResponse>("/api/agent/voice-command", {
    method: "POST",
    body: formData,
    signal: params.signal,
  });
}
