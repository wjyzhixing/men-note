import {
  CATEGORY_MAP,
  COMPANION_OPTIONS,
  WEATHER_OPTIONS,
  type AnnualPosterPageId,
  type CompanionType,
  type MealTimeSlotId,
  type NoodleCategory,
  type NoodleEntry,
  type ReportPeriodPref,
  type ReportPosterPrivacyOptions,
  type SeasonId,
  type WeatherType,
} from '../types/noodle';
import {
  compareEntriesLatestFirst,
  extractCityLabel,
  resolveEntryShopKey,
} from './shopIndex';

export const MAX_POSTER_TITLE_CHARS = 18;
export const MAX_POSTER_NOTE_CHARS = 60;
export const MAX_ANNUAL_MOMENTS = 3;

export const WEEKDAY_LABELS_MON_FIRST = ['一', '二', '三', '四', '五', '六', '日'] as const;

const CHINESE_MONTH_NAMES = [
  '',
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
] as const;

export const MEAL_SLOT_META: Record<
  MealTimeSlotId,
  { id: MealTimeSlotId; label: string; rangeLabel: string; color: string }
> = {
  morning: { id: 'morning', label: '早餐 / 早午', rangeLabel: '05:00–10:59', color: '#E2AC44' },
  lunch: { id: 'lunch', label: '午餐', rangeLabel: '11:00–14:59', color: '#E47D55' },
  afternoon: { id: 'afternoon', label: '下午加餐', rangeLabel: '15:00–17:29', color: '#C47755' },
  dinner: { id: 'dinner', label: '晚餐', rangeLabel: '17:30–21:29', color: '#7F9E82' },
  lateNight: { id: 'lateNight', label: '夜宵', rangeLabel: '21:30–04:59', color: '#917EB6' },
};

export const SEASON_META: Record<
  SeasonId,
  { id: SeasonId; label: string; shortLabel: string; monthsLabel: string; accent: string; bg: string }
> = {
  spring: { id: 'spring', label: '春日面食', shortLabel: '春', monthsLabel: '3–5月', accent: '#7F9E82', bg: '#EEF4EE' },
  summer: { id: 'summer', label: '盛夏清爽', shortLabel: '夏', monthsLabel: '6–8月', accent: '#E2AC44', bg: '#FDF6E3' },
  autumn: { id: 'autumn', label: '秋意暖汤', shortLabel: '秋', monthsLabel: '9–11月', accent: '#E47D55', bg: '#FDF0E9' },
  winter: { id: 'winter', label: '冬日热气', shortLabel: '冬', monthsLabel: '12–2月', accent: '#D98892', bg: '#FAEEF0' },
};

export interface DateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function getLocalTodayStr(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseDateParts(dateStr?: string | null): DateParts | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > getDaysInMonth(year, month)) return null;
  return { year, month, day };
}

