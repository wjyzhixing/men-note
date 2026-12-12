import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  MapPin,
  Navigation,
  Phone,
  Share2,
  Sparkles,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import {
  REVISIT_META,
  type NearbyPlace,
  type NoodleEntry,
  type PlaceReviewItem,
  type PlaceReviewsResponse,
  type ResolvedLocation,
  type ShopAggregate,
  type WishDraftPrefill,
  type WishItem,
} from '../types/noodle';
import { apiPlaceReviews } from '../services/api';
import {
  copyToClipboard,
  formatDistance,
  getExternalReviewLinks,
  getMapNavLinks,
} from '../utils/location';
import { AuthImage } from './AuthImage';
import { BowlScoreIcon, RubberStamp } from './icons/NoodleIcons';

const PlaceRoutePanel = lazy(() =>
  import('./PlaceRoutePanel').then((m) => ({ default: m.PlaceRoutePanel }))
);

interface PlaceDetailSheetProps {
  place: NearbyPlace | null;
  userLocation?: ResolvedLocation | null;
  initialRouteOpen?: boolean;
  token?: string;
  localEntries: NoodleEntry[];
  wishes: WishItem[];
  shopAggregate?: ShopAggregate | null;
  onClose: () => void;
  onRatePlace: (place: NearbyPlace) => void;
  onOpenWishEditor: (prefill: WishDraftPrefill) => void;
  onOpenShopArchive?: (shopKey: string) => void;
  onSelectLocalEntry: (entry: NoodleEntry) => void;
  onShowToast: (msg: string) => void;
}

