import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownUp,
  ArrowUpCircle,
  Award,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Cloud,
  Copy,
  Edit3,
  Globe,
  Heart,
  Link2,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  REVISIT_META,
  type AppSettings,
  type CloudSession,
  type MeetupEventSummary,
  type NoodleEntry,
  type ResolvedLocation,
  type ShopAggregate,
  type SyncStatus,
  type TimeReportTab,
  type UserTastePreferences,
  type WishDraftPrefill,
  type WishItem,
} from '../types/noodle';
import { computeNoodleStats } from '../utils/stats';
import { computeNoodlePassport } from '../utils/passport';
import { computeTasteProfile } from '../utils/tasteProfile';
import { DEFAULT_USER_TASTE_PREFS } from '../db/database';
import {
  applyAppUpgradeAndReload,
  checkForAppUpdate,
  CLIENT_APP_VERSION,
  type AppUpdateCheckResult,
} from '../utils/appUpdate';
import { copyToClipboard, formatDistance, getMapNavLinks } from '../utils/location';
import {
  calcDistanceMeters,
  extractCityLabel,
  getFrequentShops,
  getWishCompletionType,
  hasValidCoords,
  isGenericWishDish,
  isWishInfoStale,
  isWishPending,
  resolveWishShopKey,
} from '../utils/shopIndex';
import { AuthImage } from '../components/AuthImage';
import {
  BowlScoreIcon,
  CategoryArtIcon,
  PaperApronIcon,
} from '../components/icons/NoodleIcons';

type ListSubTab = 'wishes' | 'ranks';

