import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Cloud,
  CloudOff,
  LayoutGrid,
  LayoutList,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  type CloudSession,
  type JournalViewMode,
  type NoodleCategory,
  type NoodleEntry,
  type SyncStatus,
  type TimeReportTab,
} from '../types/noodle';
import { getLocalTodayStr, type PendingRecapBanner } from '../utils/timeJournal';
import { NoodleCalendarView } from '../components/NoodleCalendarView';
import { NoodleCard } from '../components/NoodleCard';
import {
  BrandBowlLogo,
  CategoryArtIcon,
  EmptyBowlIllustration,
} from '../components/icons/NoodleIcons';

type FilterChip = 'all' | 'top' | 'revisit' | 'homemade' | NoodleCategory;
type SortMode = 'newest' | 'score' | 'price';

interface JournalHomeProps {
  entries: NoodleEntry[];
  cloudSession: CloudSession | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  conflictCount: number;
  pendingRecapMonth: PendingRecapBanner | null;
  onSelectEntry: (entry: NoodleEntry) => void;
  onOpenNewEntry: () => void;
  onBackfillDate: (dateStr: string) => void;
  onOpenTimeReport: (opts: { tab: TimeReportTab; yearMonth?: string; year?: number }) => void;
  onDismissRecapMonth: (yearMonth: string) => void;
  onOpenCloudModal: () => void;
  onOpenAiAssistant: () => void;
  onClearSamples: () => void;
  onLoadSamples: () => void;
  onUseSampleTemplate: (sample: NoodleEntry) => void;
}

