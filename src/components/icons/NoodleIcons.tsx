import React from 'react';
import { STAMP_MAP, type NoodleCategory, type StampId, type WeatherType } from '../../types/noodle';

export const BrandBowlLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 38,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <g className="animate-steam">
      <path d="M22 18 C20 14 24 11 22 7" stroke="#E47D55" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M32 15 C30 11 34 8 32 4" stroke="#E47D55" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M42 18 C40 14 44 11 42 7" stroke="#E47D55" strokeWidth="2.4" strokeLinecap="round" />
    </g>
    {/* Chopsticks */}
    <path d="M35 25 L57 16" stroke="#9B6B49" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M38 29 L58 22" stroke="#B6835E" strokeWidth="2.4" strokeLinecap="round" />
    {/* Soft-boiled egg */}
    <ellipse
      cx="24"
      cy="30"
      rx="8"
      ry="6"
      transform="rotate(-12 24 30)"
      fill="#FFFDF9"
      stroke="#3B2F2A"
      strokeWidth="2.2"
    />
    <circle cx="24.5" cy="30.5" r="3" fill="#F29B4B" />
    {/* Narutomaki */}
    <circle cx="40" cy="30" r="6" fill="#FFFDF9" stroke="#3B2F2A" strokeWidth="2.2" />
    <path
      d="M40 30 C40 28 42.5 28 42.5 30 C42.5 32.5 37.5 32.5 37.5 29.5 C37.5 27 43 27 43 30.5"
      stroke="#D98892"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    {/* Noodles rim */}
    <path d="M12 34 Q22 30 32 33 Q42 30 52 34" stroke="#F2C166" strokeWidth="3.5" strokeLinecap="round" />
    {/* Bowl body */}
    <path
      d="M9 34 H55 C54 47 45 54 32 54 C19 54 10 47 9 34 Z"
      fill="#E47D55"
      stroke="#3B2F2A"
      strokeWidth="2.4"
      strokeLinejoin="round"
    />
    <path d="M12 39 H52" stroke="#FFFDF9" strokeWidth="1.8" strokeDasharray="3.5 3" strokeLinecap="round" />
    {/* Cute smiling face */}
    <circle cx="25" cy="45" r="1.6" fill="#3B2F2A" />
    <circle cx="39" cy="45" r="1.6" fill="#3B2F2A" />
    <ellipse cx="21.5" cy="47.2" rx="2.4" ry="1.3" fill="#F7B3AE" />
    <ellipse cx="42.5" cy="47.2" rx="2.4" ry="1.3" fill="#F7B3AE" />
    <path d="M29.5 46 Q32 48.8 34.5 46" stroke="#3B2F2A" strokeWidth="1.8" strokeLinecap="round" />
    {/* Bowl foot */}
    <path d="M24 54 L26 58 H38 L40 54" fill="#D56C44" stroke="#3B2F2A" strokeWidth="2.2" strokeLinejoin="round" />
  </svg>
);

