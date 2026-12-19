import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Lock,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  Utensils,
  Vote,
  Wallet,
  WifiOff,
} from 'lucide-react';
import type { MeetupCandidateSnapshot, MeetupEventPublic } from '../types/noodle';
import {
  apiCloseMeetupVoting,
  apiDecideMeetup,
  apiGetMeetup,
  apiRevokeMeetup,
  apiVoteMeetup,
  getOrCreateMeetupVoterToken,
} from '../services/api';
import { copyToClipboard } from '../utils/location';

interface MeetupRoomModalProps {
  open: boolean;
  eventId: string | null;
  shareToken?: string;
  authToken?: string;
  onClose: () => void;
  onJournalDecidedShop: (shop: MeetupCandidateSnapshot) => void;
  onShowToast: (msg: string) => void;
  onEventChanged?: () => void;
}

function formatDateTimeZh(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildNavUrls(shop: MeetupCandidateSnapshot): { amap: string; apple: string } {
  const nameEnc = encodeURIComponent(shop.shopName);
  if (typeof shop.lat === 'number' && typeof shop.lng === 'number') {
    return {
      amap: `https://uri.amap.com/marker?position=${shop.lng},${shop.lat}&name=${nameEnc}`,
      apple: `https://maps.apple.com/?ll=${shop.lat},${shop.lng}&q=${nameEnc}`,
    };
  }
  const qEnc = encodeURIComponent(`${shop.shopName} ${shop.address || shop.area || ''}`.trim());
  return {
    amap: `https://uri.amap.com/search?keyword=${qEnc}`,
    apple: `https://maps.apple.com/?q=${qEnc}`,
  };
}

export const MeetupRoomModal: React.FC<MeetupRoomModalProps> = ({
  open,
  eventId,
  shareToken,
  authToken,
  onClose,
  onJournalDecidedShop,
  onShowToast,
  onEventChanged,
}) => {
  const [event, setEvent] = useState<MeetupEventPublic | null>(null);
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const voterToken = useMemo(
    () => (eventId ? getOrCreateMeetupVoterToken(eventId) : ''),
    [eventId]
  );

  const loadEvent = useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiGetMeetup(eventId, {
        shareToken,
        voterToken,
        authToken,
      });
      setEvent(res.event);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载约饭投票失败，请检查链接或网络');
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId, shareToken, voterToken, authToken]);

  useEffect(() => {
    if (open && eventId) {
      setConfirmRevoke(false);
      void loadEvent();
    }
  }, [open, eventId, loadEvent]);

  if (!open || !eventId) return null;

  const effectiveShareToken = shareToken || event?.shareToken;
  const maxVotes = event
    ? Math.max(0, ...Object.values(event.voteCounts ?? {}))
    : 0;
  const leadingIds = event && maxVotes > 0
    ? Object.entries(event.voteCounts)
        .filter(([, cnt]) => cnt === maxVotes)
        .map(([id]) => id)
    : [];
  const isTie = leadingIds.length > 1;
  const decidedCandidate =
    event?.decidedCandidateId
      ? event.candidates.find((c) => c.id === event.decidedCandidateId) ?? null
      : null;

  const handleVote = async (candidateId: string) => {
    if (isOffline) {
      onShowToast('当前离线，联网后才能提交投票哦');
      return;
    }
    if (!event || event.status !== 'voting' || acting) return;
    setActing(true);
    try {
      const res = await apiVoteMeetup(
        event.id,
        {
          shareToken: effectiveShareToken,
          voterToken,
          candidateId,
        },
        authToken
      );
      setEvent(res.event);
      onShowToast(
        event.myVoteCandidateId === candidateId
          ? '你的这一票已确认记录'
          : event.myVoteCandidateId
            ? '已改投这家面馆！'
            : '投票成功！截止前可随时改投'
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '投票失败，请重试');
      void loadEvent();
    } finally {
      setActing(false);
    }
  };

  const handleCloseVoting = async () => {
    if (!event || !authToken || acting) return;
    setActing(true);
    try {
      const res = await apiCloseMeetupVoting(event.id, authToken);
      setEvent(res.event);
      onEventChanged?.();
      onShowToast('已提前截止投票，现在可以点选最终定店');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '操作失败');
    } finally {
      setActing(false);
    }
  };

  const handleDecide = async (candidateId: string) => {
    if (!event || !authToken || acting) return;
    setActing(true);
    try {
      const res = await apiDecideMeetup(event.id, candidateId, authToken);
      setEvent(res.event);
      onEventChanged?.();
      onShowToast('已确认最终定店！大家点开链接就能看地址和导航');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '定店失败');
    } finally {
      setActing(false);
    }
  };

  const handleRevoke = async () => {
    if (!event || !authToken || acting) return;
    setActing(true);
    try {
      const res = await apiRevokeMeetup(event.id, authToken);
      setEvent(res.event);
      setConfirmRevoke(false);
      onEventChanged?.();
      onShowToast('已撤销该约饭投票，原链接已立即失效');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : '撤销失败');
    } finally {
      setActing(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!event || !effectiveShareToken) return;
    const url = `${window.location.origin}/?meetup=${encodeURIComponent(event.id)}&t=${encodeURIComponent(effectiveShareToken)}`;
    const ok = await copyToClipboard(`🍜 ${event.title}｜快来选一家吃面：\n${url}`);
    onShowToast(ok ? '已复制约饭投票链接' : '复制失败，请手动复制');
  };

  const statusMeta = (() => {
    switch (event?.status) {
      case 'voting':
        return { label: '投票进行中', cls: 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]' };
      case 'pending_decision':
        return { label: '已截止 · 待定店', cls: 'bg-[#FFF8EB] text-[#9A6315] border-[#F0D6A8]' };
      case 'decided':
        return { label: '已最终定店', cls: 'bg-[#FDF0E9] text-[#C65B32] border-[#F4C8B3]' };
      case 'revoked':
        return { label: '已撤销', cls: 'bg-[#F3ECE6] text-[#8C7C72] border-[#DFD2C0]' };
      case 'expired':
        return { label: '已过期失效', cls: 'bg-[#F3ECE6] text-[#8C7C72] border-[#DFD2C0]' };
      default:
        return { label: '约饭投票', cls: 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]' };
    }
  })();

  return (
    <div
      className="fixed inset-0 z-[48] flex justify-center bg-[#FAF6F0]"
      role="dialog"
      aria-modal="true"
      aria-label="面友约饭与限时投票"
    >
      <div className="flex flex-col w-full max-w-[440px] h-full bg-[#FAF6F0]">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <button
            type="button"
            onClick={onClose}
            aria-label="返回"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] shrink-0"
          >
            <ArrowLeft size={16} />
          </button>

          <div className="min-w-0 text-center flex-1">
            <h1 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] truncate">
              {event?.title || '面友约饭投票'}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => void loadEvent()}
            disabled={loading}
            aria-label="刷新票数"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] shrink-0"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4 safe-bottom">
          {isOffline && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#8A5A12]">
              <WifiOff size={15} className="shrink-0" />
              <span>当前处于离线状态，联网后可实时拉取最新票数与提交投票。</span>
            </div>
          )}

          {loading && !event && (
            <div className="paper-card rounded-[22px] p-8 text-center text-xs text-[#8C7C72]">
              正在加载约饭投票详情…
            </div>
          )}

          {errorMsg && !event && (
            <div className="paper-card rounded-[22px] p-5 text-center space-y-3">
              <AlertTriangle size={24} className="mx-auto text-[#C65B32]" />
              <p className="text-sm font-bold text-[#3B2F2A]">打不开这个约饭投票</p>
              <p className="text-xs text-[#7A6B60] leading-relaxed">{errorMsg}</p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-[#3B2F2A] px-4 py-2 text-xs font-bold text-[#FFFDF9]"
              >
                返回《麺と私》
              </button>
            </div>
          )}

          {event && (event.status === 'revoked' || event.status === 'expired') && (
            <section className="paper-card rounded-[24px] p-6 text-center space-y-3 bg-[#FFFDF9]">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#F3ECE6] border border-[#DFD2C0] flex items-center justify-center text-[#8C7C72]">
                <CalendarClock size={20} />
              </div>
              <span className={`inline-block rounded-full border px-3 py-0.5 text-[11px] font-bold ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
              <h2 className="font-serif-jp text-base font-bold text-[#3B2F2A]">
                {event.status === 'revoked'
                  ? '该约饭活动已被发起人撤销'
                  : '该约饭链接已过期失效'}
              </h2>
              <p className="text-xs text-[#8C7C72] leading-relaxed">
                {event.status === 'revoked'
                  ? '发起人已撤销本次约饭投票，候选信息与投票记录均已清空。'
                  : '为保护隐私，约饭投票链接在饭后 24 小时自动失效并清理，不再展示候选与票数。'}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-[#E47D55] px-5 py-2 text-xs font-bold text-[#FFFDF9]"
              >
                回到首页
              </button>
            </section>
          )}

          {event && event.status !== 'revoked' && event.status !== 'expired' && (
            <>
              {/* Event Meta Ribbon */}
              <section className="paper-card rounded-[24px] p-4 space-y-3 bg-[#FFFDF9]">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0 ${statusMeta.cls}`}>
                    {statusMeta.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {event.locked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2 py-0.5 text-[10.5px] font-semibold text-[#7A6B60] whitespace-nowrap">
                        <Lock size={10} />
                        候选已锁定
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#5A4B43] whitespace-nowrap font-mono-receipt">
                      <Users size={10} />
                      {event.totalVoters} 票
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11.5px] text-[#5A4B43]">
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2">
                    <div className="text-[10px] text-[#8C7C72]">预计开饭</div>
                    <div className="font-bold font-mono-receipt mt-0.5">{formatDateTimeZh(event.mealAt)}</div>
                  </div>
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2">
                    <div className="text-[10px] text-[#8C7C72]">投票截止</div>
                    <div className="font-bold font-mono-receipt mt-0.5">{formatDateTimeZh(event.voteDeadlineAt)}</div>
                  </div>
                </div>

                {(event.area || event.budgetHint) && (
                  <div className="flex items-center flex-wrap gap-2 text-[11px] text-[#7A6B60]">
                    {event.area && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={11} className="text-[#E47D55]" />
                        {event.area}
                      </span>
                    )}
                    {event.budgetHint && (
                      <span className="inline-flex items-center gap-1">
                        <Wallet size={11} className="text-[#B57424]" />
                        {event.budgetHint}
                      </span>
                    )}
                  </div>
                )}

                {event.isOrganizer && effectiveShareToken && (
                  <div className="pt-1 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink()}
                      className="rounded-xl bg-[#FDF0E9] border border-[#F4C8B3] px-3 py-1.5 text-[11px] font-bold text-[#C65B32] inline-flex items-center gap-1 active:scale-95"
                    >
                      <Copy size={12} />
                      <span>复制邀请链接</span>
                    </button>
                    {event.status === 'voting' && (
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void handleCloseVoting()}
                        className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[11px] font-bold text-[#5A4B43] active:scale-95 disabled:opacity-50"
                      >
                        提前截止投票
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Decided Winner Banner */}
              {event.status === 'decided' && decidedCandidate && (
                <section className="rounded-[24px] bg-gradient-to-br from-[#FFF6EE] to-[#FDF0E9] border-2 border-[#E47D55] p-4 space-y-3 shadow-sm">
                  <div className="flex items-center gap-2 text-[#C65B32]">
                    <Crown size={18} />
                    <span className="text-xs font-bold tracking-wide">最终定店 · 就吃这家！</span>
                  </div>
                  <div>
                    <h2 className="font-serif-jp text-lg font-bold text-[#3B2F2A]">
                      {decidedCandidate.shopName}
                    </h2>
                    {decidedCandidate.recommendedNoodle && (
                      <p className="text-xs text-[#C65B32] font-semibold mt-0.5">
                        招牌推荐：{decidedCandidate.recommendedNoodle}
                      </p>
                    )}
                    {(decidedCandidate.address || decidedCandidate.area) && (
                      <p className="text-xs text-[#6B5B53] mt-1 flex items-center gap-1">
                        <MapPin size={12} className="shrink-0 text-[#E47D55]" />
                        <span>{decidedCandidate.address || decidedCandidate.area}</span>
                      </p>
                    )}
                  </div>

                  {/* Independent Navigation & Private Journaling (never writes back to meetup!) */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(() => {
                      const nav = buildNavUrls(decidedCandidate);
                      return (
                        <>
                          <a
                            href={nav.amap}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl bg-[#FFFDF9] border border-[#E6D4C2] px-3 py-2 text-[11.5px] font-bold text-[#3B2F2A] inline-flex items-center gap-1"
                          >
                            <Navigation size={12} className="text-[#E47D55]" />
                            <span>高德导航</span>
                            <ExternalLink size={10} className="opacity-60" />
                          </a>
                          <a
                            href={nav.apple}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl bg-[#FFFDF9] border border-[#E6D4C2] px-3 py-2 text-[11.5px] font-bold text-[#3B2F2A] inline-flex items-center gap-1"
                          >
                            <MapPin size={12} className="text-[#4E7552]" />
                            <span>Apple 地图</span>
                            <ExternalLink size={10} className="opacity-60" />
                          </a>
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyToClipboard(
                          `${decidedCandidate.shopName}｜${decidedCandidate.address || decidedCandidate.area || ''}`
                        );
                        onShowToast(ok ? '已复制店名与地址' : '复制失败');
                      }}
                      className="rounded-xl bg-[#FFFDF9] border border-[#E6D4C2] px-3 py-2 text-[11.5px] font-bold text-[#5A4B43] inline-flex items-center gap-1"
                    >
                      <Copy size={12} />
                      <span>复制地址</span>
                    </button>
                  </div>

                  <div className="pt-2 border-t border-[#F2CDB8] flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-[#7A6B60]">
                      吃完后各自私密记录，不回传活动页
                    </span>
                    <button
                      type="button"
                      onClick={() => onJournalDecidedShop(decidedCandidate)}
                      className="shrink-0 rounded-full bg-[#E47D55] px-3.5 py-1.5 text-xs font-bold text-[#FFFDF9] inline-flex items-center gap-1 active:scale-95"
                    >
                      <Utensils size={12} />
                      <span>记一碗</span>
                    </button>
                  </div>
                </section>
              )}

              {/* Tie / Pending Decision Prompt */}
              {event.status === 'pending_decision' && (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#EED09A] px-3.5 py-2.5 text-xs text-[#8A5A12]">
                  {event.isOrganizer
                    ? event.totalVoters === 0
                      ? '目前暂无好友投票，作为发起人可直接点选下方任意一家面馆确认定店。'
                      : isTie
                        ? '目前出现平票，请发起人结合大家偏好从下方点选最终定店。'
                        : '投票已截止，点击下方候选卡片的「选这家定店」即可锁定结果！'
                    : '投票已截止，等待发起人确认最终定店。'}
                </div>
              )}

              {/* Candidate Cards & Aggregated Tallies (ZERO voter list!) */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-1 text-[11px] text-[#8C7C72]">
                  <span className="font-semibold text-[#5A4B43]">
                    候选面馆（{event.candidates.length} 家）
                  </span>
                  <span>
                    {event.status === 'voting'
                      ? event.myVoteCandidateId
                        ? '已投 1 票 · 点其他家可改投'
                        : '匿名单选 · 点一家投票'
                      : '仅展示聚合票数'}
                  </span>
                </div>

                {event.candidates.map((cand) => {
                  const count = event.voteCounts[cand.id] ?? 0;
                  const pct = event.totalVoters > 0 ? Math.round((count / event.totalVoters) * 100) : 0;
                  const isMine = event.myVoteCandidateId === cand.id;
                  const isLeader = maxVotes > 0 && count === maxVotes;
                  const isWinner = event.decidedCandidateId === cand.id;

                  return (
                    <article
                      key={cand.id}
                      className={`paper-card rounded-[20px] p-3.5 space-y-2.5 transition-colors ${
                        isWinner
                          ? 'border-[#E47D55] bg-[#FFF8F3]'
                          : isMine
                            ? 'border-[#7A9A7E] bg-[#F7FBF7]'
                            : 'bg-[#FFFDF9]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                              {cand.shopName}
                            </h3>
                            {isWinner && (
                              <span className="rounded-full bg-[#E47D55] text-white px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                                已定店
                              </span>
                            )}
                            {!isWinner && isLeader && (
                              <span className="rounded-full bg-[#FFF7E0] border border-[#F0D68A] text-[#9E6E16] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                                {isTie ? '并列领先' : '当前领先'}
                              </span>
                            )}
                            {isMine && (
                              <span className="rounded-full bg-[#EEF4EE] border border-[#CBE0CD] text-[#4E7552] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                                我投了这家
                              </span>
                            )}
                          </div>

                          {cand.recommendedNoodle && (
                            <p className="text-[11.5px] text-[#C65B32] font-medium mt-0.5">
                              推荐面款：{cand.recommendedNoodle}
                            </p>
                          )}

                          <div className="mt-1 flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-[#8C7C72]">
                            {(cand.address || cand.area) && (
                              <span className="inline-flex items-center gap-0.5">
                                <MapPin size={10} />
                                {cand.address || cand.area}
                              </span>
                            )}
                            {cand.refCost && (
                              <span className="font-mono-receipt">参考人均 ¥{cand.refCost}</span>
                            )}
                            {cand.amapRating && (
                              <span className="font-mono-receipt">高德 {cand.amapRating.toFixed(1)}★</span>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono-receipt text-base font-bold text-[#3B2F2A]">
                            {count} 票
                          </div>
                          <div className="font-mono-receipt text-[10px] text-[#9C8D82]">
                            {pct}%
                          </div>
                        </div>
                      </div>

                      {/* Tally Progress Bar */}
                      <div className="h-2 rounded-full bg-[#F3ECE2] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isWinner ? 'bg-[#E47D55]' : isMine ? 'bg-[#6A916E]' : 'bg-[#D99A72]'
                          }`}
                          style={{ width: `${Math.max(count > 0 ? 8 : 0, pct)}%` }}
                        />
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        {event.status === 'voting' ? (
                          <button
                            type="button"
                            disabled={acting || isOffline}
                            onClick={() => void handleVote(cand.id)}
                            className={`rounded-full px-3.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition-transform disabled:opacity-45 ${
                              isMine
                                ? 'bg-[#EEF4EE] border border-[#CBE0CD] text-[#4E7552]'
                                : 'bg-[#E47D55] text-[#FFFDF9]'
                            }`}
                          >
                            {isMine ? <Check size={12} /> : <Vote size={12} />}
                            <span>
                              {isMine
                                ? '已投这家'
                                : event.myVoteCandidateId
                                  ? '改投这家'
                                  : '投这家一票'}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#9C8D82]">投票已结束</span>
                        )}

                        {event.isOrganizer &&
                          authToken &&
                          (event.status === 'voting' || event.status === 'pending_decision') && (
                            <button
                              type="button"
                              disabled={acting}
                              onClick={() => void handleDecide(cand.id)}
                              className="rounded-full bg-[#3B2F2A] text-[#FFFDF9] px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 disabled:opacity-45"
                            >
                              <CheckCircle2 size={12} />
                              <span>选这家定店</span>
                            </button>
                          )}
                      </div>
                    </article>
                  );
                })}
              </section>

              {/* Honest Privacy & Anonymous Deduplication Disclosure */}
              <section className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-[#7A6B60] leading-relaxed">
                <ShieldCheck size={14} className="text-[#4E7552] shrink-0 mt-0.5" />
                <span>
                  匿名轻量投票 · 同一浏览器仅计 1 票（截止前可改投），仅展示聚合票数不公开投票人名单；此机制用于正常防重复提交，不防刻意更换设备刷票。链接将于饭后 24 小时自动失效。
                </span>
              </section>

              {/* Organizer Danger Zone: Revoke */}
              {event.isOrganizer && authToken && (
                <section className="pt-1">
                  {!confirmRevoke ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(true)}
                      className="w-full rounded-2xl border border-[#EFCFD4] bg-[#FAEEF0]/60 py-2.5 text-xs font-bold text-[#A94A58] inline-flex items-center justify-center gap-1.5"
                    >
                      <Trash2 size={13} />
                      <span>撤销此次约饭投票（链接立即失效）</span>
                    </button>
                  ) : (
                    <div className="rounded-2xl border border-[#EFCFD4] bg-[#FAEEF0] p-3.5 space-y-2.5">
                      <p className="text-xs text-[#8F3946] font-semibold">
                        确认撤销？原投票链接将立即失效，所有候选快照与投票记录都会被清空。
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmRevoke(false)}
                          className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] py-2 text-xs font-bold text-[#5A4B43]"
                        >
                          先不撤销
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void handleRevoke()}
                          className="rounded-xl bg-[#C24C5C] py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          确认立即撤销
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
