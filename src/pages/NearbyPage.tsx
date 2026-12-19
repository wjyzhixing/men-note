import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Route,
  Search,
  Share2,
  Sparkles,
  Star,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import {
  REVISIT_META,
  type FootprintStatusFilter,
  type LocationSuggestion,
  type NearbyPlace,
  type NoodleEntry,
  type ResolvedLocation,
  type ShopAggregate,
  type ShopPrefRecord,
  type WishDraftPrefill,
  type WishItem,
} from '../types/noodle';
import {
  apiEnrichNearbyAmap,
  apiNearbyPlaces,
  apiRegeoLocation,
  apiSearchLocations,
} from '../services/api';
import {
  copyToClipboard,
  formatDistance,
  getCurrentGpsPosition,
  loadCachedNearbyState,
  saveCachedNearbyState,
} from '../utils/location';
import { findNearbyPendingWishShops } from '../utils/shopIndex';
import { BowlScoreIcon, EmptyBowlIllustration } from '../components/icons/NoodleIcons';
import { PlaceDetailSheet } from '../components/PlaceDetailSheet';

const NoodleMapView = lazy(() =>
  import('../components/NoodleMapView').then((m) => ({ default: m.NoodleMapView }))
);
const FootprintView = lazy(() =>
  import('../components/FootprintView').then((m) => ({ default: m.FootprintView }))
);

interface NearbyPageProps {
  token?: string;
  localEntries: NoodleEntry[];
  wishes: WishItem[];
  shopPrefs: ShopPrefRecord[];
  allShops: ShopAggregate[];
  onRatePlace: (place: NearbyPlace) => void;
  onOpenWishEditor: (prefill: WishDraftPrefill) => void;
  onOpenShopArchive: (shopKey: string) => void;
  onRepeatOrder: (entry: NoodleEntry) => void;
  onRateShopNewBowl: (shop: ShopAggregate) => void;
  onConvertWishToEntry: (wish: WishItem) => void;
  onLocationBackfilled: (msg: string) => Promise<void>;
  onSelectLocalEntry: (entry: NoodleEntry) => void;
  onOpenAiAssistant: (currentLocation: ResolvedLocation | null) => void;
  meetupEnabled?: boolean;
  onOpenMeetupCreate?: (nearbyPlaces: NearbyPlace[]) => void;
  onShowToast: (msg: string) => void;
}

interface QuickPreset {
  id: string;
  label: string;
  keyword: string;
  mode: 'noodle' | 'all';
}

const FLAVOR_PRESETS: QuickPreset[] = [
  { id: 'noodle-all', label: '附近面馆', keyword: '面馆', mode: 'noodle' },
  { id: 'ramen', label: '日式拉面', keyword: '拉面', mode: 'noodle' },
  { id: 'beef', label: '牛肉面', keyword: '牛肉面', mode: 'noodle' },
  { id: 'dry', label: '拌面炒面', keyword: '拌面', mode: 'noodle' },
  { id: 'pasta', label: '意面', keyword: '意面', mode: 'noodle' },
  { id: 'udon', label: '乌冬荞麦', keyword: '乌冬', mode: 'noodle' },
  { id: 'rice', label: '米线粉类', keyword: '米线', mode: 'noodle' },
  { id: 'all-food', label: '全部餐馆', keyword: '', mode: 'all' },
];

const RADIUS_OPTIONS = [
  { value: 500, label: '500m' },
  { value: 1000, label: '1km' },
  { value: 2000, label: '2km' },
  { value: 5000, label: '5km' },
];

const HOT_AREAS = ['三里屯', '国贸', '静安寺', '新天地', '西湖湖滨', '春熙路', '天河城'];

