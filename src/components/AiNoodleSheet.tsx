import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronRight,
  Clock,
  LocateFixed,
  MapPin,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import type {
  NearbyPlace,
  NoodleEntry,
  ResolvedLocation,
  WishItem,
} from '../types/noodle';
import { apiRegeoLocation } from '../services/api';
import {
  buildLocalTasteSummary,
  getLocalHmTime,
  loadCachedAiSession,
  saveCachedAiSession,
  streamAiNoodleRecommend,
  toAiLocation,
  type AiOpenStatus,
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
  onClose: () => void;
  onSelectPlace: (place: NearbyPlace) => void;
  onRatePlace: (place: NearbyPlace) => void;
  onAddWishFromPlace: (place: NearbyPlace) => Promise<void>;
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
  onClose,
  onSelectPlace,
  onRatePlace,
  onAddWishFromPlace,
  onShowToast,
}) => {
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
  const [addingWishId, setAddingWishId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);

  const tastePack = useMemo(() => buildLocalTasteSummary(entries, wishes), [entries, wishes]);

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
      opts?: { excludeIds?: string[]; isFollowUp?: boolean }
    ) => {
      const clean = promptText.trim();
      if (!clean) {
        setErrorMsg('先告诉我你现在想吃什么口味、预算或心情吧～');
        return;
      }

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
      setCurrentStage({ step: 'planning', label: '正在读懂你的胃口与当下心情…' });
      setLastSubmittedQuery(clean);

      try {
        const res = await streamAiNoodleRecommend(
          {
            query: clean,
            location: toAiLocation(activeLoc),
            localTime: getLocalHmTime(),
            excludePoiIds: opts?.excludeIds,
            tasteSummary: tastePack.summary,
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
              setCurrentStage(null);
              const ids = finalRes.picks.map((p) => p.poiId);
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
    [location, tastePack.summary, result, lastSubmittedQuery, token]
  );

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

  const handleAddWish = async (place: NearbyPlace) => {
    if (addingWishId) return;
    setAddingWishId(place.id);
    try {
      await onAddWishFromPlace(place);
    } finally {
      setAddingWishId(null);
    }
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
          {/* Context Ribbon: Location + Taste DNA */}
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

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[10.5px] text-[#8C7C72] truncate">
                  {tastePack.realEntryCount > 0 || tastePack.wishCount > 0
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

          {/* Stage 4 Verified Real Nearby Recommendations */}
          {result && (
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1 text-[11px] text-[#8C7C72]">
                <span>
                  从附近 {result.candidateCount} 家真店里精选出 {result.picks.length} 家
                </span>
                <span>点卡片看全网点评与导航</span>
              </div>

              {result.picks.length === 0 ? (
                <div className="paper-card rounded-[20px] p-5 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#6B5B53]">
                    附近暂未匹配到完全符合条件的营业门店
                  </p>
                  <p className="text-xs text-[#8C7C72]">{result.summaryTip}</p>
                </div>
              ) : (
                result.picks.map((pick, idx) => {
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
                      className="animate-fade-up paper-card rounded-[22px] p-3.5 space-y-2.5"
                    >
                      {/* Top Badge Row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#C65B32]">
                            #{idx + 1} {pick.badge}
                          </span>
                          {renderOpenStatusPill(pick.openStatus)}
                          {inWish && (
                            <span className="rounded-full bg-[#FAEEF0] border border-[#EFCFD4] px-2 py-0.5 text-[10px] font-semibold text-[#B45664]">
                              想吃清单里
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-receipt font-bold text-[#E47D55] shrink-0">
                          {pick.matchScore}% 契合
                        </span>
                      </div>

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
                                {formatDistance(place.distance)}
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
                            <span>看详情</span>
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
                            disabled={inWish || addingWishId === place.id}
                            onClick={() => handleAddWish(place)}
                            className={`rounded-lg px-2 py-1 text-[11px] font-medium border inline-flex items-center gap-1 active:scale-95 ${
                              inWish
                                ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                                : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                            }`}
                          >
                            {inWish ? <BookmarkCheck size={11} /> : <BookmarkPlus size={11} />}
                            <span>{inWish ? '已收' : '想吃'}</span>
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
                })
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
                        : '本地口碑规则引擎'}
                  </span>
                  <span className="font-mono-receipt">
                    {(result.timingMs.total / 1000).toFixed(1)}s
                  </span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
