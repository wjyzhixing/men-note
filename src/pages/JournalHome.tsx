import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Cloud,
  CloudOff,
  LayoutGrid,
  LayoutList,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  type CloudSession,
  type NoodleCategory,
  type NoodleEntry,
  type SyncStatus,
} from '../types/noodle';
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
  onSelectEntry: (entry: NoodleEntry) => void;
  onOpenNewEntry: () => void;
  onOpenCloudModal: () => void;
  onOpenAiAssistant: () => void;
  onClearSamples: () => void;
  onLoadSamples: () => void;
}

export const JournalHome: React.FC<JournalHomeProps> = ({
  entries,
  cloudSession,
  syncStatus,
  onSelectEntry,
  onOpenNewEntry,
  onOpenCloudModal,
  onOpenAiAssistant,
  onClearSamples,
  onLoadSamples,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterChip>('all');
  const [viewMode, setViewMode] = useState<'journal' | 'polaroid'>('journal');
  const [sortMode, setSortMode] = useState<SortMode>('newest');

  const hasSamples = useMemo(() => entries.some((e) => e.isSample), [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = entries.filter((entry) => {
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
  }, [entries, searchQuery, activeFilter, sortMode]);

  const cycleSort = () => {
    setSortMode((prev) => (prev === 'newest' ? 'score' : prev === 'score' ? 'price' : 'newest'));
  };

  const sortLabel = sortMode === 'newest' ? '按时间' : sortMode === 'score' ? '按高分' : '按价格';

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
              className={`rounded-2xl px-2 py-2 border text-left transition-all active:scale-95 flex flex-col items-center justify-center ${
                cloudSession
                  ? syncStatus === 'offline' || syncStatus === 'error'
                    ? 'bg-[#FAEEF0] border-[#EFCFD4] text-[#B45664]'
                    : 'bg-[#EEF4EE] border-[#CBE0CD] text-[#4E7552]'
                  : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#8C7C72]'
              }`}
            >
              {syncStatus === 'syncing' ? (
                <RefreshCw size={14} className="animate-spin text-[#E47D55]" />
              ) : syncStatus === 'offline' ? (
                <CloudOff size={14} />
              ) : (
                <Cloud size={14} />
              )}
              <span className="text-[10px] font-semibold mt-0.5 leading-none">
                {cloudSession
                  ? syncStatus === 'syncing'
                    ? '同步中'
                    : syncStatus === 'offline'
                      ? '离线'
                      : '已上云'
                  : '云同步'}
              </span>
            </button>

            <div className="paper-card rounded-2xl px-2.5 py-1.5 text-center shrink-0">
              <div className="font-hand text-xl font-bold text-[#E47D55] leading-none tabular-nums">
                {entries.length}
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
            已预置 3 篇示例手账，点开可体验海报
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
          <span className="truncate">今天吃哪碗？让 AI 结合你的手账推荐附近面馆</span>
        </span>
        <span className="shrink-0 rounded-full bg-[#FFFDF9] border border-[#F4C8B3] px-2.5 py-0.5 text-[10.5px] font-bold text-[#E47D55]">
          AI 荐面
        </span>
      </button>

      {/* Search + View Toggle + Sort */}
      <div className="px-4 mt-3 flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#A69589]"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜店名、面名或标签…"
            className="w-full rounded-full bg-[#FFFDF9] border border-[#EAE0D2] pl-9 pr-8 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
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

        <button
          type="button"
          onClick={cycleSort}
          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-2 text-xs font-medium text-[#6B5B53] active:scale-95"
          title="切换排序"
        >
          <ArrowDownUp size={13} className="text-[#E47D55]" />
          <span>{sortLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode((v) => (v === 'journal' ? 'polaroid' : 'journal'))}
          aria-label={viewMode === 'journal' ? '切换到拍立得网格' : '切换到手账流'}
          className="shrink-0 w-9 h-9 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] active:scale-95"
        >
          {viewMode === 'journal' ? <LayoutGrid size={16} /> : <LayoutList size={16} />}
        </button>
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
      <main className="px-4 mt-4">
        {entries.length === 0 ? (
          <div className="paper-card rounded-[24px] px-6 py-10 text-center flex flex-col items-center animate-fade-up">
            <EmptyBowlIllustration size={156} />
            <h2 className="font-serif-jp mt-3 text-lg font-bold text-[#3B2F2A]">
              你的吃面手账还是空白的呢
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#8C7C72] max-w-[250px]">
              无论是偶遇的街角拉面、周末和闺蜜吃的意面，还是深夜煮的泡面，都值得被认真打分。
            </p>
            <button
              type="button"
              onClick={onOpenNewEntry}
              className="mt-5 rounded-full bg-[#E47D55] px-6 py-2.5 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.34)] active:scale-95 transition-transform"
            >
              记下第一碗面
            </button>
            <button
              type="button"
              onClick={onLoadSamples}
              className="mt-3 text-xs text-[#8C7C72] underline underline-offset-4"
            >
              加载 3 篇示例手账先逛逛
            </button>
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
      </main>
    </div>
  );
};
