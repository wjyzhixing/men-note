import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  CloudSun,
  Compass,
  Heart,
  Image as ImageIcon,
  MapPin,
  Plus,
  Share2,
  Sparkles,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  type NoodleEntry,
  type ReportPeriodPref,
  type ReportPrefsMap,
  type TimeReportTab,
  type WishItem,
} from '../types/noodle';
import {
  buildAnnualReport,
  buildMonthlyReport,
  formatChineseYearMonth,
  formatYuan,
  getAvailableReportPeriods,
  getDisplayShopLabel,
  getLocalTodayStr,
  getSuggestedBackfillDateForMonth,
  MAX_ANNUAL_MOMENTS,
  MEAL_SLOT_META,
  resolveReportSelections,
  SEASON_META,
  shiftYearMonth,
  type AnnualReport,
  type MonthlyReport,
  type ReportContextSummary,
} from '../utils/timeJournal';
import { isWishPending, isGenericWishDish } from '../utils/shopIndex';
import { AuthImage } from './AuthImage';
import { NoodleCalendarView } from './NoodleCalendarView';
import {
  BowlScoreIcon,
  CategoryArtIcon,
  EmptyBowlIllustration,
} from './icons/NoodleIcons';

const ReportPosterModal = lazy(() =>
  import('./ReportPosterModal').then((m) => ({ default: m.ReportPosterModal }))
);

