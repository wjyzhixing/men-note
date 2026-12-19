import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Copy,
  Eye,
  LogIn,
  MapPin,
  Plus,
  Share2,
  Sparkles,
  Store,
  Users,
  X,
} from 'lucide-react';
import type {
  MeetupCandidateSnapshot,
  MeetupEventPublic,
  NearbyPlace,
  NoodleEntry,
  WishItem,
} from '../types/noodle';
import { apiCreateMeetup } from '../services/api';
import { loadMeetupNearby, meetupShareUrl } from '../services/meetupInvite';
import { buildShopIndex } from '../utils/shopIndex';
import { copyToClipboard } from '../utils/location';

interface MeetupCreateSheetProps {
  open: boolean;
  authToken?: string;
  entries: NoodleEntry[];
  wishes: WishItem[];
  nearbyPlaces?: NearbyPlace[];
  initialSelectedCandidates?: MeetupCandidateSnapshot[];
  onClose: () => void;
  onRequestLogin: () => void;
  onCreated: (event: MeetupEventPublic) => void;
  onShowToast: (msg: string) => void;
}

const MIN_LEAD_MS = 15 * 60_000;
const MAX_VOTE_WINDOW_MS = 24 * 60 * 60_000;
const EXPIRY_AFTER_MEAL_MS = 24 * 60 * 60_000;

function toLocalDateTimeInputValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTimeZh(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MeetupCreateSheet: React.FC<MeetupCreateSheetProps> = ({
  open,
  authToken,
  entries,
  wishes,
  nearbyPlaces = [],
  initialSelectedCandidates,
  onClose,
  onRequestLogin,
  onCreated,
  onShowToast,
}) => {
  const [title, setTitle] = useState('周末约面投票');
  const [area, setArea] = useState('');
  const [budgetHint, setBudgetHint] = useState('人均 ¥35-55');
  const [mealAtStr, setMealAtStr] = useState(() => {
    const rounded = Math.ceil((Date.now() + 2 * 3600_000) / (15 * 60_000)) * (15 * 60_000);
    return toLocalDateTimeInputValue(rounded);
  });
  const [sourceTab, setSourceTab] = useState<'wishes' | 'visited' | 'nearby'>('wishes');
  const [selected, setSelected] = useState<MeetupCandidateSnapshot[]>([]);
  const [manualShopName, setManualShopName] = useState('');
  const [manualDish, setManualDish] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdEvent, setCreatedEvent] = useState<MeetupEventPublic | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [nearby, setNearby] = useState<Awaited<ReturnType<typeof loadMeetupNearby>> | null>(null);
  const [loadingNearby, setLoadingNearby] = useState(false);
  const [nearbyFailed, setNearbyFailed] = useState(false);

  const showNearby = async () => {
    setSourceTab('nearby');
    if (!authToken || nearbyPlaces.length || loadingNearby || nearby?.places.length) return;
    setLoadingNearby(true);
    setNearbyFailed(false);
    try {
      setNearby(await loadMeetupNearby());
    } catch {
      setNearbyFailed(true);
    } finally {
      setLoadingNearby(false);
    }
  };

  // Reset form each time sheet opens
  useEffect(() => {
    if (!open) return;
    setCreatedEvent(null);
    setErrorMsg(null);
    setCopiedLink(false);
    const rounded = Math.ceil((Date.now() + 2 * 3600_000) / (15 * 60_000)) * (15 * 60_000);
    setMealAtStr(toLocalDateTimeInputValue(rounded));
    if (initialSelectedCandidates && initialSelectedCandidates.length > 0) {
      setSelected(initialSelectedCandidates.slice(0, 5));
      if (!area && initialSelectedCandidates[0].area) {
        setArea(initialSelectedCandidates[0].area);
      }
    } else {
      setSelected([]);
    }
    if (nearbyPlaces.length > 0 && wishes.filter((w) => !w.visited && !w.isSample && !w.trashedAt && !w.deletedAt).length === 0) {
      setSourceTab('nearby');
    } else {
      setSourceTab('wishes');
    }
  }, [open, initialSelectedCandidates, nearbyPlaces.length, wishes]);

  // Build sanitized candidate pools (strictly stripping private memo / note / recommendReason!)
  const wishPool = useMemo<MeetupCandidateSnapshot[]>(() => {
    return wishes
      .filter((w) => !w.visited && !w.isSample && !w.trashedAt && !w.deletedAt)
      .map((w) => ({
        id: `wish-${w.id}`,
        shopName: w.shopName.trim(),
        poiId: w.poiId,
        address: w.address,
        area: w.area,
        city: w.city,
        lat: w.lat,
        lng: w.lng,
        recommendedNoodle: w.recommendedNoodle?.trim() || undefined,
        refCost: w.refCost,
        refOpenTime: w.refOpenTime,
      }));
  }, [wishes]);

  const visitedPool = useMemo<MeetupCandidateSnapshot[]>(() => {
    const shops = buildShopIndex(entries, []).allShops;
    return shops.slice(0, 30).map((s) => {
      const prices = s.entries
        .map((e) => e.price)
        .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0);
      const avgPrice =
        prices.length > 0 ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : undefined;
      return {
        id: `shop-${s.shopKey}`,
        shopName: s.shopName,
        poiId: s.poiId,
        address: s.address,
        city: s.city,
        lat: s.lat,
        lng: s.lng,
        recommendedNoodle: s.entries[0]?.noodleName || undefined,
        refCost: avgPrice,
      };
    });
  }, [entries]);

  const nearbyPool = useMemo<MeetupCandidateSnapshot[]>(() => {
    const places = nearbyPlaces.length ? nearbyPlaces : nearby?.places ?? [];
    return places.slice(0, 20).map((p) => ({
      id: `poi-${p.id}`,
      shopName: p.title,
      poiId: p.id,
      address: p.address,
      area: p.district || p.amap?.businessArea,
      city: p.city,
      lat: p.location.lat,
      lng: p.location.lng,
      recommendedNoodle: p.amap?.tags?.[0] || undefined,
      refCost: p.amap?.cost ?? p.baidu?.cost ?? undefined,
      refOpenTime: p.amap?.openTime || p.baidu?.openTime || undefined,
      amapRating: p.amap?.rating ?? undefined,
    }));
  }, [nearbyPlaces, nearby]);

  const activePool =
    sourceTab === 'wishes' ? wishPool : sourceTab === 'visited' ? visitedPool : nearbyPool;

  const parsedMealAt = useMemo(() => {
    const ts = new Date(mealAtStr).getTime();
    return Number.isFinite(ts) ? ts : NaN;
  }, [mealAtStr]);

  const schedulePreview = useMemo(() => {
    const now = Date.now();
    if (!Number.isFinite(parsedMealAt)) {
      return { valid: false as const, reason: '请选择有效的约饭日期与时间' };
    }
    if (parsedMealAt - now <= MIN_LEAD_MS) {
      return {
        valid: false as const,
        reason: '距离开饭不足 15 分钟，已错过投票窗口，建议直接「复制约饭」定店',
      };
    }
    const voteDeadlineAt = Math.min(now + MAX_VOTE_WINDOW_MS, parsedMealAt - MIN_LEAD_MS);
    const expiresAt = parsedMealAt + EXPIRY_AFTER_MEAL_MS;
    return { valid: true as const, voteDeadlineAt, expiresAt };
  }, [parsedMealAt]);

  if (!open) return null;

  const isSelected = (cand: MeetupCandidateSnapshot) =>
    selected.some(
      (s) =>
        s.id === cand.id ||
        (cand.poiId && s.poiId && s.poiId === cand.poiId) ||
        s.shopName.trim() === cand.shopName.trim()
    );

  const toggleCandidate = (cand: MeetupCandidateSnapshot) => {
    if (isSelected(cand)) {
      setSelected((prev) =>
        prev.filter(
          (s) =>
            s.id !== cand.id &&
            !(cand.poiId && s.poiId && s.poiId === cand.poiId) &&
            s.shopName.trim() !== cand.shopName.trim()
        )
      );
      return;
    }
    if (selected.length >= 5) {
      onShowToast('最多选择 5 家候选面馆哦');
      return;
    }
    setSelected((prev) => [...prev, cand]);
    if (!area.trim() && (cand.area || cand.city)) {
      setArea(cand.area || cand.city || '');
    }
  };

  const handleAddManualCandidate = () => {
    const cleanName = manualShopName.trim();
    if (!cleanName) return;
    if (selected.length >= 5) {
      onShowToast('最多选择 5 家候选面馆哦');
      return;
    }
    const cand: MeetupCandidateSnapshot = {
      id: `manual-${Date.now()}-${selected.length + 1}`,
      shopName: cleanName.slice(0, 48),
      recommendedNoodle: manualDish.trim().slice(0, 40) || undefined,
      address: manualAddress.trim().slice(0, 120) || undefined,
      area: area.trim() || undefined,
    };
    setSelected((prev) => [...prev, cand]);
    setManualShopName('');
    setManualDish('');
    setManualAddress('');
  };

  const handleCopyFallbackInvite = async () => {
    const shops = selected.map((c, idx) => `${idx + 1}. ${c.shopName}${c.address ? `（${c.address}）` : ''}`).join('\n');
    const text = `🍜 ${title.trim() || '约吃面'}\n⏰ ${Number.isFinite(parsedMealAt) ? formatDateTimeZh(parsedMealAt) : '待定'}${area.trim() ? ` · ${area.trim()}` : ''}\n${shops || '快来一起吃碗热乎面！'}`;
    const ok = await copyToClipboard(text);
    onShowToast(ok ? '已复制约饭文案，直接发给饭搭子吧！' : '复制失败，请手动复制');
  };

  const handleSubmit = async () => {
    if (!authToken) {
      onRequestLogin();
      return;
    }
    if (selected.length < 2 || selected.length > 5) {
      setErrorMsg('请选择 2～5 家候选面馆');
      return;
    }
    if (!schedulePreview.valid) {
      setErrorMsg(schedulePreview.reason);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiCreateMeetup(
        {
          title: title.trim() || '面友约饭投票',
          area: area.trim() || undefined,
          mealAt: parsedMealAt,
          budgetHint: budgetHint.trim() || undefined,
          candidates: selected,
        },
        authToken
      );
      setCreatedEvent(res.event);
      onShowToast('约饭投票已生成！快把链接发给饭搭子吧');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '发起约饭失败，请检查网络后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const shareUrl =
    createdEvent && createdEvent.shareToken
      ? meetupShareUrl(window.location.origin, createdEvent.id, createdEvent.shareToken)
      : '';

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      setCopiedLink(true);
      onShowToast('已复制约饭投票链接！');
    } else {
      onShowToast('复制失败，请手动长按下方链接复制');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !createdEvent) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `🍜 ${createdEvent.title}`,
          text: `快来投票决定去哪家吃面（截止 ${formatDateTimeZh(createdEvent.voteDeadlineAt)}）`,
          url: shareUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await handleCopyShareUrl();
  };

  return (
    <div
      className="fixed inset-0 z-[62] flex items-end justify-center bg-[#3B2F2A]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="发起面友约饭投票"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[92dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between gap-2 px-4 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center shrink-0">
              <Users size={15} className="text-[#E47D55]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] leading-tight whitespace-nowrap">
                发起面友约饭
              </h2>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                挑 2～5 家候选 · 饭搭子免登录匿名投票
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭发起约饭"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4 safe-bottom">
          {/* Created Success State */}
          {createdEvent ? (
            <section className="paper-card rounded-[24px] p-4 space-y-3.5 bg-[#FFFDF9]">
              <div className="flex items-center gap-2 text-[#4E7552]">
                <Check size={18} />
                <h3 className="font-serif-jp text-base font-bold text-[#3B2F2A]">
                  约饭投票已生成！
                </h3>
              </div>
              <p className="text-xs text-[#6B5B53] leading-relaxed">
                把链接发给朋友即可匿名投 1 票（无需注册登录）。首个投票提交后候选与时间自动锁定，你随时可提前截止或确认定店。
              </p>

              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-1.5 text-xs">
                <div className="font-bold text-[#3B2F2A]">{createdEvent.title}</div>
                <div className="text-[11px] text-[#7A6B60] flex flex-wrap gap-x-3 gap-y-1">
                  <span>🍽️ 开饭：{formatDateTimeZh(createdEvent.mealAt)}</span>
                  <span>⏳ 截止：{formatDateTimeZh(createdEvent.voteDeadlineAt)}</span>
                </div>
                <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-2 text-[11px] font-mono-receipt text-[#5A4B43] break-all select-all">
                  {shareUrl}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyShareUrl()}
                  className="rounded-2xl bg-[#E47D55] py-2.5 text-xs font-bold text-[#FFFDF9] inline-flex items-center justify-center gap-1.5 active:scale-95"
                >
                  {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedLink ? '已复制链接' : '复制投票链接'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] py-2.5 text-xs font-bold text-[#5A4B43] inline-flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Share2 size={14} />
                  <span>系统分享</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onCreated(createdEvent);
                  onClose();
                }}
                className="w-full rounded-2xl bg-[#3B2F2A] py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-95"
              >
                进入投票房间管理 ›
              </button>
            </section>
          ) : !authToken ? (
            /* Login Required Guard for Organizer */
            <section className="paper-card rounded-[24px] p-5 text-center space-y-3 bg-[#FFFDF9]">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center">
                <LogIn size={20} className="text-[#E47D55]" />
              </div>
              <h3 className="font-serif-jp text-base font-bold text-[#3B2F2A]">
                发起约饭投票需先登录云端账号
              </h3>
              <p className="text-xs text-[#7A6B60] leading-relaxed">
                仅发起人需要登录（用于管理定店、截止与撤销）；收到链接的朋友无需注册登录即可直接匿名投票。
              </p>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={onRequestLogin}
                  className="w-full rounded-2xl bg-[#E47D55] py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-95"
                >
                  去登录云端账号
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFallbackInvite()}
                  className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] py-2 text-xs font-semibold text-[#6B5B53]"
                >
                  不登录 · 直接复制文本约饭
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* Step 1: Event Basic Info */}
              <section className="paper-card rounded-[22px] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3B2F2A]">
                  <CalendarClock size={14} className="text-[#E47D55]" />
                  <span>1. 约饭基本信息</span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#7A6B60] mb-1">
                      约饭标题
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="例如：周五下班吃面局"
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#7A6B60] mb-1">
                        片区 / 商圈
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="如 静安寺 / 国贸"
                        className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#7A6B60] mb-1">
                        预算参考
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={budgetHint}
                        onChange={(e) => setBudgetHint(e.target.value)}
                        placeholder="人均 ¥35-50"
                        className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#7A6B60] mb-1">
                      预计开饭时间
                    </label>
                    <input
                      type="datetime-local"
                      value={mealAtStr}
                      onChange={(e) => setMealAtStr(e.target.value)}
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] font-mono-receipt focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>

                  {schedulePreview.valid ? (
                    <div className="rounded-xl bg-[#EEF4EE]/70 border border-[#CBE0CD] px-3 py-2 text-[11px] text-[#3B5F40] space-y-0.5">
                      <div>⏳ 投票截止：{formatDateTimeZh(schedulePreview.voteDeadlineAt)}（不晚于开饭前 15 分钟）</div>
                      <div>🧹 链接失效：{formatDateTimeZh(schedulePreview.expiresAt)}（饭后 24 小时自动清理）</div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#FFF8EB] border border-[#EED09A] px-3 py-2.5 text-[11px] text-[#8A5A12] space-y-2">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                        <span>{schedulePreview.reason}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyFallbackInvite()}
                        className="rounded-full bg-[#FFFDF9] border border-[#E0C291] px-3 py-1 text-[11px] font-bold text-[#8A5A12]"
                      >
                        直接复制约饭文案
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* Step 2: Select 2-5 Candidate Shops */}
              <section className="paper-card rounded-[22px] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#3B2F2A]">
                    <Store size={14} className="text-[#E47D55]" />
                    <span>2. 选 2～5 家候选面馆</span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0 ${
                      selected.length >= 2
                        ? 'bg-[#EEF4EE] text-[#4E7552] border border-[#CBE0CD]'
                        : 'bg-[#FDF0E9] text-[#C65B32] border border-[#F4C8B3]'
                    }`}
                  >
                    已选 {selected.length} / 5
                  </span>
                </div>

                {/* Selected Chips */}
                {selected.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selected.map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center gap-1 rounded-full bg-[#3B2F2A] text-[#FFFDF9] px-2.5 py-1 text-[11px] font-semibold"
                      >
                        <span className="max-w-[140px] truncate">{c.shopName}</span>
                        <button
                          type="button"
                          onClick={() => toggleCandidate(c)}
                          aria-label={`移除 ${c.shopName}`}
                          className="opacity-75 hover:opacity-100"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Pool Source Tabs */}
                <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-1">
                  {[
                    { id: 'wishes' as const, label: `想吃(${wishPool.length})` },
                    { id: 'visited' as const, label: `吃过(${visitedPool.length})` },
                    { id: 'nearby' as const, label: nearbyPool.length ? `附近(${nearbyPool.length})` : '附近' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => tab.id === 'nearby' ? void showNearby() : setSourceTab(tab.id)}
                      className={`rounded-xl py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                        sourceTab === tab.id
                          ? 'bg-[#FFFDF9] text-[#C65B32] shadow-xs border border-[#F4C8B3]'
                          : 'text-[#8C7C72]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Pool List */}
                {sourceTab === 'nearby' && nearby && !loadingNearby && !nearbyFailed && (
                  <p className="text-[11px] text-[#7A6B60]">
                    {nearby.location.source === 'ip' ? '城市定位 · ' : ''}
                    {nearby.location.landmark || nearby.location.city} · 2 km 内的面馆
                  </p>
                )}
                <div className="max-h-[190px] overflow-y-auto space-y-1.5 pr-0.5">
                  {sourceTab === 'nearby' && activePool.length === 0 ? (
                    <div role="status" className="py-3 text-center text-xs text-[#7A6B60]">
                      {loadingNearby ? '正在查找附近面馆…' : (
                        <>
                          <p>{nearbyFailed ? '暂时无法加载附近面馆，请检查网络或定位权限。' : '附近暂未找到面馆，可在下方手动添加。'}</p>
                          <button type="button" onClick={showNearby} className="mt-1 p-2 font-semibold text-[#B65832]">
                            重新查找
                          </button>
                        </>
                      )}
                    </div>
                  ) : activePool.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#9C8D82]">
                      该分类下暂无可选面馆，可切换标签或在下方手动添加店名
                    </p>
                  ) : (
                    activePool.map((cand) => {
                      const picked = isSelected(cand);
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => toggleCandidate(cand)}
                          className={`w-full text-left rounded-xl px-3 py-2 border flex items-center justify-between gap-2 transition-colors ${
                            picked
                              ? 'bg-[#FDF0E9] border-[#E47D55]'
                              : 'bg-[#FFFDF9] border-[#EAE0D2]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#3B2F2A] truncate">
                              {cand.shopName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate">
                              {[cand.recommendedNoodle, cand.area || cand.address, cand.refCost ? `人均¥${cand.refCost}` : '']
                                .filter(Boolean)
                                .join(' · ') || '公开店名卡片'}
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                              picked
                                ? 'bg-[#E47D55] border-[#E47D55] text-white'
                                : 'bg-[#FAF6F0] border-[#D8CBB8] text-transparent'
                            }`}
                          >
                            <Check size={11} />
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Manual Quick-Add Candidate */}
                <div className="rounded-2xl bg-[#FAF6F0] border border-dashed border-[#D8CBB8] p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-[#6B5B53]">手动补充候选面馆</div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={40}
                      value={manualShopName}
                      onChange={(e) => setManualShopName(e.target.value)}
                      placeholder="店名（必填）"
                      className="flex-1 min-w-0 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                    <input
                      type="text"
                      maxLength={30}
                      value={manualDish}
                      onChange={(e) => setManualDish(e.target.value)}
                      placeholder="招牌面（选填）"
                      className="w-28 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={80}
                      value={manualAddress}
                      onChange={(e) => setManualAddress(e.target.value)}
                      placeholder="地址/商圈（选填）"
                      className="flex-1 min-w-0 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualCandidate}
                      disabled={!manualShopName.trim() || selected.length >= 5}
                      className="shrink-0 rounded-xl bg-[#3B2F2A] px-3 py-1.5 text-[11px] font-bold text-[#FFFDF9] inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <Plus size={12} />
                      <span>加入</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Step 3: Public Card Privacy Preview */}
              {selected.length > 0 && (
                <section className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#4E7552]">
                    <Eye size={13} />
                    <span>公开卡片预览（仅展示以下公开字段）</span>
                  </div>
                  <p className="text-[10.5px] text-[#8C7C72] leading-relaxed">
                    好友收到的链接不会包含你的私密手账、个人评分、想吃备注/来源理由或账号信息。
                  </p>
                  <div className="space-y-1.5">
                    {selected.map((c, idx) => (
                      <div
                        key={c.id}
                        className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-2 text-[11px]"
                      >
                        <div className="font-bold text-[#3B2F2A]">
                          {idx + 1}. {c.shopName}
                          {c.recommendedNoodle ? (
                            <span className="ml-1.5 font-normal text-[#C65B32]">
                              · 推荐 {c.recommendedNoodle}
                            </span>
                          ) : null}
                        </div>
                        {(c.address || c.area || c.refCost) && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[#8C7C72]">
                            <MapPin size={10} className="shrink-0" />
                            <span className="truncate">
                              {[c.address || c.area, c.refCost ? `参考人均 ¥${c.refCost}` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {errorMsg && (
                <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#A94A58]">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={submitting || selected.length < 2 || !schedulePreview.valid}
                onClick={() => void handleSubmit()}
                className="w-full rounded-2xl bg-[#E47D55] py-3 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform disabled:opacity-45"
              >
                <Sparkles size={15} />
                <span>{submitting ? '正在生成投票链接…' : `生成约饭投票（${selected.length} 家候选）`}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