export const BowlScoreIcon: React.FC<{
  fill: 'full' | 'half' | 'empty';
  size?: number;
  className?: string;
}> = ({ fill, size = 28, className = '' }) => {
  const clipId = React.useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width="18" height="36" />
        </clipPath>
      </defs>
      {/* Steam wisps for filled */}
      {fill !== 'empty' && (
        <g opacity={fill === 'full' ? 0.9 : 0.6}>
          <path d="M13 10 C12 8 14 6.5 13 4.5" stroke="#E47D55" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M18 9 C17 7 19 5.5 18 3.5" stroke="#E47D55" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M23 10 C22 8 24 6.5 23 4.5" stroke="#E47D55" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
      {/* Noodle mound base */}
      <path
        d="M8 17 C11 11.5 25 11.5 28 17"
        fill={fill === 'full' ? '#F5CC74' : '#FAF6F0'}
        stroke="#3B2F2A"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      {fill === 'half' && (
        <path
          d="M8 17 C11 11.5 25 11.5 28 17"
          fill="#F5CC74"
          clipPath={`url(#${clipId})`}
        />
      )}
      {/* Bowl empty base */}
      <path
        d="M5 17 H31 C30.3 25 25 29.5 18 29.5 C11 29.5 5.7 25 5 17 Z"
        fill={fill === 'full' ? '#E47D55' : '#FFFDF9'}
        stroke="#3B2F2A"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Half-fill overlay */}
      {fill === 'half' && (
        <path
          d="M5 17 H31 C30.3 25 25 29.5 18 29.5 C11 29.5 5.7 25 5 17 Z"
          fill="#E47D55"
          clipPath={`url(#${clipId})`}
        />
      )}
      {/* Re-stroke outline so half fill stays crisp */}
      <path
        d="M5 17 H31 C30.3 25 25 29.5 18 29.5 C11 29.5 5.7 25 5 17 Z"
        stroke="#3B2F2A"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Rim stripe */}
      <path
        d="M7.5 20.3 H28.5"
        stroke={fill === 'full' ? '#FFFDF9' : '#E5D8C7'}
        strokeWidth="1.4"
        strokeDasharray="2.5 2.5"
        strokeLinecap="round"
      />
      {/* Tiny bowl foot */}
      <path
        d="M13.5 29.5 L14.5 32 H21.5 L22.5 29.5"
        fill={fill === 'full' ? '#D36B43' : '#EFE6D8'}
        stroke="#3B2F2A"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Cute face on full bowl */}
      {fill === 'full' && (
        <>
          <circle cx="14.2" cy="24.2" r="1.1" fill="#3B2F2A" />
          <circle cx="21.8" cy="24.2" r="1.1" fill="#3B2F2A" />
          <path d="M16.5 25.1 Q18 26.8 19.5 25.1" stroke="#3B2F2A" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
};

export const CategoryArtIcon: React.FC<{ category: NoodleCategory; size?: number }> = ({
  category,
  size = 20,
}) => {
  switch (category) {
    case 'ramen':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M9 5C8.5 3.8 9.8 3 9.2 2" stroke="#E47D55" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M14 5C13.5 3.8 14.8 3 14.2 2" stroke="#E47D55" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="15.5" cy="9.5" r="2.6" fill="#FFFDF9" stroke="#D98892" strokeWidth="1.5" />
          <path d="M3.5 11H20.5C20 16.5 16.5 19.5 12 19.5C7.5 19.5 4 16.5 3.5 11Z" fill="#E47D55" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M9 19.5L9.8 21.5H14.2L15 19.5" stroke="#3B2F2A" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case 'chinese':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 9.5C9 6.5 15 6.5 17 9.5" fill="#F2C166" stroke="#3B2F2A" strokeWidth="1.5" />
          <circle cx="10" cy="8.5" r="1.5" fill="#7F9E82" />
          <path d="M3.5 10.5H20.5C19.8 16.2 16.4 19.2 12 19.2C7.6 19.2 4.2 16.2 3.5 10.5Z" fill="#FDF6E3" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M5.5 13.5H18.5" stroke="#E2AC44" strokeWidth="1.6" strokeDasharray="2 2" />
        </svg>
      );
    case 'dry':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M6 12C8 8.5 16 8.5 18 12" stroke="#C47755" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M13 8L20 4.5M14 10L20.5 7.5" stroke="#8C5B3C" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M3 13H21C20 17.5 16.5 19.5 12 19.5C7.5 19.5 4 17.5 3 13Z" fill="#F8EDE6" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    case 'pasta':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <ellipse cx="12" cy="14" rx="8.5" ry="5.5" fill="#FFFDF9" stroke="#3B2F2A" strokeWidth="1.6" />
          <path d="M7.5 13.5C9 10.5 15 10.5 16.5 13.5C15.5 16 8.5 16 7.5 13.5Z" fill="#F2C166" stroke="#3B2F2A" strokeWidth="1.3" />
          <circle cx="12" cy="12.8" r="1.8" fill="#E47D55" />
          <path d="M14.5 10.5C16 8.8 18 9.2 17.5 11" stroke="#7F9E82" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'udon':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 10.5Q12 6.5 17 10.5" stroke="#FFFDF9" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M7 10.5Q12 6.5 17 10.5" stroke="#3B2F2A" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M4 11H20C19.5 16.8 16.5 19.5 12 19.5C7.5 19.5 4.5 16.8 4 11Z" fill="#A98D6C" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="12" cy="15" r="1.4" fill="#FFFDF9" />
        </svg>
      );
    case 'riceNoodle':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 10C9 7 15 7 17 10" fill="#FFFDF9" stroke="#3B2F2A" strokeWidth="1.5" />
          <circle cx="14.5" cy="9.2" r="1.6" fill="#D95D48" />
          <path d="M3.5 11H20.5C19.8 16.5 16.4 19.5 12 19.5C7.6 19.5 4.2 16.5 3.5 11Z" fill="#FAEEF0" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M6.5 14.5Q12 16.5 17.5 14.5" stroke="#D98892" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'instant':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 11.5C2.8 11.5 2.8 14.5 4.5 14.5M19.5 11.5C21.2 11.5 21.2 14.5 19.5 14.5" stroke="#3B2F2A" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="4.5" y="10" width="15" height="9" rx="3.5" fill="#F2C166" stroke="#3B2F2A" strokeWidth="1.6" />
          <path d="M7.5 10Q9.5 7 12 8.5T16.5 10" stroke="#E47D55" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="12" cy="14.5" r="1.8" fill="#FFFDF9" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 5L19.5 3.5M12 7.5L19.5 7" stroke="#9B8C81" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M4 11.5H20C19.2 16.8 16.2 19.5 12 19.5C7.8 19.5 4.8 16.8 4 11.5Z" fill="#F4F1EC" stroke="#3B2F2A" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
  }
};

