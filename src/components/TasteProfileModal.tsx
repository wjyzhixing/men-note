import React, { useMemo, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  EyeOff,
  Flame,
  Footprints,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ExcludedShopRule,
  NoodleEntry,
  ShopAggregate,
  UserTastePreferences,
} from '../types/noodle';
import { DEFAULT_USER_TASTE_PREFS } from '../db/database';
import {
  AVOID_INGREDIENT_PRESETS,
  computeTasteProfile,
  PERSONA_TITLE_PRESETS,
} from '../utils/tasteProfile';

interface TasteProfileModalProps {
  open: boolean;
  entries: NoodleEntry[];
  allShops: ShopAggregate[];
  prefs: UserTastePreferences;
  onSavePrefs: (patch: Partial<UserTastePreferences>) => Promise<void>;
  onSelectEntry: (entry: NoodleEntry) => void;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const TasteProfileModal: React.FC<TasteProfileModalProps> = ({
  open,
  entries,
  allShops,
  prefs,
  onSavePrefs,
  onSelectEntry,
  onClose,
  onShowToast,
}) => {
  const [customAvoid, setCustomAvoid] = useState('');
  const [shopPickerOpen, setShopPickerOpen] = useState(false);
  const [expandedInsightId, setExpandedInsightId] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const [confirmResetPrefs, setConfirmResetPrefs] = useState(false);

  const profile = useMemo(() => computeTasteProfile(entries, prefs), [entries, prefs]);
  const entryById = useMemo(
    () => new Map(profile.windowEntries.map((e) => [e.id, e])),
    [profile.windowEntries]
  );

  if (!open) return null;

  const toggleAvoidIngredient = async (ing: string) => {
    const clean = ing.trim();
    if (!clean) return;
    const exists = prefs.avoidIngredients.includes(clean);
    const next = exists
      ? prefs.avoidIngredients.filter((x) => x !== clean)
      : [...prefs.avoidIngredients, clean].slice(0, 12);
    await onSavePrefs({ avoidIngredients: next });
  };

  const handleAddCustomAvoid = async () => {
    const clean = customAvoid.trim().slice(0, 10);
    if (!clean) return;
    if (!prefs.avoidIngredients.includes(clean)) {
      await onSavePrefs({ avoidIngredients: [...prefs.avoidIngredients, clean].slice(0, 12) });
    }
    setCustomAvoid('');
  };

  const handleExcludeShop = async (shop: ShopAggregate, scope: 'branch' | 'brand') => {
    const id = `${scope}:${shop.poiId || shop.shopKey}`;
    if (prefs.excludedShops.some((s) => s.id === id)) return;
    const rule: ExcludedShopRule = {
      id,
      shopKey: shop.shopKey,
      poiId: shop.poiId,
      shopName: shop.shopName,
      scope,
      addedAt: Date.now(),
    };
    await onSavePrefs({ excludedShops: [rule, ...prefs.excludedShops].slice(0, 20) });
    setShopPickerOpen(false);
    onShowToast(`已加入避开列表：${shop.shopName}（随时可撤销）`);
  };

  const handleRemoveExcludedShop = async (id: string) => {
    await onSavePrefs({
      excludedShops: prefs.excludedShops.filter((s) => s.id !== id),
    });
    onShowToast('已撤销该避雷门店限制');
  };

  const handleDismissInsight = async (insightId: string) => {
    const next = Array.from(new Set([...prefs.dismissedInsightIds, insightId]));
    await onSavePrefs({ dismissedInsightIds: next });
    onShowToast('已忽略这条推断，后续不再用于推荐（不影响历史打分）');
  };

  const handleRestoreInsight = async (insightId: string) => {
    await onSavePrefs({
      dismissedInsightIds: prefs.dismissedInsightIds.filter((x) => x !== insightId),
    });
    onShowToast('已恢复这条口味推断');
  };

  const handleClearInferencesOnly = async () => {
    try {
      sessionStorage.removeItem('men-note:ai-last:v1');
    } catch {
      // ignore
    }
    await onSavePrefs({
      dismissedInsightIds: [],
      customPersonaTitle: undefined,
    });
    onShowToast('已清除推断缓存与自定义称号（保留你的长期偏好与全部手账）');
  };

  const handleResetLongTermPrefs = async () => {
    await onSavePrefs({
      ...DEFAULT_USER_TASTE_PREFS,
      personalizationEnabled: prefs.personalizationEnabled,
    });
    setConfirmResetPrefs(false);
    onShowToast('已重置全部长期限制与日常偏好（手账记录完整保留）');
  };

  return (
    <div
      className="fixed inset-0 z-[48] flex justify-center bg-[#3B2F2A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="口味画像与长期偏好"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0]">
        {/* Header */}
        <header className="shrink-0 bg-[#FFFDF9]/95 border-b border-[#EAE0D2] px-4 py-3 safe-top flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal size={17} className="text-[#E47D55] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] truncate">
                口味与忌口
              </h2>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                可解释画像 · 显式红线永不被模型取消
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭口味与忌口"
            className="w-9 h-9 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-10">
          {/* Master Personalization Switch (AC22) */}
          <section className="paper-card rounded-[22px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#3B2F2A]">
                  <Sparkles size={15} className="text-[#E47D55]" />
                  <span>基于手账历史的个性化推荐</span>
                </div>
                <p className="text-[11px] text-[#8C7C72] mt-0.5 leading-relaxed">
                  {prefs.personalizationEnabled
                    ? '开启时仅传脱敏偏好摘要用于排序参考；关闭后本次与云端均不读取历史偏好。'
                    : '已关闭个性化：AI 选面不再读取或传递你的历史记录，但下方明确限制仍严格生效。'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.personalizationEnabled}
                aria-label="开启或关闭历史个性化推荐"
                onClick={async () => {
                  const next = !prefs.personalizationEnabled;
                  await onSavePrefs({ personalizationEnabled: next });
                  onShowToast(
                    next
                      ? '已开启历史偏好提示'
                      : '已关闭个性化：本次及后续推荐不再使用手账历史，显式忌口仍有效'
                  );
                }}
                className={`w-12 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  prefs.personalizationEnabled ? 'bg-[#4E7552]' : 'bg-[#D9CEC0]'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    prefs.personalizationEnabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {!prefs.personalizationEnabled && (
              <div className="rounded-xl bg-[#FDF6E3] border border-[#EFE0B3] px-3 py-2 text-[11px] text-[#8A6114] flex items-center gap-1.5">
                <EyeOff size={13} className="shrink-0" />
                <span>当前为「关闭个性化」模式 · 服务端跳过账号历史查询，仅保留明确限制。</span>
              </div>
            )}
          </section>

          {/* Section 3 (Promoted Top): Explainable 90-Day Taste Profile */}
          <section className="paper-card rounded-[22px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  近 {profile.windowDays} 天可解释口味画像
                </h3>
                <p className="text-[10.5px] text-[#8C7C72] mt-0.5 tabular-nums">
                  {profile.windowStartDate} 至 {profile.windowEndDate} · 有效样本 {profile.windowBowlCount} 碗（规则 v{profile.ruleVersion}）
                </p>
              </div>
            </div>

            {!profile.hasEnoughSamples ? (
              <div className="rounded-2xl bg-[#FAF6F0] border border-dashed border-[#DFD2C0] p-4 space-y-2 text-center">
                <div className="text-xs font-bold text-[#5A4B43]">
                  样本积累中：{profile.windowBowlCount} / {profile.minRequiredBowls} 碗
                </div>
                <div className="w-full h-2 rounded-full bg-[#EAE0D2] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E47D55]"
                    style={{
                      width: `${Math.min(100, Math.round((profile.windowBowlCount / profile.minRequiredBowls) * 100))}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] text-[#8C7C72] leading-relaxed">
                  近 90 天至少记满 5 碗有效手账（单个结论至少 3 碗明确证据）后才会生成口味判断，避免凭空猜测。你仍可使用下方手动偏好。
                </p>
              </div>
            ) : (
              <>
                {/* Optional Playful Persona Title */}
                <div className="rounded-2xl bg-gradient-to-r from-[#FDF0E9] via-[#FFFDF9] to-[#FDF6E3] border border-[#F0D6C4] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#8C7C72]">
                        轻松口味称号（仅作展示，不产生任何推荐限制）
                      </div>
                      <div className="font-serif-jp text-base font-bold text-[#C65B32] mt-0.5">
                        {prefs.showPersonaTitle
                          ? `「${profile.displayPersonaTitle ?? '街角尝鲜家'}」`
                          : '已隐藏口味称号'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSavePrefs({ showPersonaTitle: !prefs.showPersonaTitle })}
                      className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-2.5 py-1 text-[10.5px] font-semibold text-[#6B5B53]"
                    >
                      {prefs.showPersonaTitle ? '隐藏' : '显示'}
                    </button>
                  </div>
                  {prefs.showPersonaTitle && (
                    <div className="flex flex-wrap gap-1">
                      {PERSONA_TITLE_PRESETS.map((title) => {
                        const active = profile.displayPersonaTitle === title;
                        return (
                          <button
                            key={title}
                            type="button"
                            onClick={() => onSavePrefs({ customPersonaTitle: title })}
                            className={`rounded-full px-2 py-0.5 text-[10px] border ${
                              active
                                ? 'bg-[#E47D55] text-[#FFFDF9] border-[#E47D55] font-bold'
                                : 'bg-[#FFFDF9] text-[#7D6D63] border-[#EAE0D2]'
                            }`}
                          >
                            {title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Active Explainable Insight Cards */}
                {profile.activeInsights.length === 0 ? (
                  <p className="text-xs text-[#8C7C72] rounded-2xl bg-[#FAF6F0] p-3">
                    当前近 90 天内暂无达到 3 碗明确证据阈值的单一分组推断（或均已被你忽略）。
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {profile.activeInsights.map((insight) => {
                      const expanded = expandedInsightId === insight.id;
                      const sampleEntries = insight.entryIds
                        .map((id) => entryById.get(id))
                        .filter((e): e is NoodleEntry => Boolean(e));
                      return (
                        <div
                          key={insight.id}
                          className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2"
                        >
                          <div className="font-serif-jp text-[14px] font-bold text-[#3B2F2A]">
                            {insight.headline}
                          </div>
                          <p className="text-xs text-[#5A4B43] leading-relaxed">
                            {insight.evidenceText}
                            {insight.detailText ? ` ${insight.detailText}` : ''}
                          </p>
                          <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedInsightId((prev) => (prev === insight.id ? null : insight.id))
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#DFD2C0] px-2.5 py-1 text-[11px] font-bold text-[#5A4B43]"
                            >
                              <span>看这 {insight.sampleCount} 碗</span>
                              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDismissInsight(insight.id)}
                              className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#8C7C72]"
                            >
                              这条不准 / 暂时不用于推荐
                            </button>
                          </div>

                          {expanded && (
                            <div className="pt-2 border-t border-dashed border-[#DFD2C0] space-y-1.5">
                              {sampleEntries.map((e) => (
                                <button
                                  key={e.id}
                                  type="button"
                                  onClick={() => onSelectEntry(e)}
                                  className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 flex items-center justify-between text-left text-xs"
                                >
                                  <span className="truncate font-semibold text-[#3B2F2A]">
                                    {e.eatenAt} · {e.noodleName}
                                    {e.shopName ? ` (${e.shopName})` : ''}
                                  </span>
                                  <span className="shrink-0 inline-flex items-center gap-0.5 font-mono-receipt text-[#E47D55] font-bold">
                                    {e.overallScore.toFixed(1)}
                                    <ChevronRight size={12} className="text-[#B5A79D]" />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Dismissed Insights (Reversible) */}
                {profile.dismissedInsights.length > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowDismissed((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8C7C72]"
                    >
                      <span>已忽略的推断（{profile.dismissedInsights.length}）</span>
                      {showDismissed ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                    {showDismissed && (
                      <div className="mt-2 space-y-1.5">
                        {profile.dismissedInsights.map((ins) => (
                          <div
                            key={ins.id}
                            className="rounded-xl bg-[#FAF6F0]/70 border border-dashed border-[#DFD2C0] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-[#7D6D63] truncate">{ins.title}</span>
                            <button
                              type="button"
                              onClick={() => handleRestoreInsight(ins.id)}
                              className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-0.5 text-[10.5px] font-bold text-[#4E7552]"
                            >
                              恢复使用
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Section 1: Explicit Hard Restrictions (Never overridden by AI) */}
          <section className="paper-card rounded-[22px] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ShieldAlert size={16} className="text-[#C65B32]" />
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  明确限制（必须满足）
                </h3>
              </div>
              <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10px] font-bold text-[#C65B32]">
                严格红线
              </span>
            </div>

            {/* No spicy toggle */}
            <div className="flex items-center justify-between rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5">
              <div className="flex items-center gap-2">
                <Flame size={15} className="text-[#C65B32]" />
                <div>
                  <div className="text-xs font-bold text-[#3B2F2A]">不吃辣</div>
                  <div className="text-[10.5px] text-[#8C7C72]">
                    自动避开辣味推荐，冲突时先询问你
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.noSpicy}
                aria-label="长期限制不吃辣"
                onClick={() => onSavePrefs({ noSpicy: !prefs.noSpicy })}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  prefs.noSpicy ? 'bg-[#E47D55]' : 'bg-[#D9CEC0]'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    prefs.noSpicy ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Avoid ingredients */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#5A4B43]">忌口配料</div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...AVOID_INGREDIENT_PRESETS, ...prefs.avoidIngredients])).map(
                  (ing) => {
                    const active = prefs.avoidIngredients.includes(ing);
                    return (
                      <button
                        key={ing}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleAvoidIngredient(ing)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {active ? '✕ 不加' : '+ '}
                        {ing}
                      </button>
                    );
                  }
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={10}
                  value={customAvoid}
                  onChange={(e) => setCustomAvoid(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomAvoid();
                    }
                  }}
                  placeholder="自定义忌口（如：猪肝、折耳根）"
                  className="flex-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
                <button
                  type="button"
                  onClick={handleAddCustomAvoid}
                  className="shrink-0 rounded-xl bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1.5 text-xs font-bold text-[#C65B32]"
                >
                  添加
                </button>
              </div>
            </div>

            {/* Excluded shops */}
            <div className="space-y-2 pt-1 border-t border-dashed border-[#EAE0D2]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#5A4B43]">
                  避开指定分店 / 品牌（{prefs.excludedShops.length}）
                </span>
                {allShops.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShopPickerOpen((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#C65B32]"
                  >
                    <Plus size={12} />
                    从吃过的店添加
                  </button>
                )}
              </div>

              {shopPickerOpen && (
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2 space-y-1.5 max-h-40 overflow-y-auto">
                  {allShops.slice(0, 12).map((shop) => (
                    <div
                      key={shop.shopKey}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#FFFDF9] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-semibold text-[#3B2F2A]">{shop.shopName}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleExcludeShop(shop, 'branch')}
                          className="rounded-full bg-[#FAEEF0] border border-[#EFCFD4] px-2 py-0.5 text-[10px] font-bold text-[#B45664]"
                        >
                          仅此分店
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExcludeShop(shop, 'brand')}
                          className="rounded-full bg-[#FAF6F0] border border-[#DFD2C0] px-2 py-0.5 text-[10px] font-semibold text-[#6B5B53]"
                        >
                          整品牌
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {prefs.excludedShops.length === 0 ? (
                <p className="text-[11px] text-[#9A8B81]">
                  暂无手动避开门店；加入后换一批、扩大范围及备用推荐均不会补回。
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {prefs.excludedShops.map((rule) => (
                    <span
                      key={rule.id}
                      className="inline-flex items-center gap-1 rounded-full bg-[#FAEEF0] border border-[#EFCFD4] px-2.5 py-1 text-[11px] font-semibold text-[#B45664]"
                    >
                      <Ban size={11} />
                      <span>
                        {rule.shopName}（{rule.scope === 'brand' ? '品牌' : '分店'}）
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExcludedShop(rule.id)}
                        aria-label={`撤销避开 ${rule.shopName}`}
                        className="ml-0.5 hover:text-[#3B2F2A]"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Section 2: Daily Preferences (each switchable between Must / Prefer) */}
          <section className="paper-card rounded-[22px] p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              <ShieldCheck size={16} className="text-[#4E7552]" />
              <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                日常偏好（可设为必须或优先）
              </h3>
            </div>

            {/* Budget */}
            <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-[#3B2F2A]">
                  <Wallet size={13} className="text-[#E47D55]" />
                  人均预算上限
                </span>
                <button
                  type="button"
                  disabled={!prefs.maxBudget}
                  onClick={() => onSavePrefs({ maxBudgetHard: !prefs.maxBudgetHard })}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold border disabled:opacity-40 ${
                    prefs.maxBudgetHard
                      ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
                      : 'bg-[#FFFDF9] border-[#DFD2C0] text-[#7D6D63]'
                  }`}
                >
                  {prefs.maxBudgetHard ? '必须满足' : '优先考虑'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[undefined, 25, 35, 50, 80].map((v) => {
                  const active = prefs.maxBudget === v;
                  return (
                    <button
                      key={String(v)}
                      type="button"
                      onClick={() => onSavePrefs({ maxBudget: v })}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                        active
                          ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                          : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
                      }`}
                    >
                      {v ? `≤ ¥${v}` : '不限'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Max walk min */}
            <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-[#3B2F2A]">
                  <Footprints size={13} className="text-[#4E7552]" />
                  最长步行耗时
                </span>
                <button
                  type="button"
                  disabled={!prefs.maxWalkMin}
                  onClick={() => onSavePrefs({ maxWalkMinHard: !prefs.maxWalkMinHard })}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold border disabled:opacity-40 ${
                    prefs.maxWalkMinHard
                      ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
                      : 'bg-[#FFFDF9] border-[#DFD2C0] text-[#7D6D63]'
                  }`}
                >
                  {prefs.maxWalkMinHard ? '必须满足' : '优先考虑'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[undefined, 10, 15, 20].map((v) => {
                  const active = prefs.maxWalkMin === v;
                  return (
                    <button
                      key={String(v)}
                      type="button"
                      onClick={() => onSavePrefs({ maxWalkMin: v })}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                        active
                          ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                          : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
                      }`}
                    >
                      {v ? `≤ ${v} 分钟` : '不限'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Broth / Firmness / Explore */}
            <div className="grid grid-cols-1 gap-2 text-xs">
              <PrefChoiceRow
                label="汤底浓淡"
                options={[
                  ['any', '都行'],
                  ['light', '清汤'],
                  ['rich', '浓汤'],
                ]}
                value={prefs.brothStyle}
                hard={prefs.brothStyleHard}
                onSelect={(v) => onSavePrefs({ brothStyle: v as UserTastePreferences['brothStyle'] })}
                onToggleHard={() => onSavePrefs({ brothStyleHard: !prefs.brothStyleHard })}
              />
              <PrefChoiceRow
                label="面条软硬"
                options={[
                  ['any', '都行'],
                  ['firm', '偏硬'],
                  ['balanced', '适中'],
                  ['soft', '偏软'],
                ]}
                value={prefs.noodleFirmness}
                hard={prefs.noodleFirmnessHard}
                onSelect={(v) =>
                  onSavePrefs({ noodleFirmness: v as UserTastePreferences['noodleFirmness'] })
                }
                onToggleHard={() => onSavePrefs({ noodleFirmnessHard: !prefs.noodleFirmnessHard })}
              />
              <PrefChoiceRow
                label="探店倾向"
                options={[
                  ['any', '随缘'],
                  ['new', '爱尝鲜'],
                  ['revisit', '爱复吃'],
                ]}
                value={prefs.exploreMode}
                hard={prefs.exploreModeHard}
                onSelect={(v) => onSavePrefs({ exploreMode: v as UserTastePreferences['exploreMode'] })}
                onToggleHard={() => onSavePrefs({ exploreModeHard: !prefs.exploreModeHard })}
              />
            </div>
          </section>

          {/* Maintenance: Clear Inferences vs Reset Long-Term Preferences */}
          <section className="paper-card rounded-[22px] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#5A4B43]">重置与隐私清理（均不修改手账本身）</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearInferencesOnly}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] py-2 px-3 text-xs font-semibold text-[#5A4B43]"
              >
                <RotateCcw size={13} />
                清除推断缓存
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetPrefs((v) => !v)}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#FAEEF0] border border-[#EFCFD4] py-2 px-3 text-xs font-semibold text-[#B45664]"
              >
                <Trash2 size={13} />
                重置长期偏好
              </button>
            </div>
            {confirmResetPrefs && (
              <div className="rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] p-2.5 space-y-2 text-[11px] text-[#8A5A12]">
                <p>确认清空所有长期忌口、避开门店与预算/步行偏好？你的历史吃面手账不会被改动。</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetLongTermPrefs}
                    className="rounded-full bg-[#B45664] px-3 py-1 text-[11px] font-bold text-white"
                  >
                    确认重置偏好
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetPrefs(false)}
                    className="rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-3 py-1 text-[11px] text-[#6B5B53]"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

const PrefChoiceRow: React.FC<{
  label: string;
  options: Array<[string, string]>;
  value: string;
  hard: boolean;
  onSelect: (v: string) => void;
  onToggleHard: () => void;
}> = ({ label, options, value, hard, onSelect, onToggleHard }) => (
  <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 space-y-1.5">
    <div className="flex items-center justify-between">
      <span className="font-bold text-[#3B2F2A]">{label}</span>
      <button
        type="button"
        disabled={value === 'any'}
        onClick={onToggleHard}
        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border disabled:opacity-35 ${
          hard
            ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
            : 'bg-[#FFFDF9] border-[#DFD2C0] text-[#7D6D63]'
        }`}
      >
        {hard ? '必须满足' : '优先考虑'}
      </button>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {options.map(([id, text]) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
              active
                ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
            }`}
          >
            {text}
          </button>
        );
      })}
    </div>
  </div>
);
