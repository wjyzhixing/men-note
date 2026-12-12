import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Clock,
  MapPin,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { LocationSuggestion, WishDraftPrefill, WishItem } from '../types/noodle';
import { apiSearchLocations } from '../services/api';
import {
  checkDuplicateWish,
  extractCityLabel,
  isGenericWishDish,
} from '../utils/shopIndex';

interface WishFormSheetProps {
  open: boolean;
  prefill: WishDraftPrefill | null;
  existingWishes: WishItem[];
  onClose: () => void;
  onSaveWish: (wish: WishItem) => Promise<void>;
  onJumpToExistingWish?: (wish: WishItem) => void;
}

const SOURCE_PRESETS = ['AI 选面推荐', '附近找面发现', '小红书种草', '朋友安利', '路过偶遇'];

function makeWishId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wish-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const WishFormSheet: React.FC<WishFormSheetProps> = ({
  open,
  prefill,
  existingWishes,
  onClose,
  onSaveWish,
  onJumpToExistingWish,
}) => {
  const editingWish = prefill?.editingWish ?? null;

  const [shopName, setShopName] = useState('');
  const [recommendedNoodle, setRecommendedNoodle] = useState('');
  const [recommendReason, setRecommendReason] = useState('');
  const [memo, setMemo] = useState('');
  const [source, setSource] = useState('小红书种草');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');
  const [tel, setTel] = useState('');
  const [poiId, setPoiId] = useState<string | undefined>(undefined);
  const [lat, setLat] = useState<number | undefined>(undefined);
  const [lng, setLng] = useState<number | undefined>(undefined);
  const [refCostStr, setRefCostStr] = useState('');
  const [refOpenTime, setRefOpenTime] = useState('');
  const [infoUpdatedAt, setInfoUpdatedAt] = useState<number | undefined>(undefined);

  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [branchQuery, setBranchQuery] = useState('');
  const [branchResults, setBranchResults] = useState<LocationSuggestion[]>([]);
  const [searchingBranch, setSearchingBranch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setBranchPickerOpen(false);
    setBranchResults([]);

    if (editingWish) {
      setShopName(editingWish.shopName);
      setRecommendedNoodle(
        isGenericWishDish(editingWish.recommendedNoodle) ? '' : editingWish.recommendedNoodle
      );
      setRecommendReason(editingWish.recommendReason ?? '');
      setMemo(editingWish.memo ?? '');
      setSource(editingWish.source ?? '小红书种草');
      setCity(extractCityLabel(editingWish.city, editingWish.address));
      setArea(editingWish.area ?? '');
      setAddress(editingWish.address ?? '');
      setTel(editingWish.tel ?? '');
      setPoiId(editingWish.poiId);
      setLat(editingWish.lat);
      setLng(editingWish.lng);
      setRefCostStr(
        typeof editingWish.refCost === 'number' && editingWish.refCost > 0
          ? String(editingWish.refCost)
          : ''
      );
      setRefOpenTime(editingWish.refOpenTime ?? '');
      setInfoUpdatedAt(editingWish.infoUpdatedAt);
      setBranchQuery(editingWish.shopName);
      return;
    }

    const p = prefill ?? {};
    setShopName(p.shopName ?? '');
    setRecommendedNoodle(
      isGenericWishDish(p.recommendedNoodle) ? '' : (p.recommendedNoodle ?? '')
    );
    setRecommendReason(p.recommendReason ?? '');
    setMemo(p.memo ?? '');
    setSource(p.source ?? '小红书种草');
    setCity(extractCityLabel(p.city, p.address));
    setArea(p.area ?? '');
    setAddress(p.address ?? '');
    setTel(p.tel ?? '');
    setPoiId(p.poiId);
    setLat(p.lat);
    setLng(p.lng);
    setRefCostStr(typeof p.refCost === 'number' && p.refCost > 0 ? String(p.refCost) : '');
    setRefOpenTime(p.refOpenTime ?? '');
    setInfoUpdatedAt(p.infoUpdatedAt ?? (p.refCost || p.refOpenTime ? Date.now() : undefined));
    setBranchQuery(p.shopName ?? '');
  }, [open, editingWish, prefill]);

  const dupCheck = useMemo(() => {
    if (!open || !shopName.trim()) {
      return { kind: 'none' as const, sameShopWishes: [] as WishItem[] };
    }
    return checkDuplicateWish(existingWishes, {
      poiId,
      shopName: shopName.trim(),
      recommendedNoodle: recommendedNoodle.trim(),
      excludeWishId: editingWish?.id,
    });
  }, [open, existingWishes, poiId, shopName, recommendedNoodle, editingWish?.id]);

  if (!open) return null;

  const handleSearchBranch = async () => {
    const q = (branchQuery || shopName).trim();
    if (!q) return;
    setSearchingBranch(true);
    try {
      const res = await apiSearchLocations(q, city || undefined);
      setBranchResults(res.items);
    } catch {
      setErrorMsg('门店候选搜索暂时不可用，可直接手动填写城市与地址');
    } finally {
      setSearchingBranch(false);
    }
  };

  const handlePickBranch = (item: LocationSuggestion) => {
    setShopName(item.title);
    setPoiId(item.id);
    setCity(extractCityLabel(item.city, item.address));
    setArea(item.district || '');
    setAddress(item.address || '');
    setLat(item.lat);
    setLng(item.lng);
    setBranchPickerOpen(false);
  };

  const handleAppendMemoToExisting = async () => {
    if (!dupCheck.existingWish) return;
    setSaving(true);
    try {
      const mergedMemo = [dupCheck.existingWish.memo?.trim(), memo.trim()]
        .filter(Boolean)
        .join('；');
      const mergedReason = dupCheck.existingWish.recommendReason?.trim() || recommendReason.trim() || undefined;
      await onSaveWish({
        ...dupCheck.existingWish,
        memo: mergedMemo || undefined,
        recommendReason: mergedReason,
        updatedAt: Date.now(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanShop = shopName.trim();
    if (!cleanShop) {
      setErrorMsg('先写上想去的面馆名字吧～');
      return;
    }
    if (dupCheck.kind === 'exact_duplicate') {
      setErrorMsg('这家店的这道面已在想吃清单里了，可以直接补充备注或改点另一碗哦');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const now = Date.now();
      const parsedCost = refCostStr.trim() ? Number(refCostStr) : undefined;
      const validCost =
        parsedCost !== undefined && !Number.isNaN(parsedCost) && parsedCost > 0
          ? parsedCost
          : undefined;
      const cleanDish = recommendedNoodle.trim();

      const nextWish: WishItem = {
        ...(editingWish ?? {}),
        id: editingWish?.id ?? makeWishId(),
        shopName: cleanShop,
        // F2: do NOT store generic placeholder text as a real dish name!
        recommendedNoodle: isGenericWishDish(cleanDish) ? '' : cleanDish,
        recommendReason: recommendReason.trim() || undefined,
        memo: memo.trim() || undefined,
        source: source.trim() || undefined,
        city: extractCityLabel(city, address) || undefined,
        area: area.trim() || undefined,
        address: address.trim() || undefined,
        tel: tel.trim() || undefined,
        poiId,
        lat,
        lng,
        refCost: validCost,
        refOpenTime: refOpenTime.trim() || undefined,
        infoUpdatedAt:
          validCost || refOpenTime.trim()
            ? infoUpdatedAt ?? now
            : editingWish?.infoUpdatedAt,
        visited: editingWish?.visited ?? false,
        completionType: editingWish?.completionType ?? 'pending',
        linkStatus: editingWish?.linkStatus ?? 'none',
        linkedEntryId: editingWish?.linkedEntryId,
        actualNoodleName: editingWish?.actualNoodleName,
        isSample: false,
        createdAt: editingWish?.createdAt ?? now, // preserve original collected date on edit!
        updatedAt: now,
      };
      await onSaveWish(nextWish);
      onClose();
    } catch {
      setErrorMsg('保存心愿时遇到一点小问题，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editingWish ? '编辑想吃清单' : '收进想吃清单'}
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[90dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2 min-w-0">
            <BookmarkPlus size={17} className="text-[#E47D55] shrink-0" />
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] truncate">
              {editingWish ? '编辑想吃心愿' : '收进想吃清单'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭想吃表单"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3.5 safe-bottom">
          {errorMsg && (
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#9E4250]">
              {errorMsg}
            </div>
          )}

          {/* Duplicate Shop+Dish Guard (F2) */}
          {dupCheck.kind === 'exact_duplicate' && dupCheck.existingWish && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3 space-y-2 text-xs">
              <div className="flex items-start gap-2 text-[#8A5A12]">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">这道面已在你的想吃清单里啦</div>
                  <p className="text-[11px] mt-0.5 leading-relaxed">
                    「{dupCheck.existingWish.shopName}」
                    {dupCheck.existingWish.recommendedNoodle
                      ? ` · ${dupCheck.existingWish.recommendedNoodle}`
                      : ''}
                    ，可直接把备注补充进去，或在下方改填另一款想吃的面。
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pl-5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleAppendMemoToExisting}
                  className="rounded-full bg-[#C65B32] px-3 py-1 text-[11px] font-bold text-white active:scale-95"
                >
                  补充备注到原心愿
                </button>
                {onJumpToExistingWish && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onJumpToExistingWish(dupCheck.existingWish!);
                    }}
                    className="rounded-full bg-[#FFFDF9] border border-[#E4D7C5] px-3 py-1 text-[11px] font-semibold text-[#6B5B53]"
                  >
                    查看原心愿
                  </button>
                )}
              </div>
            </div>
          )}

          {dupCheck.kind === 'same_shop_new_dish' && (
            <div className="rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3.5 py-2 text-[11.5px] text-[#3B5F40] flex items-center gap-2">
              <Check size={14} className="shrink-0" />
              <span>
                这家店已有 {dupCheck.sameShopWishes.length} 条待拔草心愿，将为你新增一道独立心愿（足迹地图上仍只占 1 个点位）
              </span>
            </div>
          )}

          {/* Shop Name & Branch Switcher */}
          <section className="paper-card rounded-[20px] p-3.5 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-[#3B2F2A]">
                  面馆 / 分店名 <span className="text-[#E47D55]">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setBranchPickerOpen((v) => !v);
                    if (!branchQuery && shopName) setBranchQuery(shopName);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-0.5 text-[11px] font-semibold text-[#C65B32]"
                >
                  <MapPin size={11} />
                  {poiId ? '改分店' : '搜分店补位置'}
                </button>
              </div>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="例如：木桥面馆（河西店）"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[15.5px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />
              {(address || city || typeof lat === 'number') && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-[#EEF4EE]/75 border border-[#CFE1D0] px-2.5 py-1.5 text-[11px] text-[#4E7552]">
                  <span className="truncate inline-flex items-center gap-1">
                    <MapPin size={11} className="shrink-0" />
                    {[city, area, address].filter(Boolean).join(' · ') || '已绑定地图坐标'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPoiId(undefined);
                      setLat(undefined);
                      setLng(undefined);
                      setAddress('');
                    }}
                    className="shrink-0 text-[10.5px] underline"
                  >
                    清除位置
                  </button>
                </div>
              )}

              {branchPickerOpen && (
                <div className="mt-2 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={branchQuery}
                      onChange={(e) => setBranchQuery(e.target.value)}
                      placeholder="输入店名或商圈查找具体分店…"
                      className="flex-1 rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                    <button
                      type="button"
                      disabled={searchingBranch}
                      onClick={handleSearchBranch}
                      className="rounded-xl bg-[#E47D55] px-3 py-1.5 text-xs font-bold text-white inline-flex items-center gap-1"
                    >
                      <Search size={12} />
                      {searchingBranch ? '搜索中' : '找分店'}
                    </button>
                  </div>
                  {branchResults.length > 0 && (
                    <div className="max-h-40 overflow-y-auto space-y-1.5">
                      {branchResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handlePickBranch(item)}
                          className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-2 text-left active:scale-[0.99]"
                        >
                          <div className="text-xs font-bold text-[#3B2F2A] truncate">
                            {item.title}
                          </div>
                          <div className="text-[10.5px] text-[#8C7C72] truncate">
                            {[item.city, item.district, item.address].filter(Boolean).join(' · ')}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Dish Name (optional — never stores placeholder as real dish!) */}
            <div>
              <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                想点哪一碗 <span className="font-normal text-[#8C7C72]">（选填，留空则不强填占位菜名）</span>
              </label>
              <input
                type="text"
                value={recommendedNoodle}
                onChange={(e) => setRecommendedNoodle(e.target.value)}
                placeholder="例如：柚子盐拉面、溏心蛋叉烧面…"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />
            </div>

            {/* Separate Recommend Reason (AI / discovery reason) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-[#3B2F2A] inline-flex items-center gap-1">
                  <Sparkles size={12} className="text-[#E47D55]" />
                  当时为什么想去 / 推荐理由
                </label>
                {recommendReason && (
                  <button
                    type="button"
                    onClick={() => setRecommendReason('')}
                    className="text-[10.5px] text-[#8C7C72]"
                  >
                    清空理由
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={recommendReason}
                onChange={(e) => setRecommendReason(e.target.value)}
                placeholder="例如：附近步行可达、高德 4.8 分清汤拉面，适合雨天去喝汤…"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 text-[14px] leading-relaxed text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
              />
            </div>

            {/* Separate User Memo */}
            <div>
              <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                我的备注 <span className="font-normal text-[#8C7C72]">（与推荐理由分开保存）</span>
              </label>
              <textarea
                rows={2}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="例如：周末午市去不用排队，记得加半颗糖心蛋…"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 text-[14px] leading-relaxed text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
              />
            </div>
          </section>

          {/* Source, City/Area, Reference Budget & Open Hours */}
          <section className="paper-card rounded-[20px] p-3.5 space-y-3">
            <div>
              <span className="block text-xs font-bold text-[#3B2F2A] mb-1.5">种草来源</span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {SOURCE_PRESETS.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSource(src)}
                    className={`rounded-full px-2.5 py-1 text-[11px] border ${
                      source === src
                        ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                        : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#6B5B53]'
                    }`}
                  >
                    {src}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="自定义来源…"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-[#6B5B53] mb-1">城市</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="例如：上海"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#6B5B53] mb-1">商圈/片区</label>
                <input
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="例如：静安寺"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-[#6B5B53] mb-1">参考人均（元）</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={refCostStr}
                  onChange={(e) => {
                    setRefCostStr(e.target.value);
                    setInfoUpdatedAt(Date.now());
                  }}
                  placeholder="选填，如 38"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#6B5B53] mb-1 inline-flex items-center gap-1">
                  <Clock size={11} />
                  参考营业时间
                </label>
                <input
                  type="text"
                  value={refOpenTime}
                  onChange={(e) => {
                    setRefOpenTime(e.target.value);
                    setInfoUpdatedAt(Date.now());
                  }}
                  placeholder="如 11:00-21:30"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
            </div>
          </section>

          <button
            type="submit"
            disabled={saving || dupCheck.kind === 'exact_duplicate'}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving ? '保存中…' : editingWish ? '保存修改（保留首次收藏日）' : '保存到想吃清单'}
          </button>
        </form>
      </div>
    </div>
  );
};
