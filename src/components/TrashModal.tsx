import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  getTrashedEntries,
  getTrashedWishes,
  purgeEntry,
  purgeWish,
  restoreEntry,
  restoreWish,
} from '../db/database';
import type { NoodleEntry, WishItem } from '../types/noodle';
import { AuthImage } from './AuthImage';

interface TrashModalProps {
  onClose: () => void;
  onChanged: (toastMsg?: string) => Promise<void> | void;
}

function formatExpiryMeta(purgeAfter?: number | null): { daysLeft: number; dateLabel: string } {
  const target = purgeAfter ?? Date.now() + 30 * 24 * 60 * 60 * 1000;
  const diffMs = Math.max(0, target - Date.now());
  const daysLeft = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  const d = new Date(target);
  const dateLabel = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { daysLeft, dateLabel };
}

export const TrashModal: React.FC<TrashModalProps> = ({ onClose, onChanged }) => {
  const [entries, setEntries] = useState<NoodleEntry[]>([]);
  const [wishes, setWishes] = useState<WishItem[]>([]);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    const [e, w] = await Promise.all([getTrashedEntries(), getTrashedWishes()]);
    setEntries(e);
    setWishes(w);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadTrash();
  }, [loadTrash]);

  const handleRestoreEntry = async (id: string) => {
    await restoreEntry(id);
    await loadTrash();
    await onChanged('已恢复到手账（默认仅自己可见）');
  };

  const handlePurgeEntry = async (id: string) => {
    await purgeEntry(id);
    setConfirmPurgeId(null);
    await loadTrash();
    await onChanged('已彻底删除该记录');
  };

  const handleRestoreWish = async (id: string) => {
    await restoreWish(id);
    await loadTrash();
    await onChanged('已恢复到想吃清单');
  };

  const handlePurgeWish = async (id: string) => {
    await purgeWish(id);
    setConfirmPurgeId(null);
    await loadTrash();
    await onChanged('已彻底删除该想吃记录');
  };

  const totalCount = entries.length + wishes.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#FAEEF0] border border-[#EFCFD4] flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-[#B45664]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">回收站（{totalCount}）</h2>
              <p className="text-[11px] text-[#8C7A6B]">删除的记录会安全保留 30 天，过期自动清空</p>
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

        <div className="rounded-xl bg-[#F4ECE1]/80 border border-[#E7D8C3] px-3 py-2 text-[11px] text-[#7A6A5B] mb-4">
          移入回收站的手账不计入碗数、花费和红黑榜，且已自动撤回公开发布；恢复后默认保持「仅自己可见」。
        </div>

        {loading ? (
          <p className="py-10 text-center text-[13px] text-[#8C7A6B]">加载回收站中…</p>
        ) : totalCount === 0 ? (
          <div className="rounded-2xl bg-white border border-[#EADBC8] p-6 text-center space-y-1.5">
            <Trash2 className="w-6 h-6 text-[#C4B4A3] mx-auto" />
            <p className="text-[13px] font-medium text-[#4A3B31]">回收站空空如也</p>
            <p className="text-[11px] text-[#9E8B7A]">手滑删掉的吃面记录和想吃清单都会先在这里等你 30 天</p>
          </div>
        ) : (
          <div className="space-y-4">
            {entries.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[12px] font-bold text-[#7A6A5B]">手账记录（{entries.length}）</h3>
                {entries.map((entry) => {
                  const exp = formatExpiryMeta(entry.purgeAfter);
                  const confirming = confirmPurgeId === `e:${entry.id}`;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-2xl bg-white border border-[#EADBC8] p-3 space-y-2"
                    >
                      <div className="flex items-start gap-2.5">
                        {entry.photos[0] && (
                          <AuthImage
                            src={entry.photos[0]}
                            alt={entry.noodleName}
                            className="w-14 h-14 rounded-xl object-cover shrink-0 border border-[#EFE5D7]"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-bold text-[#3D2E25] truncate">
                              {entry.noodleName}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[12px] font-bold text-[#C65B32] shrink-0">
                              <Star className="w-3.5 h-3.5 fill-[#E8A045] text-[#E8A045]" />
                              {entry.overallScore.toFixed(1)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8C7A6B] truncate">
                            {entry.shopName} · {entry.eatenAt}
                          </p>
                          <p className="text-[11px] text-[#B45664] mt-0.5">
                            剩余 {exp.daysLeft} 天（将于 {exp.dateLabel} 彻底清理）
                          </p>
                        </div>
                      </div>

                      {entry.note && (
                        <p className="text-[12px] text-[#6B5A4E] line-clamp-2 bg-[#FAF6F0] rounded-xl px-2.5 py-1.5">
                          {entry.note}
                        </p>
                      )}

                      {confirming ? (
                        <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] p-2.5 space-y-2">
                          <p className="text-[11px] text-[#9F1239] flex items-center gap-1 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>彻底删除后无法找回，旧设备也不会再把这条记录同步回来，确认吗？</span>
                          </p>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => setConfirmPurgeId(null)}
                              className="px-3 py-1 rounded-full bg-white border border-[#E5D5C0] text-[11px] text-[#5C493C]"
                            >
                              先留着
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePurgeEntry(entry.id)}
                              className="px-3 py-1 rounded-full bg-[#BE123C] text-white text-[11px] font-semibold"
                            >
                              确认彻底删除
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setConfirmPurgeId(`e:${entry.id}`)}
                            className="px-3 py-1.5 rounded-full border border-[#EBC4CA] text-[#B44A58] text-[11px] font-medium"
                          >
                            彻底删除
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRestoreEntry(entry.id)}
                            className="px-3.5 py-1.5 rounded-full bg-[#4D7452] text-white text-[11px] font-semibold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>恢复（仅自己可见）</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {wishes.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[12px] font-bold text-[#7A6A5B]">想吃清单（{wishes.length}）</h3>
                {wishes.map((wish) => {
                  const exp = formatExpiryMeta(wish.purgeAfter);
                  const confirming = confirmPurgeId === `w:${wish.id}`;
                  return (
                    <div
                      key={wish.id}
                      className="rounded-2xl bg-white border border-[#EADBC8] p-3 space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <Bookmark className="w-4 h-4 text-[#C65B32] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-bold text-[#3D2E25] truncate">
                            {wish.shopName} · {wish.recommendedNoodle}
                          </p>
                          <p className="text-[11px] text-[#B45664]">
                            剩余 {exp.daysLeft} 天（将于 {exp.dateLabel} 彻底清理）
                          </p>
                        </div>
                      </div>
                      {confirming ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmPurgeId(null)}
                            className="px-3 py-1 rounded-full bg-white border border-[#E5D5C0] text-[11px] text-[#5C493C]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePurgeWish(wish.id)}
                            className="px-3 py-1 rounded-full bg-[#BE123C] text-white text-[11px] font-semibold"
                          >
                            彻底删除
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmPurgeId(`w:${wish.id}`)}
                            className="px-3 py-1 rounded-full border border-[#EBC4CA] text-[#B44A58] text-[11px]"
                          >
                            彻底删除
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRestoreWish(wish.id)}
                            className="px-3 py-1 rounded-full bg-[#4D7452] text-white text-[11px] font-semibold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>恢复</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
