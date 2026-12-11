import { useState } from 'react';
import type { CyclePhase } from '../shared/cycleEngine.ts';

export const PHASE_CAT_IMAGES: Record<CyclePhase, string> = {
  menstrual: '/src/assets/images/cat_menstrual_cozy_1797009252553.jpg',
  follicular: '/src/assets/images/cat_follicular_bloom_1797009253398.jpg',
  ovulation: '/src/assets/images/cat_ovulation_radiant_1797009255623.jpg',
  luteal: '/src/assets/images/cat_luteal_calm_1797009253584.jpg',
};

export const PARTNER_LOVE_CAT_IMAGE =
  '/src/assets/images/cat_partner_love_1797009255369.jpg';

export function CatLogoMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M9 13L11.5 5.5L17 10.2C18 9.9 19 9.8 20 9.8C21 9.8 22 9.9 23 10.2L28.5 5.5L31 13C32.9 15.2 34 18 34 21.2C34 28.5 27.8 34 20 34C12.2 34 6 28.5 6 21.2C6 18 7.1 15.2 9 13Z"
        fill="#2C202D"
        stroke="#F7B8CC"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="15" cy="20.5" r="1.6" fill="#F7EEF2" />
      <circle cx="25" cy="20.5" r="1.6" fill="#F7EEF2" />
      <path
        d="M18.4 23.8C19.3 24.7 20.7 24.7 21.6 23.8"
        stroke="#F7B8CC"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M20 22.3L18.8 21.1C18.3 20.6 18.7 19.8 19.4 19.8H20.6C21.3 19.8 21.7 20.6 21.2 21.1L20 22.3Z"
        fill="#F7B8CC"
      />
    </svg>
  );
}

export function PawAccent({ className = 'w-4 h-4 text-[#F7B8CC]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <circle cx="6.5" cy="9.5" r="2" />
      <circle cx="10.2" cy="6.5" r="2" />
      <circle cx="14.2" cy="6.5" r="2" />
      <circle cx="17.8" cy="9.5" r="2" />
      <path d="M12 11.5C9.2 11.5 7 13.7 7 16.3C7 18.2 8.5 19.5 10.2 19.5C11 19.5 11.5 19.2 12 19.2C12.5 19.2 13 19.5 13.8 19.5C15.5 19.5 17 18.2 17 16.3C17 13.7 14.8 11.5 12 11.5Z" />
    </svg>
  );
}

export function CatArtwork({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackTitle = 'PURRiod Kitty',
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2B1F2D] via-[#221A24] to-[#1D2230] p-4 text-center">
        <CatLogoMark className="w-16 h-16 mb-2" />
        <span className="text-xs font-medium text-[#CBBAC3]">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} brightness-[0.9] contrast-[1.04]`}
    />
  );
}
