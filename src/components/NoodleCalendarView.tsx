import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Home,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { CATEGORY_MAP, type NoodleEntry } from '../types/noodle';
import {
  buildCalendarMonth,
  formatChineseDateWithWeekday,
  formatYearMonth,
  formatYuan,
  getAvailableReportPeriods,
  getDisplayShopLabel,
  getLocalTodayStr,
  parseYearMonth,
  resolveEntryHomeCover,
  shiftYearMonth,
  WEEKDAY_LABELS_MON_FIRST,
} from '../utils/timeJournal';
import { AuthImage } from './AuthImage';
import { BowlScoreIcon, CategoryArtIcon } from './icons/NoodleIcons';

interface NoodleCalendarViewProps {
  allEntries: NoodleEntry[];
  displayEntries?: NoodleEntry[];
  yearMonth: string;
  selectedDate: string;
  activeFilterLabels?: string[];
  onClearFilters?: () => void;
  onChangeMonth: (ym: string) => void;
  onSelectDate: (dateStr: string) => void;
  onSelectEntry: (entry: NoodleEntry) => void;
  onBackfillDate: (dateStr: string) => void;
  onOpenMonthlyReport: (ym: string) => void;
  onOpenAnnualReport?: (year: number) => void;
  todayStr?: string;
}

