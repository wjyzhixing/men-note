import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Globe,
  Home,
  Lock,
  MapPin,
  Maximize2,
  Navigation,
  Share2,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  COMPANION_OPTIONS,
  getScoreComment,
  REVISIT_META,
  WEATHER_OPTIONS,
  type NoodleEntry,
  type PublicContribution,
} from '../types/noodle';
import { copyToClipboard, getMapNavLinks } from '../utils/location';
import { AuthImage } from './AuthImage';
import {
  BowlScoreIcon,
  CategoryArtIcon,
  RubberStamp,
  WeatherArtIcon,
} from './icons/NoodleIcons';
import { RadarChart } from './RadarChart';

interface EntryDetailViewProps {
  entry: NoodleEntry | null;
  contribution?: PublicContribution | null;
  shopVisitCount?: number;
  onClose: () => void;
  onEdit: (entry: NoodleEntry) => void;
  onDelete: (id: string) => void;
  onOpenPoster: (entry: NoodleEntry) => void;
  onOpenPublish?: (entry: NoodleEntry) => void;
  onUseAsTemplate?: (entry: NoodleEntry) => void;
  onOpenShopArchive?: (entry: NoodleEntry) => void;
}

export const EntryDetailView: React.FC<EntryDetailViewProps> = ({
  entry,
  contribution,
  shopVisitCount = 0,
  onClose,
  onEdit,
  onDelete,
  onOpenPoster,
  onOpenPublish,
  onUseAsTemplate,
  onOpenShopArchive,
}) => {
  const [activePhoto, setActivePhoto] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [coverArtFailed, setCoverArtFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    setActivePhoto(0);
    setLightboxOpen(false);
    setCoverArtFailed(false);
    setConfirmDelete(false);
  }, [entry?.id, entry?.coverArt]);

  const galleryItems = useMemo(() => {
    if (!entry) return [];
    const items: Array<{ key: string; src: string; isIllustration: boolean; label: string }> = [];
    if (entry.coverMode === 'illustration' && entry.coverArt && !coverArtFailed) {
      items.push({
        key: `cover-${entry.coverArt.slice(0, 24)}`,
        src: entry.coverArt,
        isIllustration: true,
        label: '插画封面',
      });
    }
    entry.photos.forEach((photo, idx) => {
      items.push({
        key: `photo-${idx}-${photo.slice(0, 20)}`,
        src: photo,
        isIllustration: false,
        label: entry.photos.length > 1 ? `实拍 ${idx + 1}` : '实拍原图',
      });
    });
    return items;
  }, [entry, coverArtFailed]);

  const safePhotoIdx = Math.min(activePhoto, Math.max(0, galleryItems.length - 1));
  const currentMedia = galleryItems[safePhotoIdx] ?? null;

  const stepGallery = (delta: number) => {
    if (galleryItems.length <= 1) return;
    setActivePhoto((prev) => (prev + delta + galleryItems.length) % galleryItems.length);
  };

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setLightboxOpen(false);
      } else if (ev.key === 'ArrowLeft') {
        setActivePhoto((prev) =>
          galleryItems.length > 1 ? (prev - 1 + galleryItems.length) % galleryItems.length : prev
        );
      } else if (ev.key === 'ArrowRight') {
        setActivePhoto((prev) =>
          galleryItems.length > 1 ? (prev + 1) % galleryItems.length : prev
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, galleryItems.length]);

  if (!entry) return null;

  const cat = CATEGORY_MAP[entry.category];
  const revisit = REVISIT_META[entry.revisit];
  const weatherLabel = WEATHER_OPTIONS.find((w) => w.id === entry.weather)?.label;
  const companionLabel = COMPANION_OPTIONS.find((c) => c.id === entry.companion)?.label;

  const handleSwipeStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };
  const handleSwipeEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || galleryItems.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) >= 36) {
      stepGallery(dx < 0 ? 1 : -1);
    }
  };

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
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] p-3.5 space-y-2 text-xs">
              <p className="text-[#9E4250] font-medium leading-relaxed">
                {entry.isSample
                  ? '确定移除这篇示例手账吗？'
                  : '将移入回收站保留 30 天，随时可撤销或恢复（若已公开发布给面友，将自动撤回）。'}
              </p>
              <div className="flex items-center justify-end gap-2">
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
                  {entry.isSample ? '移除示例' : '移入回收站'}
                </button>
              </div>
            </div>
          )}

          {entry.isSample && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3 flex items-center justify-between gap-2 text-xs">
              <div className="text-[#6B4B19] leading-snug min-w-0">
                <span className="font-bold">示例手账</span>
                <span className="block text-[10.5px] text-[#8B641E]">不计入统计、云同步与备份</span>
              </div>
              {onUseAsTemplate && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onUseAsTemplate(entry);
                  }}
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-[#C65B32] px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  <Sparkles size={12} />
                  用它作模板记一碗
                </button>
              )}
            </div>
          )}

          {/* Main Paper Card */}
          <article className="relative pt-2">
            <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 z-10 h-4 w-20 -rotate-2 washi-tape rounded-[2px]" />

            <div className="paper-card rounded-[24px] p-4 space-y-4">
              {/* Photo & Illustration Carousel (tap for fullscreen lightbox) */}
              {currentMedia && (
                <div>
                  <div
                    className="relative aspect-[4/3] w-full rounded-[16px] overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]"
                    onTouchStart={handleSwipeStart}
                    onTouchEnd={handleSwipeEnd}
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label={`全屏查看${currentMedia.label}`}
                      className="block w-full h-full cursor-zoom-in"
                    >
                      <AuthImage
                        src={currentMedia.src}
                        alt={`${entry.noodleName} · ${currentMedia.label}`}
                        className={`w-full h-full object-cover ${
                          !currentMedia.isIllustration && entry.useFilmFilter ? 'film-filter' : ''
                        }`}
                        onMediaError={
                          currentMedia.isIllustration ? () => setCoverArtFailed(true) : undefined
                        }
                      />
                    </button>

                    {/* Top-left media type + index badge */}
                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-[#3B2F2A]/68 text-[#FFFDF9] px-2.5 py-0.5 text-[10.5px] font-medium backdrop-blur-sm">
                      {currentMedia.label}
                      {galleryItems.length > 1 ? ` · ${safePhotoIdx + 1} / ${galleryItems.length}` : ''}
                    </span>

                    {/* Bottom-right fullscreen hint */}
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="全屏查看大图"
                      className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#3B2F2A]/68 text-[#FFFDF9] px-2.5 py-1 text-[10.5px] font-medium backdrop-blur-sm active:scale-95"
                    >
                      <Maximize2 size={11} />
                      <span>全屏</span>
                    </button>

                    {/* Prev / Next arrows for multi-item carousel */}
                    {galleryItems.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            stepGallery(-1);
                          }}
                          aria-label="上一张"
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#3B2F2A]/55 text-[#FFFDF9] backdrop-blur-sm flex items-center justify-center active:scale-95"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            stepGallery(1);
                          }}
                          aria-label="下一张"
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#3B2F2A]/55 text-[#FFFDF9] backdrop-blur-sm flex items-center justify-center active:scale-95"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </>
                    )}
                  </div>

                  {galleryItems.length > 1 && (
                    <div className="mt-2.5 flex items-center justify-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                      {galleryItems.map((item, idx) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setActivePhoto(idx)}
                          aria-label={`切换到${item.label}`}
                          className={`relative w-12 h-12 shrink-0 rounded-lg overflow-hidden border-2 transition-all ${
                            idx === safePhotoIdx
                              ? 'border-[#E47D55] scale-105'
                              : 'border-transparent opacity-65'
                          }`}
                        >
                          <AuthImage
                            src={item.src}
                            alt={item.label}
                            className={`w-full h-full object-cover ${
                              !item.isIllustration && entry.useFilmFilter ? 'film-filter' : ''
                            }`}
                          />
                          {item.isIllustration && (
                            <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-[#E47D55]/90 text-[9px] font-bold text-white text-center leading-tight py-[1px]">
                              插画
                            </span>
                          )}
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
                    {!entry.isHomemade &&
                    !entry.isSample &&
                    entry.shopName.trim() !== '' &&
                    onOpenShopArchive ? (
                      <button
                        type="button"
                        onClick={() => onOpenShopArchive(entry)}
                        className="inline-flex items-center gap-1 text-[#C65B32] font-semibold underline decoration-[#E8C5B0] underline-offset-2 active:opacity-75"
                      >
                        <MapPin size={13} className="text-[#E47D55]" />
                        <span>{entry.shopName}</span>
                        {shopVisitCount > 0 && (
                          <span className="no-underline rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-1.5 py-0 text-[10px] text-[#C65B32]">
                            档案·{shopVisitCount}碗
                          </span>
                        )}
                        <ChevronRight size={12} />
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        {entry.isHomemade ? (
                          <Home size={13} className="text-[#E47D55]" />
                        ) : (
                          <MapPin size={13} className="text-[#8C7C72]" />
                        )}
                        {entry.shopName.trim() || (entry.isHomemade ? '自家小厨房' : '未标记门店')}
                      </span>
                    )}
                    {typeof entry.price === 'number' && entry.price >= 0 && (
                      <span className="font-mono-receipt text-[#6B5B53]">
                        ¥{entry.price}
                        {entry.portionSize ? ` · ${entry.portionSize}` : ''}
                      </span>
                    )}
                    {entry.portionSize && entry.price === undefined && (
                      <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px] text-[#6B5B53]">
                        {entry.portionSize}
                      </span>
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
                  {(entry.noodleOrigin || entry.noodleStyle) && (
                    <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-[11px]">
                      {entry.noodleOrigin && (
                        <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-0.5 text-[#6B5B53]">
                          {entry.noodleOrigin}
                        </span>
                      )}
                      {entry.noodleStyle && (
                        <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-0.5 text-[#6B5B53]">
                          {entry.noodleStyle}
                        </span>
                      )}
                    </div>
                  )}
                  {!entry.isHomemade && entry.shopName.trim() !== '' && (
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

              {/* F3 Private Next-Order Reminder (strictly private, never published) */}
              {entry.nextOrderReminder?.trim() && (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] px-3 py-2.5 text-xs text-[#8A5A12] flex items-start gap-2">
                  <Bell size={14} className="shrink-0 mt-0.5 text-[#D48A1F]" />
                  <div>
                    <div className="font-bold">
                      下次记得（仅自己可见 · {entry.reminderScope === 'shop' ? '整家店' : '这款面'}）
                    </div>
                    <p className="mt-0.5 leading-relaxed text-[#5A4B43]">{entry.nextOrderReminder}</p>
                  </div>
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

              {/* R1: Explicit Privacy & Optional Public Review Card */}
              {!entry.isSample && (
                <div className="pt-3 paper-dashed">
                  <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {contribution && !contribution.revokedAt && !contribution.pendingRevoke ? (
                        <Globe size={16} className="text-[#C65B32] shrink-0" />
                      ) : (
                        <Lock size={16} className="text-[#4E7552] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#3B2F2A]">
                          {contribution && !contribution.revokedAt && !contribution.pendingRevoke
                            ? contribution.scope === 'short_review'
                              ? '已向面友公开短评'
                              : '已向面友贡献评分'
                            : contribution?.pendingRevoke
                              ? '公开评价待联网撤回'
                              : '仅自己可见'}
                        </div>
                        <p className="text-[10.5px] text-[#8C7C72] truncate">
                          {entry.isHomemade
                            ? '自煮手账仅限私人珍藏'
                            : contribution && !contribution.revokedAt && !contribution.pendingRevoke
                              ? '与私人手账完全隔离，可随时编辑或撤回'
                              : '不会对外公开日记和照片，也可手动分享给面友'}
                        </p>
                      </div>
                    </div>
                    {!entry.isHomemade && onOpenPublish && (
                      <button
                        type="button"
                        onClick={() => onOpenPublish(entry)}
                        className="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold border border-[#F4C8B3] bg-[#FDF0E9] text-[#C65B32] active:scale-95"
                      >
                        {contribution && !contribution.revokedAt && !contribution.pendingRevoke
                          ? '管理公开'
                          : '分享给面友'}
                      </button>
                    )}
                  </div>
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

      {/* Fullscreen Lightbox Viewer (portaled to body at z-[90] so toasts never overlap) */}
      {lightboxOpen &&
        currentMedia &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-black/92 backdrop-blur-sm flex flex-col"
            role="dialog"
            aria-modal="true"
            aria-label="图片全屏预览"
            onClick={() => setLightboxOpen(false)}
            onTouchStart={handleSwipeStart}
            onTouchEnd={handleSwipeEnd}
          >
          <div
            className="shrink-0 flex items-center justify-between px-4 py-3 text-[#FFFDF9] safe-top"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-medium bg-white/12 rounded-full px-3 py-1">
              {currentMedia.label}
              {galleryItems.length > 1 ? ` · ${safePhotoIdx + 1} / ${galleryItems.length}` : ''}
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="关闭全屏预览"
              className="w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center active:scale-95"
            >
              <X size={18} />
            </button>
          </div>

          <div className="relative flex-1 min-h-0 flex items-center justify-center px-3 py-2">
            <div
              className="max-w-full max-h-full flex items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <AuthImage
                src={currentMedia.src}
                alt={`${entry.noodleName} · ${currentMedia.label}`}
                className={`max-w-[94vw] max-h-[76dvh] object-contain rounded-lg select-none ${
                  !currentMedia.isIllustration && entry.useFilmFilter ? 'film-filter' : ''
                }`}
              />
            </div>

            {galleryItems.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepGallery(-1);
                  }}
                  aria-label="全屏上一张"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/18 text-white flex items-center justify-center active:scale-95"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepGallery(1);
                  }}
                  aria-label="全屏下一张"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/18 text-white flex items-center justify-center active:scale-95"
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}
          </div>

          {galleryItems.length > 1 && (
            <div
              className="shrink-0 flex items-center justify-center gap-2 px-4 pb-6 pt-2 safe-bottom"
              onClick={(e) => e.stopPropagation()}
            >
              {galleryItems.map((item, idx) => (
                <button
                  key={`lb-${item.key}`}
                  type="button"
                  onClick={() => setActivePhoto(idx)}
                  aria-label={`全屏切换到${item.label}`}
                  className={`relative w-12 h-12 shrink-0 rounded-lg overflow-hidden border-2 transition-all ${
                    idx === safePhotoIdx
                      ? 'border-[#E47D55] scale-105'
                      : 'border-white/25 opacity-60'
                  }`}
                >
                  <AuthImage src={item.src} alt={item.label} className="w-full h-full object-cover" />
                  {item.isIllustration && (
                    <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-[#E47D55]/90 text-[9px] font-bold text-white text-center leading-tight py-[1px]">
                      插画
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>,
          document.body
        )}
    </div>
  );
};
