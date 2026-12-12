import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Cloud,
  Copy,
  Globe,
  Heart,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Utensils,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  type AppSettings,
  type CloudSession,
  type NoodleEntry,
  type SyncStatus,
  type WishItem,
} from '../types/noodle';
import { computeNoodleStats } from '../utils/stats';
import { copyToClipboard, getMapNavLinks } from '../utils/location';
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
  settings: AppSettings;
  cloudSession: CloudSession | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  conflictCount: number;
  trashCount: number;
  publishedCount: number;
  onSelectEntry: (entry: NoodleEntry) => void;
  onAddWish: (item: Omit<WishItem, 'id' | 'visited' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onToggleWish: (item: WishItem) => Promise<void>;
  onDeleteWish: (id: string) => Promise<void>;
  onConvertWishToEntry: (item: WishItem) => void;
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
  settings,
  cloudSession,
  syncStatus,
  pendingCount,
  conflictCount,
  trashCount,
  publishedCount,
  onSelectEntry,
  onAddWish,
  onToggleWish,
  onDeleteWish,
  onConvertWishToEntry,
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
  const [showAddWish, setShowAddWish] = useState(false);
  const [wishShop, setWishShop] = useState('');
  const [wishNoodle, setWishNoodle] = useState('');
  const [wishArea, setWishArea] = useState('');
  const [wishSource, setWishSource] = useState('小红书种草');
  const [wishMemo, setWishMemo] = useState('');

  const stats = useMemo(() => computeNoodleStats(entries), [entries]);
  const realWishes = useMemo(() => wishes.filter((w) => !w.isSample), [wishes]);
  const pendingWishes = useMemo(() => realWishes.filter((w) => !w.visited), [realWishes]);
  const doneWishes = useMemo(() => realWishes.filter((w) => w.visited), [realWishes]);

  const handleCreateWish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wishShop.trim()) return;
    await onAddWish({
      shopName: wishShop.trim(),
      recommendedNoodle: wishNoodle.trim() || '进店随缘点一碗',
      area: wishArea.trim() || undefined,
      source: wishSource.trim() || undefined,
      memo: wishMemo.trim() || undefined,
    });
    setWishShop('');
    setWishNoodle('');
    setWishArea('');
    setWishMemo('');
    setShowAddWish(false);
    onShowToast('已加入你的想吃小清单，找个晴天去拔草吧！');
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
        {/* SUB-TAB 1: WISH LIST */}
        {section === 'lists' && listSubTab === 'wishes' && (
          <div className="space-y-3.5 animate-fade-up">
            {/* Add Wish Button / Form */}
            {!showAddWish ? (
              <button
                type="button"
                onClick={() => setShowAddWish(true)}
                className="w-full paper-card rounded-2xl px-4 py-3.5 flex items-center justify-between text-left border-dashed border-[#DFD2C0] active:scale-[0.985] transition-transform"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#FDF0E9] text-[#E47D55] flex items-center justify-center">
                    <Plus size={18} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#3B2F2A]">种草一家想去的面馆</div>
                    <div className="text-[11px] text-[#8C7C72]">
                      刷小红书或朋友安利时先顺手存下来
                    </div>
                  </div>
                </div>
              </button>
            ) : (
              <form
                onSubmit={handleCreateWish}
                className="paper-card rounded-[20px] p-4 space-y-3 animate-fade-up"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#3B2F2A]">添加想吃的面馆</h3>
                  <button
                    type="button"
                    onClick={() => setShowAddWish(false)}
                    className="text-xs text-[#8C7C72]"
                  >
                    收起
                  </button>
                </div>

                <input
                  type="text"
                  required
                  value={wishShop}
                  onChange={(e) => setWishShop(e.target.value)}
                  placeholder="面馆名字（必填）"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2 text-[15.5px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
                <input
                  type="text"
                  value={wishNoodle}
                  onChange={(e) => setWishNoodle(e.target.value)}
                  placeholder="想点的招牌面（例如：柚子盐拉面）"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2 text-[15.5px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={wishArea}
                    onChange={(e) => setWishArea(e.target.value)}
                    placeholder="商圈/位置（选填）"
                    className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                  />
                  <input
                    type="text"
                    value={wishSource}
                    onChange={(e) => setWishSource(e.target.value)}
                    placeholder="种草来源"
                    className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={wishMemo}
                  onChange={(e) => setWishMemo(e.target.value)}
                  placeholder="备注（如：几点去不用排队、必加配菜…）"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#E47D55] py-2.5 text-sm font-bold text-[#FFFDF9] active:scale-[0.98] transition-transform"
                >
                  放进想吃清单
                </button>
              </form>
            )}

            {/* Pending Wishes */}
            {pendingWishes.length === 0 ? (
              <div className="paper-card rounded-[20px] p-6 text-center text-xs text-[#8C7C72]">
                待拔草清单空空的，快把收藏夹里的面馆记进来吧～
              </div>
            ) : (
              <div className="space-y-3">
                {pendingWishes.map((item) => (
                  <div key={item.id} className="paper-card rounded-[20px] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onToggleWish(item)}
                          aria-label="标记为已拔草"
                          className="mt-0.5 text-[#A8988C] hover:text-[#7F9E82]"
                        >
                          <Circle size={19} />
                        </button>
                        <div className="min-w-0">
                          <h4 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                            {item.shopName}
                          </h4>
                          <p className="text-xs text-[#E47D55] font-medium mt-0.5">
                            想吃：{item.recommendedNoodle}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteWish(item.id)}
                        aria-label="删除想吃项"
                        className="p-1 text-[#B5A79D] hover:text-[#B45664]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {(item.address || item.area || item.source) && (
                      <div className="flex items-center flex-wrap gap-2 pl-7 text-[11px] text-[#8C7C72]">
                        {(item.address || item.area) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={11} className="shrink-0 text-[#E47D55]" />
                            {item.address || item.area}
                          </span>
                        )}
                        {item.source && (
                          <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5">
                            {item.source}
                          </span>
                        )}
                      </div>
                    )}

                    {item.memo && (
                      <p className="pl-7 text-xs leading-relaxed text-[#6B5B53]">{item.memo}</p>
                    )}

                    <div className="pl-7 pt-1 flex items-center flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onConvertWishToEntry(item)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-1.5 text-xs font-bold text-[#C65B32] active:scale-95 transition-transform"
                      >
                        <Utensils size={12} />
                        我吃到了！去打分 →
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

                      {typeof item.lat === 'number' && typeof item.lng === 'number' && (
                        <a
                          href={
                            getMapNavLinks({
                              title: item.shopName,
                              address: item.address,
                              lat: item.lat,
                              lng: item.lng,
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
                ))}
              </div>
            )}

            {/* Visited Archive */}
            {doneWishes.length > 0 && (
              <div className="pt-2">
                <h3 className="text-xs font-bold text-[#8C7C72] mb-2 px-1">
                  已拔草 ({doneWishes.length})
                </h3>
                <div className="space-y-2">
                  {doneWishes.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-[#FFFDF9]/75 border border-[#EAE0D2] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onToggleWish(item)}
                          aria-label="恢复为未拔草"
                          className="text-[#7F9E82]"
                        >
                          <CheckCircle2 size={17} />
                        </button>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#8C7C72] line-through truncate">
                            {item.shopName}
                          </div>
                          <div className="text-[11px] text-[#A8988C] truncate">
                            {item.recommendedNoodle}
                          </div>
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
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: RED & BLACK RANKINGS */}
        {section === 'lists' && listSubTab === 'ranks' && (
          <div className="space-y-4 animate-fade-up">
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

            {/* Cute Collectible Badges */}
            <section className="paper-card rounded-[22px] p-4">
              <div className="flex items-center gap-1.5 mb-3">
                <Award size={16} className="text-[#E47D55]" />
                <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A]">
                  面食成就印章墙
                </h2>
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

              <p className="text-[11px] leading-relaxed text-[#8C7C72] pt-1 border-t border-dashed border-[#DFD2C0]">
                v3.4 可靠与安心架构：多账号空间隔离 + 默认私密手账 + 30 天回收站 + 离线完整 ZIP 归档。
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
