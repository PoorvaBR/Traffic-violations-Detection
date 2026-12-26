import React, { useMemo, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  CAMERAS,
  VIOLATION_META,
} from '../data/seed';
import { CameraId, ViolationRecord, ViolationType } from '../types';
import { downloadEvidenceCard } from '../utils/evidenceExport';
import { SafeImage } from './BrandMark';
import { CroppedImage } from './CroppedImage';

interface VehiclesLogViewProps {
  violations: ViolationRecord[];
  activeCamera: CameraId;
  filterByCamera: boolean;
  watchlistPlates: string[];
  onClearCameraFilter: () => void;
  onIssueCitation: (id: string) => void;
  onBatchDispatch: (ids: string[]) => void;
  onBatchDismiss: (ids: string[]) => void;
  onUpdatePlate: (id: string, nextPlate: string) => void;
  onToggleWatchlist: (plate: string) => void;
  onNotify: (message: string, tone?: 'success' | 'info' | 'warning') => void;
}

type LogCategoryFilter = 'all' | ViolationType;
type QuickMode = 'all' | 'pending' | 'repeat' | 'watchlist' | 'high';

export const VehiclesLogView: React.FC<VehiclesLogViewProps> = ({
  violations,
  activeCamera,
  filterByCamera,
  watchlistPlates,
  onClearCameraFilter,
  onIssueCitation,
  onBatchDispatch,
  onBatchDismiss,
  onUpdatePlate,
  onToggleWatchlist,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<LogCategoryFilter>('all');
  const [quickMode, setQuickMode] = useState<QuickMode>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [plateDraft, setPlateDraft] = useState('');
  const [isExportingCard, setIsExportingCard] = useState(false);

  const watchSet = useMemo(
    () => new Set(watchlistPlates.map((p) => p.toUpperCase())),
    [watchlistPlates],
  );

  const activeRows = useMemo(
    () => violations.filter((v) => v.status !== 'Dismissed'),
    [violations],
  );

  const plateCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const v of activeRows) {
      const norm = v.plate.trim().toUpperCase();
      if (norm && norm !== 'UNREADABLE' && norm !== 'MISSING') {
        map[norm] = (map[norm] ?? 0) + 1;
      }
    }
    return map;
  }, [activeRows]);

  const repeatCount = useMemo(
    () => activeRows.filter((v) => (plateCounts[v.plate.trim().toUpperCase()] ?? 0) > 1).length,
    [activeRows, plateCounts],
  );

  const watchlistHitCount = useMemo(
    () => activeRows.filter((v) => watchSet.has(v.plate.trim().toUpperCase())).length,
    [activeRows, watchSet],
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRows.filter((row) => {
      const normPlate = row.plate.trim().toUpperCase();
      const matchSearch =
        !q ||
        row.plate.toLowerCase().includes(q) ||
        row.vehicleClass.toLowerCase().includes(q) ||
        row.violationType.toLowerCase().includes(q);
      const matchType = categoryFilter === 'all' || row.violationType === categoryFilter;
      const matchCam = !filterByCamera || row.cameraId === activeCamera;
      const matchQuick =
        quickMode === 'all'
          ? true
          : quickMode === 'pending'
            ? row.status === 'Pending'
            : quickMode === 'repeat'
              ? (plateCounts[normPlate] ?? 0) > 1
              : quickMode === 'watchlist'
                ? watchSet.has(normPlate)
                : VIOLATION_META[row.violationType].severity === 'High';
      return matchSearch && matchType && matchCam && matchQuick;
    });
  }, [activeRows, search, categoryFilter, filterByCamera, activeCamera, quickMode, plateCounts, watchSet]);

  const inspectedRecord = inspectId
    ? violations.find((v) => v.id === inspectId) ?? null
    : null;

  const openInspectModal = (row: ViolationRecord) => {
    setInspectId(row.id);
    setPlateDraft(row.plate);
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((r) => selectedIds.includes(r.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleRows.map((r) => r.id));
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Plate OCR',
      'Vehicle',
      'Violation',
      'Category',
      'Severity',
      'Junction',
      'Confidence',
      'Timestamp',
      'Status',
      'Fine',
      'Watchlist',
    ];
    const lines = [
      headers.join(','),
      ...visibleRows.map((r) => {
        const meta = VIOLATION_META[r.violationType];
        return [
          r.plate,
          r.vehicleClass,
          r.violationType,
          meta.category,
          meta.severity,
          r.junctionLabel,
          `${r.confidence.toFixed(1)}%`,
          r.timestamp,
          r.status,
          r.fine,
          watchSet.has(r.plate.trim().toUpperCase()) ? 'YES' : 'NO',
        ]
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'roadguard-detected-vehicles.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${visibleRows.length} vehicle log rows to CSV.`, 'success');
  };

  const handleExportJson = () => {
    const payload = visibleRows.map((r) => ({
      id: r.id,
      plate: r.plate,
      vehicleClass: r.vehicleClass,
      violationType: r.violationType,
      category: VIOLATION_META[r.violationType].category,
      severity: VIOLATION_META[r.violationType].severity,
      junction: r.junctionLabel,
      confidence: r.confidence,
      timestamp: r.timestamp,
      status: r.status,
      fine: r.fine,
      watchlist: watchSet.has(r.plate.trim().toUpperCase()),
      notes: r.notes || '',
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'roadguard-detected-vehicles.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${visibleRows.length} records to JSON.`, 'success');
  };

  const handleDispatchAll = () => {
    const pendingIds = visibleRows
      .filter((r) => r.status === 'Pending')
      .map((r) => r.id);
    if (pendingIds.length === 0) {
      onNotify('All visible violations are already issued.', 'info');
      return;
    }
    onBatchDispatch(pendingIds);
  };

  const handleDownloadEvidence = async (record: ViolationRecord) => {
    setIsExportingCard(true);
    try {
      await downloadEvidenceCard(
        record,
        CAMERAS[record.cameraId].feedImage,
        watchSet.has(record.plate.trim().toUpperCase()),
      );
      onNotify(`Downloaded evidence sheet for ${record.plate}.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to export evidence sheet.',
        'warning',
      );
    } finally {
      setIsExportingCard(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-5">
      {/* Quick View Mode Tabs + Bulk Selection Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant gap-1">
          {(
            [
              { id: 'all', label: `All (${activeRows.length})` },
              { id: 'pending', label: `Pending (${activeRows.filter((r) => r.status === 'Pending').length})` },
              { id: 'repeat', label: `Repeat (${repeatCount})` },
              { id: 'watchlist', label: `Watchlist (${watchlistHitCount})` },
              { id: 'high', label: 'High Severity' },
            ] as Array<{ id: QuickMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setQuickMode(tab.id);
                setSelectedIds([]);
              }}
              className={`px-3 py-1.5 rounded-[6px] font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                quickMode === tab.id
                  ? 'bg-dark-surface-container-high text-dark-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-dark-on-surface-variant tabular-nums">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => {
                onBatchDispatch(selectedIds);
                setSelectedIds([]);
              }}
              className="px-3 py-1.5 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container cursor-pointer"
            >
              Issue Selected
            </button>
            <button
              type="button"
              onClick={() => {
                onBatchDismiss(selectedIds);
                setSelectedIds([]);
              }}
              className="px-3 py-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-secondary font-label text-xs font-semibold hover:bg-dark-surface-container-high cursor-pointer"
            >
              Dismiss Selected
            </button>
          </div>
        )}
      </div>

      {/* Search & Filter Toolbar */}
      <div className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <span
              className="material-symbols-outlined text-[18px] text-dark-on-surface-variant absolute left-3 top-2.5"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search plate, vehicle, rule…"
              aria-label="Search detected vehicles log"
              className="pl-10 pr-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-mono text-xs text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:border-dark-primary w-56"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as LogCategoryFilter)}
            aria-label="Filter by violation rule"
            className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-body text-xs text-dark-on-surface focus:outline-none focus:border-dark-primary"
          >
            <option value="all">
              All {ALL_VIOLATION_TYPES.length} Violation Rules ({activeRows.length})
            </option>
            {ALL_VIOLATION_TYPES.map((type) => {
              const count = activeRows.filter((v) => v.violationType === type).length;
              return (
                <option key={type} value={type}>
                  {type} · {VIOLATION_META[type].category} ({count})
                </option>
              );
            })}
          </select>

          {categoryFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className="font-mono text-xs text-dark-on-surface-variant hover:text-dark-on-surface cursor-pointer whitespace-nowrap"
            >
              Clear rule
            </button>
          )}

          {filterByCamera && (
            <button
              type="button"
              onClick={onClearCameraFilter}
              className="font-mono text-xs text-dark-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Showing {CAMERAS[activeCamera].shortLabel} · Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDispatchAll}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              send
            </span>
            <span>Dispatch All Pending</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:bg-dark-surface-container-high transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              download
            </span>
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:bg-dark-surface-container-high transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              data_object
            </span>
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Detected Vehicles Table */}
      <div className="w-full overflow-x-auto rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low">
        <table className="w-full text-left border-collapse min-w-[920px]">
          <thead className="bg-dark-surface-container border-b border-dark-outline-variant">
            <tr>
              <th scope="col" className="pl-4 pr-2 py-3 w-10">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all visible violations"
                  className="h-4 w-4 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary cursor-pointer"
                />
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Plate OCR
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Vehicle
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Violation
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Severity
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Junction
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant text-right">
                Confidence
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Timestamp
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                Status
              </th>
              <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant text-right">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dark-outline-variant">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-4 py-12 text-center font-body text-sm text-dark-on-surface-variant"
                >
                  No detected vehicles match the current search or filter.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const meta = VIOLATION_META[row.violationType];
                const normPlate = row.plate.trim().toUpperCase();
                const repeatHits = plateCounts[normPlate] ?? 0;
                const isWatched = watchSet.has(normPlate);
                const isChecked = selectedIds.includes(row.id);

                return (
                  <tr
                    key={row.id}
                    onClick={() => openInspectModal(row)}
                    className={`hover:bg-dark-surface-container transition-colors cursor-pointer ${
                      isChecked ? 'bg-dark-surface-container/70' : ''
                    }`}
                  >
                    <td
                      className="pl-4 pr-2 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectRow(row.id)}
                        aria-label={`Select violation ${row.plate}`}
                        className="h-4 w-4 rounded border-dark-outline-variant bg-dark-surface-container accent-dark-primary cursor-pointer"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-16 h-10 rounded-[6px] border border-dark-outline-variant overflow-hidden shrink-0 bg-dark-surface-container-lowest">
                          <CroppedImage
                            src={row.imageUrl || CAMERAS[row.cameraId].feedImage}
                            box={row.box}
                            alt={`Cropped ${row.violationType} detection for ${row.plate}`}
                            className="w-full h-full object-cover"
                            fallbackTitle={row.plate}
                          />
                        </div>
                        <div className="flex flex-col">
                          <span className="font-mono text-xs font-semibold text-dark-on-surface tabular-nums whitespace-nowrap">
                            {row.plate}
                          </span>
                          {(isWatched || repeatHits > 1) && (
                            <span className="font-mono text-[10px] text-dark-secondary whitespace-nowrap">
                              {isWatched ? 'WATCHLIST' : ''}
                              {isWatched && repeatHits > 1 ? ' · ' : ''}
                              {repeatHits > 1 ? `${repeatHits}x offender` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-body text-sm text-dark-on-surface whitespace-nowrap">
                      {row.vehicleClass}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="font-body text-sm text-dark-on-surface">
                          {row.violationType}
                        </span>
                        <span className="font-body text-[11px] text-dark-on-surface-variant">
                          {meta.category} · {row.fine}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-label text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          meta.severity === 'High'
                            ? 'text-dark-secondary'
                            : meta.severity === 'Medium'
                              ? 'text-amber-300'
                              : 'text-dark-primary'
                        }
                      >
                        {meta.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-body text-xs text-dark-on-surface-variant whitespace-nowrap">
                      {row.junctionLabel}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-dark-primary tabular-nums text-right whitespace-nowrap">
                      {row.confidence.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                      {row.timestamp}
                    </td>
                    <td className="px-4 py-3 font-label text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          row.status === 'Issued' ? 'text-emerald-400' : 'text-amber-300'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {row.status === 'Pending' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onIssueCitation(row.id);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer"
                        >
                          Issue
                        </button>
                      ) : (
                        <span className="font-label text-xs font-semibold text-dark-on-surface-variant">
                          Synced
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Evidence & E-Challan Review Modal */}
      {inspectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-dark-surface-container-lowest/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="citation-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectId(null);
          }}
        >
          <div className="w-full max-w-2xl rounded-[18px] border border-dark-outline-variant bg-dark-surface-container-low shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-dark-outline-variant flex items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2
                  id="citation-modal-title"
                  className="font-headline text-2xl font-bold text-dark-on-surface"
                >
                  Evidence &amp; E-Challan Review
                </h2>
                <span className="font-mono text-xs font-semibold text-dark-secondary">
                  · {inspectedRecord.violationType}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectId(null)}
                aria-label="Close evidence review"
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="p-6 flex flex-col gap-5">
              <div className="relative rounded-[12px] overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest">
                <div className="relative w-full">
                  <SafeImage
                    src={inspectedRecord.imageUrl || CAMERAS[inspectedRecord.cameraId].feedImage}
                    alt={`Evidence frame for ${inspectedRecord.plate}`}
                    className="block w-full h-auto"
                    fallbackTitle={inspectedRecord.junctionLabel}
                  />
                  {inspectedRecord.box && (
                    <div
                      style={{
                        top: `${inspectedRecord.box.top}%`,
                        left: `${inspectedRecord.box.left}%`,
                        width: `${inspectedRecord.box.width}%`,
                        height: `${inspectedRecord.box.height}%`,
                      }}
                      className="absolute border-2 border-dark-secondary rounded-[6px] pointer-events-none"
                    />
                  )}
                  <div className="absolute top-3 left-3 px-3 py-1 rounded-lg bg-dark-surface-container-lowest/90 text-dark-on-surface font-mono text-xs tabular-nums">
                    {inspectedRecord.junctionLabel.toUpperCase()} · {inspectedRecord.timestamp}
                  </div>
                  <div className="absolute bottom-3 right-3 px-3 py-1 rounded-lg bg-dark-secondary text-dark-on-secondary font-mono text-xs font-semibold tabular-nums">
                    {inspectedRecord.confidence.toFixed(1)}% match
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center rounded-[12px] border border-dark-outline-variant bg-dark-surface-container p-4">
                <div className="flex items-center gap-3">
                  <div className="w-28 h-16 rounded-[6px] border border-dark-outline-variant overflow-hidden shrink-0 bg-dark-surface-container-lowest">
                    <CroppedImage
                      src={inspectedRecord.imageUrl || CAMERAS[inspectedRecord.cameraId].feedImage}
                      box={inspectedRecord.box}
                      alt={`Cropped evidence for ${inspectedRecord.plate}`}
                      className="w-full h-full object-cover"
                      fallbackTitle={inspectedRecord.plate}
                    />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0 flex-1">
                    <label
                      htmlFor="ocr-plate-edit"
                      className="font-label text-[11px] font-semibold text-dark-on-surface-variant"
                    >
                      PaddleOCR Plate (editable)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="ocr-plate-edit"
                        type="text"
                        value={plateDraft}
                        onChange={(e) => setPlateDraft(e.target.value.toUpperCase())}
                        className="w-full px-2 py-1 rounded-[6px] border border-dark-outline-variant bg-dark-surface-container-low font-mono text-sm font-bold text-dark-on-surface focus:outline-none focus:border-dark-primary"
                      />
                      {plateDraft.trim() !== inspectedRecord.plate && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = plateDraft.trim().toUpperCase();
                            if (next) {
                              onUpdatePlate(inspectedRecord.id, next);
                            }
                          }}
                          className="px-2 py-1 rounded-[6px] bg-dark-primary text-dark-on-primary font-label text-[11px] font-semibold cursor-pointer shrink-0"
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-[11px] font-semibold text-dark-on-surface-variant">
                      Vehicle / Severity
                    </span>
                    <span className="font-body text-xs text-dark-on-surface">
                      {inspectedRecord.vehicleClass} ·{' '}
                      {VIOLATION_META[inspectedRecord.violationType].severity}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-[11px] font-semibold text-dark-on-surface-variant">
                      Challan Fine
                    </span>
                    <span className="font-mono text-sm font-semibold text-dark-secondary tabular-nums">
                      {inspectedRecord.fine}
                    </span>
                  </div>
                </div>
              </div>

              {inspectedRecord.notes && (
                <p className="font-body text-xs text-dark-on-surface-variant">
                  Note: {inspectedRecord.notes}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(inspectedRecord.plate)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border font-label text-xs font-semibold cursor-pointer transition-colors ${
                      watchSet.has(inspectedRecord.plate.trim().toUpperCase())
                        ? 'border-dark-secondary bg-dark-secondary/15 text-dark-secondary'
                        : 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface hover:border-dark-secondary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {watchSet.has(inspectedRecord.plate.trim().toUpperCase())
                        ? 'flag'
                        : 'outlined_flag'}
                    </span>
                    <span>
                      {watchSet.has(inspectedRecord.plate.trim().toUpperCase())
                        ? 'On Watchlist'
                        : 'Flag Watchlist'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isExportingCard}
                    onClick={() => void handleDownloadEvidence(inspectedRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary cursor-pointer disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      badge
                    </span>
                    <span>{isExportingCard ? 'Exporting…' : 'Download Evidence Card'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInspectId(null)}
                    className="px-4 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:bg-dark-surface-container-high cursor-pointer"
                  >
                    Close
                  </button>
                  {inspectedRecord.status === 'Pending' && (
                    <button
                      type="button"
                      onClick={() => {
                        onIssueCitation(inspectedRecord.id);
                        setInspectId(null);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        send
                      </span>
                      <span>Dispatch E-Challan</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
