import React, { useEffect, useMemo, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  ASSETS,
  CAMERAS,
  FINE_MAP,
  VIOLATION_META,
} from '../data/seed';
import { CameraId, ViolationRecord, ViolationType } from '../types';
import { apiUrl } from '../utils/api';
import { analyzeFrameQuality } from '../utils/evidenceExport';
import { SafeImage } from './BrandMark';
import { CroppedImage } from './CroppedImage';

interface LiveMonitorViewProps {
  activeCamera: CameraId;
  violations: ViolationRecord[];
  confidenceThreshold: number;
  enabledViolations: ViolationType[];
  onConfidenceChange: (value: number) => void;
  onIssueCitation: (id: string) => void;
  onDismissAlert: (id: string) => void;
  onAddViolations: (records: ViolationRecord[]) => void;
  onOpenSettings: () => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'warning') => void;
}

type QueueFilter = 'all' | ViolationType;

export const LiveMonitorView: React.FC<LiveMonitorViewProps> = ({
  activeCamera,
  violations,
  confidenceThreshold,
  enabledViolations,
  onConfidenceChange,
  onIssueCitation,
  onDismissAlert,
  onAddViolations,
  onOpenSettings,
  onNotify,
}) => {
  const [selectedId, setSelectedId] = useState<string>(violations[0]?.id ?? 'v1');
  const [showBboxes, setShowBboxes] = useState(true);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [clockText, setClockText] = useState('14:22:08 IST');
  const [isScanningFrame, setIsScanningFrame] = useState(false);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(
        `${now.toLocaleTimeString('en-IN', {
          hour12: false,
          timeZone: 'Asia/Kolkata',
        })} IST`,
      );
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const camera = CAMERAS[activeCamera];
  const enabledSet = useMemo(() => new Set(enabledViolations), [enabledViolations]);

  const activeViolations = useMemo(
    () =>
      violations.filter(
        (v) => v.status !== 'Dismissed' && enabledSet.has(v.violationType),
      ),
    [violations, enabledSet],
  );

  const filteredQueue = useMemo(() => {
    return activeViolations.filter((v) => {
      return queueFilter === 'all' || v.violationType === queueFilter;
    });
  }, [activeViolations, queueFilter]);

  const visibleBoxes = useMemo(() => {
    const camMatches = activeViolations.filter(
      (v) =>
        v.cameraId === activeCamera &&
        v.box &&
        v.confidence >= confidenceThreshold,
    );
    return camMatches.length > 0
      ? camMatches.slice(0, 7)
      : activeViolations
          .filter((v) => v.box && v.confidence >= confidenceThreshold)
          .slice(0, 6);
  }, [activeViolations, activeCamera, confidenceThreshold]);

  const selected =
    activeViolations.find((v) => v.id === selectedId) ??
    filteredQueue[0] ??
    activeViolations[0] ??
    violations[0];

  const issuedCount = 96 + violations.filter((v) => v.status === 'Issued').length;
  const totalToday = 138 + violations.length;
  const coveredRuleCount = useMemo(
    () => new Set(violations.filter((v) => v.status !== 'Dismissed').map((v) => v.violationType)).size,
    [violations],
  );

  const handleScanCurrentFrame = async () => {
    setIsScanningFrame(true);
    try {
      const imgResp = await fetch(camera.feedImage);
      const blob = await imgResp.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read camera frame.'));
        reader.readAsDataURL(blob);
      });

      const cvMetrics = await analyzeFrameQuality(dataUrl);

      const res = await fetch(apiUrl('/api/scan-media'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: blob.type || 'image/jpeg',
          cameraLabel: camera.junctionName,
          enabledViolations,
          ensembleMode: 'strict',
          cvMetrics,
        }),
      });

      const rawText = await res.text();
      let payload: {
        error?: string;
        summary?: string;
        suppressedCount?: number;
        detections?: Array<{
          plate: string;
          vehicleClass: string;
          violationType: ViolationType;
          confidence: number;
          notes: string;
          box: NonNullable<ViolationRecord['box']>;
          verified?: boolean;
          verifierNote?: string;
          ensembleScore?: number;
        }>;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        if (!res.ok) {
          throw new Error(`Frame scan failed (HTTP ${res.status}).`);
        }
      }

      if (!res.ok) {
        throw new Error(payload.error || `Frame scan failed (HTTP ${res.status}).`);
      }

      const items = payload.detections ?? [];
      const suppressed = payload.suppressedCount ?? 0;
      if (items.length === 0) {
        onNotify(
          `2-pass scan on ${camera.junctionName}: no verified violations found${suppressed > 0 ? ` (${suppressed} false positive(s) suppressed)` : ''}.`,
          'info',
        );
      } else {
        const nowText = `${new Date().toLocaleTimeString('en-IN', {
          hour12: false,
          timeZone: 'Asia/Kolkata',
        })} IST`;
        const records: ViolationRecord[] = items.map((d, idx) => ({
          id: `live-scan-${Date.now()}-${idx}`,
          plate: d.plate,
          vehicleClass: d.vehicleClass,
          violationType: d.violationType,
          cameraId: activeCamera,
          junctionLabel: camera.junctionName,
          confidence: d.confidence,
          timestamp: nowText,
          status: 'Pending',
          fine: FINE_MAP[d.violationType],
          imageUrl: camera.feedImage,
          box: d.box,
          notes: d.notes,
          frameRef: 'Live Frame',
          verified: d.verified,
          verifierNote: d.verifierNote,
          ensembleScore: d.ensembleScore,
        }));
        onAddViolations(records);
        setSelectedId(records[0].id);
        onNotify(
          `Verified ${records.length} violation(s) on ${camera.shortLabel}${suppressed > 0 ? ` (${suppressed} false positive(s) suppressed)` : ''}.`,
          'success',
        );
      }
    } catch (err) {
      if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
        onNotify('Could not reach the scan server. Please try again in a few seconds.', 'warning');
      } else {
        onNotify(
          err instanceof Error ? err.message : 'Unable to scan current frame.',
          'warning',
        );
      }
    } finally {
      setIsScanningFrame(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 8 Columns: Live Camera Detection Stage + KPI Strip */}
      <section className="lg:col-span-8 flex flex-col gap-6 min-w-0">
        {/* Live Camera Feed Card */}
        <div className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low shadow-sm overflow-hidden">
          <div className="relative w-full bg-dark-surface-container-lowest overflow-hidden">
            <SafeImage
              src={camera.feedImage}
              alt={`Live traffic camera feed at ${camera.junctionName}`}
              className="block w-full h-auto"
              fallbackTitle={camera.junctionName}
            />

            {/* Animated Scan-Sweep Beam */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-dark-secondary/30 via-dark-secondary/5 to-transparent border-t border-dark-secondary/80 animate-scan-sweep" />

            {/* Top-Left Camera HUD */}
            <div className="absolute top-3 left-3 sm:top-4 sm:left-4 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-dark-surface-container-lowest/90 backdrop-blur-sm text-dark-on-surface">
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                <span className="animate-radar-ping absolute inline-flex h-full w-full rounded-full bg-dark-secondary" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-dark-secondary" />
              </span>
              <span className="font-mono text-[11px] sm:text-xs font-medium tabular-nums whitespace-nowrap">
                {camera.hudLabel}
              </span>
            </div>

            {/* Top-Right Latency & Rules HUD */}
            <div className="absolute top-3 right-3 sm:top-4 sm:right-4 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg bg-dark-surface-container-lowest/90 text-dark-on-surface">
              <span className="font-mono text-xs font-medium tabular-nums whitespace-nowrap">
                {enabledViolations.length}/{ALL_VIOLATION_TYPES.length} rules
              </span>
              <span className="font-mono text-xs font-medium tabular-nums whitespace-nowrap">
                {camera.inferenceMs} ms
              </span>
              <span className="font-mono text-xs font-medium tabular-nums whitespace-nowrap">
                {clockText}
              </span>
            </div>

            {/* Interactive Bounding Boxes Layer */}
            {showBboxes && (
              <div className="absolute inset-0 pointer-events-none">
                {visibleBoxes.map((v, idx) => {
                  if (!v.box) return null;
                  const meta = VIOLATION_META[v.violationType];
                  const isSelected = selected?.id === v.id;
                  const borderColor =
                    meta.tone === 'secondary'
                      ? 'border-dark-secondary'
                      : meta.tone === 'warning'
                        ? 'border-amber-400'
                        : 'border-dark-primary';
                  const labelBg =
                    meta.tone === 'secondary'
                      ? 'bg-dark-secondary text-dark-on-secondary'
                      : meta.tone === 'warning'
                        ? 'bg-amber-400 text-stone-950'
                        : 'bg-dark-primary text-dark-on-primary';

                  const overlapRank = visibleBoxes
                    .slice(0, idx)
                    .filter(
                      (prev) =>
                        prev.box &&
                        Math.abs(prev.box.top - v.box!.top) < 6 &&
                        Math.abs(prev.box.left - v.box!.left) < 13,
                    ).length;
                  const placeInsideTop = v.box.top < 7;
                  const badgeTopPx = placeInsideTop
                    ? 4 + overlapRank * 20
                    : -(22 + overlapRank * 20);

                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedId(v.id)}
                      aria-label={`Inspect ${v.violationType} violation ${v.plate}`}
                      style={{
                        top: `${v.box.top}%`,
                        left: `${v.box.left}%`,
                        width: `${v.box.width}%`,
                        height: `${v.box.height}%`,
                      }}
                      className={`pointer-events-auto absolute border-2 rounded-[6px] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary transition-opacity ${borderColor} ${
                        isSelected
                          ? 'animate-box-pulse ring-2 ring-white/60 z-20'
                          : 'opacity-85 hover:opacity-100 z-10'
                      }`}
                    >
                      <span
                        style={{ top: `${badgeTopPx}px` }}
                        className={`absolute left-0 inline-flex items-center px-1.5 py-0.5 rounded-[4px] whitespace-nowrap shadow-sm font-mono text-[10px] font-semibold tabular-nums ${labelBg}`}
                      >
                        {v.violationType.toUpperCase()} · {v.confidence.toFixed(0)}%
                      </span>
                      {isSelected && (
                        <>
                          <span className="pointer-events-none absolute -top-1 -left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-white animate-corner-glow" />
                          <span className="pointer-events-none absolute -top-1 -right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-white animate-corner-glow" />
                          <span className="pointer-events-none absolute -bottom-1 -left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-white animate-corner-glow" />
                          <span className="pointer-events-none absolute -bottom-1 -right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-white animate-corner-glow" />
                          <span className="absolute -bottom-5 left-0 px-1.5 py-0.5 rounded-[4px] bg-dark-surface-container-lowest/95 text-dark-on-surface whitespace-nowrap font-mono text-[10px] font-medium tabular-nums">
                            {v.plate}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Stage Control & Live Scan Footer */}
          <div className="p-4 border-t border-dark-outline-variant flex flex-wrap items-center justify-between gap-4 bg-dark-surface-container-low">
            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-3">
                <span className="font-label text-xs font-semibold text-dark-on-surface-variant whitespace-nowrap">
                  Confidence
                </span>
                <input
                  type="range"
                  min={60}
                  max={99}
                  value={confidenceThreshold}
                  onChange={(e) => onConfidenceChange(Number(e.target.value))}
                  className="w-24 sm:w-28 accent-dark-primary cursor-pointer"
                />
                <span className="font-mono text-xs font-semibold text-dark-primary tabular-nums w-9">
                  {confidenceThreshold}%
                </span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBboxes}
                  onChange={(e) => setShowBboxes(e.target.checked)}
                  className="h-4 w-4 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary cursor-pointer"
                />
                <span className="font-label text-xs font-semibold text-dark-on-surface whitespace-nowrap">
                  Bounding Boxes
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isScanningFrame}
                onClick={() => void handleScanCurrentFrame()}
                className="btn-glass-primary inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-55 whitespace-nowrap"
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    isScanningFrame ? 'animate-radar-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  radar
                </span>
                <span>{isScanningFrame ? 'Scanning Frame…' : 'Detect All on Frame'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono text-xs cursor-pointer whitespace-nowrap"
              >
                <span>Rules: {enabledViolations.length}/{ALL_VIOLATION_TYPES.length}</span>
              </button>
            </div>
          </div>
        </div>

        {/* 3-Card KPI Metric Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
          <article className="card-lift h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-4 flex flex-col justify-between gap-2">
            <header className="flex items-center justify-between gap-2">
              <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
                Violations Today
              </h2>
              <span
                className="material-symbols-outlined text-[18px] text-dark-secondary"
                aria-hidden="true"
              >
                warning
              </span>
            </header>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
                  {totalToday}
                </p>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  {coveredRuleCount} of {ALL_VIOLATION_TYPES.length} rules triggered
                </p>
              </div>
              <svg width="56" height="26" viewBox="0 0 56 26" fill="none" aria-hidden="true" className="shrink-0">
                <polyline
                  points="2,21 12,18 20,20 30,11 40,14 48,7 54,4"
                  stroke="#FFB599"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-spark-draw"
                />
              </svg>
            </div>
          </article>

          <article className="card-lift h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-4 flex flex-col justify-between gap-2">
            <header className="flex items-center justify-between gap-2">
              <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
                OCR Plate Match
              </h2>
              <span
                className="material-symbols-outlined text-[18px] text-dark-primary"
                aria-hidden="true"
              >
                pin
              </span>
            </header>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
                  94.8%
                </p>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  PaddleOCR v4 accuracy
                </p>
              </div>
              <svg width="56" height="26" viewBox="0 0 56 26" fill="none" aria-hidden="true" className="shrink-0">
                <polyline
                  points="2,16 14,13 24,14 34,9 44,8 54,6"
                  stroke="#C3C0FF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-spark-draw"
                />
              </svg>
            </div>
          </article>

          <article className="card-lift h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-4 flex flex-col justify-between gap-2">
            <header className="flex items-center justify-between gap-2">
              <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
                Citations Issued
              </h2>
              <span
                className="material-symbols-outlined text-[18px] text-success"
                aria-hidden="true"
              >
                verified
              </span>
            </header>
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
                  {issuedCount}
                </p>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  Saved to local ledger
                </p>
              </div>
              <svg width="56" height="26" viewBox="0 0 56 26" fill="none" aria-hidden="true" className="shrink-0">
                <polyline
                  points="2,22 12,19 22,16 32,12 42,9 54,5"
                  stroke="#4ADE80"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-spark-draw"
                />
              </svg>
            </div>
          </article>
        </div>
      </section>

      {/* Right 4 Columns: OCR Plate Inspector + Live Violation Queue */}
      <aside className="lg:col-span-4 flex flex-col gap-6 min-w-0">
        {selected && (
          <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col gap-4">
            <header className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-headline text-lg font-bold text-dark-on-surface truncate">
                  {selected.violationType}
                </h2>
                <p className="font-mono text-xs text-dark-on-surface-variant tabular-nums">
                  {VIOLATION_META[selected.violationType].category} ·{' '}
                  {VIOLATION_META[selected.violationType].severity} severity · {selected.fine}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-dark-secondary tabular-nums whitespace-nowrap shrink-0">
                {selected.confidence.toFixed(1)}%
              </span>
            </header>

            <div className="grid grid-cols-12 gap-3 items-center p-3 rounded-lg bg-dark-surface-container border border-dark-outline-variant">
              <div className="col-span-5 overflow-hidden rounded-[6px] border border-dark-outline-variant h-20 bg-dark-surface-container-lowest">
                <CroppedImage
                  src={selected.imageUrl || CAMERAS[selected.cameraId].feedImage}
                  box={selected.box}
                  alt={`Cropped detection frame for ${selected.plate}`}
                  className="w-full h-full object-cover"
                  fallbackTitle={selected.plate}
                />
              </div>
              <div className="col-span-7 flex flex-col gap-0.5 min-w-0">
                <span className="font-label text-[11px] font-semibold text-dark-on-surface-variant">
                  {selected.vehicleClass} · {selected.junctionLabel}
                </span>
                <span className="font-mono text-base sm:text-lg font-bold text-dark-on-surface tabular-nums truncate">
                  {selected.plate}
                </span>
                <span className="font-mono text-[11px] text-dark-on-surface-variant">
                  {selected.timestamp} · {selected.status}
                </span>
              </div>
            </div>

            {selected.notes && (
              <p className="font-body text-xs text-dark-on-surface-variant leading-relaxed">
                {selected.notes}
              </p>
            )}

            <footer className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={selected.status === 'Issued'}
                onClick={() => onIssueCitation(selected.id)}
                className="btn-glass-primary flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {selected.status === 'Issued' ? 'Citation Issued' : 'Issue Citation'}
              </button>
              <button
                type="button"
                onClick={() => onDismissAlert(selected.id)}
                className="btn-glass inline-flex items-center justify-center px-4 py-2 rounded-lg font-label text-xs font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </footer>
          </article>
        )}

        {/* Live Violation Queue */}
        <div className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-lg font-bold text-dark-on-surface">
              Detection Queue
            </h2>
            <span className="font-mono text-xs font-semibold text-dark-secondary tabular-nums">
              {filteredQueue.length} active
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value as QueueFilter)}
              aria-label="Filter detection queue by violation rule"
              className="flex-1 px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-body text-xs text-dark-on-surface focus:outline-none focus:border-dark-primary"
            >
              <option value="all">All Violation Rules ({activeViolations.length})</option>
              {ALL_VIOLATION_TYPES.map((type) => {
                const count = activeViolations.filter((v) => v.violationType === type).length;
                return (
                  <option key={type} value={type}>
                    {type} ({count})
                  </option>
                );
              })}
            </select>
            {queueFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setQueueFilter('all')}
                className="px-3 py-2 rounded-lg border border-dark-outline-variant text-xs font-label font-semibold text-dark-on-surface-variant hover:text-dark-on-surface cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 max-h-[380px] overflow-y-auto pr-0.5">
            {filteredQueue.length === 0 ? (
              <p className="py-6 text-center font-body text-xs text-dark-on-surface-variant">
                No active detections match this rule filter.
              </p>
            ) : (
              filteredQueue.map((item) => {
                const isSelected = selected?.id === item.id;
                const meta = VIOLATION_META[item.violationType];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-3 rounded-lg border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-dark-primary bg-dark-surface-container'
                        : 'border-dark-outline-variant bg-dark-surface-container-low hover:bg-dark-surface-container'
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-mono text-xs font-semibold text-dark-on-surface tabular-nums truncate">
                        {item.plate}
                      </span>
                      <span className="font-body text-xs text-dark-on-surface-variant truncate">
                        {item.violationType} · {item.timestamp}
                      </span>
                    </div>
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
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>
    </div>
  );
};
