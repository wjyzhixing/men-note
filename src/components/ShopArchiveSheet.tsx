import React, { useMemo, useState } from 'react';
import {
  Bell,
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crown,
  GitMerge,
  Lock,
  MapPin,
  RotateCcw,
  Split,
  TrendingUp,
  Utensils,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  REVISIT_META,
  type NoodleEntry,
  type ShopAggregate,
  type WishItem,
} from '../types/noodle';
import { isGenericWishDish } from '../utils/shopIndex';
import { AuthImage } from './AuthImage';
import { BowlScoreIcon, CategoryArtIcon } from './icons/NoodleIcons';

interface ShopArchiveSheetProps {
  shop: ShopAggregate | null;
  onClose: () => void;
  onSelectEntry: (entry: NoodleEntry) => void;
  onRepeatOrder: (entry: NoodleEntry) => void;
  onRateShopNewBowl: (shop: ShopAggregate) => void;
  onConvertWishToEntry: (wish: WishItem) => void;
  onMergeDishAlias: (shopKey: string, aliasDish: string, targetCanonical: string) => Promise<void>;
  onUndoDishAlias: (shopKey: string, aliasDish: string) => Promise<void>;
  onDismissReminder: (shopKey: string, entryId: string) => Promise<void>;
  onSplitEntry?: (entryId: string) => Promise<void>;
}

