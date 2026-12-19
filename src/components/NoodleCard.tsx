import React, { useCallback, useEffect, useState } from 'react';
import { Home, MapPin } from 'lucide-react';
import {
  CATEGORY_MAP,
  REVISIT_META,
  type NoodleEntry,
} from '../types/noodle';
import { AuthImage } from './AuthImage';
import {
  BowlScoreIcon,
  CategoryArtIcon,
  RubberStamp,
  WeatherArtIcon,
} from './icons/NoodleIcons';

interface NoodleCardProps {
  entry: NoodleEntry;
  viewMode: 'journal' | 'polaroid';
  index: number;
  onClick: () => void;
}

const TAPE_CLASSES = ['washi-tape', 'washi-tape washi-tape-pink', 'washi-tape washi-tape-matcha'];

export const NoodleCard: React.FC<NoodleCardProps> = ({
  entry,
  viewMode,
  index,
  onClick,
}) => {
  const cat = CATEGORY_MAP[entry.category];
  const revisit = REVISIT_META[entry.revisit];
  const [coverArtFailed, setCoverArtFailed] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setCoverArtFailed(false);
  }, [entry.coverArt]);

  useEffect(() => {
    setPhotoFailed(false);
  }, [entry.photos[0]]);

  const useIllustration = Boolean(
    entry.coverMode === 'illustration' && entry.coverArt && !coverArtFailed
  );
  const fallbackPhoto = entry.photos[0] && !photoFailed ? entry.photos[0] : undefined;
  const coverPhoto = useIllustration ? entry.coverArt : fallbackPhoto;
  const handleCoverError = useCallback(() => {
    if (useIllustration) {
      setCoverArtFailed(true);
    } else {
      setPhotoFailed(true);
    }
  }, [useIllustration]);
  const tapeClass = TAPE_CLASSES[index % TAPE_CLASSES.length];
  const tapeAngle = index % 2 === 0 ? '-rotate-2' : 'rotate-2';

  if (viewMode === 'polaroid') {
    return (
      <button
        type="button"
        onClick={onClick}
        style={{ animationDelay: `${Math.min(index * 45, 240)}ms` }}
        className="animate-fade-up paper-card group text-left rounded-[18px] p-2.5 pb-3 transition-transform active:scale-[0.97] w-full flex flex-col"
      >
        <div className="relative aspect-square w-full rounded-[12px] overflow-hidden bg-[#F5EFE5]">
          {coverPhoto ? (
            <AuthImage
              src={coverPhoto}
              alt={entry.noodleName}
              className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                !useIllustration && entry.useFilmFilter ? 'film-filter' : ''
              }`}
              onMediaError={handleCoverError}
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#8C7C72]">
              <CategoryArtIcon category={entry.category} size={34} />
              <span className="text-[11px]">{cat.shortLabel}</span>
            </div>
          )}
          <div className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-[#FFFDF9]/92 backdrop-blur-sm px-2 py-0.5 shadow-sm border border-[#EAE0D2]">
            <BowlScoreIcon fill="full" size={14} />
            <span className="font-hand text-[15px] font-bold text-[#E47D55] leading-none tabular-nums">
              {entry.overallScore.toFixed(1)}
            </span>
          </div>
          {entry.stamp && (
            <div className="absolute bottom-1.5 left-1.5">
              <RubberStamp stampId={entry.stamp} size="sm" />
            </div>
          )}
        </div>

        <div className="mt-2.5 px-0.5 flex-1 flex flex-col justify-between">
          <h3 className="font-serif-jp text-[13.5px] font-bold text-[#3B2F2A] line-clamp-1">
            {entry.noodleName}
          </h3>
          <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-[#8C7C72]">
            <span className="truncate">{entry.shopName.trim() || (entry.isHomemade ? '自家小厨房' : '未标记门店')}</span>
            <span className="shrink-0 font-mono-receipt text-[10px] opacity-80">
              {entry.eatenAt.slice(5)}
            </span>
          </div>
        </div>
      </button>
    );
  }

  return (
    <article
      style={{ animationDelay: `${Math.min(index * 55, 280)}ms` }}
      className="animate-fade-up relative pt-2"
    >
      {/* Cute decorative washi tape */}
      <div
        className={`pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 z-10 h-4 w-16 rounded-[2px] ${tapeClass} ${tapeAngle}`}
      />

      <button
        type="button"
        onClick={onClick}
        className="paper-card group w-full text-left rounded-[22px] p-3.5 transition-all active:scale-[0.985]"
      >
        {/* Top Meta Strip */}
        <div className="flex items-center justify-between mb-2.5 text-xs text-[#8C7C72]">
          <div className="flex items-center gap-1.5">
            <span className="font-mono-receipt text-[11.5px] tracking-tight text-[#6B5B53]">
              {entry.eatenAt.replace(/-/g, '.')}
            </span>
            {entry.weather && <WeatherArtIcon weather={entry.weather} size={15} />}
            {entry.isSample && (
              <span className="rounded-full bg-[#F5EFE5] px-1.5 py-0.5 text-[10px] text-[#8C7C72]">
                示例
              </span>
            )}
          </div>
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border"
            style={{
              backgroundColor: cat.bg,
              color: cat.text,
              borderColor: cat.border,
            }}
          >
            <CategoryArtIcon category={entry.category} size={13} />
            {cat.label}
          </span>
        </div>

        {/* Cover Photo */}
        {coverPhoto ? (
          <div className="relative aspect-[16/11] w-full rounded-[15px] overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]/70">
            <AuthImage
              src={coverPhoto}
              alt={entry.noodleName}
              className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02] ${
                !useIllustration && entry.useFilmFilter ? 'film-filter' : ''
              }`}
              onMediaError={handleCoverError}
              loading="lazy"
            />
            {!useIllustration && entry.photos.length > 1 && (
              <span className="absolute top-2.5 right-2.5 rounded-full bg-[#3B2F2A]/65 text-[#FFFDF9] px-2 py-0.5 text-[10px] backdrop-blur-sm">
                1 / {entry.photos.length}
              </span>
            )}
            <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-full bg-[#FFFDF9]/94 backdrop-blur-md px-2.5 py-1 shadow-sm border border-[#EAE0D2]">
              <BowlScoreIcon fill="full" size={18} />
              <span className="font-hand text-xl font-bold text-[#E47D55] leading-none tabular-nums">
                {entry.overallScore.toFixed(1)}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-2xl bg-[#FAF6F0] border border-dashed border-[#DFD2C0] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs text-[#8C7C72]">
              <CategoryArtIcon category={entry.category} size={22} />
              <span>纯文字手账记录</span>
            </div>
            <div className="flex items-center gap-1">
              <BowlScoreIcon fill="full" size={18} />
              <span className="font-hand text-xl font-bold text-[#E47D55] tabular-nums">
                {entry.overallScore.toFixed(1)}
              </span>
            </div>
          </div>
        )}

        {/* Title, Shop & Stamp */}
        <div className="mt-3 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-serif-jp text-[16.5px] font-bold text-[#3B2F2A] leading-snug truncate">
              {entry.noodleName}
            </h3>
            <div className="mt-1 flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs text-[#8C7C72]">
              <span className="inline-flex items-center gap-1 truncate max-w-[190px]">
                {entry.isHomemade ? <Home size={12} className="text-[#E47D55] shrink-0" /> : <MapPin size={12} className="text-[#E47D55] shrink-0" />}
                <span className="truncate">{entry.shopName.trim() || (entry.isHomemade ? '自家小厨房' : '未标记门店')}</span>
              </span>
              {typeof entry.price === 'number' && entry.price > 0 && (
                <span className="font-mono-receipt text-[11px] text-[#8C7C72]">¥{entry.price}</span>
              )}
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium border"
                style={{
                  backgroundColor: revisit.badgeBg,
                  color: revisit.badgeText,
                  borderColor: revisit.border,
                }}
              >
                {revisit.label}
              </span>
            </div>
          </div>

          {entry.stamp && (
            <div className="shrink-0 pt-0.5">
              <RubberStamp stampId={entry.stamp} size="sm" />
            </div>
          )}
        </div>

        {/* Note excerpt */}
        {entry.note.trim() && (
          <p className="mt-2.5 pt-2.5 paper-dashed text-[13px] leading-relaxed text-[#6B5B53] line-clamp-2">
            {entry.note}
          </p>
        )}

        {/* Tags */}
        {entry.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {entry.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-lg bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[11px] text-[#7D6D63]"
              >
                #{tag}
              </span>
            ))}
            {entry.tags.length > 4 && (
              <span className="text-[11px] text-[#8C7C72] self-center">+{entry.tags.length - 4}</span>
            )}
          </div>
        )}
      </button>
    </article>
  );
};
