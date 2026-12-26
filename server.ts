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
] as const;

type ViolationType = (typeof ALL_VIOLATION_TYPES)[number];

interface DetectionResult {
  plate: string;
  vehicleClass: string;
  violationType: ViolationType;
  confidence: number;
  notes: string;
  box: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
}

const VALID_SET = new Set<string>(ALL_VIOLATION_TYPES);

const app = express();
app.use(express.json({ limit: '15mb' }));

const configuredOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const normalized = origin.replace(/\/+$/, '');
    const allowAll = configuredOrigins.includes('*');
    const isAllowed = allowAll || configuredOrigins.includes(normalized);
    if (isAllowed) {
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
  });
});

app.post('/api/scan-media', async (req, res) => {
  try {
    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      cameraLabel?: unknown;
      enabledViolations?: unknown;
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

    const startedAt = Date.now();
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      generation_config: {
        thinking_level: 'minimal',
      },
      system_instruction: `You are RoadGuard-AI, an automated traffic violation detection and ANPR engine covering all 14 road enforcement rules:
- No Helmet: two-wheeler rider or pillion without a helmet
- Triple Riding: 3+ people on a single two-wheeler
- No Seatbelt: car driver/front passenger visibly without a seatbelt
- Wrong Lane: vehicle straddling or crossing solid lane lines / wrong turn lane
- Signal Jump: vehicle crossing stop bar against red signal
- Wrong Side Driving: vehicle traveling opposite to lane flow
- Overspeeding: visual indicators of high-speed movement or blur
- Phone While Driving: driver holding/using a phone
- Reckless Driving: dangerous weaving, tailgating, or stunt riding
- Illegal Parking: vehicle parked in no-parking zone, footpath, or bus bay
- Zebra Crossing Stop: vehicle halted on top of pedestrian zebra crossing
- Tinted Glass: heavily darkened aftermarket window film
- No Number Plate: missing, blank, or obscured registration plate
- Overloaded Vehicle: excessive cargo or passengers on a vehicle

Only emit violation types from this enabled list: ${activeRules.join(', ')}.
Identify up to 12 visible violations or strong candidate vehicles. If a license plate is unreadable, return "UNREADABLE". Return bounding boxes as percentages (top 4-76, left 4-76, width 10-35, height 12-38) from top-left of the image.`,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: rawBase64,
        },
        {
          type: 'text',
          text: `Inspect this traffic camera image (${cameraLabel}). Check carefully for every enabled violation rule (${activeRules.length} active) and return each detection with bounding box coordinates, confidence (60-99), vehicleClass, violationType, plate string, and a brief factual note.`,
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
                  confidence: { type: 'number' },
                  notes: { type: 'string' },
                  box: {
                    type: 'object',
                    properties: {
                      top: { type: 'number' },
                      left: { type: 'number' },
                      width: { type: 'number' },
                      height: { type: 'number' },
                    },
                    required: ['top', 'left', 'width', 'height'],
                  },
                },
                required: ['plate', 'vehicleClass', 'violationType', 'confidence', 'notes', 'box'],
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
      detections?: DetectionResult[];
    };

    const allowedSet = new Set<string>(activeRules);
    const sanitizedDetections = (Array.isArray(parsed.detections) ? parsed.detections : [])
      .slice(0, 12)
      .map((d) => ({
        plate: String(d.plate || 'UNREADABLE').toUpperCase().slice(0, 18),
        vehicleClass: String(d.vehicleClass || 'Two-Wheeler').slice(0, 32),
        violationType: allowedSet.has(String(d.violationType))
          ? (d.violationType as ViolationType)
          : activeRules[0],
        confidence: Math.max(60, Math.min(99.9, Number(d.confidence) || 88.0)),
        notes: String(d.notes || '').slice(0, 140),
        box: {
          top: Math.max(4, Math.min(76, Number(d.box?.top) || 35)),
          left: Math.max(4, Math.min(76, Number(d.box?.left) || 30)),
          width: Math.max(10, Math.min(35, Number(d.box?.width) || 16)),
          height: Math.max(12, Math.min(38, Number(d.box?.height) || 22)),
        },
      }));

    res.json({
      summary: String(parsed.summary || 'Analysis complete.').slice(0, 240),
      inferenceMs: elapsedMs,
      rulesChecked: activeRules.length,
      detections: sanitizedDetections,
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
