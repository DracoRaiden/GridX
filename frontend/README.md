# Echo-Grid frontend

The frontend is a Next.js App Router application with TypeScript, Tailwind CSS,
Firebase Realtime Database listeners, and the Echo-Grid demo dashboard. It is
already scaffolded and includes the landing page, dashboard, and voice-agent
page; do not re-run `create-next-app` over this directory.

## Run locally

From this directory:

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Without Firebase values,
the dashboard uses baseline demo telemetry. Without the backend, API actions
show an error notification but the pages remain usable.

## Dashboard workspaces

- The landing page offers instant Society Admin and Resident entry. The admin
  opens the Sector C neighborhood map; the resident opens House 14-A.
- The dashboard sidebar switches among Microgrid Overview, Society Nodes &
  Devices, Agent Ops & O&M, Bill Audit & Urdu AI, Day Simulation, and Help &
  Walkthrough without unmounting Firebase listeners.
- The Resident role opens a household-focused panel and hides society-wide
  node and grid-operations controls. The Society Admin role can inspect shared
  nodes and grid health.
- The neighborhood map only lists nodes considered online (live Firebase
  contract nodes while connected, plus explicitly simulated peer nodes). The
  operator directory retains last-available contract readings during a
  disconnect; its daily energy figures are labeled projections, not meter
  totals.
- Day Simulation is a local, editable 48-step (24-hour) illustration. Enter
  system size and daily production/consumption, use sample values, or import a
  bill estimate. It shows a transaction ledger and compares the modeled outcome
  with the normal net-metering baseline using the rates in the UI. Estimated
  neighborhood availability and daily profiles are assumptions, not live
  telemetry or guaranteed savings. Negative modeled outcomes fall back to the
  baseline display; this frontend does not send an operations alert.
- Help & Walkthrough explains each dashboard panel and the resident/operator
  distinction in plain language. The text voice box answers common demo-help
  questions locally; commands and audio still require the API.
- The overview supports light/dark themes, house/neighborhood zoom, and
  inspect-and-zoom from the node directory. House 14-A, Plaza Shop 4-B, and
  Jamia Masjid are live contract nodes. The three additional houses are
  clearly labeled neighbor-demo data derived from simulation time and solar
  telemetry, not additional Firebase records.
- The inline solar-house illustration transitions between dawn, day, dusk,
  and night using `grid.sim_time`; the landing scene cycles lighting and also
  has manual Day / Sunset / Night previews.

## Connect Firebase Realtime Database

1. In the [Firebase Console](https://console.firebase.google.com/), create or
   select a Firebase project.
2. Register a Web App in Project settings and copy its web configuration values
   into `frontend/.env.local`, matching the names in `.env.example`.
3. In **Build → Realtime Database**, create a database and copy its database URL
   (for example `https://<project>-default-rtdb.firebaseio.com`, or the regional
   URL shown by Firebase) into `NEXT_PUBLIC_FIREBASE_DATABASE_URL`.
4. Save `.env.local` and restart `npm run dev`. Next.js only reads environment
   variables at startup/build time.

The browser uses the Firebase web config only to subscribe to telemetry. Do not
put a Firebase Admin service-account key in any `NEXT_PUBLIC_*` variable or in
this frontend directory.

For a local demo with the current unauthenticated browser listener, RTDB rules
must permit reads for the required paths. Keep writes disabled for clients; the
backend uses the Admin SDK to write:

```json
{
  "rules": {
    ".read": true,
    ".write": false
  }
}
```

These rules make demo data publicly readable. Use authenticated, least-privilege
rules before storing private or production data.

## Connect the FastAPI backend

Start the backend on `http://localhost:8000` and leave
`NEXT_PUBLIC_API_URL=http://localhost:8000` in `.env.local`. The backend must
allow the frontend origin; its default `ALLOWED_ORIGINS` includes
`http://localhost:3000`.

For live RTDB writes, configure the backend separately with:

- `FIREBASE_DATABASE_URL`: the same RTDB URL used by the frontend.
- `FIREBASE_SERVICE_ACCOUNT_PATH`: path to a downloaded service-account JSON
  file, or `FIREBASE_SERVICE_ACCOUNT_JSON`: its JSON content (base64 is also
  supported).

Keep the service-account file outside source control and never commit it. The
backend falls back to in-memory state when Admin credentials are absent, so the
browser will not receive live updates in that mode.

## Current API integration notes

The frontend calls the health, simulation reset/tick/scenario, bill-scan, and
voice-command endpoints. In the current backend, the bill-scan and
voice-command routes return demo/stub responses rather than invoking a real VLM
or speech/agent provider. Those backend integrations and their API credentials
must be configured server-side before those features are production-ready.

## Walk through the interactive demo

1. Open **Day Simulation Demo** from the dashboard sidebar or the landing page.
2. Keep the sample household values or edit system size, daily solar
   production, and daily consumption. Bill import derives daily estimates from
   the bill's monthly totals divided by 30; check the resulting values.
3. Select **Run day simulation**. The timeline advances through 48 half-hour
   steps; pause, resume, or reset at any time.
4. Review the simulated trade ledger and, after all steps finish, compare the
   baseline with the modeled trade outcome and its stated fee split.
5. Use **Help & Walkthrough** for a plain-language description of each panel,
   pricing assumptions, role access, and demo limitations.

The day simulation is isolated from live simulation reset/tick controls and
does not write to Firebase or execute actual energy trades. A real negative-
outcome escalation, verified meter-based accounting, or physical grid control
requires backend and operations integrations that are not part of this demo.
