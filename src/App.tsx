import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnalyticsView } from './components/AnalyticsView';
import { DashboardShell } from './components/DashboardShell';
import { LandingPage } from './components/LandingPage';
import { LiveMonitorView } from './components/LiveMonitorView';
import { MediaScannerView } from './components/MediaScannerView';
import { ScanModal } from './components/ScanModal';
import { SettingsView } from './components/SettingsView';
import { VehiclesLogView } from './components/VehiclesLogView';
import {
  ALL_VIOLATION_TYPES,
  DEFAULT_SETTINGS,
  INITIAL_VIOLATIONS,
} from './data/seed';
import {
  CameraId,
  PageView,
  SystemSettings,
  ToastNotice,
  ViolationRecord,
} from './types';

const STORAGE_VIOLATIONS_KEY = 'roadguard_violations_v4';
const STORAGE_SETTINGS_KEY = 'roadguard_settings_v3';
const STORAGE_WATCHLIST_KEY = 'roadguard_watchlist_v1';

const VIEW_TITLES: Record<Exclude<PageView, 'landing'>, string> = {
  live: 'Live Corridor Monitor',
  scanner: 'Video & Image Scanner',
  log: 'Detected Vehicles Log',
  analytics: 'Violation Analytics',
  settings: 'System Settings',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<PageView>('landing');
  const [activeCamera, setActiveCamera] = useState<CameraId>('silkboard');
  const [logCameraFilterActive, setLogCameraFilterActive] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [violations, setViolations] = useState<ViolationRecord[]>(() =>
    loadFromStorage<ViolationRecord[]>(STORAGE_VIOLATIONS_KEY, INITIAL_VIOLATIONS),
  );
  const [watchlistPlates, setWatchlistPlates] = useState<string[]>(() =>
    loadFromStorage<string[]>(STORAGE_WATCHLIST_KEY, []),
  );
  const [settings, setSettings] = useState<SystemSettings>(() => {
    const loaded = loadFromStorage<SystemSettings>(STORAGE_SETTINGS_KEY, DEFAULT_SETTINGS);
    return {
      ...DEFAULT_SETTINGS,
      ...loaded,
      enabledViolations:
        Array.isArray(loaded.enabledViolations) && loaded.enabledViolations.length > 0
          ? loaded.enabledViolations
          : [...ALL_VIOLATION_TYPES],
    };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_VIOLATIONS_KEY, JSON.stringify(violations));
    } catch {
      // Ignore quota issues (e.g., large data URL uploads)
    }
  }, [violations]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(watchlistPlates));
    } catch {
      // Ignore storage errors
    }
  }, [watchlistPlates]);

  const notify = useCallback(
    (message: string, tone: ToastNotice['tone'] = 'success') => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), message, tone });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2800);
    },
    [],
  );

  const handleCameraChange = (cameraId: CameraId) => {
    setActiveCamera(cameraId);
    if (activeView === 'log') {
      setLogCameraFilterActive(true);
    }
  };

  const handleIssueCitation = (id: string) => {
    const target = violations.find((v) => v.id === id);
    setViolations((prev) =>
      prev.map((v) => (v.id === id ? { ...v, status: 'Issued' } : v)),
    );
    if (target) {
      notify(`E-Challan for ${target.plate} (${target.violationType}) issued.`, 'success');
    }
  };

  const handleDismissAlert = (id: string) => {
    const target = violations.find((v) => v.id === id);
    setViolations((prev) =>
      prev.map((v) => (v.id === id ? { ...v, status: 'Dismissed' } : v)),
    );
    if (target) {
      notify(`Alert for ${target.plate} marked as dismissed.`, 'info');
    }
  };

  const handleBatchDispatch = (ids: string[]) => {
    const idSet = new Set(ids);
    setViolations((prev) =>
      prev.map((v) => (idSet.has(v.id) ? { ...v, status: 'Issued' } : v)),
    );
    notify(
      `Dispatched ${ids.length} pending e-challan${ids.length === 1 ? '' : 's'}.`,
      'success',
    );
  };

  const handleBatchDismiss = (ids: string[]) => {
    const idSet = new Set(ids);
    setViolations((prev) =>
      prev.map((v) => (idSet.has(v.id) ? { ...v, status: 'Dismissed' } : v)),
    );
    notify(
      `Dismissed ${ids.length} violation${ids.length === 1 ? '' : 's'}.`,
      'info',
    );
  };

  const handleUpdatePlate = (id: string, nextPlate: string) => {
    setViolations((prev) =>
      prev.map((v) => (v.id === id ? { ...v, plate: nextPlate } : v)),
    );
    notify(`Updated plate OCR to ${nextPlate}.`, 'success');
  };

  const handleToggleWatchlist = (plate: string) => {
    const normalized = plate.trim().toUpperCase();
    if (!normalized) return;
    setWatchlistPlates((prev) => {
      const exists = prev.includes(normalized);
      notify(
        exists
          ? `Removed ${normalized} from watchlist.`
          : `Added ${normalized} to watchlist alerts.`,
        exists ? 'info' : 'warning',
      );
      return exists ? prev.filter((p) => p !== normalized) : [...prev, normalized];
    });
  };

  const handleAddViolations = (records: ViolationRecord[]) => {
    setViolations((prev) => [...records, ...prev]);
  };

  const handleSaveSettings = (next: SystemSettings) => {
    setSettings(next);
    notify(
      `Saved settings (${next.enabledViolations.length} active violation rules).`,
      'success',
    );
  };

  const handleResetSettings = () => {
    setSettings(DEFAULT_SETTINGS);
    notify(`All ${ALL_VIOLATION_TYPES.length} violation rules and default thresholds restored.`, 'info');
  };

  const handlePrimaryScanClick = () => {
    if (activeView === 'live') {
      setScanModalOpen(true);
    } else {
      setActiveView('scanner');
    }
  };

  return (
    <>
      {activeView === 'landing' ? (
        <LandingPage onNavigate={setActiveView} />
      ) : (
        <DashboardShell
          activeView={activeView}
          title={VIEW_TITLES[activeView]}
          activeCamera={activeCamera}
          onNavigate={setActiveView}
          onCameraChange={handleCameraChange}
          onPrimaryScanClick={handlePrimaryScanClick}
        >
          {activeView === 'live' && (
            <LiveMonitorView
              activeCamera={activeCamera}
              violations={violations}
              confidenceThreshold={settings.confidenceThreshold}
              enabledViolations={settings.enabledViolations}
              onConfidenceChange={(confidenceThreshold) =>
                setSettings((prev) => ({ ...prev, confidenceThreshold }))
              }
              onIssueCitation={handleIssueCitation}
              onDismissAlert={handleDismissAlert}
              onAddViolations={handleAddViolations}
              onOpenSettings={() => setActiveView('settings')}
              onNotify={notify}
            />
          )}

          {activeView === 'scanner' && (
            <MediaScannerView
              activeCamera={activeCamera}
              enabledViolations={settings.enabledViolations}
              watchlistPlates={watchlistPlates}
              onSyncViolations={handleAddViolations}
              onNotify={notify}
            />
          )}

          {activeView === 'log' && (
            <VehiclesLogView
              violations={violations}
              activeCamera={activeCamera}
              filterByCamera={logCameraFilterActive}
              watchlistPlates={watchlistPlates}
              onClearCameraFilter={() => setLogCameraFilterActive(false)}
              onIssueCitation={handleIssueCitation}
              onBatchDispatch={handleBatchDispatch}
              onBatchDismiss={handleBatchDismiss}
              onUpdatePlate={handleUpdatePlate}
              onToggleWatchlist={handleToggleWatchlist}
              onNotify={notify}
            />
          )}

          {activeView === 'analytics' && (
            <AnalyticsView
              violations={violations}
              watchlistPlates={watchlistPlates}
              onNotify={notify}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={settings}
              onSaveSettings={handleSaveSettings}
              onResetSettings={handleResetSettings}
            />
          )}
        </DashboardShell>
      )}

      <ScanModal
        open={scanModalOpen}
        activeCamera={activeCamera}
        enabledViolations={settings.enabledViolations}
        onClose={() => setScanModalOpen(false)}
        onAddViolations={handleAddViolations}
        onOpenFullScanner={() => setActiveView('scanner')}
        onNotify={notify}
      />

      {toast && (
        <div
          key={toast.id}
          role="status"
          className="animate-toast-in fixed bottom-24 md:bottom-6 right-4 sm:right-6 z-50 px-4 py-3 rounded-[12px] border border-dark-outline-variant bg-dark-surface-container-lowest text-dark-on-surface shadow-2xl flex items-center gap-3 max-w-sm"
        >
          <span
            className={`material-symbols-outlined text-[18px] shrink-0 ${
              toast.tone === 'success'
                ? 'text-success'
                : toast.tone === 'warning'
                  ? 'text-amber-400'
                  : 'text-dark-primary'
            }`}
            aria-hidden="true"
          >
            {toast.tone === 'success'
              ? 'check_circle'
              : toast.tone === 'warning'
                ? 'warning'
                : 'info'}
          </span>
          <span className="font-body text-xs sm:text-sm">{toast.message}</span>
        </div>
      )}
    </>
  );
}
