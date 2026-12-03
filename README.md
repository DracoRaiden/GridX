# ⚡ Echo-Grid — Private Society Agentic P2P Energy Trading Platform

**Echo-Grid** is a cloud-native Digital Twin and agentic AI microgrid layer for Pakistani private housing societies. Autonomous Prosumer, Consumer, and Grid-Guardian agents negotiate peer-to-peer solar trades in real time, enforce transformer thermal limits, detect unmetered *kunda* power theft, and route surplus charity power to the local Masjid.

---

## 2026 Private Society Unit Economics

- **Grid Peak Tariff:** `65.0` PKR/kWh
- **Net-Billing Solar Export Rate:** `11.0` PKR/kWh
- **P2P Clearing Price:** `40.0` PKR/kWh (`30.5` Seller Net + `8.0` Society Transit Fee + `1.5` Echo-Grid Platform Fee)
- **Society Transformer Thermal Cap:** `80.0%`

---

## Monorepo Structure

```text
GridX/
├── CONTRACT.md          # Single source of truth (unit economics, RTDB schema, FastAPI contract)
├── backend/             # Developer A — FastAPI + Gemini + Firebase Admin (Cloud Run ready)
│   ├── main.py
│   ├── schemas.py
│   ├── orchestrator.py
│   ├── agents.py
│   ├── firebase_manager.py
│   ├── generate_data.py
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
└── frontend/            # Developer B — Next.js App Router + Tailwind + Firebase Web SDK
    ├── src/
    │   ├── app/
    │   ├── lib/
    │   └── types/
    └── .env.example
```

---

## Local Setup & Run

### 1. Backend (FastAPI on port `8000`)

```bash
cd backend
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Fill in GEMINI_API_KEY and Firebase credentials
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Health check: `GET http://localhost:8000/health`

### 2. Frontend (Next.js on port `3000`)

```bash
cd frontend
npm install
cp .env.example .env.local   # Fill in NEXT_PUBLIC_FIREBASE_* and NEXT_PUBLIC_API_URL
npm run dev
```

Open `http://localhost:3000` (and `/dashboard` for the live society monitor).

---

## Parallel Branching Workflow

- **Developer A (`backend/`):** develops on `feat/backend`.
- **Developer B (`frontend/`):** develops on `feat/frontend`.
- Any schema, endpoint, or unit-economics change MUST be updated in [CONTRACT.md](./CONTRACT.md) first before modifying the other folder.
