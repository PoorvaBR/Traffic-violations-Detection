import React, { useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  DEFAULT_SETTINGS,
  VIOLATION_CATEGORIES,
  VIOLATION_META,
} from '../data/seed';
import { SystemSettings, ViolationType } from '../types';

interface SettingsViewProps {
  settings: SystemSettings;
  onSaveSettings: (next: SystemSettings) => void;
  onResetSettings: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSaveSettings,
  onResetSettings,
}) => {
  const [draft, setDraft] = useState<SystemSettings>(settings);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
  };

  const handleReset = () => {
    setDraft(DEFAULT_SETTINGS);
    onResetSettings();
  };

  const toggleViolationRule = (rule: ViolationType) => {
    setDraft((prev) => {
      const exists = prev.enabledViolations.includes(rule);
      if (exists && prev.enabledViolations.length === 1) {
        return prev;
      }
      const nextRules = exists
        ? prev.enabledViolations.filter((r) => r !== rule)
        : [...prev.enabledViolations, rule];
      return { ...prev, enabledViolations: nextRules };
    });
  };

  const enableAllRules = () => {
    setDraft((prev) => ({
      ...prev,
      enabledViolations: [...ALL_VIOLATION_TYPES],
    }));
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-4 sm:p-6 flex flex-col gap-6"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: YOLOv8 + OCR + RTSP */}
        <section className="lg:col-span-7 flex flex-col gap-6 min-w-0">
          <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
            <header className="flex items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
              <div>
                <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                  YOLOv8 &amp; PaddleOCR Engine
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  Configure detection thresholds and license plate OCR region
                </p>
              </div>
              <span
                className="material-symbols-outlined text-2xl text-dark-primary"
                aria-hidden="true"
              >
                neurology
              </span>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-semibold text-dark-on-surface">
                  Model Weights
                </span>
                <select
                  value={draft.modelWeights}
                  onChange={(e) => setDraft({ ...draft, modelWeights: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-body text-sm text-dark-on-surface focus:outline-none focus:border-dark-primary"
                >
                  <option>YOLOv8x-seg (High Accuracy)</option>
                  <option>YOLOv8m (Balanced)</option>
                  <option>YOLOv8n (Edge Low Latency)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-xs font-semibold text-dark-on-surface">
                  OCR Plate Region
                </span>
                <select
                  value={draft.ocrRegion}
                  onChange={(e) => setDraft({ ...draft, ocrRegion: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-body text-sm text-dark-on-surface focus:outline-none focus:border-dark-primary"
                >
                  <option>India ANPR (KA / MH / DL)</option>
                  <option>Global Alphanumeric</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-xs font-semibold text-dark-on-surface">
                    Confidence Threshold
                  </span>
                  <span className="font-mono text-xs font-semibold text-dark-primary tabular-nums">
                    {draft.confidenceThreshold}%
                  </span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={99}
                  value={draft.confidenceThreshold}
                  onChange={(e) =>
                    setDraft({ ...draft, confidenceThreshold: Number(e.target.value) })
                  }
                  className="accent-dark-primary cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-xs font-semibold text-dark-on-surface">
                    NMS IoU Threshold
                  </span>
                  <span className="font-mono text-xs font-semibold text-dark-primary tabular-nums">
                    {draft.nmsIouThreshold}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={80}
                  value={draft.nmsIouThreshold}
                  onChange={(e) =>
                    setDraft({ ...draft, nmsIouThreshold: Number(e.target.value) })
                  }
                  className="accent-dark-primary cursor-pointer"
                />
              </label>
            </div>
          </article>

          <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
            <header className="flex items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
              <div>
                <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                  RTSP Stream &amp; Capture
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  Control camera frame sampling and evidence clip retention
                </p>
              </div>
              <span
                className="material-symbols-outlined text-2xl text-dark-primary"
                aria-hidden="true"
              >
                settings_input_antenna
              </span>
            </header>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="font-headline text-base font-semibold text-dark-on-surface">
                  Auto-Save Violation Frame Crops
                </p>
                <p className="font-body text-xs text-dark-on-surface-variant">
                  Retain 1080p evidence frames with each logged violation record
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.autoSaveCrops}
                onChange={(e) => setDraft({ ...draft, autoSaveCrops: e.target.checked })}
                className="h-5 w-5 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="font-headline text-base font-semibold text-dark-on-surface">
                  Duplicate Plate Cooldown (30s)
                </p>
                <p className="font-body text-xs text-dark-on-surface-variant">
                  Prevent repeated citations for the same vehicle at one signal
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.duplicateCooldown}
                onChange={(e) => setDraft({ ...draft, duplicateCooldown: e.target.checked })}
                className="h-5 w-5 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary cursor-pointer shrink-0"
              />
            </label>
          </article>
        </section>

        {/* Right Column: FastAPI & Sync Endpoints + Reset */}
        <section className="lg:col-span-5 flex flex-col gap-6 min-w-0">
          <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
            <header className="flex items-center justify-between gap-3 border-b border-dark-outline-variant pb-4">
              <div>
                <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                  FastAPI &amp; Storage Sync
                </h2>
                <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                  Backend inference endpoint and project identifier
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-emerald-400 whitespace-nowrap">
                Healthy · 18 ms
              </span>
            </header>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-dark-on-surface">
                FastAPI Inference URL
              </span>
              <input
                type="url"
                value={draft.inferenceUrl}
                onChange={(e) => setDraft({ ...draft, inferenceUrl: e.target.value })}
                className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-mono text-xs text-dark-on-surface focus:outline-none focus:border-dark-primary"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-dark-on-surface">
                Corridor Project Ref
              </span>
              <input
                type="text"
                value={draft.projectRef}
                onChange={(e) => setDraft({ ...draft, projectRef: e.target.value })}
                className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-mono text-xs text-dark-on-surface focus:outline-none focus:border-dark-primary"
              />
            </label>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-dark-primary text-dark-on-primary font-label text-sm font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer"
            >
              Save Configuration
            </button>
          </article>

          <article className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-4">
            <h2 className="font-headline text-lg font-bold text-dark-secondary">
              Maintenance &amp; Reset
            </h2>
            <p className="font-body text-xs text-dark-on-surface-variant leading-relaxed">
              Restore default thresholds and enable all {ALL_VIOLATION_TYPES.length} violation
              rules without removing logged vehicle records.
            </p>
            <div>
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2 rounded-lg bg-dark-secondary text-dark-on-secondary font-label text-xs font-semibold hover:bg-dark-tertiary-container hover:text-dark-on-tertiary-container transition-colors cursor-pointer"
              >
                Reset Model Defaults
              </button>
            </div>
          </article>
        </section>
      </div>

      {/* Active Violation Detectors Matrix */}
      <section className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-dark-outline-variant pb-4">
          <div>
            <h2 className="font-headline text-xl font-bold text-dark-on-surface">
              Active Violation Detectors ({draft.enabledViolations.length} /{' '}
              {ALL_VIOLATION_TYPES.length})
            </h2>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Choose which traffic violation rules are enforced during live frame monitoring and
              uploaded media scans.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={enableAllRules}
              className="px-3.5 py-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary transition-colors cursor-pointer"
            >
              Enable All {ALL_VIOLATION_TYPES.length}
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer"
            >
              Apply Rules
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {VIOLATION_CATEGORIES.map((category) => {
            const rules = ALL_VIOLATION_TYPES.filter(
              (type) => VIOLATION_META[type].category === category,
            );
            return (
              <div key={category} className="flex flex-col gap-3">
                <h3 className="font-mono text-xs font-semibold text-dark-primary tracking-wide">
                  {category}
                </h3>
                <div className="flex flex-col gap-2">
                  {rules.map((rule) => {
                    const meta = VIOLATION_META[rule];
                    const enabled = draft.enabledViolations.includes(rule);
                    return (
                      <label
                        key={rule}
                        className="flex items-start justify-between gap-3 p-3 rounded-lg border border-dark-outline-variant bg-dark-surface-container hover:border-dark-primary/60 cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-body text-xs font-semibold text-dark-on-surface">
                            {rule}
                          </p>
                          <p className="font-mono text-[11px] text-dark-on-surface-variant mt-0.5">
                            {meta.severity} · {meta.fine}
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleViolationRule(rule)}
                          className="h-4 w-4 mt-0.5 rounded border-dark-outline-variant bg-dark-surface-container-low accent-dark-primary cursor-pointer shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </form>
  );
};