export const JournalHome: React.FC<JournalHomeProps> = ({
  entries,
  cloudSession,
  syncStatus,
  pendingCount,
  conflictCount,
  pendingRecapMonth,
  onSelectEntry,
  onOpenNewEntry,
  onBackfillDate,
  onOpenTimeReport,
  onDismissRecapMonth,
  onOpenCloudModal,
  onOpenAiAssistant,
  onClearSamples,
  onLoadSamples,
  onUseSampleTemplate,
}) => {
  const todayStr = getLocalTodayStr();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterChip>('all');
  const [viewMode, setViewMode] = useState<JournalViewMode>('journal');
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [calendarMonth, setCalendarMonth] = useState<string>(() => todayStr.slice(0, 7));
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<string>(() => todayStr);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!viewMenuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(ev.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setViewMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [viewMenuOpen]);

  // R4: Strictly separate real user entries from pre-populated sample entries
  const realEntries = useMemo(() => entries.filter((e) => !e.isSample), [entries]);
  const sampleEntries = useMemo(() => entries.filter((e) => e.isSample), [entries]);
  const hasSamples = sampleEntries.length > 0;

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = realEntries.filter((entry) => {
      if (activeFilter === 'top' && entry.overallScore < 4.5) return false;
      if (activeFilter === 'revisit' && entry.revisit !== 'must') return false;
      if (activeFilter === 'homemade' && !entry.isHomemade) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'top' &&
        activeFilter !== 'revisit' &&
        activeFilter !== 'homemade' &&
        entry.category !== activeFilter
      ) {
        return false;
      }

      if (!q) return true;
      return (
        entry.noodleName.toLowerCase().includes(q) ||
        entry.shopName.toLowerCase().includes(q) ||
        entry.note.toLowerCase().includes(q) ||
        entry.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    return list.sort((a, b) => {
      if (sortMode === 'score') {
        return b.overallScore - a.overallScore || b.eatenAt.localeCompare(a.eatenAt);
      }
      if (sortMode === 'price') {
        const pa = a.price ?? Number.POSITIVE_INFINITY;
        const pb = b.price ?? Number.POSITIVE_INFINITY;
        return pa - pb;
      }
      if (b.eatenAt !== a.eatenAt) return b.eatenAt.localeCompare(a.eatenAt);
      return b.createdAt - a.createdAt;
    });
  }, [realEntries, searchQuery, activeFilter, sortMode]);

  const syncPill = (() => {
    if (!cloudSession) {
      return {
        label: '云同步',
        cls: 'bg-[#FFFDF9] border-[#EAE0D2] text-[#8C7C72]',
        icon: <Cloud size={14} />,
      };
    }
    if (syncStatus === 'syncing') {
      return {
        label: '同步中',
        cls: 'bg-[#FDF6E3] border-[#EFE0B3] text-[#B17D1E]',
        icon: <RefreshCw size={14} className="animate-spin text-[#E47D55]" />,
      };
    }
    if (syncStatus === 'conflict' || conflictCount > 0) {
      return {
        label: `${conflictCount}冲突`,
        cls: 'bg-[#FFF7ED] border-[#F0D6A8] text-[#B7791F]',
        icon: <AlertTriangle size={14} />,
      };
    }
    if (syncStatus === 'auth-expired') {
      return {
        label: '需登录',
        cls: 'bg-[#FAEEF0] border-[#EFCFD4] text-[#B45664]',
        icon: <Lock size={14} />,
      };
    }
    if (syncStatus === 'offline') {
      return {
        label: pendingCount > 0 ? `离线·${pendingCount}` : '离线',
        cls: 'bg-[#F4ECE1] border-[#DFD2C0] text-[#7A6A5B]',
        icon: <CloudOff size={14} />,
      };
    }
    if (syncStatus === 'error') {
      return {
        label: '同步失败',
        cls: 'bg-[#FAEEF0] border-[#EFCFD4] text-[#B45664]',
        icon: <AlertTriangle size={14} />,
      };
    }
    if (syncStatus === 'pending' || pendingCount > 0) {
      return {
        label: `待传${pendingCount}`,
        cls: 'bg-[#FDF6E3] border-[#EFE0B3] text-[#B17D1E]',
        icon: <Clock size={14} />,
      };
    }
    return {
      label: '已上云',
      cls: 'bg-[#EEF4EE] border-[#CBE0CD] text-[#4E7552]',
      icon: <Cloud size={14} />,
    };
  })();

  const cycleSort = () => {
    setSortMode((prev) => (prev === 'newest' ? 'score' : prev === 'score' ? 'price' : 'newest'));
  };

  const sortLabel = sortMode === 'newest' ? '按时间' : sortMode === 'score' ? '按高分' : '按价格';

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    const q = searchQuery.trim();
    if (q) labels.push(`搜索「${q}」`);
    if (activeFilter === 'top') labels.push('封神红榜 ≥4.5');
    else if (activeFilter === 'revisit') labels.push('必二刷');
    else if (activeFilter === 'homemade') labels.push('在家自煮');
    else if (activeFilter !== 'all') {
      labels.push(CATEGORY_MAP[activeFilter]?.label ?? activeFilter);
    }
    return labels;
  }, [searchQuery, activeFilter]);

  const viewOptions: Array<{ id: JournalViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'journal', label: '手账流', icon: <LayoutList size={14} /> },
    { id: 'polaroid', label: '拍立得', icon: <LayoutGrid size={14} /> },
    { id: 'calendar', label: '面历', icon: <CalendarDays size={14} /> },
  ];
  const currentViewOption = viewOptions.find((o) => o.id === viewMode) ?? viewOptions[0];

  return (
    <div className="safe-bottom-nav">
      {/* Editorial Warm Notebook Header */}
      <header className="px-4 pt-3 pb-2 safe-top">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <BrandBowlLogo size={40} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <h1 className="font-serif-jp text-[20px] font-bold tracking-tight text-[#3B2F2A]">
                  麺と私
                </h1>
                <span className="text-[11px] font-medium text-[#E47D55] tracking-wider shrink-0">
                  吃面手账
                </span>
              </div>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                把热气腾腾的每一碗，写进生活里
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCloudModal}
              aria-label="云端同步账号"
              className={`rounded-2xl px-2 py-2 border text-left transition-all active:scale-95 flex flex-col items-center justify-center ${syncPill.cls}`}
            >
              {syncPill.icon}
              <span className="text-[10px] font-semibold mt-0.5 leading-none">
                {syncPill.label}
              </span>
            </button>

            <div className="paper-card rounded-2xl px-2.5 py-1.5 text-center shrink-0">
              <div className="font-hand text-xl font-bold text-[#E47D55] leading-none tabular-nums">
                {realEntries.length}
              </div>
              <div className="text-[10px] text-[#8C7C72] mt-0.5">已吃碗数</div>
            </div>
          </div>
        </div>
      </header>

      {/* Sample Ribbon */}
      {hasSamples && (
        <div className="mx-4 mt-2 rounded-2xl bg-[#FDF6E3]/90 border border-[#EFE0B3] px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
          <span className="text-[#8B641E] inline-flex items-center gap-1.5">
            <Sparkles size={13} className="text-[#E2AC44] shrink-0" />
            示例手账仅作灵感展示，不计入碗数、花费与云同步
          </span>
          <button
            type="button"
            onClick={onClearSamples}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E6D5A7] px-2.5 py-1 text-[11px] font-semibold text-[#8B641E] active:scale-95"
          >
            <Trash2 size={11} />
            清空示例
          </button>
        </div>
      )}

      {/* Quick AI Noodle Recommender Strip */}
      <button
        type="button"
        onClick={onOpenAiAssistant}
        className="mx-4 mt-2.5 w-[calc(100%-2rem)] rounded-2xl bg-gradient-to-r from-[#FDF0E9] via-[#FFFDF9] to-[#FDF6E3] border border-[#F4C8B3] px-3.5 py-2 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C65B32] min-w-0">
          <Sparkles size={14} className="text-[#E47D55] shrink-0" />
          <span className="truncate">今天吃哪碗？AI 结合手账挑附近好面</span>
        </span>
        <span className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#F4C8B3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#E47D55]">
          AI 荐面
        </span>
      </button>

      {/* v3.7 Dismissible Completed-Month Recap Card (PRD §3.1 & §7.2) */}
      {pendingRecapMonth && !searchQuery.trim() && activeFilter === 'all' && (
        <div className="mx-4 mt-2.5 rounded-2xl bg-[#FFFDF9] border border-[#E6DAC9] px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-[0_2px_8px_rgba(59,47,42,0.04)] animate-fade-up">
          <button
            type="button"
            onClick={() =>
              onOpenTimeReport({
                tab: 'monthly',
                yearMonth: pendingRecapMonth.yearMonth,
                year: Number(pendingRecapMonth.yearMonth.slice(0, 4)),
              })
            }
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
          >
            <div className="w-8 h-8 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] text-[#4E7552] flex items-center justify-center shrink-0">
              <BookOpen size={14} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#3B2F2A] truncate">
                {pendingRecapMonth.chineseMonth}的 {pendingRecapMonth.bowls} 碗面 · 回顾已备好
              </div>
              <div className="text-[10.5px] text-[#8C7C72] truncate tabular-nums">
                {pendingRecapMonth.label} · {pendingRecapMonth.eatingDays} 天
                {pendingRecapMonth.newShops > 0 ? ` · 新探 ${pendingRecapMonth.newShops} 家` : ''} · 点此翻看月报
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onDismissRecapMonth(pendingRecapMonth.yearMonth)}
            aria-label={`关闭${pendingRecapMonth.label}回顾提示`}
            className="w-8 h-8 rounded-full bg-[#FAF6F0] flex items-center justify-center text-[#9A8B81] hover:text-[#5A4B43] shrink-0 active:scale-95"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Search + View Toggle + Sort */}
      <div className="px-4 mt-3 flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#A69589]"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜店名、面名…"
            className="w-full rounded-full bg-[#FFFDF9] border border-[#EAE0D2] pl-9 pr-7 py-2 text-[14px] text-[#3B2F2A] placeholder:text-[#B5A79D] text-ellipsis focus:outline-none focus:border-[#E47D55]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="清空搜索"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8C7C72]"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {viewMode !== 'calendar' && (
          <button
            type="button"
            onClick={cycleSort}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-2 text-xs font-medium text-[#6B5B53] active:scale-95"
            title="切换排序"
          >
            <ArrowDownUp size={13} className="text-[#E47D55]" />
            <span>{sortLabel}</span>
          </button>
        )}

        <div className="relative shrink-0" ref={viewMenuRef}>
          <button
            type="button"
            onClick={() => setViewMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={viewMenuOpen}
            aria-label={`切换视图（当前：${currentViewOption.label}）`}
            className={`inline-flex items-center gap-1 h-9 rounded-full border px-2.5 text-xs font-semibold transition-colors active:scale-95 ${
              viewMode === 'calendar' || viewMenuOpen
                ? 'bg-[#3B2F2A] border-[#3B2F2A] text-[#FFFDF9]'
                : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#6B5B53]'
            }`}
          >
            {currentViewOption.icon}
            <span className="hidden min-[360px]:inline">{currentViewOption.label}</span>
            <ChevronDown
              size={12}
              className={`hidden min-[360px]:inline transition-transform ${viewMenuOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {viewMenuOpen && (
            <div
              role="menu"
              aria-label="选择面账视图"
              className="absolute right-0 mt-1.5 w-32 rounded-2xl bg-[#FFFDF9] border border-[#E6DAC9] shadow-[0_10px_28px_rgba(59,47,42,0.14)] p-1.5 z-30 animate-fade-up"
            >
              {viewOptions.map((opt) => {
                const active = opt.id === viewMode;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      setViewMode(opt.id);
                      setViewMenuOpen(false);
                    }}
                    className={`w-full rounded-xl px-2.5 py-2 text-xs font-semibold flex items-center justify-between gap-1.5 ${
                      active
                        ? 'bg-[#FDF0E9] text-[#C65B32]'
                        : 'text-[#5A4B43] hover:bg-[#FAF6F0]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {opt.icon}
                      {opt.label}
                    </span>
                    {active && <Check size={13} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Horizontal Filter Pills */}
      <div className="mt-3 px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'all', label: '全部' },
            { id: 'top', label: '封神红榜 ≥4.5' },
            { id: 'revisit', label: '必二刷' },
            { id: 'homemade', label: '在家自煮' },
          ] as { id: FilterChip; label: string }[]
        ).map((chip) => {
          const active = activeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setActiveFilter(chip.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                active
                  ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                  : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
              }`}
            >
              {chip.label}
            </button>
          );
        })}

        {CATEGORIES.map((cat) => {
          const active = activeFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveFilter(cat.id)}
              className={`shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors ${
                active
                  ? 'border-transparent font-semibold'
                  : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
              }`}
              style={
                active
                  ? { backgroundColor: cat.accent, color: '#FFFDF9' }
                  : undefined
              }
            >
              <CategoryArtIcon category={cat.id} size={14} />
              {cat.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Feed Content */}
      <main className="px-4 mt-4 space-y-5">
        {viewMode === 'calendar' ? (
          <NoodleCalendarView
            allEntries={entries}
            displayEntries={activeFilterLabels.length > 0 ? filteredEntries : undefined}
            yearMonth={calendarMonth}
            selectedDate={calendarSelectedDate}
            activeFilterLabels={activeFilterLabels}
            onClearFilters={() => {
              setSearchQuery('');
              setActiveFilter('all');
            }}
            onChangeMonth={(ym) => setCalendarMonth(ym)}
            onSelectDate={(d) => setCalendarSelectedDate(d)}
            onSelectEntry={onSelectEntry}
            onBackfillDate={onBackfillDate}
            onOpenMonthlyReport={(ym) =>
              onOpenTimeReport({ tab: 'monthly', yearMonth: ym, year: Number(ym.slice(0, 4)) })
            }
            onOpenAnnualReport={(y) =>
              onOpenTimeReport({ tab: 'annual', yearMonth: calendarMonth, year: y })
            }
            todayStr={todayStr}
          />
        ) : realEntries.length === 0 ? (
          <div className="paper-card rounded-[24px] px-6 py-8 text-center flex flex-col items-center animate-fade-up">
            <EmptyBowlIllustration size={140} />
            <h2 className="font-serif-jp mt-3 text-lg font-bold text-[#3B2F2A]">
              还没有记下你自己的第一碗面
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#8C7C72] max-w-[260px]">
              无论是偶遇的街角拉面、周末吃的拌面，还是深夜煮的泡面，默认仅自己可见，安心记录吧。
            </p>
            <button
              type="button"
              onClick={onOpenNewEntry}
              className="mt-4 rounded-full bg-[#E47D55] px-6 py-2.5 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] active:scale-95 transition-transform"
            >
              记下我的第一碗面
            </button>
            {!hasSamples && (
              <button
                type="button"
                onClick={onLoadSamples}
                className="mt-3 text-xs text-[#8C7C72] underline underline-offset-4"
              >
                加载 3 篇示例手账先逛逛
              </button>
            )}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="paper-card rounded-[22px] px-6 py-10 text-center flex flex-col items-center">
            <EmptyBowlIllustration size={120} />
            <p className="mt-2 text-sm font-medium text-[#6B5B53]">没有找到符合条件的这碗面</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveFilter('all');
              }}
              className="mt-3 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-4 py-1.5 text-xs font-medium text-[#E47D55]"
            >
              重置筛选条件
            </button>
          </div>
        ) : viewMode === 'polaroid' ? (
          <div className="grid grid-cols-2 gap-3">
            {filteredEntries.map((entry, idx) => (
              <NoodleCard
                key={entry.id}
                entry={entry}
                viewMode="polaroid"
                index={idx}
                onClick={() => onSelectEntry(entry)}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredEntries.map((entry, idx) => (
              <NoodleCard
                key={entry.id}
                entry={entry}
                viewMode="journal"
                index={idx}
                onClick={() => onSelectEntry(entry)}
              />
            ))}
          </div>
        )}

        {/* R4: Isolated Sample Showcase (never mixed into real count/stats) */}
        {hasSamples && !searchQuery.trim() && activeFilter === 'all' && (
          <section className="pt-2 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#8C7C72]">
                <Sparkles size={13} className="text-[#E2AC44]" />
                <span>翻翻示例手账（{sampleEntries.length} 篇 · 不计入统计）</span>
              </div>
              <button
                type="button"
                onClick={onClearSamples}
                className="text-[11px] text-[#8C7C72] underline"
              >
                隐藏示例
              </button>
            </div>
            <div className="space-y-3.5 opacity-95">
              {sampleEntries.map((sample, idx) => (
                <div key={sample.id} className="space-y-1.5">
                  <NoodleCard
                    entry={sample}
                    viewMode="journal"
                    index={idx}
                    onClick={() => onSelectEntry(sample)}
                  />
                  <div className="flex justify-end px-1">
                    <button
                      type="button"
                      onClick={() => onUseSampleTemplate(sample)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E7D8C3] px-3 py-1 text-[11px] font-semibold text-[#C65B32] active:scale-95"
                    >
                      <Sparkles size={11} />
                      用它作模板记一碗
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