export function formatDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatYearMonth(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function parseYearMonth(ym?: string | null): { year: number; month: number } | null {
  if (!ym || typeof ym !== 'string') return null;
  const match = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const parsed = parseYearMonth(ym) ?? parseYearMonth(getLocalTodayStr().slice(0, 7))!;
  const total = parsed.year * 12 + (parsed.month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return formatYearMonth(nextYear, nextMonth);
}

/** Returns 0 for Monday .. 6 for Sunday, independent of host timezone */
export function getIsoWeekdayMonFirst(year: number, month: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (utcDay + 6) % 7;
}

export function isFutureDateStr(dateStr: string, todayStr = getLocalTodayStr()): boolean {
  const parsed = parseDateParts(dateStr);
  if (!parsed) return false;
  return dateStr > todayStr;
}

export function getChineseMonthName(month: number): string {
  return CHINESE_MONTH_NAMES[month] || `${month}月`;
}

export function formatChineseYearMonth(ym: string): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  return `${parsed.year}年${parsed.month}月`;
}

export function formatChineseDateWithWeekday(dateStr: string): string {
  const parsed = parseDateParts(dateStr);
  if (!parsed) return dateStr;
  const wd = WEEKDAY_LABELS_MON_FIRST[getIsoWeekdayMonFirst(parsed.year, parsed.month, parsed.day)];
  return `${parsed.month}月${parsed.day}日 · 周${wd}`;
}

export function formatYuan(amount: number): string {
  if (!Number.isFinite(amount)) return '¥0';
  const rounded = Math.round(amount * 100) / 100;
  if (Number.isInteger(rounded)) return `¥${rounded}`;
  if (Math.round(rounded * 10) === rounded * 10) return `¥${rounded.toFixed(1)}`;
  return `¥${rounded.toFixed(2)}`;
}

/**
 * PRD §3.3 & §7.2: Classify meal time strictly from explicit HH:mm `eatenTime`.
 * Never infers from `createdAt` or `weather === 'night'`.
 */
export function classifyMealTimeSlot(eatenTime?: string | null): MealTimeSlotId | null {
  if (!eatenTime || typeof eatenTime !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(eatenTime.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  const totalMin = h * 60 + m;
  if (totalMin >= 300 && totalMin < 660) return 'morning'; // 05:00 - 10:59
  if (totalMin >= 660 && totalMin < 900) return 'lunch'; // 11:00 - 14:59
  if (totalMin >= 900 && totalMin < 1050) return 'afternoon'; // 15:00 - 17:29
  if (totalMin >= 1050 && totalMin < 1290) return 'dinner'; // 17:30 - 21:29
  return 'lateNight'; // 21:30 - 04:59
}

export function getSeasonForMonth(month: number): SeasonId {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

export function getDisplayShopLabel(entry: NoodleEntry): string {
  if (entry.isHomemade) return entry.shopName.trim() || '自家小厨房';
  const trimmed = entry.shopName.trim();
  if (!trimmed || trimmed === '街头偶遇的面馆') return '未标记门店';
  return trimmed;
}

/**
 * PRD §3.3 & §9.1: Single source of truth for effective entries.
 * Excludes samples, trashed, and deleted entries; deduplicates by entry.id.
 */
export function getEffectiveEntries(rawEntries: NoodleEntry[]): NoodleEntry[] {
  const byId = new Map<string, NoodleEntry>();
  for (const entry of rawEntries) {
    if (!entry || !entry.id) continue;
    if (entry.isSample || entry.trashedAt || entry.deletedAt) continue;
    if (!parseDateParts(entry.eatenAt)) continue;
    const prev = byId.get(entry.id);
    if (!prev || (entry.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
      byId.set(entry.id, entry);
    }
  }
  return Array.from(byId.values());
}

/**
 * Sort entries within a single day for display:
 * explicit `eatenTime` ascending first, then entries without `eatenTime` by `createdAt` ascending.
 */
export function compareDayEntriesForList(a: NoodleEntry, b: NoodleEntry): number {
  const ta = a.eatenTime?.trim() || '';
  const tb = b.eatenTime?.trim() || '';
  if (ta && tb && ta !== tb) return ta.localeCompare(tb);
  if (ta && !tb) return -1;
  if (!ta && tb) return 1;
  return (a.createdAt ?? 0) - (b.createdAt ?? 0);
}

/**
 * Across ALL effective history (independent of report period/filter),
 * returns each shopKey's earliest visit date (`YYYY-MM-DD`).
 */
export function buildShopFirstVisitMap(effectiveEntries: NoodleEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of effectiveEntries) {
    const shopKey = resolveEntryShopKey(entry);
    if (!shopKey) continue;
    const prev = map.get(shopKey);
    if (!prev || entry.eatenAt < prev) {
      map.set(shopKey, entry.eatenAt);
    }
  }
  return map;
}

export interface CalendarDayCell {
  date: string;
  year: number;
  month: number;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  isPast: boolean;
  /** Entries displayed for this day (sorted ascending by explicit meal time) */
  entries: NoodleEntry[];
  count: number;
  /** Latest entry in this day that has a home cover (illustration or photo) */
  coverEntry: NoodleEntry | null;
  coverPhoto: string | null;
  coverIsIllustration: boolean;
  /** Latest entry overall in this day (for fallback category icon) */
  latestEntry: NoodleEntry | null;
}

export function resolveEntryHomeCover(
  entry: Pick<NoodleEntry, 'coverArt' | 'coverMode' | 'photos'>
): { src: string; isIllustration: boolean } | null {
  if (entry.coverMode === 'illustration' && entry.coverArt) {
    return { src: entry.coverArt, isIllustration: true };
  }
  if (entry.photos.length > 0 && entry.photos[0]) {
    return { src: entry.photos[0], isIllustration: false };
  }
  return null;
}

export interface CalendarMonthModel {
  yearMonth: string;
  year: number;
  month: number;
  title: string;
  cells: CalendarDayCell[];
  /** Full unfiltered month stats (excluding samples/trash/deleted) */
  fullSummary: {
    bowls: number;
    eatingDays: number;
    newShops: number;
    visitedShops: number;
  };
  /** Filtered stats matching active displayEntries in this month */
  filteredSummary: {
    bowls: number;
    eatingDays: number;
  };
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
}

export function buildCalendarMonth(options: {
  allEntries: NoodleEntry[];
  displayEntries?: NoodleEntry[];
  yearMonth: string;
  todayStr?: string;
}): CalendarMonthModel {
  const todayStr = options.todayStr ?? getLocalTodayStr();
  const parsed = parseYearMonth(options.yearMonth) ?? parseYearMonth(todayStr.slice(0, 7))!;
  const { year, month } = parsed;
  const yearMonth = formatYearMonth(year, month);

  const effectiveAll = getEffectiveEntries(options.allEntries);
  const effectiveDisplay = options.displayEntries
    ? getEffectiveEntries(options.displayEntries)
    : effectiveAll;

  const firstVisitMap = buildShopFirstVisitMap(effectiveAll);

  // Full month metrics (independent of UI search/filter)
  const fullMonthEntries = effectiveAll.filter((e) => e.eatenAt.startsWith(`${yearMonth}-`));
  const fullDays = new Set<string>();
  const visitedShopKeys = new Set<string>();
  const newShopKeys = new Set<string>();
  for (const e of fullMonthEntries) {
    fullDays.add(e.eatenAt);
    const key = resolveEntryShopKey(e);
    if (key) {
      visitedShopKeys.add(key);
      const firstDate = firstVisitMap.get(key);
      if (firstDate && firstDate.startsWith(`${yearMonth}-`)) {
        newShopKeys.add(key);
      }
    }
  }

  // Group displayed entries by date
  const byDate = new Map<string, NoodleEntry[]>();
  const filteredMonthDays = new Set<string>();
  let filteredMonthBowls = 0;
  for (const e of effectiveDisplay) {
    const bucket = byDate.get(e.eatenAt) ?? [];
    bucket.push(e);
    byDate.set(e.eatenAt, bucket);
    if (e.eatenAt.startsWith(`${yearMonth}-`)) {
      filteredMonthBowls += 1;
      filteredMonthDays.add(e.eatenAt);
    }
  }

  const daysInMonth = getDaysInMonth(year, month);
  const firstWeekday = getIsoWeekdayMonFirst(year, month, 1); // 0=Mon..6=Sun
  const totalSlots = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

  const prevYm = parseYearMonth(shiftYearMonth(yearMonth, -1))!;
  const prevDays = getDaysInMonth(prevYm.year, prevYm.month);
  const nextYm = parseYearMonth(shiftYearMonth(yearMonth, 1))!;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalSlots; i++) {
    let cy: number;
    let cm: number;
    let cd: number;
    let inCurrentMonth = true;

    if (i < firstWeekday) {
      cy = prevYm.year;
      cm = prevYm.month;
      cd = prevDays - (firstWeekday - 1 - i);
      inCurrentMonth = false;
    } else if (i >= firstWeekday + daysInMonth) {
      cy = nextYm.year;
      cm = nextYm.month;
      cd = i - (firstWeekday + daysInMonth) + 1;
      inCurrentMonth = false;
    } else {
      cy = year;
      cm = month;
      cd = i - firstWeekday + 1;
    }

    const date = formatDateParts(cy, cm, cd);
    const rawDay = byDate.get(date) ?? [];
    const listSorted = [...rawDay].sort(compareDayEntriesForList);
    const latestSorted = [...rawDay].sort(compareEntriesLatestFirst);
    const coverEntry = latestSorted.find((e) => Boolean(resolveEntryHomeCover(e))) ?? null;
    const resolvedCover = coverEntry ? resolveEntryHomeCover(coverEntry) : null;

    cells.push({
      date,
      year: cy,
      month: cm,
      day: cd,
      inCurrentMonth,
      isToday: date === todayStr,
      isFuture: date > todayStr,
      isPast: date < todayStr,
      entries: listSorted,
      count: listSorted.length,
      coverEntry,
      coverPhoto: resolvedCover?.src ?? null,
      coverIsIllustration: Boolean(resolvedCover?.isIllustration),
      latestEntry: latestSorted[0] ?? null,
    });
  }

  const currentYm = todayStr.slice(0, 7);

  return {
    yearMonth,
    year,
    month,
    title: formatChineseYearMonth(yearMonth),
    cells,
    fullSummary: {
      bowls: fullMonthEntries.length,
      eatingDays: fullDays.size,
      newShops: newShopKeys.size,
      visitedShops: visitedShopKeys.size,
    },
    filteredSummary: {
      bowls: filteredMonthBowls,
      eatingDays: filteredMonthDays.size,
    },
    isCurrentMonth: yearMonth === currentYm,
    isFutureMonth: yearMonth > currentYm,
  };
}

export type ReportPeriodStatus = 'completed' | 'in_progress' | 'future';
export type ReportDisplayMode = 'empty' | 'single' | 'full';

export interface ReportShopSummary {
  shopKey: string;
  shopName: string;
  city?: string;
  visitDays: number;
  bowls: number;
  avgScore: number | null;
  latestDate: string;
  firstDateInPeriod: string;
  isNewInPeriod: boolean;
  /** Standard competition rank (1, 1, 3...) when ranked */
  rank?: number;
  topDish?: { name: string; count: number };
  sampleEntryId: string;
}

export interface ReportCategorySummary {
  category: NoodleCategory;
  count: number;
  percent: number;
  scoredCount: number;
  avgScore: number | null;
}

export interface ReportSpendingSummary {
  totalCents: number;
  totalYuan: number;
  pricedCount: number;
  totalBowls: number;
  avgPerPricedBowl: number | null;
  /** PRD §7.2: hide spending card completely when pricedCount === 0 */
  hideCard: boolean;
}

export interface ReportContextBucket<T extends string> {
  id: T;
  label: string;
  count: number;
  percent: number;
}

export interface ReportContextSummary {
  companionSampleCount: number;
  companions: ReportContextBucket<CompanionType>[];
  weatherSampleCount: number;
  weathers: ReportContextBucket<WeatherType>[];
  mealSlotSampleCount: number;
  mealSlots: ReportContextBucket<MealTimeSlotId>[];
}

export interface MonthlyReport {
  periodKey: string; // YYYY-MM
  year: number;
  month: number;
  label: string;
  chineseMonth: string;
  status: ReportPeriodStatus;
  mode: ReportDisplayMode;
  totalBowls: number;
  eatingDays: number;
  avgScore: number | null;
  homemadeCount: number;
  untaggedShopCount: number;
  visitedShopCount: number;
  newShopCount: number;
  newShops: ReportShopSummary[];
  /** All shops tied for the highest visitDays in this month */
  topShops: ReportShopSummary[];
  allVisitedShops: ReportShopSummary[];
  categoryStats: ReportCategorySummary[];
  /** All categories tied for highest count */
  topCategories: ReportCategorySummary[];
  topRatedScore: number | null;
  /** All entries tied for topRatedScore (sorted latest-first) */
  topRatedEntries: NoodleEntry[];
  spending: ReportSpendingSummary;
  context: ReportContextSummary;
  entries: NoodleEntry[];
  entriesWithPhotos: NoodleEntry[];
  defaultCoverEntry: NoodleEntry | null;
  narrativeLines: string[];
}

export interface AnnualMonthPoint {
  month: number;
  yearMonth: string;
  shortLabel: string;
  bowls: number;
  eatingDays: number;
  totalCents: number;
  totalYuan: number;
  pricedCount: number;
}

export interface AnnualCitySummary {
  city: string;
  bowls: number;
  shopCount: number;
  firstDate: string;
}

export interface AnnualDishSummary {
  noodleName: string;
  count: number;
  avgScore: number | null;
  latestDate: string;
  sampleShopName: string;
  entryIds: string[];
}

export interface AnnualSeasonSummary {
  id: SeasonId;
  label: string;
  shortLabel: string;
  monthsLabel: string;
  bowls: number;
  coverEntry: NoodleEntry | null;
  entriesWithPhotos: NoodleEntry[];
}

export interface AnnualReport {
  periodKey: string; // YYYY
  year: number;
  label: string;
  status: ReportPeriodStatus;
  mode: ReportDisplayMode;
  totalBowls: number;
  eatingDays: number;
  activeMonthCount: number;
  avgScore: number | null;
  homemadeCount: number;
  untaggedShopCount: number;
  cities: AnnualCitySummary[];
  cityCount: number;
  unknownCityEntryCount: number;
  visitedShopCount: number;
  newShopCount: number;
  newShops: ReportShopSummary[];
  /** Shops ranked 1..3 by visitDays (ties share rank and are all preserved) */
  topShops: ReportShopSummary[];
  allVisitedShops: ReportShopSummary[];
  monthlyBreakdown: AnnualMonthPoint[];
  busiestMonths: AnnualMonthPoint[];
  categoryStats: ReportCategorySummary[];
  topCategories: ReportCategorySummary[];
  annualMenu: AnnualDishSummary[];
  topRatedScore: number | null;
  topRatedEntries: NoodleEntry[];
  spending: ReportSpendingSummary & {
    highestSpendMonth: AnnualMonthPoint | null;
  };
  context: ReportContextSummary & {
    topScenarioLabel: string | null;
  };
  seasons: AnnualSeasonSummary[];
  entries: NoodleEntry[];
  entriesWithPhotos: NoodleEntry[];
  defaultCoverEntry: NoodleEntry | null;
  narrativeLines: string[];
}

function isValidScore(score: unknown): score is number {
  return typeof score === 'number' && Number.isFinite(score) && score > 0;
}

function computeSpending(periodEntries: NoodleEntry[]): ReportSpendingSummary {
  let totalCents = 0;
  let pricedCount = 0;
  for (const e of periodEntries) {
    if (typeof e.price === 'number' && Number.isFinite(e.price) && e.price >= 0) {
      totalCents += Math.round(e.price * 100);
      pricedCount += 1;
    }
  }
  const totalYuan = Number((totalCents / 100).toFixed(2));
  const avgPerPricedBowl =
    pricedCount > 0 ? Number((totalCents / pricedCount / 100).toFixed(1)) : null;
  return {
    totalCents,
    totalYuan,
    pricedCount,
    totalBowls: periodEntries.length,
    avgPerPricedBowl,
    hideCard: pricedCount === 0,
  };
}

function computeCategoryStats(periodEntries: NoodleEntry[]): ReportCategorySummary[] {
  const total = periodEntries.length;
  const buckets = new Map<NoodleCategory, { count: number; scoreSum: number; scoredCount: number }>();
  for (const e of periodEntries) {
    const b = buckets.get(e.category) ?? { count: 0, scoreSum: 0, scoredCount: 0 };
    b.count += 1;
    if (isValidScore(e.overallScore)) {
      b.scoreSum += e.overallScore;
      b.scoredCount += 1;
    }
    buckets.set(e.category, b);
  }
  return Array.from(buckets.entries())
    .map(([category, b]) => ({
      category,
      count: b.count,
      percent: total > 0 ? Math.round((b.count / total) * 100) : 0,
      scoredCount: b.scoredCount,
      avgScore: b.scoredCount > 0 ? Number((b.scoreSum / b.scoredCount).toFixed(1)) : null,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return (b.avgScore ?? 0) - (a.avgScore ?? 0);
    });
}

function computeContextSummary(periodEntries: NoodleEntry[]): ReportContextSummary {
  const compCounts = new Map<CompanionType, number>();
  let companionSampleCount = 0;
  const weatherCounts = new Map<WeatherType, number>();
  let weatherSampleCount = 0;
  const slotCounts = new Map<MealTimeSlotId, number>();
  let mealSlotSampleCount = 0;

  for (const e of periodEntries) {
    if (e.companion) {
      companionSampleCount += 1;
      compCounts.set(e.companion, (compCounts.get(e.companion) ?? 0) + 1);
    }
    if (e.weather) {
      weatherSampleCount += 1;
      weatherCounts.set(e.weather, (weatherCounts.get(e.weather) ?? 0) + 1);
    }
    const slot = classifyMealTimeSlot(e.eatenTime);
    if (slot) {
      mealSlotSampleCount += 1;
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }
  }

  const compLabel = new Map(COMPANION_OPTIONS.map((o) => [o.id, o.label]));
  const weatherLabel = new Map(WEATHER_OPTIONS.map((o) => [o.id, o.label]));

  const companions = Array.from(compCounts.entries())
    .map(([id, count]) => ({
      id,
      label: compLabel.get(id) ?? id,
      count,
      percent: companionSampleCount > 0 ? Math.round((count / companionSampleCount) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const weathers = Array.from(weatherCounts.entries())
    .map(([id, count]) => ({
      id,
      label: weatherLabel.get(id) ?? id,
      count,
      percent: weatherSampleCount > 0 ? Math.round((count / weatherSampleCount) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const mealSlots = Array.from(slotCounts.entries())
    .map(([id, count]) => ({
      id,
      label: MEAL_SLOT_META[id].label,
      count,
      percent: mealSlotSampleCount > 0 ? Math.round((count / mealSlotSampleCount) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    companionSampleCount,
    companions,
    weatherSampleCount,
    weathers,
    mealSlotSampleCount,
    mealSlots,
  };
}

function aggregatePeriodShops(
  periodEntries: NoodleEntry[],
  firstVisitMap: Map<string, string>,
  isDateInPeriod: (dateStr: string) => boolean
): {
  shops: ReportShopSummary[];
  newShops: ReportShopSummary[];
  homemadeCount: number;
  untaggedShopCount: number;
} {
  let homemadeCount = 0;
  let untaggedShopCount = 0;

  const buckets = new Map<
    string,
    {
      shopName: string;
      city?: string;
      dates: Set<string>;
      entries: NoodleEntry[];
      dishCounts: Map<string, number>;
    }
  >();

  for (const e of periodEntries) {
    if (e.isHomemade) {
      homemadeCount += 1;
      continue;
    }
    const shopKey = resolveEntryShopKey(e);
    if (!shopKey) {
      untaggedShopCount += 1;
      continue;
    }
    let b = buckets.get(shopKey);
    if (!b) {
      b = {
        shopName: e.shopName.trim(),
        city: extractCityLabel(e.shopCity, e.shopAddress) || undefined,
        dates: new Set<string>(),
        entries: [],
        dishCounts: new Map<string, number>(),
      };
      buckets.set(shopKey, b);
    }
    b.dates.add(e.eatenAt);
    b.entries.push(e);
    if (!b.city) {
      const c = extractCityLabel(e.shopCity, e.shopAddress);
      if (c) b.city = c;
    }
    const dish = e.noodleName.trim();
    if (dish) {
      b.dishCounts.set(dish, (b.dishCounts.get(dish) ?? 0) + 1);
    }
  }

  const shops: ReportShopSummary[] = Array.from(buckets.entries())
    .map(([shopKey, b]) => {
      const latestSorted = [...b.entries].sort(compareEntriesLatestFirst);
      const firstDateInPeriod = b.entries.reduce(
        (min, e) => (e.eatenAt < min ? e.eatenAt : min),
        b.entries[0].eatenAt
      );
      const scored = b.entries.filter((e) => isValidScore(e.overallScore));
      const avgScore =
        scored.length > 0
          ? Number((scored.reduce((s, e) => s + e.overallScore, 0) / scored.length).toFixed(1))
          : null;
      const firstEver = firstVisitMap.get(shopKey);
      const isNewInPeriod = Boolean(firstEver && isDateInPeriod(firstEver));

      let topDish: { name: string; count: number } | undefined;
      for (const [name, count] of b.dishCounts.entries()) {
        if (!topDish || count > topDish.count) {
          topDish = { name, count };
        }
      }

      return {
        shopKey,
        shopName: latestSorted[0].shopName.trim() || b.shopName,
        city: b.city,
        visitDays: b.dates.size,
        bowls: b.entries.length,
        avgScore,
        latestDate: latestSorted[0].eatenAt,
        firstDateInPeriod,
        isNewInPeriod,
        topDish,
        sampleEntryId: latestSorted[0].id,
      };
    })
    .sort((a, b) => {
      if (b.visitDays !== a.visitDays) return b.visitDays - a.visitDays;
      if (b.bowls !== a.bowls) return b.bowls - a.bowls;
      if (b.latestDate !== a.latestDate) return b.latestDate.localeCompare(a.latestDate);
      return a.shopName.localeCompare(b.shopName, 'zh-CN');
    });

  // Assign standard competition rank based on visitDays (ties share the same rank!)
  let prevDays: number | null = null;
  let currentRank = 0;
  shops.forEach((shop, idx) => {
    if (shop.visitDays !== prevDays) {
      currentRank = idx + 1;
      prevDays = shop.visitDays;
    }
    shop.rank = currentRank;
  });

  const newShops = shops
    .filter((s) => s.isNewInPeriod)
    .sort((a, b) => a.firstDateInPeriod.localeCompare(b.firstDateInPeriod));

  return { shops, newShops, homemadeCount, untaggedShopCount };
}

function pickRecommendedCover(entriesLatestFirst: NoodleEntry[]): NoodleEntry | null {
  const withPhotos = entriesLatestFirst.filter((e) => e.photos.length > 0 && Boolean(e.photos[0]));
  if (withPhotos.length === 0) return null;
  return [...withPhotos].sort((a, b) => {
    const sa = isValidScore(a.overallScore) ? a.overallScore : 0;
    const sb = isValidScore(b.overallScore) ? b.overallScore : 0;
    if (sb !== sa) return sb - sa;
    return compareEntriesLatestFirst(a, b);
  })[0];
}

function computeTopRated(entriesLatestFirst: NoodleEntry[]): {
  topRatedScore: number | null;
  topRatedEntries: NoodleEntry[];
} {
  let maxScore: number | null = null;
  for (const e of entriesLatestFirst) {
    if (!isValidScore(e.overallScore)) continue;
    if (maxScore === null || e.overallScore > maxScore) {
      maxScore = e.overallScore;
    }
  }
  if (maxScore === null) return { topRatedScore: null, topRatedEntries: [] };
  return {
    topRatedScore: maxScore,
    topRatedEntries: entriesLatestFirst.filter((e) => e.overallScore === maxScore),
  };
}

export function buildMonthlyReport(
  rawEntries: NoodleEntry[],
  yearMonth: string,
  todayStr = getLocalTodayStr()
): MonthlyReport {
  const parsed = parseYearMonth(yearMonth) ?? parseYearMonth(todayStr.slice(0, 7))!;
  const normalizedYm = formatYearMonth(parsed.year, parsed.month);
  const currentYm = todayStr.slice(0, 7);

  const status: ReportPeriodStatus =
    normalizedYm < currentYm ? 'completed' : normalizedYm === currentYm ? 'in_progress' : 'future';

  const effectiveAll = getEffectiveEntries(rawEntries);
  const firstVisitMap = buildShopFirstVisitMap(effectiveAll);
  const periodEntries = effectiveAll
    .filter((e) => e.eatenAt.startsWith(`${normalizedYm}-`))
    .sort(compareEntriesLatestFirst);

  const totalBowls = periodEntries.length;
  const eatingDays = new Set(periodEntries.map((e) => e.eatenAt)).size;
  const mode: ReportDisplayMode = totalBowls === 0 ? 'empty' : totalBowls === 1 ? 'single' : 'full';

  const scored = periodEntries.filter((e) => isValidScore(e.overallScore));
  const avgScore =
    scored.length > 0
      ? Number((scored.reduce((s, e) => s + e.overallScore, 0) / scored.length).toFixed(1))
      : null;

  const { shops, newShops, homemadeCount, untaggedShopCount } = aggregatePeriodShops(
    periodEntries,
    firstVisitMap,
    (d) => d.startsWith(`${normalizedYm}-`)
  );

  const maxVisitDays = shops.length > 0 ? shops[0].visitDays : 0;
  const topShops = maxVisitDays > 0 ? shops.filter((s) => s.visitDays === maxVisitDays) : [];

  const categoryStats = computeCategoryStats(periodEntries);
  const maxCatCount = categoryStats.length > 0 ? categoryStats[0].count : 0;
  const topCategories =
    maxCatCount > 0 ? categoryStats.filter((c) => c.count === maxCatCount) : [];

  const { topRatedScore, topRatedEntries } = computeTopRated(periodEntries);
  const spending = computeSpending(periodEntries);
  const context = computeContextSummary(periodEntries);
  const entriesWithPhotos = periodEntries.filter((e) => e.photos.length > 0 && Boolean(e.photos[0]));
  const defaultCoverEntry = pickRecommendedCover(periodEntries);

  const narrativeLines: string[] = [];
  if (totalBowls >= 1) {
    const newShopPhrase =
      newShops.length > 0 ? `这个月第一次去了 ${newShops.length} 家店。` : '这个月都是熟悉的味道或在家小煮。';
    narrativeLines.push(`有 ${eatingDays} 天你把热气留在了手账里。${newShopPhrase}`);
    if (topShops.length === 1 && topShops[0].visitDays >= 2) {
      const favorite = topShops[0];
      const dishClause =
        favorite.topDish && favorite.topDish.count >= 2
          ? `，点了 ${favorite.topDish.count} 次${favorite.topDish.name}`
          : '';
      narrativeLines.push(
        `你在 ${favorite.visitDays} 个不同的日子回到${favorite.shopName}${dishClause}。`
      );
    } else if (topShops.length > 1 && topShops[0].visitDays >= 2) {
      narrativeLines.push(
        `有 ${topShops.length} 家店并列本月最常回去（各 ${topShops[0].visitDays} 天）。`
      );
    }
  }

  return {
    periodKey: normalizedYm,
    year: parsed.year,
    month: parsed.month,
    label: formatChineseYearMonth(normalizedYm),
    chineseMonth: getChineseMonthName(parsed.month),
    status,
    mode,
    totalBowls,
    eatingDays,
    avgScore,
    homemadeCount,
    untaggedShopCount,
    visitedShopCount: shops.length,
    newShopCount: newShops.length,
    newShops,
    topShops,
    allVisitedShops: shops,
    categoryStats,
    topCategories,
    topRatedScore,
    topRatedEntries,
    spending,
    context,
    entries: periodEntries,
    entriesWithPhotos,
    defaultCoverEntry,
    narrativeLines,
  };
}

export function buildAnnualReport(
  rawEntries: NoodleEntry[],
  year: number,
  todayStr = getLocalTodayStr()
): AnnualReport {
  const currentYear = Number(todayStr.slice(0, 4));
  const status: ReportPeriodStatus =
    year < currentYear ? 'completed' : year === currentYear ? 'in_progress' : 'future';

  const prefix = `${String(year).padStart(4, '0')}-`;
  const effectiveAll = getEffectiveEntries(rawEntries);
  const firstVisitMap = buildShopFirstVisitMap(effectiveAll);
  const periodEntries = effectiveAll
    .filter((e) => e.eatenAt.startsWith(prefix))
    .sort(compareEntriesLatestFirst);

  const totalBowls = periodEntries.length;
  const eatingDays = new Set(periodEntries.map((e) => e.eatenAt)).size;
  const mode: ReportDisplayMode = totalBowls === 0 ? 'empty' : totalBowls === 1 ? 'single' : 'full';

  const scored = periodEntries.filter((e) => isValidScore(e.overallScore));
  const avgScore =
    scored.length > 0
      ? Number((scored.reduce((s, e) => s + e.overallScore, 0) / scored.length).toFixed(1))
      : null;

  const { shops, newShops, homemadeCount, untaggedShopCount } = aggregatePeriodShops(
    periodEntries,
    firstVisitMap,
    (d) => d.startsWith(prefix)
  );

  // Top 3 ranks (ties preserved)
  const topShops = shops.filter((s) => (s.rank ?? 99) <= 3);

  // Cities (strictly known non-homemade cities; never pad unknown!)
  const cityBuckets = new Map<string, { bowls: number; shopKeys: Set<string>; firstDate: string }>();
  let unknownCityEntryCount = 0;
  for (const e of periodEntries) {
    if (e.isHomemade) continue;
    const city = extractCityLabel(e.shopCity, e.shopAddress);
    if (!city) {
      unknownCityEntryCount += 1;
      continue;
    }
    const b = cityBuckets.get(city) ?? { bowls: 0, shopKeys: new Set<string>(), firstDate: e.eatenAt };
    b.bowls += 1;
    const sk = resolveEntryShopKey(e);
    if (sk) b.shopKeys.add(sk);
    if (e.eatenAt < b.firstDate) b.firstDate = e.eatenAt;
    cityBuckets.set(city, b);
  }
  const cities: AnnualCitySummary[] = Array.from(cityBuckets.entries())
    .map(([city, b]) => ({
      city,
      bowls: b.bowls,
      shopCount: b.shopKeys.size,
      firstDate: b.firstDate,
    }))
    .sort((a, b) => b.bowls - a.bowls || b.shopCount - a.shopCount || a.city.localeCompare(b.city, 'zh-CN'));

  // Monthly breakdown (1..12)
  const monthDaysMap = new Map<number, Set<string>>();
  const monthlyBreakdown: AnnualMonthPoint[] = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    monthDaysMap.set(m, new Set<string>());
    return {
      month: m,
      yearMonth: formatYearMonth(year, m),
      shortLabel: `${m}月`,
      bowls: 0,
      eatingDays: 0,
      totalCents: 0,
      totalYuan: 0,
      pricedCount: 0,
    };
  });

  for (const e of periodEntries) {
    const parts = parseDateParts(e.eatenAt);
    if (!parts) continue;
    const point = monthlyBreakdown[parts.month - 1];
    point.bowls += 1;
    monthDaysMap.get(parts.month)!.add(e.eatenAt);
    if (typeof e.price === 'number' && Number.isFinite(e.price) && e.price >= 0) {
      point.totalCents += Math.round(e.price * 100);
      point.pricedCount += 1;
    }
  }
  for (const point of monthlyBreakdown) {
    point.eatingDays = monthDaysMap.get(point.month)!.size;
    point.totalYuan = Number((point.totalCents / 100).toFixed(2));
  }

  const activeMonthCount = monthlyBreakdown.filter((m) => m.bowls > 0).length;
  const maxMonthBowls = Math.max(0, ...monthlyBreakdown.map((m) => m.bowls));
  const busiestMonths =
    maxMonthBowls > 0 ? monthlyBreakdown.filter((m) => m.bowls === maxMonthBowls) : [];

  const baseSpending = computeSpending(periodEntries);
  const pricedMonths = monthlyBreakdown.filter((m) => m.pricedCount > 0);
  const highestSpendMonth =
    pricedMonths.length > 0
      ? [...pricedMonths].sort((a, b) => b.totalCents - a.totalCents)[0]
      : null;

  const categoryStats = computeCategoryStats(periodEntries);
  const maxCatCount = categoryStats.length > 0 ? categoryStats[0].count : 0;
  const topCategories =
    maxCatCount > 0 ? categoryStats.filter((c) => c.count === maxCatCount) : [];

  // Annual menu (dish frequency)
  const dishMap = new Map<string, { displayName: string; entries: NoodleEntry[] }>();
  for (const e of periodEntries) {
    const raw = e.noodleName.trim();
    if (!raw) continue;
    const key = raw.toLowerCase().replace(/\s+/g, '');
    const b = dishMap.get(key) ?? { displayName: raw, entries: [] };
    b.entries.push(e);
    dishMap.set(key, b);
  }
  const annualMenu: AnnualDishSummary[] = Array.from(dishMap.values())
    .map((b) => {
      const sorted = [...b.entries].sort(compareEntriesLatestFirst);
      const sc = sorted.filter((e) => isValidScore(e.overallScore));
      return {
        noodleName: sorted[0].noodleName.trim() || b.displayName,
        count: sorted.length,
        avgScore: sc.length > 0 ? Number((sc.reduce((s, e) => s + e.overallScore, 0) / sc.length).toFixed(1)) : null,
        latestDate: sorted[0].eatenAt,
        sampleShopName: getDisplayShopLabel(sorted[0]),
        entryIds: sorted.map((e) => e.id),
      };
    })
    .sort((a, b) => b.count - a.count || (b.avgScore ?? 0) - (a.avgScore ?? 0) || b.latestDate.localeCompare(a.latestDate))
    .slice(0, 10);

  const { topRatedScore, topRatedEntries } = computeTopRated(periodEntries);
  const baseContext = computeContextSummary(periodEntries);

  const scenarioParts: string[] = [];
  if (baseContext.companions[0]) scenarioParts.push(baseContext.companions[0].label);
  if (baseContext.mealSlots[0]) scenarioParts.push(baseContext.mealSlots[0].label);
  if (baseContext.weathers[0]) scenarioParts.push(baseContext.weathers[0].label);
  const topScenarioLabel = scenarioParts.length > 0 ? scenarioParts.join(' · ') : null;

  // Seasons (spring/summer/autumn/winter within this calendar year)
  const seasonOrder: SeasonId[] = ['spring', 'summer', 'autumn', 'winter'];
  const seasons: AnnualSeasonSummary[] = seasonOrder.map((sid) => {
    const meta = SEASON_META[sid];
    const sEntries = periodEntries.filter((e) => {
      const p = parseDateParts(e.eatenAt);
      return p ? getSeasonForMonth(p.month) === sid : false;
    });
    const withPhotos = sEntries.filter((e) => e.photos.length > 0 && Boolean(e.photos[0]));
    return {
      id: sid,
      label: meta.label,
      shortLabel: meta.shortLabel,
      monthsLabel: meta.monthsLabel,
      bowls: sEntries.length,
      coverEntry: pickRecommendedCover(sEntries),
      entriesWithPhotos: withPhotos,
    };
  });

  const entriesWithPhotos = periodEntries.filter((e) => e.photos.length > 0 && Boolean(e.photos[0]));
  const defaultCoverEntry = pickRecommendedCover(periodEntries);

  const narrativeLines: string[] = [];
  if (totalBowls >= 1) {
    const cityPhrase = cities.length > 0 ? `在 ${cities.length} 座城市` : '';
    const newPhrase = newShops.length > 0 ? `新认识了 ${newShops.length} 家面馆` : '和熟悉的味道相伴';
    narrativeLines.push(
      `${year} 年有 ${eatingDays} 天被热汤和面香点亮，${cityPhrase}${newPhrase}。`
    );
    if (busiestMonths.length === 1 && busiestMonths[0].bowls >= 2) {
      narrativeLines.push(
        `${busiestMonths[0].month} 月最爱吃面，一共记下 ${busiestMonths[0].bowls} 碗。`
      );
    } else if (busiestMonths.length > 1 && busiestMonths[0].bowls >= 2) {
      narrativeLines.push(
        `${busiestMonths.map((m) => `${m.month}月`).join('、')}并列年度最爱吃面月份（各 ${busiestMonths[0].bowls} 碗）。`
      );
    }
  }

  return {
    periodKey: String(year),
    year,
    label: `${year} 年`,
    status,
    mode,
    totalBowls,
    eatingDays,
    activeMonthCount,
    avgScore,
    homemadeCount,
    untaggedShopCount,
    cities,
    cityCount: cities.length,
    unknownCityEntryCount,
    visitedShopCount: shops.length,
    newShopCount: newShops.length,
    newShops,
    topShops,
    allVisitedShops: shops,
    monthlyBreakdown,
    busiestMonths,
    categoryStats,
    topCategories,
    annualMenu,
    topRatedScore,
    topRatedEntries,
    spending: {
      ...baseSpending,
      highestSpendMonth,
    },
    context: {
      ...baseContext,
      topScenarioLabel,
    },
    seasons,
    entries: periodEntries,
    entriesWithPhotos,
    defaultCoverEntry,
    narrativeLines,
  };
}

/**
 * Resolve user-curated cover / keepsake selections against current period entries.
 * If a referenced entry was deleted or moved to another period, cleanly falls back
 * and reports `coverWasRemoved` / `favoriteWasRemoved` so UI can prompt re-selection.
 */
export function resolveReportSelections(
  periodEntries: NoodleEntry[],
  defaultCoverEntry: NoodleEntry | null,
  pref?: ReportPeriodPref
): {
  coverEntry: NoodleEntry | null;
  coverPhoto: string | null;
  useIllustrationCover: boolean;
  coverWasRemoved: boolean;
  favoriteEntry: NoodleEntry | null;
  favoriteWasRemoved: boolean;
  annualMoments: NoodleEntry[];
  nextYearWish: string;
} {
  const byId = new Map(periodEntries.map((e) => [e.id, e]));

  let coverEntry: NoodleEntry | null = null;
  let coverPhoto: string | null = null;
  let useIllustrationCover = false;
  let coverWasRemoved = false;

  if (pref?.coverEntryId === null) {
    useIllustrationCover = true;
  } else if (typeof pref?.coverEntryId === 'string' && pref.coverEntryId) {
    const chosen = byId.get(pref.coverEntryId);
    if (chosen && chosen.photos.length > 0) {
      const idx =
        typeof pref.coverPhotoIndex === 'number' &&
        pref.coverPhotoIndex >= 0 &&
        pref.coverPhotoIndex < chosen.photos.length
          ? pref.coverPhotoIndex
          : 0;
      coverEntry = chosen;
      coverPhoto = chosen.photos[idx] ?? chosen.photos[0] ?? null;
    } else {
      coverWasRemoved = true;
      coverEntry = defaultCoverEntry;
      coverPhoto = defaultCoverEntry?.photos[0] ?? null;
      useIllustrationCover = !coverPhoto;
    }
  } else {
    coverEntry = defaultCoverEntry;
    coverPhoto = defaultCoverEntry?.photos[0] ?? null;
    useIllustrationCover = !coverPhoto;
  }

  let favoriteEntry: NoodleEntry | null = null;
  let favoriteWasRemoved = false;
  if (typeof pref?.favoriteEntryId === 'string' && pref.favoriteEntryId) {
    const chosen = byId.get(pref.favoriteEntryId);
    if (chosen) favoriteEntry = chosen;
    else favoriteWasRemoved = true;
  }

  const annualMoments: NoodleEntry[] = [];
  if (Array.isArray(pref?.annualMomentIds)) {
    for (const id of pref.annualMomentIds) {
      const found = byId.get(id);
      if (found && !annualMoments.some((m) => m.id === found.id)) {
        annualMoments.push(found);
      }
      if (annualMoments.length >= MAX_ANNUAL_MOMENTS) break;
    }
  }

  return {
    coverEntry,
    coverPhoto,
    useIllustrationCover,
    coverWasRemoved,
    favoriteEntry,
    favoriteWasRemoved,
    annualMoments,
    nextYearWish: (pref?.nextYearWish ?? '').trim(),
  };
}

export function getAvailableReportPeriods(
  rawEntries: NoodleEntry[],
  todayStr = getLocalTodayStr()
): { months: string[]; years: number[]; monthCounts: Record<string, number> } {
  const effective = getEffectiveEntries(rawEntries);
  const currentYm = todayStr.slice(0, 7);
  const currentYear = Number(todayStr.slice(0, 4));
  const monthSet = new Set<string>([currentYm]);
  const yearSet = new Set<number>([currentYear]);
  const monthCounts: Record<string, number> = {};

  for (const e of effective) {
    const ym = e.eatenAt.slice(0, 7);
    const y = Number(e.eatenAt.slice(0, 4));
    monthSet.add(ym);
    yearSet.add(y);
    monthCounts[ym] = (monthCounts[ym] ?? 0) + 1;
  }

  return {
    months: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
    years: Array.from(yearSet).sort((a, b) => b - a),
    monthCounts,
  };
}

export interface PendingRecapBanner {
  yearMonth: string;
  label: string;
  chineseMonth: string;
  bowls: number;
  eatingDays: number;
  newShops: number;
}

/**
 * PRD §3.1 & §7.2: Show a dismissible recap card once for the most recent
 * completed month that has at least 1 effective entry.
 */
export function getPendingCompletedMonthRecap(
  rawEntries: NoodleEntry[],
  dismissedMonths: string[],
  todayStr = getLocalTodayStr()
): PendingRecapBanner | null {
  const currentYm = todayStr.slice(0, 7);
  const effective = getEffectiveEntries(rawEntries);
  let latestCompletedYm = '';
  for (const e of effective) {
    const ym = e.eatenAt.slice(0, 7);
    if (ym < currentYm && ym > latestCompletedYm) {
      latestCompletedYm = ym;
    }
  }
  if (!latestCompletedYm) return null;
  if (dismissedMonths.includes(latestCompletedYm)) return null;

  const report = buildMonthlyReport(effective, latestCompletedYm, todayStr);
  if (report.totalBowls === 0) return null;
  return {
    yearMonth: report.periodKey,
    label: report.label,
    chineseMonth: report.chineseMonth,
    bowls: report.totalBowls,
    eatingDays: report.eatingDays,
    newShops: report.newShopCount,
  };
}

export function getSuggestedBackfillDateForMonth(
  yearMonth: string,
  todayStr = getLocalTodayStr()
): string {
  const currentYm = todayStr.slice(0, 7);
  if (yearMonth === currentYm) return todayStr;
  const parsed = parseYearMonth(yearMonth);
  if (!parsed) return todayStr;
  if (yearMonth > currentYm) return todayStr;
  const lastDay = getDaysInMonth(parsed.year, parsed.month);
  return formatDateParts(parsed.year, parsed.month, Math.min(15, lastDay));
}

// --- PRD §7.3 & AC21: Privacy-First Sanitized Poster Payloads ---

export function createDefaultReportPosterPrivacy(
  defaultTitle = ''
): ReportPosterPrivacyOptions {
  return {
    showShops: false,
    showSpending: false,
    showPhotos: false,
    showCustomNote: false,
    showWatermark: true,
    customTitle: defaultTitle,
    customNote: '',
  };
}

export interface MonthlyPosterPayload {
  kind: 'monthly';
  periodKey: string;
  periodLabel: string;
  statusTag: string;
  title: string;
  isSingleBowl: boolean;
  totalBowls: number;
  eatingDays: number;
  visitedShopCount: number;
  newShopCount: number;
  avgScore: number | null;
  topCategoryLabel: string | null;
  topCategoryAccent: string;
  topRatedText: string | null;
  /** Strictly omitted when showShops is false; NEVER contains addresses or coordinates */
  topShopLabel: string | null;
  /** Strictly omitted when showSpending is false or no prices recorded */
  spendingLine: string | null;
  /** Strictly omitted when showPhotos is false */
  coverPhotoSrc: string | null;
  coverUseFilmFilter: boolean;
  /** Strictly omitted when showCustomNote is false; NEVER auto-populated from raw diary */
  customNote: string | null;
  singleBowlDish: string | null;
  singleBowlDate: string | null;
  singleBowlScore: number | null;
  showWatermark: boolean;
}

export function buildMonthlyPosterPayload(
  report: MonthlyReport,
  privacy: ReportPosterPrivacyOptions,
  pref?: ReportPeriodPref
): MonthlyPosterPayload {
  const selections = resolveReportSelections(report.entries, report.defaultCoverEntry, pref);
  const defaultTitle = `${report.chineseMonth}的 ${report.totalBowls} 碗面`;
  const trimmedTitle = privacy.customTitle.trim() || defaultTitle;

  const topCat = report.topCategories[0];
  const topCategoryLabel =
    report.topCategories.length > 1
      ? report.topCategories.slice(0, 2).map((c) => CATEGORY_MAP[c.category].shortLabel).join(' / ')
      : topCat
        ? CATEGORY_MAP[topCat.category].label
        : null;

  let topShopLabel: string | null = null;
  if (privacy.showShops) {
    if (report.mode === 'single' && report.entries[0]) {
      topShopLabel = getDisplayShopLabel(report.entries[0]);
    } else if (report.topShops.length === 1) {
      topShopLabel = `${report.topShops[0].shopName}（${report.topShops[0].visitDays}天）`;
    } else if (report.topShops.length > 1) {
      topShopLabel = `${report.topShops[0].shopName} 等 ${report.topShops.length} 家（各${report.topShops[0].visitDays}天）`;
    }
  }

  let spendingLine: string | null = null;
  if (privacy.showSpending && !report.spending.hideCard) {
    spendingLine = `已记 ${formatYuan(report.spending.totalYuan)} · 覆盖 ${report.spending.pricedCount}/${report.spending.totalBowls} 碗`;
  }

  const coverPhotoSrc =
    privacy.showPhotos && !selections.useIllustrationCover && selections.coverPhoto
      ? selections.coverPhoto
      : null;

  const customNote =
    privacy.showCustomNote && privacy.customNote.trim()
      ? privacy.customNote.trim().slice(0, MAX_POSTER_NOTE_CHARS)
      : null;

  const single = report.mode === 'single' ? report.entries[0] : null;

  return {
    kind: 'monthly',
    periodKey: report.periodKey,
    periodLabel: report.label,
    statusTag: report.status === 'in_progress' ? '截至今天' : report.status === 'completed' ? '月度归档' : '预告',
    title: trimmedTitle,
    isSingleBowl: report.mode === 'single',
    totalBowls: report.totalBowls,
    eatingDays: report.eatingDays,
    visitedShopCount: report.visitedShopCount,
    newShopCount: report.newShopCount,
    avgScore: report.avgScore,
    topCategoryLabel,
    topCategoryAccent: topCat ? CATEGORY_MAP[topCat.category].accent : '#E47D55',
    topRatedText:
      report.topRatedScore !== null && report.topRatedEntries.length > 0
        ? report.topRatedEntries.length > 1
          ? `${report.topRatedScore.toFixed(1)} 分 · ${report.topRatedEntries[0].noodleName} 等 ${report.topRatedEntries.length} 碗并列`
          : `${report.topRatedScore.toFixed(1)} 分 · ${report.topRatedEntries[0].noodleName}`
        : null,
    topShopLabel,
    spendingLine,
    coverPhotoSrc,
    coverUseFilmFilter: Boolean(selections.coverEntry?.useFilmFilter),
    customNote,
    singleBowlDish: single ? single.noodleName : null,
    singleBowlDate: single ? single.eatenAt : null,
    singleBowlScore: single && isValidScore(single.overallScore) ? single.overallScore : null,
    showWatermark: privacy.showWatermark,
  };
}

export interface AnnualPosterMomentItem {
  date: string;
  noodleName: string;
  score: number | null;
  shopName: string | null;
}

export interface AnnualPosterSeasonItem {
  id: SeasonId;
  shortLabel: string;
  label: string;
  bowls: number;
  photoSrc: string | null;
  useFilmFilter: boolean;
}

export interface AnnualPosterPayload {
  kind: 'annual';
  periodKey: string;
  year: number;
  statusTag: string;
  title: string;
  isSingleBowl: boolean;
  pages: AnnualPosterPageId[];
  totalBowls: number;
  eatingDays: number;
  activeMonthCount: number;
  avgScore: number | null;
  cityCount: number;
  cityLabels: string[];
  visitedShopCount: number;
  newShopCount: number;
  topCategoryAccent: string;
  coverPhotoSrc: string | null;
  coverUseFilmFilter: boolean;
  monthlyBowls: Array<{ month: number; shortLabel: string; bowls: number; isBusiest: boolean }>;
  busiestLabel: string | null;
  categories: Array<{
    label: string;
    shortLabel: string;
    count: number;
    percent: number;
    avgScore: number | null;
    scoredCount: number;
    accent: string;
  }>;
  topDishNames: Array<{ name: string; count: number }>;
  /** Strictly empty when showShops is false */
  topShops: Array<{ rank: number; shopName: string; visitDays: number; bowls: number }>;
  /** Strictly omitted when showSpending is false or no prices recorded */
  spending: {
    totalText: string;
    coverageText: string;
    avgText: string | null;
    highestMonthText: string | null;
  } | null;
  seasons: AnnualPosterSeasonItem[];
  /** User-curated moments; NEVER contains raw diary note, address, coords, or companion */
  moments: AnnualPosterMomentItem[];
  /** Strictly omitted when showCustomNote is false */
  customNote: string | null;
  showWatermark: boolean;
}

export function buildAnnualPosterPayload(
  report: AnnualReport,
  privacy: ReportPosterPrivacyOptions,
  pref?: ReportPeriodPref
): AnnualPosterPayload {
  const selections = resolveReportSelections(report.entries, report.defaultCoverEntry, pref);
  const defaultTitle = `${report.year} · ${report.totalBowls} 碗热气`;
  const trimmedTitle = privacy.customTitle.trim() || defaultTitle;
  const topCat = report.topCategories[0];

  const pages: AnnualPosterPageId[] =
    report.mode === 'single' ? ['cover'] : ['cover', 'rhythm', 'places', 'moments'];

  const busiestSet = new Set(report.busiestMonths.map((m) => m.month));
  const busiestLabel =
    report.busiestMonths.length === 1
      ? `${report.busiestMonths[0].month} 月最爱吃面（${report.busiestMonths[0].bowls} 碗）`
      : report.busiestMonths.length > 1
        ? `${report.busiestMonths.map((m) => `${m.month}月`).join('、')}并列最高（各 ${report.busiestMonths[0].bowls} 碗）`
        : null;

  const customNote =
    privacy.showCustomNote && privacy.customNote.trim()
      ? privacy.customNote.trim().slice(0, MAX_POSTER_NOTE_CHARS)
      : null;

  return {
    kind: 'annual',
    periodKey: report.periodKey,
    year: report.year,
    statusTag: report.status === 'in_progress' ? '截至今天' : report.status === 'completed' ? '年度归档' : '预告',
    title: trimmedTitle,
    isSingleBowl: report.mode === 'single',
    pages,
    totalBowls: report.totalBowls,
    eatingDays: report.eatingDays,
    activeMonthCount: report.activeMonthCount,
    avgScore: report.avgScore,
    cityCount: report.cityCount,
    cityLabels: privacy.showShops ? report.cities.slice(0, 8).map((c) => c.city) : [],
    visitedShopCount: report.visitedShopCount,
    newShopCount: report.newShopCount,
    topCategoryAccent: topCat ? CATEGORY_MAP[topCat.category].accent : '#E47D55',
    coverPhotoSrc:
      privacy.showPhotos && !selections.useIllustrationCover && selections.coverPhoto
        ? selections.coverPhoto
        : null,
    coverUseFilmFilter: Boolean(selections.coverEntry?.useFilmFilter),
    monthlyBowls: report.monthlyBreakdown.map((m) => ({
      month: m.month,
      shortLabel: `${m.month}`,
      bowls: m.bowls,
      isBusiest: busiestSet.has(m.month),
    })),
    busiestLabel,
    categories: report.categoryStats.slice(0, 5).map((c) => {
      const meta = CATEGORY_MAP[c.category];
      return {
        label: meta.label,
        shortLabel: meta.shortLabel,
        count: c.count,
        percent: c.percent,
        avgScore: c.avgScore,
        scoredCount: c.scoredCount,
        accent: meta.accent,
      };
    }),
    topDishNames: report.annualMenu.slice(0, 4).map((d) => ({ name: d.noodleName, count: d.count })),
    topShops: privacy.showShops
      ? report.topShops.slice(0, 5).map((s) => ({
          rank: s.rank ?? 1,
          shopName: s.shopName,
          visitDays: s.visitDays,
          bowls: s.bowls,
        }))
      : [],
    spending:
      privacy.showSpending && !report.spending.hideCard
        ? {
            totalText: formatYuan(report.spending.totalYuan),
            coverageText: `覆盖 ${report.spending.pricedCount}/${report.spending.totalBowls} 碗`,
            avgText:
              report.spending.avgPerPricedBowl !== null
                ? `有价均价 ${formatYuan(report.spending.avgPerPricedBowl)}/碗`
                : null,
            highestMonthText: report.spending.highestSpendMonth
              ? `${report.spending.highestSpendMonth.month} 月花费最多（${formatYuan(report.spending.highestSpendMonth.totalYuan)}）`
              : null,
          }
        : null,
    seasons: report.seasons.map((s) => ({
      id: s.id,
      shortLabel: s.shortLabel,
      label: s.label,
      bowls: s.bowls,
      photoSrc: privacy.showPhotos && s.coverEntry?.photos[0] ? s.coverEntry.photos[0] : null,
      useFilmFilter: Boolean(s.coverEntry?.useFilmFilter),
    })),
    moments: selections.annualMoments.map((e) => ({
      date: e.eatenAt,
      noodleName: e.noodleName,
      score: isValidScore(e.overallScore) ? e.overallScore : null,
      shopName: privacy.showShops ? getDisplayShopLabel(e) : null,
    })),
    customNote,
    showWatermark: privacy.showWatermark,
  };
}
