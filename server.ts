import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

let cachedApiKey = '';
let cachedClient: GoogleGenAI | null = null;

function resolveGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.API_KEY?.trim() ||
    process.env.api_key?.trim() ||
    ''
  );
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

const ALL_VIOLATION_TYPES = [
  'No Helmet',
  'Triple Riding',
  'No Seatbelt',
  'Wrong Lane',
  'Signal Jump',
  'Wrong Side Driving',
  'Overspeeding',
  'Phone While Driving',
  'Reckless Driving',
  'Illegal Parking',
  'Zebra Crossing Stop',
  'Tinted Glass',
  'No Number Plate',
  'Overloaded Vehicle',
  'Modified Silencer / Exhaust',
  'High Beam Glare',
  'Tailgating',
  'Footpath Riding',
  'One-Way Entry',
  'Illegal U-Turn',
  'Emergency Lane Blocking',
  'Uncovered Hazardous Load',
  'Child Front-Seat / Lap',
  'Sunroof Standing',
] as const;

type ViolationType = (typeof ALL_VIOLATION_TYPES)[number];

interface BoxCoords {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface DetectionResult {
  plate: string;
  vehicleClass: string;
  violationType: ViolationType;
  confidence: number;
  notes: string;
  box: BoxCoords;
  verified?: boolean;
  verifierNote?: string;
  ensembleScore?: number;
}

function computeIoU(a: BoxCoords, b: BoxCoords): number {
  const x1 = Math.max(a.left, b.left);
  const y1 = Math.max(a.top, b.top);
  const x2 = Math.min(a.left + a.width, b.left + b.width);
  const y2 = Math.min(a.top + a.height, b.top + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const inter = interW * interH;
  if (inter <= 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function applyClassAwareNms(detections: DetectionResult[], iouThreshold = 0.55): DetectionResult[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: DetectionResult[] = [];
  for (const cand of sorted) {
    const duplicate = kept.some(
      (existing) =>
        existing.violationType === cand.violationType &&
        computeIoU(existing.box, cand.box) >= iouThreshold,
    );
    if (!duplicate) {
      kept.push(cand);
    }
  }
  return kept;
}

const VALID_SET = new Set<string>(ALL_VIOLATION_TYPES);

const app = express();
app.use(express.json({ limit: '15mb' }));

app.use((err: { type?: string; status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ error: 'Uploaded image is too large. Please try a smaller photo.' });
    return;
  }
  if (err instanceof SyntaxError && err.status === 400) {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  next(err);
});

const configuredOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

function isOriginAllowed(origin: string, hostHeader?: string): boolean {
  const normalized = origin.replace(/\/+$/, '');
  if (configuredOrigins.includes('*') || configuredOrigins.includes(normalized)) {
    return true;
  }
  try {
    const parsed = new URL(normalized);
    if (hostHeader && parsed.host === hostHeader) {
      return true;
    }
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      (!isProduction && parsed.hostname.endsWith('.run.app'))
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const forwardedHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'];
    const hostHeader = (forwardedHost || req.headers.host || '').split(',')[0].trim();
    const allowAll = configuredOrigins.includes('*');
    if (isOriginAllowed(origin, hostHeader)) {
      res.setHeader('Access-Control-Allow-Origin', allowAll ? '*' : origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    apiKeyConfigured: Boolean(resolveGeminiApiKey()),
    totalRules: ALL_VIOLATION_TYPES.length,
  });
});

app.get('/api/pipeline', (_req, res) => {
  res.json({
    totalRules: ALL_VIOLATION_TYPES.length,
    stages: [
      { id: 'cv-quality', name: 'Browser CV Pre-Pass (Sobel Sharpness & Glare)' },
      { id: 'detector', name: 'gemini-3.5-flash-lite (box_2d 0–1000, high thinking)' },
      { id: 'nms', name: 'Class-Aware IoU Non-Maximum Suppression' },
      { id: 'verifier', name: 'Independent 2nd-Pass Magistrate Verifier (Ensemble Mode)' },
    ],
    trainingScript: 'ml/train_roadguard_ensemble.py',
  });
});

app.post('/api/scan-media', async (req, res) => {
  try {
    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      cameraLabel?: unknown;
      enabledViolations?: unknown;
      ensembleMode?: unknown;
      cvMetrics?: unknown;
    };

    if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'Missing imageBase64 payload.' });
      return;
    }

    const mimeType =
      typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
        ? body.mimeType
        : 'image/jpeg';

    const rawBase64 = body.imageBase64.includes(',')
      ? body.imageBase64.split(',')[1]
      : body.imageBase64;

    if (!resolveGeminiApiKey()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to run live violation scanning.',
      });
      return;
    }

    const requestedRules = Array.isArray(body.enabledViolations)
      ? body.enabledViolations.filter(
          (item): item is ViolationType => typeof item === 'string' && VALID_SET.has(item),
        )
      : [...ALL_VIOLATION_TYPES];

    const activeRules: ViolationType[] =
      requestedRules.length > 0 ? requestedRules : [...ALL_VIOLATION_TYPES];

    const cameraLabel =
      typeof body.cameraLabel === 'string' && body.cameraLabel.trim()
        ? body.cameraLabel.trim().slice(0, 80)
        : 'Uploaded Frame';

    const accuracyMode: 'strict' | 'verified' | 'fast' =
      body.ensembleMode === 'strict'
        ? 'strict'
        : body.ensembleMode === 'fast'
          ? 'fast'
          : 'verified';
    const ensembleVerified = accuracyMode !== 'fast';
    const isStrictMode = accuracyMode === 'strict';
    const cvContext =
      body.cvMetrics && typeof body.cvMetrics === 'object'
        ? JSON.stringify(body.cvMetrics).slice(0, 240)
        : '';

    const startedAt = Date.now();
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      generation_config: {
        thinking_level: 'high',
      },
      system_instruction: `You are RoadGuard-AI, a high-precision automated traffic violation detection and ANPR engine covering all 24 road enforcement rules (including 10 rare research rules):
- No Helmet: two-wheeler rider or pillion visibly without a helmet
- Triple Riding: 3 or more people on a single two-wheeler
- No Seatbelt: car driver/front passenger clearly without a seatbelt
- Wrong Lane: vehicle clearly straddling/crossing solid lane markings or in the wrong turn lane
- Signal Jump: vehicle crossing stop line against a visibly red traffic signal
- Wrong Side Driving: vehicle traveling clearly opposite to lane traffic flow
- Overspeeding: clear visual motion blur indicating excessive speed
- Phone While Driving: driver visibly holding or looking at a mobile phone
- Reckless Driving: dangerous weaving, tailgating, or stunt riding
- Illegal Parking: vehicle parked in a no-parking zone, footpath, or bus bay
- Zebra Crossing Stop: vehicle stopped directly on top of pedestrian zebra crossing stripes
- Tinted Glass: heavily darkened aftermarket window film preventing interior visibility
- No Number Plate: ONLY if the vehicle's plate mount is clearly visible AND empty/missing/deliberately removed (NEVER emit this if a license plate is visible or readable, even partially!)
- Overloaded Vehicle: excessive cargo or passengers overflowing a vehicle
- Modified Silencer / Exhaust: visible aftermarket loud straight-pipe/custom exhaust or missing muffler baffle
- High Beam Glare: blinding un-dipped high-beam headlamps or illegal auxiliary roof/bumper LED light bars
- Tailgating: dangerously close bumper-to-bumper following distance behind another vehicle
- Footpath Riding: two-wheeler visibly driving on a raised pedestrian sidewalk or footpath
- One-Way Entry: vehicle clearly entering past a visible No-Entry or One-Way sign
- Illegal U-Turn: vehicle turning back across a prohibited median break or No-U-Turn zone
- Emergency Lane Blocking: vehicle obstructing an ambulance, fire engine, or clearly marked emergency lane
- Uncovered Hazardous Load: truck/auto carrying open sand, rubble, scrap, gas cylinders, or loose debris without tarp/restraint
- Child Front-Seat / Lap: unrestrained child visibly seated on the driver's lap or front passenger seat
- Sunroof Standing: person visibly standing through an open car sunroof or leaning out a moving window

Precision rules:
1. Only emit violation types from this enabled list: ${activeRules.join(', ')}.
2. Emit ONLY violations you can visually confirm in the image — zero guessing on curbs, sidewalks, sky, or empty road.
3. For Triple Riding, you MUST visibly count 3 or more distinct people/heads on the SAME motorcycle. NEVER flag 2 riders as Triple Riding.
4. For No Number Plate, ONLY emit it in a close-up where the plate mount is unmistakably empty. NEVER flag distant/small/blurry plates as No Number Plate — return plate "UNREADABLE" instead.
5. On wide-angle overhead traffic photos, do NOT guess No Seatbelt, Phone While Driving, Tinted Glass, Overspeeding, Reckless Driving, or Wrong Side Driving unless the violation is unmistakably visible against lane markings/cabin glass.
6. If a single vehicle commits multiple violations (for example, 3 riders without helmets on one motorcycle), emit a separate detection entry for EACH violation on that same vehicle with its exact full vehicle bounding box.
7. For bounding boxes, use Gemini native box_2d format: [ymin, xmin, ymax, xmax] as integers normalized 0 to 1000 tightly enclosing the FULL vehicle INCLUDING all riders and wheels.
8. Read license plates accurately (keep letters/digits clear). If genuinely unreadable or obscured, return "UNREADABLE".
9. Confidence must be an integer from 65 to 99 reflecting real visual certainty.
10. Return up to 14 distinct violations.`,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: rawBase64,
        },
        {
          type: 'text',
          text: `Carefully inspect this traffic image (${cameraLabel}) for all enabled violations (${activeRules.length} active).${cvContext ? ` Frame CV telemetry: ${cvContext}.` : ''} Double-check every motorcycle, scooter, auto-rickshaw, car, bus, and truck. Return accurate box_2d [ymin, xmin, ymax, xmax] (0-1000), plate OCR, vehicleClass, violationType, integer confidence (65-99), and a concise factual note.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            detections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  plate: { type: 'string' },
                  vehicleClass: { type: 'string' },
                  violationType: {
                    type: 'string',
                    enum: [...activeRules],
                  },
                  confidence: { type: 'integer' },
                  notes: { type: 'string' },
                  box_2d: {
                    type: 'array',
                    items: { type: 'integer' },
                    description: 'Tight bounding box around the full vehicle including riders: [ymin, xmin, ymax, xmax] normalized 0-1000',
                  },
                },
                required: ['plate', 'vehicleClass', 'violationType', 'confidence', 'notes', 'box_2d'],
              },
            },
          },
          required: ['summary', 'detections'],
        },
      },
    });

    const elapsedMs = Date.now() - startedAt;
    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Model returned an empty response.' });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      summary?: string;
      detections?: Array<
        DetectionResult & {
          box_2d?: [number, number, number, number];
        }
      >;
    };

    const allowedSet = new Set<string>(activeRules);
    const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

    const sanitizedDetections = (Array.isArray(parsed.detections) ? parsed.detections : [])
      .slice(0, 12)
      .filter((d) => {
        // Prevent false-positive "No Number Plate" if a readable plate string was returned
        const plateStr = String(d.plate || '').trim().toUpperCase();
        if (
          d.violationType === 'No Number Plate' &&
          plateStr.length >= 4 &&
          plateStr !== 'UNREADABLE' &&
          plateStr !== 'MISSING' &&
          plateStr !== 'NONE'
        ) {
          return false;
        }
        return true;
      })
      .map((d) => {
        let top = 20;
        let left = 20;
        let width = 25;
        let height = 30;

        if (Array.isArray(d.box_2d) && d.box_2d.length === 4) {
          const [ymin, xmin, ymax, xmax] = d.box_2d.map((n) => Number(n) || 0);
          const scale = Math.max(ymin, xmin, ymax, xmax) <= 100 ? 1 : 0.1;
          const t = clamp(ymin * scale, 0, 96);
          const l = clamp(xmin * scale, 0, 96);
          const b = clamp(ymax * scale, t + 4, 100);
          const r = clamp(xmax * scale, l + 4, 100);
          top = Number(t.toFixed(1));
          left = Number(l.toFixed(1));
          width = Number((r - l).toFixed(1));
          height = Number((b - t).toFixed(1));
        } else if (d.box) {
          top = clamp(Number(d.box.top) || 20, 0, 96);
          left = clamp(Number(d.box.left) || 20, 0, 96);
          width = clamp(Number(d.box.width) || 25, 4, 100 - left);
          height = clamp(Number(d.box.height) || 30, 4, 100 - top);
        }

        const rawConf = Number(d.confidence);
        const normalizedConf = Number.isFinite(rawConf)
          ? rawConf > 0 && rawConf <= 1
            ? rawConf * 100
            : rawConf
          : 82;

        return {
          plate: String(d.plate || 'UNREADABLE').toUpperCase().slice(0, 18),
          vehicleClass: String(d.vehicleClass || 'Vehicle').slice(0, 32),
          violationType: allowedSet.has(String(d.violationType))
            ? (d.violationType as ViolationType)
            : activeRules[0],
          confidence: Number(clamp(normalizedConf, 60, 99.9).toFixed(1)),
          notes: String(d.notes || '').slice(0, 160),
          box: { top, left, width, height },
        };
      });

    const riderDetailRules = new Set<ViolationType>([
      'No Helmet',
      'Triple Riding',
      'No Seatbelt',
      'Phone While Driving',
      'Child Front-Seat / Lap',
      'Sunroof Standing',
    ]);

    let preFiltered = sanitizedDetections;
    let suppressedCount = 0;

    if (isStrictMode) {
      preFiltered = sanitizedDetections.filter((d) => {
        const boxArea = d.box.width * d.box.height;
        // Skip tiny distant vehicles where rider heads/cabins lack sufficient pixel detail
        if (riderDetailRules.has(d.violationType) && boxArea < 40) {
          suppressedCount += 1;
          return false;
        }
        // Skip heavily cropped extreme bottom-edge cars where full vehicle/line context is off-frame
        if (d.violationType === 'Zebra Crossing Stop' && d.box.top >= 88 && d.box.height < 12) {
          suppressedCount += 1;
          return false;
        }
        return true;
      });
    }

    let finalDetections: DetectionResult[] = applyClassAwareNms(
      preFiltered,
      isStrictMode ? 0.5 : 0.55,
    );
    let ensemblePasses = 1;
    suppressedCount += Math.max(0, preFiltered.length - finalDetections.length);

    if (ensembleVerified && finalDetections.length > 0) {
      try {
        const candidates = finalDetections.map((d, index) => ({
          index,
          violationType: d.violationType,
          vehicleClass: d.vehicleClass,
          plate: d.plate,
          confidence: d.confidence,
          box_2d: [
            Math.round(d.box.top * 10),
            Math.round(d.box.left * 10),
            Math.round((d.box.top + d.box.height) * 10),
            Math.round((d.box.left + d.box.width) * 10),
          ],
        }));

        const verifierRes = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          generation_config: { thinking_level: isStrictMode ? 'high' : 'low' },
          system_instruction:
            'You are Stage 2 of RoadGuard-AI: an independent, skeptical traffic enforcement magistrate verifying candidate detections proposed by Stage 1. Inspect the image closely and for each candidate index decide: verdict ("Confirmed", "NeedsReview", or "Rejected"), consensusScore (integer 0-99), optional correctedPlate (if the visible plate differs), and a concise 1-sentence reason. STRICTLY REJECT false positives: box on empty curb/road, 2-rider bike flagged as Triple Riding, distant blurry plate flagged as No Number Plate, helmeted rider flagged as No Helmet (watch closely for black/matte/dark helmets that look like hair — if unsure, return NeedsReview or Rejected), normal-direction vehicle flagged as Wrong Side Driving, partially cropped extreme-edge vehicles where the violation cannot be conclusively proven, or unobservable cabin/speed claims (No Seatbelt, Phone While Driving, Overspeeding, Reckless Driving) on distant wide-angle frames. Only return "Confirmed" when the violation is unmistakably visible at clear resolution.',
          input: [
            { type: 'image', mime_type: mimeType, data: rawBase64 },
            {
              type: 'text',
              text: `Verify these Stage 1 candidate detections strictly against the image:\n${JSON.stringify(candidates)}`,
            },
          ],
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                verdicts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      index: { type: 'integer' },
                      verdict: { type: 'string', enum: ['Confirmed', 'NeedsReview', 'Rejected'] },
                      consensusScore: { type: 'integer' },
                      correctedPlate: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: ['index', 'verdict', 'consensusScore', 'reason'],
                  },
                },
              },
              required: ['verdicts'],
            },
          },
        });

        const vText = verifierRes.output_text?.trim();
        if (vText) {
          ensemblePasses = 2;
          const vParsed = JSON.parse(vText) as {
            verdicts?: Array<{
              index: number;
              verdict: 'Confirmed' | 'NeedsReview' | 'Rejected';
              consensusScore: number;
              correctedPlate?: string;
              reason: string;
            }>;
          };
          const vMap = new Map<
            number,
            {
              verdict: 'Confirmed' | 'NeedsReview' | 'Rejected';
              consensusScore: number;
              correctedPlate?: string;
              reason: string;
            }
          >();
          for (const item of vParsed.verdicts ?? []) {
            vMap.set(Number(item.index), item);
          }

          const verifiedList: DetectionResult[] = [];
          finalDetections.forEach((det, idx) => {
            const v = vMap.get(idx);
            if (!v) {
              if (isStrictMode) {
                suppressedCount += 1;
                return;
              }
              verifiedList.push({ ...det, verified: false, ensembleScore: det.confidence });
              return;
            }
            if (v.verdict === 'Rejected') {
              suppressedCount += 1;
              return;
            }
            const consensus = clamp(Number(v.consensusScore) || 75, 40, 99);
            const blend = Math.round((det.confidence + consensus) / 2);
            if (isStrictMode && (v.verdict !== 'Confirmed' || consensus < 85 || blend < 85)) {
              suppressedCount += 1;
              return;
            }
            const corrected =
              v.correctedPlate && v.correctedPlate.trim().length >= 4
                ? v.correctedPlate.trim().toUpperCase().slice(0, 18)
                : det.plate;
            verifiedList.push({
              ...det,
              plate: corrected,
              confidence: Number(clamp(blend, 60, 99.9).toFixed(1)),
              ensembleScore: Number(clamp(consensus, 40, 99.9).toFixed(1)),
              verified: v.verdict === 'Confirmed',
              verifierNote: String(v.reason || '').slice(0, 160),
            });
          });
          finalDetections = verifiedList;
        }
      } catch (verifyErr) {
        console.warn(
          '[scan-media] stage-2 verification skipped:',
          verifyErr instanceof Error ? verifyErr.message : 'unknown',
        );
      }
    }

    const totalElapsedMs = Date.now() - startedAt;
    res.json({
      summary: String(parsed.summary || 'Analysis complete.').slice(0, 280),
      inferenceMs: totalElapsedMs,
      rulesChecked: activeRules.length,
      accuracyMode,
      ensemblePasses,
      suppressedCount,
      detections: finalDetections,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server error while scanning media.';
    const lower = message.toLowerCase();
    if (
      lower.includes('permission_denied') ||
      lower.includes('api_key_invalid') ||
      lower.includes('api key not valid') ||
      lower.includes('unauthenticated') ||
      lower.includes('401') ||
      lower.includes('403')
    ) {
      res.status(403).json({
        error: 'Gemini API key error. Please check your GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    if (lower.includes('resource_exhausted') || lower.includes('429')) {
      res.status(429).json({
        error: 'Rate limit or quota reached for Gemini API. Try again shortly.',
      });
      return;
    }
    console.error('[scan-media] error:', message);
    res.status(500).json({ error: message });
  }
});

app.post('/api/enforcement-briefing', async (req, res) => {
  try {
    if (!resolveGeminiApiKey()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to generate live enforcement briefings.',
      });
      return;
    }

    const body = req.body as {
      totalViolations?: unknown;
      pendingCount?: unknown;
      totalFineValue?: unknown;
      repeatOffenders?: unknown;
      byType?: unknown;
      byJunction?: unknown;
    };

    const startedAt = Date.now();
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      generation_config: {
        thinking_level: 'minimal',
      },
      system_instruction:
        'You are a senior Bengaluru traffic enforcement operations analyst for RoadGuard-AI. Generate a concise, factual, action-oriented shift briefing from the provided corridor violation telemetry. Focus strictly on patrol deployment, signal timing adjustments, repeat-offender interception, and e-challan clearance.',
      input: JSON.stringify({
        totalViolations: Number(body.totalViolations) || 0,
        pendingCount: Number(body.pendingCount) || 0,
        totalFineValueINR: Number(body.totalFineValue) || 0,
        repeatOffenders: Array.isArray(body.repeatOffenders) ? body.repeatOffenders.slice(0, 10) : [],
        byType: body.byType && typeof body.byType === 'object' ? body.byType : {},
        byJunction: body.byJunction && typeof body.byJunction === 'object' ? body.byJunction : {},
      }),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            riskLevel: {
              type: 'string',
              enum: ['Moderate', 'Elevated', 'High', 'Critical'],
            },
            summary: { type: 'string' },
            hotspots: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  corridor: { type: 'string' },
                  focusRule: { type: 'string' },
                  recommendation: { type: 'string' },
                },
                required: ['corridor', 'focusRule', 'recommendation'],
              },
            },
            priorityActions: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['headline', 'riskLevel', 'summary', 'hotspots', 'priorityActions'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'Model returned an empty briefing.' });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      headline?: string;
      riskLevel?: string;
      summary?: string;
      hotspots?: Array<{ corridor: string; focusRule: string; recommendation: string }>;
      priorityActions?: string[];
    };

    const allowedRisk = new Set(['Moderate', 'Elevated', 'High', 'Critical']);
    res.json({
      headline: String(parsed.headline || 'Shift Enforcement Briefing').slice(0, 200),
      riskLevel: allowedRisk.has(String(parsed.riskLevel)) ? parsed.riskLevel : 'Elevated',
      summary: String(parsed.summary || '').slice(0, 800),
      hotspots: (Array.isArray(parsed.hotspots) ? parsed.hotspots : []).slice(0, 4).map((h) => ({
        corridor: String(h.corridor || '').slice(0, 120),
        focusRule: String(h.focusRule || '').slice(0, 120),
        recommendation: String(h.recommendation || '').slice(0, 400),
      })),
      priorityActions: (Array.isArray(parsed.priorityActions) ? parsed.priorityActions : [])
        .slice(0, 4)
        .map((a) => String(a).slice(0, 400)),
      inferenceMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate enforcement briefing.';
    const lower = message.toLowerCase();
    if (
      lower.includes('permission_denied') ||
      lower.includes('api_key_invalid') ||
      lower.includes('api key not valid') ||
      lower.includes('unauthenticated') ||
      lower.includes('401') ||
      lower.includes('403')
    ) {
      res.status(403).json({
        error: 'Gemini API key error. Please check your key in Settings > Secrets.',
      });
      return;
    }
    if (lower.includes('resource_exhausted') || lower.includes('429')) {
      res.status(429).json({
        error: 'Rate limit or quota reached for Gemini API. Try again shortly.',
      });
      return;
    }
    console.error('[enforcement-briefing] error:', message);
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RoadGuard-AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