export const WeatherArtIcon: React.FC<{ weather: WeatherType; size?: number }> = ({
  weather,
  size = 18,
}) => {
  switch (weather) {
    case 'sunny':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4.8" fill="#F2C166" stroke="#3B2F2A" strokeWidth="1.6" />
          <path
            d="M12 3V5.2M12 18.8V21M3 12H5.2M18.8 12H21M5.6 5.6L7.2 7.2M16.8 16.8L18.4 18.4M18.4 5.6L16.8 7.2M7.2 16.8L5.6 18.4"
            stroke="#E47D55"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'cloudy':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7.5 17.5H17C19 17.5 20.5 16 20.5 14C20.5 12.2 19.2 10.7 17.4 10.5C16.8 7.8 14.4 6 11.6 6C8.5 6 6 8.4 5.8 11.4C4.2 11.9 3 13.3 3 15C3 16.4 4.3 17.5 7.5 17.5Z"
            fill="#FFFDF9"
            stroke="#3B2F2A"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'rainy':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7 14.5H17C18.8 14.5 20 13.2 20 11.6C20 10.1 18.9 8.9 17.4 8.7C16.8 6.4 14.7 5 12.2 5C9.5 5 7.3 7 7 9.6C5.3 10 4 11.2 4 12.7C4 13.8 5.2 14.5 7 14.5Z"
            fill="#EDF3F8"
            stroke="#3B2F2A"
            strokeWidth="1.5"
          />
          <path d="M8.5 17.2L7.5 19.8M12.5 17.2L11.5 19.8M16.5 17.2L15.5 19.8" stroke="#6A8BA6" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'snowy':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 4V20M5 8L19 16M19 8L5 16" stroke="#6A8BA6" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2.2" fill="#FFFDF9" stroke="#6A8BA6" strokeWidth="1.5" />
        </svg>
      );
    case 'night':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M17.8 14.6A6.8 6.8 0 0 1 9.4 6.2A6.8 6.8 0 1 0 17.8 14.6Z"
            fill="#F2C166"
            stroke="#3B2F2A"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="17.5" cy="7.5" r="1.2" fill="#917EB6" />
        </svg>
      );
  }
};

