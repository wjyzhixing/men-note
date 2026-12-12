import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  MapPin,
  RotateCcw,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { LocationSuggestion, NoodleEntry, WishItem } from '../types/noodle';
import {
  batchBindLocation,
  undoLocationBind,
  type LocationBindUndoSnapshot,
} from '../db/database';
import { apiSearchLocations } from '../services/api';
import { extractCityLabel } from '../utils/shopIndex';

interface LocationBackfillModalProps {
  open: boolean;
  pendingEntries: NoodleEntry[];
  pendingWishes: WishItem[];
  onClose: () => void;
  onChanged: (msg: string) => Promise<void>;
}

export const LocationBackfillModal: React.FC<LocationBackfillModalProps> = ({
  open,
  pendingEntries,
  pendingWishes,
  onClose,
  onChanged,
}) => {
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [selectedWishIds, setSelectedWishIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [cityHint, setCityHint] = useState('');
  const [candidates, setCandidates] = useState<LocationSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [binding, setBinding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastUndo, setLastUndo] = useState<LocationBindUndoSnapshot | null>(null);

  const groupedShopNames = useMemo(() => {
    const names = new Set<string>();
    for (const e of pendingEntries) names.add(e.shopName.trim());
    for (const w of pendingWishes) names.add(w.shopName.trim());
    return Array.from(names).filter(Boolean);
  }, [pendingEntries, pendingWishes]);

  if (!open) return null;

  const totalSelected = selectedEntryIds.length + selectedWishIds.length;

  const selectByShopName = (name: string) => {
    setSelectedEntryIds(
      pendingEntries.filter((e) => e.shopName.trim() === name).map((e) => e.id)
    );
    setSelectedWishIds(
      pendingWishes.filter((w) => w.shopName.trim() === name).map((w) => w.id)
    );
    setQuery(name);
    setCandidates([]);
    setErrorMsg(null);
  };

  const toggleEntry = (id: string) => {
    setSelectedEntryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleWish = (id: string) => {
    setSelectedWishIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await apiSearchLocations(query.trim(), cityHint.trim() || undefined);
      setCandidates(res.items);
      if (res.items.length === 0) {
        setErrorMsg('没找到匹配的分店候选，可以加上城市或路名再试试');
      }
    } catch {
      setErrorMsg('位置搜索服务暂时不可用，稍后再试哦');
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmBind = async (cand: LocationSuggestion) => {
    if (totalSelected === 0) {
      setErrorMsg('请先在上方勾选要补全位置的记录（仅补全你勾选的项目）');
      return;
    }
    setBinding(true);
    setErrorMsg(null);
    try {
      const snap = await batchBindLocation({
        entryIds: selectedEntryIds,
        wishIds: selectedWishIds,
        poiId: cand.id,
        address: cand.address || cand.title,
        city: extractCityLabel(cand.city, cand.address) || cand.city,
        lat: cand.lat,
        lng: cand.lng,
      });
      setLastUndo(snap);
      setSelectedEntryIds([]);
      setSelectedWishIds([]);
      setCandidates([]);
      await onChanged(
        `已为选中的 ${snap.entries.length + snap.wishes.length} 条记录补全分店位置「${cand.title}」`
      );
    } catch {
      setErrorMsg('补全位置时出错，请重试');
    } finally {
      setBinding(false);
    }
  };

  const handleUndo = async () => {
    if (!lastUndo) return;
    setBinding(true);
    try {
      await undoLocationBind(lastUndo);
      setLastUndo(null);
      await onChanged('已撤销刚才的位置绑定');
    } finally {
      setBinding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="待补位置门店"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[88dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div>
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
              待补位置（{pendingEntries.length + pendingWishes.length} 条）
            </h2>
            <p className="text-[10.5px] text-[#8C7C72]">
              确认后仅补全勾选记录 · 在家自煮不落点也不在此显示
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭待补位置"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3.5 safe-bottom">
          {lastUndo && (
            <div className="rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#3B5F40]">
              <span>
                已补全 {lastUndo.entries.length + lastUndo.wishes.length} 条记录的位置
              </span>
              <button
                type="button"
                disabled={binding}
                onClick={handleUndo}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#CBE0CD] px-2.5 py-1 text-[11px] font-bold text-[#4E7552]"
              >
                <RotateCcw size={11} />
                撤销绑定
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2 text-xs text-[#9E4250]">
              {errorMsg}
            </div>
          )}

          {pendingEntries.length === 0 && pendingWishes.length === 0 ? (
            <div className="paper-card rounded-[20px] p-6 text-center text-xs text-[#6B5B53]">
              太棒了！所有外出吃面记录和想吃清单都已有地图坐标啦 ✨
            </div>
          ) : (
            <>
              {/* Quick shop-name chips to batch-select matching records */}
              {groupedShopNames.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[#8C7C72]">
                    第 1 步：点选同名门店或逐条勾选（已选 {totalSelected} 条）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {groupedShopNames.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => selectByShopName(name)}
                        className="rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#5A4B43] active:scale-95"
                      >
                        选中「{name}」
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Checkable unlocated entries & wishes */}
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                {pendingEntries.map((e) => {
                  const checked = selectedEntryIds.includes(e.id);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => toggleEntry(e.id)}
                      className={`w-full rounded-xl px-3 py-2 text-left border flex items-center gap-2.5 text-xs ${
                        checked
                          ? 'bg-[#FDF0E9] border-[#E47D55]'
                          : 'bg-[#FFFDF9] border-[#EAE0D2]'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare size={15} className="text-[#E47D55] shrink-0" />
                      ) : (
                        <Square size={15} className="text-[#B5A79D] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#3B2F2A] truncate">
                          {e.shopName} · {e.noodleName}
                        </div>
                        <div className="text-[10.5px] text-[#8C7C72]">
                          手账 · {e.eatenAt}
                          {e.shopCity ? ` · ${e.shopCity}` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {pendingWishes.map((w) => {
                  const checked = selectedWishIds.includes(w.id);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => toggleWish(w.id)}
                      className={`w-full rounded-xl px-3 py-2 text-left border flex items-center gap-2.5 text-xs ${
                        checked
                          ? 'bg-[#FFF8EB] border-[#E2AC44]'
                          : 'bg-[#FFFDF9] border-[#EAE0D2]'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare size={15} className="text-[#D4942A] shrink-0" />
                      ) : (
                        <Square size={15} className="text-[#B5A79D] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#3B2F2A] truncate">
                          {w.shopName}
                          {w.recommendedNoodle ? ` · ${w.recommendedNoodle}` : ''}
                        </div>
                        <div className="text-[10.5px] text-[#8C7C72]">
                          想吃清单{w.area ? ` · ${w.area}` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Search candidates */}
              <form onSubmit={handleSearch} className="paper-card rounded-[20px] p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold text-[#3B2F2A]">
                  第 2 步：搜索并核对具体分店名、城市与地址
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={cityHint}
                    onChange={(e) => setCityHint(e.target.value)}
                    placeholder="城市"
                    className="w-20 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                  />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="输入分店名或地址搜索候选…"
                    className="flex-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="shrink-0 rounded-xl bg-[#E47D55] px-3 py-2 text-xs font-bold text-white inline-flex items-center gap-1"
                  >
                    <Search size={12} />
                    {searching ? '搜索中' : '搜索'}
                  </button>
                </div>

                {candidates.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
                    {candidates.map((cand) => (
                      <div
                        key={cand.id}
                        className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#3B2F2A] truncate">
                            {cand.title}
                          </div>
                          <div className="text-[10.5px] text-[#8C7C72] truncate flex items-center gap-1 mt-0.5">
                            <MapPin size={10} className="text-[#E47D55] shrink-0" />
                            <span>
                              {[cand.city, cand.district, cand.address].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={binding || totalSelected === 0}
                          onClick={() => handleConfirmBind(cand)}
                          className="shrink-0 rounded-full bg-[#4E7552] px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-45"
                        >
                          绑定所选
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
