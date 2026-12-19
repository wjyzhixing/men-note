import {
  CATEGORY_MAP,
  type AiConstraint,
  type NoodleCategory,
  type NoodleEntry,
  type UserTastePreferences,
  type WishItem,
} from '../types/noodle';
import { compareEntriesLatestFirst, resolveEntryShopKey } from './shopIndex';
import { formatDateParts, getEffectiveEntries, getLocalTodayStr, parseDateParts } from './timeJournal';
import { buildLocalTasteSummary, type AiTasteSummary } from '../services/ai';

export const TASTE_WINDOW_DAYS = 90;
export const TASTE_MIN_WINDOW_BOWLS = 5;
export const TASTE_MIN_GROUP_SAMPLES = 3;
export const TASTE_RULE_VERSION = 1;

export const AVOID_INGREDIENT_PRESETS = ['香菜', '葱花', '大蒜', '花生', '木耳', '笋干'] as const;

export const PERSONA_TITLE_PRESETS = [
  '清汤治愈派',
  '浓汤续命派',
  '街角尝鲜家',
  '拉面研究员',
  '重口解馋派',
  '独食赏味人',
] as const;

export interface TasteInsight {
  id: string;
  kind: 'category' | 'broth' | 'firmness' | 'weather' | 'shop';
  title: string;
  headline: string;
  evidenceText: string;
  detailText?: string;
  sampleCount: number;
  denominatorCount: number;
  avgScore: number | null;
  entryIds: string[];
  dismissed: boolean;
}

export interface ComputedTasteProfile {
  ruleVersion: number;
  windowDays: number;
  windowStartDate: string;
  windowEndDate: string;
  windowBowlCount: number;
  minRequiredBowls: number;
  hasEnoughSamples: boolean;
  insights: TasteInsight[];
  activeInsights: TasteInsight[];
  dismissedInsights: TasteInsight[];
  suggestedPersonaTitle: string | null;
  displayPersonaTitle: string | null;
  windowEntries: NoodleEntry[];
}

export interface PreferenceConflict {
  kind: 'no_spicy' | 'avoid_ingredient';
  label: string;
  message: string;
  value?: string;
}

