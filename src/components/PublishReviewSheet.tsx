import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  enqueueOfflineRevokeContribution,
  removeLocalContribution,
  upsertLocalContribution,
} from '../db/database';
import { apiPublishContribution, apiRevokeContribution } from '../services/api';
import type {
  CloudSession,
  NoodleEntry,
  PublicContribution,
  PublicContributionScope,
} from '../types/noodle';
import { CATEGORY_MAP } from '../types/noodle';
import { AuthImage } from './AuthImage';

interface PublishReviewSheetProps {
  entry: NoodleEntry;
  existingContribution?: PublicContribution | null;
  cloudSession: CloudSession | null;
  onClose: () => void;
  onOpenCloudAuth: () => void;
  onSyncNeeded: () => Promise<void>;
  onPublished: (contribution: PublicContribution) => void;
  onRevoked: (entryId: string, offlineQueued: boolean) => void;
}

function maskNicknamePreview(name?: string): string {
  const chars = Array.from((name || '').trim());
  if (chars.length === 0) return '面*';
  if (chars.length <= 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(Math.min(2, chars.length - 2))}${chars[chars.length - 1]}`;
}

export const PublishReviewSheet: React.FC<PublishReviewSheetProps> = ({
  entry,
  existingContribution,
  cloudSession,
  onClose,
  onOpenCloudAuth,
  onSyncNeeded,
  onPublished,
  onRevoked,
}) => {
  const isActivePublished = Boolean(
    existingContribution && !existingContribution.revokedAt && !existingContribution.pendingRevoke
  );

  const [scope, setScope] = useState<PublicContributionScope>(
    isActivePublished && existingContribution?.scope === 'short_review'
      ? 'short_review'
      : 'score_only'
  );
  // PRD R1: Short comment box ALWAYS starts blank for new publishes; NEVER auto-fills private diary note!
  const [shortComment, setShortComment] = useState<string>(
    isActivePublished ? existingContribution?.shortComment || '' : ''
  );
  // Selected photo index from entry.photos (null = no photo; 'keep' = keep existing published photo)
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState<number | 'keep' | null>(
    isActivePublished && existingContribution?.publicPhotoUrl ? 'keep' : null
  );
  const [submitting, setSubmitting] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canPublish = !entry.isHomemade && !entry.isSample && Boolean(entry.poiId);
  const catMeta = CATEGORY_MAP[entry.category];
  const maskedAuthor = useMemo(
    () => maskNicknamePreview(cloudSession?.user.nickname || cloudSession?.user.username),
    [cloudSession]
  );

  const previewPhoto = useMemo(() => {
    if (scope !== 'short_review') return undefined;
    if (selectedPhotoIdx === 'keep') return existingContribution?.publicPhotoUrl;
    if (typeof selectedPhotoIdx === 'number') return entry.photos[selectedPhotoIdx];
    return undefined;
  }, [scope, selectedPhotoIdx, entry.photos, existingContribution?.publicPhotoUrl]);

  const handlePublish = async () => {
    if (!cloudSession?.token || cloudSession.sessionLocked) {
      onOpenCloudAuth();
      return;
    }
    if (!canPublish) {
      setErrorMsg('请先编辑这碗面并绑定具体面馆（POI），才能分享给面友哦');
      return;
    }
    const trimmed = shortComment.trim();
    if (scope === 'short_review' && trimmed.length === 0 && !previewPhoto) {
      setErrorMsg('选择「公开短评」时请写一句 140 字以内的简评，或改选「仅贡献评分」');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      // Ensure entry exists on server before publishing snapshot
      if (entry.dirty || !entry.serverVersion) {
        await onSyncNeeded();
      }

      const payload: Parameters<typeof apiPublishContribution>[1] = {
        entryId: entry.id,
        scope,
        shortComment: scope === 'short_review' ? trimmed.slice(0, 140) : '',
        poiId: entry.poiId,
        shopName: entry.shopName,
        noodleName: entry.noodleName,
        category: entry.category,
        overallScore: entry.overallScore,
      };

      if (scope === 'short_review') {
        if (selectedPhotoIdx === 'keep' && existingContribution?.publicPhotoUrl) {
          payload.keepExistingPhoto = true;
        } else if (typeof selectedPhotoIdx === 'number') {
          const chosen = entry.photos[selectedPhotoIdx];
          if (chosen?.startsWith('data:image/')) {
            payload.photoDataUrl = chosen;
          } else if (chosen) {
            payload.sourcePhotoUrl = chosen;
          }
        }
      }

      const { contribution } = await apiPublishContribution(cloudSession.token, payload);
      await upsertLocalContribution(contribution);
      onPublished(contribution);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '发布失败，请检查网络后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    if (!cloudSession?.token || cloudSession.sessionLocked) {
      onOpenCloudAuth();
      return;
    }
    setRevoking(true);
    setErrorMsg(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineRevokeContribution(entry.id);
        onRevoked(entry.id, true);
        onClose();
        return;
      }
      await apiRevokeContribution(cloudSession.token, entry.id);
      await removeLocalContribution(entry.id);
      onRevoked(entry.id, false);
      onClose();
    } catch {
      // Queue offline revoke if network dropped mid-request (AC03)
      await enqueueOfflineRevokeContribution(entry.id);
      onRevoked(entry.id, true);
      onClose();
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#FDF0E9] border border-[#F5D2C1] flex items-center justify-center">
              <Globe className="w-4 h-4 text-[#C65B32]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">
                {isActivePublished ? '管理已公开的面友评价' : '分享给面友参考'}
              </h2>
              <p className="text-[11px] text-[#8C7A6B]">
                手账正文、同行人、价格与未选照片永远仅你自己可见
              </p>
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

        {!cloudSession || cloudSession.sessionLocked ? (
          <div className="rounded-2xl bg-white border border-[#EADBC8] p-4 text-center space-y-3 my-3">
            <Lock className="w-6 h-6 text-[#C65B32] mx-auto" />
            <p className="text-[13px] text-[#4A3B31] font-medium">
              登录后才能把评分或短评发布到附近面馆的「面友参考」哦
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCloudAuth();
              }}
              className="px-4 py-2 rounded-full bg-[#C65B32] text-white text-[13px] font-semibold"
            >
              前往登录账号
            </button>
          </div>
        ) : !canPublish ? (
          <div className="rounded-2xl bg-[#FFF7ED] border border-[#F5D2C1] p-4 text-[13px] text-[#7A4A2E] space-y-1.5 my-3">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 text-[#C65B32]" />
              <span>这条记录暂不支持公开发布</span>
            </div>
            <p className="text-[12px] text-[#8C6A54]">
              {entry.isHomemade
                ? '自己在家做的面仅限私人珍藏，不会展示到探店评价中。'
                : '请先在编辑页从「附近面馆」绑定具体店铺位置，再分享给面友参考。'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Two-tier scope selector */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setScope('score_only')}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  scope === 'score_only'
                    ? 'bg-white border-[#C65B32] ring-2 ring-[#C65B32]/15'
                    : 'bg-[#F5EFE6] border-[#EADBC8]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[13px] font-bold text-[#3D2E25]">仅贡献评分</span>
                  {scope === 'score_only' && <Check className="w-4 h-4 text-[#C65B32]" />}
                </div>
                <p className="text-[11px] text-[#8C7A6B] leading-snug">
                  仅计入该店均分，不展示文字和照片
                </p>
              </button>

              <button
                type="button"
                onClick={() => setScope('short_review')}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  scope === 'short_review'
                    ? 'bg-white border-[#C65B32] ring-2 ring-[#C65B32]/15'
                    : 'bg-[#F5EFE6] border-[#EADBC8]'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[13px] font-bold text-[#3D2E25]">公开一条短评</span>
                  {scope === 'short_review' && <Check className="w-4 h-4 text-[#C65B32]" />}
                </div>
                <p className="text-[11px] text-[#8C7A6B] leading-snug">
                  单独写 140 字内简评，可选 0~1 张图
                </p>
              </button>
            </div>

            {scope === 'short_review' && (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[12px] font-semibold text-[#5C493C]">
                      给面友的一句话短评（独立于私密手账）
                    </label>
                    <span className="text-[11px] text-[#9E8B7A]">{shortComment.length}/140</span>
                  </div>
                  <textarea
                    value={shortComment}
                    onChange={(e) => setShortComment(e.target.value.slice(0, 140))}
                    rows={3}
                    placeholder="例如：汤底浓而不腻，半熟溏心蛋很赞，饭点排队约15分钟…"
                    className="w-full rounded-2xl bg-white border border-[#E5D5C0] px-3.5 py-2.5 text-[13px] text-[#3D2E25] placeholder:text-[#B8A695] focus:outline-none focus:border-[#C65B32]"
                  />
                </div>

                {/* Optional max-1 photo picker */}
                {entry.photos.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#5C493C] flex items-center gap-1">
                        <ImageIcon className="w-3.5 h-3.5 text-[#C65B32]" />
                        选择公开配图（最多 1 张，默认不附带）
                      </span>
                      {selectedPhotoIdx !== null && (
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoIdx(null)}
                          className="text-[11px] text-[#C65B32] underline"
                        >
                          取消附带图片
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {entry.photos.map((photo, idx) => {
                        const selected = selectedPhotoIdx === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedPhotoIdx(selected ? null : idx)}
                            className={`relative w-16 h-16 shrink-0 rounded-xl overflow-hidden border-2 transition-all ${
                              selected ? 'border-[#C65B32] scale-[0.98]' : 'border-transparent opacity-80'
                            }`}
                          >
                            <AuthImage src={photo} alt={`图${idx + 1}`} className="w-full h-full object-cover" />
                            {selected && (
                              <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#C65B32] text-white flex items-center justify-center">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-[#9E7C5D]">
                      提示：公开配图会生成独立副本，请确认画面不含人脸、小票信息或定位水印；撤回后立即失效。
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Live "What others will see" Preview */}
            <div className="rounded-2xl bg-white border border-dashed border-[#D8C3AA] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8C7A6B]">
                <Eye className="w-3.5 h-3.5 text-[#C65B32]" />
                <span>大家会看到这些（公开快照预览）</span>
              </div>

              {scope === 'score_only' ? (
                <div className="rounded-xl bg-[#FAF6F0] px-3 py-2.5 text-[12px] text-[#5C493C]">
                  仅将 <strong className="text-[#C65B32]">{entry.overallScore.toFixed(1)} 分</strong> 计入「{entry.shopName}」的面友综合均分；不会展示你的昵称、菜名、日记或任何照片。
                </div>
              ) : (
                <div className="rounded-xl bg-[#FAF6F0] p-3 space-y-2">
                  <div className="flex items-center justify-between text-[12px]">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[#3D2E25]">{maskedAuthor}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white border border-[#E5D5C0] text-[#7A6A5B]">
                        {catMeta?.shortLabel || '面食'}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-0.5 font-bold text-[#C65B32]">
                      <Star className="w-3.5 h-3.5 fill-[#E8A045] text-[#E8A045]" />
                      {entry.overallScore.toFixed(1)}
                    </span>
                  </div>
                  <div className="text-[12px] font-medium text-[#5C493C]">
                    {entry.noodleName} · {entry.shopName}
                  </div>
                  {shortComment.trim() ? (
                    <p className="text-[12px] text-[#4A3B31] leading-relaxed">{shortComment.trim()}</p>
                  ) : (
                    <p className="text-[11px] italic text-[#A99786]">（尚未填写公开短评）</p>
                  )}
                  {previewPhoto && (
                    <AuthImage
                      src={previewPhoto}
                      alt="公开配图预览"
                      className="w-24 h-20 rounded-lg object-cover border border-[#EADBC8]"
                    />
                  )}
                </div>
              )}

              <div className="flex items-center gap-1 text-[11px] text-[#6B8068]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>之后修改私人手账不会自动改写这条公开评价，你随时可以一键撤回。</span>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3 py-2 text-[12px] text-[#BE123C]">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              {isActivePublished && (
                <button
                  type="button"
                  disabled={revoking || submitting}
                  onClick={handleRevoke}
                  className="px-3.5 py-2.5 rounded-full border border-[#EBC4CA] bg-[#FFF5F6] text-[#B44A58] text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {revoking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>撤回公开</span>
                </button>
              )}
              <button
                type="button"
                disabled={submitting || revoking}
                onClick={handlePublish}
                className="flex-1 py-2.5 rounded-full bg-[#C65B32] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isActivePublished ? '更新公开快照' : '确认公开发布'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
