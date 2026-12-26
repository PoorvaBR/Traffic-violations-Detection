import React, { useRef, useState } from 'react';
import { LANDING_SLIDES } from '../data/seed';
import { PageView } from '../types';
import { BrandMark, SafeImage } from './BrandMark';

interface LandingPageProps {
  onNavigate: (view: PageView) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const [slideIdx, setSlideIdx] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);

  const slide = LANDING_SLIDES[slideIdx];

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!frameRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = frameRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    frameRef.current.style.transform = `rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`;
  };

  const handleMouseLeave = () => {
    if (!frameRef.current) return;
    frameRef.current.style.transform = 'rotateY(0deg) rotateX(0deg)';
  };

  return (
    <div className="min-h-screen flex flex-col bg-dark-background text-dark-on-background">
      {/* Minimalist Editorial Top Bar */}
      <header className="bg-dark-surface-container-lowest border-b border-dark-outline-variant sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setSlideIdx(0)}
            className="flex items-center gap-2.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <BrandMark variant="header" />
            <span className="font-mono text-xs font-semibold text-dark-on-surface tracking-widest uppercase">
              RoadGuard-AI
            </span>
          </button>

          <nav
            aria-label="Platform capabilities"
            className="hidden md:flex items-center gap-6 text-dark-on-surface-variant font-mono text-xs tracking-wider"
          >
            <span className="whitespace-nowrap">YOLOv8x</span>
            <span className="whitespace-nowrap">PaddleOCR</span>
            <span className="whitespace-nowrap">FastAPI</span>
            <span className="whitespace-nowrap">React</span>
            <span className="whitespace-nowrap">Supabase</span>
          </nav>

          <div className="flex items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="hidden sm:inline-flex font-mono text-xs font-semibold text-dark-on-surface-variant hover:text-dark-on-surface tracking-wider transition-colors whitespace-nowrap cursor-pointer"
            >
              Analytics
            </button>
            <button
              type="button"
              onClick={() => onNavigate('live')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-dark-primary text-dark-on-primary font-label text-xs font-semibold hover:bg-dark-inverse-primary hover:text-dark-on-surface transition-colors whitespace-nowrap cursor-pointer"
            >
              Launch Monitor
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        {/* Top Cinematic Dark Hero Strip */}
        <section className="relative border-b border-dark-outline-variant bg-dark-surface-container-lowest overflow-hidden">
          <div className="max-w-7xl mx-auto px-6 py-10 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 flex flex-col gap-3">
              <span className="font-mono text-xs text-dark-secondary tracking-widest uppercase">
                Autonomous Corridor Enforcement
              </span>
              <h1 className="font-headline text-4xl lg:text-[42px] font-bold text-dark-on-surface leading-[1.12] tracking-[-0.5px] text-balance">
                Every detection is intentional, every frame built for safer roads.
              </h1>
            </div>

            <div className="lg:col-span-5 flex flex-col items-start gap-4 lg:border-l lg:border-dark-outline-variant lg:pl-8">
              <p className="font-body text-sm leading-relaxed text-dark-on-surface-variant">
                Built on YOLOv8x object tracking, PaddleOCR plate extraction, FastAPI streaming,
                and real-time citation workflows for modern traffic officers.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-dark-on-surface hover:text-dark-primary tracking-widest uppercase transition-colors cursor-pointer"
              >
                <span>Start Live Monitor</span>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Numbered 01 / 03 Editorial 3D Split Showcase */}
        <section className="flex-1 bg-dark-surface-container-low py-10 lg:py-16 flex flex-col justify-center">
          <div className="max-w-7xl w-full mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left 6 Columns: Framed 3D Perspective Visual */}
            <div className="lg:col-span-6 perspective-stage">
              <div
                ref={frameRef}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                className="scene-3d relative rounded-[14px] border border-dark-outline-variant bg-dark-surface-container-lowest p-2 shadow-2xl"
              >
                <div className="relative overflow-hidden rounded-[8px] aspect-video">
                  <SafeImage
                    key={slide.img}
                    src={slide.img}
                    alt={`${slide.title} showcase`}
                    className="w-full h-full object-cover"
                    fallbackTitle={slide.title}
                  />
                </div>

                {/* Floating 3D Detection Chip */}
                <div className="animate-float-3d hidden sm:flex items-center gap-3 absolute -bottom-4 right-6 px-4 py-2 rounded-lg bg-dark-surface-container-high border border-dark-secondary shadow-xl">
                  <span className="w-2.5 h-2.5 rounded-full bg-dark-secondary" aria-hidden="true" />
                  <span className="font-mono text-xs font-medium text-dark-on-surface tabular-nums whitespace-nowrap">
                    {slide.chip}
                  </span>
                </div>
              </div>
            </div>

            {/* Right 6 Columns: Numbered Index + Editorial Serif Title + Copy */}
            <div className="lg:col-span-6 flex flex-col gap-6 lg:pl-6">
              <div className="flex items-center justify-between gap-4">
                <span className="font-mono text-sm font-semibold text-dark-on-surface-variant tabular-nums">
                  {slide.index}
                </span>

                <div className="flex items-center gap-1.5" role="group" aria-label="Showcase chapters">
                  {LANDING_SLIDES.map((item, idx) => {
                    const active = idx === slideIdx;
                    return (
                      <button
                        key={item.index}
                        type="button"
                        onClick={() => setSlideIdx(idx)}
                        className={`px-3 py-1.5 rounded-lg font-mono text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-dark-primary text-dark-on-primary'
                            : 'bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <h2 className="font-headline text-4xl lg:text-[46px] font-bold text-dark-on-surface leading-[1.1] tracking-[-0.5px]">
                {slide.title}
              </h2>

              <p className="font-body text-[15px] leading-relaxed text-dark-on-surface-variant max-w-prose">
                {slide.desc}
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate(slide.targetView)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface font-label text-xs font-semibold hover:border-dark-primary hover:text-dark-primary transition-colors cursor-pointer"
                >
                  <span>{slide.linkText}</span>
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    north_east
                  </span>
                </button>
              </div>

              <div className="w-full h-0.5 bg-dark-surface-container-highest rounded-full overflow-hidden mt-3">
                <div
                  className="h-full w-1/3 bg-dark-secondary transition-transform duration-300 ease-out"
                  style={{ transform: `translateX(${slide.progressIndex * 100}%)` }}
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Dark Footer */}
      <footer className="border-t border-dark-outline-variant bg-dark-surface-container-lowest">
        <div className="max-w-7xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <span className="font-mono text-xs text-dark-on-surface-variant">
            RoadGuard-AI · PoorvaBR
          </span>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('live')}
              className="font-label text-xs font-semibold text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer"
            >
              Live Feed
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="font-label text-xs font-semibold text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer"
            >
              Scanner
            </button>
            <button
              type="button"
              onClick={() => onNavigate('log')}
              className="font-label text-xs font-semibold text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer"
            >
              Vehicles Log
            </button>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="font-label text-xs font-semibold text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer"
            >
              Analytics
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="font-label text-xs font-semibold text-dark-on-surface-variant hover:text-dark-primary transition-colors cursor-pointer"
            >
              Settings
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