function shiftDateDays(dateStr: string, deltaDays: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function avgScoreOf(entries: NoodleEntry[]): number | null {
  const scored = entries.filter((e) => typeof e.overallScore === 'number' && e.overallScore > 0);
  if (scored.length === 0) return null;
  return Number((scored.reduce((s, e) => s + e.overallScore, 0) / scored.length).toFixed(1));
}

type BrothBucket = 'light' | 'rich' | 'spicy';

function detectExplicitBroth(entry: NoodleEntry): BrothBucket | null {
  const style = (entry.noodleStyle ?? '').trim();
  const tags = entry.tags ?? [];
  if (style.includes('清汤') || tags.some((t) => /清爽|清汤|不腻/.test(t))) return 'light';
  if (style.includes('红油') || style.includes('麻辣') || style.includes('酸辣') || tags.some((t) => /辣|麻香/.test(t))) {
    return 'spicy';
  }
  if (style.includes('浓汤') || style.includes('豚骨') || style.includes('奶油') || tags.some((t) => /汤浓|浓汤|挂嘴/.test(t))) {
    return 'rich';
  }
  return null;
}

type FirmnessBucket = 'firm' | 'balanced' | 'soft';

function detectExplicitFirmness(entry: NoodleEntry): FirmnessBucket | null {
  const tags = entry.tags ?? [];
  if (tags.includes('面偏硬')) return 'firm';
  if (tags.includes('软硬刚好')) return 'balanced';
  if (tags.includes('面偏软')) return 'soft';
  return null;
}

/**
 * PRD §08 F6 & AC22:
 * Computes explainable local taste insights over a rolling 90-day window.
 * - Requires >= 5 effective bowls in 90 days to emit personalized insights.
 * - Requires >= 3 valid samples in any winning group (and both groups when comparing).
 * - Never infers broth richness/firmness from category alone or rainy preference from sunny-only data.
 */
export function computeTasteProfile(
  rawEntries: NoodleEntry[],
  prefs: UserTastePreferences,
  todayStr = getLocalTodayStr()
): ComputedTasteProfile {
  const windowStartDate = shiftDateDays(todayStr, -(TASTE_WINDOW_DAYS - 1));
  const effective = getEffectiveEntries(rawEntries);
  const windowEntries = effective
    .filter((e) => e.eatenAt >= windowStartDate && e.eatenAt <= todayStr)
    .sort(compareEntriesLatestFirst);

  const windowBowlCount = windowEntries.length;
  const hasEnoughSamples = windowBowlCount >= TASTE_MIN_WINDOW_BOWLS;

  if (!hasEnoughSamples) {
    return {
      ruleVersion: TASTE_RULE_VERSION,
      windowDays: TASTE_WINDOW_DAYS,
      windowStartDate,
      windowEndDate: todayStr,
      windowBowlCount,
      minRequiredBowls: TASTE_MIN_WINDOW_BOWLS,
      hasEnoughSamples: false,
      insights: [],
      activeInsights: [],
      dismissedInsights: [],
      suggestedPersonaTitle: null,
      displayPersonaTitle: prefs.showPersonaTitle && prefs.customPersonaTitle ? prefs.customPersonaTitle : null,
      windowEntries,
    };
  }

  const dismissedSet = new Set(prefs.dismissedInsightIds ?? []);
  const insights: TasteInsight[] = [];

  // 1. Broth / flavor profile (ONLY explicit broth tags or noodleStyle!)
  const brothBuckets: Record<BrothBucket, NoodleEntry[]> = { light: [], rich: [], spicy: [] };
  for (const e of windowEntries) {
    const b = detectExplicitBroth(e);
    if (b) brothBuckets[b].push(e);
  }
  const brothDenominator =
    brothBuckets.light.length + brothBuckets.rich.length + brothBuckets.spicy.length;
  if (brothDenominator >= TASTE_MIN_GROUP_SAMPLES) {
    const rankedBroth = (
      [
        { key: 'light' as const, label: '清汤', items: brothBuckets.light },
        { key: 'rich' as const, label: '浓汤', items: brothBuckets.rich },
        { key: 'spicy' as const, label: '香辣 / 红油', items: brothBuckets.spicy },
      ]
    ).sort((a, b) => b.items.length - a.items.length);

    const top = rankedBroth[0];
    if (top.items.length >= TASTE_MIN_GROUP_SAMPLES) {
      const avg = avgScoreOf(top.items);
      // Find top contributing shop if >= 2 bowls come from one shop
      const shopCount = new Map<string, { name: string; count: number }>();
      for (const e of top.items) {
        const key = resolveEntryShopKey(e);
        if (!key) continue;
        const prev = shopCount.get(key) ?? { name: e.shopName.trim(), count: 0 };
        prev.count += 1;
        shopCount.set(key, prev);
      }
      const topShop = Array.from(shopCount.values()).sort((a, b) => b.count - a.count)[0];
      const detailText =
        topShop && topShop.count >= 2 ? `其中 ${topShop.count} 碗都来自 ${topShop.name}。` : undefined;
      const id = `broth-${top.key}`;
      insights.push({
        id,
        kind: 'broth',
        title: `你常点${top.label}面`,
        headline: `最近 ${TASTE_WINDOW_DAYS} 天 · 你常点${top.label}面`,
        evidenceText: `有明确汤底/风味标签的 ${brothDenominator} 碗里，${top.items.length} 碗是${top.label}${avg !== null ? `，平均给了 ${avg.toFixed(1)} 分` : ''}。`,
        detailText,
        sampleCount: top.items.length,
        denominatorCount: brothDenominator,
        avgScore: avg,
        entryIds: top.items.map((e) => e.id),
        dismissed: dismissedSet.has(id),
      });
    }
  }

  // 2. Top category (requires >= 3 bowls in 90 days)
  const catBuckets = new Map<NoodleCategory, NoodleEntry[]>();
  for (const e of windowEntries) {
    const arr = catBuckets.get(e.category) ?? [];
    arr.push(e);
    catBuckets.set(e.category, arr);
  }
  const topCatEntry = Array.from(catBuckets.entries()).sort((a, b) => b[1].length - a[1].length)[0];
  if (topCatEntry && topCatEntry[1].length >= TASTE_MIN_GROUP_SAMPLES) {
    const [cat, items] = topCatEntry;
    const catLabel = CATEGORY_MAP[cat]?.label ?? cat;
    const avg = avgScoreOf(items);
    const id = `cat-${cat}`;
    insights.push({
      id,
      kind: 'category',
      title: `偏爱${catLabel}`,
      headline: `最近 ${TASTE_WINDOW_DAYS} 天 · 最常吃${catLabel}`,
      evidenceText: `近 ${TASTE_WINDOW_DAYS} 天共 ${windowBowlCount} 碗里，有 ${items.length} 碗是${catLabel}${avg !== null ? `，均分 ${avg.toFixed(1)} 分` : ''}。`,
      sampleCount: items.length,
      denominatorCount: windowBowlCount,
      avgScore: avg,
      entryIds: items.map((e) => e.id),
      dismissed: dismissedSet.has(id),
    });
  }

  // 3. Noodle firmness (ONLY explicit firmness tags, >= 3 samples)
  const firmBuckets: Record<FirmnessBucket, NoodleEntry[]> = { firm: [], balanced: [], soft: [] };
  for (const e of windowEntries) {
    const f = detectExplicitFirmness(e);
    if (f) firmBuckets[f].push(e);
  }
  const firmDenom = firmBuckets.firm.length + firmBuckets.balanced.length + firmBuckets.soft.length;
  if (firmDenom >= TASTE_MIN_GROUP_SAMPLES) {
    const topFirm = (
      [
        { key: 'firm' as const, label: '面偏硬', items: firmBuckets.firm },
        { key: 'balanced' as const, label: '软硬刚好', items: firmBuckets.balanced },
        { key: 'soft' as const, label: '面偏软', items: firmBuckets.soft },
      ]
    ).sort((a, b) => b.items.length - a.items.length)[0];
    if (topFirm.items.length >= TASTE_MIN_GROUP_SAMPLES) {
      const avg = avgScoreOf(topFirm.items);
      const id = `firmness-${topFirm.key}`;
      insights.push({
        id,
        kind: 'firmness',
        title: `偏爱「${topFirm.label}」口感`,
        headline: `最近 ${TASTE_WINDOW_DAYS} 天 · 口感偏好「${topFirm.label}」`,
        evidenceText: `标有面条软硬标签的 ${firmDenom} 碗里，${topFirm.items.length} 碗选了「${topFirm.label}」${avg !== null ? `，均分 ${avg.toFixed(1)}` : ''}。`,
        sampleCount: topFirm.items.length,
        denominatorCount: firmDenom,
        avgScore: avg,
        entryIds: topFirm.items.map((e) => e.id),
        dismissed: dismissedSet.has(id),
      });
    }
  }

  // 4. Rainy-day pattern (ONLY when rainy entries >= 3; never inferred from sunny-only!)
  const rainyEntries = windowEntries.filter((e) => e.weather === 'rainy');
  if (rainyEntries.length >= TASTE_MIN_GROUP_SAMPLES) {
    const rainyCats = new Map<NoodleCategory, number>();
    for (const e of rainyEntries) {
      rainyCats.set(e.category, (rainyCats.get(e.category) ?? 0) + 1);
    }
    const topRainyCat = Array.from(rainyCats.entries()).sort((a, b) => b[1] - a[1])[0];
    const rainyCatLabel = topRainyCat ? CATEGORY_MAP[topRainyCat[0]].label : '热汤面';
    const avg = avgScoreOf(rainyEntries);
    const id = 'weather-rainy';
    insights.push({
      id,
      kind: 'weather',
      title: `雨天爱吃${rainyCatLabel}`,
      headline: `最近 ${TASTE_WINDOW_DAYS} 天 · 雨天常去吃面`,
      evidenceText: `有 ${rainyEntries.length} 个雨天记录（样本均满足 ≥${TASTE_MIN_GROUP_SAMPLES} 碗），最常点${rainyCatLabel}${avg !== null ? `，均分 ${avg.toFixed(1)}` : ''}。`,
      sampleCount: rainyEntries.length,
      denominatorCount: windowEntries.filter((e) => Boolean(e.weather)).length,
      avgScore: avg,
      entryIds: rainyEntries.map((e) => e.id),
      dismissed: dismissedSet.has(id),
    });
  }

  // 5. Frequent revisit shop (>= 3 bowls in 90 days)
  const shopGroups = new Map<string, { shopName: string; items: NoodleEntry[] }>();
  for (const e of windowEntries) {
    const key = resolveEntryShopKey(e);
    if (!key) continue;
    const g = shopGroups.get(key) ?? { shopName: e.shopName.trim(), items: [] };
    g.items.push(e);
    shopGroups.set(key, g);
  }
  const topShopGroup = Array.from(shopGroups.entries()).sort((a, b) => b[1].items.length - a[1].items.length)[0];
  if (topShopGroup && topShopGroup[1].items.length >= TASTE_MIN_GROUP_SAMPLES) {
    const [shopKey, group] = topShopGroup;
    const visitDays = new Set(group.items.map((e) => e.eatenAt)).size;
    const avg = avgScoreOf(group.items);
    const id = `shop-${shopKey}`;
    insights.push({
      id,
      kind: 'shop',
      title: `常回访 ${group.shopName}`,
      headline: `最近 ${TASTE_WINDOW_DAYS} 天 · 常回访这家老店`,
      evidenceText: `你在 ${visitDays} 个不同日期回到 ${group.shopName}，记下 ${group.items.length} 碗${avg !== null ? `，均分 ${avg.toFixed(1)}` : ''}。`,
      sampleCount: group.items.length,
      denominatorCount: windowBowlCount,
      avgScore: avg,
      entryIds: group.items.map((e) => e.id),
      dismissed: dismissedSet.has(id),
    });
  }

  // Suggest a lighthearted cosmetic persona title (never affects recommendations)
  let suggestedPersonaTitle = '街角尝鲜家';
  if (insights.some((i) => i.id === 'broth-light' && !i.dismissed)) {
    suggestedPersonaTitle = '清汤治愈派';
  } else if (insights.some((i) => i.id === 'broth-rich' && !i.dismissed)) {
    suggestedPersonaTitle = '浓汤续命派';
  } else if (insights.some((i) => i.id === 'broth-spicy' && !i.dismissed)) {
    suggestedPersonaTitle = '重口解馋派';
  } else if (insights.some((i) => i.id === 'cat-ramen' && !i.dismissed)) {
    suggestedPersonaTitle = '拉面研究员';
  }

  const activeInsights = insights.filter((i) => !i.dismissed);
  const dismissedInsights = insights.filter((i) => i.dismissed);

  return {
    ruleVersion: TASTE_RULE_VERSION,
    windowDays: TASTE_WINDOW_DAYS,
    windowStartDate,
    windowEndDate: todayStr,
    windowBowlCount,
    minRequiredBowls: TASTE_MIN_WINDOW_BOWLS,
    hasEnoughSamples: true,
    insights,
    activeInsights,
    dismissedInsights,
    suggestedPersonaTitle,
    displayPersonaTitle: prefs.showPersonaTitle
      ? prefs.customPersonaTitle?.trim() || suggestedPersonaTitle
      : null,
    windowEntries,
  };
}

/**
 * Converts long-term explicit restrictions & daily preferences into structured R7 constraints.
 * Explicit restrictions (noSpicy, avoidIngredients, excludedShops) are ALWAYS hard.
 */
export function buildPreferenceConstraints(prefs: UserTastePreferences): AiConstraint[] {
  const out: AiConstraint[] = [];
  if (prefs.noSpicy) {
    out.push({
      id: 'pref-no-spicy',
      kind: 'no_spicy',
      label: '不吃辣（长期限制）',
      hard: true,
      source: 'preference',
    });
  }
  for (const ing of prefs.avoidIngredients ?? []) {
    const clean = ing.trim();
    if (!clean) continue;
    out.push({
      id: `pref-avoid-${clean}`,
      kind: 'avoid_ingredient',
      value: clean,
      label: `不加${clean}`,
      hard: true,
      source: 'preference',
    });
  }
  for (const shop of prefs.excludedShops ?? []) {
    if (!shop.shopName.trim()) continue;
    out.push({
      id: `pref-exclude-${shop.id}`,
      kind: 'exclude_shop',
      value: shop.shopName.trim(),
      label: shop.scope === 'brand' ? `避开品牌：${shop.shopName}` : `避开：${shop.shopName}`,
      hard: true,
      source: 'preference',
    });
  }
  if (typeof prefs.maxBudget === 'number' && prefs.maxBudget >= 10) {
    out.push({
      id: 'pref-max-budget',
      kind: 'max_price',
      value: Math.round(prefs.maxBudget),
      label: `人均 ≤ ¥${Math.round(prefs.maxBudget)}`,
      hard: prefs.maxBudgetHard,
      source: 'preference',
    });
  }
  if (typeof prefs.maxWalkMin === 'number' && prefs.maxWalkMin >= 3) {
    out.push({
      id: 'pref-max-walk',
      kind: 'max_walk_min',
      value: Math.round(prefs.maxWalkMin),
      label: `步行 ≤ ${Math.round(prefs.maxWalkMin)} 分钟`,
      hard: prefs.maxWalkMinHard,
      source: 'preference',
    });
  }
  if (prefs.brothStyle === 'light') {
    out.push({
      id: 'pref-broth-light',
      kind: 'prefer_light',
      label: '偏好清汤清爽',
      hard: prefs.brothStyleHard,
      source: 'preference',
    });
  }
  return out;
}

/**
 * PRD §08 F6: When a user's current query conflicts with an explicit long-term restriction,
 * surface it so the UI asks the user instead of letting the model silently drop the restriction.
 */
export function detectPreferenceConflicts(
  query: string,
  prefs: UserTastePreferences
): PreferenceConflict[] {
  const q = query.trim();
  if (!q) return [];
  const conflicts: PreferenceConflict[] = [];

  if (
    prefs.noSpicy &&
    /(?:麻辣|重辣|特辣|微辣|想吃辣|香辣|红油|重庆小面|酸辣粉|辣一点)/.test(q) &&
    !/(?:不吃辣|不要辣|别放辣|免辣|不辣)/.test(q)
  ) {
    conflicts.push({
      kind: 'no_spicy',
      label: '不吃辣',
      message: '你的长期限制里设置了「不吃辣」，但这次输入提到了辣味，本次如何处理？',
    });
  }

  for (const ing of prefs.avoidIngredients ?? []) {
    const clean = ing.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const negRe = new RegExp(`(?:不吃|不要|别放|去|免|忌)${escaped}`);
    if (q.includes(clean) && !negRe.test(q)) {
      conflicts.push({
        kind: 'avoid_ingredient',
        label: `不加${clean}`,
        value: clean,
        message: `你的长期限制里设置了「不加${clean}」，但本次提到了「${clean}」，本次如何处理？`,
      });
    }
  }

  return conflicts;
}

/**
 * AC22: Builds the AI recommendation payload strictly respecting `personalizationEnabled`
 * and per-turn `bypassHistoryThisTurn`.
 * - When personalization is OFF or bypassed, `disablePersonalization: true` and `tasteSummary: undefined`.
 * - Explicit restrictions from `prefs` & `explicitConstraints` ALWAYS remain enforced.
 */
export function buildAiPayloadWithPreferences(options: {
  entries: NoodleEntry[];
  wishes: WishItem[];
  prefs: UserTastePreferences;
  explicitConstraints: AiConstraint[];
  bypassHistoryThisTurn?: boolean;
  relaxedConflictKinds?: Array<'no_spicy' | 'avoid_ingredient'>;
}): {
  constraints: AiConstraint[];
  excludePoiIds: string[];
  tasteSummary: AiTasteSummary | undefined;
  disablePersonalization: boolean;
} {
  const {
    entries,
    wishes,
    prefs,
    explicitConstraints,
    bypassHistoryThisTurn = false,
    relaxedConflictKinds = [],
  } = options;

  const prefConstraints = buildPreferenceConstraints(prefs).filter((c) => {
    if (c.kind === 'no_spicy' && relaxedConflictKinds.includes('no_spicy')) return false;
    if (c.kind === 'avoid_ingredient' && relaxedConflictKinds.includes('avoid_ingredient')) return false;
    return true;
  });

  // Merge explicit current-turn constraints with preference constraints (current turn overrides same kind)
  const merged: AiConstraint[] = [...explicitConstraints];
  for (const pc of prefConstraints) {
    if (pc.kind === 'avoid_ingredient' || pc.kind === 'exclude_shop') {
      const exists = merged.some((m) => m.kind === pc.kind && m.value === pc.value);
      if (!exists) merged.push(pc);
    } else {
      const exists = merged.some((m) => m.kind === pc.kind);
      if (!exists) merged.push(pc);
    }
  }

  const excludePoiIds = (prefs.excludedShops ?? [])
    .map((s) => s.poiId?.trim())
    .filter((id): id is string => Boolean(id));

  const disablePersonalization = !prefs.personalizationEnabled || bypassHistoryThisTurn;
  if (disablePersonalization) {
    return {
      constraints: merged,
      excludePoiIds,
      tasteSummary: undefined,
      disablePersonalization: true,
    };
  }

  const { summary } = buildLocalTasteSummary(entries, wishes);
  // Filter out dismissed inferred preferences from tasteSummary
  const dismissed = new Set(prefs.dismissedInsightIds ?? []);
  const filteredSummary: AiTasteSummary = {
    ...summary,
    favoriteCategories: summary.favoriteCategories.filter((label) => {
      const entry = Object.values(CATEGORY_MAP).find((m) => m.label === label);
      return !entry || !dismissed.has(`cat-${entry.id}`);
    }),
    blacklistedShopNames: Array.from(
      new Set([
        ...summary.blacklistedShopNames,
        ...(prefs.excludedShops ?? []).map((s) => s.shopName),
      ])
    ),
    blacklistedPoiIds: Array.from(new Set([...summary.blacklistedPoiIds, ...excludePoiIds])),
  };

  return {
    constraints: merged,
    excludePoiIds,
    tasteSummary: filteredSummary,
    disablePersonalization: false,
  };
}
