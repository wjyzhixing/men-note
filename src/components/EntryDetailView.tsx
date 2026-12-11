import React, { useState } from 'react';
import {
  Check,
  ChevronLeft,
  Copy,
  Edit3,
  Home,
  MapPin,
  Navigation,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  COMPANION_OPTIONS,
  getScoreComment,
  REVISIT_META,
  WEATHER_OPTIONS,
  type NoodleEntry,
} from '../types/noodle';
import { resolveApiUrl } from '../services/api';
import { copyToClipboard, getMapNavLinks } from '../utils/location';
import {
  BowlScoreIcon,
  CategoryArtIcon,
  RubberStamp,
  WeatherArtIcon,
} from './icons/NoodleIcons';
import { RadarChart } from './RadarChart';

interface EntryDetailViewProps {
  entry: NoodleEntry | null;
  onClose: () => void;
  onEdit: (entry: NoodleEntry) => void;
  onDelete: (id: string) => void;
  onOpenPoster: (entry: NoodleEntry) => void;
}

export const EntryDetailView: React.FC<EntryDetailViewProps> = ({
  entry,
  onClose,
  onEdit,
  onDelete,
  onOpenPoster,
}) => {
  const [activePhoto, setActivePhoto] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  if (!entry) return null;

  const cat = CATEGORY_MAP[entry.category];
  const revisit = REVISIT_META[entry.revisit];
  const weatherLabel = WEATHER_OPTIONS.find((w) => w.id === entry.weather)?.label;
  const companionLabel = COMPANION_OPTIONS.find((c) => c.id === entry.companion)?.label;
  const safePhotoIdx = Math.min(activePhoto, Math.max(0, entry.photos.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-[#3B2F2A]/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="手账详情"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0]">
        {/* Top Nav */}
        <header className="shrink-0 flex items-center justify-between px-3 py-2.5 bg-[#FFFDF9]/94 backdrop-blur-md border-b border-[#EAE0D2] safe-top">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-sm font-medium text-[#6B5B53] active:bg-[#F5EFE5]"
          >
            <ChevronLeft size={19} />
            返回
          </button>

          <span className="font-serif-jp text-sm font-bold text-[#3B2F2A]">手账详情</span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(entry)}
              aria-label="编辑"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#6B5B53] hover:bg-[#F5EFE5]"
            >
              <Edit3 size={16} />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="删除"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#B45664] hover:bg-[#FAEEF0]"
            >
              <Trash2 size={16} />
            </button>
          </div>
        </header>

        {/* Blog-style Scrollable Content */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-4 pb-12 space-y-4">
          {confirmDelete && (
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] p-3.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#9E4250] font-medium">确定删掉这碗面的手账记录吗？</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-full bg-[#FFFDF9] px-3 py-1 text-[#6B5B53] border border-[#EAE0D2]"
                >
                  再留着
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(entry.id);
                    onClose();
                  }}
                  className="rounded-full bg-[#D95D48] px-3 py-1 text-white font-bold"
                >
                  删除
                </button>
              </div>
            </div>
          )}

          {/* Main Paper Card */}
          <article className="relative pt-2">
            <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 z-10 h-4 w-20 -rotate-2 washi-tape rounded-[2px]" />

            <div className="paper-card rounded-[24px] p-4 space-y-4">
              {/* Photo Carousel */}
              {entry.photos.length > 0 && (
                <div>
                  <div className="relative aspect-[4/3] w-full rounded-[16px] overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                    <img
                      src={resolveApiUrl(entry.photos[safePhotoIdx])}
                      alt={entry.noodleName}
                      className={`w-full h-full object-cover ${
                        entry.useFilmFilter ? 'film-filter' : ''
                      }`}
                    />
                  </div>
                  {entry.photos.length > 1 && (
                    <div className="mt-2.5 flex items-center justify-center gap-2">
                      {entry.photos.map((photo, idx) => (
                        <button
                          key={`${idx}-${photo.slice(0, 20)}`}
                          type="button"
                          onClick={() => setActivePhoto(idx)}
                          className={`w-11 h-11 rounded-lg overflow-hidden border-2 transition-all ${
                            idx === safePhotoIdx
                              ? 'border-[#E47D55] scale-105'
                              : 'border-transparent opacity-65'
                          }`}
                        >
                          <img src={resolveApiUrl(photo)} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Meta Bar */}
              <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-[#8C7C72]">
                <div className="flex items-center gap-2">
                  <span className="font-mono-receipt text-[#6B5B53]">
                    {entry.eatenAt.replace(/-/g, '.')}
                  </span>
                  {entry.weather && (
                    <span className="inline-flex items-center gap-1">
                      <WeatherArtIcon weather={entry.weather} size={15} />
                      {weatherLabel}
                    </span>
                  )}
                  {companionLabel && (
                    <span className="inline-flex items-center gap-1">
                      <Users size={12} />
                      {companionLabel}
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

              {/* Title + Stamp */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h1 className="font-serif-jp text-[19px] font-bold text-[#3B2F2A] leading-snug text-balance">
                    {entry.noodleName}
                  </h1>
                  <div className="mt-1.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-[#8C7C72]">
                    <span className="inline-flex items-center gap-1">
                      {entry.isHomemade ? (
                        <Home size={13} className="text-[#E47D55]" />
                      ) : (
                        <MapPin size={13} className="text-[#E47D55]" />
                      )}
                      {entry.shopName}
                    </span>
                    {typeof entry.price === 'number' && entry.price > 0 && (
                      <span className="font-mono-receipt text-[#6B5B53]">¥{entry.price}</span>
                    )}
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold border"
                      style={{
                        backgroundColor: revisit.badgeBg,
                        color: revisit.badgeText,
                        borderColor: revisit.border,
                      }}
                    >
                      {revisit.label}
                    </span>
                  </div>
                  {!entry.isHomemade && (
                    <div className="mt-2 flex items-center flex-wrap gap-1.5 text-[11px]">
                      {entry.shopAddress && (
                        <span className="text-[#8C7C72] w-full truncate">
                          地址：{entry.shopAddress}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const text = entry.shopAddress
                            ? `${entry.shopName}｜${entry.shopAddress}`
                            : entry.shopName;
                          if (await copyToClipboard(text)) {
                            setCopiedAddr(true);
                            window.setTimeout(() => setCopiedAddr(false), 1600);
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 border transition-colors ${
                          copiedAddr
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {copiedAddr ? <Check size={11} /> : <Copy size={11} />}
                        {copiedAddr
                          ? '已复制'
                          : entry.shopAddress
                            ? '复制店名+地址'
                            : '复制店名'}
                      </button>
                      {typeof entry.shopLat === 'number' && typeof entry.shopLng === 'number' && (
                        <a
                          href={
                            getMapNavLinks({
                              title: entry.shopName,
                              address: entry.shopAddress,
                              lat: entry.shopLat,
                              lng: entry.shopLng,
                            }).apple
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-0.5 text-[#6B5B53]"
                        >
                          <Navigation size={11} className="text-[#E47D55]" />
                          去导航
                        </a>
                      )}
                    </div>
                  )}
                </div>
                {entry.stamp && <RubberStamp stampId={entry.stamp} size="md" />}
              </div>

              {/* Overall Score Block */}
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((i) => {
                      const fill: 'full' | 'half' | 'empty' =
                        entry.overallScore >= i
                          ? 'full'
                          : entry.overallScore >= i - 0.5
                            ? 'half'
                            : 'empty';
                      return <BowlScoreIcon key={i} fill={fill} size={24} />;
                    })}
                  </div>
                  <p className="mt-1.5 text-xs font-medium text-[#6B5B53]">
                    {getScoreComment(entry.overallScore)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-hand text-4xl font-bold text-[#E47D55] leading-none tabular-nums">
                    {entry.overallScore.toFixed(1)}
                  </span>
                  <span className="block text-[10.5px] text-[#8C7C72]">满分 5.0</span>
                </div>
              </div>

              {/* 4-Axis Radar */}
              {entry.subScores && (
                <div className="pt-1">
                  <h2 className="text-xs font-bold text-[#8C7C72] text-center mb-1 tracking-wider">
                    — 四维风味图谱 —
                  </h2>
                  <RadarChart category={entry.category} scores={entry.subScores} />
                </div>
              )}

              {/* Journal Note Body */}
              {entry.note.trim() && (
                <div className="pt-3 paper-dashed">
                  <h2 className="text-xs font-bold text-[#8C7C72] mb-2">吃面碎碎念</h2>
                  <p className="text-[14.5px] leading-[1.85] text-[#4A3D36] whitespace-pre-wrap">
                    {entry.note}
                  </p>
                </div>
              )}

              {/* Tags */}
              {entry.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {entry.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1 text-xs text-[#6B5B53]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </article>
        </div>

        {/* Sticky Footer Poster CTA */}
        <footer className="shrink-0 px-4 pt-2.5 pb-4 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] safe-bottom">
          <button
            type="button"
            onClick={() => onOpenPoster(entry)}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Share2 size={18} />
            <span>生成打卡分享海报（3 套模板）</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
