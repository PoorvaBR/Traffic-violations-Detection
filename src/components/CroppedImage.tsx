import React, { useEffect, useState } from 'react';
import { BoundingBox } from '../types';

interface CroppedImageProps {
  src: string;
  box?: BoundingBox;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  paddingPct?: number;
}

const cropCache = new Map<string, string>();

function makeCacheKey(src: string, box: BoundingBox, paddingPct: number): string {
  const srcKey = src.length > 180 ? `${src.slice(0, 64)}:${src.length}:${src.slice(-32)}` : src;
  return `${srcKey}|${box.top.toFixed(1)},${box.left.toFixed(1)},${box.width.toFixed(1)},${box.height.toFixed(1)}|${paddingPct}`;
}

export const CroppedImage: React.FC<CroppedImageProps> = ({
  src,
  box,
  alt,
  className = 'w-full h-full object-cover',
  fallbackTitle = 'Crop Unavailable',
  paddingPct = 1.5,
}) => {
  const [croppedUrl, setCroppedUrl] = useState<string | null>(() => {
    if (!src || !box) return null;
    return cropCache.get(makeCacheKey(src, box, paddingPct)) ?? null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src || !box) {
      setCroppedUrl(null);
      return;
    }

    const key = makeCacheKey(src, box, paddingPct);
    const cached = cropCache.get(key);
    if (cached) {
      setCroppedUrl(cached);
      setFailed(false);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      if (cancelled) return;
      try {
        const nw = img.naturalWidth;
        const nh = img.naturalHeight;
        if (!nw || !nh) {
          setFailed(true);
          return;
        }

        const sxPct = Math.max(0, box.left - paddingPct);
        const syPct = Math.max(0, box.top - paddingPct);
        const swPct = Math.min(100 - sxPct, box.width + paddingPct * 2);
        const shPct = Math.min(100 - syPct, box.height + paddingPct * 2);

        const sx = Math.round((sxPct / 100) * nw);
        const sy = Math.round((syPct / 100) * nh);
        const sw = Math.max(16, Math.round((swPct / 100) * nw));
        const sh = Math.max(16, Math.round((shPct / 100) * nh));

        const targetW = 320;
        const targetH = Math.max(120, Math.min(320, Math.round((sh / sw) * targetW)));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setCroppedUrl(src);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        cropCache.set(key, dataUrl);
        setCroppedUrl(dataUrl);
        setFailed(false);
      } catch {
        setCroppedUrl(src);
      }
    };

    img.onerror = () => {
      if (!cancelled) {
        setFailed(true);
      }
    };

    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [src, box?.top, box?.left, box?.width, box?.height, paddingPct]);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-dark-surface-container-lowest via-dark-surface-container to-dark-surface-container-high text-dark-on-surface-variant p-1 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <span className="material-symbols-outlined text-base text-dark-primary" aria-hidden="true">
          directions_car
        </span>
        <span className="font-mono text-[9px] leading-tight truncate max-w-full">
          {fallbackTitle}
        </span>
      </div>
    );
  }

  return (
    <img
      src={croppedUrl || src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
    />
  );
};
