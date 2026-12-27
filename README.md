# RoadGuard-AI

**Smart Traffic Violation Detection & Enforcement Command Console**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-traffic--violations--detection.vercel.app-6366f1?style=for-the-badge)](https://traffic-violations-detection.vercel.app)
[![React](https://img.shields.io/badge/React-19-20232a?style=for-the-badge&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-SPA-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev)
[![Express](https://img.shields.io/badge/Express-API-000000?style=for-the-badge&logo=express)](https://expressjs.com)

> **Live Demo:** [https://traffic-violations-detection.vercel.app](https://traffic-violations-detection.vercel.app)

![RoadGuard-AI Smart Intersection Overview](./src/assets/images/hero_3d_intersection_1798210404068.jpg)

RoadGuard-AI is a full-stack traffic enforcement console built for Bengaluru corridors (Silk Board Junction and MG Road). It inspects uploaded photos, mobile camera captures, and traffic videos across **24 violation rules** (14 core + 10 rare violations) using a **multi-stage verification pipeline**, real client-side computer-vision frame diagnostics, bounding-box cropping, watchlist tracking, e-challan evidence cards, and corridor analytics. It also includes a standalone **PyTorch / Ultralytics GPU training kit** (`ml/`) for training custom YOLOv8 and RT-DETR detectors on all 24 classes.

---

## Visual Previews & Sample Corridor Feeds

| Smart Intersection Hero | Multi-Stage Pipeline Stack |
| :---: | :---: |
| ![Smart Intersection Hero](./src/assets/images/hero_3d_intersection_1798210404068.jpg) | ![Pipeline Architecture Stack](./src/assets/images/architecture_3d_stack_1798210405929.jpg) |

| Silk Board Junction Sample Feed | MG Road Sample Feed |
| :---: | :---: |
| ![Silk Board Junction Feed](./src/assets/images/traffic_feed_silkboard_1798210405591.jpg) | ![MG Road Feed](./src/assets/images/traffic_feed_mgroad_1798210405427.jpg) |

*Tip: You can add browser captures of your live Live Monitor, Video & Image Scanner, Detected Vehicles Log, and Analytics tabs from the [live demo](https://traffic-violations-detection.vercel.app) in a `docs/screenshots/` folder and link them here.*

---

## Key Features

- **Live Corridor Monitor:** Inspect Silk Board and MG Road feeds with interactive bounding boxes, confidence threshold controls, OCR license plate details, one-click citation dispatch/dismissal, and live frame scanning.
- **Video, Batch & Mobile Camera Scanner:**
  - Drag-and-drop single images, batch images (up to 5 at a time), or MP4/WebM/MOV traffic videos.
  - Built-in mobile **Take Photo** capture and automatic browser-side conversion of AVIF/PNG/WebP/large phone photos to fast JPEG.
  - Automatic 3-frame video extraction (20% / 50% / 80%) with a selectable frame filmstrip, click-to-highlight boxes, and live elapsed timer with cancel support.
- **3-Mode Ensemble Verification Pipeline:**
  - Switch between **Max Accuracy (Strict)** (default), **2-Pass Balanced**, and **Fast Single Pass**.
  - Encodes uploaded images at higher resolution in Strict mode (`1600px @ 0.90` JPEG vs. `1280px @ 0.82`) and computes real HTML5 `<canvas>` frame quality metrics (**Sobel edge sharpness**, **mean luminance**, and **blown-highlight glare %**).
  - Applies programmatic **class-aware IoU Non-Maximum Suppression (NMS)** (`0.50` in Strict mode, `0.55` otherwise), plus strict minimum-resolution and frame-edge crop guards to reject blurry or cut-off guesses.
  - Runs an independent Stage 2 verification pass (`high` thinking in Strict mode) that suppresses false positives, refines readable plates, enforces a `≥ 85%` confirmed consensus gate in Strict mode, and attaches `VERIFIED` / `REVIEW` notes to each detection.
- **24 Traffic Violation Rules:**
  - *Core 14 Rules:* No Helmet, Triple Riding, No Seatbelt, Wrong Lane, Signal Jump, Wrong Side Driving, Overspeeding, Phone While Driving, Reckless Driving, Illegal Parking, Zebra Crossing Stop, Tinted Glass, No Number Plate, Overloaded Vehicle.
  - *Rare / Extended 10 Rules:* Modified Silencer / Exhaust, High Beam Glare, Tailgating, Footpath Riding, One-Way Entry, Illegal U-Turn, Emergency Lane Blocking, Uncovered Hazardous Load, Child Front-Seat / Lap, Sunroof Standing.
- **Detected Vehicles Log & E-Challan Export:** Real bounding-box vehicle crops per violation, search & rule filters, quick tabs (All / Pending / Repeat Offenders / Watchlist / High Severity), bulk issue/dismiss, inline OCR plate correction, watchlist flagging, CSV/JSON export, and downloadable PNG E-Challan Evidence Cards.
- **Analytics & Shift Briefing:** 7-day / 30-day category trend charts, category mix donut chart, full 24-rule breakdown table, Silk Board vs. MG Road load comparison, repeat-offender leaderboard, and a live shift enforcement briefing via `POST /api/enforcement-briefing`.
- **System Settings:** Enable or disable any of the 24 violation rules, tune detection/NMS thresholds, configure OCR region and capture options, and persist settings in `localStorage`.
- **Custom GPU Training & Evaluation Kit (`ml/`):** Standalone Ultralytics script (`ml/train_roadguard_ensemble.py`), dataset guide (`ml/DATASET_GUIDE.md`), and zero-dependency evaluator (`ml/evaluate_accuracy.py`) to benchmark real Precision, Recall, F1, and plate-match accuracy across `fast`, `verified`, and `strict` modes on your own labeled images.

---

## Detection Pipeline

```text
Input Image / Video Frame
        │
        ▼
[Stage 0] Client-Side CV Pre-Pass (HTML5 Canvas)
          • JPEG resize/compression (handles AVIF/PNG/WebP/large mobile photos)
          • Sobel edge sharpness, brightness & glare % classification
        │
        ▼
[Stage 1] Vision Detector (Server-Side /api/scan-media via @google/genai)
          • Model: gemini-3.5-flash-lite with native box_2d [ymin, xmin, ymax, xmax] (0–1000)
          • Evaluates all enabled rules (up to 24) + plate OCR + vehicle class
        │
        ▼
[Stage 2] Pre-Filter & Class-Aware IoU NMS (0.50 strict / 0.55 balanced)
          • Deduplicates overlapping same-class detections
          • Strict mode drops tiny low-detail rider boxes and cropped edge cars
        │
        ▼
[Stage 3] Independent 2nd-Pass Verifier (strict / verified)
          • Skeptical magistrate pass (high thinking in strict mode) drops false positives,
            refines plate OCR, blends confidence, and returns VERIFIED / REVIEW notes
          • Strict mode requires verdict = "Confirmed" with consensus & blend ≥ 85%
```

Inspect active pipeline metadata anytime at `GET /api/pipeline`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Backend:** Express, Node.js 22, TypeScript (`tsx`)
- **Vision & Briefing API:** `@google/genai` (server-side only via `/api/scan-media` and `/api/enforcement-briefing`)
- **Client-Side CV & Media:** HTML5 `<canvas>` and `<video>` (JPEG compression, Sobel sharpness/glare metrics, key-frame extraction, bounding-box cropping, PNG e-challan generation)
- **Custom ML Kit (Optional Colab GPU):** Python, Ultralytics (`YOLOv8` / `RT-DETR`), ONNX export, Weighted Boxes Fusion
- **Deployment:** Vercel (frontend SPA) + Render (Express backend API)

---

## Project Structure

```text
├── server.ts                       # Express API, CORS, IoU NMS, /api/health, /api/pipeline,
│                                   # /api/scan-media (2-pass ensemble), /api/enforcement-briefing
├── vercel.json                     # Vercel SPA deployment configuration
├── render.yaml                     # Render Blueprint configuration
├── .env.example                    # Environment variable template
├── ml/
│   ├── evaluate_accuracy.py        # Benchmarks fast / verified / strict Precision, Recall, F1 & OCR
│   ├── train_roadguard_ensemble.py # 24-class YOLOv8 / RT-DETR training & ONNX export script
│   └── DATASET_GUIDE.md            # Public datasets, Colab T4 GPU guide & WBF fusion notes
└── src/
    ├── App.tsx                     # Shell, routing, watchlist & localStorage state
    ├── types.ts                    # Shared TypeScript types (24 rules, CV metrics, verdicts)
    ├── data/seed.ts                # Violation metadata, fines, presets & sample records
    ├── utils/
    │   ├── api.ts                  # Backend base URL helper (VITE_API_BASE_URL)
    │   └── evidenceExport.ts       # CV quality analyzer, video frame extractor, PNG cards
    └── components/
        ├── LandingPage.tsx
        ├── DashboardShell.tsx
        ├── LiveMonitorView.tsx
        ├── MediaScannerView.tsx    # 3-mode accuracy toggle, telemetry & verifier badges
        ├── VehiclesLogView.tsx
        ├── AnalyticsView.tsx
        ├── SettingsView.tsx
        ├── ScanModal.tsx
        ├── CroppedImage.tsx
        └── BrandMark.tsx
```

---

## API Endpoints

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns `{ status, apiKeyConfigured, totalRules }` |
| `GET` | `/api/pipeline` | Returns active 4-stage pipeline metadata and training script reference |
| `POST` | `/api/scan-media` | Accepts `{ imageBase64, mimeType, cameraLabel, enabledViolations, ensembleMode, cvMetrics }` (`strict` / `verified` / `fast`) and returns verified detections, `accuracyMode`, `ensemblePasses`, and `suppressedCount` |
| `POST` | `/api/enforcement-briefing` | Accepts corridor stats & repeat-offender summary and returns a structured shift enforcement briefing |

---

## Environment Variables

| Variable | Where to Set | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Local `.env` / Render | Server-side API key used by `/api/scan-media` and `/api/enforcement-briefing`. Never expose in the browser. |
| `VITE_API_BASE_URL` | Vercel | Full URL of your Render backend (no trailing slash, e.g. `https://your-service.onrender.com`). Leave empty when running on a single origin locally. |
| `ALLOWED_ORIGINS` | Render | Comma-separated allowed frontend origins (e.g. `https://traffic-violations-detection.vercel.app`). |
| `NODE_VERSION` | Render | Set to `22` to match the development runtime. |

---

## Local Development

1. Install dependencies:
   ```bash
   npm install --legacy-peer-deps
   ```
2. Copy `.env.example` to `.env` and add your `GEMINI_API_KEY`.
3. Start the full-stack dev server (Express + Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`.

### Scripts

- `npm run dev` — Start the development server (`tsx server.ts`)
- `npm run build` — Build the production frontend into `dist/`
- `npm run lint` — Type-check with TypeScript (`tsc --noEmit`)

---

## Deployment (Render Backend + Vercel Frontend)

### 1. Backend on Render
- **Node Version:** `NODE_VERSION=22`
- **Build Command:** `npm install --include=dev --legacy-peer-deps && npm run build`
- **Start Command:** `npx tsx server.ts`
- **Health Check Path:** `/api/health`
- **Environment Variables:** `NODE_ENV=production`, `GEMINI_API_KEY`, `ALLOWED_ORIGINS=https://traffic-violations-detection.vercel.app`

### 2. Frontend on Vercel
- **Framework Preset:** Vite
- **Install Command:** `npm install --legacy-peer-deps`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variable:** `VITE_API_BASE_URL=<your-render-backend-url>` (no trailing slash)

---

## License

Built for educational, portfolio, and smart-traffic enforcement research use.
