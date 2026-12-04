# Echo-Grid Backend — Manual Render Deployment Runbook

Deploy the FastAPI backend (`backend/`) to Render as a single-worker Web Service.  
`--workers 1` is required so the in-process `state_lock` and Groq rate-limiter telemetry remain consistent.

---

## 1. Option A (Recommended) — Native Python Web Service on Render

In the Render Dashboard, click **New + -> Web Service**, connect your repository, and set:

| Render Field | Exact Value |
| :--- | :--- |
| **Root Directory** | `backend` |
| **Runtime** | `Python 3` |
| **Build Command** | `pip install -r requirements.txt` |
| **Start Command** | `uvicorn main:app --host 0.0.0.0 --port $PORT --workers 1` |
| **Health Check Path** | `/health` |

---

## 2. Option B — Docker Web Service on Render

If deploying via container instead of native Python, click **New + -> Web Service**, connect your repository, and set:

| Render Field | Exact Value |
| :--- | :--- |
| **Root Directory** | `backend` |
| **Runtime** | `Docker` |
| **Dockerfile Path** | `./Dockerfile` |
| **Health Check Path** | `/health` |

> `backend/Dockerfile` binds `0.0.0.0:${PORT:-8080}` via `sh -c` with `--workers 1` and pre-generates sample bills at build time.

---

## 3. Environment Variables (Render -> Environment)

First, generate your single-line Base64 Firebase credential locally (never commit or paste into git/chat):

```bash
python backend/encode_firebase_key.py
```

Copy the printed `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_DATABASE_URL` values, then configure the following variables from `backend/.env.example`:

| Variable | Recommended Render Value | Required | Notes |
| :--- | :--- | :---: | :--- |
| `GROQ_API_KEY` | `<your live Groq API key>` | Yes | Powers live LLM agents, Vision bill scan, and Whisper STT. |
| `GROQ_PRIMARY_MODEL` | `openai/gpt-oss-20b` | Yes | Prosumer / Consumer / Voice command model. |
| `GROQ_GUARDIAN_MODEL` | `openai/gpt-oss-120b` | Yes | Grid Guardian safety & arbitration model. |
| `GROQ_FALLBACK_MODEL` | `qwen/qwen3.8-27b` | Yes | Failover text model on 429 / 5xx. |
| `GROQ_VISION_MODEL` | `qwen/qwen3.8-27b` | Yes | Utility bill OCR & audit vision model. |
| `GROQ_WHISPER_MODEL` | `whisper-large-v3-turbo` | Yes | Primary Roman Urdu / English voice transcription model. |
| `GROQ_WHISPER_FALLBACK_MODEL` | `whisper-large-v3` | Yes | Whisper failover model. |
| `USE_MOCK_AGENTS` | `false` | Yes | Must be `false` in production so live Groq agents run. |
| `GROQ_MAX_RPM` | `24` | Yes | Per-model client-side requests/minute ceiling. |
| `GROQ_MAX_TPM` | `7000` | Yes | Per-model client-side tokens/minute ceiling. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | `<single-line Base64 output from encode_firebase_key.py>` | Yes | Preferred over file path on Render (avoids newline escaping issues). |
| `FIREBASE_DATABASE_URL` | `https://<project-id>-default-rtdb.firebaseio.com` | Yes | Printed automatically by `encode_firebase_key.py`. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | *(leave unset on Render)* | No | Local file fallback only; ignored when `FIREBASE_SERVICE_ACCOUNT_JSON` is set. |
| `ALLOWED_ORIGINS` | `http://localhost:3000,https://<your-frontend>.vercel.app` | Yes | Comma-separated exact allowed frontend origins (no trailing slash). |
| `ALLOWED_ORIGIN_REGEX` | `https://.*\.vercel\.app` | Yes | Allows Vercel preview & production deployments automatically. |
| `DEFAULT_WEATHER_CITY` | `swabi` | No | Default Pakistani society location for Open-Meteo irradiance (`swabi`, `peshawar`, `islamabad`, `lahore`). |
| `USE_LIVE_WEATHER` | `true` | No | Enables live Open-Meteo tilted rooftop solar irradiance (`false` falls back to synthetic curves). |
| `ENABLE_TTS` | `true` | No | Enables zero-key neural TTS spoken voice replies (`edge-tts` with `gTTS` fallback; set `false` for browser speech fallback). |
| `GEMINI_API_KEY` | *(optional / leave blank)* | No | Reserved optional key from `.env.example`; not required for Groq runtime. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | No | Optional default from `.env.example`. |

After saving variables, trigger a deploy and wait for Render to report **Live**.

Live solar-weather grounding uses the public Open-Meteo API and requires no additional key or environment variable. The backend needs outbound HTTPS access to `api.open-meteo.com`; weather responses are cached briefly, and an unavailable provider leaves the deterministic solar profile unchanged.

---

## 4. Post-Deploy Verification

Run the zero-dependency live smoke test from your local machine right after Render marks the service Live:

```bash
python backend/smoke_test_live.py <RENDER_URL> <VERCEL_URL>
```

Example:

```bash
python backend/smoke_test_live.py https://echogrid-api.onrender.com https://echogrid.vercel.app
```

Expected outcome:
- All 7 live checks (`GET /`, `HEAD /health`, live Firebase + Groq `/health`, CORS preflight, `/api/sim/reset`, 13:00 daytime `/api/sim/tick`, `KUNDA_THEFT -> CLEAR`, and `bill-scan` + `voice-command`) report **PASS**.
- The script finishes with a final `POST /api/sim/reset` so Firebase RTDB is left clean at `06:00` for judges.

---

## 5. Render Free-Tier Cold-Start Note

Render's free tier spins down idle web services after ~15 minutes of inactivity, causing the first request to take 30–50 seconds.

- **2 minutes before recording your demo video** and **2 minutes before Sunday live judging**, warm up the backend by opening `https://<your-service>.onrender.com/health` in a browser or running:
  ```bash
  curl -I https://<your-service>.onrender.com/health
  ```
- Confirm HTTP `200` before starting the demo so every UI click responds immediately.
