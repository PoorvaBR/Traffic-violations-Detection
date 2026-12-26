import React, { useMemo, useRef, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  ASSETS,
  CAMERAS,
  FINE_MAP,
  SAMPLE_SCAN_PRESETS,
  VIOLATION_META,
} from '../data/seed';
import { CameraId, ScanDetection, ViolationRecord, ViolationType } from '../types';
import { apiUrl } from '../utils/api';
import { extractVideoKeyFrames } from '../utils/evidenceExport';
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

export const MediaScannerView: React.FC<MediaScannerViewProps> = ({
  activeCamera,
  enabledViolations,
  watchlistPlates,
  onSyncViolations,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initialPreset = SAMPLE_SCAN_PRESETS[activeCamera];

  const [previewUrl, setPreviewUrl] = useState<string>(initialPreset.imageUrl);
  const [statusLabel, setStatusLabel] = useState<string>(initialPreset.statusLabel);
  const [detections, setDetections] = useState<ScanDetection[]>(initialPreset.detections);
  const [frameStrip, setFrameStrip] = useState<ScannedFrameChip[]>([]);
  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(null);
  const [minConfidence, setMinConfidence] = useState<number>(60);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [synced, setSynced] = useState(false);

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
  ): Promise<{ detections: ScanDetection[]; inferenceMs: number; summary: string }> => {
    const response = await fetch(apiUrl('/api/scan-media'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: dataUrl,
        mimeType,
        cameraLabel: label,
        enabledViolations,
      }),
    });

    const payload = (await response.json()) as {
      error?: string;
      summary?: string;
      inferenceMs?: number;
      detections?: Array<{
        plate: string;
        vehicleClass: string;
        violationType: ViolationType;
        confidence: number;
        notes: string;
        box: ScanDetection['box'];
      }>;
    };

    if (!response.ok) {
      throw new Error(payload.error || 'Scan failed on server.');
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
    }));

    return {
      detections: mapped,
      inferenceMs: payload.inferenceMs ?? 0,
      summary: payload.summary || 'Analysis complete.',
    };
  };

  const runSamplePreset = (presetKey: CameraId | 'full') => {
    setErrorMsg(null);
    setSynced(false);
    setSelectedDetectionId(null);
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
      setStatusLabel(`FULL AUDIT · ${combined.length} VIOLATIONS ACROSS 14 RULES`);
      setDetections(combined);
      onNotify(`Full 14-rule audit loaded (${combined.length} detections).`, 'info');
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
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
    );

    if (files.length === 0) {
      setErrorMsg('Upload JPG, PNG, WebP images or MP4/WebM/MOV traffic videos.');
      return;
    }

    setErrorMsg(null);
    setSynced(false);
    setSelectedDetectionId(null);
    setDetections([]);
    setFrameStrip([]);
    setIsScanning(true);

    try {
      const targets: Array<{
        dataUrl: string;
        mimeType: string;
        label: string;
        frameRef: string;
      }> = [];

      for (const file of files.slice(0, 5)) {
        if (file.type.startsWith('video/')) {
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
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Could not read the selected file.'));
            reader.readAsDataURL(file);
          });
          targets.push({
            dataUrl,
            mimeType: file.type,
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

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        setScanProgress(`Scanning frame ${i + 1} of ${targets.length} (${t.frameRef})…`);
        setStatusLabel(`SCANNING ${i + 1}/${targets.length} · ${enabledViolations.length} RULES`);

        const result = await callScanApi(t.dataUrl, t.mimeType, t.label, t.frameRef);
        totalMs += result.inferenceMs;
        allDetections.push(...result.detections);
        chips.push({
          id: `chip-${Date.now()}-${i}`,
          label: t.frameRef,
          imageUrl: t.dataUrl,
          count: result.detections.length,
        });

        setFrameStrip([...chips]);
        setDetections([...allDetections]);
        setPreviewUrl(t.dataUrl);
      }

      const watchlistHits = allDetections.filter((d) =>
        watchSet.has(d.plate.toUpperCase()),
      ).length;

      setStatusLabel(
        `ANNOTATED · ${allDetections.length} DETECTION${allDetections.length === 1 ? '' : 'S'} · ${targets.length} FRAME${targets.length === 1 ? '' : 'S'} · ${totalMs} ms`,
      );
      onNotify(
        watchlistHits > 0
          ? `Found ${allDetections.length} violation(s) — ${watchlistHits} watchlist plate alert(s)!`
          : `Scan complete: ${allDetections.length} violation(s) across ${targets.length} frame(s).`,
        watchlistHits > 0 ? 'warning' : 'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to scan uploaded media.';
      setErrorMsg(message);
      setStatusLabel('SCAN ERROR');
    } finally {
      setIsScanning(false);
      setScanProgress(null);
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
            className={`p-6 rounded-[14px] border-2 border-dashed flex flex-col items-center text-center gap-3 transition-colors ${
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
                Videos automatically extract 3 key frames (20% / 50% / 80%) and inspect each frame
                across {enabledViolations.length} of {ALL_VIOLATION_TYPES.length} active violation
                rules.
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

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer disabled:opacity-60"
              >
                {isScanning ? 'Scanning…' : 'Choose Image / Video'}
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('full')}
                className="px-4 py-2 rounded-lg bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
              >
                Full 14-Rule Audit
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('silkboard')}
                className="px-3.5 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary transition-colors cursor-pointer disabled:opacity-60"
              >
                Silk Board Clip
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => runSamplePreset('mgroad')}
                className="px-3.5 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary transition-colors cursor-pointer disabled:opacity-60"
              >
                MG Road Frame
              </button>
            </div>

            {scanProgress && (
              <p className="font-mono text-[11px] text-dark-primary tabular-nums">
                {scanProgress}
              </p>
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

          {/* Annotated Output Frame */}
          <div className="relative w-full aspect-video rounded-[12px] overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest">
            <SafeImage
              src={previewUrl}
              alt="Annotated traffic violation scan preview"
              className="w-full h-full object-cover"
              fallbackTitle="Scan Preview"
            />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-dark-secondary/80 animate-scan-sweep-sm" />

            <div className="absolute top-3 left-3 px-3 py-1 rounded-lg bg-dark-surface-container-lowest/90 text-dark-on-surface">
              <span className="font-mono text-[11px] font-medium tabular-nums">{statusLabel}</span>
            </div>

            {previewBoxes.map((d) => {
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
                    className={`absolute -top-5 left-0 px-1.5 py-0.5 rounded-[4px] whitespace-nowrap font-mono text-[10px] font-semibold tabular-nums ${badgeCls}`}
                  >
                    {d.violationType.toUpperCase()} · {d.confidence.toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>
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
                ? 'Analyzing frame(s) across active rules…'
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
                    className={`w-full text-left p-3 rounded-lg border flex items-center gap-3 transition-colors cursor-pointer ${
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
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-dark-primary text-dark-on-primary font-label text-sm font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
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
