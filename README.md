# RoadGuard-AI

RoadGuard-AI is a smart traffic enforcement command console for Bengaluru corridors (Silk Board Junction and MG Road). It combines a live camera monitor, multi-frame image and video violation scanning across 14 road rules, an editable detected vehicles log with e-challan dossier export, corridor analytics, and AI-generated shift enforcement briefings.

## Features

- **Live Corridor Monitor:** View Silk Board and MG Road feeds with interactive bounding boxes, confidence threshold control, OCR plate inspector, one-click citation dispatch/dismissal, and live frame scanning.
- **Video & Image Scanner:** Upload single photos, batch images (up to 5 at a time), or MP4/WebM/MOV videos. Videos automatically extract 3 key frames (20% / 50% / 80%) and scan each frame with a selectable filmstrip, click-to-highlight bounding boxes, and a confidence filter.
- **14 Traffic Violation Rules Detected:**
  - *Safety:* No Helmet, Triple Riding, No Seatbelt
  - *Lane & Signal:* Wrong Lane, Signal Jump, Wrong Side Driving
  - *Speed & Driving:* Overspeeding, Phone While Driving, Reckless Driving
  - *Parking & Zone:* Illegal Parking, Zebra Crossing Stop
  - *Vehicle & Plate:* Tinted Glass, No Number Plate, Overloaded Vehicle
- **Detected Vehicles Log:** Real cropped vehicle thumbnails per violation, search & rule filters, quick tabs (All / Pending / Repeat Offenders / Watchlist / High Severity), bulk issue/dismiss actions, inline OCR plate editing, watchlist flagging, CSV/JSON export, and downloadable PNG E-Challan Evidence Cards.
- **Violation Analytics & Shift Briefing:** Category trend charts (7-day / 30-day), category mix donut chart, 14-rule breakdown table, Silk Board vs. MG Road load comparison, repeat-offender leaderboard, and a live shift enforcement briefing powered by `/api/enforcement-briefing`.
- **System Settings:** Toggle any of the 14 violation rules, adjust detection/NMS thresholds, configure OCR region and capture options, and persist preferences in `localStorage`.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Backend:** Express, Node.js, TypeScript (`tsx`)
- **AI Vision & Briefing:** `@google/genai` (server-side only via `/api/scan-media` and `/api/enforcement-briefing`)
- **Media Processing:** Client-side HTML5 `<canvas>` and `<video>` for real bounding-box cropping, video key-frame extraction, and PNG e-challan evidence card generation

## Project Structure

```text
├── server.ts                  # Express server, CORS, /api/health, /api/scan-media, /api/enforcement-briefing
├── vercel.json                # Vercel SPA deployment configuration
├── render.yaml                # Render Blueprint configuration for backend deployment
├── .env.example               # Environment variable template
├── index.html
├── vite.config.ts
└── src/
    ├── App.tsx                # App shell, localStorage state, watchlist & routing
    ├── types.ts               # Shared TypeScript interfaces and violation enums
    ├── data/seed.ts           # All 14 violation definitions, presets, and initial records
    ├── utils/
    │   ├── api.ts             # API base URL helper (VITE_API_BASE_URL)
    │   └── evidenceExport.ts  # Video frame extraction & PNG evidence card export
    └── components/
        ├── LandingPage.tsx
        ├── DashboardShell.tsx
        ├── LiveMonitorView.tsx
        ├── MediaScannerView.tsx
        ├── VehiclesLogView.tsx
        ├── AnalyticsView.tsx
        ├── SettingsView.tsx
        ├── ScanModal.tsx
        ├── CroppedImage.tsx
        └── BrandMark.tsx
```

## Environment Variables

Copy `.env.example` to `.env` for local development and configure the following variables on your hosting platforms:

| Variable | Where to Set | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Local `.env` / Render | Server-side Gemini API key used by `/api/scan-media` and `/api/enforcement-briefing` (never expose in the browser). |
| `VITE_API_BASE_URL` | Vercel | Full URL of your deployed Render backend (e.g. `https://roadguard-ai-backend.onrender.com`). Leave empty when running frontend and backend on the same origin. |
| `ALLOWED_ORIGINS` | Render | Comma-separated list of allowed frontend origins (e.g. `https://your-app.vercel.app`). |

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create a `.env` file from `.env.example` and add your `GEMINI_API_KEY`.
3. Start the full-stack dev server (runs Express + Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`.

### Useful Scripts

- `npm run dev` — Start development server (`tsx server.ts`)
- `npm run build` — Build frontend bundle into `dist/`
- `npm run lint` — Type-check with TypeScript (`tsc --noEmit`)

## Deployment (Render Backend + Vercel Frontend)

### 1. Deploy Backend on Render
1. Connect your GitHub repository in Render and create a **Web Service** (or select **Blueprint** to use `render.yaml`).
2. Configure:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npx tsx server.ts`
   - **Health Check Path:** `/api/health`
3. Add environment variables:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=<your-api-key>`
   - `ALLOWED_ORIGINS=<your-vercel-url>` (update after deploying Vercel)
4. Deploy and copy your Render service URL.

### 2. Deploy Frontend on Vercel
1. Import the same GitHub repository in Vercel.
2. Configure:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add environment variable:
   - `VITE_API_BASE_URL=<your-render-url>` (no trailing slash)
4. Deploy and copy your Vercel URL.

### 3. Connect Frontend & Backend
Update `ALLOWED_ORIGINS` in Render to match your exact Vercel URL (comma-separated if using custom domains) and redeploy.

## API Endpoints

- `GET /api/health` — Returns `{ status: "ok", apiKeyConfigured: boolean }`
- `POST /api/scan-media` — Accepts `{ imageBase64, mimeType, cameraLabel, enabledViolations }` and returns structured violation detections with bounding boxes
- `POST /api/enforcement-briefing` — Accepts current corridor stats and repeat-offender summary and returns a structured shift briefing with hotspot actions
