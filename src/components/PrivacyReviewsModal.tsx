import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Loader2,
  Lock,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  enqueueOfflineRevokeContribution,
  getSpaceContributions,
  removeLocalContribution,
  replaceSpaceContributions,
} from '../db/database';
import {
  apiDismissLegacyReviews,
  apiListMyContributions,
  apiRevokeAllContributions,
  apiRevokeContribution,
  type LegacyPendingReviewItem,
} from '../services/api';
import type { CloudSession, PublicContribution } from '../types/noodle';
import { AuthImage } from './AuthImage';

interface PrivacyReviewsModalProps {
  cloudSession: CloudSession | null;
  onClose: () => void;
  onOpenCloudAuth: () => void;
  onSelectEntry?: (entryId: string) => void;
  onChanged: () => void;
}

export const PrivacyReviewsModal: React.FC<PrivacyReviewsModalProps> = ({
  cloudSession,
  onClose,
  onOpenCloudAuth,
  onSelectEntry,
  onChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [activeList, setActiveList] = useState<PublicContribution[]>([]);
  const [revokedList, setRevokedList] = useState<PublicContribution[]>([]);
  const [legacyPending, setLegacyPending] = useState<LegacyPendingReviewItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAll, setBusyAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const localMirror = await getSpaceContributions();
    if (!cloudSession?.token || cloudSession.sessionLocked) {
      setActiveList(localMirror.filter((c) => !c.revokedAt));
      setRevokedList(localMirror.filter((c) => Boolean(c.revokedAt)));
      setLegacyPending([]);
      setLoading(false);
      return;
    }

    try {
      const res = await apiListMyContributions(cloudSession.token);
      await replaceSpaceContributions(res.active);
      const merged = await getSpaceContributions();
      setActiveList(merged.filter((c) => !c.revokedAt));
      setRevokedList(res.revoked);
      setLegacyPending(res.legacyPending);
    } catch {
      setActiveList(localMirror.filter((c) => !c.revokedAt));
      setNotice('当前离线，显示本机已缓存的公开记录；撤回操作会在联网后优先同步');
    } finally {
      setLoading(false);
    }
  }, [cloudSession]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRevokeOne = async (entryId: string) => {
    setBusyId(entryId);
    setNotice(null);
    try {
      if (!cloudSession?.token || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        await enqueueOfflineRevokeContribution(entryId);
        setNotice('已加入待撤回队列，恢复联网后将第一时间从云端撤回');
      } else {
        await apiRevokeContribution(cloudSession.token, entryId);
        await removeLocalContribution(entryId);
        setNotice('已撤回公开评价，原私密手账完整保留');
      }
      await loadData();
      onChanged();
    } catch {
      await enqueueOfflineRevokeContribution(entryId);
      setNotice('网络波动，已加入优先撤回队列，稍后自动完成撤回');
      await loadData();
      onChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeAll = async () => {
    if (!window.confirm('确认撤回所有已公开发布的评价吗？你的私人手账记录不会被删除。')) return;
    setBusyAll(true);
    setNotice(null);
    try {
      if (cloudSession?.token && (typeof navigator === 'undefined' || navigator.onLine)) {
        const res = await apiRevokeAllContributions(cloudSession.token);
        await replaceSpaceContributions([]);
        setNotice(`已撤回全部 ${res.revokedCount} 条公开评价`);
      } else {
        for (const item of activeList) {
          await enqueueOfflineRevokeContribution(item.entryId);
        }
        setNotice('离线状态下已将全部公开评价加入优先撤回队列');
      }
      await loadData();
      onChanged();
    } finally {
      setBusyAll(false);
    }
  };

  const handleDismissLegacyAll = async () => {
    if (!cloudSession?.token) return;
    setBusyAll(true);
    try {
      await apiDismissLegacyReviews(cloudSession.token);
      setLegacyPending([]);
      setNotice('已确认全部旧记录保持私密，不再提示');
      onChanged();
    } finally {
      setBusyAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-[#4D7452]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">隐私与已发布管理</h2>
              <p className="text-[11px] text-[#8C7A6B]">默认每碗面仅自己可见，公开内容随时可撤回</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EFE7DB] flex items-center justify-center text-[#7A6A5B]"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {notice && (
          <div className="mb-3 rounded-xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2 text-[12px] text-[#3B5F40]">
            {notice}
          </div>
        )}

        {!cloudSession || cloudSession.sessionLocked ? (
          <div className="rounded-2xl bg-white border border-[#EADBC8] p-5 text-center space-y-3">
            <Lock className="w-6 h-6 text-[#9E8B7A] mx-auto" />
            <p className="text-[13px] text-[#4A3B31]">
              当前未登录云端账号，所有手账和照片仅存在你的本机游客空间，没有任何公开数据。
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCloudAuth();
              }}
              className="px-4 py-2 rounded-full bg-[#C65B32] text-white text-[12px] font-semibold"
            >
              登录查看云端已发布评价
            </button>
          </div>
        ) : loading ? (
          <div className="py-10 flex items-center justify-center text-[#8C7A6B] gap-2 text-[13px]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在核对你的公开发布清单…</span>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Legacy v2-v3.2 paused reviews checklist */}
            {legacyPending.length > 0 && (
              <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3.5 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#B7791F] shrink-0 mt-0.5" />
                  <div className="text-[12px] text-[#6B4B19] leading-relaxed">
                    <p className="font-bold">
                      发现 {legacyPending.length} 条 v3.4 之前的旧版公开记录
                    </p>
                    <p className="text-[11px] mt-0.5">
                      为保护隐私，升级后已自动暂停对外展示。你可以点击单条进入手账重新选择公开范围，或一键保持私密。
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {legacyPending.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectEntry?.(item.id);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-white/80 border border-[#F0DFBE] text-left text-[12px]"
                    >
                      <span className="truncate text-[#3D2E25] font-medium">
                        {item.noodleName} · {item.shopName}
                      </span>
                      <span className="text-[11px] text-[#C65B32] shrink-0 ml-2">去核对 →</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busyAll}
                  onClick={handleDismissLegacyAll}
                  className="w-full py-2 rounded-xl bg-[#F6E6C4] text-[#6B4B19] text-[12px] font-semibold"
                >
                  全部保持私密（不再提醒）
                </button>
              </div>
            )}

            {/* Active published reviews */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[#3D2E25] flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-[#C65B32]" />
                  <span>当前对外可见（{activeList.length}）</span>
                </span>
                {activeList.length > 1 && (
                  <button
                    type="button"
                    disabled={busyAll}
                    onClick={handleRevokeAll}
                    className="text-[11px] text-[#B44A58] font-semibold underline"
                  >
                    全部撤回公开
                  </button>
                )}
              </div>

              {activeList.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#EADBC8] p-4 text-center space-y-1.5">
                  <CheckCircle2 className="w-5 h-5 text-[#4D7452] mx-auto" />
                  <p className="text-[13px] font-medium text-[#3D2E25]">
                    目前没有任何对外公开的评价
                  </p>
                  <p className="text-[11px] text-[#8C7A6B]">
                    想分享某碗神仙面时，可在该条手账详情页点击「分享给面友」
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeList.map((item) => (
                    <div
                      key={item.entryId}
                      className="rounded-2xl bg-white border border-[#EADBC8] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13px] font-bold text-[#3D2E25] truncate">
                              {item.noodleName}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#FDF0E9] text-[#C65B32] font-medium">
                              {item.scope === 'short_review' ? '公开短评' : '仅贡献评分'}
                            </span>
                            {item.pendingRevoke && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#FFF7ED] text-[#B7791F] border border-[#F0D6A8]">
                                待联网撤回
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8C7A6B] mt-0.5">{item.shopName}</p>
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[12px] font-bold text-[#C65B32] shrink-0">
                          <Star className="w-3.5 h-3.5 fill-[#E8A045] text-[#E8A045]" />
                          {item.overallScore.toFixed(1)}
                        </span>
                      </div>

                      {item.scope === 'short_review' && item.shortComment && (
                        <p className="text-[12px] text-[#5C493C] bg-[#FAF6F0] rounded-xl px-2.5 py-2">
                          {item.shortComment}
                        </p>
                      )}
                      {item.publicPhotoUrl && (
                        <AuthImage
                          src={item.publicPhotoUrl}
                          alt="公开配图"
                          className="w-20 h-16 rounded-lg object-cover border border-[#EADBC8]"
                        />
                      )}

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectEntry?.(item.entryId);
                          }}
                          className="text-[11px] text-[#7A6A5B] underline"
                        >
                          查看原手账
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.entryId || item.pendingRevoke}
                          onClick={() => handleRevokeOne(item.entryId)}
                          className="px-3 py-1.5 rounded-full border border-[#EBC4CA] bg-[#FFF5F6] text-[#B44A58] text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                        >
                          {busyId === item.entryId ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          <span>{item.pendingRevoke ? '已排入撤回队列' : '撤回公开'}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {revokedList.length > 0 && (
              <details className="rounded-2xl bg-[#F4ECE1]/70 border border-[#EADBC8] p-3">
                <summary className="text-[12px] font-medium text-[#7A6A5B] cursor-pointer">
                  已撤回记录（{revokedList.length}）
                </summary>
                <div className="mt-2 space-y-1.5">
                  {revokedList.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between text-[11px] text-[#8C7A6B] bg-white/70 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="truncate">
                        {r.noodleName} · {r.shopName}
                      </span>
                      <span className="shrink-0 ml-2">已撤回</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
