import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  ASSETS,
  CAMERAS,
  FINE_MAP,
  SAMPLE_SCAN_PRESETS,
  VIOLATION_META,
} from '../data/seed';
import { CameraId, FrameQualityMetrics, ScanDetection, ViolationRecord, ViolationType } from '../types';
import { apiUrl } from '../utils/api';
import {
  analyzeFrameQuality,
  compressImageToJpeg,
  extractVideoKeyFrames,
} from '../utils/evidenceExport';
import { SafeImage } from './BrandMark';
import { CroppedImage } from './CroppedImage';

interface MediaScannerViewProps {
  activeCamera: CameraId;
  enabledViolations: ViolationType[];
  watchlistPlates: string[];
  onSyncViolations: (records: ViolationRecord[]) => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'warning') => void;
}

interface ScannedFrameChip {
  id: string;
  label: string;
  imageUrl: string;
  count: number;
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|heic|heif|gif|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|3gp)$/i;
const SCAN_TIMEOUT_MS = 75000;

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT_RE.test(file.name);
}

function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

export const MediaScannerView: React.FC<MediaScannerViewProps> = ({
  activeCamera,
  enabledViolations,
  watchlistPlates,
  onSyncViolations,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const initialPreset = SAMPLE_SCAN_PRESETS[activeCamera];

  const [previewUrl, setPreviewUrl] = useState<string>(initialPreset.imageUrl);
  const [statusLabel, setStatusLabel] = useState<string>(initialPreset.statusLabel);
  const [detections, setDetections] = useState<ScanDetection[]>(initialPreset.detections);
  const [frameStrip, setFrameStrip] = useState<ScannedFrameChip[]>([]);
  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(null);
  const [minConfidence, setMinConfidence] = useState<number>(80);
  const [ensembleMode, setEnsembleMode] = useState<'strict' | 'verified' | 'fast'>('strict');
  const [frameQuality, setFrameQuality] = useState<FrameQualityMetrics | null>(null);
  const [lastSuppressed, setLastSuppressed] = useState<number>(0);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [synced, setSynced] = useState(false);

  // Quietly wake the backend (helps Render free tier before the user picks a file)
  useEffect(() => {
    fetch(apiUrl('/api/health')).catch(() => {
      // Ignore background wake-up failure
    });
  }, []);

  useEffect(() => {
    if (!isScanning) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isScanning]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const watchSet = useMemo(
    () => new Set(watchlistPlates.map((p) => p.toUpperCase())),
    [watchlistPlates],
  );

  const visibleDetections = useMemo(
    () => detections.filter((d) => d.confidence >= minConfidence),
    [detections, minConfidence],
  );

  const previewBoxes = useMemo(() => {
    return visibleDetections
      .filter((d) => (d.imageUrl || previewUrl) === previewUrl)
      .slice(0, 12);
  }, [visibleDetections, previewUrl]);

  const callScanApi = async (
    dataUrl: string,
    mimeType: string,
    label: string,
    frameRef: string,
    signal: AbortSignal,
    cvMetrics?: FrameQualityMetrics,
  ): Promise<{
    detections: ScanDetection[];
    inferenceMs: number;
    summary: string;
    ensemblePasses: number;
    suppressedCount: number;
  }> => {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SCAN_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort();
    signal.addEventListener('abort', onExternalAbort, { once: true });

    try {
      let response: Response | null = null;
      let lastFetchErr: unknown = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (attempt > 0) {
            await fetch(apiUrl('/api/health'), { signal: controller.signal }).catch(() => {});
            await new Promise((r) => window.setTimeout(r, 1200));
          }
          response = await fetch(apiUrl('/api/scan-media'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: dataUrl,
              mimeType,
              cameraLabel: label,
              enabledViolations,
              ensembleMode,
              cvMetrics,
            }),
            signal: controller.signal,
          });
          lastFetchErr = null;
          break;
        } catch (fetchErr) {
          lastFetchErr = fetchErr;
          if (
            timedOut ||
            (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') ||
            attempt === 1
          ) {
            throw fetchErr;
          }
        }
      }

      if (!response) {
        throw lastFetchErr instanceof Error ? lastFetchErr : new Error('Failed to reach scan API.');
      }

      const rawText = await response.text();
      let payload: {
        error?: string;
        summary?: string;
        inferenceMs?: number;
        ensemblePasses?: number;
        suppressedCount?: number;
        detections?: Array<{
          plate: string;
          vehicleClass: string;
          violationType: ViolationType;
          confidence: number;
          notes: string;
          box: ScanDetection['box'];
          verified?: boolean;
          verifierNote?: string;
          ensembleScore?: number;
        }>;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        if (!response.ok) {
          throw new Error(`Server returned HTTP ${response.status}. Please retry in a few seconds.`);
        }
      }

      if (!response.ok) {
        throw new Error(payload.error || `Scan failed on server (HTTP ${response.status}).`);
      }

      const mapped: ScanDetection[] = (payload.detections ?? []).map((d, idx) => ({
        id: `scan-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
        plate: d.plate,
        vehicleClass: d.vehicleClass,
        violationType: d.violationType,
        confidence: d.confidence,
        notes: d.notes,
        frameRef,
        box: d.box,
        imageUrl: dataUrl,
        cameraId: activeCamera,
        verified: d.verified,
        verifierNote: d.verifierNote,
        ensembleScore: d.ensembleScore,
      }));

      return {
        detections: mapped,
        inferenceMs: payload.inferenceMs ?? 0,
        summary: payload.summary || 'Analysis complete.',
        ensemblePasses: payload.ensemblePasses ?? 1,
        suppressedCount: payload.suppressedCount ?? 0,
      };
    } catch (err) {
      if (timedOut) {
        throw new Error(
          'Request timed out after 65 seconds. The backend may be waking up — please tap retry.',
        );
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Scan cancelled.');
      }
      if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
        throw new Error(
          'Could not reach the scan server. Please refresh the preview or try again in a few seconds.',
        );
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', onExternalAbort);
    }
  };

  const runSamplePreset = (presetKey: CameraId | 'full') => {
    abortRef.current?.abort();
    setErrorMsg(null);
    setSynced(false);
    setSelectedDetectionId(null);
    setFrameQuality(null);
    setLastSuppressed(0);
    const enabledSet = new Set(enabledViolations);

    if (presetKey === 'full') {
      const silk = SAMPLE_SCAN_PRESETS.silkboard.detections.filter((d) =>
        enabledSet.has(d.violationType),
      );
      const mg = SAMPLE_SCAN_PRESETS.mgroad.detections.filter((d) =>
        enabledSet.has(d.violationType),
      );
      const combined = [...silk, ...mg];
      setPreviewUrl(ASSETS.feedSilkBoard);
      setFrameStrip([
        { id: 'preset-sb', label: 'Silk Board', imageUrl: ASSETS.feedSilkBoard, count: silk.length },
        { id: 'preset-mg', label: 'MG Road', imageUrl: ASSETS.feedMgRoad, count: mg.length },
      ]);
      setStatusLabel(`FULL AUDIT · ${combined.length} VIOLATIONS ACROSS ${ALL_VIOLATION_TYPES.length} RULES`);
      setDetections(combined);
      onNotify(`Full ${ALL_VIOLATION_TYPES.length}-rule audit loaded (${combined.length} detections).`, 'info');
      return;
    }

    const preset = SAMPLE_SCAN_PRESETS[presetKey];
    const filtered = preset.detections.filter((d) => enabledSet.has(d.violationType));
    setPreviewUrl(preset.imageUrl);
    setFrameStrip([]);
    setStatusLabel(`ANNOTATED · ${filtered.length} VIOLATIONS · ${CAMERAS[presetKey].inferenceMs} ms`);
    setDetections(filtered);
    onNotify(`Loaded ${preset.label}.`, 'info');
  };

  const scanMediaFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => isImageFile(f) || isVideoFile(f));

    if (files.length === 0) {
      setErrorMsg('Upload JPG, PNG, WebP, AVIF images or MP4/WebM/MOV traffic videos.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setSynced(false);
    setSelectedDetectionId(null);
    setDetections([]);
    setFrameStrip([]);
    setFrameQuality(null);
    setLastSuppressed(0);
    setIsScanning(true);

    try {
      const targets: Array<{
        dataUrl: string;
        mimeType: string;
        label: string;
        frameRef: string;
      }> = [];

      for (const file of files.slice(0, 5)) {
        if (isVideoFile(file)) {
          setScanProgress(`Extracting key frames from ${file.name}…`);
          const frames = await extractVideoKeyFrames(file, 3);
          for (const frame of frames) {
            targets.push({
              dataUrl: frame.dataUrl,
              mimeType: 'image/jpeg',
              label: `${CAMERAS[activeCamera].junctionName} (${file.name} @ ${frame.label})`,
              frameRef: `Video ${frame.label}`,
            });
          }
        } else {
          setScanProgress(
            ensembleMode === 'strict'
              ? `Encoding ${file.name} at high resolution (1600px)…`
              : `Optimizing ${file.name} for fast scan…`,
          );
          const jpegDataUrl = await compressImageToJpeg(
            file,
            ensembleMode === 'strict' ? 1600 : 1280,
            ensembleMode === 'strict' ? 0.9 : 0.82,
          );
          targets.push({
            dataUrl: jpegDataUrl,
            mimeType: 'image/jpeg',
            label: `${CAMERAS[activeCamera].junctionName} (${file.name})`,
            frameRef: file.name.length > 18 ? `${file.name.slice(0, 15)}…` : file.name,
          });
        }
      }

      if (targets.length === 0) {
        throw new Error('No scannable frames found.');
      }

      setPreviewUrl(targets[0].dataUrl);

      const allDetections: ScanDetection[] = [];
      const chips: ScannedFrameChip[] = [];
      let totalMs = 0;
      let totalSuppressed = 0;
      let maxPasses = 1;

      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) {
          throw new Error('Scan cancelled.');
        }
        const t = targets[i];
        setScanProgress(`Analyzing image quality for frame ${i + 1}/${targets.length}…`);
        const metrics = await analyzeFrameQuality(t.dataUrl);
        setFrameQuality(metrics);

        const modeLabel =
          ensembleMode === 'strict'
            ? 'Max-accuracy 2-pass'
            : ensembleMode === 'verified'
              ? '2-pass ensemble'
              : 'Fast pass';
        const modeTag =
          ensembleMode === 'strict'
            ? 'MAX ACCURACY'
            : ensembleMode === 'verified'
              ? '2-PASS'
              : 'FAST';
        setScanProgress(
          `${modeLabel} on frame ${i + 1} of ${targets.length} (${t.frameRef})…`,
        );
        setStatusLabel(
          `SCANNING ${i + 1}/${targets.length} · ${enabledViolations.length} RULES · ${modeTag}`,
        );

        const result = await callScanApi(
          t.dataUrl,
          t.mimeType,
          t.label,
          t.frameRef,
          controller.signal,
          metrics,
        );
        totalMs += result.inferenceMs;
        totalSuppressed += result.suppressedCount;
        maxPasses = Math.max(maxPasses, result.ensemblePasses);
        allDetections.push(...result.detections);
        chips.push({
          id: `chip-${Date.now()}-${i}`,
          label: t.frameRef,
          imageUrl: t.dataUrl,
          count: result.detections.length,
        });

        setFrameStrip([...chips]);
        setDetections([...allDetections]);
        setLastSuppressed(totalSuppressed);
        setPreviewUrl(t.dataUrl);
      }

      const watchlistHits = allDetections.filter((d) =>
        watchSet.has(d.plate.toUpperCase()),
      ).length;

      const passTag =
        ensembleMode === 'strict' && maxPasses >= 2
          ? 'MAX ACCURACY GATE'
          : maxPasses >= 2
            ? '2-PASS ENSEMBLE'
            : '1-PASS';
      const filteredTag = totalSuppressed > 0 ? ` · ${totalSuppressed} FILTERED` : '';
      setStatusLabel(
        `${passTag} · ${allDetections.length} DETECTION${allDetections.length === 1 ? '' : 'S'}${filteredTag} · ${(totalMs / 1000).toFixed(1)}s`,
      );
      onNotify(
        watchlistHits > 0
          ? `Found ${allDetections.length} violation(s) — ${watchlistHits} watchlist plate alert(s)!`
          : `Scan complete (${passTag}): ${allDetections.length} violation(s)${totalSuppressed > 0 ? `, ${totalSuppressed} false positive(s) suppressed` : ''}.`,
        watchlistHits > 0 ? 'warning' : 'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to scan uploaded media.';
      if (message !== 'Scan cancelled.') {
        setErrorMsg(message);
        setStatusLabel('SCAN ERROR');
      } else {
        setStatusLabel('CANCELLED');
      }
    } finally {
      setIsScanning(false);
      setScanProgress(null);
      abortRef.current = null;
    }
  };

  const handleSyncResults = () => {
    if (visibleDetections.length === 0) {
      onNotify('No detections available to sync.', 'warning');
      return;
    }

    const nowText = `${new Date().toLocaleTimeString('en-IN', {
      hour12: false,
      timeZone: 'Asia/Kolkata',
    })} IST`;

    const records: ViolationRecord[] = visibleDetections.map((d, idx) => {
      const targetCam = d.cameraId ?? activeCamera;
      return {
        id: `synced-${Date.now()}-${idx}`,
        plate: d.plate,
        vehicleClass: d.vehicleClass,
        violationType: d.violationType,
        cameraId: targetCam,
        junctionLabel: CAMERAS[targetCam].junctionName,
        confidence: d.confidence,
        timestamp: nowText,
        status: 'Pending',
        fine: FINE_MAP[d.violationType],
        imageUrl: d.imageUrl || previewUrl,
        box: d.box,
        notes: d.notes,
        frameRef: d.frameRef,
        verified: d.verified,
        verifierNote: d.verifierNote,
        ensembleScore: d.ensembleScore,
      };
    });

    onSyncViolations(records);
    setSynced(true);
    onNotify(`${records.length} violation(s) & crops saved to the log.`, 'success');
  };

  return (
    <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 7 Columns: Dropzone + Key-Frame Filmstrip + Annotated Preview */}
      <section className="lg:col-span-7 flex flex-col gap-6 min-w-0">
        <div className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
          {/* Interactive Multi-Image & Video Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                void scanMediaFiles(e.dataTransfer.files);
              }
            }}
            className={`p-5 sm:p-6 rounded-[14px] border-2 border-dashed flex flex-col items-center text-center gap-3 transition-colors ${
              isDragging
                ? 'border-dark-primary bg-dark-primary-container/20'
                : 'border-dark-outline-variant bg-dark-surface-container'
            }`}
          >
            <span className="material-symbols-outlined text-4xl text-dark-primary" aria-hidden="true">
              video_file
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                Drop Photos, Batch Images, or Traffic Video
              </h2>
              <p className="font-body text-xs text-dark-on-surface-variant max-w-lg">
                Automatically converts AVIF/PNG/large phone photos to fast JPEG and extracts 3 key
                frames from videos across {enabledViolations.length} of {ALL_VIOLATION_TYPES.length}{' '}
                active rules.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void scanMediaFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void scanMediaFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => fileInputRef.current?.click()}
                className="btn-glass-primary px-4 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55"
              >
                {isScanning ? `Scanning (${elapsedSec}s)…` : 'Choose Image / Video'}
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => cameraInputRef.current?.click()}
                className="btn-glass inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  photo_camera
                </span>
                <span>Take Photo</span>
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('full')}
                className="btn-glass-secondary px-4 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55"
              >
                Full {ALL_VIOLATION_TYPES.length}-Rule Audit
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('silkboard')}
                className="btn-glass px-3.5 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55"
              >
                Silk Board Clip
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('mgroad')}
                className="btn-glass px-3.5 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55"
              >
                MG Road Frame
              </button>
            </div>

            <div className="inline-flex flex-wrap items-center justify-center p-1 rounded-xl border border-white/20 bg-white/5 backdrop-blur-md gap-1 mt-1">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  setEnsembleMode('strict');
                  setMinConfidence((prev) => Math.max(prev, 80));
                }}
                className={`px-3 py-1.5 rounded-lg font-mono text-[10px] font-semibold tracking-wide cursor-pointer disabled:opacity-55 ${
                  ensembleMode === 'strict'
                    ? 'btn-glass-active-primary'
                    : 'text-dark-on-surface hover:bg-white/10 border border-transparent transition-colors'
                }`}
              >
                Max Accuracy (Strict)
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  setEnsembleMode('verified');
                  setMinConfidence(60);
                }}
                className={`px-3 py-1.5 rounded-lg font-mono text-[10px] font-semibold tracking-wide cursor-pointer disabled:opacity-55 ${
                  ensembleMode === 'verified'
                    ? 'btn-glass-active-primary'
                    : 'text-dark-on-surface hover:bg-white/10 border border-transparent transition-colors'
                }`}
              >
                2-Pass Balanced
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  setEnsembleMode('fast');
                  setMinConfidence(60);
                }}
                className={`px-3 py-1.5 rounded-lg font-mono text-[10px] font-semibold tracking-wide cursor-pointer disabled:opacity-55 ${
                  ensembleMode === 'fast'
                    ? 'btn-glass-active-secondary'
                    : 'text-dark-on-surface hover:bg-white/10 border border-transparent transition-colors'
                }`}
              >
                Fast Single Pass
              </button>
            </div>

            {scanProgress && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <p className="font-mono text-[11px] text-dark-primary tabular-nums">
                  {scanProgress} · {elapsedSec}s
                </p>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="btn-glass px-2.5 py-1 rounded-md text-[11px] font-label font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-dark-error-container text-dark-on-error-container font-body text-xs">
              {errorMsg}
            </div>
          )}

          {/* Frame Filmstrip (Multi-Frame Video / Batch / Full Audit) */}
          {frameStrip.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {frameStrip.map((chip) => {
                const active = previewUrl === chip.imageUrl;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setPreviewUrl(chip.imageUrl)}
                    className={`shrink-0 flex items-center gap-2 p-1.5 pr-3 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-dark-primary bg-dark-surface-container'
                        : 'border-dark-outline-variant bg-dark-surface-container-lowest hover:border-dark-primary/50'
                    }`}
                  >
                    <img
                      src={chip.imageUrl}
                      alt={chip.label}
                      className="w-14 h-9 rounded-[4px] object-cover"
                    />
                    <div className="text-left">
                      <p className="font-mono text-[11px] font-semibold text-dark-on-surface whitespace-nowrap">
                        {chip.label}
                      </p>
                      <p className="font-mono text-[10px] text-dark-secondary tabular-nums">
                        {chip.count} found
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Annotated Output Frame (exact natural image aspect ratio so boxes never drift) */}
          <div className="w-full rounded-[12px] overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest flex items-center justify-center relative">
            <div className="relative w-full">
              <SafeImage
                src={previewUrl}
                alt="Annotated traffic violation scan preview"
                className="block w-full h-auto"
                fallbackTitle="Scan Preview"
              />
              <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-dark-secondary/30 via-dark-secondary/5 to-transparent border-t border-dark-secondary/80 animate-scan-sweep-sm" />

              {isScanning && (
                <div className="pointer-events-none absolute inset-0 bg-dark-surface-container-lowest/35 flex items-center justify-center z-20">
                  <div className="relative w-28 h-28 flex items-center justify-center">
                    <svg viewBox="0 0 120 120" className="w-28 h-28 animate-radar-spin" aria-hidden="true">
                      <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(195,192,255,0.22)" strokeWidth="1.5" strokeDasharray="6 6" />
                      <circle cx="60" cy="60" r="36" fill="none" stroke="rgba(255,181,153,0.45)" strokeWidth="2" strokeDasharray="60 180" strokeLinecap="round" />
                    </svg>
                    <span className="absolute inline-flex h-3 w-3 rounded-full bg-dark-secondary">
                      <span className="animate-radar-ping absolute inline-flex h-full w-full rounded-full bg-dark-secondary" />
                    </span>
                  </div>
                </div>
              )}

              <div className="absolute top-3 left-3 px-3 py-1 rounded-lg bg-dark-surface-container-lowest/90 backdrop-blur-sm text-dark-on-surface z-30">
                <span className="font-mono text-[11px] font-medium tabular-nums">{statusLabel}</span>
              </div>

              {previewBoxes.map((d, idx) => {
                const meta = VIOLATION_META[d.violationType];
                const isSelected = selectedDetectionId === d.id;
                const borderCls =
                  meta.tone === 'secondary'
                    ? 'border-dark-secondary'
                    : meta.tone === 'warning'
                      ? 'border-amber-400'
                      : 'border-dark-primary';
                const badgeCls =
                  meta.tone === 'secondary'
                    ? 'bg-dark-secondary text-dark-on-secondary'
                    : meta.tone === 'warning'
                      ? 'bg-amber-400 text-stone-950'
                      : 'bg-dark-primary text-dark-on-primary';

                // Stack labels cleanly when one vehicle has multiple violations
                const overlapRank = previewBoxes
                  .slice(0, idx)
                  .filter(
                    (prev) =>
                      Math.abs(prev.box.top - d.box.top) < 6 &&
                      Math.abs(prev.box.left - d.box.left) < 12,
                  ).length;

                const placeInsideTop = d.box.top < 7;
                const badgeTopPx = placeInsideTop
                  ? 4 + overlapRank * 20
                  : -(20 + overlapRank * 20);

                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDetectionId(d.id)}
                    style={{
                      top: `${d.box.top}%`,
                      left: `${d.box.left}%`,
                      width: `${d.box.width}%`,
                      height: `${d.box.height}%`,
                    }}
                    className={`absolute border-2 rounded-[6px] cursor-pointer transition-opacity focus:outline-none ${borderCls} ${
                      isSelected
                        ? 'ring-2 ring-white/80 z-20 opacity-100'
                        : selectedDetectionId
                          ? 'opacity-45 hover:opacity-100 z-10'
                          : 'opacity-90 hover:opacity-100 z-10'
                    }`}
                  >
                    <span
                      style={{ top: `${badgeTopPx}px` }}
                      className={`absolute left-0 px-1.5 py-0.5 rounded-[4px] whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums shadow-sm ${badgeCls}`}
                    >
                      {d.violationType.toUpperCase()} · {d.confidence.toFixed(0)}%
                    </span>
                    {isSelected && (
                      <>
                        <span className="pointer-events-none absolute -top-1 -left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-white animate-corner-glow" />
                        <span className="pointer-events-none absolute -top-1 -right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-white animate-corner-glow" />
                        <span className="pointer-events-none absolute -bottom-1 -left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-white animate-corner-glow" />
                        <span className="pointer-events-none absolute -bottom-1 -right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-white animate-corner-glow" />
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {frameQuality && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-mono text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-dark-on-surface-variant">
                <span
                  className={`font-semibold ${
                    frameQuality.condition === 'Clear' ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {frameQuality.condition}
                </span>
                <span>Sharpness {frameQuality.sharpness}%</span>
                <span>Brightness {frameQuality.brightness}</span>
                <span>Glare {frameQuality.glarePct}%</span>
                <span>
                  {frameQuality.width}×{frameQuality.height}
                </span>
              </div>
              {lastSuppressed > 0 && (
                <span className="text-dark-secondary font-semibold">
                  {lastSuppressed} false positive{lastSuppressed === 1 ? '' : 's'} suppressed
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Right 5 Columns: Confidence Filter + Extracted Results & Sync */}
      <aside className="lg:col-span-5 flex flex-col gap-6 min-w-0">
        <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-4">
          <header className="flex items-center justify-between gap-3 border-b border-dark-outline-variant pb-4">
            <div>
              <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                Extracted Violations
              </h2>
              <p className="font-body text-xs text-dark-on-surface-variant">
                Click any item to focus its bounding box on the frame
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-dark-secondary tabular-nums whitespace-nowrap">
              {visibleDetections.length} / {detections.length}
            </span>
          </header>

          {detections.length > 0 && (
            <label className="flex items-center gap-3 px-3 py-2 rounded-lg bg-dark-surface-container border border-dark-outline-variant">
              <span className="font-label text-[11px] font-semibold text-dark-on-surface-variant whitespace-nowrap">
                Min Confidence
              </span>
              <input
                type="range"
                min={60}
                max={95}
                value={minConfidence}
                onChange={(e) => setMinConfidence(Number(e.target.value))}
                className="flex-1 accent-dark-primary cursor-pointer"
              />
              <span className="font-mono text-xs font-semibold text-dark-primary tabular-nums w-9 text-right">
                {minConfidence}%
              </span>
            </label>
          )}

          {visibleDetections.length === 0 ? (
            <p className="py-8 text-center font-body text-sm text-dark-on-surface-variant">
              {isScanning
                ? `Analyzing frame(s) across active rules… (${elapsedSec}s)`
                : 'No violations match the current confidence filter.'}
            </p>
          ) : (
            <div className="flex flex-col gap-2.5 max-h-[460px] overflow-y-auto pr-0.5">
              {visibleDetections.map((item) => {
                const meta = VIOLATION_META[item.violationType];
                const isSelected = selectedDetectionId === item.id;
                const isWatched = watchSet.has(item.plate.toUpperCase());

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedDetectionId(item.id);
                      if (item.imageUrl) setPreviewUrl(item.imageUrl);
                    }}
                    className={`card-lift w-full text-left p-3 rounded-lg border flex items-center gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-dark-primary bg-dark-surface-container-high'
                        : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-primary/50'
                    }`}
                  >
                    <div className="w-16 h-12 rounded-[6px] border border-dark-outline-variant overflow-hidden shrink-0 bg-dark-surface-container-lowest">
                      <CroppedImage
                        src={item.imageUrl || previewUrl}
                        box={item.box}
                        alt={`Cropped detection of ${item.violationType} (${item.plate})`}
                        className="w-full h-full object-cover"
                        fallbackTitle={item.plate}
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-dark-on-surface tabular-nums truncate">
                          {item.plate}
                          {isWatched ? ' · WATCH' : ''}
                          {item.verified === true && (
                            <span className="ml-1.5 font-mono text-[10px] font-semibold text-emerald-400">
                              VERIFIED
                            </span>
                          )}
                          {item.verified === false && (
                            <span className="ml-1.5 font-mono text-[10px] font-semibold text-amber-300">
                              REVIEW
                            </span>
                          )}
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                            meta.tone === 'primary'
                              ? 'text-dark-primary'
                              : meta.tone === 'warning'
                                ? 'text-amber-300'
                                : 'text-dark-secondary'
                          }`}
                        >
                          {item.confidence.toFixed(1)}%
                        </span>
                      </div>
                      <span className="font-body text-xs text-dark-on-surface-variant truncate">
                        {item.violationType} · {meta.severity} · {meta.fine}
                      </span>
                      <span className="font-body text-[11px] text-dark-on-surface-variant/80 truncate">
                        {item.vehicleClass} · {item.frameRef}
                      </span>
                      {item.verifierNote && (
                        <span className="font-body text-[11px] text-dark-on-surface-variant/75 leading-snug line-clamp-2">
                          {item.verifierNote}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={isScanning || visibleDetections.length === 0 || synced}
            onClick={handleSyncResults}
            className="btn-glass-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-label text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {synced ? 'check_circle' : 'cloud_upload'}
            </span>
            <span>
              {synced
                ? 'Saved to Vehicles Log'
                : `Sync ${visibleDetections.length} Violation${visibleDetections.length === 1 ? '' : 's'} to Log`}
            </span>
          </button>
        </article>
      </aside>
    </div>
  );
};