export const RubberStamp: React.FC<{
  stampId: StampId;
  size?: 'sm' | 'md';
  animated?: boolean;
  className?: string;
}> = ({ stampId, size = 'md', animated = false, className = '' }) => {
  const meta = STAMP_MAP[stampId];
  if (!meta) return null;

  const isSmall = size === 'sm';
  return (
    <span
      className={`inline-flex flex-col items-center justify-center rounded-xl border-2 border-dashed select-none leading-none ${
        isSmall ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
      } ${animated ? 'animate-stamp-drop' : ''} ${className}`}
      style={{
        color: meta.color,
        borderColor: meta.color,
        backgroundColor: `${meta.color}12`,
        transform: animated ? undefined : `rotate(${meta.rotate}deg)`,
      }}
    >
      <span className="font-bold tracking-wider">{meta.label}</span>
      {!isSmall && (
        <span className="mt-0.5 text-[8px] font-semibold tracking-[0.14em] opacity-75">
          {meta.subLabel}
        </span>
      )}
    </span>
  );
};

export const PaperApronIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <path
      d="M9 5.5C9 3.8 11 3 14 3C17 3 19 3.8 19 5.5V8.5L22.5 11.5L21 24.5H7L5.5 11.5L9 8.5V5.5Z"
      fill="#FFFDF9"
      stroke="#3B2F2A"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M10.5 8.5C11.5 10.2 16.5 10.2 17.5 8.5" stroke="#E47D55" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M9.5 16H18.5" stroke="#EAE0D2" strokeWidth="1.5" strokeDasharray="2 2" />
    <circle cx="14" cy="19.5" r="2.2" fill="#F2C166" />
  </svg>
);

export const EmptyBowlIllustration: React.FC<{ size?: number }> = ({ size = 148 }) => (
  <svg width={size} height={size} viewBox="0 0 180 150" fill="none" aria-hidden="true">
    <ellipse cx="90" cy="126" rx="56" ry="11" fill="#EAE0D2" opacity="0.65" />
    {/* Soft sparkles */}
    <path d="M36 44L38 50L44 52L38 54L36 60L34 54L28 52L34 50Z" fill="#F2C166" />
    <circle cx="144" cy="40" r="3.5" fill="#D98892" opacity="0.7" />
    <circle cx="152" cy="54" r="2.2" fill="#8FAE91" />
    {/* Resting chopsticks across empty bowl */}
    <path d="M28 67L154 58" stroke="#9B6B49" strokeWidth="4.2" strokeLinecap="round" />
    <path d="M30 74L154 69" stroke="#B6835E" strokeWidth="4.2" strokeLinecap="round" />
    {/* Gentle steam */}
    <g className="animate-steam">
      <path d="M76 46C72 38 80 32 76 24" stroke="#E47D55" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M96 42C92 34 100 28 96 20" stroke="#E47D55" strokeWidth="2.8" strokeLinecap="round" />
    </g>
    {/* Bowl */}
    <path
      d="M36 74H144C141 106 119 122 90 122C61 122 39 106 36 74Z"
      fill="#FFFDF9"
      stroke="#3B2F2A"
      strokeWidth="3.2"
      strokeLinejoin="round"
    />
    <path d="M40 85H140" stroke="#E47D55" strokeWidth="2.6" strokeDasharray="6 5" strokeLinecap="round" />
    {/* Cute expectant face */}
    <circle cx="74" cy="100" r="2.8" fill="#3B2F2A" />
    <circle cx="106" cy="100" r="2.8" fill="#3B2F2A" />
    <ellipse cx="66" cy="105" rx="4.5" ry="2.4" fill="#F7B3AE" opacity="0.85" />
    <ellipse cx="114" cy="105" rx="4.5" ry="2.4" fill="#F7B3AE" opacity="0.85" />
    <path d="M84 102Q90 108 96 102" stroke="#3B2F2A" strokeWidth="2.5" strokeLinecap="round" />
    {/* Foot */}
    <path d="M72 122L75 130H105L108 122" fill="#F5EFE5" stroke="#3B2F2A" strokeWidth="3" strokeLinejoin="round" />
  </svg>
);