interface PavilionPageProps {
  section: 'lists' | 'profile';
  entries: NoodleEntry[];
  wishes: WishItem[];
  allShops: ShopAggregate[];
  userLocation?: ResolvedLocation | null;
  settings: AppSettings;
  cloudSession: CloudSession | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  conflictCount: number;
  trashCount: number;
  publishedCount: number;
  serverAppVersion?: string | null;
  hasNewerAppVersion?: boolean;
  tastePrefs?: UserTastePreferences;
  meetupEnabled?: boolean;
  myMeetups?: MeetupEventSummary[];
  onSelectEntry: (entry: NoodleEntry) => void;
  onOpenNewEntry: () => void;
  onOpenTimeReport: (opts: { tab: TimeReportTab }) => void;
  onOpenTasteProfile?: () => void;
  onOpenPassport?: () => void;
  onOpenMeetupCreate?: () => void;
  onOpenMeetupRoom?: (eventId: string, shareToken?: string) => void;
  onOpenWishEditor: (prefill: WishDraftPrefill) => void;
  onToggleWishManual: (item: WishItem) => Promise<void>;
  onUnlinkWish: (wishId: string) => Promise<void>;
  onRelinkWish: (wishId: string, entry: NoodleEntry) => Promise<void>;
  onDeleteWish: (id: string) => Promise<void>;
  onConvertWishToEntry: (item: WishItem) => void;
  onOpenShopArchive: (shopKey: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenCloudModal: () => void;
  onOpenPrivacyModal: () => void;
  onOpenTrashModal: () => void;
  onOpenBackupModal: () => void;
  onOpenConflictModal: () => void;
  onManualSync: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const PavilionPage: React.FC<PavilionPageProps> = ({
  section,
  entries,
  wishes,
  allShops,
  userLocation,
  settings,
  cloudSession,
  syncStatus,
  pendingCount,
  conflictCount,
  trashCount,
  publishedCount,
  serverAppVersion,
  hasNewerAppVersion = false,
  tastePrefs,
  meetupEnabled = true,
  myMeetups = [],
  onSelectEntry,
  onOpenNewEntry,
  onOpenTimeReport,
  onOpenTasteProfile,
  onOpenPassport,
  onOpenMeetupCreate,
  onOpenMeetupRoom,
  onOpenWishEditor,
  onToggleWishManual,
  onUnlinkWish,
  onRelinkWish,
  onDeleteWish,
  onConvertWishToEntry,
  onOpenShopArchive,
  onUpdateSettings,
  onOpenCloudModal,
  onOpenPrivacyModal,
  onOpenTrashModal,
  onOpenBackupModal,
  onOpenConflictModal,
  onManualSync,
  onShowToast,
}) => {
  const [listSubTab, setListSubTab] = useState<ListSubTab>('wishes');
  const [copiedWishId, setCopiedWishId] = useState<string | null>(null);
  const [wishQuery, setWishQuery] = useState('');
  const [wishCityFilter, setWishCityFilter] = useState('');
  const [wishBudgetFilter, setWishBudgetFilter] = useState<'all' | '35' | '60'>('all');
  const [wishOpenOnly, setWishOpenOnly] = useState(false);
  const [wishSort, setWishSort] = useState<'time' | 'distance'>('time');
  const [relinkingWishId, setRelinkingWishId] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [upgradingApp, setUpgradingApp] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<AppUpdateCheckResult | null>(null);

  const stats = useMemo(() => computeNoodleStats(entries), [entries]);
  const passportSummary = useMemo(() => computeNoodlePassport(entries), [entries]);
  const tasteSummary = useMemo(
    () => computeTasteProfile(entries, tastePrefs ?? DEFAULT_USER_TASTE_PREFS),
    [entries, tastePrefs]
  );
  const realEntries = useMemo(
    () => entries.filter((e) => !e.isSample && !e.deletedAt && !e.trashedAt),
    [entries]
  );
  const entryById = useMemo(
    () => new Map(realEntries.map((e) => [e.id, e])),
    [realEntries]
  );
  const frequentShops = useMemo(() => getFrequentShops(allShops), [allShops]);
  const realWishes = useMemo(() => wishes.filter((w) => !w.isSample), [wishes]);
  const pendingWishes = useMemo(() => realWishes.filter((w) => isWishPending(w)), [realWishes]);
  const doneWishes = useMemo(() => realWishes.filter((w) => !isWishPending(w)), [realWishes]);

  const wishCities = useMemo(() => {
    const s = new Set<string>();
    for (const w of pendingWishes) {
      const c = extractCityLabel(w.city, w.address);
      if (c) s.add(c);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [pendingWishes]);

  const filteredPendingWishes = useMemo(() => {
    const q = wishQuery.trim().toLowerCase();
    const list = pendingWishes.filter((w) => {
      if (wishCityFilter && extractCityLabel(w.city, w.address) !== wishCityFilter) return false;
      if (wishBudgetFilter === '35' && (w.refCost === undefined || w.refCost > 35)) return false;
      if (wishBudgetFilter === '60' && (w.refCost === undefined || w.refCost > 60)) return false;
      if (wishOpenOnly && !w.refOpenTime?.trim()) return false;
      if (q) {
        const hay = [
          w.shopName,
          w.recommendedNoodle,
          w.recommendReason,
          w.memo,
          w.area,
          w.city,
          w.address,
          w.source,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const effectiveSort = wishSort === 'distance' && userLocation ? 'distance' : 'time';
    return [...list].sort((a, b) => {
      if (effectiveSort === 'distance' && userLocation) {
        const da = hasValidCoords(a.lat, a.lng)
          ? calcDistanceMeters(userLocation, { lat: a.lat!, lng: a.lng! })
          : Number.MAX_SAFE_INTEGER;
        const db = hasValidCoords(b.lat, b.lng)
          ? calcDistanceMeters(userLocation, { lat: b.lat!, lng: b.lng! })
          : Number.MAX_SAFE_INTEGER;
        if (da !== db) return da - db;
      }
      return b.createdAt - a.createdAt;
    });
  }, [pendingWishes, wishQuery, wishCityFilter, wishBudgetFilter, wishOpenOnly, wishSort, userLocation]);

  // Group pending wishes by shop so multiple dishes at the same shop display cleanly together
  const groupedPendingWishes = useMemo(() => {
    const groups = new Map<string, { shopKey: string; shopName: string; items: WishItem[]; distance?: number }>();
    for (const w of filteredPendingWishes) {
      const key = resolveWishShopKey(w);
      let g = groups.get(key);
      if (!g) {
        const dist =
          userLocation && hasValidCoords(w.lat, w.lng)
            ? calcDistanceMeters(userLocation, { lat: w.lat!, lng: w.lng! })
            : undefined;
        g = { shopKey: key, shopName: w.shopName, items: [], distance: dist };
        groups.set(key, g);
      }
      g.items.push(w);
    }
    return Array.from(groups.values());
  }, [filteredPendingWishes, userLocation]);

  const handleCheckVersion = async () => {
    if (checkingUpdate || upgradingApp) return;
    setCheckingUpdate(true);
    try {
      const res = await checkForAppUpdate();
      setUpdateCheckResult(res);
      if (res.offline) {
        onShowToast('当前处于离线状态，联网后再点检测最新版哦');
      } else if (res.needsUpgrade) {
        onShowToast(
          `发现新版本 ${res.serverVersion ? `v${res.serverVersion.replace(/^v/, '')}` : '（已缓存待切换）'}，点击「刷新升级」即可进入`
        );
      } else if (res.ok) {
        onShowToast(`当前已是最新版本 v${res.clientVersion}`);
      } else {
        onShowToast(res.errorMessage || '版本检测失败，可直接点「清缓存刷新」重试');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpgrade = async () => {
    if (upgradingApp) return;
    setUpgradingApp(true);
    try {
      const res = await applyAppUpgradeAndReload();
      if (!res.ok) {
        onShowToast(res.message);
        setUpgradingApp(false);
      }
    } catch {
      onShowToast('刷新失败，请尝试重新打开浏览器页面');
      setUpgradingApp(false);
    }
  };

  return (
    <div className="safe-bottom-nav">
      {/* Header */}
      <header className="px-4 pt-3 pb-2 safe-top">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-serif-jp text-[21px] font-bold text-[#3B2F2A]">
              {section === 'lists' ? '面食清单与榜单' : '我的面食小馆'}
            </h1>
            <p className="text-[11px] text-[#8C7C72] mt-0.5">
              {section === 'lists'
                ? '种草想吃的面馆 · 私藏红黑排行榜'
                : '吃面报告 · 成就印章 · 云端同步与备份'}
            </p>
          </div>
          <div className="paper-card rounded-2xl px-3 py-1.5 text-center">
            <div className="font-hand text-xl font-bold text-[#7F9E82] leading-none tabular-nums">
              {stats.badges.filter((b) => b.unlocked).length}/{stats.badges.length}
            </div>
            <div className="text-[10px] text-[#8C7C72] mt-0.5">已解锁勋章</div>
          </div>
        </div>

        {/* Sub-tab Segmented Control for Lists */}
        {section === 'lists' && (
          <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-2xl bg-[#F2EAE0] p-1 border border-[#EAE0D2]">
            {(
              [
                { id: 'wishes', label: `想吃清单 (${pendingWishes.length})` },
                { id: 'ranks', label: '私藏红黑榜' },
              ] as { id: ListSubTab; label: string }[]
            ).map((tab) => {
              const active = listSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setListSubTab(tab.id)}
                  className={`rounded-xl py-2 text-xs font-bold transition-all ${
                    active ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#8C7C72]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="px-4 mt-3 space-y-4">
        {/* SUB-TAB 1: F2 SMART WISH LIST */}
        {section === 'lists' && listSubTab === 'wishes' && (
          <div className="space-y-3.5 animate-fade-up">
            {/* Shared Smart Wish Editor Trigger */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => onOpenWishEditor({})}
                className="w-full paper-card rounded-2xl px-4 py-3.5 flex items-center justify-between text-left border-dashed border-[#DFD2C0] active:scale-[0.985] transition-transform"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#FDF0E9] text-[#E47D55] flex items-center justify-center shrink-0">
                    <Plus size={18} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#3B2F2A]">种草一家想去的面馆</div>
                    <div className="text-[11px] text-[#8C7C72]">
                      可单独保留推荐理由与备注 · 支持搜分店补坐标
                    </div>
                  </div>
                </div>
                <ChevronRight size={16} className="text-[#C65B32] shrink-0" />
              </button>

              {meetupEnabled && onOpenMeetupCreate && (
                <button
                  type="button"
                  onClick={onOpenMeetupCreate}
                  className="w-full rounded-2xl bg-gradient-to-r from-[#FFF9F2] to-[#FDF0E9] border border-[#F2CDB8] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#F4C8B3] text-[#C65B32] flex items-center justify-center shrink-0">
                      <Users size={15} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#3B2F2A] truncate">
                        发起面友约饭投票
                      </div>
                      <div className="text-[10.5px] text-[#8C7C72] truncate">
                        从清单挑 2～5 家 · 朋友免登录匿名投票定店
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#E47D55] px-2.5 py-1 text-[10.5px] font-bold text-[#FFFDF9] whitespace-nowrap">
                    发起约饭
                  </span>
                </button>
              )}
            </div>

            {/* Search, Filter & Sort Controls */}
            {pendingWishes.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#A69589]"
                  />
                  <input
                    type="search"
                    value={wishQuery}
                    onChange={(e) => setWishQuery(e.target.value)}
                    placeholder="搜店名、想吃的面、推荐理由、商圈或备注…"
                    className="w-full rounded-full bg-[#FFFDF9] border border-[#EAE0D2] pl-8 pr-8 py-2 text-[14px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                  />
                  {wishQuery && (
                    <button
                      type="button"
                      onClick={() => setWishQuery('')}
                      aria-label="清空搜索"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C7C72]"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (!userLocation && wishSort === 'time') {
                        onShowToast('暂无定位信息，先按收藏时间为你排序哦');
                        return;
                      }
                      setWishSort((s) => (s === 'time' ? 'distance' : 'time'));
                    }}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 font-semibold text-[#6B5B53]"
                  >
                    <ArrowDownUp size={11} className="text-[#E47D55]" />
                    {wishSort === 'distance' && userLocation ? '离我最近' : '按收藏时间'}
                  </button>

                  {wishCities.length > 0 && (
                    <select
                      aria-label="按城市筛选想吃清单"
                      value={wishCityFilter}
                      onChange={(e) => setWishCityFilter(e.target.value)}
                      className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#6B5B53] focus:outline-none focus:border-[#E47D55]"
                    >
                      <option value="">全部城市</option>
                      {wishCities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}

                  {(
                    [
                      ['all', '预算不限'],
                      ['35', '≤¥35'],
                      ['60', '≤¥60'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setWishBudgetFilter(val)}
                      className={`shrink-0 rounded-full px-2.5 py-1 border ${
                        wishBudgetFilter === val
                          ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                          : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#7D6D63]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => setWishOpenOnly((v) => !v)}
                    className={`shrink-0 rounded-full px-2.5 py-1 border ${
                      wishOpenOnly
                        ? 'bg-[#EEF4EE] border-[#7F9E82] text-[#4E7552] font-bold'
                        : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#7D6D63]'
                    }`}
                  >
                    有营业时间
                  </button>
                </div>
              </div>
            )}

            {/* Pending Wishes Grouped by Shop */}
            {groupedPendingWishes.length === 0 ? (
              <div className="paper-card rounded-[20px] p-6 text-center text-xs text-[#8C7C72]">
                {pendingWishes.length === 0
                  ? '待拔草清单空空的，快把 AI 推荐或收藏夹里的面馆记进来吧～'
                  : '当前筛选条件下没有匹配的待拔草心愿，试着放宽筛选看看'}
              </div>
            ) : (
              <div className="space-y-3">
                {groupedPendingWishes.map((group) => {
                  const shopAgg = allShops.find((s) => s.shopKey === group.shopKey);
                  return (
                    <div key={group.shopKey} className="paper-card rounded-[20px] p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                              {group.shopName}
                            </h4>
                            {group.items.length > 1 && (
                              <span className="rounded-full bg-[#FDF6E3] border border-[#F0D6A8] px-2 py-0.5 text-[10px] font-bold text-[#9A6510]">
                                {group.items.length} 道想吃
                              </span>
                            )}
                            {group.distance !== undefined && (
                              <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10px] font-mono-receipt font-semibold text-[#C65B32]">
                                {formatDistance(group.distance)}
                              </span>
                            )}
                          </div>
                          {(group.items[0].address || group.items[0].area || group.items[0].city) && (
                            <p className="mt-0.5 text-[11px] text-[#8C7C72] inline-flex items-center gap-1">
                              <MapPin size={11} className="shrink-0 text-[#E47D55]" />
                              <span className="truncate">
                                {[group.items[0].city, group.items[0].area, group.items[0].address]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </p>
                          )}
                        </div>
                        {shopAgg && shopAgg.totalBowls > 0 && (
                          <button
                            type="button"
                            onClick={() => onOpenShopArchive(shopAgg.shopKey)}
                            className="shrink-0 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2.5 py-1 text-[10.5px] font-bold text-[#4E7552]"
                          >
                            吃过 {shopAgg.totalBowls} 碗
                          </button>
                        )}
                      </div>

                      <div className="space-y-2.5">
                        {group.items.map((item, idx) => {
                          const staleInfo = isWishInfoStale(item);
                          const hasRealDish = !isGenericWishDish(item.recommendedNoodle);
                          return (
                            <div
                              key={item.id}
                              className={`${
                                idx > 0 ? 'pt-2.5 border-t border-dashed border-[#E4D7C5]' : ''
                              } space-y-2`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => onToggleWishManual(item)}
                                    aria-label="手动标记为已吃过"
                                    title="手动勾选已吃过（不创建虚构手账）"
                                    className="mt-0.5 text-[#A8988C] hover:text-[#7F9E82]"
                                  >
                                    <Circle size={18} />
                                  </button>
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center flex-wrap gap-1.5">
                                      <span className="text-xs font-bold text-[#E47D55]">
                                        {hasRealDish ? `想点：${item.recommendedNoodle}` : '到店再选招牌面'}
                                      </span>
                                      {item.source && (
                                        <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10px] text-[#7D6D63]">
                                          {item.source}
                                        </span>
                                      )}
                                      {typeof item.refCost === 'number' && item.refCost > 0 && (
                                        <span className="rounded-full bg-[#F4F0E8] px-2 py-0.5 text-[10px] font-mono-receipt text-[#6B5B53]">
                                          参考 ¥{item.refCost}
                                        </span>
                                      )}
                                      {item.refOpenTime && (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] text-[#8C7C72]">
                                          <Clock size={10} />
                                          {item.refOpenTime}
                                        </span>
                                      )}
                                      {staleInfo && (
                                        <span className="rounded-full bg-[#FFF8EB] border border-[#F0D6A8] px-1.5 py-0.5 text-[9.5px] text-[#9A6510]">
                                          价格/营业待确认
                                        </span>
                                      )}
                                    </div>

                                    {item.recommendReason && (
                                      <div className="rounded-xl bg-[#FDF7F2] border border-[#F4DFD0] px-2.5 py-1.5 text-[11.5px] text-[#6B4A38] leading-relaxed">
                                        <span className="font-bold text-[#C65B32]">推荐理由：</span>
                                        {item.recommendReason}
                                      </div>
                                    )}

                                    {item.memo && (
                                      <p className="text-xs leading-relaxed text-[#5A4B43]">
                                        <span className="text-[#8C7C72]">备注：</span>
                                        {item.memo}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenWishEditor({ editingWish: item })}
                                    aria-label="编辑想吃项"
                                    className="p-1 text-[#8C7C72] hover:text-[#E47D55]"
                                  >
                                    <Edit3 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteWish(item.id)}
                                    aria-label="删除想吃项"
                                    className="p-1 text-[#B5A79D] hover:text-[#B45664]"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>

                              <div className="pl-6 flex items-center flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onConvertWishToEntry(item)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1.5 text-xs font-bold text-[#C65B32] active:scale-95 transition-transform"
                                >
                                  <Utensils size={12} />
                                  我吃到了！去打分
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    const txt = item.address
                                      ? `${item.shopName}｜${item.address}`
                                      : item.shopName;
                                    if (await copyToClipboard(txt)) {
                                      setCopiedWishId(item.id);
                                      window.setTimeout(() => setCopiedWishId(null), 1500);
                                      onShowToast('已复制店铺信息');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1.5 text-[11px] font-medium text-[#6B5B53] active:scale-95"
                                >
                                  {copiedWishId === item.id ? <Check size={11} /> : <Copy size={11} />}
                                  {copiedWishId === item.id ? '已复制' : '复制'}
                                </button>

                                {hasValidCoords(item.lat, item.lng) && (
                                  <a
                                    href={
                                      getMapNavLinks({
                                        title: item.shopName,
                                        address: item.address,
                                        lat: item.lat!,
                                        lng: item.lng!,
                                      }).apple
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1.5 text-[11px] font-medium text-[#6B5B53]"
                                  >
                                    <Navigation size={11} className="text-[#E47D55]" />
                                    导航
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Visited Archive (F2 AC16: preserves original wish vs actual dish + unlink without deleting entry) */}
            {doneWishes.length > 0 && (
              <div className="pt-2">
                <h3 className="text-xs font-bold text-[#8C7C72] mb-2 px-1">
                  已拔草 ({doneWishes.length})
                </h3>
                <div className="space-y-2">
                  {doneWishes.map((item) => {
                    const compType = getWishCompletionType(item);
                    const linkedEntry = item.linkedEntryId
                      ? entryById.get(item.linkedEntryId)
                      : undefined;
                    const isRemovedLink =
                      compType === 'checkin' &&
                      (item.linkStatus === 'entry_removed' || !linkedEntry);
                    const shopKey = resolveWishShopKey(item);
                    const shopAgg = allShops.find((s) => s.shopKey === shopKey);
                    const relinkCandidates =
                      relinkingWishId === item.id
                        ? realEntries.filter(
                            (e) =>
                              !e.isHomemade &&
                              ((item.poiId && e.poiId === item.poiId) ||
                                e.shopName.trim() === item.shopName.trim())
                          )
                        : [];

                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl bg-[#FFFDF9]/85 border border-[#EAE0D2] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleWishManual(item)}
                              aria-label="恢复为未拔草"
                              title="撤销完成（不删除手账）"
                              className="mt-0.5 text-[#7F9E82]"
                            >
                              <CheckCircle2 size={17} />
                            </button>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-xs font-bold text-[#5A4B43]">
                                  {item.shopName}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    isRemovedLink
                                      ? 'bg-[#FFF8EB] text-[#9A6510] border border-[#F0D6A8]'
                                      : compType === 'checkin'
                                        ? 'bg-[#EEF4EE] text-[#4E7552]'
                                        : 'bg-[#F3ECE6] text-[#7D6D63]'
                                  }`}
                                >
                                  {isRemovedLink
                                    ? '原记录已移除'
                                    : compType === 'checkin'
                                      ? '已打卡关联'
                                      : '手动标已吃'}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#8C7C72]">
                                {!isGenericWishDish(item.recommendedNoodle) && (
                                  <span>原想吃：{item.recommendedNoodle}</span>
                                )}
                                {item.actualNoodleName && (
                                  <span className="ml-2 text-[#4E7552] font-medium">
                                    实际吃了：{item.actualNoodleName}
                                  </span>
                                )}
                              </div>
                              {item.recommendReason && (
                                <div className="text-[10.5px] text-[#9A8B81] truncate">
                                  原理由：{item.recommendReason}
                                </div>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeleteWish(item.id)}
                            aria-label="删除"
                            className="p-1 text-[#CBBBA9] hover:text-[#B45664]"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        <div className="pl-6 flex items-center flex-wrap gap-1.5 text-[11px]">
                          {linkedEntry && !isRemovedLink && (
                            <button
                              type="button"
                              onClick={() => onSelectEntry(linkedEntry)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 font-semibold text-[#C65B32]"
                            >
                              <BookOpen size={11} />
                              查看原手账
                            </button>
                          )}
                          {compType === 'checkin' && (
                            <button
                              type="button"
                              onClick={() => onUnlinkWish(item.id)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[#6B5B53]"
                            >
                              <Unlink size={11} />
                              {isRemovedLink ? '改回待拔草' : '撤销关联'}
                            </button>
                          )}
                          {isRemovedLink && (
                            <button
                              type="button"
                              onClick={() =>
                                setRelinkingWishId((prev) => (prev === item.id ? null : item.id))
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2.5 py-1 font-semibold text-[#4E7552]"
                            >
                              <Link2 size={11} />
                              另选记录关联
                            </button>
                          )}
                          {shopAgg && shopAgg.totalBowls > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenShopArchive(shopAgg.shopKey)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[#6B5B53]"
                            >
                              看老店档案
                            </button>
                          )}
                        </div>

                        {relinkingWishId === item.id && (
                          <div className="ml-6 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2 space-y-1.5">
                            {relinkCandidates.length === 0 ? (
                              <p className="text-[11px] text-[#8C7C72]">
                                暂无该店可关联的有效手账，可点「改回待拔草」或重新打卡。
                              </p>
                            ) : (
                              relinkCandidates.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={async () => {
                                    await onRelinkWish(item.id, cand);
                                    setRelinkingWishId(null);
                                  }}
                                  className="w-full rounded-lg bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between"
                                >
                                  <span className="truncate font-semibold text-[#3B2F2A]">
                                    {cand.eatenAt} · {cand.noodleName}
                                  </span>
                                  <span className="shrink-0 text-[#4E7552] font-bold">绑定</span>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: FREQUENT SHOPS + RED & BLACK RANKINGS */}
        {section === 'lists' && listSubTab === 'ranks' && (
          <div className="space-y-4 animate-fade-up">
            {/* F3 Frequent Shops Ranking (sorted by visitDays DESC, tie-broken by latestVisitDate DESC) */}
            <section className="paper-card rounded-[22px] p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#EEF4EE] flex items-center justify-center text-[#4E7552]">
                    <MapPin size={16} />
                  </div>
                  <div>
                    <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                      常去面馆档案
                    </h2>
                    <p className="text-[11px] text-[#8C7C72]">
                      按到店日数降序 · 点击查看「我在这家吃过」与照上次点
                    </p>
                  </div>
                </div>
              </div>

              {frequentShops.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#8C7C72]">
                  记下你在外探店的面馆，这里会自动整理你的常去老店档案～
                </p>
              ) : (
                <div className="space-y-2">
                  {frequentShops.slice(0, 8).map((shop, idx) => {
                    const revMeta = shop.latestRevisit ? REVISIT_META[shop.latestRevisit] : null;
                    return (
                      <button
                        key={shop.shopKey}
                        type="button"
                        onClick={() => onOpenShopArchive(shop.shopKey)}
                        className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 flex items-center justify-between gap-2.5 text-left active:scale-[0.985] transition-transform"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              idx === 0
                                ? 'bg-[#4E7552] text-white'
                                : idx === 1
                                  ? 'bg-[#7F9E82] text-white'
                                  : 'bg-[#EAE0D2] text-[#6B5B53]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-serif-jp text-sm font-bold text-[#3B2F2A] truncate">
                                {shop.shopName}
                              </span>
                              {revMeta && (
                                <span
                                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold border"
                                  style={{
                                    backgroundColor: revMeta.badgeBg,
                                    color: revMeta.badgeText,
                                    borderColor: revMeta.border,
                                  }}
                                >
                                  {revMeta.label}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#8C7C72] mt-0.5 truncate">
                              到店 {shop.visitDays} 天 · {shop.totalBowls} 碗 · 最近 {shop.latestVisitDate}
                              {shop.latestEntry ? `（${shop.latestEntry.noodleName}）` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {shop.avgScore !== null && (
                            <span className="font-hand text-xl font-bold text-[#E47D55] tabular-nums">
                              {shop.avgScore.toFixed(1)}
                            </span>
                          )}
                          <ChevronRight size={15} className="text-[#B5A79D]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Red List */}
            <section className="paper-card rounded-[22px] p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[#FDF0E9] flex items-center justify-center text-[#E47D55]">
                    <Heart size={16} fill="#E47D55" />
                  </div>
                  <div>
                    <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                      私藏封神红榜
                    </h2>
                    <p className="text-[11px] text-[#8C7C72]">综合评分 ≥ 4.5 分的宝藏面馆</p>
                  </div>
                </div>
              </div>

              {stats.redList.length === 0 ? (
                <p className="py-5 text-center text-xs text-[#8C7C72]">
                  还没有 4.5 分以上的梦中情面，继续探索吧～
                </p>
              ) : (
                <div className="space-y-2.5">
                  {stats.redList.map((entry, idx) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onSelectEntry(entry)}
                      className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center gap-3 text-left active:scale-[0.985] transition-transform"
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          idx === 0
                            ? 'bg-[#E47D55] text-white'
                            : idx === 1
                              ? 'bg-[#F2C166] text-[#3B2F2A]'
                              : 'bg-[#EAE0D2] text-[#6B5B53]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#F2EAE0] shrink-0">
                        {entry.photos[0] ? (
                          <AuthImage
                            src={entry.photos[0]}
                            alt={entry.noodleName}
                            className={`w-full h-full object-cover ${
                              entry.useFilmFilter ? 'film-filter' : ''
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <CategoryArtIcon category={entry.category} size={22} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-serif-jp text-sm font-bold text-[#3B2F2A] truncate">
                          {entry.noodleName}
                        </div>
                        <div className="text-[11px] text-[#8C7C72] truncate mt-0.5">
                          {entry.shopName} · {CATEGORY_MAP[entry.category].shortLabel}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 pr-1">
                        <BowlScoreIcon fill="full" size={16} />
                        <span className="font-hand text-xl font-bold text-[#E47D55] tabular-nums">
                          {entry.overallScore.toFixed(1)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Black List */}
            <section className="paper-card rounded-[22px] p-4">
              <div className="mb-3">
                <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                  避雷小黑本
                </h2>
                <p className="text-[11px] text-[#8C7C72]">≤ 2.5 分的踩雷记录，下次不再走回头路</p>
              </div>

              {stats.blackList.length === 0 ? (
                <div className="rounded-2xl bg-[#EEF4EE]/70 border border-[#CFE1D0] py-4 px-3 text-center text-xs text-[#4E7552]">
                  太棒了！目前还没有踩过雷，每一碗都很开心 ✨
                </div>
              ) : (
                <div className="space-y-2">
                  {stats.blackList.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onSelectEntry(entry)}
                      className="w-full rounded-2xl bg-[#FAEEF0]/70 border border-[#EFCFD4] px-3 py-2.5 flex items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#3B2F2A] truncate">
                          {entry.noodleName}
                        </div>
                        <div className="text-[11px] text-[#8C7C72] truncate">{entry.shopName}</div>
                      </div>
                      <span className="font-hand text-lg font-bold text-[#B45664] shrink-0">
                        {entry.overallScore.toFixed(1)} 分
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* PROFILE TAB: STATS, BADGES & BACKUP */}
        {section === 'profile' && (
          <div className="space-y-4 animate-fade-up">
            {/* v3.7 Time Journal Entry Hub (PRD §3.1 & §7.1) */}
            <section className="rounded-[24px] bg-gradient-to-br from-[#FDF0E9] via-[#FFFDF9] to-[#FDF6E3] border border-[#F0D6C4] p-4 space-y-3 shadow-[0_2px_10px_rgba(59,47,42,0.04)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-[#FFFDF9] border border-[#F4C8B3] text-[#E47D55] flex items-center justify-center shrink-0">
                    <BookOpen size={18} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
                      时光手账 · 吃面报告
                    </h2>
                    <p className="text-[11px] text-[#7D6D63] mt-0.5 truncate">
                      {stats.totalCount > 0
                        ? `本月已记 ${stats.monthCount} 碗 · 面历、月报与年报`
                        : '记下第一碗，解锁属于你的吃面日历与月报'}
                    </p>
                  </div>
                </div>
                {stats.totalCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenTimeReport({ tab: 'monthly' })}
                    className="shrink-0 rounded-full bg-[#3B2F2A] px-3 py-1.5 text-[11px] font-bold text-[#FFFDF9] active:scale-95"
                  >
                    翻开
                  </button>
                )}
              </div>

              {stats.totalCount > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTimeReport({ tab: 'calendar' })}
                    className="rounded-2xl bg-[#FFFDF9]/95 border border-[#EAE0D2] py-2.5 px-2 text-center active:scale-95 transition-transform"
                  >
                    <CalendarDays size={15} className="mx-auto text-[#E47D55]" />
                    <div className="text-xs font-bold text-[#3B2F2A] mt-1">吃面面历</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTimeReport({ tab: 'monthly' })}
                    className="rounded-2xl bg-[#FFFDF9]/95 border border-[#EAE0D2] py-2.5 px-2 text-center active:scale-95 transition-transform"
                  >
                    <BookOpen size={15} className="mx-auto text-[#4E7552]" />
                    <div className="text-xs font-bold text-[#3B2F2A] mt-1">月度报告</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTimeReport({ tab: 'annual' })}
                    className="rounded-2xl bg-[#FFFDF9]/95 border border-[#EAE0D2] py-2.5 px-2 text-center active:scale-95 transition-transform"
                  >
                    <Sparkles size={15} className="mx-auto text-[#B17D1E]" />
                    <div className="text-xs font-bold text-[#3B2F2A] mt-1">年度回忆</div>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenNewEntry}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-[#E47D55] py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-95"
                  >
                    <Plus size={14} />
                    记下第一碗面
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTimeReport({ tab: 'calendar' })}
                    className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-3.5 py-2.5 text-xs font-semibold text-[#5A4B43]"
                  >
                    打开面历
                  </button>
                </div>
              )}
            </section>

            {/* Overview Metrics */}
            <section className="paper-card rounded-[22px] p-4">
              <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] mb-3">
                我的吃面报告
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[#FDF0E9]/80 border border-[#F5D2C1] p-3 flex flex-col justify-between min-h-[78px]">
                  <div className="text-[11px] text-[#8C7C72]">累计吃面</div>
                  <div className="font-hand text-3xl font-bold text-[#E47D55] leading-none mt-1 tabular-nums">
                    {stats.totalCount} <span className="text-xs font-sans font-normal">碗</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#FDF6E3]/80 border border-[#EFE0B3] p-3 flex flex-col justify-between min-h-[78px]">
                  <div className="text-[11px] text-[#8C7C72]">平均喜爱度</div>
                  {stats.avgScore !== null ? (
                    <div className="font-hand text-3xl font-bold text-[#B17D1E] leading-none mt-1 tabular-nums">
                      {stats.avgScore.toFixed(1)}{' '}
                      <span className="text-xs font-sans font-normal">/ 5.0</span>
                    </div>
                  ) : (
                    <div className="text-[14px] font-bold text-[#B17D1E]/80 mt-1">还没有评分</div>
                  )}
                </div>
                <div className="rounded-2xl bg-[#EEF4EE]/80 border border-[#CFE1D0] p-3 flex flex-col justify-between min-h-[78px]">
                  <div className="text-[11px] text-[#8C7C72]">最爱品类</div>
                  <div className="text-[16px] font-bold text-[#4E7552] leading-snug mt-1">
                    {stats.favoriteCategory
                      ? CATEGORY_MAP[stats.favoriteCategory].label
                      : '等你来解锁'}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#FAEEF0]/80 border border-[#EFCFD4] p-3 flex flex-col justify-between min-h-[78px]">
                  <div className="text-[11px] text-[#8C7C72]">一人食占比</div>
                  <div className="font-hand text-3xl font-bold text-[#B45664] leading-none mt-1 tabular-nums">
                    {stats.soloSampleCount > 0 ? `${stats.soloPercent}%` : '—'}
                  </div>
                </div>
              </div>
              <div className="mt-2.5 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 flex items-center justify-between text-xs text-[#6B5B53]">
                <span>
                  已记录面食开销
                  {stats.totalCount > 0 && (
                    <span className="ml-1 text-[10.5px] text-[#9A8B81]">
                      （覆盖 {stats.pricedCount}/{stats.totalCount} 碗）
                    </span>
                  )}
                </span>
                <span className="font-mono-receipt font-bold text-[#3B2F2A]">
                  {stats.pricedCount > 0 ? `¥ ${stats.totalSpent.toFixed(stats.totalSpent % 1 === 0 ? 0 : 1)}` : '未记价格'}
                </span>
              </div>

              {/* Category Distribution Bars */}
              {stats.categoryCounts.length > 0 && (
                <div className="mt-4 pt-3.5 paper-dashed space-y-2.5">
                  <div className="text-xs font-bold text-[#6B5B53]">口味 DNA 分布</div>
                  {stats.categoryCounts.map((item) => {
                    const meta = CATEGORY_MAP[item.category];
                    return (
                      <div key={item.category} className="flex items-center gap-2.5 text-xs">
                        <div className="w-20 shrink-0 inline-flex items-center gap-1.5 text-[#6B5B53]">
                          <CategoryArtIcon category={item.category} size={16} />
                          <span className="truncate">{meta.shortLabel}</span>
                        </div>
                        <div className="flex-1 h-2.5 rounded-full bg-[#F2EAE0] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(item.percent, 8)}%`,
                              backgroundColor: meta.accent,
                            }}
                          />
                        </div>
                        <span className="w-12 text-right font-mono-receipt text-[11px] text-[#8C7C72]">
                          {item.count} 碗
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* v4.0 My Noodle World Hub: Taste Profile, City Passport & Friend Meetup */}
            <section className="paper-card rounded-[22px] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles size={15} className="text-[#E47D55]" />
                  <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                    我的面食世界
                  </h2>
                </div>
                {tasteSummary.displayPersonaTitle && (
                  <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#C65B32] whitespace-nowrap">
                    {tasteSummary.displayPersonaTitle}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2">
                {onOpenTasteProfile && (
                  <button
                    type="button"
                    onClick={onOpenTasteProfile}
                    className="w-full text-left rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 flex items-center justify-between gap-2 active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#C65B32] shrink-0">
                        <SlidersHorizontal size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#3B2F2A]">口味画像与忌口</div>
                        <div className="text-[10.5px] text-[#8C7C72] truncate">
                          {tastePrefs && !tastePrefs.personalizationEnabled
                            ? '已关闭历史个性化 · 仅按显式忌口筛选'
                            : tasteSummary.hasEnoughSamples
                              ? `近 90 天 ${tasteSummary.activeInsights.length} 条可解释习惯 · 管理忌口与避开店`
                              : `近 90 天已记 ${tasteSummary.windowBowlCount}/5 碗 · 先设不吃辣与常避开店`}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#A8988C] shrink-0" />
                  </button>
                )}

                {onOpenPassport && (
                  <button
                    type="button"
                    onClick={onOpenPassport}
                    className="w-full text-left rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 flex items-center justify-between gap-2 active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#4E7552] shrink-0">
                        <Award size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#3B2F2A]">城市吃面护照</div>
                        <div className="text-[10.5px] text-[#8C7C72] truncate">
                          已盖 {passportSummary.unlockedCount} 枚印章 · 点亮 {passportSummary.cities.length} 座城市 · 导出隐私海报
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#A8988C] shrink-0" />
                  </button>
                )}

                {meetupEnabled && onOpenMeetupCreate && (
                  <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#B57424] shrink-0">
                          <Users size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#3B2F2A]">面友约饭与限时投票</div>
                          <div className="text-[10.5px] text-[#8C7C72] truncate">
                            {myMeetups.length > 0
                              ? `已发起 ${myMeetups.length} 场约饭投票`
                              : '选 2～5 家店生成免登录投票链接'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenMeetupCreate}
                        className="shrink-0 rounded-full bg-[#E47D55] px-2.5 py-1 text-[10.5px] font-bold text-[#FFFDF9] whitespace-nowrap active:scale-95"
                      >
                        发起约饭
                      </button>
                    </div>

                    {myMeetups.length > 0 && onOpenMeetupRoom && (
                      <div className="space-y-1.5 pt-1 border-t border-[#EAE0D2]">
                        {myMeetups.slice(0, 3).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onOpenMeetupRoom(m.id, m.shareToken)}
                            className="w-full text-left rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-semibold text-[#3B2F2A] truncate">
                              {m.title}
                              {m.decidedShopName ? ` · 已定 ${m.decidedShopName}` : ''}
                            </span>
                            <span className="shrink-0 text-[10px] font-semibold text-[#8C7C72] whitespace-nowrap">
                              {m.status === 'voting'
                                ? `投票中(${m.totalVoters}票)`
                                : m.status === 'pending_decision'
                                  ? '待定店'
                                  : m.status === 'decided'
                                    ? '已定店'
                                    : m.status === 'revoked'
                                      ? '已撤销'
                                      : '已过期'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Cute Collectible Badges (keeps all 8 existing badges + direct passport entry) */}
            <section className="paper-card rounded-[22px] p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5">
                  <Award size={16} className="text-[#E47D55]" />
                  <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                    面食成就印章墙
                  </h2>
                </div>
                {onOpenPassport && (
                  <button
                    type="button"
                    onClick={onOpenPassport}
                    className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#C65B32] whitespace-nowrap"
                  >
                    吃面护照 ›
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {stats.badges.map((badge) => (
                  <div
                    key={badge.id}
                    className={`rounded-2xl p-3 border transition-all ${
                      badge.unlocked
                        ? 'bg-[#FFFDF9] border-[#EAE0D2]'
                        : 'bg-[#FAF6F0]/70 border-dashed border-[#DFD2C0] opacity-65'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="inline-flex items-center gap-1 text-xs font-bold"
                        style={{ color: badge.unlocked ? badge.color : '#8C7C72' }}
                      >
                        <Sparkles size={12} />
                        {badge.title}
                      </span>
                      <span className="text-[10px] font-mono-receipt text-[#8C7C72]">
                        {badge.progressText}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#8C7C72]">{badge.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Cloud Sync Card */}
            <section className="paper-card rounded-[22px] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Cloud size={16} className="text-[#E47D55]" />
                  <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                    云端同步
                  </h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                    !cloudSession
                      ? 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                      : conflictCount > 0 || syncStatus === 'conflict'
                        ? 'bg-[#FFF7ED] text-[#B7791F] border-[#F0D6A8]'
                        : syncStatus === 'error' || syncStatus === 'auth-expired'
                          ? 'bg-[#FAEEF0] text-[#B45664] border-[#EFCFD4]'
                          : syncStatus === 'offline' || syncStatus === 'pending' || pendingCount > 0 || syncStatus === 'syncing'
                            ? 'bg-[#FDF6E3] text-[#B17D1E] border-[#EFE0B3]'
                            : 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                  }`}
                >
                  {!cloudSession
                    ? '未登录'
                    : syncStatus === 'syncing'
                      ? '同步中…'
                      : conflictCount > 0 || syncStatus === 'conflict'
                        ? `${conflictCount} 条冲突`
                        : syncStatus === 'auth-expired'
                          ? '登录已过期'
                          : syncStatus === 'offline'
                            ? pendingCount > 0
                              ? `离线 · 待传 ${pendingCount}`
                              : '当前离线'
                            : syncStatus === 'error'
                              ? '同步失败'
                              : pendingCount > 0 || syncStatus === 'pending'
                                ? `待上传 ${pendingCount} 条`
                                : '全部已上云'}
                </span>
              </div>

              {conflictCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenConflictModal}
                  className="w-full rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-3 py-2 text-xs font-semibold text-[#8A5A12] flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle size={14} className="text-[#B7791F]" />
                    <span>发现 {conflictCount} 条多端同步冲突，请确认保留版本</span>
                  </span>
                  <ChevronRight size={14} />
                </button>
              )}

              {cloudSession ? (
                <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#3B2F2A] truncate">
                      {cloudSession.user.nickname}（@{cloudSession.user.username}）
                    </div>
                    <div className="text-[11px] text-[#8C7C72] mt-0.5">
                      {cloudSession.lastSyncAt > 0
                        ? `上次同步：${new Date(cloudSession.lastSyncAt).toLocaleTimeString('zh-CN')}`
                        : '换手机登录同一账号即可找回全部面账'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={onManualSync}
                      disabled={syncStatus === 'syncing'}
                      className="rounded-xl bg-[#FDF0E9] border border-[#F4C8B3] p-2 text-[#E47D55] active:scale-95"
                      aria-label="立即同步"
                    >
                      <RefreshCw
                        size={14}
                        className={syncStatus === 'syncing' ? 'animate-spin' : ''}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCloudModal}
                      className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs font-semibold text-[#6B5B53]"
                    >
                      管理
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCloudModal}
                  className="w-full rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-3 flex items-center justify-between text-left active:scale-[0.985] transition-transform"
                >
                  <div>
                    <div className="text-xs font-bold text-[#C65B32]">
                      登录 / 注册账号，开启换机不丢数据
                    </div>
                    <div className="text-[11px] text-[#8C7C72] mt-0.5">
                      本地记录与照片自动同步至云端，换机一键找回
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#E47D55] shrink-0">去开启 →</span>
                </button>
              )}
            </section>

            {/* Settings & Local Backup */}
            <section className="paper-card rounded-[22px] p-4 space-y-3.5">
              <div className="flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-[#7F9E82]" />
                <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                  手账设置与隐私备份
                </h2>
              </div>

              {/* Paper Apron Easter Egg Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3">
                <div className="flex items-center gap-2.5">
                  <PaperApronIcon size={24} />
                  <div>
                    <div className="text-xs font-bold text-[#3B2F2A]">纸围裙温柔彩蛋</div>
                    <div className="text-[11px] text-[#8C7C72]">保存记录后弹出《花束》风小提醒</div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.enableEasterEgg}
                  onClick={() => onUpdateSettings({ enableEasterEgg: !settings.enableEasterEgg })}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                    settings.enableEasterEgg ? 'bg-[#E47D55]' : 'bg-[#D9CEC0]'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                      settings.enableEasterEgg ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* v3.4 Privacy, Recycle Bin & Offline ZIP Backup Hub */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onOpenPrivacyModal}
                  className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-3 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Globe size={16} className="text-[#C65B32] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#3B2F2A]">隐私与已发布管理</div>
                      <div className="text-[11px] text-[#8C7C72] truncate">
                        {publishedCount > 0
                          ? `当前已对外公开 ${publishedCount} 条评价，随时可撤回`
                          : '目前全部手账均仅自己可见'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={15} className="text-[#A8988C] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onOpenTrashModal}
                  className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-3 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Trash2 size={16} className="text-[#B45664] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#3B2F2A]">
                        回收站（30 天可找回）
                      </div>
                      <div className="text-[11px] text-[#8C7C72] truncate">
                        {trashCount > 0
                          ? `内有 ${trashCount} 条已删除记录等待恢复或清理`
                          : '回收站空空如也，手滑删除可在这里恢复'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={15} className="text-[#A8988C] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onOpenBackupModal}
                  className="w-full rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-3 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Archive size={16} className="text-[#C65B32] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#C65B32]">
                        离线备份与安全恢复（ZIP 含照片 / JSON）
                      </div>
                      <div className="text-[11px] text-[#8C7C72] truncate">
                        {settings.lastBackupAt
                          ? `上次备份：${new Date(settings.lastBackupAt).toLocaleDateString('zh-CN')}`
                          : '支持完整打包照片 + 差异预演恢复'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight size={15} className="text-[#C65B32] shrink-0" />
                </button>
              </div>

              {/* v3.6.1 Version Check & Mobile Cache Refresh Card (NEVER touches IndexedDB) */}
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowUpCircle size={16} className="text-[#E47D55] shrink-0" />
                    <span className="text-xs font-bold text-[#3B2F2A]">版本检测与刷新升级</span>
                  </div>
                  {(() => {
                    const hasUpgrade =
                      Boolean(updateCheckResult?.needsUpgrade) || hasNewerAppVersion;
                    const targetVer =
                      updateCheckResult?.serverVersion || serverAppVersion || CLIENT_APP_VERSION;
                    if (hasUpgrade) {
                      return (
                        <span className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#E47D55] px-2 py-0.5 text-[10.5px] font-bold text-[#C65B32]">
                          新版本 v{targetVer.replace(/^v/, '')}
                        </span>
                      );
                    }
                    return (
                      <span className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px] font-mono-receipt text-[#6B5B53]">
                        v{CLIENT_APP_VERSION}
                      </span>
                    );
                  })()}
                </div>

                <p className="text-[11px] leading-relaxed text-[#8C7C72]">
                  {updateCheckResult?.offline
                    ? '当前处于离线状态；联网后可检测云端新版，本机手账已安全保留。'
                    : updateCheckResult?.needsUpgrade || hasNewerAppVersion
                      ? `检测到新版本 v${(updateCheckResult?.serverVersion || serverAppVersion || CLIENT_APP_VERSION).replace(/^v/, '')}，点右侧按钮清理手机浏览器旧缓存即可进入新版（手账与照片完全保留）。`
                      : updateCheckResult?.ok
                        ? `云端已核对：线上 v${(updateCheckResult.serverVersion || CLIENT_APP_VERSION).replace(/^v/, '')} · 若手机画面仍显示旧版，可点右侧强制清缓存刷新。`
                        : '遇到手机端更新不生效时，点此检测并仅清理页面静态资源缓存，绝不删除本机手账与照片。'}
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCheckVersion}
                    disabled={checkingUpdate || upgradingApp}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#FFFDF9] border border-[#DFD2C0] py-2 px-2.5 text-xs font-semibold text-[#5E4E46] disabled:opacity-50 active:scale-[0.98] transition-transform"
                  >
                    {checkingUpdate ? (
                      <Loader2 size={13} className="animate-spin text-[#E47D55]" />
                    ) : (
                      <RefreshCw size={13} className="text-[#8C7C72]" />
                    )}
                    {checkingUpdate ? '检测中…' : '检测新版本'}
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyUpgrade}
                    disabled={checkingUpdate || upgradingApp}
                    className={`flex-[1.2] inline-flex items-center justify-center gap-1 rounded-xl py-2 px-2.5 text-xs font-bold disabled:opacity-50 active:scale-[0.98] transition-transform ${
                      updateCheckResult?.needsUpgrade || hasNewerAppVersion
                        ? 'bg-[#E47D55] text-[#FFFDF9] shadow-xs'
                        : 'bg-[#FDF0E9] border border-[#F4C8B3] text-[#C65B32]'
                    }`}
                  >
                    {upgradingApp ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <ArrowUpCircle size={13} />
                    )}
                    {upgradingApp
                      ? '正在清理刷新…'
                      : updateCheckResult?.needsUpgrade || hasNewerAppVersion
                        ? '立即刷新升级'
                        : '清缓存刷新新版'}
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
