import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Heart,
  Image as ImageIcon,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Utensils,
} from 'lucide-react';
import {
  REVISIT_META,
  type FootprintStatusFilter,
  type MapViewportBounds,
  type NoodleEntry,
  type ResolvedLocation,
  type RoutePoint,
  type ShopAggregate,
  type ShopPrefRecord,
  type WishItem,
} from '../types/noodle';
import {
  buildShopIndex,
  isGenericWishDish,
} from '../utils/shopIndex';
import { BowlScoreIcon, EmptyBowlIllustration } from './icons/NoodleIcons';
import { FootprintPosterModal } from './FootprintPosterModal';
import { LocationBackfillModal } from './LocationBackfillModal';

const NoodleMapView = lazy(() =>
  import('./NoodleMapView').then((m) => ({ default: m.NoodleMapView }))
);

interface FootprintViewProps {
  entries: NoodleEntry[];
  wishes: WishItem[];
  shopPrefs: ShopPrefRecord[];
  userLocation: ResolvedLocation | null;
  initialFilter?: FootprintStatusFilter;
  initialFocusCenter?: RoutePoint | null;
  onSwitchToNearby: () => void;
  onOpenShopArchive: (shopKey: string) => void;
  onRepeatOrder: (entry: NoodleEntry) => void;
  onRateShopNewBowl: (shop: ShopAggregate) => void;
  onConvertWishToEntry: (wish: WishItem) => void;
  onLocationBackfilled: (msg: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

const STATUS_PILLS: Array<{ id: FootprintStatusFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'wish', label: '想吃' },
  { id: 'visited', label: '吃过' },
  { id: 'must', label: '必二刷' },
  { id: 'blacklist', label: '避雷' },
  { id: 'fiveStar', label: '五星' },
];

export const FootprintView: React.FC<FootprintViewProps> = ({
  entries,
  wishes,
  shopPrefs,
  userLocation,
  initialFilter = 'all',
  initialFocusCenter = null,
  onSwitchToNearby,
  onOpenShopArchive,
  onRepeatOrder,
  onRateShopNewBowl,
  onConvertWishToEntry,
  onLocationBackfilled,
  onShowToast,
}) => {
  const [statusFilter, setStatusFilter] = useState<FootprintStatusFilter>(initialFilter);
  const [cityFilter, setCityFilter] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [mapUnavailableMsg, setMapUnavailableMsg] = useState<string | null>(null);
  const [viewportBounds, setViewportBounds] = useState<MapViewportBounds | null>(null);
  const [selectedShopKey, setSelectedShopKey] = useState<string | null>(null);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);

  // Sync external filter jumps (e.g. from Nearby "附近有 N 家你想吃的店" banner)
  useEffect(() => {
    setStatusFilter(initialFilter);
    setViewportBounds(null);
  }, [initialFilter]);

  const indexResult = useMemo(
    () =>
      buildShopIndex(entries, wishes, shopPrefs, {
        city: cityFilter || undefined,
        month: monthFilter || undefined,
        statusFilter,
        bounds: viewportBounds,
      }),
    [entries, wishes, shopPrefs, cityFilter, monthFilter, statusFilter, viewportBounds]
  );

  // List displays viewport shops when bounds are set, otherwise all filtered shops (including unlocated when viewing all)
  const displayListShops = useMemo(() => {
    if (viewportBounds) return indexResult.viewportShops;
    return indexResult.filteredShops;
  }, [viewportBounds, indexResult.viewportShops, indexResult.filteredShops]);

  const mapCardShops = indexResult.viewportShops.length > 0
    ? indexResult.viewportShops
    : indexResult.locatedFilteredShops;

  const activeShopIdx = useMemo(() => {
    if (mapCardShops.length === 0) return -1;
    if (!selectedShopKey) return 0;
    const found = mapCardShops.findIndex((s) => s.shopKey === selectedShopKey);
    return found >= 0 ? found : 0;
  }, [mapCardShops, selectedShopKey]);

  const activeShop = activeShopIdx >= 0 ? mapCardShops[activeShopIdx] : null;

