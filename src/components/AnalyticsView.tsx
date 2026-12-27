import React, { useMemo, useState } from 'react';
import {
  ALL_VIOLATION_TYPES,
  ANALYTICS_DATASETS,
  BASE_HISTORICAL_COUNTS,
  CAMERAS,
  CATEGORY_COLORS,
  VIOLATION_CATEGORIES,
  VIOLATION_META,
} from '../data/seed';
import {
  EnforcementBriefing,
  ViolationCategory,
  ViolationRecord,
  ViolationType,
} from '../types';
import { apiUrl } from '../utils/api';

interface AnalyticsViewProps {
  violations: ViolationRecord[];
  watchlistPlates: string[];
  onNotify: (message: string, tone?: 'success' | 'info' | 'warning') => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  violations,
  watchlistPlates,
  onNotify,
}) => {
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [briefing, setBriefing] = useState<EnforcementBriefing | null>(null);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [isGeneratingBriefing, setIsGeneratingBriefing] = useState(false);

  const data = ANALYTICS_DATASETS[range];
  const slotWidth = 600 / data.length;
  const barW = Math.min(44, slotWidth * 0.45);
  const baseY = 210;

  const {
    countsByType,
    countsByCategory,
    totalViolations,
    totalFineValue,
    pendingCount,
    junctionStats,
    repeatOffenders,
  } = useMemo(() => {
    const typeCounts = { ...BASE_HISTORICAL_COUNTS } as Record<ViolationType, number>;
    const active = violations.filter((v) => v.status !== 'Dismissed');
    const plateMap: Record<string, number> = {};
    const jStats = {
      silkboard: { count: 0, pending: 0, fine: 0 },
      mgroad: { count: 0, pending: 0, fine: 0 },
    };

    for (const v of active) {
      typeCounts[v.violationType] = (typeCounts[v.violationType] ?? 0) + 1;
      const j = jStats[v.cameraId];
      if (j) {
        j.count += 1;
        if (v.status === 'Pending') j.pending += 1;
        j.fine += VIOLATION_META[v.violationType].fineAmount;
      }
      const norm = v.plate.trim().toUpperCase();
      if (norm && norm !== 'UNREADABLE' && norm !== 'MISSING') {
        plateMap[norm] = (plateMap[norm] ?? 0) + 1;
      }
    }

    const catCounts: Record<ViolationCategory, number> = {
      Safety: 0,
      'Lane & Signal': 0,
      'Speed & Driving': 0,
      'Parking & Zone': 0,
      'Vehicle & Plate': 0,
    };

    let sum = 0;
    let fineSum = 0;
    for (const type of ALL_VIOLATION_TYPES) {
      const c = typeCounts[type];
      sum += c;
      fineSum += c * VIOLATION_META[type].fineAmount;
      catCounts[VIOLATION_META[type].category] += c;
    }

    const repeats = Object.entries(plateMap)
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      countsByType: typeCounts,
      countsByCategory: catCounts,
      totalViolations: sum,
      totalFineValue: fineSum,
      pendingCount: active.filter((v) => v.status === 'Pending').length,
      junctionStats: jStats,
      repeatOffenders: repeats,
    };
  }, [violations]);

  const handleGenerateBriefing = async () => {
    setBriefingError(null);
    setIsGeneratingBriefing(true);
    try {
      const response = await fetch(apiUrl('/api/enforcement-briefing'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          totalViolations,
          pendingCount,
          totalFineValue,
          repeatOffenders: repeatOffenders.map(([plate, count]) => ({ plate, count })),
          byType: countsByType,
          byJunction: {
            [CAMERAS.silkboard.junctionName]: junctionStats.silkboard,
            [CAMERAS.mgroad.junctionName]: junctionStats.mgroad,
          },
        }),
      });
      const payload = (await response.json()) as EnforcementBriefing & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || 'Could not generate shift briefing.');
      }
      setBriefing(payload);
      onNotify('Live enforcement briefing ready.', 'success');
    } catch (err) {
      setBriefingError(err instanceof Error ? err.message : 'Unable to generate briefing.');
    } finally {
      setIsGeneratingBriefing(false);
    }
  };

  const circumference = 2 * Math.PI * 62;
  let runningOffset = 0;
  const donutSegments = VIOLATION_CATEGORIES.map((cat) => {
    const share = totalViolations > 0 ? countsByCategory[cat] / totalViolations : 0;
    const stroke = circumference * share;
    const segment = {
      category: cat,
      stroke,
      offset: -runningOffset,
      color: CATEGORY_COLORS[cat],
      count: countsByCategory[cat],
      pct: Math.round(share * 100),
    };
    runningOffset += stroke;
    return segment;
  });

  const maxBucketSum = Math.max(
    1,
    ...data.map(
      (d) => d.safety + d.laneSignal + d.speedDriving + d.parkingZone + d.vehiclePlate,
    ),
  );
  const scaleY = 175 / maxBucketSum;

  const maxJunctionCount = Math.max(1, junctionStats.silkboard.count, junctionStats.mgroad.count);

  const riskBadgeClass =
    briefing?.riskLevel === 'Critical'
      ? 'bg-dark-error-container text-dark-on-error-container'
      : briefing?.riskLevel === 'High'
        ? 'bg-dark-secondary text-dark-on-secondary'
        : briefing?.riskLevel === 'Elevated'
          ? 'bg-amber-400/20 text-amber-300'
          : 'bg-dark-primary/20 text-dark-primary';

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <article className="h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col justify-between gap-2">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
              Total Violations
            </h2>
            <span className="material-symbols-outlined text-[18px] text-dark-secondary" aria-hidden="true">
              trending_up
            </span>
          </header>
          <div>
            <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
              {totalViolations.toLocaleString('en-IN')}
            </p>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Across Silk Board &amp; MG Road
            </p>
          </div>
        </article>

        <article className="h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col justify-between gap-2">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
              Violation Rules Covered
            </h2>
            <span className="material-symbols-outlined text-[18px] text-dark-primary" aria-hidden="true">
              rule
            </span>
          </header>
          <div>
            <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
              {ALL_VIOLATION_TYPES.length} / {ALL_VIOLATION_TYPES.length}
            </p>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              5 enforcement categories
            </p>
          </div>
        </article>

        <article className="h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col justify-between gap-2">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
              Pending E-Challans
            </h2>
            <span className="material-symbols-outlined text-[18px] text-amber-300" aria-hidden="true">
              pending_actions
            </span>
          </header>
          <div>
            <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
              {pendingCount}
            </p>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              {watchlistPlates.length} watchlist plate{watchlistPlates.length === 1 ? '' : 's'} tracked
            </p>
          </div>
        </article>

        <article className="h-full rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 flex flex-col justify-between gap-2">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-label text-xs font-semibold text-dark-on-surface-variant">
              Total E-Challan Value
            </h2>
            <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
              payments
            </span>
          </header>
          <div>
            <p className="font-headline text-3xl font-bold text-dark-on-surface tabular-nums leading-tight">
              ₹{totalFineValue.toLocaleString('en-IN')}
            </p>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Estimated cumulative penalties
            </p>
          </div>
        </article>
      </section>

      {/* Automated Shift Enforcement Briefing */}
      <section className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                Shift Enforcement Briefing
              </h2>
              {briefing && (
                <span className={`px-2.5 py-0.5 rounded-[4px] font-mono text-[11px] font-semibold ${riskBadgeClass}`}>
                  {briefing.riskLevel.toUpperCase()} RISK
                </span>
              )}
            </div>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Generate patrol deployment, signal timing, and backlog clearance priorities from live log data
            </p>
          </div>

          <button
            type="button"
            disabled={isGeneratingBriefing}
            onClick={() => void handleGenerateBriefing()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-primary-container hover:text-dark-on-primary-container transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              summarize
            </span>
            <span>{isGeneratingBriefing ? 'Generating…' : briefing ? 'Refresh Briefing' : 'Generate Briefing'}</span>
          </button>
        </header>

        {briefingError && (
          <div className="p-3 rounded-lg bg-dark-error-container text-dark-on-error-container font-body text-xs">
            {briefingError}
          </div>
        )}

        {briefing && (
          <div className="flex flex-col gap-4 border-t border-dark-outline-variant pt-4">
            <div>
              <h3 className="font-headline text-lg font-bold text-dark-on-surface">
                {briefing.headline}
              </h3>
              <p className="font-body text-sm text-dark-on-surface-variant mt-1 leading-relaxed">
                {briefing.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2.5">
                <h4 className="font-mono text-xs font-semibold text-dark-primary">
                  HOTSPOT CORRIDORS
                </h4>
                {briefing.hotspots.map((spot, idx) => (
                  <div
                    key={`${spot.corridor}-${idx}`}
                    className="p-3 rounded-lg border border-dark-outline-variant bg-dark-surface-container"
                  >
                    <p className="font-body text-xs font-semibold text-dark-on-surface">
                      {spot.corridor} · <span className="text-dark-secondary">{spot.focusRule}</span>
                    </p>
                    <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                      {spot.recommendation}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-2.5">
                <h4 className="font-mono text-xs font-semibold text-dark-primary">
                  PRIORITY ACTIONS
                </h4>
                <ol className="flex flex-col gap-2 list-decimal list-inside">
                  {briefing.priorityActions.map((action, idx) => (
                    <li
                      key={idx}
                      className="p-3 rounded-lg border border-dark-outline-variant bg-dark-surface-container font-body text-xs text-dark-on-surface leading-relaxed"
                    >
                      {action}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Corridor Comparison + Repeat Offenders */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <article className="lg:col-span-7 rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-4">
          <div>
            <h2 className="font-headline text-xl font-bold text-dark-on-surface">
              Corridor Load Comparison
            </h2>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Active log volume, pending citations, and assessed fines by junction
            </p>
          </div>
          <div className="flex flex-col gap-4">
            {(['silkboard', 'mgroad'] as const).map((camId) => {
              const s = junctionStats[camId];
              const pct = Math.round((s.count / maxJunctionCount) * 100);
              return (
                <div key={camId} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-body text-sm font-semibold text-dark-on-surface">
                      {CAMERAS[camId].junctionName}
                    </span>
                    <span className="font-mono text-xs text-dark-on-surface-variant tabular-nums">
                      {s.count} cases · {s.pending} pending · ₹{s.fine.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-dark-surface-container overflow-hidden">
                    <div
                      className={`animate-bar-x h-full rounded-full transition-all ${
                        camId === 'silkboard'
                          ? 'bg-gradient-to-r from-dark-secondary-container to-dark-secondary'
                          : 'bg-gradient-to-r from-dark-primary-container to-dark-primary'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>

        <article className="card-lift lg:col-span-5 rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                Repeat Offenders
              </h2>
              <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                Plates appearing multiple times in the active log
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-dark-secondary tabular-nums">
              {repeatOffenders.length} flagged
            </span>
          </div>

          {repeatOffenders.length === 0 ? (
            <p className="py-4 font-body text-xs text-dark-on-surface-variant">
              No duplicate plates detected yet. Scan additional photos or video frames to surface
              repeat offenders automatically.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {repeatOffenders.map(([plate, count]) => (
                <div
                  key={plate}
                  className="px-3 py-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container flex items-center justify-between gap-3"
                >
                  <span className="font-mono text-xs font-semibold text-dark-on-surface tabular-nums">
                    {plate}
                  </span>
                  <span className="font-mono text-xs font-semibold text-dark-secondary tabular-nums">
                    {count} violations
                  </span>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      {/* Charts Grid: 8-col Stacked Bar Trend + 4-col Donut Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-headline text-xl font-bold text-dark-on-surface">
                Violation Trends by Category
              </h2>
              <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
                Stacked detections across all {ALL_VIOLATION_TYPES.length} violation rules grouped into 5 categories
              </p>
            </div>
            <div className="inline-flex items-center p-1 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant gap-1">
              <button
                type="button"
                onClick={() => setRange('7d')}
                className={`px-3 py-1.5 rounded-[6px] font-label text-xs font-semibold transition-colors cursor-pointer ${
                  range === '7d'
                    ? 'bg-dark-surface-container-low text-dark-primary shadow-sm'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                7 Days
              </button>
              <button
                type="button"
                onClick={() => setRange('30d')}
                className={`px-3 py-1.5 rounded-[6px] font-label text-xs font-semibold transition-colors cursor-pointer ${
                  range === '30d'
                    ? 'bg-dark-surface-container-low text-dark-primary shadow-sm'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                30 Days
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              {VIOLATION_CATEGORIES.map((cat) => (
                <div key={cat} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px]"
                    style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                    aria-hidden="true"
                  />
                  <span className="font-label text-[11px] font-semibold text-dark-on-surface-variant whitespace-nowrap">
                    {cat}
                  </span>
                </div>
              ))}
            </div>

            {hoveredIdx !== null && data[hoveredIdx] && (
              <span className="font-mono text-[11px] text-dark-on-surface tabular-nums">
                {data[hoveredIdx].label}:{' '}
                {data[hoveredIdx].safety +
                  data[hoveredIdx].laneSignal +
                  data[hoveredIdx].speedDriving +
                  data[hoveredIdx].parkingZone +
                  data[hoveredIdx].vehiclePlate}{' '}
                total
              </span>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              key={range}
              viewBox="0 0 680 250"
              className="w-full h-64"
              role="img"
              aria-label={`${range === '7d' ? '7-day' : '30-day'} traffic violation stacked bar chart`}
            >
              <line x1="44" y1="35" x2="660" y2="35" stroke="#464553" strokeDasharray="4 4" />
              <line x1="44" y1="93" x2="660" y2="93" stroke="#464553" strokeDasharray="4 4" />
              <line x1="44" y1="152" x2="660" y2="152" stroke="#464553" strokeDasharray="4 4" />
              <line x1="44" y1="210" x2="660" y2="210" stroke="#918F9E" />

              <text x="6" y="39" fill="#C8C4D5" fontFamily="Spline Sans Mono" fontSize="11">
                {maxBucketSum}
              </text>
              <text x="6" y="97" fill="#C8C4D5" fontFamily="Spline Sans Mono" fontSize="11">
                {Math.round((maxBucketSum * 2) / 3)}
              </text>
              <text x="10" y="156" fill="#C8C4D5" fontFamily="Spline Sans Mono" fontSize="11">
                {Math.round(maxBucketSum / 3)}
              </text>
              <text x="20" y="214" fill="#C8C4D5" fontFamily="Spline Sans Mono" fontSize="11">
                0
              </text>

              {data.map((d, idx) => {
                const x = 60 + idx * slotWidth + (slotWidth - barW) / 2;
                const h1 = d.safety * scaleY;
                const h2 = d.laneSignal * scaleY;
                const h3 = d.speedDriving * scaleY;
                const h4 = d.parkingZone * scaleY;
                const h5 = d.vehiclePlate * scaleY;
                const isHovered = hoveredIdx === idx;

                return (
                  <g
                    key={d.label}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.6}
                  >
                    <rect className="chart-bar" style={{ animationDelay: `${idx * 45}ms` }} x={x} y={baseY - h1} width={barW} height={h1} fill={CATEGORY_COLORS.Safety} />
                    <rect className="chart-bar" style={{ animationDelay: `${idx * 45 + 30}ms` }} x={x} y={baseY - h1 - h2} width={barW} height={h2} fill={CATEGORY_COLORS['Lane & Signal']} />
                    <rect className="chart-bar" style={{ animationDelay: `${idx * 45 + 60}ms` }} x={x} y={baseY - h1 - h2 - h3} width={barW} height={h3} fill={CATEGORY_COLORS['Speed & Driving']} />
                    <rect className="chart-bar" style={{ animationDelay: `${idx * 45 + 90}ms` }} x={x} y={baseY - h1 - h2 - h3 - h4} width={barW} height={h4} fill={CATEGORY_COLORS['Parking & Zone']} />
                    <rect className="chart-bar" style={{ animationDelay: `${idx * 45 + 120}ms` }} x={x} y={baseY - h1 - h2 - h3 - h4 - h5} width={barW} height={h5} rx={3} fill={CATEGORY_COLORS['Vehicle & Plate']} />
                    <text
                      x={x + barW / 2}
                      y={232}
                      textAnchor="middle"
                      fill="#C8C4D5"
                      fontFamily="Spline Sans Mono"
                      fontSize="12"
                    >
                      {d.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Right 4 Columns: Category Mix Donut */}
        <div className="lg:col-span-4 rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="font-headline text-xl font-bold text-dark-on-surface">
              Category Mix
            </h2>
            <p className="font-body text-xs text-dark-on-surface-variant mt-0.5">
              Distribution of all {ALL_VIOLATION_TYPES.length} violation types
            </p>
          </div>

          <div className="flex items-center justify-center py-1">
            <svg
              width="176"
              height="176"
              viewBox="0 0 176 176"
              role="img"
              aria-label="Violation category breakdown donut chart"
            >
              <circle cx="88" cy="88" r="62" fill="none" stroke="#2A2931" strokeWidth="20" />
              {donutSegments.map((seg, idx) => (
                <circle
                  key={seg.category}
                  cx="88"
                  cy="88"
                  r="62"
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="20"
                  strokeDasharray={`${seg.stroke} ${circumference}`}
                  strokeDashoffset={seg.offset}
                  transform="rotate(-90 88 88)"
                  className="animate-donut-draw cursor-pointer"
                  style={{ animationDelay: `${idx * 75}ms` }}
                />
              ))}
              <text
                x="88"
                y="84"
                textAnchor="middle"
                fill="#E4E1EB"
                fontFamily="Spline Sans Mono"
                fontSize="21"
                fontWeight="700"
              >
                {totalViolations.toLocaleString('en-IN')}
              </text>
              <text
                x="88"
                y="104"
                textAnchor="middle"
                fill="#C8C4D5"
                fontFamily="Montserrat"
                fontSize="11"
                fontWeight="600"
              >
                TOTAL
              </text>
            </svg>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-dark-outline-variant pt-4">
            {donutSegments.map((seg) => (
              <div key={seg.category} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-body text-xs text-dark-on-surface">
                  <span
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  {seg.category}
                </span>
                <span className="font-mono text-xs text-dark-on-surface-variant tabular-nums">
                  {seg.count} ({seg.pct}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Complete Breakdown Table */}
      <section className="rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-low overflow-hidden">
        <header className="px-5 py-4 border-b border-dark-outline-variant flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-xl font-bold text-dark-on-surface">
              All {ALL_VIOLATION_TYPES.length} Violation Types Breakdown
            </h2>
            <p className="font-body text-xs text-dark-on-surface-variant">
              Live totals combining corridor history and newly detected events
            </p>
          </div>
        </header>

        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead className="bg-dark-surface-container border-b border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                  Violation Rule
                </th>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                  Category
                </th>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant">
                  Severity
                </th>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant text-right">
                  Fine Rate
                </th>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant text-right">
                  Cases
                </th>
                <th scope="col" className="px-4 py-3 font-label text-xs font-semibold text-dark-on-surface-variant text-right">
                  Share
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-outline-variant">
              {ALL_VIOLATION_TYPES.map((type) => {
                const meta = VIOLATION_META[type];
                const count = countsByType[type];
                const pct = totalViolations > 0 ? ((count / totalViolations) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={type} className="hover:bg-dark-surface-container transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col">
                        <span className="font-body text-sm font-medium text-dark-on-surface">
                          {type}
                        </span>
                        <span className="font-body text-[11px] text-dark-on-surface-variant">
                          {meta.description}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-body text-xs text-dark-on-surface-variant whitespace-nowrap">
                      {meta.category}
                    </td>
                    <td className="px-4 py-2.5 font-label text-xs font-semibold whitespace-nowrap">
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
                    <td className="px-4 py-2.5 font-mono text-xs text-dark-on-surface tabular-nums text-right whitespace-nowrap">
                      {meta.fine}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-dark-primary tabular-nums text-right whitespace-nowrap">
                      {count}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-dark-on-surface-variant tabular-nums text-right whitespace-nowrap">
                      {pct}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
