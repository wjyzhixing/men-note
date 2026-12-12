import React, { useState } from 'react';
import { AlertTriangle, Cloud, Copy, Loader2, Smartphone, X } from 'lucide-react';
import { resolveSyncConflict } from '../services/sync';
import type { NoodleEntry, SyncConflictItem, WishItem } from '../types/noodle';

interface SyncConflictModalProps {
  conflicts: SyncConflictItem[];
  onClose: () => void;
  onResolved: () => Promise<void> | void;
}

function describeRecord(
  entityType: 'entry' | 'wish',
  rec: NoodleEntry | WishItem
): { title: string; sub: string; detail: string; status?: string } {
  if (entityType === 'entry') {
    const e = rec as NoodleEntry;
    return {
      title: e.noodleName || '（无名称记录）',
      sub: `${e.shopName || '未知面馆'} · ${e.overallScore?.toFixed?.(1) ?? '0.0'}分 · ${e.eatenAt || ''}`,
      detail: e.note || '（无手账文字）',
      status: e.deletedAt ? '已在云端彻底删除' : e.trashedAt ? '已在云端移入回收站' : undefined,
    };
  }
  const w = rec as WishItem;
  return {
    title: w.shopName || '（无名称想吃）',
    sub: w.recommendedNoodle || '招牌面',
    detail: w.memo || '（无备注）',
    status: w.deletedAt ? '已在云端彻底删除' : w.trashedAt ? '已在云端移入回收站' : undefined,
  };
}

export const SyncConflictModal: React.FC<SyncConflictModalProps> = ({
  conflicts,
  onClose,
  onResolved,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleResolve = async (
    item: SyncConflictItem,
    choice: 'keep-local' | 'take-cloud' | 'save-as-new'
  ) => {
    setBusyId(item.id);
    try {
      await resolveSyncConflict(item, choice);
      await onResolved();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#FFF7ED] border border-[#F0D6A8] flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-[#B7791F]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">
                多端同步冲突处理（{conflicts.length}）
              </h2>
              <p className="text-[11px] text-[#8C7A6B]">
                我们不会默默覆盖你的修改，请你亲自决定保留哪一份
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

        {conflicts.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#EADBC8] p-5 text-center text-[13px] text-[#4D7452]">
            所有同步冲突都已处理完毕！
          </div>
        ) : (
          <div className="space-y-3">
            {conflicts.map((item) => {
              const localInfo = describeRecord(item.entityType, item.localSnapshot);
              const serverInfo = describeRecord(item.entityType, item.serverSnapshot);
              const isPurged = item.reason === 'purged_on_server';
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-white border border-[#EADBC8] p-3.5 space-y-3"
                >
                  <div className="text-[12px] font-semibold text-[#9A6315]">
                    {item.reason === 'purged_on_server'
                      ? '另一台设备已彻底删除该记录，但本机仍有修改'
                      : item.reason === 'trashed_on_server'
                        ? '另一台设备已将其移入回收站，本机同时做了编辑'
                        : '本机与云端同时修改了这条记录'}
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <div className="rounded-xl bg-[#FDF7F2] border border-[#F5D2C1] p-2.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-[#C65B32]">
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>本机版本</span>
                      </div>
                      <p className="text-[12px] font-semibold text-[#3D2E25]">{localInfo.title}</p>
                      <p className="text-[11px] text-[#8C7A6B]">{localInfo.sub}</p>
                      <p className="text-[11px] text-[#5C493C] line-clamp-2">{localInfo.detail}</p>
                    </div>

                    <div className="rounded-xl bg-[#F4F7F4] border border-[#CBE0CD] p-2.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-[#4D7452]">
                        <Cloud className="w-3.5 h-3.5" />
                        <span>云端版本</span>
                        {serverInfo.status && (
                          <span className="ml-1 px-1.5 py-0.2 rounded bg-white text-[#B45664] text-[10px]">
                            {serverInfo.status}
                          </span>
                        )}
                      </div>
                      {!isPurged && (
                        <>
                          <p className="text-[12px] font-semibold text-[#3D2E25]">
                            {serverInfo.title}
                          </p>
                          <p className="text-[11px] text-[#8C7A6B]">{serverInfo.sub}</p>
                          <p className="text-[11px] text-[#5C493C] line-clamp-2">
                            {serverInfo.detail}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {!isPurged && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(item, 'keep-local')}
                        className="flex-1 py-2 rounded-full bg-[#C65B32] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        保留本机改动
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleResolve(item, 'take-cloud')}
                      className="flex-1 py-2 rounded-full border border-[#CBE0CD] bg-[#EEF4EE] text-[#3B5F40] text-[11px] font-semibold disabled:opacity-50"
                    >
                      {isPurged ? '同意删除' : '采用云端版本'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleResolve(item, isPurged ? 'keep-local' : 'save-as-new')}
                      className="w-full py-2 rounded-full border border-[#E5D5C0] bg-[#FAF6F0] text-[#5C493C] text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{isPurged ? '将本机改动另存为新记录' : '保留两份（本机另存为新记录）'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
