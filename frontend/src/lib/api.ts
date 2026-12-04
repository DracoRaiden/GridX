import type {
  BillAuditResponse,
  CityId,
  HealthResponse,
  LocationResponse,
  ScenarioResponse,
  ScenarioType,
  SimResetResponse,
  SimTickResponse,
  VoiceCommandResponse,
  WeatherSummaryResponse,
} from "@/types/grid";

const API_BASE_URL =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(
    /\/+$/,
    ""
  );

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`API ${response.status} on ${path}: ${detail}`);
  }

  return (await response.json()) as T;
}

export function checkHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health", { method: "GET" });
}

export function getWeather(city?: CityId): Promise<WeatherSummaryResponse> {
  const query = city ? `?city=${encodeURIComponent(city)}` : "";
  return requestJson<WeatherSummaryResponse>(`/api/weather${query}`, {
    method: "GET",
  });
}

export function setLocation(
  city: CityId,
  useLiveWeather?: boolean
): Promise<LocationResponse> {
  const payload: { city: CityId; use_live_weather?: boolean } = { city };
  if (typeof useLiveWeather === "boolean") {
    payload.use_live_weather = useLiveWeather;
  }
  return requestJson<LocationResponse>("/api/sim/location", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function resetSim(): Promise<SimResetResponse> {
  return requestJson<SimResetResponse>("/api/sim/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
}

export function tickSim(stepDelta = 1): Promise<SimTickResponse> {
  return requestJson<SimTickResponse>("/api/sim/tick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step_delta: stepDelta }),
  });
}

export function triggerScenario(type: ScenarioType): Promise<ScenarioResponse> {
  return requestJson<ScenarioResponse>("/api/sim/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type }),
  });
}

export function scanBill(params: {
  file?: File;
  sampleId?: "pesco_1" | "lesco_1";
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

export function sendVoiceCommand(
  params: {
    audio?: Blob | File;
    text?: string;
    ttsEnabled?: boolean;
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
  });
}
