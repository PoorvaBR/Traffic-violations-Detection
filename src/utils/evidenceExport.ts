import { VIOLATION_META } from '../data/seed';
import { BoundingBox, FrameQualityMetrics, ViolationRecord } from '../types';

export interface ExtractedVideoFrame {
  id: string;
  label: string;
  timestampSec: number;
  dataUrl: string;
}

export async function compressImageToJpeg(
  file: File,
  maxDim = 1280,
  quality = 0.82,
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error(`Could not decode ${file.name}. Try saving it as JPG or PNG.`));
      el.src = objectUrl;
    });

    const longest = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const scale = longest > maxDim ? maxDim / longest : 1;
    const width = Math.max(1, Math.round((img.naturalWidth || 1280) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 720) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare image encoder on this device.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function analyzeFrameQuality(dataUrl: string): Promise<FrameQualityMetrics> {
  const img = await loadImage(dataUrl);
  const sampleW = 160;
  const sampleH = Math.max(
    90,
    Math.round(((img.naturalHeight || 720) / Math.max(1, img.naturalWidth || 1280)) * sampleW),
  );
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      width: img.naturalWidth || 1280,
      height: img.naturalHeight || 720,
      sharpness: 75,
      brightness: 128,
      glarePct: 0,
      condition: 'Clear',
    };
  }

  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
  const gray = new Float32Array(sampleW * sampleH);
  let lumSum = 0;
  let blownPixels = 0;

  for (let i = 0; i < sampleW * sampleH; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = lum;
    lumSum += lum;
    if (lum > 242) blownPixels += 1;
  }

  // Sobel edge gradient energy as a sharpness / motion-blur proxy
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const gx =
        -gray[idx - sampleW - 1] +
        gray[idx - sampleW + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + sampleW - 1] +
        gray[idx + sampleW + 1];
      const gy =
        -gray[idx - sampleW - 1] -
        2 * gray[idx - sampleW] -
        gray[idx - sampleW + 1] +
        gray[idx + sampleW - 1] +
        2 * gray[idx + sampleW] +
        gray[idx + sampleW + 1];
      edgeSum += Math.hypot(gx, gy);
      edgeCount += 1;
    }
  }

  const avgEdge = edgeCount > 0 ? edgeSum / edgeCount : 0;
  const sharpness = Math.max(0, Math.min(100, Math.round((avgEdge / 110) * 100)));
  const brightness = Math.round(lumSum / (sampleW * sampleH));
  const glarePct = Number(((blownPixels / (sampleW * sampleH)) * 100).toFixed(1));

  let condition: FrameQualityMetrics['condition'] = 'Clear';
  if (glarePct >= 14) {
    condition = 'High Glare';
  } else if (brightness < 68) {
    condition = 'Low Light';
  } else if (sharpness < 24) {
    condition = 'Motion Blur';
  }

  return {
    width: img.naturalWidth || 1280,
    height: img.naturalHeight || 720,
    sharpness,
    brightness,
    glarePct,
    condition,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load evidence image.'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawVerificationMatrix(
  ctx: CanvasRenderingContext2D,
  seed: string,
  x: number,
  y: number,
  size: number,
) {
  const cells = 9;
  const cell = size / cells;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, x - 6, y - 6, size + 12, size + 12, 8);
  ctx.fill();

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  ctx.fillStyle = '#13131A';
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isCorner =
        (r < 2 && c < 2) ||
        (r < 2 && c >= cells - 2) ||
        (r >= cells - 2 && c < 2);
      const bit = ((hash >>> ((r * cells + c) % 31)) ^ (r * 7 + c * 13)) & 1;
      if (isCorner || bit === 1) {
        ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell - 0.5), Math.ceil(cell - 0.5));
      }
    }
  }
}

