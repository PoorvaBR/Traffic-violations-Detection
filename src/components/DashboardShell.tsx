import React from 'react';
import { CAMERAS } from '../data/seed';
import { CameraId, PageView } from '../types';
import { BrandMark } from './BrandMark';

interface DashboardShellProps {
  activeView: Exclude<PageView, 'landing'>;
  title: string;
  activeCamera: CameraId;
  onNavigate: (view: PageView) => void;
  onCameraChange: (cameraId: CameraId) => void;
  onPrimaryScanClick: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  view: Exclude<PageView, 'landing'>;
  icon: string;
  label: string;
}> = [
  { view: 'live', icon: 'videocam', label: 'Live Feed' },
  { view: 'scanner', icon: 'document_scanner', label: 'Scan Media' },
  { view: 'log', icon: 'receipt_long', label: 'Violations' },
  { view: 'analytics', icon: 'monitoring', label: 'Analytics' },
  { view: 'settings', icon: 'tune', label: 'Settings' },
];

export const DashboardShell: React.FC<DashboardShellProps> = ({
  activeView,
  title,
  activeCamera,
  onNavigate,
  onCameraChange,
  onPrimaryScanClick,
  children,
}) => {
  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-dark-background text-dark-on-background">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden md:flex min-h-screen w-24 shrink-0 bg-dark-surface-container-low border-r border-dark-outline-variant flex-col items-center justify-between py-6 px-2 sticky top-0 h-screen">
        <div className="flex flex-col items-center gap-6 w-full">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex flex-col items-center gap-1 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary rounded-[14px] p-1"
            aria-label="RoadGuard-AI Home"
          >
            <BrandMark variant="rail" />
            <span className="font-headline text-xs font-semibold text-dark-on-surface text-center leading-tight mt-1">
              RoadGuard
            </span>
          </button>

          <nav aria-label="Main navigation" className="flex flex-col items-center gap-3 w-full">
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => onNavigate(item.view)}
                  className={`group w-full flex flex-col items-center gap-1 py-2.5 px-1 rounded-[14px] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                    isActive
                      ? 'bg-dark-primary text-dark-on-primary shadow-md shadow-dark-primary/25'
                      : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-[20px] transition-transform duration-200 group-hover:scale-110 ${
                      isActive ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                  <span className="font-label text-[11px] font-semibold leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-1">
          <span
            role="status"
            aria-label="Workspace synced"
            className="relative flex h-2.5 w-2.5"
          >
            <span className="animate-radar-ping absolute inline-flex h-full w-full rounded-full bg-success" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-success" />
          </span>
          <span className="font-mono text-[11px] text-dark-on-surface-variant">Synced</span>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Top Command Header */}
        <header className="bg-dark-surface-container-low border-b border-dark-outline-variant px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('landing')}
                className="md:hidden mr-1"
                aria-label="RoadGuard-AI Home"
              >
                <BrandMark variant="header" />
              </button>
              <h1 className="font-headline text-2xl font-bold text-dark-on-surface leading-tight tracking-[-0.2px] text-balance">
                {title}
              </h1>
              <span className="font-mono text-xs text-dark-on-surface-variant whitespace-nowrap">
                · YOLOv8x · 28 FPS
              </span>
            </div>
            <p className="font-body text-xs text-dark-on-surface-variant truncate">
              Bengaluru Smart Traffic Corridor · FastAPI Inference &amp; PaddleOCR Pipeline
            </p>
          </div>

          {/* Camera Switcher & Primary Action */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center p-1 rounded-lg bg-dark-surface-container-high border border-dark-outline-variant gap-1"
              role="group"
              aria-label="Active camera feed"
            >
              {(['silkboard', 'mgroad'] as CameraId[]).map((camId) => {
                const isSelected = activeCamera === camId;
                return (
                  <button
                    key={camId}
                    type="button"
                    onClick={() => onCameraChange(camId)}
                    className={`px-3 py-1.5 rounded-[6px] font-label text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                      isSelected
                        ? 'bg-dark-surface-container-low text-dark-primary shadow-sm'
                        : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                    }`}
                  >
                    {CAMERAS[camId].shortLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onPrimaryScanClick}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-sm font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-dark-primary-container hover:text-dark-on-primary-container cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                upload_file
              </span>
              <span>Scan Media</span>
            </button>
          </div>
        </header>

        <main key={activeView} className="flex-1 min-w-0 animate-view-enter">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-dark-surface-container-low border-t border-dark-outline-variant flex items-center justify-around px-2 py-2"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.view;
          return (
            <button
              key={item.view}
              type="button"
              onClick={() => onNavigate(item.view)}
              className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg min-w-[56px] min-h-[44px] transition-colors cursor-pointer ${
                isActive ? 'text-dark-primary' : 'text-dark-on-surface-variant'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[20px] ${
                  isActive ? 'material-symbols-filled' : ''
                }`}
                aria-hidden="true"
              >
                {item.icon}
              </span>
              <span className="font-label text-[10px] font-semibold whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