export const NearbyPage: React.FC<NearbyPageProps> = ({
  token,
  localEntries,
  wishes,
  shopPrefs,
  allShops,
  onRatePlace,
  onOpenWishEditor,
  onOpenShopArchive,
  onRepeatOrder,
  onRateShopNewBowl,
  onConvertWishToEntry,
  onLocationBackfilled,
  onSelectLocalEntry,
  onOpenAiAssistant,
  meetupEnabled = true,
  onOpenMeetupCreate,
  onShowToast,
}) => {
  const [subMode, setSubMode] = useState<'explore' | 'footprint'>('explore');
  const [footprintInitialFilter, setFootprintInitialFilter] =
    useState<FootprintStatusFilter>('all');
  const initialCacheRef = useRef(loadCachedNearbyState<NearbyPlace, ResolvedLocation>());
  const cached = initialCacheRef.current;

  const [location, setLocation] = useState<ResolvedLocation | null>(cached?.location ?? null);
  const [locating, setLocating] = useState(false);
  const [locationHint, setLocationHint] = useState<string | null>(null);

  const [activePreset, setActivePreset] = useState<QuickPreset>(
    () => FLAVOR_PRESETS.find((p) => p.id === cached?.presetId) ?? FLAVOR_PRESETS[0]
  );
  const [searchInput, setSearchInput] = useState(cached?.submittedKeyword ?? '');
  const [submittedKeyword, setSubmittedKeyword] = useState(cached?.submittedKeyword ?? '');
  const [radius, setRadius] = useState(cached?.radius ?? 2000);
  const [sortBy, setSortBy] = useState<'distance' | 'score'>(cached?.sortBy ?? 'distance');

  const [places, setPlaces] = useState<NearbyPlace[]>(cached?.places ?? []);
  const [totalCount, setTotalCount] = useState(cached?.totalCount ?? 0);
  const [page, setPage] = useState(cached?.page ?? 1);
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? false);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const skipInitialFetchRef = useRef(Boolean(cached && cached.places.length > 0));

  // Manual Area Picker Modal
  const [areaPickerOpen, setAreaPickerOpen] = useState(false);
  const [areaQuery, setAreaQuery] = useState('');
  const [areaResults, setAreaResults] = useState<LocationSuggestion[]>([]);
  const [searchingArea, setSearchingArea] = useState(false);

  // Selected Place Detail Sheet, View Mode & Copy feedback
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [mapActivePlaceId, setMapActivePlaceId] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<NearbyPlace | null>(null);
  const [sheetOpenWithRoute, setSheetOpenWithRoute] = useState(false);
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);

  const detectLocation = useCallback(async (preferGps = true) => {
    setLocating(true);
    setErrorMsg(null);
    setLocationHint(null);
    try {
      if (preferGps) {
        try {
          const gps = await getCurrentGpsPosition(8000);
          const resolved = await apiRegeoLocation({
            lat: gps.lat,
            lng: gps.lng,
            coordType: 'wgs84',
          });
          setLocation({ ...resolved, source: 'gps' });
          return;
        } catch {
          // Graceful fallback to IP location
          setLocationHint('未获取到 GPS 精确定位，已自动切到城市定位，可随时点上方切换商圈');
        }
      }
      const ipLoc = await apiRegeoLocation();
      setLocation({ ...ipLoc, source: 'ip' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '定位服务暂时不可用，请稍后重试');
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!initialCacheRef.current?.location) {
      detectLocation(true);
    }
  }, [detectLocation]);

  const effectiveMode: 'noodle' | 'all' = submittedKeyword.trim()
    ? 'noodle'
    : activePreset.mode;
  const effectiveKeyword = submittedKeyword.trim() || activePreset.keyword;

  const fetchPlaces = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!location) return;
      if (append) setLoadingMore(true);
      else setLoadingPlaces(true);
      setErrorMsg(null);

      try {
        const res = await apiNearbyPlaces(
          {
            lat: location.lat,
            lng: location.lng,
            coordType: 'gcj02',
            keyword: effectiveKeyword,
            mode: effectiveMode,
            radius,
            page: targetPage,
            pageSize: 15,
          },
          token
        );
        setTotalCount(res.count);
        setPage(res.page);
        setHasMore(res.hasMore);
        setPlaces((prev) => (append ? [...prev, ...res.places] : res.places));

        // Silent background hydration when Cloudflare->Amap timed out on initial 1.3s cap
        if (res.amapPending && res.places.length > 0) {
          apiEnrichNearbyAmap({
            lat: res.center.lat,
            lng: res.center.lng,
            keyword: effectiveKeyword,
            mode: effectiveMode,
            radius,
            page: targetPage,
            items: res.places.map((p) => ({
              id: p.id,
              title: p.title,
              lat: p.location.lat,
              lng: p.location.lng,
            })),
          })
            .then(({ matched, baiduMatched }) => {
              const hasAmap = Boolean(matched && Object.keys(matched).length > 0);
              const hasBaidu = Boolean(baiduMatched && Object.keys(baiduMatched).length > 0);
              if (!hasAmap && !hasBaidu) return;
              setPlaces((prev) =>
                prev.map((p) => {
                  const nextAmap = matched?.[p.id] && !p.amap ? matched[p.id] : p.amap;
                  const nextBaidu = baiduMatched?.[p.id] && !p.baidu ? baiduMatched[p.id] : p.baidu;
                  if (nextAmap === p.amap && nextBaidu === p.baidu) return p;
                  return { ...p, amap: nextAmap, baidu: nextBaidu };
                })
              );
            })
            .catch(() => undefined);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '附近面馆加载失败，请重试');
      } finally {
        setLoadingPlaces(false);
        setLoadingMore(false);
      }
    },
    [location, effectiveKeyword, effectiveMode, radius, token]
  );

  useEffect(() => {
    if (!location) return;
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      return;
    }
    fetchPlaces(1, false);
  }, [location, effectiveKeyword, effectiveMode, radius, fetchPlaces]);

  useEffect(() => {
    if (!location) return;
    saveCachedNearbyState<NearbyPlace, ResolvedLocation>({
      location,
      presetId: activePreset.id,
      submittedKeyword,
      radius,
      sortBy,
      places,
      totalCount,
      page,
      hasMore,
    });
  }, [location, activePreset.id, submittedKeyword, radius, sortBy, places, totalCount, page, hasMore]);

  // Merge local IndexedDB ratings so unlogged / just-saved bowls immediately appear on nearby cards
  const enrichedPlaces = useMemo(() => {
    const mapped = places.map((p) => {
      const targetName = p.title.trim();
      const mineLocal = localEntries.filter(
        (e) => !e.isSample && (e.poiId === p.id || e.shopName.trim() === targetName)
      );
      if (mineLocal.length === 0) return p;

      const avg = Number(
        (mineLocal.reduce((acc, e) => acc + e.overallScore, 0) / mineLocal.length).toFixed(1)
      );
      const mergedMyStats = p.myStats ?? {
        count: mineLocal.length,
        avgScore: avg,
        latestScore: mineLocal[0].overallScore,
        revisit: mineLocal[0].revisit,
      };
      return {
        ...p,
        myStats: mergedMyStats,
      };
    });

    if (sortBy === 'score') {
      return [...mapped].sort((a, b) => {
        const scoreA =
          a.communityStats.avgScore ?? a.myStats?.avgScore ?? a.amap?.rating ?? a.baidu?.rating ?? -1;
        const scoreB =
          b.communityStats.avgScore ?? b.myStats?.avgScore ?? b.amap?.rating ?? b.baidu?.rating ?? -1;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.distance - b.distance;
      });
    }
    return mapped;
  }, [places, localEntries, sortBy]);

  const mapSelectedIndex = useMemo(() => {
    if (enrichedPlaces.length === 0) return -1;
    if (!mapActivePlaceId) return 0;
    const idx = enrichedPlaces.findIndex((p) => p.id === mapActivePlaceId);
    return idx >= 0 ? idx : 0;
  }, [enrichedPlaces, mapActivePlaceId]);

  const mapSelectedPlace = mapSelectedIndex >= 0 ? enrichedPlaces[mapSelectedIndex] : null;

  // F2: Nearby Pending Wish Banner (within current search radius; distinguishes manual area vs GPS/IP!)
  const nearbyPendingWishes = useMemo(
    () =>
      findNearbyPendingWishShops(
        wishes,
        location ? { lat: location.lat, lng: location.lng } : null,
        radius
      ),
    [wishes, location, radius]
  );

  // Match selected place to personal ShopAggregate for F3 inline summary
  const selectedPlaceAggregate = useMemo(() => {
    if (!selectedPlace) return null;
    return (
      allShops.find(
        (s) =>
          (s.poiId && s.poiId === selectedPlace.id) ||
          s.shopName.trim() === selectedPlace.title.trim()
      ) ?? null
    );
  }, [selectedPlace, allShops]);

  const openPlaceDetail = (place: NearbyPlace, withRoute = false) => {
    setSheetOpenWithRoute(withRoute);
    setSelectedPlace(place);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedKeyword(searchInput.trim());
  };

  const handleSelectPreset = (preset: QuickPreset) => {
    setActivePreset(preset);
    setSearchInput('');
    setSubmittedKeyword('');
  };

  const handleCopyCard = async (
    e: React.MouseEvent,
    place: NearbyPlace,
    kind: 'name' | 'addr' | 'both'
  ) => {
    e.stopPropagation();
    const text =
      kind === 'name'
        ? place.title
        : kind === 'addr'
          ? place.address || place.title
          : `${place.title}｜${place.address || place.district || ''}`;

    const ok = await copyToClipboard(text);
    if (ok) {
      const key = `${place.id}:${kind}`;
      setCopiedIdKey(key);
      window.setTimeout(() => setCopiedIdKey((prev) => (prev === key ? null : prev)), 1500);
      onShowToast(
        kind === 'name'
          ? `已复制店名：${place.title}`
          : kind === 'addr'
            ? '已复制店铺地址'
            : '已复制「店名 + 地址」，可直接粘贴发微信！'
      );
    }
  };

  const handleSearchArea = async (queryText?: string) => {
    const q = (queryText ?? areaQuery).trim();
    if (!q) return;
    setSearchingArea(true);
    try {
      const res = await apiSearchLocations(q, location?.city || undefined);
      setAreaResults(res.items);
      if (res.items.length === 0) {
        onShowToast('没找到这个商圈，可以带上城市名试试，如「上海静安寺」');
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '商圈搜索失败');
    } finally {
      setSearchingArea(false);
    }
  };

  const handlePickArea = (item: LocationSuggestion) => {
    setLocation({
      lat: item.lat,
      lng: item.lng,
      city: item.city,
      district: item.district,
      landmark: item.title,
      address: item.address || item.title,
      source: 'manual',
    });
    setLocationHint(null);
    setAreaPickerOpen(false);
    setAreaQuery('');
    setAreaResults([]);
  };

  return (
    <div className="safe-bottom-nav">
      {/* Header + Segmented Switch (附近找面 | 我的足迹) */}
      <header className="px-4 pt-3 pb-2 safe-top">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-serif-jp text-[20px] font-bold text-[#3B2F2A] flex items-center gap-1.5">
              <Compass size={19} className="text-[#E47D55]" />
              {subMode === 'footprint' ? '我的吃面足迹' : '附近找面'}
            </h1>
            <p className="text-[11px] text-[#8C7C72] mt-0.5">
              {subMode === 'footprint'
                ? '全量个人面馆地图 · 离线也能按城按状态查店'
                : '地图找店 · 站内路线规划 · 高德口碑人均'}
            </p>
          </div>

          {subMode === 'explore' && (
            <button
              type="button"
              onClick={() => detectLocation(true)}
              disabled={locating}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1.5 text-xs font-semibold text-[#6B5B53] active:scale-95"
            >
              <LocateFixed size={13} className={`text-[#E47D55] ${locating ? 'animate-spin' : ''}`} />
              <span>{locating ? '定位中…' : '重新定位'}</span>
            </button>
          )}
        </div>

        {/* F1 Top Segmented Switch: 附近找面 | 我的足迹 */}
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-[#F2EAE0] p-1 border border-[#EAE0D2]">
          <button
            type="button"
            onClick={() => setSubMode('explore')}
            className={`rounded-xl py-2 text-xs font-bold transition-all ${
              subMode === 'explore' ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#8C7C72]'
            }`}
          >
            附近找面
          </button>
          <button
            type="button"
            onClick={() => setSubMode('footprint')}
            className={`rounded-xl py-2 text-xs font-bold transition-all ${
              subMode === 'footprint' ? 'bg-[#FFFDF9] text-[#4E7552] shadow-xs' : 'text-[#8C7C72]'
            }`}
          >
            我的足迹 ({allShops.length})
          </button>
        </div>

        {subMode === 'explore' && (
          <>
        {/* Clickable Current Location Bar */}
        <button
          type="button"
          onClick={() => setAreaPickerOpen(true)}
          className="mt-3 w-full paper-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-[#FDF0E9] flex items-center justify-center shrink-0">
              <MapPin size={14} className="text-[#E47D55]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-[#3B2F2A] truncate">
                  {locating
                    ? '正在获取当前位置…'
                    : location?.landmark || '点此选择商圈或开启定位'}
                </span>
                {location && (
                  <span className="shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-1.5 py-0.5 text-[9.5px] text-[#8C7C72]">
                    {location.source === 'gps'
                      ? 'GPS精准'
                      : location.source === 'manual'
                        ? '自选商圈'
                        : '城市定位'}
                  </span>
                )}
              </div>
              {location?.city && (
                <p className="text-[10.5px] text-[#8C7C72] truncate">
                  {[location.city, location.district].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </div>
          <span className="shrink-0 inline-flex items-center text-[11px] font-semibold text-[#E47D55]">
            换商圈
            <ChevronRight size={14} />
          </span>
        </button>

        {/* F2 Nearby Pending Wish Banner (hidden when 0 matches; manual area uses "这个商圈") */}
        {location && nearbyPendingWishes.shopCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setFootprintInitialFilter('wish');
              setSubMode('footprint');
            }}
            className="mt-2.5 w-full rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-[#F2C14E] text-[#5A3E05] flex items-center justify-center shrink-0">
                <Bookmark size={13} fill="#5A3E05" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#8A5A12] truncate">
                  {location.source === 'manual'
                    ? `这个商圈有 ${nearbyPendingWishes.shopCount} 家你想吃的店`
                    : `附近有 ${nearbyPendingWishes.shopCount} 家你想吃的店`}
                </div>
                <p className="text-[10.5px] text-[#9A7A44] truncate">
                  {formatDistance(radius)} 内 · 点此直接切到足迹地图查看待拔草门店
                </p>
              </div>
            </div>
            <ChevronRight size={15} className="text-[#C68920] shrink-0" />
          </button>
        )}

        {/* AI Noodle Sommelier Banner */}
        <button
          type="button"
          onClick={() => onOpenAiAssistant(location)}
          className="mt-2.5 w-full rounded-2xl bg-gradient-to-r from-[#FDF0E9] via-[#FFF9F2] to-[#FDF6E3] border border-[#F4C8B3] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform shadow-[0_2px_10px_rgba(228,125,85,0.08)]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-full bg-[#E47D55] text-[#FFFDF9] flex items-center justify-center shrink-0">
              <Sparkles size={14} />
            </div>
            <div className="min-w-0">
              <div className="font-serif-jp text-[13.5px] font-bold text-[#3B2F2A] truncate">
                不知道吃什么？让 AI 帮你挑一碗
              </div>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                说出心情或预算 · 结合手账口味挑附近真店
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-[#E47D55] px-2.5 py-1 text-[10.5px] font-bold text-[#FFFDF9] whitespace-nowrap">
            去问问
          </span>
        </button>

        {meetupEnabled && onOpenMeetupCreate && (
          <button
            type="button"
            onClick={() => onOpenMeetupCreate(places)}
            className="mt-2 w-full rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 flex items-center justify-between gap-2 text-left active:scale-[0.99]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Users size={13} className="text-[#C65B32] shrink-0" />
              <span className="text-[11.5px] font-semibold text-[#5A4B43] truncate">
                和朋友约吃面？选附近 2～5 家发起匿名投票
              </span>
            </div>
            <span className="shrink-0 text-[11px] font-bold text-[#C65B32] whitespace-nowrap">
              发起约饭 ›
            </span>
          </button>
        )}

        {locationHint && (
          <p className="mt-2 px-1 text-[11px] text-[#A87822] leading-snug">{locationHint}</p>
        )}

        {/* Search Input */}
        <form onSubmit={handleSearchSubmit} className="mt-2.5 flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#A69589]"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜附近面馆、拉面、拌面或餐馆…"
              className="w-full rounded-full bg-[#FFFDF9] border border-[#EAE0D2] pl-9 pr-8 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
            />
            {(searchInput || submittedKeyword) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSubmittedKeyword('');
                }}
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C7C72]"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="shrink-0 rounded-full bg-[#E47D55] px-4 py-2 text-xs font-bold text-[#FFFDF9] active:scale-95"
          >
            搜索
          </button>
        </form>
          </>
        )}
      </header>

      {subMode === 'footprint' ? (
        <Suspense
          fallback={
            <div className="py-12 text-center text-xs text-[#8C7C72]">
              正在展开我的吃面足迹…
            </div>
          }
        >
          <FootprintView
            entries={localEntries}
            wishes={wishes}
            shopPrefs={shopPrefs}
            userLocation={location}
            initialFilter={footprintInitialFilter}
            initialFocusCenter={location ? { lat: location.lat, lng: location.lng } : null}
            onSwitchToNearby={() => setSubMode('explore')}
            onOpenShopArchive={onOpenShopArchive}
            onRepeatOrder={onRepeatOrder}
            onRateShopNewBowl={onRateShopNewBowl}
            onConvertWishToEntry={onConvertWishToEntry}
            onLocationBackfilled={onLocationBackfilled}
            onShowToast={onShowToast}
          />
        </Suspense>
      ) : (
        <>
      {/* Flavor Preset Pills */}
      <div className="px-4 mt-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {FLAVOR_PRESETS.map((preset) => {
          const active = !submittedKeyword && activePreset.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                active
                  ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                  : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Radius + Sort Controls */}
      <div className="px-4 mt-2.5 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1">
          {RADIUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setRadius(opt.value)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                radius === opt.value
                  ? 'bg-[#FDF0E9] text-[#C65B32] border-[#F4C8B3] font-bold'
                  : 'bg-[#FFFDF9] text-[#8C7C72] border-[#EAE0D2]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setSortBy((s) => (s === 'distance' ? 'score' : 'distance'))}
          className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#6B5B53] active:scale-95"
        >
          <ArrowDownUp size={11} className="text-[#E47D55]" />
          <span>{sortBy === 'distance' ? '距离最近' : '高分优先'}</span>
        </button>
      </div>

      {/* Places List */}
      <main className="px-4 mt-3 space-y-3">
        {errorMsg && (
          <div className="paper-card rounded-2xl p-4 text-center space-y-2 border-[#EFCFD4] bg-[#FAEEF0]/70">
            <p className="text-xs text-[#9E4250]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => (location ? fetchPlaces(1, false) : detectLocation(true))}
              className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-4 py-1.5 text-xs font-semibold text-[#E47D55]"
            >
              重新试试
            </button>
          </div>
        )}

        {loadingPlaces ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="paper-card rounded-[20px] p-4 space-y-2.5 animate-pulse"
              >
                <div className="h-4 w-2/3 rounded-lg bg-[#EFE6D8]" />
                <div className="h-3 w-full rounded-lg bg-[#F5EFE5]" />
                <div className="h-8 w-full rounded-xl bg-[#FAF6F0]" />
              </div>
            ))}
          </div>
        ) : !errorMsg && enrichedPlaces.length === 0 && location ? (
          <div className="paper-card rounded-[22px] px-6 py-10 text-center flex flex-col items-center">
            <EmptyBowlIllustration size={120} />
            <p className="mt-2 text-sm font-medium text-[#6B5B53]">
              这片 {formatDistance(radius)} 内没搜到相关餐馆
            </p>
            <p className="mt-1 text-xs text-[#8C7C72]">
              可以扩大半径到 5km，或切换成「全部餐馆」逛逛～
            </p>
            <div className="mt-3 flex items-center gap-2">
              {radius < 5000 && (
                <button
                  type="button"
                  onClick={() => setRadius(5000)}
                  className="rounded-full bg-[#E47D55] px-4 py-1.5 text-xs font-bold text-white"
                >
                  扩大到 5km
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectPreset(FLAVOR_PRESETS[FLAVOR_PRESETS.length - 1])}
                className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-4 py-1.5 text-xs font-semibold text-[#6B5B53]"
              >
                看全部餐馆
              </button>
            </div>
          </div>
        ) : (
          <>
            {enrichedPlaces.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#8C7C72]">
                <span className="truncate">
                  周边共找到 {totalCount} 家{submittedKeyword ? `「${submittedKeyword}」` : activePreset.label}
                </span>
                <div
                  className="shrink-0 inline-flex items-center rounded-full bg-[#FFFDF9] border border-[#EAE0D2] p-0.5"
                  role="tablist"
                  aria-label="视图切换"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'list'}
                    onClick={() => setViewMode('list')}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      viewMode === 'list'
                        ? 'bg-[#3B2F2A] text-[#FFFDF9]'
                        : 'text-[#7D6D63]'
                    }`}
                  >
                    <List size={11} />
                    列表
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'map'}
                    onClick={() => setViewMode('map')}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      viewMode === 'map'
                        ? 'bg-[#E47D55] text-[#FFFDF9]'
                        : 'text-[#7D6D63]'
                    }`}
                  >
                    <MapIcon size={11} />
                    地图
                  </button>
                </div>
              </div>
            )}

            {viewMode === 'map' && location && enrichedPlaces.length > 0 ? (
              <div className="space-y-3">
                <Suspense
                  fallback={
                    <div className="h-[360px] rounded-[20px] border border-[#EAE0D2] bg-[#FAF6F0] flex items-center justify-center text-xs text-[#8C7C72]">
                      正在加载交互地图…
                    </div>
                  }
                >
                  <NoodleMapView
                    center={{ lat: location.lat, lng: location.lng }}
                    userLocation={{ lat: location.lat, lng: location.lng }}
                    places={enrichedPlaces}
                    selectedPlaceId={mapSelectedPlace?.id ?? null}
                    heightClassName="h-[33dvh] min-h-[245px] max-h-[320px]"
                    defaultZoom={15}
                    onSelectPlace={(p) => setMapActivePlaceId(p.id)}
                  />
                </Suspense>

                {mapSelectedPlace && (
                  <article className="paper-card rounded-[22px] p-3.5 space-y-2.5 shadow-sm">
                    <div className="flex items-start gap-2.5">
                      {mapSelectedPlace.amap?.photos?.[0] && (
                        <img
                          src={mapSelectedPlace.amap.photos[0]}
                          alt={mapSelectedPlace.title}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-[#EAE0D2] bg-[#F4EEE4]"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <h3 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] truncate">
                            {mapSelectedPlace.title}
                          </h3>
                          <div className="shrink-0 flex items-center gap-1 text-[10.5px] text-[#8C7C72]">
                            <button
                              type="button"
                              aria-label="上一家"
                              onClick={() => {
                                const prevIdx =
                                  (mapSelectedIndex - 1 + enrichedPlaces.length) %
                                  enrichedPlaces.length;
                                setMapActivePlaceId(enrichedPlaces[prevIdx].id);
                              }}
                              className="w-6 h-6 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] active:scale-95"
                            >
                              <ChevronLeft size={12} />
                            </button>
                            <span className="tabular-nums min-w-[28px] text-center">
                              {mapSelectedIndex + 1}/{enrichedPlaces.length}
                            </span>
                            <button
                              type="button"
                              aria-label="下一家"
                              onClick={() => {
                                const nextIdx = (mapSelectedIndex + 1) % enrichedPlaces.length;
                                setMapActivePlaceId(enrichedPlaces[nextIdx].id);
                              }}
                              className="w-6 h-6 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] active:scale-95"
                            >
                              <ChevronRight size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="mt-1 flex items-center flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 font-semibold text-[#C65B32]">
                            {formatDistance(mapSelectedPlace.distance)}
                          </span>
                          {mapSelectedPlace.amap?.rating && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFFBF0] border border-[#F2E2B6] px-2 py-0.5 font-bold text-[#B37C14]">
                              <Star size={10} className="fill-[#E2AC44] text-[#E2AC44]" />
                              高德 {mapSelectedPlace.amap.rating.toFixed(1)}
                            </span>
                          )}
                          {mapSelectedPlace.baidu?.rating && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F6FC] border border-[#C9DDF2] px-2 py-0.5 font-bold text-[#2F6396]">
                              百度 {mapSelectedPlace.baidu.rating.toFixed(1)}
                            </span>
                          )}
                          {(mapSelectedPlace.amap?.cost ?? mapSelectedPlace.baidu?.cost) && (
                            <span className="text-[#7D6D63] font-mono-receipt">
                              ¥{mapSelectedPlace.amap?.cost ?? mapSelectedPlace.baidu?.cost}/人
                            </span>
                          )}
                          {(mapSelectedPlace.amap?.openTime || mapSelectedPlace.baidu?.openTime) && (
                            <span className="text-[#8C7C72] truncate">
                              {mapSelectedPlace.amap?.openTime || mapSelectedPlace.baidu?.openTime}
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-[11px] text-[#8C7C72] truncate">
                          {mapSelectedPlace.address || '点详情查看完整地址与口碑'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 paper-dashed">
                      <button
                        type="button"
                        onClick={() => openPlaceDetail(mapSelectedPlace, true)}
                        className="rounded-xl bg-[#FDF0E9] border border-[#F4C8B3] py-2 text-xs font-bold text-[#C65B32] inline-flex items-center justify-center gap-1 active:scale-95"
                      >
                        <Route size={13} />
                        怎么过去
                      </button>
                      <button
                        type="button"
                        onClick={() => openPlaceDetail(mapSelectedPlace, false)}
                        className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] py-2 text-xs font-semibold text-[#6B5B53] inline-flex items-center justify-center gap-1 active:scale-95"
                      >
                        <MapPin size={12} />
                        门店详情
                      </button>
                      <button
                        type="button"
                        onClick={() => onRatePlace(mapSelectedPlace)}
                        className="rounded-xl bg-[#E47D55] py-2 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1 active:scale-95"
                      >
                        <Utensils size={12} />
                        去打分
                      </button>
                    </div>
                  </article>
                )}

                {hasMore && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchPlaces(page + 1, true)}
                    className="w-full rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] py-2.5 text-xs font-bold text-[#6B5B53] active:scale-[0.99] disabled:opacity-50"
                  >
                    {loadingMore ? '正在加载更多面馆…' : '在地图上加载更多附近面馆'}
                  </button>
                )}
              </div>
            ) : (
              <>
            {enrichedPlaces.map((place, idx) => {
              const shortCat = place.category.includes(':')
                ? place.category.split(':').pop()
                : place.category;
              const nameCopied = copiedIdKey === `${place.id}:name`;
              const addrCopied = copiedIdKey === `${place.id}:addr`;
              const bothCopied = copiedIdKey === `${place.id}:both`;
              const thumbUrl = place.amap?.photos?.[0];
              const mergedTags = Array.from(
                new Set([
                  ...(place.communityStats.topTags ?? []),
                  ...(place.amap?.tags ?? []),
                  ...(place.baidu?.tags ?? []),
                ])
              ).slice(0, 2);
              const hasAnyRating =
                Boolean(place.myStats) ||
                (place.communityStats.reviewCount > 0 && place.communityStats.avgScore !== null) ||
                Boolean(place.amap?.rating) ||
                Boolean(place.baidu?.rating);
              const displayCost = place.amap?.cost ?? place.baidu?.cost ?? null;
              const displayOpenTime = place.amap?.openTime || place.baidu?.openTime;

              return (
                <article
                  key={place.id}
                  style={{ animationDelay: `${Math.min(idx * 35, 200)}ms` }}
                  className="animate-fade-up paper-card rounded-[20px] p-3.5 space-y-2.5"
                >
                  {/* Clickable Upper Info Area -> Opens PlaceDetailSheet */}
                  <button
                    type="button"
                    onClick={() => setSelectedPlace(place)}
                    className="w-full text-left block active:opacity-85"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] leading-snug flex-1">
                            {place.title}
                          </h3>
                          <span className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[11px] font-semibold text-[#C65B32] font-mono-receipt">
                            {formatDistance(place.distance)}
                          </span>
                        </div>

                        <div className="mt-1 flex items-center gap-1.5 text-xs text-[#8C7C72]">
                          <MapPin size={12} className="text-[#E47D55] shrink-0" />
                          <span className="truncate flex-1">{place.address || place.district}</span>
                          {shortCat && (
                            <span className="shrink-0 rounded-md bg-[#FAF6F0] border border-[#EAE0D2] px-1.5 py-0.5 text-[10px] text-[#8C7C72]">
                              {shortCat}
                            </span>
                          )}
                        </div>

                        {/* Multi-Platform Rating & Meta Strip */}
                        <div className="mt-2 flex items-center flex-wrap gap-1.5">
                          {place.amap?.rating && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-2 py-0.5 text-[11px] font-bold text-[#9E6E16]">
                              <Star size={11} className="fill-[#E2AC44] text-[#E2AC44]" />
                              高德 {place.amap.rating.toFixed(1)}
                            </span>
                          )}

                          {place.baidu?.rating && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F6FC] border border-[#C9DDF2] px-2 py-0.5 text-[11px] font-bold text-[#2F6396]">
                              百度 {place.baidu.rating.toFixed(1)}
                              {place.baidu.commentNum ? (
                                <span className="font-normal opacity-80">
                                  ({place.baidu.commentNum}评)
                                </span>
                              ) : null}
                            </span>
                          )}

                          {displayCost && (
                            <span className="rounded-full bg-[#F4F0E8] border border-[#E4D9C8] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B5B53] font-mono-receipt">
                              人均 ¥{displayCost}
                            </span>
                          )}

                          {place.myStats && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[11px] font-bold text-[#C65B32]">
                              <BowlScoreIcon fill="full" size={12} />
                              我评 {place.myStats.avgScore.toFixed(1)} ·{' '}
                              {REVISIT_META[place.myStats.revisit].label}
                            </span>
                          )}

                          {place.communityStats.reviewCount > 0 &&
                            place.communityStats.avgScore !== null && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[11px] font-semibold text-[#4E7552]">
                                面友 {place.communityStats.avgScore.toFixed(1)}（
                                {place.communityStats.reviewCount}评）
                              </span>
                            )}

                          {!hasAnyRating && (
                            <span className="text-[11px] text-[#A8988C]">
                              点开可直达点评/小红书看评价或抢先打分
                            </span>
                          )}
                        </div>

                        {(displayOpenTime || mergedTags.length > 0) && (
                          <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-[10.5px] text-[#8C7C72]">
                            {displayOpenTime && (
                              <span className="inline-flex items-center gap-1 text-[#7D6D63]">
                                <Clock size={10} className="text-[#B5A79D]" />
                                {displayOpenTime}
                              </span>
                            )}
                            {mergedTags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md bg-[#FAF6F0] border border-[#EAE0D2] px-1.5 py-0.5 text-[10px] text-[#7D6D63]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={place.title}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-[68px] h-[68px] rounded-2xl object-cover shrink-0 border border-[#EAE0D2] film-photo bg-[#F4EEE4]"
                        />
                      )}
                    </div>
                  </button>

                  {/* Quick Copy & Rate Action Bar */}
                  <div className="pt-2.5 paper-dashed flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => handleCopyCard(e, place, 'name')}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                          nameCopied
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {nameCopied ? <Check size={11} /> : <Copy size={11} />}
                        {nameCopied ? '已复制' : '店名'}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleCopyCard(e, place, 'addr')}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                          addrCopied
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {addrCopied ? <Check size={11} /> : <Copy size={11} />}
                        {addrCopied ? '已复制' : '地址'}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleCopyCard(e, place, 'both')}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 transition-colors active:scale-95 ${
                          bothCopied
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {bothCopied ? <Check size={11} /> : <Share2 size={11} />}
                        {bothCopied ? '已复制' : '复制约饭'}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRatePlace(place)}
                      className="shrink-0 rounded-full bg-[#E47D55] px-3 py-1 text-[11px] font-bold text-[#FFFDF9] inline-flex items-center gap-1 active:scale-95 transition-transform"
                    >
                      <Utensils size={11} />
                      去打分
                    </button>
                  </div>
                </article>
              );
            })}

            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchPlaces(page + 1, true)}
                className="w-full rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] py-3 text-xs font-bold text-[#6B5B53] active:scale-[0.99] disabled:opacity-50"
              >
                {loadingMore ? '正在加载更多面馆…' : '加载更多附近好店'}
              </button>
            )}
              </>
            )}
          </>
        )}
      </main>
        </>
      )}

      {/* Manual Area / District Picker Sheet */}
      {areaPickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="切换商圈或城市"
        >
          <div className="animate-sheet-up w-full max-w-[440px] max-h-[82dvh] flex flex-col rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden">
            <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9] border-b border-[#EAE0D2]">
              <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                切换商圈 / 城市
              </h2>
              <button
                type="button"
                onClick={() => setAreaPickerOpen(false)}
                aria-label="关闭切换商圈"
                className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
              >
                <X size={16} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 safe-bottom">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSearchArea();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  placeholder="输入商圈、地铁站或城市，如「静安寺」"
                  className="flex-1 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
                <button
                  type="submit"
                  disabled={searchingArea}
                  className="rounded-xl bg-[#E47D55] px-4 py-2.5 text-sm font-bold text-white active:scale-95 disabled:opacity-50"
                >
                  {searchingArea ? '搜索中' : '查找'}
                </button>
              </form>

              <div>
                <div className="text-[11px] font-bold text-[#8C7C72] mb-2">热门探店商圈</div>
                <div className="flex flex-wrap gap-1.5">
                  {HOT_AREAS.map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setAreaQuery(area);
                        handleSearchArea(area);
                      }}
                      className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1 text-xs text-[#6B5B53] active:scale-95"
                    >
                      {area}
                    </button>
                  ))}
                </div>
              </div>

              {areaResults.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-[#8C7C72]">选择目标位置</div>
                  {areaResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePickArea(item)}
                      className="w-full paper-card rounded-2xl p-3 text-left flex items-center justify-between gap-2 active:scale-[0.99]"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#3B2F2A] truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[#8C7C72] truncate mt-0.5">
                          {(() => {
                            const fullPrefix = `${item.city || ''}${item.district || ''}`;
                            let cleanAddr = item.address || '';
                            if (fullPrefix && cleanAddr.startsWith(fullPrefix)) {
                              cleanAddr = cleanAddr.slice(fullPrefix.length);
                            } else if (item.city && cleanAddr.startsWith(item.city)) {
                              cleanAddr = cleanAddr.slice(item.city.length);
                            }
                            return [item.city, item.district, cleanAddr].filter(Boolean).join(' · ');
                          })()}
                        </div>
                      </div>
                      <ChevronRight size={15} className="text-[#B5A79D] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shop Detail & Reviews Drawer */}
      <PlaceDetailSheet
        place={selectedPlace}
        userLocation={location}
        initialRouteOpen={sheetOpenWithRoute}
        token={token}
        localEntries={localEntries}
        wishes={wishes}
        shopAggregate={selectedPlaceAggregate}
        onClose={() => {
          setSelectedPlace(null);
          setSheetOpenWithRoute(false);
        }}
        onRatePlace={onRatePlace}
        onOpenWishEditor={onOpenWishEditor}
        onOpenShopArchive={onOpenShopArchive}
        onSelectLocalEntry={onSelectLocalEntry}
        onShowToast={onShowToast}
      />
    </div>
  );
};