export async function downloadEvidenceCard(
  record: ViolationRecord,
  fallbackFrameUrl: string,
  isWatched: boolean,
): Promise<void> {
  const frameSrc = record.imageUrl || fallbackFrameUrl;
  const img = await loadImage(frameSrc);

  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 760;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');

  // Background
  ctx.fillStyle = '#13131A';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header band
  ctx.fillStyle = '#1B1B22';
  ctx.fillRect(0, 0, canvas.width, 96);
  ctx.strokeStyle = '#31303A';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.lineTo(canvas.width, 96);
  ctx.stroke();

  ctx.fillStyle = '#C3C0FF';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('ROADGUARD-AI', 40, 46);
  ctx.fillStyle = '#C8C4D5';
  ctx.font = '14px monospace';
  ctx.fillText('OFFICIAL E-CHALLAN EVIDENCE DOSSIER · BENGALURU CORRIDOR', 40, 72);

  const challanRef = `RG-${record.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10)}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFB599';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(challanRef, canvas.width - 40, 46);
  ctx.fillStyle = isWatched ? '#FF8B6A' : '#918F9E';
  ctx.font = '13px monospace';
  ctx.fillText(
    isWatched ? 'WATCHLIST FLAGGED · ' + record.status.toUpperCase() : record.status.toUpperCase(),
    canvas.width - 40,
    72,
  );
  ctx.textAlign = 'left';

  // Full annotated evidence frame
  const fx = 40;
  const fy = 128;
  const fw = 760;
  const fh = 428;

  ctx.save();
  drawRoundedRect(ctx, fx, fy, fw, fh, 12);
  ctx.clip();
  ctx.drawImage(img, fx, fy, fw, fh);

  if (record.box) {
    const bx = fx + (record.box.left / 100) * fw;
    const by = fy + (record.box.top / 100) * fh;
    const bw = (record.box.width / 100) * fw;
    const bh = (record.box.height / 100) * fh;
    ctx.strokeStyle = '#FFB599';
    ctx.lineWidth = 4;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = '#FFB599';
    ctx.fillRect(bx, Math.max(fy, by - 26), Math.max(170, record.violationType.length * 10 + 42), 26);
    ctx.fillStyle = '#13131A';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(
      `${record.violationType.toUpperCase()} · ${record.confidence.toFixed(0)}%`,
      bx + 8,
      Math.max(fy + 17, by - 8),
    );
  }
  ctx.restore();

  ctx.strokeStyle = '#464553';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, fx, fy, fw, fh, 12);
  ctx.stroke();

  // Bottom bar under frame
  ctx.fillStyle = '#C8C4D5';
  ctx.font = '13px monospace';
  ctx.fillText(`${record.junctionLabel.toUpperCase()}  |  ${record.timestamp}  |  ${record.frameRef || 'Captured Frame'}`, fx, fy + fh + 30);

  if (record.notes) {
    ctx.fillStyle = '#918F9E';
    ctx.font = '14px sans-serif';
    const noteLine = `Observation: ${record.notes.slice(0, 96)}`;
    ctx.fillText(noteLine, fx, fy + fh + 60);
  }

  // Right evidence sidebar
  const sx = 832;
  const sw = 328;

  ctx.fillStyle = '#1B1B22';
  drawRoundedRect(ctx, sx, fy, sw, 540, 12);
  ctx.fill();
  ctx.strokeStyle = '#31303A';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Cropped vehicle preview
  const cx = sx + 20;
  const cy = fy + 20;
  const cw = sw - 40;
  const ch = 158;
  ctx.save();
  drawRoundedRect(ctx, cx, cy, cw, ch, 8);
  ctx.clip();
  ctx.fillStyle = '#0E0E14';
  ctx.fillRect(cx, cy, cw, ch);

  if (record.box) {
    const b: BoundingBox = record.box;
    const pad = 2;
    const sxPct = Math.max(0, b.left - pad);
    const syPct = Math.max(0, b.top - pad);
    const swPct = Math.min(100 - sxPct, b.width + pad * 2);
    const shPct = Math.min(100 - syPct, b.height + pad * 2);
    ctx.drawImage(
      img,
      (sxPct / 100) * img.naturalWidth,
      (syPct / 100) * img.naturalHeight,
      Math.max(1, (swPct / 100) * img.naturalWidth),
      Math.max(1, (shPct / 100) * img.naturalHeight),
      cx,
      cy,
      cw,
      ch,
    );
  } else {
    ctx.drawImage(img, cx, cy, cw, ch);
  }
  ctx.restore();

  const meta = VIOLATION_META[record.violationType];
  const rows: Array<[string, string, string?]> = [
    ['PLATE OCR', record.plate, '#E4E1EB'],
    ['VIOLATION', record.violationType, '#FFB599'],
    ['CATEGORY', `${meta.category} · ${meta.severity}`, '#C8C4D5'],
    ['VEHICLE CLASS', record.vehicleClass, '#E4E1EB'],
    ['CONFIDENCE', `${record.confidence.toFixed(1)}%`, '#C3C0FF'],
    ['PENALTY DUE', record.fine, '#FFB599'],
  ];

  let ry = cy + ch + 30;
  for (const [label, value, color] of rows) {
    ctx.fillStyle = '#918F9E';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(label, cx, ry);
    ctx.fillStyle = color || '#E4E1EB';
    ctx.font = label === 'PLATE OCR' ? 'bold 20px monospace' : 'bold 15px sans-serif';
    ctx.fillText(value, cx, ry + 20);
    ry += 50;
  }

  // Footer strip
  ctx.fillStyle = '#1B1B22';
  ctx.fillRect(0, 692, canvas.width, 68);
  ctx.fillStyle = '#918F9E';
  ctx.font = '12px monospace';
  ctx.fillText(
    'Verified via RoadGuard-AI Automated Vision Pipeline · Retain for municipal adjudication.',
    40,
    732,
  );

  // Verification matrix
  drawVerificationMatrix(ctx, `${challanRef}:${record.plate}:${record.fine}`, canvas.width - 118, 698, 52);

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `echallan-${record.plate.replace(/[^a-zA-Z0-9]/g, '') || 'record'}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function extractVideoKeyFrames(
  file: File,
  count = 3,
): Promise<ExtractedVideoFrame[]> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode the selected video file.'));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
    const fractions = count === 3 ? [0.2, 0.5, 0.8] : [0.5];
    const frames: ExtractedVideoFrame[] = [];

    const maxW = 1280;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(320, Math.round((video.videoWidth || 1280) * scale));
    canvas.height = Math.max(180, Math.round((video.videoHeight || 720) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable for video frame extraction.');

    for (let i = 0; i < fractions.length; i++) {
      const targetSec = Math.max(0, Math.min(duration - 0.1, duration * fractions[i]));
      await new Promise<void>((resolve, reject) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          reject(new Error('Failed to seek video frame.'));
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        video.currentTime = targetSec;
      });

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const mins = Math.floor(targetSec / 60);
      const secs = Math.floor(targetSec % 60);
      frames.push({
        id: `vf-${Date.now()}-${i}`,
        label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
        timestampSec: targetSec,
        dataUrl: canvas.toDataURL('image/jpeg', 0.88),
      });
    }

    return frames;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