interface TimeReportModalProps {
  open: boolean;
  initialTab: TimeReportTab;
  initialYearMonth: string;
  initialYear: number;
  entries: NoodleEntry[];
  wishes: WishItem[];
  reportPrefs: ReportPrefsMap;
  onSavePref: (
    periodKey: string,
    patch: Partial<Omit<ReportPeriodPref, 'updatedAt'>>
  ) => Promise<void>;
  onSelectEntry: (entry: NoodleEntry) => void;
  onOpenShopArchive: (shopKey: string) => void;
  onBackfillDate: (dateStr: string) => void;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

type PickerMode = null | 'cover' | 'favorite' | 'moments';

export const TimeReportModal: React.FC<TimeReportModalProps> = ({
  open,
  initialTab,
  initialYearMonth,
  initialYear,
  entries,
  wishes,
  reportPrefs,
  onSavePref,
  onSelectEntry,
  onOpenShopArchive,
  onBackfillDate,
  onClose,
  onShowToast,
}) => {
  const todayStr = getLocalTodayStr();
  const todayYm = todayStr.slice(0, 7);
  const currentYear = Number(todayStr.slice(0, 4));

  const [tab, setTab] = useState<TimeReportTab>(initialTab);
  const [yearMonth, setYearMonth] = useState<string>(initialYearMonth || todayYm);
  const [year, setYear] = useState<number>(initialYear || currentYear);
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<string>(todayStr);
  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [showAnnualMonthTable, setShowAnnualMonthTable] = useState(false);
  const [showAnnualSpendTable, setShowAnnualSpendTable] = useState(false);
  const [wishDraft, setWishDraft] = useState('');
  const [posterFormat, setPosterFormat] = useState<'monthly' | 'annual' | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setYearMonth(initialYearMonth || todayYm);
    setYear(initialYear || Number((initialYearMonth || todayYm).slice(0, 4)));
    setCalendarSelectedDate(
      (initialYearMonth || todayYm) === todayYm
        ? todayStr
        : `${initialYearMonth || todayYm}-01`
    );
    setPickerMode(null);
    setPosterFormat(null);
  }, [open, initialTab, initialYearMonth, initialYear, todayYm, todayStr]);

  const periods = useMemo(
    () => getAvailableReportPeriods(entries, todayStr),
    [entries, todayStr]
  );

  const monthlyReport = useMemo<MonthlyReport>(
    () => buildMonthlyReport(entries, yearMonth, todayStr),
    [entries, yearMonth, todayStr]
  );

  const annualReport = useMemo<AnnualReport>(
    () => buildAnnualReport(entries, year, todayStr),
    [entries, year, todayStr]
  );

  const monthlyPref = reportPrefs[monthlyReport.periodKey];
  const annualPref = reportPrefs[annualReport.periodKey];

  const monthlySelections = useMemo(
    () =>
      resolveReportSelections(
        monthlyReport.entries,
        monthlyReport.defaultCoverEntry,
        monthlyPref
      ),
    [monthlyReport.entries, monthlyReport.defaultCoverEntry, monthlyPref]
  );

  const annualSelections = useMemo(
    () =>
      resolveReportSelections(
        annualReport.entries,
        annualReport.defaultCoverEntry,
        annualPref
      ),
    [annualReport.entries, annualReport.defaultCoverEntry, annualPref]
  );

  useEffect(() => {
    setWishDraft(annualSelections.nextYearWish);
  }, [annualSelections.nextYearWish, annualReport.periodKey]);

  const pendingWishSuggestions = useMemo(() => {
    return wishes
      .filter((w) => !w.isSample && !w.deletedAt && !w.trashedAt && isWishPending(w))
      .slice(0, 5)
      .map((w) =>
        isGenericWishDish(w.recommendedNoodle)
          ? w.shopName
          : `${w.shopName} · ${w.recommendedNoodle}`
      );
  }, [wishes]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (pickerMode) {
        ev.stopPropagation();
        setPickerMode(null);
      } else if (!posterFormat) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, pickerMode, posterFormat, onClose]);

  if (!open) return null;

  const activeReport = tab === 'annual' ? annualReport : monthlyReport;
  const activeSelections = tab === 'annual' ? annualSelections : monthlySelections;

  const handleSelectCover = async (entryId: string | null) => {
    await onSavePref(activeReport.periodKey, { coverEntryId: entryId, coverPhotoIndex: 0 });
    setPickerMode(null);
    onShowToast(entryId === null ? '已切换为手绘封面' : '已更新本期报告封面');
  };

  const handleSelectFavorite = async (entryId: string | null) => {
    await onSavePref(monthlyReport.periodKey, { favoriteEntryId: entryId });
    setPickerMode(null);
    onShowToast(entryId ? '已收进本期最想再看的手账' : '已清除选择');
  };

  const handleToggleAnnualMoment = async (entryId: string) => {
    const current = annualSelections.annualMoments.map((e) => e.id);
    let next: string[];
    if (current.includes(entryId)) {
      next = current.filter((id) => id !== entryId);
    } else {
      if (current.length >= MAX_ANNUAL_MOMENTS) {
        onShowToast(`最多挑选 ${MAX_ANNUAL_MOMENTS} 个年度瞬间，可先取消一个再换哦`);
        return;
      }
      next = [...current, entryId];
    }
    await onSavePref(annualReport.periodKey, { annualMomentIds: next });
  };

  const handleSaveNextYearWish = async (value: string) => {
    const trimmed = value.trim().slice(0, 40);
    setWishDraft(trimmed);
    await onSavePref(annualReport.periodKey, { nextYearWish: trimmed });
    onShowToast(trimmed ? '已记下来年想吃的那一碗' : '已清空来年心愿');
  };

  const handleOpenEntryById = (id: string) => {
    const found = activeReport.entries.find((e) => e.id === id);
    if (found) onSelectEntry(found);
  };

  const statusBadge = (status: 'completed' | 'in_progress' | 'future') => {
    if (status === 'in_progress') {
      return (
        <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10px] font-bold text-[#C65B32]">
          截至今天
        </span>
      );
    }
    if (status === 'completed') {
      return (
        <span className="shrink-0 whitespace-nowrap rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10px] font-bold text-[#4E7552]">
          完整归档
        </span>
      );
    }
    return (
      <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F4F0E8] border border-[#E1D6C5] px-2 py-0.5 text-[10px] font-semibold text-[#8C7C72]">
        尚未开始
      </span>
    );
  };

  const renderContextSection = (ctx: ReportContextSummary, totalBowls: number, topScenario?: string | null) => {
    const renderGroup = (
      title: string,
      icon: React.ReactNode,
      sampleCount: number,
      items: Array<{ id: string; label: string; count: number; percent: number }>,
      barColor: (id: string) => string,
      emptyHint: string
    ) => (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1 font-bold text-[#4E4039]">
            {icon}
            {title}
          </span>
          <span className="text-[10.5px] font-mono-receipt text-[#8C7C72]">
            样本 {sampleCount}/{totalBowls} 碗
          </span>
        </div>
        {sampleCount === 0 ? (
          <p className="text-[11px] text-[#9A8B81] rounded-xl bg-[#FAF6F0] px-2.5 py-2">
            {emptyHint}
          </p>
        ) : (
          <div className="space-y-1.5">
            {items.map((item) => (
              <div key={item.id} className="flex items-center gap-2 text-[11.5px]">
                <span className="w-20 shrink-0 text-[#5A4B43] truncate">{item.label}</span>
                <div className="flex-1 h-2 rounded-full bg-[#F2EAE0] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(item.percent, 8)}%`,
                      backgroundColor: barColor(item.id),
                    }}
                  />
                </div>
                <span className="w-20 shrink-0 whitespace-nowrap text-right font-mono-receipt text-[10.5px] text-[#7D6D63] tabular-nums">
                  {item.count} 碗 ({item.percent}%)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );

    return (
      <section className="paper-card rounded-[24px] p-4 space-y-3.5">
        <ChapterHeader index="05" title="陪伴与时段" subtitle="仅统计本人明确填写的记录" />
        {topScenario && (
          <div className="rounded-2xl bg-[#FDF6E3]/80 border border-[#EFE0B3] px-3 py-2 text-xs text-[#7A5714]">
            <span className="font-bold">最常出现的吃面场景：</span>
            <span>{topScenario}</span>
          </div>
        )}
        {renderGroup(
          '同行人',
          <Users size={13} className="text-[#D98892]" />,
          ctx.companionSampleCount,
          ctx.companions,
          () => '#D98892',
          '暂未填写同行人，可在记面时展开精细记录补充。'
        )}
        {renderGroup(
          '天气',
          <CloudSun size={13} className="text-[#E2AC44]" />,
          ctx.weatherSampleCount,
          ctx.weathers,
          () => '#E2AC44',
          '暂未填写天气记录。'
        )}
        {renderGroup(
          '用餐时段',
          <Clock size={13} className="text-[#7F9E82]" />,
          ctx.mealSlotSampleCount,
          ctx.mealSlots,
          (id) => MEAL_SLOT_META[id as keyof typeof MEAL_SLOT_META]?.color ?? '#7F9E82',
          '暂未填写具体用餐时刻（不会把夜间补记的创建时间算成夜宵）。'
        )}
      </section>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[48] flex justify-center bg-[#3B2F2A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="时光手账与吃面报告"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0]">
        {/* Sticky Top Bar */}
        <header className="shrink-0 bg-[#FFFDF9]/95 border-b border-[#EAE0D2] px-2.5 min-[360px]:px-3.5 pt-3 pb-2.5 safe-top space-y-2">
          <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
            <div className="flex items-center gap-1 min-[360px]:gap-1.5 shrink-0">
              <BookOpen size={16} className="text-[#E47D55] shrink-0 hidden min-[350px]:block" />
              <h2 className="font-serif-jp text-[14.5px] min-[360px]:text-[16.5px] font-bold text-[#3B2F2A] whitespace-nowrap">
                时光手账
              </h2>
            </div>

            <div className="flex items-center gap-0.5 rounded-full bg-[#F2EAE0] p-0.5 border border-[#EAE0D2] shrink-0">
              {(
                [
                  { id: 'calendar', label: '面历' },
                  { id: 'monthly', label: '月报' },
                  { id: 'annual', label: '年报' },
                ] as { id: TimeReportTab; label: string }[]
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`rounded-full px-2 min-[360px]:px-3 py-1 text-[11px] min-[360px]:text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      active ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#7D6D63]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭时光手账"
              className="w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0 active:scale-95"
            >
              <X size={15} />
            </button>
          </div>

          {/* Period Switcher for Monthly & Annual Reports */}
          {tab !== 'calendar' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'monthly') setYearMonth((ym) => shiftYearMonth(ym, -1));
                    else setYear((y) => y - 1);
                  }}
                  aria-label={tab === 'monthly' ? '上个月报告' : '上一年报告'}
                  className="w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] active:scale-95"
                >
                  <ChevronLeft size={16} />
                </button>

                <div className="flex items-center justify-center gap-1.5 min-[360px]:gap-2 min-w-0">
                  {tab === 'monthly' ? (
                    <div className="relative inline-flex items-center min-w-0">
                      <select
                        aria-label="选择报告月份"
                        value={yearMonth}
                        onChange={(e) => setYearMonth(e.target.value)}
                        className="appearance-none rounded-full bg-[#FAF6F0] border border-[#EAE0D2] pl-3 pr-7 py-1.5 text-[12.5px] min-[360px]:text-sm font-serif-jp font-bold text-[#3B2F2A] truncate focus:outline-none focus:border-[#E47D55]"
                      >
                        {Array.from(new Set([yearMonth, ...periods.months]))
                          .sort((a, b) => b.localeCompare(a))
                          .map((ym) => (
                            <option key={ym} value={ym}>
                              {formatChineseYearMonth(ym)}
                              {periods.monthCounts[ym] ? ` (${periods.monthCounts[ym]}碗)` : ''}
                            </option>
                          ))}
                      </select>
                      <ChevronDown size={13} className="pointer-events-none absolute right-2.5 text-[#8C7C72]" />
                    </div>
                  ) : (
                    <div className="relative inline-flex items-center">
                      <select
                        aria-label="选择报告年份"
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                        className="appearance-none rounded-full bg-[#FAF6F0] border border-[#EAE0D2] pl-3.5 pr-7 py-1.5 text-[12.5px] min-[360px]:text-sm font-serif-jp font-bold text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                      >
                        {Array.from(new Set([year, ...periods.years]))
                          .sort((a, b) => b - a)
                          .map((y) => (
                            <option key={y} value={y}>
                              {y} 年
                            </option>
                          ))}
                      </select>
                      <ChevronDown size={13} className="pointer-events-none absolute right-2.5 text-[#8C7C72]" />
                    </div>
                  )}
                  {statusBadge(activeReport.status)}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'monthly') setYearMonth((ym) => shiftYearMonth(ym, 1));
                    else setYear((y) => y + 1);
                  }}
                  aria-label={tab === 'monthly' ? '下个月报告' : '下一年报告'}
                  className="w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] active:scale-95"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <p className="text-center text-[10.5px] text-[#8C7C72]">
                统计范围：完整{tab === 'monthly' ? '自然月' : '自然年'}全部有效手账（不含示例与回收站）
              </p>
            </div>
          )}
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-8">
          {/* TAB 1: CALENDAR */}
          {tab === 'calendar' && (
            <NoodleCalendarView
              allEntries={entries}
              yearMonth={yearMonth}
              selectedDate={calendarSelectedDate}
              onChangeMonth={(ym) => setYearMonth(ym)}
              onSelectDate={(d) => setCalendarSelectedDate(d)}
              onSelectEntry={onSelectEntry}
              onBackfillDate={onBackfillDate}
              onOpenMonthlyReport={(ym) => {
                setYearMonth(ym);
                setTab('monthly');
              }}
              onOpenAnnualReport={(y) => {
                setYear(y);
                setTab('annual');
              }}
              todayStr={todayStr}
            />
          )}

          {/* TAB 2 & 3: EMPTY STATE */}
          {tab !== 'calendar' && activeReport.mode === 'empty' && (
            <div className="paper-card rounded-[26px] px-6 py-10 text-center flex flex-col items-center animate-fade-up">
              <EmptyBowlIllustration size={140} />
              <h3 className="font-serif-jp text-lg font-bold text-[#3B2F2A] mt-3">
                {activeReport.label}还没有吃面手账
              </h3>
              <p className="mt-1.5 text-xs text-[#8C7C72] leading-relaxed max-w-[260px]">
                {activeReport.status === 'future'
                  ? '这个周期还没到来，等热气腾腾的第一碗落进手账后再来翻看吧。'
                  : '可以补记当时吃过的一碗面，或切到有记录的月份翻看回忆。'}
              </p>
              <div className="mt-5 flex items-center justify-center flex-wrap gap-2">
                {activeReport.status !== 'future' && (
                  <button
                    type="button"
                    onClick={() =>
                      onBackfillDate(
                        tab === 'monthly'
                          ? getSuggestedBackfillDateForMonth(yearMonth, todayStr)
                          : year === currentYear
                            ? todayStr
                            : `${year}-06-15`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-5 py-2.5 text-xs font-bold text-[#FFFDF9] shadow-xs active:scale-95"
                  >
                    <Plus size={14} />
                    去补记一碗
                  </button>
                )}
                {tab === 'monthly' &&
                  periods.months.find((m) => (periods.monthCounts[m] ?? 0) > 0 && m !== yearMonth) && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = periods.months.find(
                          (m) => (periods.monthCounts[m] ?? 0) > 0 && m !== yearMonth
                        );
                        if (target) setYearMonth(target);
                      }}
                      className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-4 py-2.5 text-xs font-semibold text-[#5A4B43]"
                    >
                      切到最近有记录的月
                    </button>
                  )}
              </div>
            </div>
          )}

          {/* TAB 2 & 3: SINGLE-BOWL MEMORY (PRD §7.2: avoid trend conclusions with only 1 bowl) */}
          {tab !== 'calendar' && activeReport.mode === 'single' && activeReport.entries[0] && (() => {
            const only = activeReport.entries[0];
            const cat = CATEGORY_MAP[only.category];
            const shopLabel = getDisplayShopLabel(only);
            const isNew = activeReport.newShopCount === 1;
            return (
              <div className="space-y-3.5 animate-fade-up">
                <section className="paper-card rounded-[26px] p-4 relative overflow-hidden">
                  <div className="washi-tape h-4 w-24 -rotate-2 mx-auto mb-3 block" />
                  <div className="text-center">
                    <span className="text-[11px] font-bold tracking-wider text-[#E47D55]">
                      {activeReport.label} · 单碗回忆
                    </span>
                    <h3 className="font-serif-jp text-xl font-bold text-[#3B2F2A] mt-1">
                      只记下了一碗，但也值得好好留存
                    </h3>
                  </div>

                  <div className="mt-4 rounded-2xl overflow-hidden bg-[#F4ECE1] border border-[#E6DAC9] aspect-[4/3] flex items-center justify-center">
                    {only.photos[0] ? (
                      <AuthImage
                        src={only.photos[0]}
                        alt={only.noodleName}
                        fallbackText="照片离线暂不可用"
                        className={`w-full h-full object-cover ${only.useFilmFilter ? 'film-filter' : ''}`}
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2">
                        <CategoryArtIcon category={only.category} size={64} />
                        <span className="text-xs text-[#8C7C72]">{cat.label}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="font-serif-jp text-lg font-bold text-[#3B2F2A]">
                          {only.noodleName}
                        </h4>
                        <p className="text-xs text-[#7D6D63] mt-0.5">
                          {only.eatenAt}
                          {only.eatenTime ? ` ${only.eatenTime}` : ''} · {shopLabel}
                          {isNew ? '（首次到店）' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <BowlScoreIcon fill="full" size={18} />
                        <span className="font-hand text-2xl font-bold text-[#E47D55] tabular-nums">
                          {only.overallScore.toFixed(1)}
                        </span>
                      </div>
                    </div>

                    {typeof only.price === 'number' && Number.isFinite(only.price) && (
                      <div className="text-xs text-[#6B5B53] font-mono-receipt">
                        已记开销：{formatYuan(only.price)}（覆盖 1/1 碗）
                      </div>
                    )}

                    <p className="text-[11px] text-[#9A8B81] pt-2 border-t border-dashed border-[#EAE0D2]">
                      本期只有 1 碗有效记录，暂不生成趋势对比或榜单。
                    </p>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onSelectEntry(only)}
                        className="flex-1 rounded-full bg-[#3B2F2A] py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-95"
                      >
                        翻回那天看原文
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('calendar')}
                        className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-4 py-2.5 text-xs font-semibold text-[#5A4B43]"
                      >
                        看面历
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            );
          })()}

          {/* TAB 2: FULL MONTHLY REPORT (01–06) */}
          {tab === 'monthly' && monthlyReport.mode === 'full' && (
            <div className="space-y-4 animate-fade-up">
              {/* 01 COVER */}
              <section className="paper-card rounded-[26px] p-4 relative overflow-hidden">
                <div className="washi-tape h-4 w-24 -rotate-2 mx-auto mb-2.5 block" />
                <div className="flex items-center justify-between text-[10.5px] font-mono-receipt text-[#9A8B81]">
                  <span>01 · COVER</span>
                  <span>{monthlyReport.periodKey}</span>
                </div>
                <h3 className="font-serif-jp text-[22px] font-bold text-[#3B2F2A] mt-1 leading-snug">
                  {monthlyReport.chineseMonth}的 {monthlyReport.totalBowls} 碗面
                </h3>

                {monthlySelections.coverWasRemoved && (
                  <div className="mt-2 rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-2.5 py-1.5 text-[11px] text-[#8A5A12] inline-flex items-center gap-1.5">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>原封面手账已移除或更改日期，已为你重新推荐，可点下方「挑封面」更换。</span>
                  </div>
                )}

                <div className="mt-3 rounded-2xl overflow-hidden bg-gradient-to-br from-[#FDF0E9] via-[#FAF6F0] to-[#FDF6E3] border border-[#E6DAC9] aspect-[4/3] relative flex items-center justify-center">
                  {monthlySelections.coverPhoto && !monthlySelections.useIllustrationCover ? (
                    <AuthImage
                      src={monthlySelections.coverPhoto}
                      alt={monthlySelections.coverEntry?.noodleName ?? '月报封面'}
                      fallbackText="封面照片离线暂不可用，可点「挑封面」切换"
                      className={`w-full h-full object-cover ${
                        monthlySelections.coverEntry?.useFilmFilter ? 'film-filter' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 px-4 text-center">
                      <EmptyBowlIllustration size={126} />
                      <span className="text-[11px] text-[#8C7C72]">手绘暖纸封面</span>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center gap-1.5 flex-wrap">
                    <span className="rounded-full bg-[#3B2F2A]/90 border border-[#FFFDF9]/30 backdrop-blur-xs px-3 py-1 text-xs font-bold text-[#FFFDF9] tabular-nums">
                      {monthlyReport.totalBowls} 碗
                    </span>
                    <span className="rounded-full bg-[#FFFDF9]/92 backdrop-blur-xs border border-[#EAE0D2] px-3 py-1 text-xs font-bold text-[#3B2F2A] tabular-nums">
                      {monthlyReport.eatingDays} 个吃面日
                    </span>
                    {monthlyReport.avgScore !== null && (
                      <span className="rounded-full bg-[#FDF0E9]/95 border border-[#F4C8B3] px-2.5 py-1 text-xs font-bold text-[#C65B32] tabular-nums">
                        均分 {monthlyReport.avgScore.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-[13px] leading-relaxed text-[#4E4039]">
                  {monthlyReport.narrativeLines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>

                <div className="mt-3.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerMode('cover')}
                    className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#DFD2C0] px-3.5 py-2 text-xs font-bold text-[#5A4B43] active:scale-95"
                  >
                    <ImageIcon size={13} className="text-[#E47D55]" />
                    挑封面
                  </button>
                  {monthlySelections.coverEntry && (
                    <button
                      type="button"
                      onClick={() => onSelectEntry(monthlySelections.coverEntry!)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-2 text-xs font-bold text-[#C65B32] active:scale-95"
                    >
                      翻回那天
                      <ChevronRight size={13} />
                    </button>
                  )}
                </div>
              </section>

              {/* 02 EXPLORATION */}
              <section className="paper-card rounded-[24px] p-4 space-y-3">
                <ChapterHeader index="02" title="探店足迹" subtitle="新店按全部有效历史首次到店判定" />
                <div className="grid grid-cols-2 gap-2.5">
                  <MetricTile label="首次到店" value={`${monthlyReport.newShopCount}`} unit="家新店" tone="yolk" />
                  <MetricTile label="共到访面馆" value={`${monthlyReport.visitedShopCount}`} unit="家" tone="matcha" />
                </div>
                {(monthlyReport.homemadeCount > 0 || monthlyReport.untaggedShopCount > 0) && (
                  <p className="text-[11px] text-[#8C7C72]">
                    {[
                      monthlyReport.homemadeCount > 0 ? `在家自煮 ${monthlyReport.homemadeCount} 碗` : '',
                      monthlyReport.untaggedShopCount > 0 ? `未标记门店 ${monthlyReport.untaggedShopCount} 碗` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    （不计入门店数）
                  </p>
                )}

                {monthlyReport.topShops.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-xs font-bold text-[#5A4B43]">
                      {monthlyReport.topShops.length > 1
                        ? `最常回去（${monthlyReport.topShops.length} 家并列 · 各 ${monthlyReport.topShops[0].visitDays} 天）`
                        : '最常回去的一家'}
                    </div>
                    {monthlyReport.topShops.map((shop) => (
                      <button
                        key={shop.shopKey}
                        type="button"
                        onClick={() => onOpenShopArchive(shop.shopKey)}
                        className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.985]"
                      >
                        <div className="min-w-0">
                          <div className="font-serif-jp text-sm font-bold text-[#3B2F2A] truncate">
                            {shop.shopName}
                          </div>
                          <div className="text-[11px] text-[#8C7C72] mt-0.5 tabular-nums">
                            到店 {shop.visitDays} 天 · {shop.bowls} 碗
                            {shop.avgScore !== null ? ` · 均分 ${shop.avgScore.toFixed(1)}` : ''}
                          </div>
                        </div>
                        <ChevronRight size={15} className="text-[#B5A79D] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {monthlyReport.newShops.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-dashed border-[#EAE0D2]">
                    <div className="text-xs font-bold text-[#5A4B43]">本月新探门店</div>
                    <div className="flex flex-wrap gap-1.5">
                      {monthlyReport.newShops.map((shop) => (
                        <button
                          key={shop.shopKey}
                          type="button"
                          onClick={() => onOpenShopArchive(shop.shopKey)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2.5 py-1 text-[11px] font-semibold text-[#4E7552] max-w-full"
                        >
                          <Compass size={11} className="shrink-0" />
                          <span className="truncate max-w-[180px]">{shop.shopName}</span>
                          <span className="text-[10px] opacity-75 shrink-0">
                            {shop.firstDateInPeriod.slice(5)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* 03 FLAVOR */}
              <section className="paper-card rounded-[24px] p-4 space-y-3">
                <ChapterHeader index="03" title="本月味道" subtitle="最常吃的品类与个人最高分" />
                {monthlyReport.topCategories.length > 0 && (
                  <div className="rounded-2xl bg-[#FDF6E3]/75 border border-[#EFE0B3] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[#8B641E]">
                        {monthlyReport.topCategories.length > 1 ? '最常吃品类（并列）' : '最常吃的品类'}
                      </div>
                      <div className="font-serif-jp text-base font-bold text-[#3B2F2A] mt-0.5 truncate">
                        {monthlyReport.topCategories
                          .map((c) => CATEGORY_MAP[c.category].label)
                          .join(' / ')}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E6D5A7] px-2.5 py-1 text-xs font-bold text-[#9A6510] tabular-nums">
                      {monthlyReport.topCategories.length > 1 ? '各 ' : ''}
                      {monthlyReport.topCategories[0].count} 碗
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  {monthlyReport.categoryStats.map((item) => {
                    const meta = CATEGORY_MAP[item.category];
                    return (
                      <div key={item.category} className="flex items-center gap-2 text-xs">
                        <div className="w-16 shrink-0 inline-flex items-center gap-1 text-[#5A4B43]">
                          <CategoryArtIcon category={item.category} size={15} />
                          <span className="truncate">{meta.shortLabel}</span>
                        </div>
                        <div className="flex-1 h-2.5 rounded-full bg-[#F2EAE0] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(item.percent, 8)}%`, backgroundColor: meta.accent }}
                          />
                        </div>
                        <span className="w-24 shrink-0 text-right font-mono-receipt text-[10.5px] text-[#7D6D63] tabular-nums">
                          {item.count}/{monthlyReport.totalBowls}
                          {item.avgScore !== null ? ` · ${item.avgScore.toFixed(1)}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {monthlyReport.topRatedScore !== null && monthlyReport.topRatedEntries.length > 0 && (
                  <div className="pt-2.5 border-t border-dashed border-[#EAE0D2] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#5A4B43]">
                        本月个人最高分（{monthlyReport.topRatedScore.toFixed(1)} 分）
                      </span>
                      {monthlyReport.topRatedEntries.length > 1 && (
                        <span className="text-[10.5px] text-[#C65B32] font-semibold">
                          共 {monthlyReport.topRatedEntries.length} 碗并列
                        </span>
                      )}
                    </div>
                    {monthlyReport.topRatedEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectEntry(entry)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#F2EAE0] shrink-0 flex items-center justify-center">
                            {entry.photos[0] ? (
                              <AuthImage
                                src={entry.photos[0]}
                                alt={entry.noodleName}
                                fallbackText="缺图"
                                className="w-full h-full object-cover !text-[8.5px]"
                              />
                            ) : (
                              <CategoryArtIcon category={entry.category} size={20} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-serif-jp text-[13.5px] font-bold text-[#3B2F2A] truncate">
                              {entry.noodleName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate">
                              {entry.eatenAt} · {getDisplayShopLabel(entry)}
                            </div>
                          </div>
                        </button>
                        {entry.photos[0] && (
                          monthlySelections.coverEntry?.id === entry.id && !monthlySelections.useIllustrationCover ? (
                            <span className="shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[10px] font-bold text-[#C65B32]">
                              当前封面
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSelectCover(entry.id)}
                              className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-2.5 py-1 text-[10px] font-bold text-[#6B5B53]"
                            >
                              设封面
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 04 SPENDING (Hidden completely when pricedCount === 0 per PRD §7.2) */}
              {!monthlyReport.spending.hideCard && (
                <section className="paper-card rounded-[24px] p-4 space-y-2.5">
                  <ChapterHeader index="04" title="吃面花费" subtitle="未填价自动跳过，明确填 ¥0 计入已记录" />
                  <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 flex items-baseline justify-between gap-2">
                    <div>
                      <div className="text-xs text-[#7D6D63] inline-flex items-center gap-1">
                        <Wallet size={13} className="text-[#E47D55]" />
                        <span>
                          已记 {formatYuan(monthlyReport.spending.totalYuan)}，覆盖{' '}
                          {monthlyReport.spending.pricedCount}/{monthlyReport.spending.totalBowls} 碗
                        </span>
                      </div>
                      {monthlyReport.spending.avgPerPricedBowl !== null && (
                        <div className="text-[11px] text-[#8C7C72] mt-1 font-mono-receipt">
                          有价记录单碗平均：{formatYuan(monthlyReport.spending.avgPerPricedBowl)}
                        </div>
                      )}
                    </div>
                    <div className="font-hand text-3xl font-bold text-[#3B2F2A] tabular-nums shrink-0">
                      {formatYuan(monthlyReport.spending.totalYuan)}
                    </div>
                  </div>
                </section>
              )}

              {/* 05 CONTEXT */}
              {renderContextSection(monthlyReport.context, monthlyReport.totalBowls)}

              {/* 06 KEEPSAKE (User-selected only; NEVER auto-extracts raw diary text) */}
              <section className="paper-card rounded-[24px] p-4 space-y-3">
                <ChapterHeader index="06" title="留给自己的话" subtitle="由你亲自挑选，默认不摘录私人日记正文" />
                {monthlySelections.favoriteWasRemoved && (
                  <p className="text-[11px] text-[#8A5A12] bg-[#FFF8EB] border border-[#F0D6A8] rounded-xl px-2.5 py-1.5">
                    之前选中的手账已移除或更改日期，可以重新挑选一篇。
                  </p>
                )}
                {monthlySelections.favoriteEntry ? (
                  <div className="rounded-2xl bg-[#FDF0E9]/60 border border-[#F4C8B3] p-3 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#F2EAE0] shrink-0 flex items-center justify-center border border-[#E6DAC9]">
                        {monthlySelections.favoriteEntry.photos[0] ? (
                          <AuthImage
                            src={monthlySelections.favoriteEntry.photos[0]}
                            alt={monthlySelections.favoriteEntry.noodleName}
                            fallbackText="缺图"
                            className="w-full h-full object-cover !text-[9px]"
                          />
                        ) : (
                          <CategoryArtIcon category={monthlySelections.favoriteEntry.category} size={26} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10.5px] font-bold text-[#C65B32]">本月最想再看</div>
                        <div className="font-serif-jp text-[15px] font-bold text-[#3B2F2A] truncate">
                          {monthlySelections.favoriteEntry.noodleName}
                        </div>
                        <div className="text-[11px] text-[#7D6D63] truncate">
                          {monthlySelections.favoriteEntry.eatenAt} ·{' '}
                          {getDisplayShopLabel(monthlySelections.favoriteEntry)} ·{' '}
                          {monthlySelections.favoriteEntry.overallScore.toFixed(1)} 分
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEntry(monthlySelections.favoriteEntry!)}
                        className="flex-1 rounded-full bg-[#3B2F2A] py-2 text-xs font-bold text-[#FFFDF9]"
                      >
                        回看这篇手账
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickerMode('favorite')}
                        className="rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-3 py-2 text-xs font-semibold text-[#5A4B43]"
                      >
                        更换
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPickerMode('favorite')}
                    className="w-full rounded-2xl bg-[#FAF6F0] border border-dashed border-[#DFD2C0] px-4 py-4 flex items-center justify-between text-left active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-2.5">
                      <Heart size={16} className="text-[#E47D55]" />
                      <div>
                        <div className="text-xs font-bold text-[#3B2F2A]">选一篇最想再看的手账</div>
                        <div className="text-[11px] text-[#8C7C72]">放在月报末尾，随时一键翻回那天</div>
                      </div>
                    </div>
                    <ChevronRight size={15} className="text-[#B5A79D]" />
                  </button>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: FULL ANNUAL REPORT (01–06) */}
          {tab === 'annual' && annualReport.mode === 'full' && (
            <div className="space-y-4 animate-fade-up">
              {/* 01 COVER */}
              <section className="paper-card rounded-[26px] p-4 relative overflow-hidden">
                <div className="washi-tape washi-tape-pink h-4 w-28 rotate-1 mx-auto mb-2.5 block" />
                <div className="flex items-center justify-between text-[10.5px] font-mono-receipt text-[#9A8B81]">
                  <span>01 · ANNUAL COVER</span>
                  <span>{annualReport.year}</span>
                </div>
                <h3 className="font-serif-jp text-[23px] font-bold text-[#3B2F2A] mt-1">
                  {annualReport.year} 年的 {annualReport.totalBowls} 碗面
                </h3>

                {annualSelections.coverWasRemoved && (
                  <div className="mt-2 rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-2.5 py-1.5 text-[11px] text-[#8A5A12] inline-flex items-center gap-1.5">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>原年度封面手账已移除，已为你重新推荐，可随时更换。</span>
                  </div>
                )}

                <div className="mt-3 rounded-2xl overflow-hidden bg-gradient-to-br from-[#FDF0E9] via-[#FAF6F0] to-[#FAEEF0] border border-[#E6DAC9] aspect-[4/3] relative flex items-center justify-center">
                  {annualSelections.coverPhoto && !annualSelections.useIllustrationCover ? (
                    <AuthImage
                      src={annualSelections.coverPhoto}
                      alt={`${annualReport.year} 年度封面`}
                      fallbackText="封面照片离线暂不可用"
                      className={`w-full h-full object-cover ${
                        annualSelections.coverEntry?.useFilmFilter ? 'film-filter' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <EmptyBowlIllustration size={126} />
                      <span className="text-[11px] text-[#8C7C72]">{annualReport.year} 手绘年度封面</span>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center gap-1.5 flex-wrap">
                    <span className="rounded-full bg-[#3B2F2A]/92 border border-[#FFFDF9]/30 px-3 py-1 text-xs font-bold text-[#FFFDF9] tabular-nums">
                      全年 {annualReport.totalBowls} 碗
                    </span>
                    <span className="rounded-full bg-[#FFFDF9]/92 border border-[#EAE0D2] px-3 py-1 text-xs font-bold text-[#3B2F2A] tabular-nums">
                      {annualReport.eatingDays} 天 · {annualReport.activeMonthCount} 个月
                    </span>
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-[13px] leading-relaxed text-[#4E4039]">
                  {annualReport.narrativeLines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>

                <div className="mt-3.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerMode('cover')}
                    className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#DFD2C0] px-3.5 py-2 text-xs font-bold text-[#5A4B43] active:scale-95"
                  >
                    <ImageIcon size={13} className="text-[#E47D55]" />
                    选年度照片
                  </button>
                  {annualSelections.coverEntry && (
                    <button
                      type="button"
                      onClick={() => onSelectEntry(annualSelections.coverEntry!)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-3.5 py-2 text-xs font-bold text-[#C65B32] active:scale-95"
                    >
                      翻回那天
                      <ChevronRight size={13} />
                    </button>
                  )}
                </div>
              </section>

              {/* 02 ANNUAL EXPLORATION */}
              <section className="paper-card rounded-[24px] p-4 space-y-3">
                <ChapterHeader index="02" title="城市与常去小店" subtitle="未知城市不凑数 · 常去按到店日数并列排名" />
                <div className="grid grid-cols-3 gap-2">
                  <MetricTile label="去过城市" value={`${annualReport.cityCount}`} unit="座" tone="tamago" />
                  <MetricTile label="首次探店" value={`${annualReport.newShopCount}`} unit="家" tone="yolk" />
                  <MetricTile label="到访总店" value={`${annualReport.visitedShopCount}`} unit="家" tone="matcha" />
                </div>

                {annualReport.cities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {annualReport.cities.map((c) => (
                      <span
                        key={c.city}
                        className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#5A4B43] tabular-nums"
                      >
                        <MapPin size={10.5} className="text-[#E47D55]" />
                        {c.city} · {c.bowls} 碗
                      </span>
                    ))}
                  </div>
                )}
                {annualReport.unknownCityEntryCount > 0 && (
                  <p className="text-[10.5px] text-[#8C7C72]">
                    另有 {annualReport.unknownCityEntryCount} 碗到店记录未标明城市（未计入城市数）
                  </p>
                )}

                {annualReport.topShops.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-dashed border-[#EAE0D2]">
                    <div className="text-xs font-bold text-[#5A4B43]">常去面馆前 3 名</div>
                    {annualReport.topShops.map((shop) => (
                      <button
                        key={shop.shopKey}
                        type="button"
                        onClick={() => onOpenShopArchive(shop.shopKey)}
                        className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.985]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              shop.rank === 1
                                ? 'bg-[#E47D55] text-white'
                                : shop.rank === 2
                                  ? 'bg-[#7F9E82] text-white'
                                  : 'bg-[#E2AC44] text-white'
                            }`}
                          >
                            {shop.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="font-serif-jp text-sm font-bold text-[#3B2F2A] truncate">
                              {shop.shopName}
                            </div>
                            <div className="text-[11px] text-[#8C7C72] tabular-nums">
                              到店 {shop.visitDays} 天 · {shop.bowls} 碗
                              {shop.avgScore !== null ? ` · 均分 ${shop.avgScore.toFixed(1)}` : ''}
                            </div>
                          </div>
                        </div>
                        <ChevronRight size={14} className="text-[#B5A79D] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* 03 ANNUAL FLAVOR & 12-MONTH RHYTHM */}
              <section className="paper-card rounded-[24px] p-4 space-y-3.5">
                <ChapterHeader index="03" title="年度节奏与味道" subtitle="各品类均单独标注分母与均分" />
                <div>
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-bold text-[#5A4B43]">每月碗数</span>
                    <button
                      type="button"
                      onClick={() => setShowAnnualMonthTable((v) => !v)}
                      className="inline-flex items-center gap-0.5 text-[11px] text-[#C65B32] font-semibold"
                    >
                      {showAnnualMonthTable ? '收起明细' : '查看数据表'}
                      {showAnnualMonthTable ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                  {(() => {
                    const maxBowls = Math.max(1, ...annualReport.monthlyBreakdown.map((m) => m.bowls));
                    const busiestSet = new Set(annualReport.busiestMonths.map((m) => m.month));
                    return (
                      <div className="grid grid-cols-12 gap-1 items-end h-32 pt-3 pb-1.5 px-1.5 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2]">
                        {annualReport.monthlyBreakdown.map((pt) => {
                          const hPx = pt.bowls > 0 ? Math.max(10, Math.round((pt.bowls / maxBowls) * 76)) : 4;
                          const isTop = busiestSet.has(pt.month);
                          return (
                            <button
                              key={pt.month}
                              type="button"
                              onClick={() => {
                                setYearMonth(pt.yearMonth);
                                setTab('monthly');
                              }}
                              aria-label={`${pt.month}月 ${pt.bowls} 碗，点击查看月报`}
                              className="flex flex-col items-center justify-end h-full gap-1"
                            >
                              <span
                                className={`text-[8.5px] font-mono-receipt tabular-nums leading-none ${
                                  isTop ? 'text-[#C65B32] font-bold' : 'text-[#7D6D63]'
                                }`}
                              >
                                {pt.bowls > 0 ? pt.bowls : ''}
                              </span>
                              <div
                                className="w-full rounded-t-md transition-all"
                                style={{
                                  height: `${hPx}px`,
                                  backgroundColor:
                                    pt.bowls === 0 ? '#E8DEC9' : isTop ? '#E47D55' : '#D9A78B',
                                }}
                              />
                              <span className="text-[9px] text-[#8C7C72] tabular-nums leading-none">
                                {pt.month}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {showAnnualMonthTable && (
                    <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] font-mono-receipt">
                      {annualReport.monthlyBreakdown.map((pt) => (
                        <div
                          key={pt.month}
                          className="rounded-lg bg-[#FAF6F0] px-2 py-1 flex items-center justify-between text-[#5A4B43]"
                        >
                          <span>{pt.month}月</span>
                          <span>
                            {pt.bowls}碗/{pt.eatingDays}天
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Category scores with explicit denominators */}
                <div className="space-y-2 pt-2 border-t border-dashed border-[#EAE0D2]">
                  <div className="text-xs font-bold text-[#5A4B43]">不同品类与评分</div>
                  {annualReport.categoryStats.map((item) => {
                    const meta = CATEGORY_MAP[item.category];
                    return (
                      <div key={item.category} className="flex items-center gap-2 text-xs">
                        <div className="w-20 shrink-0 inline-flex items-center gap-1 text-[#5A4B43]">
                          <CategoryArtIcon category={item.category} size={15} />
                          <span className="truncate">{meta.shortLabel}</span>
                        </div>
                        <div className="flex-1 h-2.5 rounded-full bg-[#F2EAE0] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(item.percent, 8)}%`, backgroundColor: meta.accent }}
                          />
                        </div>
                        <span className="w-28 shrink-0 text-right font-mono-receipt text-[10px] text-[#7D6D63] tabular-nums">
                          {item.count}碗 · 均分{item.avgScore?.toFixed(1) ?? '—'} (n={item.scoredCount})
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Annual menu */}
                {annualReport.annualMenu.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-dashed border-[#EAE0D2]">
                    <div className="text-xs font-bold text-[#5A4B43]">年度面单</div>
                    {annualReport.annualMenu.slice(0, 6).map((dish, idx) => (
                      <button
                        key={`${dish.noodleName}-${idx}`}
                        type="button"
                        onClick={() => handleOpenEntryById(dish.entryIds[0])}
                        className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 flex items-center justify-between gap-2 text-left text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-[#3B2F2A] truncate block">
                            {dish.noodleName}
                          </span>
                          <span className="text-[10.5px] text-[#8C7C72] truncate block">
                            {dish.sampleShopName} · 最近 {dish.latestDate}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono-receipt text-[11px] text-[#C65B32] font-bold tabular-nums">
                          {dish.count} 次{dish.avgScore !== null ? ` · ${dish.avgScore.toFixed(1)}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* 04 ANNUAL SPENDING */}
              {!annualReport.spending.hideCard && (
                <section className="paper-card rounded-[24px] p-4 space-y-3">
                  <ChapterHeader index="04" title="全年花费" subtitle="仅统计有价记录，缺失自动跳过" />
                  <div className="grid grid-cols-2 gap-2.5">
                    <MetricTile
                      label={`已记总额（覆盖 ${annualReport.spending.pricedCount}/${annualReport.spending.totalBowls}）`}
                      value={formatYuan(annualReport.spending.totalYuan)}
                      tone="yolk"
                    />
                    <MetricTile
                      label="有价单碗平均"
                      value={
                        annualReport.spending.avgPerPricedBowl !== null
                          ? formatYuan(annualReport.spending.avgPerPricedBowl)
                          : '—'
                      }
                      tone="tamago"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#5A4B43]">分月开销</span>
                    <button
                      type="button"
                      onClick={() => setShowAnnualSpendTable((v) => !v)}
                      className="inline-flex items-center gap-0.5 text-[11px] text-[#C65B32] font-semibold"
                    >
                      {showAnnualSpendTable ? '收起明细' : '查看逐月金额'}
                      {showAnnualSpendTable ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                  {(() => {
                    const maxCents = Math.max(1, ...annualReport.monthlyBreakdown.map((m) => m.totalCents));
                    return (
                      <div className="grid grid-cols-12 gap-1 items-end h-20 pt-2 pb-1 px-1 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2]">
                        {annualReport.monthlyBreakdown.map((pt) => {
                          const hPct =
                            pt.totalCents > 0 ? Math.max(14, Math.round((pt.totalCents / maxCents) * 100)) : 4;
                          return (
                            <div key={pt.month} className="flex flex-col items-center justify-end h-full gap-1">
                              <div className="w-full flex-1 flex items-end">
                                <div
                                  className="w-full rounded-t-md"
                                  style={{
                                    height: `${hPct}%`,
                                    backgroundColor: pt.pricedCount > 0 ? '#7F9E82' : '#E8DEC9',
                                  }}
                                />
                              </div>
                              <span className="text-[9px] text-[#8C7C72] tabular-nums leading-none">
                                {pt.month}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {showAnnualSpendTable && (
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono-receipt">
                      {annualReport.monthlyBreakdown
                        .filter((pt) => pt.pricedCount > 0)
                        .map((pt) => (
                          <div
                            key={pt.month}
                            className="rounded-lg bg-[#FAF6F0] px-2.5 py-1 flex items-center justify-between text-[#5A4B43]"
                          >
                            <span>{pt.month}月</span>
                            <span>
                              {formatYuan(pt.totalYuan)} ({pt.pricedCount}/{pt.bowls})
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              )}

              {/* 05 CONTEXT + SEASONS */}
              {renderContextSection(
                annualReport.context,
                annualReport.totalBowls,
                annualReport.context.topScenarioLabel
              )}

              <section className="paper-card rounded-[24px] p-4 space-y-2.5">
                <div className="text-xs font-bold text-[#5A4B43]">四季面食照片</div>
                <div className="grid grid-cols-2 gap-2.5">
                  {annualReport.seasons.map((s) => {
                    const meta = SEASON_META[s.id];
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={!s.coverEntry}
                        onClick={() => s.coverEntry && onSelectEntry(s.coverEntry)}
                        className="rounded-2xl overflow-hidden border border-[#EAE0D2] text-left bg-[#FAF6F0] disabled:opacity-75"
                      >
                        <div className="aspect-[4/3] relative flex items-center justify-center" style={{ backgroundColor: meta.bg }}>
                          {s.coverEntry?.photos[0] ? (
                            <AuthImage
                              src={s.coverEntry.photos[0]}
                              alt={s.label}
                              fallbackText="缺图"
                              className="w-full h-full object-cover !text-[9.5px]"
                            />
                          ) : (
                            <span className="font-serif-jp text-2xl font-bold opacity-35" style={{ color: meta.accent }}>
                              {s.shortLabel}
                            </span>
                          )}
                          <span
                            className="absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold text-[#FFFDF9]"
                            style={{ backgroundColor: s.id === 'summer' ? '#C48A22' : meta.accent }}
                          >
                            {s.shortLabel} · {s.bowls}碗
                          </span>
                        </div>
                        <div className="px-2.5 py-1.5">
                          <div className="text-[11px] font-bold text-[#3B2F2A] truncate">
                            {s.coverEntry ? s.coverEntry.noodleName : meta.monthsLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 06 ANNUAL MOMENTS & NEXT-YEAR WISH */}
              <section className="paper-card rounded-[24px] p-4 space-y-3.5">
                <ChapterHeader
                  index="06"
                  title="3 个年度瞬间与来年心愿"
                  subtitle="由你亲手挑选，默认不摘录私人日记正文"
                />

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#5A4B43]">
                      年度瞬间（{annualSelections.annualMoments.length}/{MAX_ANNUAL_MOMENTS}）
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickerMode('moments')}
                      className="text-[11px] font-bold text-[#C65B32]"
                    >
                      {annualSelections.annualMoments.length > 0 ? '调整挑选' : '去挑选'}
                    </button>
                  </div>

                  {annualSelections.annualMoments.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setPickerMode('moments')}
                      className="w-full rounded-2xl bg-[#FAF6F0] border border-dashed border-[#DFD2C0] py-4 text-xs text-[#8C7C72] inline-flex items-center justify-center gap-1.5"
                    >
                      <Sparkles size={13} className="text-[#E47D55]" />
                      从 {annualReport.year} 年挑出最难忘的 3 碗
                    </button>
                  ) : (
                    <div className="space-y-2">
                      {annualSelections.annualMoments.map((m, idx) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onSelectEntry(m)}
                          className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center gap-2.5 text-left"
                        >
                          <span className="w-5 h-5 rounded-full bg-[#E47D55] text-[#FFFDF9] text-[10.5px] font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="font-serif-jp text-xs font-bold text-[#3B2F2A] truncate">
                              {m.noodleName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate">
                              {m.eatenAt} · {getDisplayShopLabel(m)} · {m.overallScore.toFixed(1)} 分
                            </div>
                          </div>
                          <ChevronRight size={14} className="text-[#B5A79D]" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-dashed border-[#EAE0D2] space-y-2">
                  <label className="block text-xs font-bold text-[#5A4B43]">
                    一碗来年想吃的面
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={40}
                      value={wishDraft}
                      onChange={(e) => setWishDraft(e.target.value)}
                      placeholder={`例如：想去试试木桥面馆的柚子盐拉面`}
                      className="flex-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveNextYearWish(wishDraft)}
                      className="shrink-0 rounded-xl bg-[#3B2F2A] px-3 py-2 text-xs font-bold text-[#FFFDF9] active:scale-95"
                    >
                      记下
                    </button>
                  </div>
                  {pendingWishSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {pendingWishSuggestions.map((label) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => handleSaveNextYearWish(label)}
                          className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[10.5px] text-[#C65B32] truncate max-w-full"
                        >
                          + {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Sticky Bottom Share Bar (only on report tabs with >= 1 bowl) */}
        {tab !== 'calendar' && activeReport.totalBowls >= 1 && (
          <div className="shrink-0 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] px-4 pt-2.5 pb-3.5 safe-bottom flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPosterFormat(tab === 'annual' ? 'annual' : 'monthly')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#E47D55] py-3 text-[13.5px] font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.3)] active:scale-[0.98] transition-transform"
            >
              <Share2 size={16} />
              <span>{tab === 'annual' ? '生成年度回忆 9:16' : '生成月度手账 3:4'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (tab === 'monthly') {
                  const targetYear = monthlyReport.year;
                  setYear(targetYear);
                  setPosterFormat('annual');
                } else {
                  if (monthlyReport.totalBowls === 0) {
                    const fallbackYm =
                      periods.months.find(
                        (m) => m.startsWith(`${annualReport.year}-`) && (periods.monthCounts[m] ?? 0) > 0
                      ) ?? periods.months.find((m) => (periods.monthCounts[m] ?? 0) > 0);
                    if (fallbackYm) setYearMonth(fallbackYm);
                  }
                  setPosterFormat('monthly');
                }
              }}
              className="shrink-0 rounded-2xl bg-[#FAF6F0] border border-[#DFD2C0] px-3 py-3 text-xs font-bold text-[#5A4B43] active:scale-95"
            >
              {tab === 'monthly' ? '年报 9:16' : '月报 3:4'}
            </button>
          </div>
        )}

        {/* Entry / Cover Picker Drawer */}
        {pickerMode && (
          <div className="absolute inset-0 z-[54] bg-[#3B2F2A]/45 backdrop-blur-[2px] flex items-end justify-center">
            <div className="w-full max-h-[76dvh] bg-[#FFFDF9] rounded-t-[26px] border-t border-[#EAE0D2] flex flex-col animate-sheet-up">
              <div className="px-4 py-3 border-b border-[#EAE0D2] flex items-center justify-between">
                <h3 className="font-serif-jp text-sm font-bold text-[#3B2F2A]">
                  {pickerMode === 'cover'
                    ? '选择封面照片'
                    : pickerMode === 'favorite'
                      ? '选一篇最想再看的手账'
                      : `挑选年度瞬间（${annualSelections.annualMoments.length}/${MAX_ANNUAL_MOMENTS}）`}
                </h3>
                <button
                  type="button"
                  onClick={() => setPickerMode(null)}
                  aria-label="关闭选择面板"
                  className="w-8 h-8 rounded-full bg-[#FAF6F0] flex items-center justify-center text-[#6B5B53]"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2 safe-bottom">
                {pickerMode === 'cover' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSelectCover(null)}
                      className={`w-full rounded-2xl p-3 border text-left flex items-center justify-between text-xs font-bold ${
                        activeSelections.useIllustrationCover
                          ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
                          : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#5A4B43]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Utensils size={14} />
                        改用手绘暖纸插画封面（不放照片）
                      </span>
                      {activeSelections.useIllustrationCover && <Check size={14} />}
                    </button>
                    {activeReport.entriesWithPhotos.length === 0 ? (
                      <p className="text-center text-xs text-[#8C7C72] py-6">
                        本期还没有带照片的手账，使用手绘封面也很温柔哦。
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        {activeReport.entriesWithPhotos.map((entry) => {
                          const isSelected =
                            !activeSelections.useIllustrationCover &&
                            activeSelections.coverEntry?.id === entry.id;
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => handleSelectCover(entry.id)}
                              className={`rounded-2xl overflow-hidden border text-left ${
                                isSelected ? 'border-2 border-[#E47D55]' : 'border-[#EAE0D2]'
                              }`}
                            >
                              <div className="aspect-square relative bg-[#F2EAE0]">
                                <AuthImage
                                  src={entry.photos[0]}
                                  alt={entry.noodleName}
                                  fallbackText="缺图"
                                  className="w-full h-full object-cover !text-[9.5px]"
                                />
                                {isSelected && (
                                  <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#E47D55] text-white flex items-center justify-center">
                                    <Check size={13} />
                                  </span>
                                )}
                              </div>
                              <div className="p-2 bg-[#FFFDF9]">
                                <div className="text-xs font-bold text-[#3B2F2A] truncate">
                                  {entry.noodleName}
                                </div>
                                <div className="text-[10px] text-[#8C7C72] tabular-nums">
                                  {entry.eatenAt} · {entry.overallScore.toFixed(1)}分
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {pickerMode === 'favorite' && (
                  <>
                    {monthlySelections.favoriteEntry && (
                      <button
                        type="button"
                        onClick={() => handleSelectFavorite(null)}
                        className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] py-2 text-xs text-[#8C7C72]"
                      >
                        清除当前选择
                      </button>
                    )}
                    {monthlyReport.entries.map((entry) => {
                      const active = monthlySelections.favoriteEntry?.id === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleSelectFavorite(entry.id)}
                          className={`w-full rounded-2xl p-2.5 border flex items-center justify-between gap-2 text-left ${
                            active
                              ? 'bg-[#FDF0E9] border-[#E47D55]'
                              : 'bg-[#FAF6F0] border-[#EAE0D2]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#3B2F2A] truncate">
                              {entry.noodleName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate">
                              {entry.eatenAt} · {getDisplayShopLabel(entry)} · {entry.overallScore.toFixed(1)}分
                            </div>
                          </div>
                          {active && <Check size={15} className="text-[#E47D55] shrink-0" />}
                        </button>
                      );
                    })}
                  </>
                )}

                {pickerMode === 'moments' && (
                  <>
                    {annualReport.entries.map((entry) => {
                      const idx = annualSelections.annualMoments.findIndex((m) => m.id === entry.id);
                      const active = idx >= 0;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleToggleAnnualMoment(entry.id)}
                          className={`w-full rounded-2xl p-2.5 border flex items-center justify-between gap-2 text-left ${
                            active
                              ? 'bg-[#FDF0E9] border-[#E47D55]'
                              : 'bg-[#FAF6F0] border-[#EAE0D2]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#3B2F2A] truncate">
                              {entry.noodleName}
                            </div>
                            <div className="text-[10.5px] text-[#8C7C72] truncate">
                              {entry.eatenAt} · {getDisplayShopLabel(entry)} · {entry.overallScore.toFixed(1)}分
                            </div>
                          </div>
                          {active ? (
                            <span className="w-6 h-6 rounded-full bg-[#E47D55] text-white text-xs font-bold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                          ) : (
                            <CalendarDays size={14} className="text-[#B5A79D] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Privacy-first Report Poster Studio */}
      {posterFormat && (
        <Suspense fallback={null}>
          <ReportPosterModal
            open={Boolean(posterFormat)}
            initialFormat={posterFormat}
            monthlyReport={monthlyReport}
            annualReport={annualReport}
            monthlyPref={monthlyPref}
            annualPref={annualPref}
            onChangeFormat={(fmt) => setPosterFormat(fmt)}
            onSavePref={onSavePref}
            onClose={() => setPosterFormat(null)}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}
    </div>
  );
};

const ChapterHeader: React.FC<{ index: string; title: string; subtitle: string }> = ({
  index,
  title,
  subtitle,
}) => (
  <div>
    <div className="flex items-baseline gap-1.5">
      <span className="font-mono-receipt text-[11px] font-bold text-[#E47D55]">{index}</span>
      <h4 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">{title}</h4>
    </div>
    <p className="text-[10.5px] text-[#8C7C72] mt-0.5">{subtitle}</p>
  </div>
);

const MetricTile: React.FC<{
  label: string;
  value: string;
  unit?: string;
  tone: 'yolk' | 'matcha' | 'tamago';
}> = ({ label, value, unit, tone }) => {
  const cls =
    tone === 'yolk'
      ? 'bg-[#FDF0E9]/80 border-[#F5D2C1] text-[#E47D55]'
      : tone === 'matcha'
        ? 'bg-[#EEF4EE]/80 border-[#CFE1D0] text-[#4E7552]'
        : 'bg-[#FDF6E3]/80 border-[#EFE0B3] text-[#B17D1E]';
  return (
    <div className={`rounded-2xl border p-2.5 ${cls}`}>
      <div className="text-[10px] text-[#7D6D63] leading-snug">{label}</div>
      <div className="font-hand text-2xl font-bold leading-none mt-1 tabular-nums">
        {value}
        {unit && <span className="text-[11px] font-sans font-normal ml-0.5">{unit}</span>}
      </div>
    </div>
  );
};