export const PlaceDetailSheet: React.FC<PlaceDetailSheetProps> = ({
  place,
  userLocation,
  initialRouteOpen = false,
  token,
  localEntries,
  wishes,
  shopAggregate,
  onClose,
  onRatePlace,
  onOpenWishEditor,
  onOpenShopArchive,
  onSelectLocalEntry,
  onShowToast,
}) => {
  const [reviewsData, setReviewsData] = useState<PlaceReviewsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'name' | 'addr' | 'both' | null>(null);

  useEffect(() => {
    if (!place) return;
    let cancelled = false;
    setLoading(true);
    setReviewsData(null);

    apiPlaceReviews(
      place.id,
      {
        shopName: place.title,
        lat: place.location.lat,
        lng: place.location.lng,
        needAmap: !place.amap,
      },
      token
    )
      .then((res) => {
        if (!cancelled) setReviewsData(res);
      })
      .catch(() => {
        if (!cancelled) setReviewsData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [place, token]);

  // Blend local IndexedDB entries for this place so offline/unlogged ratings show up immediately
  const localMatchedEntries = useMemo(() => {
    if (!place) return [];
    const targetName = place.title.trim();
    return localEntries.filter(
      (e) => !e.isSample && (e.poiId === place.id || e.shopName.trim() === targetName)
    );
  }, [place, localEntries]);

  const alreadyInWish = useMemo(() => {
    if (!place) return false;
    const targetName = place.title.trim();
    return wishes.some(
      (w) => !w.visited && (w.poiId === place.id || w.shopName.trim() === targetName)
    );
  }, [place, wishes]);

  // Merge my local entries + remote myReviews without duplicates (must stay above early return for React Hooks rules)
  const mergedMyReviews: PlaceReviewItem[] = useMemo(() => {
    if (!place) return [];
    const map = new Map<string, PlaceReviewItem>();
    for (const r of reviewsData?.myReviews ?? []) {
      map.set(r.id, r);
    }
    for (const e of localMatchedEntries) {
      map.set(e.id, {
        id: e.id,
        isMine: true,
        authorLabel: '我的手账记录',
        noodleName: e.noodleName,
        category: e.category,
        overallScore: e.overallScore,
        revisit: e.revisit,
        stamp: e.stamp,
        tags: e.tags,
        price: e.price,
        eatenAt: e.eatenAt,
        note: e.note,
        coverPhoto: e.photos[0],
      });
    }
    return Array.from(map.values()).sort((a, b) => b.eatenAt.localeCompare(a.eatenAt));
  }, [place, reviewsData, localMatchedEntries]);

  if (!place) return null;

  const amapInfo = place.amap ?? reviewsData?.amap ?? null;
  const baiduInfo = place.baidu ?? reviewsData?.baidu ?? null;
  const refCost = amapInfo?.cost ?? baiduInfo?.cost ?? null;
  const refOpenTime = amapInfo?.openTimeWeek || amapInfo?.openTime || baiduInfo?.openTime;

  const navLinks = getMapNavLinks({
    title: place.title,
    address: place.address,
    lat: place.location.lat,
    lng: place.location.lng,
  });

  const reviewLinks = getExternalReviewLinks({
    title: place.title,
    city: place.city,
    amapId: amapInfo?.amapId,
    baiduDetailUrl: baiduInfo?.detailUrl,
    lat: place.location.lat,
    lng: place.location.lng,
  });

  const handleCopy = async (kind: 'name' | 'addr' | 'both') => {
    const text =
      kind === 'name'
        ? place.title
        : kind === 'addr'
          ? place.address || place.title
          : `${place.title}｜${place.address || place.district || ''}`;

    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 1600);
      onShowToast(
        kind === 'name'
          ? '已复制店名'
          : kind === 'addr'
            ? '已复制店铺地址'
            : '已复制「店名 + 地址」，快发给饭搭子吧！'
      );
    } else {
      onShowToast('复制失败，请手动长按复制哦');
    }
  };

  const handleWish = () => {
    onOpenWishEditor({
      shopName: place.title,
      source: '附近找面发现',
      city: place.city,
      area: place.district || amapInfo?.businessArea,
      poiId: place.id,
      address: place.address,
      tel: place.tel,
      lat: place.location.lat,
      lng: place.location.lng,
      refCost: refCost ?? undefined,
      refOpenTime,
      infoUpdatedAt: Date.now(),
    });
  };

  const publicReviews = reviewsData?.publicReviews ?? [];
  const allDisplayReviews = [...mergedMyReviews, ...publicReviews];

  // Combined score summary (uses remote community summary if available, else local fallback)
  const displayReviewCount =
    reviewsData?.summary.reviewCount && reviewsData.summary.reviewCount >= allDisplayReviews.length
      ? reviewsData.summary.reviewCount
      : allDisplayReviews.length;

  const displayAvgScore =
    reviewsData?.summary.avgScore !== null && reviewsData?.summary.avgScore !== undefined
      ? reviewsData.summary.avgScore
      : allDisplayReviews.length > 0
        ? Number(
            (
              allDisplayReviews.reduce((acc, r) => acc + r.overallScore, 0) /
              allDisplayReviews.length
            ).toFixed(1)
          )
        : null;

  const shortCategory = place.category.includes(':')
    ? place.category.split(':').pop()
    : place.category;

  return (
    <div
      className="fixed inset-0 z-[58] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${place.title} 探店详情`}
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[90dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin size={17} className="text-[#E47D55] shrink-0" />
            <span className="font-serif-jp text-[15px] font-bold text-[#3B2F2A] truncate">
              店铺探店档案
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭店铺详情"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4">
          {/* Shop Photos Gallery from Amap (if available) */}
          {amapInfo && amapInfo.photos.length > 0 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
              {amapInfo.photos.map((photoUrl, idx) => (
                <img
                  key={photoUrl}
                  src={photoUrl}
                  alt={`${place.title} 实拍 ${idx + 1}`}
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-28 w-40 rounded-2xl object-cover shrink-0 border border-[#EAE0D2] film-photo bg-[#F4EEE4]"
                />
              ))}
            </div>
          )}

          {/* Shop Info Card */}
          <section className="paper-card rounded-[22px] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="font-serif-jp text-[19px] font-bold text-[#3B2F2A] leading-snug">
                  {place.title}
                </h2>
                <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-0.5 font-semibold text-[#C65B32]">
                    距你 {formatDistance(place.distance)}
                  </span>
                  {shortCategory && (
                    <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-0.5 text-[#6B5B53]">
                      {shortCategory}
                    </span>
                  )}
                  {place.district && (
                    <span className="text-[#8C7C72]">{place.district}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 paper-dashed text-xs text-[#6B5B53]">
              <div className="flex items-start gap-2">
                <MapPin size={14} className="text-[#E47D55] shrink-0 mt-0.5" />
                <span className="leading-relaxed">{place.address || '暂无详细门牌地址'}</span>
              </div>
              {refOpenTime && (
                <div className="flex items-start gap-2 text-[#6B5B53]">
                  <Clock size={13} className="text-[#E2AC44] shrink-0 mt-0.5" />
                  <span>营业时间：{refOpenTime}</span>
                </div>
              )}
              {place.tel && (
                <a
                  href={`tel:${place.tel.split(';')[0].trim()}`}
                  className="inline-flex items-center gap-2 text-[#4E7552] font-medium hover:underline"
                >
                  <Phone size={13} className="shrink-0" />
                  <span>{place.tel.split(';')[0].trim()}（点击拨号问排队）</span>
                </a>
              )}
              {amapInfo && amapInfo.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {amapInfo.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px] text-[#7D6D63]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 1-Tap Copy Bar */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleCopy('name')}
                className={`rounded-xl py-2 px-2 text-[11.5px] font-semibold border flex items-center justify-center gap-1 transition-all active:scale-95 ${
                  copiedKey === 'name'
                    ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                    : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                }`}
              >
                {copiedKey === 'name' ? <Check size={13} /> : <Copy size={12} />}
                <span>{copiedKey === 'name' ? '已复制' : '复制店名'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopy('addr')}
                className={`rounded-xl py-2 px-2 text-[11.5px] font-semibold border flex items-center justify-center gap-1 transition-all active:scale-95 ${
                  copiedKey === 'addr'
                    ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                    : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                }`}
              >
                {copiedKey === 'addr' ? <Check size={13} /> : <Copy size={12} />}
                <span>{copiedKey === 'addr' ? '已复制' : '复制地址'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopy('both')}
                className={`rounded-xl py-2 px-2 text-[11.5px] font-semibold border flex items-center justify-center gap-1 transition-all active:scale-95 ${
                  copiedKey === 'both'
                    ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                    : 'bg-[#FDF0E9] text-[#C65B32] border-[#F4C8B3]'
                }`}
              >
                {copiedKey === 'both' ? <Check size={13} /> : <Share2 size={12} />}
                <span>{copiedKey === 'both' ? '已复制' : '店名+地址'}</span>
              </button>
            </div>

            {/* External Map Navigation Row */}
            <div className="flex items-center flex-wrap gap-1.5 pt-1 text-[11px]">
              <span className="text-[#8C7C72] inline-flex items-center gap-1 shrink-0">
                <Navigation size={11} />
                外部语音导航：
              </span>
              <a
                href={navLinks.apple}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[#6B5B53] font-medium"
              >
                苹果地图
              </a>
              <a
                href={navLinks.amap}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[#6B5B53] font-medium"
              >
                高德地图
              </a>
              <a
                href={navLinks.tencent}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[#6B5B53] font-medium"
              >
                腾讯地图
              </a>
            </div>
          </section>

          {/* In-App Interactive Map & Multi-Modal Route Planning */}
          <Suspense
            fallback={
              <div className="paper-card rounded-[22px] p-4 text-xs text-[#8C7C72]">
                正在准备路线与地图模块…
              </div>
            }
          >
            <PlaceRoutePanel
              place={place}
              openTime={refOpenTime}
              userLocation={userLocation}
              initialExpanded={initialRouteOpen}
            />
          </Suspense>

          {/* F3 Private Personal Revisit Summary Banner above public reviews */}
          {shopAggregate && shopAggregate.totalBowls > 0 && (
            <section className="rounded-[22px] bg-gradient-to-r from-[#FDF0E9] via-[#FFFDF9] to-[#EEF4EE]/60 border border-[#F4C8B3] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#4E7552]">
                    <Lock size={10} />
                    <span>我在这家吃过（仅自己可见）</span>
                  </div>
                  <div className="mt-0.5 text-xs font-bold text-[#3B2F2A]">
                    共到店 {shopAggregate.visitDays} 天 · 吃过 {shopAggregate.totalBowls} 碗 · 我评{' '}
                    <span className="font-hand text-base text-[#E47D55]">
                      {shopAggregate.avgScore?.toFixed(1)}
                    </span>
                  </div>
                </div>
                {onOpenShopArchive && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenShopArchive(shopAggregate.shopKey);
                    }}
                    className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-[#E47D55] px-3 py-1.5 text-[11px] font-bold text-white active:scale-95"
                  >
                    <span>看档案</span>
                    <ChevronRight size={12} />
                  </button>
                )}
              </div>
              {shopAggregate.activeReminders[0] && (
                <div className="rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-2.5 py-1.5 text-[11px] text-[#8A5A12] flex items-center gap-1.5">
                  <Bell size={11} className="shrink-0 text-[#D48A1F]" />
                  <span className="truncate">
                    下次记得：{shopAggregate.activeReminders[0].text}
                  </span>
                </div>
              )}
            </section>
          )}

          {/* Multi-Platform Score Comparison & Direct External Review Links */}
          <section className="paper-card rounded-[22px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Star size={15} className="text-[#E2AC44] fill-[#E2AC44]" />
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  多平台口碑参考
                </h3>
              </div>
              {refCost && (
                <span className="rounded-full bg-[#F4F0E8] border border-[#E4D9C8] px-2.5 py-0.5 text-[11px] font-semibold text-[#6B5B53] font-mono-receipt">
                  参考人均 ¥{refCost}
                </span>
              )}
            </div>

            <div className={`grid gap-2.5 ${baiduInfo?.rating ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {/* Amap Score Tile */}
              <div className="rounded-2xl bg-[#FFFBF0] border border-[#F2E2B6] p-3">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#9E6E16] truncate">
                    {baiduInfo?.rating ? '高德地图' : '高德地图评分'}
                  </span>
                  <Star size={12} className="text-[#E2AC44] fill-[#E2AC44] shrink-0" />
                </div>
                {amapInfo?.rating ? (
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="font-hand text-[26px] font-bold text-[#C28612] leading-none tabular-nums">
                      {amapInfo.rating.toFixed(1)}
                    </span>
                    <span className="text-[10.5px] text-[#9E6E16]/80">/ 5.0</span>
                  </div>
                ) : (
                  <div className="mt-2 text-xs font-medium text-[#A8988C]">
                    {loading ? '匹配中…' : '暂无高德评分'}
                  </div>
                )}
                <p className="mt-1 text-[10.5px] text-[#8C7C72] truncate">
                  {amapInfo?.cost
                    ? `参考人均 ¥${amapInfo.cost}/人`
                    : amapInfo?.businessArea
                      ? `${amapInfo.businessArea}商圈`
                      : '实时商户口碑'}
                </p>
              </div>

              {/* Baidu Score Tile (only displayed when domestic backend returns Baidu data) */}
              {baiduInfo?.rating && (
                <div className="rounded-2xl bg-[#F2F7FC] border border-[#C9DDF2] p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-[#2F6396] truncate">百度地图</span>
                    <Star size={12} className="text-[#4B87C2] fill-[#4B87C2] shrink-0" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="font-hand text-[26px] font-bold text-[#2B6399] leading-none tabular-nums">
                      {baiduInfo.rating.toFixed(1)}
                    </span>
                    <span className="text-[10.5px] text-[#2F6396]/80">/ 5.0</span>
                  </div>
                  <p className="mt-1 text-[10.5px] text-[#697E92] truncate">
                    {baiduInfo.commentNum
                      ? `${baiduInfo.commentNum} 条评价`
                      : baiduInfo.cost
                        ? `参考人均 ¥${baiduInfo.cost}`
                        : '综合口碑'}
                  </p>
                </div>
              )}

              {/* MenNote Community Score Tile */}
              <div className="rounded-2xl bg-[#FDF7F2] border border-[#F4D8C7] p-3">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#C65B32] truncate">
                    {baiduInfo?.rating ? '麺と私' : '麺と私 · 面友分'}
                  </span>
                  <BowlScoreIcon fill="full" size={14} />
                </div>
                {displayAvgScore !== null ? (
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="font-hand text-[26px] font-bold text-[#E47D55] leading-none tabular-nums">
                      {displayAvgScore.toFixed(1)}
                    </span>
                    <span className="text-[10.5px] text-[#C65B32]/80">/ 5.0</span>
                  </div>
                ) : (
                  <div className="mt-2 text-xs font-medium text-[#A8988C]">待首位面友打分</div>
                )}
                <p className="mt-1 text-[10.5px] text-[#8C7C72] truncate">
                  {displayReviewCount > 0
                    ? `共 ${displayReviewCount} 条手账评价`
                    : '写下你的真实吃面感受'}
                </p>
              </div>
            </div>

            {/* 1-Tap Direct Jump to Full Reviews on Major Platforms */}
            <div className="pt-2 paper-dashed space-y-2">
              <div className="text-[11px] font-semibold text-[#6B5B53]">
                去各平台看真实文字评价与晒图
              </div>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={reviewLinks.dianping}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#FFF4EE] border border-[#F5D2BE] px-3 py-2 text-[11.5px] font-semibold text-[#C85A26] flex items-center justify-between active:scale-95 transition-transform"
                >
                  <span>大众点评看评价</span>
                  <ExternalLink size={12} className="shrink-0 opacity-75" />
                </a>
                <a
                  href={reviewLinks.xiaohongshu}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#FDF2F3] border border-[#F3CDD2] px-3 py-2 text-[11.5px] font-semibold text-[#C24558] flex items-center justify-between active:scale-95 transition-transform"
                >
                  <span>小红书看探店图</span>
                  <ExternalLink size={12} className="shrink-0 opacity-75" />
                </a>
                <a
                  href={reviewLinks.meituan}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#FFF9E6] border border-[#F2DF9F] px-3 py-2 text-[11.5px] font-semibold text-[#9A6F0F] flex items-center justify-between active:scale-95 transition-transform"
                >
                  <span>美团查团购口碑</span>
                  <ExternalLink size={12} className="shrink-0 opacity-75" />
                </a>
                <a
                  href={reviewLinks.amapDetail}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#EEF5F7] border border-[#C6DEE6] px-3 py-2 text-[11.5px] font-semibold text-[#2E6B84] flex items-center justify-between active:scale-95 transition-transform"
                >
                  <span>高德看门店详情</span>
                  <ExternalLink size={12} className="shrink-0 opacity-75" />
                </a>
                {baiduInfo && (
                  <a
                    href={reviewLinks.baiduDetail}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="col-span-2 rounded-xl bg-[#F2F7FC] border border-[#C9DDF2] px-3 py-2 text-[11.5px] font-semibold text-[#2F6396] flex items-center justify-between active:scale-95 transition-transform"
                  >
                    <span>
                      百度地图看详情与评价
                      {baiduInfo.commentNum ? `（${baiduInfo.commentNum} 条评论）` : ''}
                    </span>
                    <ExternalLink size={12} className="shrink-0 opacity-75" />
                  </a>
                )}
              </div>
              <p className="text-[10.5px] text-[#9A8B81] leading-relaxed">
                第三方逐条文字评论受平台权限限制无法直接抓取，点上方可一键直达原平台看真实评价与实拍。
              </p>
            </div>
          </section>

          {/* Rating Summary & Community Reviews */}
          <section className="paper-card rounded-[22px] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles size={15} className="text-[#E47D55]" />
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  面友评分与评价
                </h3>
              </div>
              <span className="text-[11px] text-[#8C7C72]">
                {displayReviewCount > 0 ? `共 ${displayReviewCount} 条记录` : '待首位试吃官'}
              </span>
            </div>

            {displayAvgScore !== null ? (
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((i) => {
                        const fill: 'full' | 'half' | 'empty' =
                          displayAvgScore >= i
                            ? 'full'
                            : displayAvgScore >= i - 0.5
                              ? 'half'
                              : 'empty';
                        return <BowlScoreIcon key={i} fill={fill} size={22} />;
                      })}
                    </div>
                    {reviewsData && reviewsData.summary.reviewCount > 0 && (
                      <p className="mt-1 text-[11px] text-[#6B5B53]">
                        {reviewsData.summary.revisitMustPercent}% 的面友表示还会二刷
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <span className="font-hand text-3xl font-bold text-[#E47D55] leading-none tabular-nums">
                      {displayAvgScore.toFixed(1)}
                    </span>
                    <span className="block text-[10px] text-[#8C7C72]">/ 5.0 分</span>
                  </div>
                </div>

                {reviewsData?.summary.subScoreAvg && (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-2 paper-dashed text-[11px]">
                    {(
                      [
                        ['面条', reviewsData.summary.subScoreAvg.noodle],
                        ['汤酱', reviewsData.summary.subScoreAvg.soupOrSauce],
                        ['配菜', reviewsData.summary.subScoreAvg.toppings],
                        ['氛围', reviewsData.summary.subScoreAvg.vibe],
                      ] as [string, number][]
                    ).map(([label, val]) => (
                      <div key={label} className="flex items-center gap-2">
                        <span className="text-[#8C7C72] w-8">{label}</span>
                        <div className="flex-1 h-1.5 rounded-full bg-[#EAE0D2] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#E47D55]"
                            style={{ width: `${(val / 5) * 100}%` }}
                          />
                        </div>
                        <span className="font-mono-receipt text-[#E47D55] font-semibold w-6 text-right">
                          {val.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {reviewsData && reviewsData.summary.topTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {reviewsData.summary.topTags.map((t) => (
                      <span
                        key={t.tag}
                        className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-0.5 text-[11px] text-[#6B5B53]"
                      >
                        #{t.tag} <span className="text-[#E47D55]">{t.count}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-[#FAF6F0] border border-dashed border-[#DFD2C0] py-6 px-4 text-center">
                <p className="text-xs font-medium text-[#6B5B53]">
                  还没有面友记录过这家店呢
                </p>
                <p className="mt-1 text-[11px] text-[#8C7C72]">
                  吃完点下面「去打分」，成为第一位探店试吃官吧～
                </p>
              </div>
            )}

            {/* Reviews List */}
            {loading ? (
              <div className="py-4 text-center text-xs text-[#8C7C72]">正在加载面友评价…</div>
            ) : (
              allDisplayReviews.length > 0 && (
                <div className="space-y-2.5">
                  {allDisplayReviews.map((rev) => {
                    const revMeta = REVISIT_META[rev.revisit] ?? REVISIT_META.must;
                    const localEntry = rev.isMine
                      ? localMatchedEntries.find((e) => e.id === rev.id)
                      : undefined;
                    return (
                      <div
                        key={rev.id}
                        onClick={() => {
                          if (localEntry) {
                            onClose();
                            onSelectLocalEntry(localEntry);
                          }
                        }}
                        className={`rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2 ${
                          localEntry ? 'cursor-pointer active:scale-[0.99] transition-transform' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                rev.isMine
                                  ? 'bg-[#FDF0E9] text-[#E47D55]'
                                  : 'bg-[#FFFDF9] border border-[#EAE0D2] text-[#6B5B53]'
                              }`}
                            >
                              {rev.authorLabel}
                            </span>
                            <span className="text-[11px] font-mono-receipt text-[#8C7C72]">
                              {rev.eatenAt}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <BowlScoreIcon fill="full" size={14} />
                            <span className="font-hand text-lg font-bold text-[#E47D55] leading-none">
                              {rev.overallScore.toFixed(1)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span className="font-serif-jp text-xs font-bold text-[#3B2F2A]">
                                {rev.noodleName}
                              </span>
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-medium border"
                                style={{
                                  backgroundColor: revMeta.badgeBg,
                                  color: revMeta.badgeText,
                                  borderColor: revMeta.border,
                                }}
                              >
                                {revMeta.label}
                              </span>
                              {rev.price !== undefined && rev.price > 0 && (
                                <span className="text-[10.5px] font-mono-receipt text-[#8C7C72]">
                                  ¥{rev.price}
                                </span>
                              )}
                            </div>
                            {rev.note && (
                              <p className="mt-1.5 text-xs leading-relaxed text-[#5A4B43]">
                                {rev.note}
                              </p>
                            )}
                          </div>
                          {rev.coverPhoto && (
                            <AuthImage
                              src={rev.coverPhoto}
                              alt={rev.noodleName}
                              className="w-14 h-14 rounded-xl object-cover shrink-0 border border-[#EAE0D2]"
                            />
                          )}
                        </div>

                        {(rev.stamp || rev.tags.length > 0) && (
                          <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                            {rev.stamp && <RubberStamp stampId={rev.stamp} size="sm" />}
                            {rev.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md bg-[#FFFDF9] border border-[#EAE0D2] px-1.5 py-0.5 text-[10px] text-[#8C7C72]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </section>
        </div>

        {/* Sticky Footer CTA */}
        <footer className="shrink-0 px-4 pt-2.5 pb-4 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] safe-bottom flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleWish}
            className={`shrink-0 rounded-2xl px-4 py-3 text-xs font-bold border inline-flex items-center gap-1.5 transition-all active:scale-95 ${
              alreadyInWish
                ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
            }`}
          >
            {alreadyInWish ? <BookmarkCheck size={15} /> : <BookmarkPlus size={15} />}
            <span>{alreadyInWish ? '再添想吃' : '想吃'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onRatePlace(place);
            }}
            className="flex-1 rounded-2xl bg-[#E47D55] py-3 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
          >
            <Utensils size={16} />
            <span>我吃过 · 记一碗打分</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
