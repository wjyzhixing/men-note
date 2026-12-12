import React, { useState } from 'react';
import { Check, CloudUpload, Loader2, ShieldCheck, Sparkles, X } from 'lucide-react';
import { mergeGuestItemsIntoAccount } from '../db/database';
import type { NoodleEntry, WishItem } from '../types/noodle';

interface GuestMergeModalProps {
  targetSpaceId: string;
  accountLabel: string;
  guestEntries: NoodleEntry[];
  guestWishes: WishItem[];
  hasGuestDraft: boolean;
  onClose: () => void;
  onMerged: (summary: { mergedEntries: number; mergedWishes: number; mergedDraft: boolean }) => Promise<void> | void;
}

export const GuestMergeModal: React.FC<GuestMergeModalProps> = ({
  targetSpaceId,
  accountLabel,
  guestEntries,
  guestWishes,
  hasGuestDraft,
  onClose,
  onMerged,
}) => {
  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(
    () => new Set(guestEntries.map((e) => e.id))
  );
  const [selectedWishes, setSelectedWishes] = useState<Set<string>>(
    () => new Set(guestWishes.map((w) => w.id))
  );
  const [includeDraft, setIncludeDraft] = useState(hasGuestDraft);
  const [merging, setMerging] = useState(false);

  const toggleEntry = (id: string) => {
    setSelectedEntries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleWish = (id: string) => {
    setSelectedWishes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleMerge = async () => {
    setMerging(true);
    try {
      const res = await mergeGuestItemsIntoAccount(targetSpaceId, {
        entryIds: Array.from(selectedEntries),
        wishIds: Array.from(selectedWishes),
        includeDraft,
      });
      await onMerged(res);
      onClose();
    } finally {
      setMerging(false);
    }
  };

  const totalSelected = selectedEntries.size + selectedWishes.size + (includeDraft ? 1 : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[86vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#FDF0E9] border border-[#F5D2C1] flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#C65B32]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">发现本机游客手账</h2>
              <p className="text-[11px] text-[#8C7A6B]">
                是否把本机游客记录合并到账号「{accountLabel}」？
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

        <div className="rounded-xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2 text-[11px] text-[#3B5F40] flex items-start gap-1.5">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            合并采用幂等防重保护，且全部默认为「仅自己可见」。若选暂不合并，游客数据会继续安静留在游客空间。
          </span>
        </div>

        {guestEntries.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[12px] font-bold text-[#5C493C]">
              游客吃面手账（已选 {selectedEntries.size}/{guestEntries.length}）
            </p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {guestEntries.map((e) => {
                const checked = selectedEntries.has(e.id);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => toggleEntry(e.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left text-[12px] ${
                      checked
                        ? 'bg-white border-[#C65B32]'
                        : 'bg-[#F5EFE6] border-[#EADBC8] opacity-70'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#3D2E25] truncate">{e.noodleName}</p>
                      <p className="text-[10px] text-[#8C7A6B] truncate">
                        {e.shopName} · {e.overallScore.toFixed(1)}分 · {e.eatenAt}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ml-2 ${
                        checked ? 'bg-[#C65B32] text-white' : 'border border-[#C9B7A2]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {guestWishes.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[12px] font-bold text-[#5C493C]">
              游客想吃清单（已选 {selectedWishes.size}/{guestWishes.length}）
            </p>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {guestWishes.map((w) => {
                const checked = selectedWishes.has(w.id);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => toggleWish(w.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left text-[12px] ${
                      checked
                        ? 'bg-white border-[#C65B32]'
                        : 'bg-[#F5EFE6] border-[#EADBC8] opacity-70'
                    }`}
                  >
                    <span className="truncate text-[#3D2E25]">
                      {w.shopName} · {w.recommendedNoodle}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ml-2 ${
                        checked ? 'bg-[#C65B32] text-white' : 'border border-[#C9B7A2]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasGuestDraft && (
          <label className="flex items-center gap-2 text-[12px] text-[#5C493C] cursor-pointer">
            <input
              type="checkbox"
              checked={includeDraft}
              onChange={(e) => setIncludeDraft(e.target.checked)}
              className="accent-[#C65B32]"
            />
            <span>一并带入本机未完成的吃面草稿</span>
          </label>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-full border border-[#E5D5C0] bg-white text-[#6B5A4E] text-[12px] font-semibold"
          >
            暂不合并
          </button>
          <button
            type="button"
            disabled={merging || totalSelected === 0}
            onClick={handleMerge}
            className="flex-1 py-2.5 rounded-full bg-[#C65B32] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {merging ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CloudUpload className="w-4 h-4" />
            )}
            <span>合并所选并同步到云端</span>
          </button>
        </div>
      </div>
    </div>
  );
};
