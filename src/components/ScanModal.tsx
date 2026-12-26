import React, { useRef, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  CAMERAS,
  FINE_MAP,
  SAMPLE_SCAN_PRESETS,
} from '../data/seed';
import { CameraId, ViolationRecord, ViolationType } from '../types';
import { apiUrl } from '../utils/api';
import { compressImageToJpeg } from '../utils/evidenceExport';

interface ScanModalProps {
  open: boolean;
  activeCamera: CameraId;
  enabledViolations: ViolationType[];
  onClose: () => void;
  onAddViolations: (records: ViolationRecord[]) => void;
  onOpenFullScanner: () => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'warning') => void;
}

export const ScanModal: React.FC<ScanModalProps> = ({
  open,
  activeCamera,
  enabledViolations,
  onClose,
  onAddViolations,
  onOpenFullScanner,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [resultText, setResultText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  if (!open) return null;

  const formatNowIst = () => {
    const now = new Date();
    return `${now.toLocaleTimeString('en-IN', {
      hour12: false,
      timeZone: 'Asia/Kolkata',
    })} IST`;
  };

  const handleSampleScan = () => {
    setErrorText(null);
    setIsScanning(true);
    const preset = SAMPLE_SCAN_PRESETS[activeCamera];
    const enabledSet = new Set(enabledViolations);
    window.setTimeout(() => {
      const created: ViolationRecord[] = preset.detections
        .filter((d) => enabledSet.has(d.violationType))
        .map((d, idx) => ({
          id: `modal-${Date.now()}-${idx}`,
          plate: d.plate,
          vehicleClass: d.vehicleClass,
          violationType: d.violationType,
          cameraId: preset.cameraId,
          junctionLabel: CAMERAS[preset.cameraId].junctionName,
          confidence: d.confidence,
          timestamp: formatNowIst(),
          status: 'Pending',
          fine: FINE_MAP[d.violationType],
          imageUrl: preset.imageUrl,
          box: d.box,
          notes: d.notes,
          frameRef: d.frameRef,
        }));
      onAddViolations(created);
      setResultText(
        `Detected ${created.length} violation(s) across active rules and added them to the log.`,
      );
      setIsScanning(false);
      onNotify(`${created.length} sample detections added to log.`, 'success');
    }, 300);
  };

  const handleFileUpload = async (file: File) => {
    const isImg =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|avif|heic|heif|gif|bmp)$/i.test(file.name);
    if (!isImg) {
      setErrorText('Please choose an image frame (JPG, PNG, WebP, or AVIF) for instant inspection.');
      return;
    }
    setErrorText(null);
    setResultText(null);
    setIsScanning(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65000);

    try {
      const dataUrl = await compressImageToJpeg(file, 1280, 0.82);

      const res = await fetch(apiUrl('/api/scan-media'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          cameraLabel: CAMERAS[activeCamera].junctionName,
          enabledViolations,
        }),
        signal: controller.signal,
      });

      const payload = (await res.json()) as {
        error?: string;
        detections?: Array<{
          plate: string;
          vehicleClass: string;
          violationType: ViolationType;
          confidence: number;
          notes: string;
          box: NonNullable<ViolationRecord['box']>;
        }>;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Media scan request failed.');
      }

      const items = payload.detections ?? [];
      if (items.length === 0) {
        setResultText('No traffic violations detected in the uploaded frame.');
      } else {
        const created: ViolationRecord[] = items.map((d, idx) => ({
          id: `upload-${Date.now()}-${idx}`,
          plate: d.plate,
          vehicleClass: d.vehicleClass,
          violationType: d.violationType,
          cameraId: activeCamera,
          junctionLabel: CAMERAS[activeCamera].junctionName,
          confidence: d.confidence,
          timestamp: formatNowIst(),
          status: 'Pending',
          fine: FINE_MAP[d.violationType],
          imageUrl: dataUrl,
          box: d.box,
          notes: d.notes,
        }));
        onAddViolations(created);
        setResultText(
          `Detected ${created.length} violations (${created
            .map((c) => c.violationType)
            .slice(0, 4)
            .join(', ')}) and logged them.`,
        );
        onNotify(`${created.length} violation(s) extracted and logged.`, 'success');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorText('Request timed out after 65 seconds. Please try again.');
      } else {
        setErrorText(err instanceof Error ? err.message : 'Unable to scan media.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsScanning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-dark-surface-container-lowest/75 backdrop-blur-sm p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scan-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-6 shadow-2xl flex flex-col gap-5">
        <header className="flex items-center justify-between gap-4">
          <h2 id="scan-modal-title" className="font-headline text-xl font-bold text-dark-on-surface">
            Scan Traffic Video or Image
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scan dialog"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-dark-outline-variant text-dark-on-surface hover:bg-dark-surface-container cursor-pointer transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </header>

        <div className="p-6 rounded-[14px] border-2 border-dashed border-dark-outline-variant bg-dark-surface-container flex flex-col items-center text-center gap-4">
          <span className="material-symbols-outlined text-4xl text-dark-primary" aria-hidden="true">
            cloud_upload
          </span>
          <p className="font-body text-sm text-dark-on-surface max-w-sm">
            Checks {enabledViolations.length} of {ALL_VIOLATION_TYPES.length} enforcement rules
            across uploaded traffic photos or corridor sample clips.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileUpload(file);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer disabled:opacity-60"
            >
              {isScanning ? 'Analyzing…' : 'Upload Traffic Image'}
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={handleSampleScan}
              className="px-4 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-low text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary transition-colors cursor-pointer disabled:opacity-60"
            >
              Run Sample Clip Scan
            </button>
          </div>
        </div>

        {errorText && (
          <div className="p-3 rounded-lg bg-dark-error-container text-dark-on-error-container font-body text-xs">
            {errorText}
          </div>
        )}

        {resultText && (
          <div className="p-3 rounded-lg bg-success-container text-on-success-container font-body text-xs font-semibold">
            {resultText}
          </div>
        )}

        <footer className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullScanner();
            }}
            className="font-label text-xs font-semibold text-dark-primary hover:underline cursor-pointer"
          >
            Open full Video &amp; Image Scanner →
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:bg-dark-surface-container-high cursor-pointer"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
};
