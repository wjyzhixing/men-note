import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Calendar,
  Check,
  Download,
  Edit3,
  MapPin,
  Share2,
  ShieldCheck,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import type { NoodleEntry, PassportTabId } from '../types/noodle';
import {
  buildPassportPosterPayload,
  computeNoodlePassport,
  type PassportStamp,
} from '../utils/passport';
import { renderPassportPosterDataUrl } from '../utils/passportPosterRenderer';

interface NoodlePassportModalProps {
  open: boolean;
  entries: NoodleEntry[];
  onClose: () => void;
  onOpenEntry: (entry: NoodleEntry) => void;
  onEditEntryForSupplement: (entry: NoodleEntry, focusSection: 'origin' | 'time') => void;
  onShowToast: (msg: string) => void;
}

const TABS: Array<{ id: PassportTabId; label: string }> = [
  { id: 'cities', label: '去过的城市' },
  { id: 'origins', label: '尝过的流派' },
  { id: 'shops', label: '常去的小店' },
];

export const NoodlePassportModal: React.FC<NoodlePassportModalProps> = ({
  open,
  entries,
  onClose,
  onOpenEntry,
  onEditEntryForSupplement,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<PassportTabId>('cities');
  const [selectedStampId, setSelectedStampId] = useState<string | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterTitle, setPosterTitle] = useState('我的城市吃面护照');
  const [chosenStampIds, setChosenStampIds] = useState<string[]>([]);
  const [chosenCities, setChosenCities] = useState<string[]>([]);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);

  const passport = useMemo(() => computeNoodlePassport(entries), [entries]);
  const entryMap = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  if (!open) return null;

  const activeStamps =
    activeTab === 'cities'
      ? passport.cityStamps
      : activeTab === 'origins'
        ? passport.originStamps
        : passport.shopStamps;

  const selectedStamp: PassportStamp | null = selectedStampId
    ? passport.allStamps.find((s) => s.id === selectedStampId) ?? null
    : null;

  const openPosterComposer = () => {
    const unlockedIds = passport.allStamps
      .filter((s) => s.unlocked)
      .slice(0, 6)
      .map((s) => s.id);
    const cityList = passport.cities.slice(0, 8).map((c) => c.city);
    setChosenStampIds(unlockedIds);
    setChosenCities(cityList);
    const payload = buildPassportPosterPayload({
      passport,
      selectedStampIds: unlockedIds,
      selectedCities: cityList,
      title: posterTitle,
    });
    try {
      setPosterDataUrl(renderPassportPosterDataUrl(payload));
    } catch {
      setPosterDataUrl(null);
    }
    setPosterOpen(true);
  };

  const regeneratePoster = (nextStampIds: string[], nextCities: string[], nextTitle: string) => {
    const payload = buildPassportPosterPayload({
      passport,
      selectedStampIds: nextStampIds,
      selectedCities: nextCities,
      title: nextTitle,
    });
    try {
      setPosterDataUrl(renderPassportPosterDataUrl(payload));
    } catch {
      onShowToast('海报渲染失败，请减少印章数量后重试');
    }
  };

  const handleDownloadPoster = () => {
    if (!posterDataUrl) return;
    const link = document.createElement('a');
    link.href = posterDataUrl;
    link.download = `men-note-passport-${Date.now()}.png`;
    link.click();
    onShowToast('已保存吃面护照海报（仅含所选城市与印章）');
  };

  return (
    <div
      className="fixed inset-0 z-[48] flex justify-center bg-[#FAF6F0]"
      role="dialog"
      aria-modal="true"
      aria-label="城市吃面护照"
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

          <div className="min-w-0 text-center">
            <h1 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A] whitespace-nowrap">
              城市吃面护照
            </h1>
          </div>

          <button
            type="button"
            onClick={openPosterComposer}
            className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1.5 text-[11px] font-bold text-[#C65B32] inline-flex items-center gap-1 whitespace-nowrap active:scale-95"
          >
            <Share2 size={12} />
            <span>分享海报</span>
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4 safe-bottom">
          {/* Passport Cover Summary Card */}
          <section className="rounded-[24px] bg-gradient-to-br from-[#FFF9F2] to-[#F7ECDD] border border-[#E5D3BC] p-4 space-y-3 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono-receipt text-[10px] tracking-[0.18em] text-[#A8754D] uppercase">
                  NOODLE PASSPORT · V{passport.ruleVersion}
                </div>
                <h2 className="font-serif-jp text-lg font-bold text-[#3B2F2A] mt-0.5">
                  已收集 {passport.unlockedCount} 枚吃面印章
                </h2>
                <p className="text-[11.5px] text-[#7A6B60] mt-0.5">
                  点开任意印章可追溯首次达成日期与对应手账依据
                </p>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-[#FFFDF9] border border-[#E6D4BC] flex items-center justify-center shrink-0">
                <Award size={22} className="text-[#C65B32]" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#FFFDF9]/90 border border-[#EAE0D2] py-2">
                <div className="font-mono-receipt text-base font-bold text-[#3B2F2A]">
                  {passport.cities.length}
                </div>
                <div className="text-[10px] text-[#8C7C72]">点亮城市</div>
              </div>
              <div className="rounded-xl bg-[#FFFDF9]/90 border border-[#EAE0D2] py-2">
                <div className="font-mono-receipt text-base font-bold text-[#4E7552]">
                  {passport.originStamps.filter((s) => s.unlocked).length}
                </div>
                <div className="text-[10px] text-[#8C7C72]">流派印章</div>
              </div>
              <div className="rounded-xl bg-[#FFFDF9]/90 border border-[#EAE0D2] py-2">
                <div className="font-mono-receipt text-base font-bold text-[#C65B32]">
                  {passport.shopStamps.filter((s) => s.unlocked).length}
                </div>
                <div className="text-[10px] text-[#8C7C72]">常去小店</div>
              </div>
            </div>
          </section>

          {/* 3-Tab Switcher */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#F2EAE0] p-1 border border-[#E6DAC8]">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`rounded-xl py-2 text-xs font-bold whitespace-nowrap transition-all ${
                  activeTab === t.id
                    ? 'bg-[#FFFDF9] text-[#C65B32] shadow-xs border border-[#F0D4C2]'
                    : 'text-[#7A6B60]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Missing Data Helper Banner (去补资料) */}
          {activeTab === 'cities' && passport.missingCityEntryIds.length > 0 && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#EED09A] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#8A5A12]">
                有 {passport.missingCityEntryIds.length} 篇到店手账未填城市
              </span>
              <button
                type="button"
                onClick={() => {
                  const first = entryMap.get(passport.missingCityEntryIds[0]);
                  if (first) onEditEntryForSupplement(first, 'origin');
                }}
                className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E0C291] px-2.5 py-1 text-[11px] font-bold text-[#8A5A12] whitespace-nowrap"
              >
                去补资料 ›
              </button>
            </div>
          )}

          {activeTab === 'origins' &&
            (passport.nightWithoutTimeEntryIds.length > 0 || passport.missingOriginEntryIds.length > 0) && (
              <div className="rounded-2xl bg-[#FFF8EB] border border-[#EED09A] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-[#8A5A12]">
                  {passport.nightWithoutTimeEntryIds.length > 0
                    ? `有 ${passport.nightWithoutTimeEntryIds.length} 篇夜间手账缺明确时刻，补填后可计入深夜食堂`
                    : `有 ${passport.missingOriginEntryIds.length} 篇手账未选流派，补填后自动重算`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const useTime = passport.nightWithoutTimeEntryIds.length > 0;
                    const id = useTime
                      ? passport.nightWithoutTimeEntryIds[0]
                      : passport.missingOriginEntryIds[0];
                    const target = entryMap.get(id);
                    if (target) onEditEntryForSupplement(target, useTime ? 'time' : 'origin');
                  }}
                  className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E0C291] px-2.5 py-1 text-[11px] font-bold text-[#8A5A12] whitespace-nowrap"
                >
                  去补资料 ›
                </button>
              </div>
            )}

          {/* Rubber Stamps Grid */}
          <section className="grid grid-cols-2 gap-3">
            {activeStamps.map((stamp) => {
              const pct = Math.min(100, Math.round((stamp.current / Math.max(1, stamp.target)) * 100));
              return (
                <button
                  key={stamp.id}
                  type="button"
                  onClick={() => setSelectedStampId(stamp.id)}
                  className={`paper-card rounded-[22px] p-3.5 flex flex-col items-center text-center gap-2 transition-transform active:scale-[0.98] ${
                    stamp.unlocked
                      ? 'bg-[#FFFDF9] border-[#E6D6C2]'
                      : 'bg-[#FAF6F0]/80 border-dashed border-[#D8CBB8]'
                  }`}
                >
                  {/* Hand-drawn Rubber Stamp Emblem */}
                  <div
                    style={{
                      transform: `rotate(${stamp.rotate}deg)`,
                      borderColor: stamp.unlocked ? stamp.color : '#C9BCA9',
                      backgroundColor: stamp.unlocked ? `${stamp.color}12` : 'transparent',
                      color: stamp.unlocked ? stamp.color : '#A89A8C',
                    }}
                    className={`w-[92px] h-[92px] rounded-full border-[2.5px] flex flex-col items-center justify-center p-1.5 relative ${
                      stamp.unlocked ? 'border-solid' : 'border-dashed opacity-75'
                    }`}
                  >
                    <div
                      style={{ borderColor: stamp.unlocked ? `${stamp.color}70` : '#D8CBB8' }}
                      className="w-full h-full rounded-full border border-dashed flex flex-col items-center justify-center px-1 text-center"
                    >
                      <span
                        className={`font-serif-jp font-bold leading-tight text-center block w-full ${
                          stamp.title.length >= 5 ? 'text-[10.5px] whitespace-nowrap' : 'text-[12px] whitespace-nowrap'
                        }`}
                      >
                        {stamp.title}
                      </span>
                      <span className="text-[9.5px] mt-0.5 opacity-85 text-center truncate max-w-full">
                        {stamp.subtitle}
                      </span>
                    </div>
                  </div>

                  {/* Progress / Achievement Meta */}
                  <div className="w-full space-y-1">
                    <div className="text-[11px] font-bold text-[#3B2F2A] truncate">
                      {stamp.progressText}
                    </div>
                    {stamp.unlocked ? (
                      <div className="text-[10px] font-mono-receipt text-[#7A6B60]">
                        {stamp.firstAchievedDate ? `首达 ${stamp.firstAchievedDate}` : '已点亮'}
                      </div>
                    ) : (
                      <div className="w-full h-1.5 rounded-full bg-[#ECE3D6] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#D7966F]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </section>

          {activeTab === 'cities' && passport.cities.length === 0 && (
            <div className="paper-card rounded-[20px] p-4 text-center text-xs text-[#8C7C72]">
              去任意面馆留下第一篇带城市的到店手账，就会立刻盖下你的第一枚城市橡皮章！
            </div>
          )}

          {activeTab === 'shops' && passport.shopStamps.length <= 2 && (
            <div className="paper-card rounded-[20px] p-4 text-center text-xs text-[#8C7C72]">
              在同一家分店的不同日期打卡满 2 天，就会自动生成你的小店专属回访印章哦～
            </div>
          )}
        </div>
      </div>

      {/* Stamp Traceable Evidence Detail Drawer */}
      {selectedStamp && (
        <div
          className="fixed inset-0 z-[49] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
          onClick={() => setSelectedStampId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-[440px] max-h-[80dvh] rounded-t-[26px] bg-[#FFFDF9] border-t border-[#EAE0D2] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 px-4 py-3.5 border-b border-[#EAE0D2] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  style={{
                    backgroundColor: selectedStamp.unlocked ? `${selectedStamp.color}18` : '#F3ECE6',
                    color: selectedStamp.unlocked ? selectedStamp.color : '#8C7C72',
                  }}
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0"
                >
                  {selectedStamp.unlocked ? '已获得' : '收集进度'}
                </span>
                <h3 className="font-serif-jp text-base font-bold text-[#3B2F2A] truncate">
                  {selectedStamp.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStampId(null)}
                aria-label="关闭印章详情"
                className="w-7 h-7 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 safe-bottom">
              <p className="text-xs text-[#5A4B43] leading-relaxed">{selectedStamp.description}</p>

              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-1.5 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-[#8C7C72]">当前计数</span>
                  <span className="font-bold text-[#3B2F2A] font-mono-receipt">
                    {selectedStamp.progressText}
                  </span>
                </div>
                {selectedStamp.firstAchievedDate && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#8C7C72]">首次达成日期</span>
                    <span className="font-bold text-[#4E7552] font-mono-receipt">
                      {selectedStamp.firstAchievedDate}
                    </span>
                  </div>
                )}
                <div className="pt-1 text-[10.5px] text-[#8C7C72] border-t border-[#EAE0D2]">
                  口径说明（规则 v{selectedStamp.ruleVersion}）：{selectedStamp.ruleHint}
                </div>
              </div>

              {/* Jump to First Achieved Entry */}
              {selectedStamp.firstEntryId && entryMap.get(selectedStamp.firstEntryId) && (
                <button
                  type="button"
                  onClick={() => {
                    const entry = entryMap.get(selectedStamp.firstEntryId!);
                    if (entry) onOpenEntry(entry);
                  }}
                  className="w-full rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-2.5 text-xs font-bold text-[#C65B32] inline-flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <BookOpen size={14} />
                  <span>回看首次达成的那碗手账 ›</span>
                </button>
              )}

              {/* Supplement Missing Fields Shortcut */}
              {selectedStamp.missingAction && selectedStamp.missingAction.entryIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const first = entryMap.get(selectedStamp.missingAction!.entryIds[0]);
                    if (first) {
                      onEditEntryForSupplement(first, selectedStamp.missingAction!.focusSection);
                    }
                  }}
                  className="w-full rounded-2xl bg-[#FFF8EB] border border-[#EED09A] px-3.5 py-2.5 text-xs font-bold text-[#8A5A12] inline-flex items-center justify-center gap-1.5"
                >
                  <Edit3 size={13} />
                  <span>{selectedStamp.missingAction.label}</span>
                </button>
              )}

              {/* Traceable Evidence Entries List */}
              {selectedStamp.evidenceEntryIds.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-[#6B5B53]">
                    全部依据手账（{selectedStamp.evidenceEntryIds.length} 篇）
                  </div>
                  <div className="space-y-1.5">
                    {selectedStamp.evidenceEntryIds.slice(0, 12).map((id) => {
                      const entry = entryMap.get(id);
                      if (!entry) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onOpenEntry(entry)}
                          className="w-full text-left rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 flex items-center justify-between gap-2 active:scale-[0.99]"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#3B2F2A] truncate">
                              {entry.noodleName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate flex items-center gap-1.5 mt-0.5">
                              <span className="inline-flex items-center gap-0.5">
                                <Calendar size={10} />
                                {entry.eatenAt}
                                {entry.eatenTime ? ` ${entry.eatenTime}` : ''}
                              </span>
                              <span>·</span>
                              <span className="truncate">
                                {entry.isHomemade ? '自家厨房' : entry.shopName}
                              </span>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono-receipt text-xs font-bold text-[#C65B32]">
                            {entry.overallScore.toFixed(1)}分
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Privacy-First Passport Share Poster Modal (z-[62]) */}
      {posterOpen && (
        <div
          className="fixed inset-0 z-[62] flex items-end justify-center bg-[#3B2F2A]/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="分享吃面护照海报"
        >
          <div className="animate-sheet-up w-full max-w-[440px] h-[90dvh] max-h-[90dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] flex flex-col overflow-hidden shadow-2xl">
            <header className="shrink-0 flex items-center justify-between px-4 py-3.5 bg-[#FFFDF9] border-b border-[#EAE0D2]">
              <div className="flex items-center gap-2">
                <Sparkles size={15} className="text-[#E47D55]" />
                <h2 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  分享吃面护照海报
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPosterOpen(false)}
                aria-label="关闭护照海报"
                className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
              >
                <X size={15} />
              </button>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-3">
              <div className="rounded-2xl bg-[#EEF4EE]/75 border border-[#CBE0CD] px-3 py-2 flex items-start gap-2 text-[11px] text-[#3B5F40]">
                <ShieldCheck size={14} className="shrink-0 mt-0.5" />
                <span>
                  隐私保护：海报仅输出你手动勾选的城市名与印章图案，绝不含具体门店地址、定位路线、消费金额或手账正文。
                </span>
              </div>

              {/* Poster Preview */}
              {posterDataUrl && (
                <div className="rounded-2xl overflow-hidden border border-[#E5D7C4] bg-[#FFFDF9] p-2 shadow-sm max-w-[300px] mx-auto">
                  <img
                    src={posterDataUrl}
                    alt="城市吃面护照分享海报预览"
                    className="w-full h-auto rounded-xl"
                  />
                </div>
              )}

              {/* Title Input */}
              <div>
                <label className="block text-[11px] font-semibold text-[#7A6B60] mb-1">
                  海报标题
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={posterTitle}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPosterTitle(next);
                    regeneratePoster(chosenStampIds, chosenCities, next);
                  }}
                  className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>

              {/* Select Cities */}
              {passport.cities.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#6B5B53] flex items-center gap-1">
                    <MapPin size={12} className="text-[#E47D55]" />
                    <span>选择展示的城市（{chosenCities.length}）</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {passport.cities.map((c) => {
                      const active = chosenCities.includes(c.city);
                      return (
                        <button
                          key={c.city}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? chosenCities.filter((x) => x !== c.city)
                              : [...chosenCities, c.city];
                            setChosenCities(next);
                            regeneratePoster(chosenStampIds, next, posterTitle);
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1 ${
                            active
                              ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                              : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
                          }`}
                        >
                          {active && <Check size={10} />}
                          <span>{c.city}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Select Unlocked Stamps */}
              <div className="space-y-1.5 pb-1">
                <div className="text-[11px] font-semibold text-[#6B5B53] flex items-center gap-1">
                  <Store size={12} className="text-[#E47D55]" />
                  <span>选择展示的已获印章（最多 9 枚，已选 {chosenStampIds.length}）</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {passport.allStamps
                    .filter((s) => s.unlocked)
                    .map((s) => {
                      const active = chosenStampIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? chosenStampIds.filter((x) => x !== s.id)
                              : chosenStampIds.length < 9
                                ? [...chosenStampIds, s.id]
                                : chosenStampIds;
                            setChosenStampIds(next);
                            regeneratePoster(next, chosenCities, posterTitle);
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1 ${
                            active
                              ? 'bg-[#FDF0E9] text-[#C65B32] border-[#E47D55]'
                              : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
                          }`}
                        >
                          {active && <Check size={10} />}
                          <span>{s.title}</span>
                        </button>
                      );
                    })}
                  {passport.unlockedCount === 0 && (
                    <span className="text-xs text-[#9C8D82]">
                      先记几碗面解锁印章再来导出海报吧～
                    </span>
                  )}
                </div>
              </div>
            </div>

            <footer className="shrink-0 px-4 py-3 bg-[#FFFDF9] border-t border-[#EAE0D2] safe-bottom">
              <button
                type="button"
                disabled={!posterDataUrl || (chosenStampIds.length === 0 && chosenCities.length === 0)}
                onClick={handleDownloadPoster}
                className="w-full rounded-2xl bg-[#E47D55] py-3 text-xs font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] inline-flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-40"
              >
                <Download size={14} />
                <span>保存吃面护照海报 PNG</span>
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
};
