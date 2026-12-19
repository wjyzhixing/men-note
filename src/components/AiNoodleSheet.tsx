import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  LocateFixed,
  MapPin,
  RefreshCw,
  Send,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import type {
  AiConstraint,
  AiRelaxSuggestion,
  NearbyPlace,
  NoodleEntry,
  ResolvedLocation,
  UserTastePreferences,
  WishDraftPrefill,
  WishItem,
} from '../types/noodle';
import { DEFAULT_USER_TASTE_PREFS } from '../db/database';
import {
  buildAiPayloadWithPreferences,
  buildPreferenceConstraints,
  detectPreferenceConflicts,
  type PreferenceConflict,
} from '../utils/tasteProfile';
import { apiRegeoLocation } from '../services/api';
import {
  buildLocalTasteSummary,
  getLocalHmTime,
  loadCachedAiSession,
  saveCachedAiSession,
  streamAiNoodleRecommend,
  toAiLocation,
  type AiOpenStatus,
  type AiRecommendationPick,
  type AiRecommendResult,
  type AiSearchPlan,
  type AiStageEvent,
} from '../services/ai';
import {
  copyToClipboard,
  formatDistance,
  getCurrentGpsPosition,
  loadCachedNearbyState,
} from '../utils/location';
import { BowlScoreIcon } from './icons/NoodleIcons';

interface AiNoodleSheetProps {
  open: boolean;
  token?: string;
  initialLocation?: ResolvedLocation | null;
  entries: NoodleEntry[];
  wishes: WishItem[];
  tastePrefs?: UserTastePreferences;
  onSaveTastePrefs?: (patch: Partial<UserTastePreferences>) => Promise<void> | void;
  onOpenTasteProfile?: () => void;
  onClose: () => void;
  onSelectPlace: (place: NearbyPlace) => void;
  onRatePlace: (place: NearbyPlace) => void;
  onOpenWishEditor: (prefill: WishDraftPrefill) => void;
  onShowToast: (msg: string) => void;
}

const MOOD_PROMPTS: Array<{ label: string; prompt: string }> = [
  { label: '🌧️ 下雨想喝热汤', prompt: '降温有点冷，想喝一碗热乎乎的浓汤面暖暖身子' },
  { label: '🌙 深夜一人食', prompt: '现在好饿，找一家现在还开着、适合一个人安安静静吃的面馆' },
  { label: '🌶️ 微辣重口解馋', prompt: '想吃点微辣麻香、重口解馋的面条，越过瘾越好' },
  { label: '🥗 清爽不油腻', prompt: '今天想吃清淡清爽、不油腻的汤面或乌冬，走路别太远' },
  { label: '💸 50元内高分', prompt: '人均50元以内，评分高一点的附近宝藏面馆推荐几家' },
  { label: '🎲 随便帮我决定', prompt: '选择困难症犯了，结合我平时爱吃的口味和现在的时间随便帮我决定一碗吧' },
];

const STAGE_ORDER: Array<{ key: AiStageEvent['step']; short: string }> = [
  { key: 'planning', short: '懂你口味' },
  { key: 'searching', short: '搜店核口碑' },
  { key: 'ranking', short: '精选好馆' },
];

const QUICK_CONSTRAINTS: AiConstraint[] = [
  {
    id: 'c-no-spicy',
    kind: 'no_spicy',
    label: '不吃辣',
    hard: true,
    source: 'user_edit',
  },
  {
    id: 'c-open-at',
    kind: 'open_at',
    label: '现在营业',
    hard: true,
    source: 'user_edit',
  },
  {
    id: 'c-max-price',
    kind: 'max_price',
    value: 35,
    label: '人均 ≤ ¥35',
    hard: true,
    source: 'user_edit',
  },
  {
    id: 'c-max-walk',
    kind: 'max_walk_min',
    value: 12,
    label: '步行 ≤ 12 分钟',
    hard: true,
    source: 'user_edit',
  },
  {
    id: 'c-prefer-solo',
    kind: 'prefer_solo',
    label: '适合一人食',
    hard: false,
    source: 'user_edit',
  },
];

function renderOpenStatusPill(status: AiOpenStatus) {
  if (status === 'open') {
    return (
      <span className="rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10px] font-semibold text-[#4E7552]">
        营业中
      </span>
    );
  }
  if (status === 'closing_soon') {
    return (
      <span className="rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-2 py-0.5 text-[10px] font-semibold text-[#9E6E16]">
        即将打烊
      </span>
    );
  }
  if (status === 'midday_break') {
    return (
      <span className="rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-2 py-0.5 text-[10px] font-semibold text-[#9E6E16]">
        午休中
      </span>
    );
  }
  if (status === 'closed') {
    return (
      <span className="rounded-full bg-[#F3ECE6] border border-[#DFD2C0] px-2 py-0.5 text-[10px] font-medium text-[#8C7C72]">
        此时可能已打烊
      </span>
    );
  }
  return null;
}