export const ShopArchiveSheet: React.FC<ShopArchiveSheetProps> = ({
  shop,
  onClose,
  onSelectEntry,
  onRepeatOrder,
  onRateShopNewBowl,
  onConvertWishToEntry,
  onMergeDishAlias,
  onUndoDishAlias,
  onDismissReminder,
  onSplitEntry,
}) => {
  const [timelineExpanded, setTimelineExpanded] = useState(true);
  const [mergingSourceDish, setMergingSourceDish] = useState<string | null>(null);

  const dateGroups = useMemo(() => {
    if (!shop) return [];
    const map = new Map<string, NoodleEntry[]>();
    for (const e of shop.entries) {
      const list = map.get(e.eatenAt) ?? [];
      list.push(e);
      map.set(e.eatenAt, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [shop]);

  if (!shop) return null;

  const latest = shop.latestEntry;
  const revisitMeta = shop.latestRevisit ? REVISIT_META[shop.latestRevisit] : null;
  const otherDishes = shop.dishGroups.filter(
    (d) => !latest || d.canonicalName !== latest.noodleName
  );

  // Score sparkline geometry (only rendered when >= 2 valid entries)
  const sparkWidth = 300;
  const sparkHeight = 76;
  const padX = 18;
  const padY = 14;
  const trendPoints = shop.scoreTrend.map((pt, i) => {
    const x =
      shop.scoreTrend.length <= 1
        ? sparkWidth / 2
        : padX + (i / (shop.scoreTrend.length - 1)) * (sparkWidth - padX * 2);
    const clampedScore = Math.max(0.5, Math.min(5, pt.score));
    const y = padY + ((5 - clampedScore) / 4.5) * (sparkHeight - padY * 2);
    return { ...pt, x, y };
  });
  const polylinePath = trendPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${shop.shopName} 老店复吃档案`}
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[92dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="min-w-0 flex-1 pr-2">
            <div className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#4E7552]">
              <Lock size={10} />
              <span>我在这家吃过 · 仅自己可见</span>
            </div>
            <h2 className="font-serif-jp text-[16.5px] font-bold text-[#3B2F2A] truncate">
              {shop.shopName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭老店档案"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4 safe-bottom">
          {/* Shop Location Meta + Historical Five-Star Notice when currently blacklisted */}
          <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-[#8C7C72] px-0.5">
            {(shop.city || shop.address) && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={12} className="text-[#E47D55] shrink-0" />
                {[shop.city, shop.address].filter(Boolean).join(' · ')}
              </span>
            )}
            {shop.hasFiveStar && shop.pinStatus === 'blacklist' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF8EB] border border-[#F0D6A8] px-2 py-0.5 text-[10.5px] font-semibold text-[#9A6510]">
                <Crown size={11} className="text-[#D4942A]" />
                过往曾打过 5.0 满分（最近已避雷）
              </span>
            )}
          </div>

          {/* Section 1: Visit Summary (到店摘要) */}
          {shop.totalBowls > 0 ? (
            <section className="paper-card rounded-[22px] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">到店摘要</h3>
                {revisitMeta && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold border"
                    style={{
                      backgroundColor: revisitMeta.badgeBg,
                      color: revisitMeta.badgeText,
                      borderColor: revisitMeta.border,
                    }}
                  >
                    最近意愿：{revisitMeta.label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#FDF0E9]/85 border border-[#F5D2C1] p-2.5 text-center">
                  <div className="text-[10.5px] text-[#8C7C72]">到店日数</div>
                  <div className="font-hand text-2xl font-bold text-[#E47D55] leading-tight tabular-nums">
                    {shop.visitDays}
                    <span className="text-[11px] font-sans font-normal ml-0.5">天</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#EEF4EE]/85 border border-[#CFE1D0] p-2.5 text-center">
                  <div className="text-[10.5px] text-[#8C7C72]">累计吃面</div>
                  <div className="font-hand text-2xl font-bold text-[#4E7552] leading-tight tabular-nums">
                    {shop.totalBowls}
                    <span className="text-[11px] font-sans font-normal ml-0.5">碗</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#FDF6E3]/85 border border-[#EFE0B3] p-2.5 text-center">
                  <div className="text-[10.5px] text-[#8C7C72]">本人均分</div>
                  <div className="font-hand text-2xl font-bold text-[#B17D1E] leading-tight tabular-nums">
                    {shop.avgScore?.toFixed(1) ?? '—'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#8C7C72] px-1">
                <span>首访：{shop.firstVisitDate}</span>
                <span>最近到店：{shop.latestVisitDate}</span>
              </div>

              {/* Date-grouped expandable timeline */}
              <div className="pt-2 paper-dashed">
                <button
                  type="button"
                  onClick={() => setTimelineExpanded((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-bold text-[#6B5B53]"
                >
                  <span>按日期翻看全部 {shop.totalBowls} 篇原手账</span>
                  {timelineExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                {timelineExpanded && (
                  <div className="mt-2.5 space-y-2">
                    {dateGroups.map(([dateStr, dayEntries]) => (
                      <div key={dateStr} className="space-y-1.5">
                        <div className="text-[10.5px] font-mono-receipt font-semibold text-[#8C7C72] flex items-center gap-1.5">
                          <span>{dateStr}</span>
                          {dayEntries.length > 1 && (
                            <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-1.5 py-0 text-[9.5px] text-[#C65B32]">
                              同日 {dayEntries.length} 碗（计 1 到店日）
                            </span>
                          )}
                        </div>
                        {dayEntries.map((e) => (
                          <div
                            key={e.id}
                            className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectEntry(e);
                              }}
                              className="min-w-0 flex-1 text-left flex items-center gap-2.5 active:opacity-80"
                            >
                              <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#F2EAE0] shrink-0">
                                {e.photos[0] ? (
                                  <AuthImage
                                    src={e.photos[0]}
                                    alt={e.noodleName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <CategoryArtIcon category={e.category} size={18} />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#3B2F2A] truncate">
                                  {e.noodleName}
                                </div>
                                <div className="text-[10.5px] text-[#8C7C72] flex items-center gap-1.5">
                                  <span>{CATEGORY_MAP[e.category].shortLabel}</span>
                                  {typeof e.price === 'number' && <span>¥{e.price}</span>}
                                  {e.portionSize && <span>· {e.portionSize}</span>}
                                </div>
                              </div>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-hand text-lg font-bold text-[#E47D55]">
                                {e.overallScore.toFixed(1)}
                              </span>
                              {shop.totalBowls > 1 && onSplitEntry && (
                                <button
                                  type="button"
                                  title="若误归并到这家店，可拆出为独立分店"
                                  onClick={() => onSplitEntry(e.id)}
                                  className="p-1 text-[#B5A79D] hover:text-[#C65B32]"
                                  aria-label="拆出此记录"
                                >
                                  <Split size={12} />
                                </button>
                              )}
                              <ChevronRight size={13} className="text-[#B5A79D]" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="paper-card rounded-[22px] p-4 space-y-2.5 bg-[#FFFDF7] border-[#F2DFA8]">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#9A6510]">
                <Bookmark size={14} className="text-[#E2AC44]" />
                <span>还没去吃过 · 已存 {shop.pendingWishes.length} 条想吃心愿</span>
              </div>
              {shop.pendingWishes.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] p-3 space-y-1.5"
                >
                  <div className="text-xs font-bold text-[#3B2F2A]">
                    {isGenericWishDish(w.recommendedNoodle)
                      ? '到店再决定招牌面'
                      : `想点：${w.recommendedNoodle}`}
                  </div>
                  {w.recommendReason && (
                    <p className="text-[11.5px] text-[#6B4A38] leading-relaxed">
                      推荐理由：{w.recommendReason}
                    </p>
                  )}
                  {w.memo && <p className="text-[11px] text-[#8C7C72]">备注：{w.memo}</p>}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onConvertWishToEntry(w);
                    }}
                    className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-3 py-1 text-[11px] font-bold text-white"
                  >
                    <Utensils size={11} />
                    去打卡拔草
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* Section 2: Last Order + Private Reminders + "照上次点" (上次点单) */}
          {latest && (
            <section className="paper-card rounded-[22px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">上次点单</h3>
                <span className="text-[11px] font-mono-receipt text-[#8C7C72]">
                  {latest.eatenAt}
                </span>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#F2EAE0] border border-[#EAE0D2] shrink-0">
                  {latest.photos[0] ? (
                    <AuthImage
                      src={latest.photos[0]}
                      alt={latest.noodleName}
                      className={`w-full h-full object-cover ${
                        latest.useFilmFilter ? 'film-filter' : ''
                      }`}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <CategoryArtIcon category={latest.category} size={26} />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                    {latest.noodleName}
                  </div>
                  <div className="flex items-center flex-wrap gap-2 text-xs text-[#6B5B53]">
                    <span className="inline-flex items-center gap-1 font-bold text-[#E47D55]">
                      <BowlScoreIcon fill="full" size={14} />
                      {latest.overallScore.toFixed(1)}
                    </span>
                    {typeof latest.price === 'number' && (
                      <span className="font-mono-receipt">¥{latest.price}</span>
                    )}
                    {latest.portionSize && (
                      <span className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px]">
                        {latest.portionSize}
                      </span>
                    )}
                  </div>
                  {latest.note.trim() && (
                    <p className="text-[11.5px] text-[#7D6D63] line-clamp-2">{latest.note}</p>
                  )}
                </div>
              </div>

              {/* Active Private Next-Order Reminders */}
              {shop.activeReminders.length > 0 && (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-2.5 space-y-1.5">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-[#9A6510]">
                    <Bell size={12} className="text-[#D48A1F]" />
                    <span>上次留下的「下次记得」</span>
                  </div>
                  {shop.activeReminders.map((r) => (
                    <div
                      key={r.entryId}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#FFFDF9] border border-[#F2E2B6] px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-[#3B2F2A] font-medium">
                        {r.text}
                        <span className="ml-1 text-[10px] text-[#9A8B81]">
                          ({r.scope === 'shop' ? '整店' : r.dishName})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onDismissReminder(shop.shopKey, r.entryId)}
                        className="shrink-0 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10px] font-bold text-[#4E7552]"
                      >
                        用过了
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRepeatOrder(latest);
                  }}
                  className="flex-1 rounded-xl bg-[#E47D55] py-2.5 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                >
                  <RotateCcw size={13} />
                  照上次点（记新的一碗）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRateShopNewBowl(shop);
                  }}
                  className="shrink-0 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5 text-xs font-semibold text-[#6B5B53] active:scale-95"
                >
                  点新款
                </button>
              </div>

              {otherDishes.length > 0 && (
                <div className="pt-1">
                  <div className="text-[10.5px] text-[#8C7C72] mb-1.5">或复吃其他历史菜品：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {otherDishes.map((dish) => (
                      <button
                        key={dish.canonicalName}
                        type="button"
                        onClick={() => {
                          onClose();
                          onRepeatOrder(dish.entries[0]);
                        }}
                        className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#5A4B43] active:scale-95"
                      >
                        {dish.canonicalName}（{dish.avgScore.toFixed(1)}★）
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Section 3: In-Shop Menu with Alias Merge & Undo (店内面单) */}
          {shop.dishGroups.length > 0 && (
            <section className="paper-card rounded-[22px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">店内面单</h3>
                  <p className="text-[10.5px] text-[#8C7C72]">
                    按本人确认的面名归组，支持手动合并别名或撤销
                  </p>
                </div>
                <span className="text-[11px] text-[#8C7C72]">共 {shop.dishGroups.length} 款</span>
              </div>

              <div className="space-y-2">
                {shop.dishGroups.map((dish) => (
                  <div
                    key={dish.canonicalName}
                    className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center flex-wrap gap-1.5">
                        <span className="font-serif-jp text-xs font-bold text-[#3B2F2A]">
                          {dish.canonicalName}
                        </span>
                        {dish.count === 1 ? (
                          <span className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-1.5 py-0.5 text-[10px] text-[#8C7C72]">
                            只吃过 1 次
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-1.5 py-0.5 text-[10px] font-bold text-[#4E7552]">
                            吃过 {dish.count} 次
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-xs">
                        <span className="font-hand text-lg font-bold text-[#E47D55]">
                          均 {dish.avgScore.toFixed(1)}
                        </span>
                        {dish.latestPrice !== undefined && (
                          <span className="font-mono-receipt text-[11px] text-[#6B5B53]">
                            最近 ¥{dish.latestPrice}
                          </span>
                        )}
                        {shop.dishGroups.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMergingSourceDish((prev) =>
                                prev === dish.canonicalName ? null : dish.canonicalName
                              )
                            }
                            aria-label={`合并 ${dish.canonicalName} 别名`}
                            className="p-1 text-[#8C7C72] hover:text-[#E47D55]"
                            title="合并到另一款同名面"
                          >
                            <GitMerge size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Merged alias chips with 1-tap undo */}
                    {dish.aliases.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1 text-[10.5px]">
                        <span className="text-[#8C7C72]">已合并别名：</span>
                        {dish.aliases.map((al) => (
                          <button
                            key={al}
                            type="button"
                            onClick={() => onUndoDishAlias(shop.shopKey, al)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E4D7C5] px-2 py-0.5 text-[#6B5B53]"
                          >
                            <span>{al}</span>
                            <span className="text-[#C65B32] font-bold">× 撤销</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Same-spec price trend OR unconfirmed-spec historical price list */}
                    {dish.priceTrend ? (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-[11px] text-[#5A4B43]">
                        同规格价格（{dish.priceTrend.portionSize}）：¥{dish.priceTrend.firstPrice} → ¥
                        {dish.priceTrend.latestPrice}
                        <span
                          className={`ml-1.5 font-bold ${
                            dish.priceTrend.delta > 0
                              ? 'text-[#C65B32]'
                              : dish.priceTrend.delta < 0
                                ? 'text-[#4E7552]'
                                : 'text-[#8C7C72]'
                          }`}
                        >
                          {dish.priceTrend.delta > 0
                            ? `涨 ¥${dish.priceTrend.delta}`
                            : dish.priceTrend.delta < 0
                              ? `降 ¥${Math.abs(dish.priceTrend.delta)}`
                              : '价格持平'}
                        </span>
                      </div>
                    ) : dish.historicalPrices.length > 1 ? (
                      <div className="text-[10.5px] text-[#8C7C72]">
                        历史价格（未确认相同份量，仅作记录）：
                        {dish.historicalPrices
                          .map((p) => `${p.eatenAt.slice(5)} ¥${p.price}`)
                          .join(' · ')}
                      </div>
                    ) : null}

                    {/* Alias merge picker */}
                    {mergingSourceDish === dish.canonicalName && (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#F4C8B3] p-2 space-y-1.5 text-[11px]">
                        <div className="font-bold text-[#C65B32]">
                          把「{dish.canonicalName}」合并归入哪一款？
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {shop.dishGroups
                            .filter((t) => t.canonicalName !== dish.canonicalName)
                            .map((target) => (
                              <button
                                key={target.canonicalName}
                                type="button"
                                onClick={async () => {
                                  await onMergeDishAlias(
                                    shop.shopKey,
                                    dish.canonicalName,
                                    target.canonicalName
                                  );
                                  setMergingSourceDish(null);
                                }}
                                className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 font-semibold text-[#C65B32]"
                              >
                                归入「{target.canonicalName}」
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 4: Score Trend Sparkline (ONLY when >= 2 valid entries) */}
          {shop.scoreTrend.length >= 2 && (
            <section className="paper-card rounded-[22px] p-4 space-y-2.5">
              <div className="flex items-center gap-1.5">
                <TrendingUp size={15} className="text-[#E47D55]" />
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  我的打分变化趋势
                </h3>
              </div>

              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3">
                <svg
                  viewBox={`0 0 ${sparkWidth} ${sparkHeight}`}
                  className="w-full h-[76px]"
                  role="img"
                  aria-label="评分变化折线图"
                >
                  <line
                    x1={padX}
                    y1={padY}
                    x2={sparkWidth - padX}
                    y2={padY}
                    stroke="#EAE0D2"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={padX}
                    y1={sparkHeight - padY}
                    x2={sparkWidth - padX}
                    y2={sparkHeight - padY}
                    stroke="#EAE0D2"
                    strokeDasharray="3 3"
                  />
                  <polyline
                    fill="none"
                    stroke="#E47D55"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePath}
                  />
                  {trendPoints.map((pt) => (
                    <g key={pt.entryId}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="4.5"
                        fill="#FFFDF9"
                        stroke="#E47D55"
                        strokeWidth="2.2"
                      />
                      <text
                        x={pt.x}
                        y={Math.max(11, pt.y - 8)}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="700"
                        fill="#C65B32"
                      >
                        {pt.score.toFixed(1)}
                      </text>
                    </g>
                  ))}
                </svg>

                {/* Accessible itemized list paired with sparkline */}
                <div className="mt-2 pt-2 border-t border-dashed border-[#DFD2C0] space-y-1">
                  {shop.scoreTrend.map((pt) => (
                    <div
                      key={pt.entryId}
                      className="flex items-center justify-between text-[11px] text-[#6B5B53]"
                    >
                      <span className="truncate">
                        <span className="font-mono-receipt text-[#8C7C72] mr-1.5">{pt.eatenAt}</span>
                        {pt.noodleName}
                      </span>
                      <span className="shrink-0 font-mono-receipt font-bold text-[#C65B32]">
                        {pt.score.toFixed(1)} 分{typeof pt.price === 'number' ? ` · ¥${pt.price}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
