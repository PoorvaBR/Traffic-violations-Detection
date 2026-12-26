import React, { useState } from 'react';

interface BrandMarkProps {
  variant?: 'rail' | 'header';
}

export const BrandMark: React.FC<BrandMarkProps> = ({ variant = 'rail' }) => {
  if (variant === 'header') {
    return (
      <div className="w-8 h-8 rounded bg-dark-primary-container flex items-center justify-center shrink-0">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 2L4 5.5V11.5C4 16.5 7.4 21.1 12 22.5C16.6 21.1 20 16.5 20 11.5V5.5L12 2Z"
            stroke="#E2DFFF"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="11.5" r="3" stroke="#FFB599" strokeWidth="1.8" />
        </svg>
      </div>
    );
  }

  return (
    <div className="w-11 h-11 rounded-[14px] bg-dark-primary flex items-center justify-center shadow-sm shrink-0">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2L4 5.5V11.5C4 16.5 7.4 21.1 12 22.5C16.6 21.1 20 16.5 20 11.5V5.5L12 2Z"
          stroke="#231691"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="11.5" r="3.2" stroke="#5A1C00" strokeWidth="1.8" />
        <path
          d="M12 6.5V8.3M12 14.7V16.5M7 11.5H8.8M15.2 11.5H17"
          stroke="#231691"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackTitle = 'Media Unavailable',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-dark-surface-container-lowest via-dark-surface-container to-dark-surface-container-high text-dark-on-surface-variant p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <span className="material-symbols-outlined text-2xl mb-1 text-dark-primary" aria-hidden="true">
          videocam_off
        </span>
        <span className="font-mono text-xs">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
    />
  );
};