export const AiNoodleSheet: React.FC<AiNoodleSheetProps> = ({
  open,
  token,
  initialLocation,
  entries,
  wishes,
  tastePrefs,
  onSaveTastePrefs,
  onOpenTasteProfile,
  onClose,
  onSelectPlace,
  onRatePlace,
  onOpenWishEditor,
  onShowToast,
}) => {
  const effectivePrefs = tastePrefs ?? DEFAULT_USER_TASTE_PREFS;
  const cachedAiRef = useRef(loadCachedAiSession());
  const cachedAi = cachedAiRef.current;

  const [location, setLocation] = useState<ResolvedLocation | null>(
    () => initialLocation ?? loadCachedNearbyState<NearbyPlace, ResolvedLocation>()?.location ?? null
  );
  const [locating, setLocating] = useState(false);

  const [queryInput, setQueryInput] = useState(cachedAi?.query ?? '');
  const [running, setRunning] = useState(false);
  const [currentStage, setCurrentStage] = useState<AiStageEvent | null>(null);
  const [livePlan, setLivePlan] = useState<AiSearchPlan | null>(null);
  const [result, setResult] = useState<AiRecommendResult | null>(cachedAi?.result ?? null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSubmittedQuery, setLastSubmittedQuery] = useState(cachedAi?.query ?? '');
  const [shownPoiIds, setShownPoiIds] = useState<string[]>(cachedAi?.shownPoiIds ?? []);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeConstraints, setActiveConstraints] = useState<AiConstraint[]>(
    cachedAi?.result?.constraints ?? []
  );
  const [showPendingGroup, setShowPendingGroup] = useState(false);
  const [bypassHistoryThisTurn, setBypassHistoryThisTurn] = useState(false);
  const [pendingConflict, setPendingConflict] = useState<{
    query: string;
    conflicts: PreferenceConflict[];
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);

  const tastePack = useMemo(() => buildLocalTasteSummary(entries, wishes), [entries, wishes]);
  const longTermConstraints = useMemo(
    () => buildPreferenceConstraints(effectivePrefs),
    [effectivePrefs]
  );
  const isHistoryDisabled = !effectivePrefs.personalizationEnabled || bypassHistoryThisTurn;

  const wishPoiSet = useMemo(() => {
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const w of wishes) {
      if (!w.visited) {
        if (w.poiId) ids.add(w.poiId);
        names.add(w.shopName.trim());
      }
    }
    return { ids, names };
  }, [wishes]);

  useEffect(() => {
    if (initialLocation) {
      setLocation(initialLocation);
    }
  }, [initialLocation]);

  const detectSheetLocation = useCallback(async (preferGps = true) => {
    setLocating(true);
    try {
      if (preferGps) {
        try {
          const gps = await getCurrentGpsPosition(7000);
          const resolved = await apiRegeoLocation({
            lat: gps.lat,
            lng: gps.lng,
            coordType: 'wgs84',
          });
          setLocation({ ...resolved, source: 'gps' });
          return;
        } catch {
          // fallback to IP location
        }
      }
      const ipLoc = await apiRegeoLocation();
      setLocation({ ...ipLoc, source: 'ip' });
    } catch {
      // Keep error gentle until user tries running
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (open && !location && !locating) {
      detectSheetLocation(true);
    }
  }, [open, location, locating, detectSheetLocation]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setRunning(false);
    }
  }, [open]);

  const runRecommend = useCallback(
    async (
      promptText: string,
      opts?: {
        excludeIds?: string[];
        isFollowUp?: boolean;
        constraintsOverride?: AiConstraint[];
        skipConflictCheck?: boolean;
        relaxedConflictKinds?: Array<'no_spicy' | 'avoid_ingredient'>;
      }
    ) => {
      const clean = promptText.trim();
      if (!clean) {
        setErrorMsg('先告诉我你现在想吃什么口味、预算或心情吧～');
        return;
      }

      if (!opts?.skipConflictCheck) {
        const conflicts = detectPreferenceConflicts(clean, effectivePrefs);
        if (conflicts.length > 0) {
          setPendingConflict({ query: clean, conflicts });
          setErrorMsg(null);
          return;
        }
      }
      setPendingConflict(null);

      let activeLoc = location;
      if (!activeLoc) {
        setLocating(true);
        try {
          const ipLoc = await apiRegeoLocation();
          activeLoc = { ...ipLoc, source: 'ip' };
          setLocation(activeLoc);
        } catch {
          setErrorMsg('还没拿到当前位置，请点上方「重新定位」或去「附近」选个商圈');
          setLocating(false);
          return;
        } finally {
          setLocating(false);
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setRunning(true);
      setErrorMsg(null);
      setLivePlan(null);
      setResult(null);
      setShowPendingGroup(false);
      setCurrentStage({ step: 'planning', label: '正在解析你的必选条件与当下心情…' });
      setLastSubmittedQuery(clean);

      const prefPayload = buildAiPayloadWithPreferences({
        entries,
        wishes,
        prefs: effectivePrefs,
        explicitConstraints: opts?.constraintsOverride ?? [],
        bypassHistoryThisTurn,
        relaxedConflictKinds: opts?.relaxedConflictKinds,
      });
      const mergedExcludePoiIds = Array.from(
        new Set([...(opts?.excludeIds ?? []), ...prefPayload.excludePoiIds])
      );

      try {
        const res = await streamAiNoodleRecommend(
          {
            query: clean,
            location: toAiLocation(activeLoc),
            localTime: getLocalHmTime(),
            excludePoiIds: mergedExcludePoiIds.length > 0 ? mergedExcludePoiIds : undefined,
            constraints: prefPayload.constraints.length > 0 ? prefPayload.constraints : undefined,
            tasteSummary: prefPayload.tasteSummary,
            disablePersonalization: prefPayload.disablePersonalization,
            previousContext:
              opts?.isFollowUp && result
                ? {
                    lastQuery: lastSubmittedQuery,
                    lastKeywords: result.plan.searchKeywords,
                    lastMaxPrice: result.plan.maxPrice,
                  }
                : undefined,
          },
          token,
          {
            onStage: (st) => setCurrentStage(st),
            onPlan: (plan) => setLivePlan(plan),
            onResult: (finalRes) => {
              setResult(finalRes);
              setActiveConstraints(finalRes.constraints ?? []);
              setCurrentStage(null);
              const ids = [
                ...finalRes.picks.map((p) => p.poiId),
                ...(finalRes.pendingPicks ?? []).map((p) => p.poiId),
              ];
              setShownPoiIds((prev) => {
                const nextIds = opts?.excludeIds ? Array.from(new Set([...prev, ...ids])) : ids;
                saveCachedAiSession({ query: clean, result: finalRes, shownPoiIds: nextIds });
                return nextIds;
              });
            },
            onError: (msg) => setErrorMsg(msg),
          },
          controller.signal
        );

        if (!res && !controller.signal.aborted) {
          setErrorMsg((prev) => prev || '暂时没有收到推荐结果，请再试一次哦');
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'AI 选面暂时开小差了，请稍后重试');
        }
      } finally {
        if (abortRef.current === controller) {
          setRunning(false);
          setCurrentStage(null);
        }
      }
    },
    [location, entries, wishes, effectivePrefs, bypassHistoryThisTurn, result, lastSubmittedQuery, token]
  );

  const handleSaveConstraintAsLongTerm = async (c: AiConstraint) => {
    if (!onSaveTastePrefs) return;
    if (c.kind === 'no_spicy') {
      await onSaveTastePrefs({ noSpicy: true });
      onShowToast('已保存「不吃辣」为长期显式限制');
    } else if (c.kind === 'max_price' && typeof c.value === 'number') {
      await onSaveTastePrefs({ maxBudget: c.value, maxBudgetHard: c.hard });
      onShowToast(`已保存「人均 ≤ ¥${c.value}」为长期预算偏好`);
    } else if (c.kind === 'max_walk_min' && typeof c.value === 'number') {
      await onSaveTastePrefs({ maxWalkMin: c.value, maxWalkMinHard: c.hard });
      onShowToast(`已保存「步行 ≤ ${c.value} 分钟」为长期偏好`);
    } else if (c.kind === 'avoid_ingredient' && typeof c.value === 'string') {
      const next = Array.from(new Set([...(effectivePrefs.avoidIngredients ?? []), c.value]));
      await onSaveTastePrefs({ avoidIngredients: next });
      onShowToast(`已保存「不加${c.value}」为长期忌口`);
    }
  };

  // R7: Editable structured constraint helpers (cancels stale request & re-queries cleanly)
  const applyConstraintEdit = (nextList: AiConstraint[]) => {
    setActiveConstraints(nextList);
    const q = (lastSubmittedQuery || queryInput).trim();
    if (q) {
      void runRecommend(q, { constraintsOverride: nextList });
    }
  };

  const toggleQuickConstraint = (preset: AiConstraint) => {
    const exists = activeConstraints.some((c) => c.kind === preset.kind);
    const nextList = exists
      ? activeConstraints.filter((c) => c.kind !== preset.kind)
      : [
          ...activeConstraints.filter(
            (c) =>
              c.kind !== preset.kind &&
              !(preset.kind === 'no_spicy' && c.kind === 'prefer_spicy')
          ),
          preset,
        ];
    applyConstraintEdit(nextList);
  };

  const handleRelaxAction = (s: AiRelaxSuggestion) => {
    if (s.action === 'show_pending') {
      setShowPendingGroup(true);
      return;
    }
    const baseQuery = (lastSubmittedQuery || queryInput).trim() || '附近面馆';
    if (s.action === 'raise_budget' && typeof s.value === 'number') {
      const next = activeConstraints.map((c) =>
        c.kind === 'max_price'
          ? { ...c, value: s.value!, label: `人均 ≤ ¥${s.value}`, source: 'user_edit' as const }
          : c
      );
      applyConstraintEdit(next);
      return;
    }
    if (s.action === 'widen_radius' && typeof s.value === 'number') {
      const next = activeConstraints.filter(
        (c) => c.kind !== 'max_walk_min' && c.kind !== 'max_distance'
      );
      setActiveConstraints(next);
      void runRecommend(`${baseQuery}（范围可放宽到${Math.round(s.value / 1000)}公里）`, {
        constraintsOverride: next.length > 0 ? next : undefined,
      });
      return;
    }
    if (s.action === 'switch_all') {
      void runRecommend(`${baseQuery}（不限面馆，周边美食也可以）`, {
        constraintsOverride: activeConstraints.length > 0 ? activeConstraints : undefined,
      });
    }
  };

  const handleCopyInvite = async (place: NearbyPlace) => {
    const text = `${place.title}｜${place.address || place.district || ''}`;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(place.id);
      window.setTimeout(() => setCopiedId(null), 1600);
      onShowToast('已复制「店名 + 地址」，快发给饭搭子吧！');
    } else {
      onShowToast('复制失败，请手动复制哦');
    }
  };

  const handleAddWish = (pick: AiRecommendationPick) => {
    const place = pick.place;
    onOpenWishEditor({
      shopName: place.title,
      recommendedNoodle: pick.suggestedDish,
      recommendReason: pick.reason,
      source: 'AI 选面推荐',
      city: place.city,
      area: place.district || place.amap?.businessArea,
      poiId: place.id,
      address: place.address,
      tel: place.tel,
      lat: place.location.lat,
      lng: place.location.lng,
      refCost: place.amap?.cost ?? place.baidu?.cost ?? undefined,
      refOpenTime: place.amap?.openTimeWeek || place.amap?.openTime || place.baidu?.openTime,
      infoUpdatedAt: Date.now(),
    });
  };

  if (!open) return null;

  const activeStageIdx = currentStage
    ? STAGE_ORDER.findIndex((s) => s.key === currentStage.step)
    : result
      ? STAGE_ORDER.length
      : -1;

  const displayPlan = result?.plan ?? livePlan;

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="AI 选面小助手"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[92dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between px-4 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center shrink-0">
              <Sparkles size={16} className="text-[#E47D55]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] leading-tight">
                AI 选面小助手
              </h2>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                听懂你的胃口 · 实时核验附近真店口碑
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭AI选面"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        {/* Scrollable Body */}
        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-3.5 safe-bottom"
        >
          {/* Context Ribbon: Location + Taste Preferences Controls (v4.0 F6) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 text-[#6B5B53]">
                <MapPin size={13} className="text-[#E47D55] shrink-0" />
                <span className="truncate font-medium">
                  {locating
                    ? '正在获取当前位置…'
                    : location
                      ? `${location.landmark || location.district || location.city} 附近`
                      : '未定位'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => detectSheetLocation(true)}
                disabled={locating}
                className="shrink-0 inline-flex items-center gap-1 text-[#C65B32] font-semibold"
              >
                <LocateFixed size={11} className={locating ? 'animate-spin' : ''} />
                <span>重新定位</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                {effectivePrefs.personalizationEnabled ? (
                  <button
                    type="button"
                    onClick={() => setBypassHistoryThisTurn((v) => !v)}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                      bypassHistoryThisTurn
                        ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                        : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                    }`}
                  >
                    {bypassHistoryThisTurn ? '✓ 本次不用历史偏好' : '本次不用历史偏好'}
                  </button>
                ) : (
                  <span className="rounded-full bg-[#F4EFE7] border border-[#DFD2C0] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#7A6B60] whitespace-nowrap shrink-0">
                    历史个性化已关闭
                  </span>
                )}
                {longTermConstraints.length > 0 && (
                  <span className="text-[10.5px] text-[#8C7C72] truncate">
                    生效限制 {longTermConstraints.length} 项
                  </span>
                )}
              </div>
              {onOpenTasteProfile && (
                <button
                  type="button"
                  onClick={onOpenTasteProfile}
                  className="shrink-0 text-[11px] font-bold text-[#C65B32] whitespace-nowrap"
                >
                  口味与忌口 ›
                </button>
              )}
            </div>
          </div>

          {/* Prompt Input Card */}
          <section className="paper-card rounded-[22px] p-3.5 space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runRecommend(queryInput);
              }}
              className="space-y-2.5"
            >
              <textarea
                rows={2}
                maxLength={200}
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="说说现在的心情、想吃的口味或预算吧～例如：加班有点冷，想吃微辣热汤面，50以内一个人去"
                className="w-full resize-none rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5 text-[14.5px] leading-relaxed text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />

              {/* Quick Mood Pills */}
              <div className="flex flex-wrap gap-1.5">
                {MOOD_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={running}
                    onClick={() => {
                      setQueryInput(item.prompt);
                      runRecommend(item.prompt);
                    }}
                    className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#6B5B53] hover:border-[#E47D55] active:scale-95 transition-all disabled:opacity-50"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

                {/* R7: Quick Constraint Toggles */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  <span className="shrink-0 inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#8C7C72]">
                    <SlidersHorizontal size={11} />
                    筛条件:
                  </span>
                  {QUICK_CONSTRAINTS.map((preset) => {
                    const active = activeConstraints.some((c) => c.kind === preset.kind);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => toggleQuickConstraint(preset)}
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold border transition-colors ${
                          active
                            ? preset.hard
                              ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                              : 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FFFDF9] text-[#7D6D63] border-[#EAE0D2]'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[10.5px] text-[#8C7C72] truncate">
                  {isHistoryDisabled
                    ? `不参考历史偏好${longTermConstraints.length > 0 ? ` · 保留 ${longTermConstraints.length} 项显式限制` : ' · 仅按本轮条件与口碑筛选'}`
                    : tastePack.realEntryCount > 0 || tastePack.wishCount > 0
                      ? `已参考 ${tastePack.realEntryCount} 篇手账${tastePack.blacklistCount > 0 ? ` · 自动避雷 ${tastePack.blacklistCount} 家` : ''}${tastePack.wishCount > 0 ? ` · ${tastePack.wishCount} 家想吃` : ''}`
                      : '会按高德口碑、距离与营业时间帮你筛选'}
                </span>

                <button
                  type="submit"
                  disabled={running || !queryInput.trim()}
                  className="shrink-0 rounded-full bg-[#E47D55] px-4 py-2 text-xs font-bold text-[#FFFDF9] shadow-[0_4px_12px_rgba(228,125,85,0.34)] inline-flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-50"
                >
                  {running ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <Send size={13} />
                  )}
                  <span>{running ? '挑选中…' : '帮我选一碗'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* F6 Conflict Inquiry Banner (AC22: ask user, never silently override restrictions) */}
          {pendingConflict && (
            <section className="rounded-2xl bg-[#FFF8EB] border border-[#EED09A] p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle size={15} className="text-[#B57214] shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-[#7D4F0F]">
                    本次需求与长期显式限制存在冲突
                  </div>
                  {pendingConflict.conflicts.map((cf) => (
                    <p key={`${cf.kind}-${cf.value ?? ''}`} className="text-[11.5px] leading-relaxed text-[#7A5928]">
                      {cf.message}
                    </p>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const q = pendingConflict.query;
                    setPendingConflict(null);
                    void runRecommend(q, { skipConflictCheck: true });
                  }}
                  className="rounded-full bg-[#3B2F2A] text-[#FFFDF9] px-3 py-1.5 text-[11px] font-bold active:scale-95"
                >
                  保留限制
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const q = pendingConflict.query;
                    const kinds = Array.from(new Set(pendingConflict.conflicts.map((c) => c.kind)));
                    setPendingConflict(null);
                    void runRecommend(q, { skipConflictCheck: true, relaxedConflictKinds: kinds });
                  }}
                  className="rounded-full bg-[#FFFDF9] border border-[#E0C291] text-[#8A5A12] px-3 py-1.5 text-[11px] font-bold active:scale-95"
                >
                  仅这次放宽（不改长期设置）
                </button>
              </div>
            </section>
          )}

          {/* Workflow Stage Progress Bar */}
          {(running || currentStage) && (
            <section className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {STAGE_ORDER.map((step, idx) => {
                  const done = activeStageIdx > idx;
                  const active = activeStageIdx === idx;
                  return (
                    <div
                      key={step.key}
                      className={`rounded-xl px-2 py-1.5 text-center text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors ${
                        done
                          ? 'bg-[#EEF4EE] border-[#CBE0CD] text-[#4E7552]'
                          : active
                            ? 'bg-[#FDF0E9] border-[#F4C8B3] text-[#C65B32]'
                            : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#A8988C]'
                      }`}
                    >
                      {done ? (
                        <Check size={11} />
                      ) : active ? (
                        <RefreshCw size={10} className="animate-spin" />
                      ) : (
                        <span className="text-[10px]">{idx + 1}</span>
                      )}
                      <span>{step.short}</span>
                    </div>
                  );
                })}
              </div>
              {currentStage && (
                <p className="text-[11.5px] text-[#6B5B53] text-center">{currentStage.label}</p>
              )}
            </section>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#A94A58]">
              {errorMsg}
            </div>
          )}

          {/* Stage 1 Immediate Reveal: Empathy Opening & Noodle Suggestions */}
          {displayPlan && (
            <section className="animate-fade-up paper-card rounded-[22px] p-3.5 space-y-2.5 bg-[#FFFDF9]">
              <div className="flex items-start gap-2">
                <div className="w-7 h-7 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles size={13} className="text-[#E47D55]" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[13px] leading-relaxed text-[#3B2F2A] font-medium">
                    {displayPlan.empathyOpening}
                  </p>
                  {result?.weather && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF5F7] border border-[#C6DEE6] px-2.5 py-0.5 text-[10.5px] font-medium text-[#2E6B84]">
                      🌤️ {result.weather.city} · {result.weather.weather} {result.weather.temperature}°C
                    </span>
                  )}
                </div>
              </div>

              {displayPlan.noodleConcepts.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[10.5px] font-semibold text-[#8C7C72]">
                    这顿建议优先吃这些面：
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {displayPlan.noodleConcepts.map((c) => (
                      <div
                        key={c.name}
                        className="rounded-xl bg-[#FDF7F2] border border-[#F4D8C7] px-2.5 py-1.5"
                      >
                        <span className="font-serif-jp text-[12.5px] font-bold text-[#C65B32]">
                          🍜 {c.name}
                        </span>
                        <span className="ml-1.5 text-[10.5px] text-[#7D6D63]">{c.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* R7: Editable Parsed Constraints Bar */}
          {activeConstraints.length > 0 && (
            <section className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] text-[#8C7C72]">
                <span className="font-semibold text-[#5A4B43]">
                  当前严格生效条件（点 × 可移除重搜）
                </span>
                <span>深色=必选 · 浅绿=优先</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeConstraints.map((c) => {
                  const canSaveLongTerm =
                    Boolean(onSaveTastePrefs) &&
                    c.source !== 'preference' &&
                    ((c.kind === 'no_spicy' && !effectivePrefs.noSpicy) ||
                      (c.kind === 'max_price' && typeof c.value === 'number' && effectivePrefs.maxBudget !== c.value) ||
                      (c.kind === 'max_walk_min' && typeof c.value === 'number' && effectivePrefs.maxWalkMin !== c.value) ||
                      (c.kind === 'avoid_ingredient' &&
                        typeof c.value === 'string' &&
                        !effectivePrefs.avoidIngredients.includes(c.value)));
                  return (
                    <span
                      key={c.id}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                        c.hard
                          ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                          : 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                      }`}
                    >
                      <span>
                        {c.hard ? '必须 · ' : '优先 · '}
                        {c.label}
                      </span>
                      {canSaveLongTerm && (
                        <button
                          type="button"
                          onClick={() => void handleSaveConstraintAsLongTerm(c)}
                          className="underline opacity-90 hover:opacity-100 text-[10px] ml-0.5"
                        >
                          设为长期
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          applyConstraintEdit(activeConstraints.filter((item) => item.id !== c.id))
                        }
                        aria-label={`移除条件 ${c.label}`}
                        className="opacity-75 hover:opacity-100"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            </section>
          )}

          {/* Stage 4 Verified Real Nearby Recommendations */}
          {result && (() => {
            const pendingPicks = result.pendingPicks ?? [];
            const relaxSuggestions = result.relaxSuggestions ?? [];
            const renderPickCard = (
              pick: AiRecommendationPick,
              idx: number,
              isPendingCard = false
            ) => {
              const { place } = pick;
              const thumb = place.amap?.photos?.[0];
              const isCopied = copiedId === place.id;
              const inWish =
                pick.inWishList ||
                wishPoiSet.ids.has(place.id) ||
                wishPoiSet.names.has(place.title.trim());

              return (
                <article
                  key={pick.poiId}
                  style={{ animationDelay: `${idx * 55}ms` }}
                  className={`animate-fade-up paper-card rounded-[22px] p-3.5 space-y-2.5 ${
                    isPendingCard ? 'border-dashed border-[#DFC7A0] bg-[#FFFDF9]/90' : ''
                  }`}
                >
                  {/* Top Badge Row (R7: honest evidence badge instead of fake 95% match) */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                          isPendingCard
                            ? 'bg-[#FFF8EB] border-[#F0D6A8] text-[#9A6315]'
                            : 'bg-[#FDF0E9] border-[#F4C8B3] text-[#C65B32]'
                        }`}
                      >
                        #{idx + 1} {pick.badge}
                      </span>
                      {renderOpenStatusPill(pick.openStatus)}
                      {inWish && (
                        <span className="rounded-full bg-[#FAEEF0] border border-[#EFCFD4] px-2 py-0.5 text-[10px] font-semibold text-[#B45664]">
                          想吃清单里
                        </span>
                      )}
                    </div>
                    {isPendingCard ? (
                      <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#9A6315] shrink-0">
                        <AlertTriangle size={11} />
                        {pick.pendingCount ? `${pick.pendingCount}项待确认` : '部分待核实'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#4E7552] shrink-0">
                        <CheckCircle2 size={11} />
                        {pick.matchedCount && pick.matchedCount > 0
                          ? `已核实 ${pick.matchedCount} 项`
                          : '口碑精选'}
                      </span>
                    )}
                  </div>

                  {/* Evidence tags & missing checks */}
                  {((pick.evidenceTags?.length ?? 0) > 0 || (pick.missingChecks?.length ?? 0) > 0) && (
                    <div className="flex flex-wrap gap-1">
                      {(pick.evidenceTags ?? []).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-[#EEF4EE] border border-[#CBE0CD] px-1.5 py-0.5 text-[10px] font-medium text-[#3B5F40]"
                        >
                          ✓ {tag}
                        </span>
                      ))}
                      {(pick.missingChecks ?? []).map((miss) => (
                        <span
                          key={miss}
                          className="rounded-md bg-[#FFF8EB] border border-[#F0D6A8] px-1.5 py-0.5 text-[10px] font-medium text-[#8A5A12]"
                        >
                          ? {miss}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Shop Main Info (clickable -> PlaceDetailSheet) */}
                  <button
                    type="button"
                    onClick={() => onSelectPlace(place)}
                    className="w-full text-left block active:opacity-85"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] leading-snug">
                            {place.title}
                          </h3>
                          <span className="shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B5B53] font-mono-receipt">
                            {pick.verifiedWalkMin
                              ? `实测步行 ${pick.verifiedWalkMin}分`
                              : formatDistance(place.distance)}
                          </span>
                        </div>

                        <div className="mt-1 flex items-center gap-1 text-[11px] text-[#8C7C72]">
                          <MapPin size={11} className="text-[#E47D55] shrink-0" />
                          <span className="truncate">{place.address || place.district}</span>
                        </div>

                        {/* Ratings Strip */}
                        <div className="mt-1.5 flex items-center flex-wrap gap-1.5">
                          {place.amap?.rating && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7E0] border border-[#F0D68A] px-2 py-0.5 text-[10.5px] font-bold text-[#9E6E16]">
                              <Star size={10} className="fill-[#E2AC44] text-[#E2AC44]" />
                              高德 {place.amap.rating.toFixed(1)}
                            </span>
                          )}
                          {place.baidu?.rating && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F1F6FC] border border-[#C9DDF2] px-2 py-0.5 text-[10.5px] font-bold text-[#2F6396]">
                              百度 {place.baidu.rating.toFixed(1)}
                              {place.baidu.commentNum ? `(${place.baidu.commentNum}评)` : ''}
                            </span>
                          )}
                          {(place.amap?.cost ?? place.baidu?.cost) && (
                            <span className="rounded-full bg-[#F4F0E8] border border-[#E4D9C8] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B5B53] font-mono-receipt">
                              人均 ¥{place.amap?.cost ?? place.baidu?.cost}
                            </span>
                          )}
                          {place.myStats && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10.5px] font-bold text-[#C65B32]">
                              <BowlScoreIcon fill="full" size={11} />
                              我评 {place.myStats.avgScore.toFixed(1)}
                            </span>
                          )}
                          {place.amap?.openTime && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-[#8C7C72]">
                              <Clock size={10} />
                              {place.amap.openTime}
                            </span>
                          )}
                        </div>
                      </div>

                      {thumb && (
                        <img
                          src={thumb}
                          alt={place.title}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-[#EAE0D2] film-photo bg-[#F4EEE4]"
                        />
                      )}
                    </div>
                  </button>

                  {/* AI Reason + Suggested Dish */}
                  <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 space-y-1">
                    <div className="text-[11px] font-bold text-[#C65B32]">
                      推荐点单：{pick.suggestedDish}
                    </div>
                    <p className="text-[12px] leading-relaxed text-[#5A4B43]">
                      {pick.reason}
                    </p>
                  </div>

                  {/* Quick Action Bar */}
                  <div className="pt-1.5 paper-dashed flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectPlace(place)}
                        className="rounded-lg bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#6B5B53] inline-flex items-center gap-0.5 active:scale-95"
                      >
                        <span>看详情/路线</span>
                        <ChevronRight size={11} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyInvite(place)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 active:scale-95 ${
                          isCopied
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {isCopied ? <Check size={11} /> : <Share2 size={11} />}
                        <span>{isCopied ? '已复制' : '约饭'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddWish(pick)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 active:scale-95 ${
                          inWish
                            ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {inWish ? <BookmarkCheck size={11} /> : <BookmarkPlus size={11} />}
                        <span>{inWish ? '加一碗' : '想吃'}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRatePlace(place);
                      }}
                      className="shrink-0 rounded-full bg-[#E47D55] px-3 py-1 text-[11px] font-bold text-[#FFFDF9] inline-flex items-center gap-1 active:scale-95"
                    >
                      <Utensils size={11} />
                      <span>去打分</span>
                    </button>
                  </div>
                </article>
              );
            };

            return (
              <section className="space-y-3">
                <div className="flex items-center justify-between px-1 text-[11px] text-[#8C7C72]">
                  <span>
                    核验通过 {result.picks.length} 家
                    {pendingPicks.length > 0 ? ` · 待确认 ${pendingPicks.length} 家` : ''}
                  </span>
                  <span>点卡片查路线到达时间</span>
                </div>

                {result.picks.length === 0 ? (
                  <div className="paper-card rounded-[20px] p-4 space-y-3">
                    <div className="text-center space-y-1">
                      <p className="text-sm font-bold text-[#4A3B31]">
                        按你的必选条件，附近暂无全部核实通过的门店
                      </p>
                      <p className="text-xs text-[#8C7C72] leading-relaxed">{result.summaryTip}</p>
                    </div>
                    {relaxSuggestions.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                        {relaxSuggestions.map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => handleRelaxAction(s)}
                            className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1.5 text-[11.5px] font-bold text-[#C65B32] active:scale-95"
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  result.picks.map((pick, idx) => renderPickCard(pick, idx, false))
                )}

                {/* Collapsible Pending Verification Group (R7: never mixed with verified picks) */}
                {pendingPicks.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowPendingGroup((v) => !v)}
                      className="w-full rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#8A5A12]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle size={13} />
                        <span>
                          还有 {pendingPicks.length} 家门店部分信息待确认（已避开明确冲突店）
                        </span>
                      </span>
                      {showPendingGroup ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {showPendingGroup &&
                      pendingPicks.map((pick, idx) => renderPickCard(pick, idx, true))}
                  </div>
                )}

                {/* Warm Summary Tip & Follow-up Tuning Chips */}
                <div className="paper-card rounded-[20px] p-3.5 space-y-2.5 bg-[#FFFDF9]">
                  <p className="text-[12px] text-[#6B5B53] leading-relaxed">
                    💌 {result.summaryTip}
                  </p>

                  <div className="flex items-center flex-wrap gap-1.5">
                    {result.followUpChips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={running}
                        onClick={() => {
                          setQueryInput(chip);
                          runRecommend(chip, { isFollowUp: true });
                        }}
                        className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#6B5B53] active:scale-95"
                      >
                        {chip}
                      </button>
                    ))}

                    {result.picks.length > 0 && (
                      <button
                        type="button"
                        disabled={running}
                        onClick={() =>
                          runRecommend(lastSubmittedQuery || queryInput, {
                            excludeIds: shownPoiIds,
                            isFollowUp: true,
                            constraintsOverride:
                              activeConstraints.length > 0 ? activeConstraints : undefined,
                          })
                        }
                        className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[11px] font-semibold text-[#C65B32] inline-flex items-center gap-1 active:scale-95"
                      >
                        <RefreshCw size={10} />
                        <span>换一批店</span>
                      </button>
                    )}
                  </div>

                  <div className="text-[10px] text-[#B5A79D] flex items-center justify-between pt-1">
                    <span>
                      引擎：
                      {result.provider === 'primary'
                        ? `DeepSeek (${result.modelName})`
                        : result.provider === 'workers_ai'
                          ? 'Cloudflare Workers AI 兜底'
                          : '本地严格条件筛选引擎'}
                    </span>
                    <span className="font-mono-receipt">
                      {(result.timingMs.total / 1000).toFixed(1)}s
                    </span>
                  </div>
                </div>
              </section>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
