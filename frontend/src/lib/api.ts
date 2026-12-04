import type {
  BillAuditResponse,
  HealthResponse,
  ScenarioResponse,
  ScenarioType,
  SimResetResponse,
  SimTickResponse,
  VoiceCommandResponse,
  WeatherLocation,
  WeatherResponse,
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

export function getCurrentWeather(location: WeatherLocation): Promise<WeatherResponse> {
  return requestJson<WeatherResponse>(`/api/weather?location=${encodeURIComponent(location)}`, {
    method: "GET",
  });
}

export function resetSim(): Promise<SimResetResponse> {
  return requestJson<SimResetResponse>("/api/sim/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
}

export function tickSim(stepDelta = 1, weatherLocation: WeatherLocation = "Swabi"): Promise<SimTickResponse> {
  return requestJson<SimTickResponse>("/api/sim/tick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step_delta: stepDelta, weather_location: weatherLocation }),
  });
}

export function triggerScenario(type: ScenarioType, weatherLocation: WeatherLocation = "Swabi"): Promise<ScenarioResponse> {
  return requestJson<ScenarioResponse>("/api/sim/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, weather_location: weatherLocation }),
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

export function sendVoiceCommand(params: {
  audio?: Blob | File;
  text?: string;
}): Promise<VoiceCommandResponse> {
  const formData = new FormData();
  if (params.audio) {
    formData.append("audio", params.audio);
  }
  if (params.text) {
    formData.append("text", params.text);
  }
  return requestJson<VoiceCommandResponse>("/api/agent/voice-command", {
    method: "POST",
    body: formData,
  });
}