export const NoodleCalendarView: React.FC<NoodleCalendarViewProps> = ({
  allEntries,
  displayEntries,
  yearMonth,
  selectedDate,
  activeFilterLabels = [],
  onClearFilters,
  onChangeMonth,
  onSelectDate,
  onSelectEntry,
  onBackfillDate,
  onOpenMonthlyReport,
  onOpenAnnualReport,
  todayStr: todayOverride,
}) => {
  const todayStr = todayOverride ?? getLocalTodayStr();
  const todayYm = todayStr.slice(0, 7);
  const parsedYm = parseYearMonth(yearMonth) ?? parseYearMonth(todayYm)!;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(parsedYm.year);

  const hasActiveFilter = activeFilterLabels.length > 0;

  const model = useMemo(
    () =>
      buildCalendarMonth({
        allEntries,
        displayEntries,
        yearMonth,
        todayStr,
      }),
    [allEntries, displayEntries, yearMonth, todayStr]
  );

  const { monthCounts } = useMemo(
    () => getAvailableReportPeriods(allEntries, todayStr),
    [allEntries, todayStr]
  );

  const selectedCell = useMemo(() => {
    const found = model.cells.find((c) => c.date === selectedDate);
    if (found) return found;
    // If selected date is outside current grid, build a lightweight synthetic cell
    const isFuture = selectedDate > todayStr;
    return {
      date: selectedDate,
      year: parsedYm.year,
      month: parsedYm.month,
      day: 1,
      inCurrentMonth: selectedDate.startsWith(`${model.yearMonth}-`),
      isToday: selectedDate === todayStr,
      isFuture,
      isPast: selectedDate < todayStr,
      entries: [],
      count: 0,
      coverEntry: null,
      coverPhoto: null,
      coverIsIllustration: false,
      latestEntry: null,
    };
  }, [model.cells, model.yearMonth, parsedYm.month, parsedYm.year, selectedDate, todayStr]);

  const handleTogglePicker = () => {
    if (!pickerOpen) {
      setPickerYear(model.year);
    }
    setPickerOpen((v) => !v);
  };

  const handleJumpToday = () => {
    setPickerOpen(false);
    onChangeMonth(todayYm);
    onSelectDate(todayStr);
  };

  const handleStepMonth = (delta: number) => {
    const nextYm = shiftYearMonth(model.yearMonth, delta);
    setPickerOpen(false);
    onChangeMonth(nextYm);
    if (nextYm === todayYm) {
      onSelectDate(todayStr);
    } else {
      onSelectDate(`${nextYm}-01`);
    }
  };

  const handleCellClick = (cellDate: string, inCurrentMonth: boolean) => {
    if (!inCurrentMonth) {
      onChangeMonth(cellDate.slice(0, 7));
    }
    onSelectDate(cellDate);
  };

  const showTodayButton = model.yearMonth !== todayYm || selectedDate !== todayStr;

  return (
    <div className="space-y-3.5 animate-fade-up">
      {/* Active Filter Indicator (inherits JournalHome search & category filter) */}
      {hasActiveFilter && (
        <div className="rounded-2xl bg-[#FDF6E3]/90 border border-[#EFE0B3] px-3 py-2 flex items-start justify-between gap-2 text-[11.5px]">
          <div className="min-w-0 space-y-0.5 text-[#7E5A17]">
            <div className="inline-flex items-center gap-1 font-semibold flex-wrap">
              <Filter size={12} className="text-[#D38B3A] shrink-0" />
              <span>面历已按当前条件筛选：{activeFilterLabels.join(' · ')}</span>
            </div>
            <p className="text-[10.5px] text-[#9A742B]">
              下方月报始终按完整周期统计，不受筛选影响
            </p>
          </div>
          {onClearFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-[#FFFDF9] border border-[#E6D5A7] px-2.5 py-1 text-[11px] font-bold text-[#8B641E] active:scale-95"
            >
              <X size={11} />
              清除
            </button>
          )}
        </div>
      )}

      {/* Main Calendar Card */}
      <section className="paper-card rounded-[24px] p-2.5 min-[360px]:p-3.5 sm:p-4 relative">
        {/* Month Navigation Header */}
        <div className="flex items-center justify-between gap-1 mb-2.5 min-[360px]:mb-3">
          <div className="flex items-center gap-0.5 min-[360px]:gap-1 min-w-0">
            <button
              type="button"
              onClick={() => handleStepMonth(-1)}
              aria-label="上一个月"
              className="w-8 h-8 min-[360px]:w-10 min-[360px]:h-10 shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] active:scale-95 transition-transform"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={handleTogglePicker}
              aria-expanded={pickerOpen}
              aria-label="选择年月"
              className="inline-flex items-center gap-0.5 min-[360px]:gap-1 rounded-full px-1.5 min-[360px]:px-3 py-1.5 min-[360px]:py-2 text-[13.5px] min-[360px]:text-[15.5px] font-serif-jp font-bold text-[#3B2F2A] whitespace-nowrap shrink-0 hover:bg-[#FAF6F0] active:scale-95 transition-colors"
            >
              <span>{model.title}</span>
              <ChevronDown
                size={14}
                className={`text-[#8C7C72] shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => handleStepMonth(1)}
              aria-label="下一个月"
              className="w-8 h-8 min-[360px]:w-10 min-[360px]:h-10 shrink-0 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#5A4B43] active:scale-95 transition-transform"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          {showTodayButton ? (
            <button
              type="button"
              onClick={handleJumpToday}
              className="shrink-0 whitespace-nowrap rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 min-[360px]:px-3 py-1 min-[360px]:py-1.5 text-[10px] min-[360px]:text-[11px] font-bold text-[#C65B32] active:scale-95"
            >
              回到今天
            </button>
          ) : (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 min-[360px]:px-2.5 py-1 text-[10px] min-[360px]:text-[10.5px] font-semibold text-[#4E7552]">
              本月
            </span>
          )}
        </div>

        {/* Inline Year/Month Quick Picker */}
        {pickerOpen && (
          <div className="mb-3 rounded-2xl bg-[#FAF6F0] border border-[#E6DAC9] p-3 space-y-2.5 animate-fade-up">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPickerYear((y) => y - 1)}
                aria-label="上一年"
                className="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="font-serif-jp text-sm font-bold text-[#3B2F2A] tabular-nums">
                {pickerYear} 年
              </span>
              <button
                type="button"
                onClick={() => setPickerYear((y) => y + 1)}
                aria-label="下一年"
                className="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 12 }, (_, idx) => {
                const m = idx + 1;
                const ym = formatYearMonth(pickerYear, m);
                const count = monthCounts[ym] ?? 0;
                const isActive = ym === model.yearMonth;
                const isNow = ym === todayYm;
                return (
                  <button
                    key={ym}
                    type="button"
                    onClick={() => {
                      onChangeMonth(ym);
                      onSelectDate(isNow ? todayStr : `${ym}-01`);
                      setPickerOpen(false);
                    }}
                    className={`rounded-xl py-2 px-1 text-center border transition-colors ${
                      isActive
                        ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                        : isNow
                          ? 'bg-[#FDF0E9] text-[#C65B32] border-[#E47D55]'
                          : 'bg-[#FFFDF9] text-[#5A4B43] border-[#EAE0D2]'
                    }`}
                  >
                    <div className="text-xs font-bold">{m}月</div>
                    <div
                      className={`text-[9.5px] mt-0.5 tabular-nums ${
                        isActive ? 'text-[#F5D2C1]' : count > 0 ? 'text-[#E47D55]' : 'text-[#B8ABA0]'
                      }`}
                    >
                      {count > 0 ? `${count} 碗` : '—'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Weekday Header (Monday-first) */}
        <div className="grid grid-cols-7 gap-1 mb-1.5">
          {WEEKDAY_LABELS_MON_FIRST.map((wd, idx) => (
            <div
              key={wd}
              className={`text-center text-[11px] font-bold py-0.5 ${
                idx >= 5 ? 'text-[#C65B32]' : 'text-[#8C7C72]'
              }`}
            >
              {wd}
            </div>
          ))}
        </div>

        {/* 7-Column Calendar Grid */}
        <div className="grid grid-cols-7 gap-0.5 min-[360px]:gap-1" role="grid" aria-label={`${model.title}吃面日历`}>
          {model.cells.map((cell) => {
            const isSelected = cell.date === selectedCell.date;
            const hasEntries = cell.count > 0;
            const latestCat = cell.latestEntry ? CATEGORY_MAP[cell.latestEntry.category] : null;
            const ariaDesc = `${cell.month}月${cell.day}日${cell.isToday ? '（今天）' : ''}${
              hasEntries ? `，${cell.count} 碗` : cell.isFuture ? '，未来日期' : '，暂无记录'
            }`;

            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => handleCellClick(cell.date, cell.inCurrentMonth)}
                aria-pressed={isSelected}
                aria-label={ariaDesc}
                className={`relative aspect-[6/7] min-[360px]:aspect-square rounded-xl overflow-hidden flex flex-col items-center justify-center transition-all active:scale-95 ${
                  !cell.inCurrentMonth ? 'opacity-50' : ''
                } ${
                  isSelected
                    ? hasEntries
                      ? `ring-2 ring-[#3B2F2A] ring-offset-1 ring-offset-[#FFFDF9] shadow-sm ${
                          cell.isToday ? 'border-2 border-[#E47D55]' : 'border border-[#3B2F2A]/15'
                        }`
                      : `bg-[#3B2F2A] text-[#FFFDF9] shadow-sm ${
                          cell.isToday ? 'border-2 border-[#E47D55]' : ''
                        }`
                    : cell.isToday
                      ? 'bg-[#FDF0E9]/85 border-2 border-[#E47D55]'
                      : cell.isFuture
                        ? 'bg-[#FAF6F0]/60 border border-dashed border-[#DFD2C0]'
                        : hasEntries
                          ? 'border border-[#3B2F2A]/10'
                          : 'bg-[#FAF6F0]/80 border border-transparent hover:border-[#EAE0D2]'
                }`}
                style={
                  hasEntries && !cell.coverPhoto && !isSelected && latestCat
                    ? { backgroundColor: latestCat.bg, borderColor: cell.isToday ? '#E47D55' : latestCat.border }
                    : hasEntries && !cell.coverPhoto && isSelected
                      ? { backgroundColor: '#3B2F2A' }
                      : undefined
                }
              >
                {/* Photo thumbnail or hand-drawn bowl fallback */}
                {cell.coverPhoto ? (
                  <>
                    <AuthImage
                      src={cell.coverPhoto}
                      alt={cell.coverEntry?.noodleName ?? ''}
                      fallbackText="缺图"
                      className={`absolute inset-0 w-full h-full object-cover !text-[8.5px] leading-none ${
                        !cell.coverIsIllustration && cell.coverEntry?.useFilmFilter ? 'film-filter' : ''
                      }`}
                    />
                    <div
                      className={`pointer-events-none absolute inset-0 ring-1 ring-inset ring-[#3B2F2A]/10 rounded-xl ${
                        isSelected
                          ? 'bg-gradient-to-b from-[#3B2F2A]/55 via-transparent to-[#3B2F2A]/30'
                          : 'bg-gradient-to-b from-[#3B2F2A]/38 via-transparent to-transparent'
                      }`}
                    />
                  </>
                ) : hasEntries && cell.latestEntry ? (
                  <div className="mt-3 min-[360px]:mt-2.5 flex items-center justify-center scale-[0.8] min-[360px]:scale-100">
                    <CategoryArtIcon category={cell.latestEntry.category} size={22} />
                  </div>
                ) : null}

                {/* Day numeral */}
                <span
                  className={`z-10 font-bold leading-none tabular-nums ${
                    hasEntries
                      ? 'absolute top-0.5 left-0.5 min-[360px]:top-1 min-[360px]:left-1 px-0.5 min-[360px]:px-1 py-[1px] min-[360px]:py-0.5 rounded-[5px] min-[360px]:rounded-md text-[9.5px] min-[360px]:text-[11px] ' +
                        (cell.coverPhoto
                          ? isSelected
                            ? 'bg-[#3B2F2A]/90 text-[#FFFDF9]'
                            : 'bg-[#3B2F2A]/62 text-[#FFFDF9]'
                          : isSelected
                            ? 'text-[#FFFDF9]'
                            : 'text-[#3B2F2A]')
                      : 'relative text-[11px] ' +
                        (isSelected
                          ? 'text-[#FFFDF9]'
                          : cell.isToday
                            ? 'text-[#C65B32]'
                            : cell.isFuture
                              ? cell.inCurrentMonth
                                ? 'text-[#A89A8E]'
                                : 'text-[#7D6D63]'
                              : 'text-[#5A4B43]')
                  }`}
                >
                  {cell.day}
                </span>

                {/* Today tiny label when empty */}
                {cell.isToday && !hasEntries && (
                  <span
                    className={`mt-0.5 text-[8.5px] font-bold leading-none ${
                      isSelected ? 'text-[#F5D2C1]' : 'text-[#E47D55]'
                    }`}
                  >
                    今
                  </span>
                )}

                {/* Multi-bowl count badge */}
                {cell.count > 1 && (
                  <span className="absolute bottom-0.5 right-0.5 min-[360px]:bottom-1 min-[360px]:right-1 z-10 min-w-[13px] h-[13px] min-[360px]:min-w-[16px] min-[360px]:h-[16px] px-0.5 min-[360px]:px-1 rounded-full bg-[#E47D55] text-[#FFFDF9] text-[8px] min-[360px]:text-[9.5px] font-bold flex items-center justify-center leading-none shadow-xs ring-1 ring-[#FFFDF9]/80 tabular-nums">
                    {cell.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Subtle legend + selected hint */}
        <div className="mt-2.5 pt-2 border-t border-dashed border-[#EAE0D2] flex items-center justify-between gap-2 text-[10.5px] text-[#8C7C72]">
          <span className="truncate">
            已选：{formatChineseDateWithWeekday(selectedCell.date)}
            {selectedCell.isToday ? '（今天）' : ''}
          </span>
          <span className="shrink-0 inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm border-2 border-[#E47D55] bg-[#FDF0E9]" />
              今天
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-[#E47D55] text-[#FFFDF9] text-[8px] font-bold inline-flex items-center justify-center">
                2
              </span>
              多碗
            </span>
          </span>
        </div>
      </section>

      {/* Selected Day Entries Panel */}
      <section className="paper-card rounded-[22px] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <CalendarDays size={15} className="text-[#E47D55] shrink-0" />
            <h3 className="font-serif-jp text-[14.5px] font-bold text-[#3B2F2A] truncate">
              {formatChineseDateWithWeekday(selectedCell.date)}
            </h3>
            {selectedCell.isToday && (
              <span className="hidden min-[360px]:inline-flex shrink-0 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2 py-0.5 text-[10px] font-bold text-[#C65B32]">
                今天
              </span>
            )}
            {selectedCell.count > 0 && (
              <span className="shrink-0 rounded-full bg-[#3B2F2A] px-2 py-0.5 text-[10px] font-bold text-[#FFFDF9] tabular-nums">
                {selectedCell.count} 碗
              </span>
            )}
          </div>

          {!selectedCell.isFuture && selectedCell.count > 0 && (
            <button
              type="button"
              onClick={() => onBackfillDate(selectedCell.date)}
              className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-semibold text-[#6B5B53] active:scale-95"
            >
              <Plus size={12} className="text-[#E47D55]" />
              {selectedCell.isToday ? '再记一碗' : '补记一碗'}
            </button>
          )}
        </div>

        {selectedCell.count > 0 ? (
          <div className="space-y-2">
            {selectedCell.entries.map((entry) => {
              const cat = CATEGORY_MAP[entry.category];
              const shopLabel = getDisplayShopLabel(entry);
              const homeCover = resolveEntryHomeCover(entry);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectEntry(entry)}
                  className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 flex items-center gap-3 text-left active:scale-[0.985] transition-transform"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#F2EAE0] shrink-0 flex items-center justify-center border border-[#E6DAC9]">
                    {homeCover ? (
                      <AuthImage
                        src={homeCover.src}
                        alt={entry.noodleName}
                        fallbackText="缺图"
                        className={`w-full h-full object-cover !text-[9.5px] ${
                          !homeCover.isIllustration && entry.useFilmFilter ? 'film-filter' : ''
                        }`}
                      />
                    ) : (
                      <CategoryArtIcon category={entry.category} size={24} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-serif-jp text-[14px] font-bold text-[#3B2F2A] truncate">
                      {entry.noodleName}
                    </div>
                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-[#7D6D63]">
                      <span className="inline-flex items-center gap-0.5 truncate max-w-[150px]">
                        {entry.isHomemade && <Home size={10.5} className="text-[#7F9E82] shrink-0" />}
                        <span className="truncate">{shopLabel}</span>
                      </span>
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                        style={{ backgroundColor: cat.bg, color: cat.text }}
                      >
                        {cat.shortLabel}
                      </span>
                      {entry.eatenTime && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-mono-receipt text-[#8C7C72]">
                          <Clock size={10} />
                          {entry.eatenTime}
                        </span>
                      )}
                      {typeof entry.price === 'number' && Number.isFinite(entry.price) && (
                        <span className="text-[10.5px] font-mono-receipt text-[#6B5B53]">
                          {formatYuan(entry.price)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <BowlScoreIcon fill="full" size={15} />
                    <span className="font-hand text-xl font-bold text-[#E47D55] tabular-nums">
                      {entry.overallScore.toFixed(1)}
                    </span>
                    <ChevronRight size={14} className="text-[#B5A79D]" />
                  </div>
                </button>
              );
            })}
          </div>
        ) : selectedCell.isFuture ? (
          <div className="rounded-2xl bg-[#FAF6F0]/80 border border-dashed border-[#DFD2C0] px-4 py-4 text-center text-xs text-[#8C7C72]">
            这一天还没到，未来日期不能生成已吃记录哦～可以先去「清单」记下想吃的店。
          </div>
        ) : (
          <div className="rounded-2xl bg-[#FAF6F0]/80 border border-dashed border-[#DFD2C0] px-4 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#5A4B43]">
                {hasActiveFilter ? '这一天没有符合当前筛选的记录' : '这一天还没有吃面手账'}
              </div>
              <div className="text-[11px] text-[#8C7C72] mt-0.5">
                {selectedCell.isToday ? '刚吃完一碗吗？顺手记下来吧' : '点右侧可自动带入这个日期补记'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onBackfillDate(selectedCell.date)}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-3.5 py-2 text-xs font-bold text-[#FFFDF9] shadow-xs active:scale-95"
            >
              <Plus size={13} />
              {selectedCell.isToday ? '记今天这碗' : '补记这一天'}
            </button>
          </div>
        )}
      </section>

      {/* Bottom Month Summary & Report Entry Card */}
      <section className="rounded-[22px] bg-gradient-to-br from-[#FDF0E9] via-[#FFFDF9] to-[#FDF6E3] border border-[#F0D6C4] p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#C65B32] inline-flex items-center gap-1">
              <Sparkles size={12} />
              <span>{model.title} · 完整月度汇总</span>
            </div>
            <div className="mt-1 font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] tabular-nums">
              {model.fullSummary.bowls > 0
                ? `本月 ${model.fullSummary.bowls} 碗 · ${model.fullSummary.eatingDays} 天 · 新探 ${model.fullSummary.newShops} 家`
                : '这个月还没有记下第一碗面'}
            </div>
            {hasActiveFilter && (
              <div className="text-[10.5px] text-[#8C7C72] mt-0.5 tabular-nums">
                当前筛选命中 {model.filteredSummary.bowls} 碗 · {model.filteredSummary.eatingDays} 天
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onOpenMonthlyReport(model.yearMonth)}
            className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 rounded-full bg-[#3B2F2A] px-4 py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-[0.98] transition-transform"
          >
            <BookOpen size={14} />
            <span>看这个月的报告</span>
            <ChevronRight size={14} />
          </button>

          {model.fullSummary.bowls === 0 && !model.isFutureMonth && (
            <button
              type="button"
              onClick={() =>
                onBackfillDate(
                  model.isCurrentMonth ? todayStr : `${model.yearMonth}-01`
                )
              }
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-3.5 py-2.5 text-xs font-bold text-[#FFFDF9] active:scale-95"
            >
              <Plus size={13} />
              记第一碗
            </button>
          )}

          {onOpenAnnualReport && model.fullSummary.bowls > 0 && (
            <button
              type="button"
              onClick={() => onOpenAnnualReport(model.year)}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E6DAC9] px-3 py-2.5 text-xs font-bold text-[#5A4B43] active:scale-95"
            >
              {model.year} 年报
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