  // Map center prioritizes explicit focus -> first located shop -> userLocation -> default Shanghai
  const mapCenter: RoutePoint = useMemo(() => {
    if (initialFocusCenter) return initialFocusCenter;
    if (indexResult.locatedFilteredShops[0]?.hasLocation) {
      return {
        lat: indexResult.locatedFilteredShops[0].lat!,
        lng: indexResult.locatedFilteredShops[0].lng!,
      };
    }
    if (userLocation) return { lat: userLocation.lat, lng: userLocation.lng };
    return { lat: 31.2304, lng: 121.4737 };
  }, [initialFocusCenter, indexResult.locatedFilteredShops, userLocation]);

  const viewportWishCount = useMemo(
    () => indexResult.viewportShops.filter((s) => s.pendingWishes.length > 0).length,
    [indexResult.viewportShops]
  );

  const pendingBackfillCount =
    indexResult.pendingLocationEntries.length + indexResult.pendingLocationWishes.length;

  const handleMapUnavailable = (reason: string) => {
    setMapUnavailableMsg(reason);
    setViewMode('list');
  };

  const renderStatusBadge = (shop: ShopAggregate) => {
    if (shop.pinStatus === 'must') {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10.5px] font-bold text-[#4E7552]">
          <Heart size={10} fill="#4E7552" />
          必二刷
        </span>
      );
    }
    if (shop.pinStatus === 'blacklist') {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FAEEF0] border border-[#EFCFD4] px-2 py-0.5 text-[10.5px] font-bold text-[#B44B48]">
          ! 避雷
        </span>
      );
    }
    if (shop.pinStatus === 'wish') {
      return (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-2 py-0.5 text-[10.5px] font-bold text-[#9E6E16]">
          <Bookmark size={10} fill="#E2AC44" />
          想吃
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10.5px] font-bold text-[#C65B32]">
        吃过
      </span>
    );
  };

  const renderShopCardContent = (shop: ShopAggregate, compact = false) => {
    const cumulativeShop = indexResult.byKey.get(shop.shopKey);
    const revMeta = shop.latestRevisit ? REVISIT_META[shop.latestRevisit] : null;
    const primaryWish = shop.pendingWishes[0];

    return (
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] truncate">
                {shop.shopName}
              </h3>
              {renderStatusBadge(shop)}
              {shop.showWishBadge && (
                <span className="rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-1.5 py-0.5 text-[9.5px] font-bold text-[#9E6E16]">
                  +想吃
                </span>
              )}
              {shop.showFiveStarCrownOnMap && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF8EB] border border-[#F0D6A8] px-1.5 py-0.5 text-[9.5px] font-bold text-[#B17D1E]">
                  <Crown size={9} className="text-[#D4942A]" />
                  曾五星
                </span>
              )}
            </div>

            <div className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[#8C7C72]">
              {shop.avgScore !== null && (
                <span className="inline-flex items-center gap-1 font-bold text-[#C65B32]">
                  <BowlScoreIcon fill="full" size={12} />
                  我评 {shop.avgScore.toFixed(1)}
                </span>
              )}
              {shop.totalBowls > 0 && (
                <span>
                  {monthFilter ? `本月 ${shop.totalBowls} 碗` : `累计 ${shop.visitDays} 天 · ${shop.totalBowls} 碗`}
                  {monthFilter && cumulativeShop && cumulativeShop.totalBowls > shop.totalBowls
                    ? `（累计 ${cumulativeShop.totalBowls} 碗）`
                    : ''}
                </span>
              )}
              {shop.city && <span>· {shop.city}</span>}
              {!shop.hasLocation && (
                <span className="text-[#A87822] font-medium">· 待补位置</span>
              )}
            </div>

            {shop.latestEntry ? (
              <p className="mt-1 text-xs text-[#5A4B43] truncate">
                上次点了「{shop.latestEntry.noodleName}」
                {typeof shop.latestEntry.price === 'number' ? ` ¥${shop.latestEntry.price}` : ''}
                {revMeta ? ` · ${revMeta.label}` : ''}
              </p>
            ) : primaryWish ? (
              <div className="mt-1 text-xs text-[#5A4B43] space-y-0.5">
                <p className="truncate font-medium text-[#C65B32]">
                  {isGenericWishDish(primaryWish.recommendedNoodle)
                    ? '待拔草面馆'
                    : `想点：${primaryWish.recommendedNoodle}`}
                </p>
                {(primaryWish.recommendReason || primaryWish.memo) && (
                  <p className="text-[11px] text-[#7D6D63] truncate">
                    {primaryWish.recommendReason || primaryWish.memo}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>

        <div className={`grid gap-2 pt-2 paper-dashed ${compact ? 'grid-cols-2' : 'grid-cols-2'}`}>
          <button
            type="button"
            onClick={() => onOpenShopArchive(shop.shopKey)}
            className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] py-2 text-xs font-bold text-[#5A4B43] active:scale-95"
          >
            {shop.totalBowls > 0 ? '看档案' : '看心愿详情'}
          </button>

          {shop.latestEntry ? (
            <button
              type="button"
              onClick={() => onRepeatOrder(shop.latestEntry!)}
              className="rounded-xl bg-[#E47D55] py-2 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1 active:scale-95"
            >
              <RotateCcw size={12} />
              再吃一碗
            </button>
          ) : primaryWish ? (
            <button
              type="button"
              onClick={() => onConvertWishToEntry(primaryWish)}
              className="rounded-xl bg-[#E47D55] py-2 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1 active:scale-95"
            >
              <Utensils size={12} />
              去打分拔草
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onRateShopNewBowl(shop)}
              className="rounded-xl bg-[#E47D55] py-2 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1 active:scale-95"
            >
              <Utensils size={12} />
              记一碗
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* City & Month Selectors + Back to Me */}
      <div className="px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <select
          aria-label="按城市筛选足迹"
          value={cityFilter}
          onChange={(e) => {
            setCityFilter(e.target.value);
            setViewportBounds(null);
            setSelectedShopKey(null);
          }}
          className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1.5 text-xs font-semibold text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
        >
          <option value="">全部城市 ({indexResult.availableCities.length || 0})</option>
          {indexResult.availableCities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          aria-label="按月份筛选足迹"
          value={monthFilter}
          onChange={(e) => {
            setMonthFilter(e.target.value);
            setSelectedShopKey(null);
          }}
          className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1.5 text-xs font-medium text-[#6B5B53] focus:outline-none focus:border-[#E47D55]"
        >
          <option value="">累计全部时间</option>
          {indexResult.availableMonths.map((m) => (
            <option key={m} value={m}>
              {m} 月
            </option>
          ))}
        </select>

        {userLocation && (
          <button
            type="button"
            onClick={() => {
              setCityFilter('');
              setViewportBounds(null);
              onShowToast(`已回到 ${userLocation.city || '当前位置'} 附近视角`);
            }}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-[11px] font-medium text-[#6B5B53] active:scale-95"
          >
            <LocateFixed size={11} className="text-[#E47D55]" />
            回到我附近
          </button>
        )}
      </div>

      {/* 6 Status Filter Pills */}
      <div className="px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {STATUS_PILLS.map((pill) => {
          const active = statusFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => {
                setStatusFilter(pill.id);
                setSelectedShopKey(null);
              }}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                  : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
              }`}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* Summary Bar (unlocated items kept strictly separate from viewport shop count!) */}
      <div className="px-4 flex items-center justify-between gap-2 text-[11px] text-[#7D6D63]">
        <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1">
          <span>
            {viewportBounds ? '视野内' : monthFilter ? `${monthFilter} ` : '已定位'}{' '}
            <strong className="text-[#3B2F2A]">{indexResult.viewportShops.length}</strong> 家
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#B17D1E]">{viewportWishCount}</strong> 家想吃
          </span>
          {pendingBackfillCount > 0 && (
            <>
              <span>·</span>
              <button
                type="button"
                onClick={() => setBackfillOpen(true)}
                className="font-bold text-[#C65B32] underline underline-offset-2"
              >
                {pendingBackfillCount} 条待补位置
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setViewMode((m) => (m === 'map' ? 'list' : 'map'))}
          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#5A4B43]"
        >
          {viewMode === 'map' ? <List size={11} /> : <MapIcon size={11} />}
          {viewMode === 'map' ? '切到列表' : '切到地图'}
        </button>
      </div>

      {/* Map Auto-Fallback Notice when offline or map SDK fails */}
      {mapUnavailableMsg && viewMode === 'list' && (
        <div className="mx-4 rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] px-3 py-2 text-[11px] text-[#8A5A12] flex items-center justify-between gap-2">
          <span>{mapUnavailableMsg}</span>
          <button
            type="button"
            onClick={() => {
              setMapUnavailableMsg(null);
              setViewMode('map');
            }}
            className="shrink-0 font-bold text-[#C65B32] underline"
          >
            重试地图
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="px-4 space-y-3">
        {indexResult.allShops.length === 0 ? (
          <div className="paper-card rounded-[22px] px-6 py-10 text-center flex flex-col items-center">
            <EmptyBowlIllustration size={116} />
            <p className="mt-2 text-sm font-bold text-[#5A4B43]">你的面馆足迹还没有点亮呢</p>
            <p className="mt-1 text-xs text-[#8C7C72] leading-relaxed">
              去「附近找面」收藏想吃的店，或记下一碗外出探店手账，就能在这里生成专属面馆地图～
            </p>
            <button
              type="button"
              onClick={onSwitchToNearby}
              className="mt-3 rounded-full bg-[#E47D55] px-4 py-2 text-xs font-bold text-white inline-flex items-center gap-1"
            >
              <Compass size={13} />
              去查附近新店
            </button>
          </div>
        ) : viewMode === 'map' ? (
          <div className="space-y-3">
            <Suspense
              fallback={
                <div className="h-[300px] rounded-[20px] border border-[#EAE0D2] bg-[#FAF6F0] flex items-center justify-center text-xs text-[#8C7C72]">
                  正在铺开你的个人足迹地图…
                </div>
              }
            >
              <NoodleMapView
                center={mapCenter}
                userLocation={userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null}
                footprintShops={indexResult.locatedFilteredShops}
                selectedShopKey={activeShop?.shopKey ?? null}
                heightClassName="h-[36dvh] min-h-[255px] max-h-[340px]"
                defaultZoom={13}
                onSelectFootprintShop={(shop) => setSelectedShopKey(shop.shopKey)}
                onViewportBoundsChange={(b) => setViewportBounds(b)}
                onMapUnavailable={handleMapUnavailable}
              />
            </Suspense>

            {/* Bottom Shop Half-Card with Prev / Next across viewport shops */}
            {activeShop ? (
              <article className="paper-card rounded-[22px] p-3.5 space-y-2 shadow-sm">
                {mapCardShops.length > 1 && (
                  <div className="flex items-center justify-between text-[10.5px] text-[#8C7C72]">
                    <span>点标记或左右切换当前视野门店</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="上一家足迹店"
                        onClick={() => {
                          const prev =
                            (activeShopIdx - 1 + mapCardShops.length) % mapCardShops.length;
                          setSelectedShopKey(mapCardShops[prev].shopKey);
                        }}
                        className="w-6 h-6 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
                      >
                        <ChevronLeft size={12} />
                      </button>
                      <span className="tabular-nums min-w-[28px] text-center">
                        {activeShopIdx + 1}/{mapCardShops.length}
                      </span>
                      <button
                        type="button"
                        aria-label="下一家足迹店"
                        onClick={() => {
                          const next = (activeShopIdx + 1) % mapCardShops.length;
                          setSelectedShopKey(mapCardShops[next].shopKey);
                        }}
                        className="w-6 h-6 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
                      >
                        <ChevronRight size={12} />
                      </button>
                    </div>
                  </div>
                )}
                {renderShopCardContent(activeShop, true)}
              </article>
            ) : (
              <div className="paper-card rounded-[20px] p-5 text-center space-y-2 text-xs text-[#8C7C72]">
                <p>当前筛选或地图视野内暂无已定位的面馆点位</p>
                <div className="flex items-center justify-center gap-2">
                  {viewportBounds && (
                    <button
                      type="button"
                      onClick={() => setViewportBounds(null)}
                      className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1 text-[11px] font-bold text-[#C65B32]"
                    >
                      查看全部点位
                    </button>
                  )}
                  {pendingBackfillCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setBackfillOpen(true)}
                      className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1 text-[11px] font-semibold text-[#5A4B43]"
                    >
                      去补全 {pendingBackfillCount} 条位置
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* List Equivalence View (works 100% offline & without GPS!) */
          <div className="space-y-2.5">
            {viewportBounds && (
              <div className="rounded-2xl bg-[#FDF0E9]/80 border border-[#F4C8B3] px-3 py-2 flex items-center justify-between text-[11.5px] text-[#C65B32]">
                <span>已保留地图视野范围（{displayListShops.length} 家）</span>
                <button
                  type="button"
                  onClick={() => setViewportBounds(null)}
                  className="font-bold underline underline-offset-2"
                >
                  查看全部
                </button>
              </div>
            )}

            {displayListShops.length === 0 ? (
              <div className="paper-card rounded-[20px] p-6 text-center text-xs text-[#8C7C72] space-y-2">
                <p>当前条件下暂无匹配面馆</p>
                {(statusFilter !== 'all' || cityFilter || monthFilter || viewportBounds) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all');
                      setCityFilter('');
                      setMonthFilter('');
                      setViewportBounds(null);
                    }}
                    className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1 text-[11px] font-bold text-[#C65B32]"
                  >
                    重置全部筛选
                  </button>
                )}
              </div>
            ) : (
              displayListShops.map((shop) => (
                <article
                  key={shop.shopKey}
                  className={`paper-card rounded-[20px] p-3.5 ${
                    selectedShopKey === shop.shopKey ? 'ring-2 ring-[#E47D55]/50' : ''
                  }`}
                >
                  {renderShopCardContent(shop)}
                </article>
              ))
            )}
          </div>
        )}

        {/* Bottom Action Row: Footprint Poster + Backfill + Explore Nearby */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => setPosterOpen(true)}
            className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] py-2.5 px-3 text-xs font-bold text-[#3B2F2A] inline-flex items-center justify-center gap-1.5 active:scale-95"
          >
            <ImageIcon size={14} className="text-[#E47D55]" />
            做足迹海报
          </button>
          <button
            type="button"
            onClick={onSwitchToNearby}
            className="rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] py-2.5 px-3 text-xs font-bold text-[#C65B32] inline-flex items-center justify-center gap-1.5 active:scale-95"
          >
            <Compass size={14} />
            查附近新店
          </button>
        </div>

        {pendingBackfillCount > 0 && (
          <button
            type="button"
            onClick={() => setBackfillOpen(true)}
            className="w-full rounded-2xl bg-[#FFFDF9] border border-dashed border-[#DFD2C0] px-3.5 py-2.5 flex items-center justify-between text-xs text-[#6B5B53]"
          >
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={13} className="text-[#E47D55]" />
              有 {pendingBackfillCount} 条记录尚未绑定地图位置（点此补全）
            </span>
            <ChevronRight size={14} className="text-[#B5A79D]" />
          </button>
        )}
      </main>

      {/* F1 Location Backfill Modal */}
      <LocationBackfillModal
        open={backfillOpen}
        pendingEntries={indexResult.pendingLocationEntries}
        pendingWishes={indexResult.pendingLocationWishes}
        onClose={() => setBackfillOpen(false)}
        onChanged={onLocationBackfilled}
      />

      {/* F1 Footprint Schematic Poster Modal (AC21) */}
      <FootprintPosterModal
        open={posterOpen}
        shops={indexResult.allShops}
        availableCities={indexResult.availableCities}
        availableMonths={indexResult.availableMonths}
        initialCity={cityFilter}
        initialMonth={monthFilter}
        onClose={() => setPosterOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
