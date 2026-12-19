import type { NoodleEntry, PassportTabId } from '../types/noodle';
import {
  buildShopIndex,
  compareEntriesLatestFirst,
  extractCityLabel,
  normalizeText,
} from './shopIndex';
import { getEffectiveEntries } from './timeJournal';

export const PASSPORT_RULE_VERSION = 1;

export interface PassportStamp {
  id: string;
  group: PassportTabId;
  title: string;
  subtitle: string;
  description: string;
  ruleHint: string;
  unlocked: boolean;
  current: number;
  target: number;
  unit: string;
  progressText: string;
  firstAchievedDate?: string;
  firstEntryId?: string;
  evidenceEntryIds: string[];
  ruleVersion: number;
  color: string;
  rotate: number;
  missingAction?: {
    label: string;
    focusSection: 'origin' | 'time';
    entryIds: string[];
  };
}

export interface CityPassportSummary {
  city: string;
  bowlCount: number;
  shopCount: number;
  firstVisitedDate: string;
  firstEntryId: string;
  entryIds: string[];
}

export interface ComputedNoodlePassport {
  ruleVersion: number;
  totalEffectiveBowls: number;
  unlockedCount: number;
  totalStampCount: number;
  cities: CityPassportSummary[];
  cityStamps: PassportStamp[];
  originStamps: PassportStamp[];
  shopStamps: PassportStamp[];
  allStamps: PassportStamp[];
  missingCityEntryIds: string[];
  missingOriginEntryIds: string[];
  nightWithoutTimeEntryIds: string[];
}

export interface PassportPosterPayload {
  title: string;
  subtitle: string;
  generatedDate: string;
  selectedCities: string[];
  selectedStamps: Array<{
    id: string;
    title: string;
    subtitle: string;
    firstAchievedDate?: string;
    color: string;
    rotate: number;
  }>;
  ruleVersion: number;
}

const STAMP_COLORS = ['#C65B32', '#4E7552', '#B57424', '#5A6D94', '#A84E68', '#7A5942'] as const;

function hashIndex(seed: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return h % mod;
}

function compareEntriesChronological(a: NoodleEntry, b: NoodleEntry): number {
  if (a.eatenAt !== b.eatenAt) return a.eatenAt.localeCompare(b.eatenAt);
  const ta = a.eatenTime ?? '';
  const tb = b.eatenTime ?? '';
  if (ta !== tb) return ta.localeCompare(tb);
  return a.createdAt - b.createdAt;
}

/**
 * PRD v4.0 §08 F8 & AC24:
 * Strictly checks explicit `eatenTime` in [22:00, 04:00):
 * - 22:00 inclusive -> true
 * - 21:59 -> false
 * - 03:59 -> true
 * - 04:00 exclusive -> false
 * - Missing / malformed eatenTime -> false (even if weather === 'night'!)
 */
export function isExplicitMidnightTime(eatenTime?: string | null): boolean {
  const raw = (eatenTime ?? '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return false;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return false;
  }
  const totalMin = hh * 60 + mm;
  return totalMin >= 22 * 60 || totalMin < 4 * 60;
}

/**
 * Computes the complete deterministic City Noodle Passport from effective entries.
 * - Cities & Shops strictly exclude homemade entries (`isHomemade === true`).
 * - Origins & Midnight Dining DO include homemade entries when explicitly tagged.
 * - Origin stamps require explicit user-confirmed `noodleOrigin` / `noodleStyle` (never guessed from shop city!).
 * - Shop visit-day milestones deduplicate multiple bowls on the same calendar date into 1 visit day.
 */
export function computeNoodlePassport(rawEntries: NoodleEntry[]): ComputedNoodlePassport {
  const effective = getEffectiveEntries(rawEntries);
  const chronological = [...effective].sort(compareEntriesChronological);

  // --- 1. 去过的城市 (non-homemade confirmed cities) ---
  const cityMap = new Map<string, NoodleEntry[]>();
  const missingCityEntryIds: string[] = [];

  for (const e of chronological) {
    if (e.isHomemade) continue;
    const city = extractCityLabel(e.shopCity, e.shopAddress);
    if (!city) {
      missingCityEntryIds.push(e.id);
      continue;
    }
    const arr = cityMap.get(city) ?? [];
    arr.push(e);
    cityMap.set(city, arr);
  }

  const cities: CityPassportSummary[] = Array.from(cityMap.entries())
    .map(([city, items]) => {
      const shopCount = buildShopIndex(items, []).allShops.length;
      const latestFirst = [...items].sort(compareEntriesLatestFirst);
      return {
        city,
        bowlCount: items.length,
        shopCount: Math.max(1, shopCount),
        firstVisitedDate: items[0].eatenAt,
        firstEntryId: items[0].id,
        entryIds: latestFirst.map((e) => e.id),
      };
    })
    .sort((a, b) => a.firstVisitedDate.localeCompare(b.firstVisitedDate));

  const cityStamps: PassportStamp[] = [];

  // Milestone stamp: 面食旅行家 (5 distinct confirmed cities)
  const fifthCity = cities[4];
  cityStamps.push({
    id: 'milestone-city-traveler',
    group: 'cities',
    title: '面食旅行家',
    subtitle: '5 城寻面',
    description: '在 5 个不同城市留下已确认的到店手账，用一碗碗热面丈量旅途。',
    ruleHint: '非自煮手账按归一化城市去重，手选城市即可，不要求开启 GPS',
    unlocked: cities.length >= 5,
    current: cities.length,
    target: 5,
    unit: '城',
    progressText: cities.length >= 5 ? `已点亮 ${cities.length} 城` : `${cities.length} / 5 城`,
    firstAchievedDate: fifthCity?.firstVisitedDate,
    firstEntryId: fifthCity?.firstEntryId,
    evidenceEntryIds: cities.map((c) => c.firstEntryId),
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#C65B32',
    rotate: -3,
    missingAction:
      missingCityEntryIds.length > 0
        ? {
            label: `有 ${missingCityEntryIds.length} 篇到店手账未填城市，去补资料`,
            focusSection: 'origin',
            entryIds: missingCityEntryIds,
          }
        : undefined,
  });

  // Individual rubber stamp per visited city (1st confirmed visit unlocks!)
  for (const c of cities) {
    const color = STAMP_COLORS[hashIndex(c.city, STAMP_COLORS.length)];
    const rotate = (hashIndex(c.city, 7) - 3) * 1.4;
    cityStamps.push({
      id: `city-${c.city}`,
      group: 'cities',
      title: `${c.city}面客`,
      subtitle: `${c.city} · ${c.bowlCount}碗`,
      description: `在 ${c.city} 留下 ${c.bowlCount} 碗到店记录，探访 ${c.shopCount} 家面馆。`,
      ruleHint: '首次在该城市留下已确认到店手账即盖章（自煮不计入城市章）',
      unlocked: true,
      current: c.bowlCount,
      target: 1,
      unit: '碗',
      progressText: `${c.bowlCount} 碗 · ${c.shopCount} 店`,
      firstAchievedDate: c.firstVisitedDate,
      firstEntryId: c.firstEntryId,
      evidenceEntryIds: c.entryIds,
      ruleVersion: PASSPORT_RULE_VERSION,
      color,
      rotate,
    });
  }

  // --- 2. 尝过的流派 (homemade INCLUDED; confirmed explicit fields ONLY!) ---
  const missingOriginEntryIds = effective
    .filter((e) => !e.noodleOrigin?.trim())
    .map((e) => e.id);
  const nightWithoutTimeEntryIds = effective
    .filter((e) => e.weather === 'night' && !isExplicitMidnightTime(e.eatenTime))
    .map((e) => e.id);

  // 2a. 上海本帮面 (strictly explicit noodleOrigin === '上海本帮面', NEVER inferred from shopCity === '上海'!)
  const benbangEntries = chronological.filter((e) => (e.noodleOrigin ?? '').trim() === '上海本帮面');
  const benbangStamp: PassportStamp = {
    id: 'origin-shanghai-benbang',
    group: 'origins',
    title: '上海本帮面',
    subtitle: '浓油赤酱',
    description: '记录 1 碗明确标为「上海本帮面」的面食。',
    ruleHint: '需本人确认地域流派为「上海本帮面」，不因店铺位于上海自动判定',
    unlocked: benbangEntries.length >= 1,
    current: benbangEntries.length,
    target: 1,
    unit: '碗',
    progressText: benbangEntries.length >= 1 ? `已记 ${benbangEntries.length} 碗` : '0 / 1 碗',
    firstAchievedDate: benbangEntries[0]?.eatenAt,
    firstEntryId: benbangEntries[0]?.id,
    evidenceEntryIds: [...benbangEntries].sort(compareEntriesLatestFirst).map((e) => e.id),
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#B57424',
    rotate: -2,
    missingAction:
      benbangEntries.length === 0 && missingOriginEntryIds.length > 0
        ? {
            label: '去旧手账补选地域流派',
            focusSection: 'origin',
            entryIds: missingOriginEntryIds,
          }
        : undefined,
  };

  // 2b. 川渝寻味 (2 distinct confirmed dishes in 川渝面食)
  const chuanyuEntries = chronological.filter((e) => (e.noodleOrigin ?? '').trim() === '川渝面食');
  const chuanyuDishFirst = new Map<string, NoodleEntry>();
  for (const e of chuanyuEntries) {
    const dishKey = normalizeText(e.noodleName) || normalizeText(e.noodleStyle);
    if (!dishKey) continue;
    if (!chuanyuDishFirst.has(dishKey)) chuanyuDishFirst.set(dishKey, e);
  }
  const chuanyuDistinct = Array.from(chuanyuDishFirst.values());
  const chuanyuStamp: PassportStamp = {
    id: 'origin-chuanyu-quest',
    group: 'origins',
    title: '川渝寻味',
    subtitle: '麻辣鲜香',
    description: '尝过重庆小面、担担面、宜宾燃面等 2 种不同川渝面食。',
    ruleHint: '需本人确认地域流派为「川渝面食」，按面品名称去重计数',
    unlocked: chuanyuDistinct.length >= 2,
    current: chuanyuDistinct.length,
    target: 2,
    unit: '种',
    progressText:
      chuanyuDistinct.length >= 2 ? `已尝 ${chuanyuDistinct.length} 种` : `${chuanyuDistinct.length} / 2 种`,
    firstAchievedDate: chuanyuDistinct[1]?.eatenAt,
    firstEntryId: chuanyuDistinct[1]?.id,
    evidenceEntryIds: [...chuanyuEntries].sort(compareEntriesLatestFirst).map((e) => e.id),
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#C65B32',
    rotate: 2.5,
    missingAction:
      chuanyuDistinct.length < 2 && missingOriginEntryIds.length > 0
        ? {
            label: '去补选川渝流派资料',
            focusSection: 'origin',
            entryIds: missingOriginEntryIds,
          }
        : undefined,
  };

  // 2c. 拉面研究员 (5 distinct confirmed Japanese ramen styles; same style counts once!)
  const ramenEntries = chronological.filter(
    (e) =>
      Boolean(e.noodleStyle?.trim()) &&
      ((e.noodleOrigin ?? '').trim() === '日式拉面' || e.category === 'ramen')
  );
  const ramenStyleFirst = new Map<string, NoodleEntry>();
  for (const e of ramenEntries) {
    const styleKey = normalizeText(e.noodleStyle);
    if (!styleKey) continue;
    if (!ramenStyleFirst.has(styleKey)) ramenStyleFirst.set(styleKey, e);
  }
  const ramenDistinct = Array.from(ramenStyleFirst.values());
  const ramenUntaggedIds = effective
    .filter((e) => ((e.noodleOrigin ?? '').trim() === '日式拉面' || e.category === 'ramen') && !e.noodleStyle?.trim())
    .map((e) => e.id);
  const ramenStamp: PassportStamp = {
    id: 'origin-ramen-researcher',
    group: 'origins',
    title: '拉面研究员',
    subtitle: '五味汤头',
    description: '尝试 5 种不同细分风格的日式拉面（如豚骨、酱油、盐味、味增、沾面等）。',
    ruleHint: '需填写本人确认的细分风格（noodleStyle），同一种风格只计一次',
    unlocked: ramenDistinct.length >= 5,
    current: ramenDistinct.length,
    target: 5,
    unit: '种',
    progressText:
      ramenDistinct.length >= 5 ? `已集 ${ramenDistinct.length} 种风格` : `${ramenDistinct.length} / 5 种`,
    firstAchievedDate: ramenDistinct[4]?.eatenAt,
    firstEntryId: ramenDistinct[4]?.id,
    evidenceEntryIds: [...ramenEntries].sort(compareEntriesLatestFirst).map((e) => e.id),
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#5A6D94',
    rotate: -2.5,
    missingAction:
      ramenDistinct.length < 5 && ramenUntaggedIds.length > 0
        ? {
            label: `有 ${ramenUntaggedIds.length} 碗拉面未填细分风格，去补资料`,
            focusSection: 'origin',
            entryIds: ramenUntaggedIds,
          }
        : undefined,
  };

  // 2d. 深夜食堂 (10 bowls with EXPLICIT eatenTime in [22:00, 04:00))
  const midnightEntries = chronological.filter((e) => isExplicitMidnightTime(e.eatenTime));
  const midnightStamp: PassportStamp = {
    id: 'origin-midnight-diner',
    group: 'origins',
    title: '深夜食堂',
    subtitle: '22:00-04:00',
    description: '累计记录 10 碗在 22:00 至次日 04:00 前吃下的热乎面食。',
    ruleHint: '仅统计填写了明确用餐时刻（含 22:00，不含 04:00）的记录；夜晚天气图标不自动计入',
    unlocked: midnightEntries.length >= 10,
    current: midnightEntries.length,
    target: 10,
    unit: '碗',
    progressText:
      midnightEntries.length >= 10 ? `已记 ${midnightEntries.length} 碗` : `${midnightEntries.length} / 10 碗`,
    firstAchievedDate: midnightEntries[9]?.eatenAt,
    firstEntryId: midnightEntries[9]?.id,
    evidenceEntryIds: [...midnightEntries].sort(compareEntriesLatestFirst).map((e) => e.id),
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#7A5942',
    rotate: 2,
    missingAction:
      midnightEntries.length < 10 && nightWithoutTimeEntryIds.length > 0
        ? {
            label: `有 ${nightWithoutTimeEntryIds.length} 篇夜间手账缺明确时刻，去补资料`,
            focusSection: 'time',
            entryIds: nightWithoutTimeEntryIds,
          }
        : undefined,
  };

  // 2e. Additional regional origin stamps for rich passport coverage
  const extraOriginDefs: Array<{
    id: string;
    origin: string;
    title: string;
    subtitle: string;
    description: string;
    target: number;
    color: string;
    rotate: number;
  }> = [
    {
      id: 'origin-suzhou-jiangnan',
      origin: '苏式 / 江南面',
      title: '江南头汤面',
      subtitle: '苏式江南',
      description: '记录 1 碗明确标为「苏式 / 江南面」的细面或拌川。',
      target: 1,
      color: '#4E7552',
      rotate: -1.8,
    },
    {
      id: 'origin-northwest-craft',
      origin: '西北面食',
      title: '西北面匠',
      subtitle: '麦香筋道',
      description: '记录 1 碗明确标为「西北面食」的油泼面、牛肉拉面或刀削面。',
      target: 1,
      color: '#A84E68',
      rotate: 2.2,
    },
    {
      id: 'origin-canton-rice',
      origin: '广式 / 米线粉',
      title: '岭南粉面客',
      subtitle: '竹升与米线',
      description: '记录 1 碗明确标为「广式 / 米线粉」的云吞面或米线粉。',
      target: 1,
      color: '#4E7552',
      rotate: -2.2,
    },
    {
      id: 'origin-italian-pasta',
      origin: '意式意面',
      title: '意面弹牙派',
      subtitle: 'Al Dente',
      description: '累计记录 2 碗明确标为「意式意面」的面食。',
      target: 2,
      color: '#B57424',
      rotate: 1.6,
    },
  ];

  const extraOriginStamps: PassportStamp[] = extraOriginDefs.map((def) => {
    const matched = chronological.filter((e) => (e.noodleOrigin ?? '').trim() === def.origin);
    const unlocked = matched.length >= def.target;
    return {
      id: def.id,
      group: 'origins',
      title: def.title,
      subtitle: def.subtitle,
      description: def.description,
      ruleHint: `需本人确认地域流派为「${def.origin}」（自煮也计入流派）`,
      unlocked,
      current: matched.length,
      target: def.target,
      unit: '碗',
      progressText: unlocked ? `已记 ${matched.length} 碗` : `${matched.length} / ${def.target} 碗`,
      firstAchievedDate: matched[def.target - 1]?.eatenAt,
      firstEntryId: matched[def.target - 1]?.id,
      evidenceEntryIds: [...matched].sort(compareEntriesLatestFirst).map((e) => e.id),
      ruleVersion: PASSPORT_RULE_VERSION,
      color: def.color,
      rotate: def.rotate,
    };
  });

  const originStamps: PassportStamp[] = [
    benbangStamp,
    chuanyuStamp,
    ramenStamp,
    midnightStamp,
    ...extraOriginStamps,
  ];

  // --- 3. 常去的小店 (uses F3 buildShopIndex: non-homemade, branch-level, same-day deduplicated!) ---
  const shops = buildShopIndex(effective, []).allShops;

  // For each shop, compute distinct sorted visit dates + first entry on each visit date
  const shopVisitMeta = shops.map((shop) => {
    const sortedChrono = [...shop.entries].sort(compareEntriesChronological);
    const dayFirstEntry = new Map<string, NoodleEntry>();
    for (const e of sortedChrono) {
      if (!dayFirstEntry.has(e.eatenAt)) dayFirstEntry.set(e.eatenAt, e);
    }
    const visitDayEntries = Array.from(dayFirstEntry.values());
    return {
      shop,
      visitDayCount: visitDayEntries.length,
      visitDayEntries,
      allEntryIds: shop.entries.map((e) => e.id),
    };
  });

  const bestShopForDays = [...shopVisitMeta].sort((a, b) => {
    if (b.visitDayCount !== a.visitDayCount) return b.visitDayCount - a.visitDayCount;
    return b.shop.totalBowls - a.shop.totalBowls;
  })[0];

  const shopStamps: PassportStamp[] = [];

  // Milestone: 老地方 (10 distinct visit days at a single branch — same-day multi-bowls = 1 day!)
  const oldHauntWinner = shopVisitMeta
    .filter((m) => m.visitDayCount >= 10)
    .sort((a, b) => a.visitDayEntries[9].eatenAt.localeCompare(b.visitDayEntries[9].eatenAt))[0];

  shopStamps.push({
    id: 'milestone-old-haunt',
    group: 'shops',
    title: '老地方',
    subtitle: '十日重逢',
    description: oldHauntWinner
      ? `你在「${oldHauntWinner.shop.shopName}」累计留下 ${oldHauntWinner.visitDayCount} 个不同到店日。`
      : '在同一家分店累计留下 10 个不同到店日，成为老板一眼认出的熟客。',
    ruleHint: '按 F3 门店与到店日口径去重：同日多碗只推进 1 天，自煮不计入',
    unlocked: Boolean(oldHauntWinner),
    current: oldHauntWinner ? oldHauntWinner.visitDayCount : bestShopForDays?.visitDayCount ?? 0,
    target: 10,
    unit: '天',
    progressText: oldHauntWinner
      ? `${oldHauntWinner.shop.shopName} · ${oldHauntWinner.visitDayCount} 天`
      : `${bestShopForDays?.visitDayCount ?? 0} / 10 天`,
    firstAchievedDate: oldHauntWinner?.visitDayEntries[9]?.eatenAt,
    firstEntryId: oldHauntWinner?.visitDayEntries[9]?.id,
    evidenceEntryIds: oldHauntWinner?.allEntryIds ?? bestShopForDays?.allEntryIds ?? [],
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#C65B32',
    rotate: -2.8,
  });

  // Milestone: 熟门熟路 (3 distinct visit days at a single branch)
  const familiarWinner = shopVisitMeta
    .filter((m) => m.visitDayCount >= 3)
    .sort((a, b) => a.visitDayEntries[2].eatenAt.localeCompare(b.visitDayEntries[2].eatenAt))[0];

  shopStamps.push({
    id: 'milestone-familiar-spot',
    group: 'shops',
    title: '熟门熟路',
    subtitle: '三顾好馆',
    description: familiarWinner
      ? `你在「${familiarWinner.shop.shopName}」已打卡 ${familiarWinner.visitDayCount} 个到店日。`
      : '在同一家分店累计留下 3 个不同到店日。',
    ruleHint: '同一分店不同日期到店计 1 天，同日多碗不重复推进',
    unlocked: Boolean(familiarWinner),
    current: familiarWinner ? familiarWinner.visitDayCount : bestShopForDays?.visitDayCount ?? 0,
    target: 3,
    unit: '天',
    progressText: familiarWinner
      ? `${familiarWinner.shop.shopName} · ${familiarWinner.visitDayCount} 天`
      : `${bestShopForDays?.visitDayCount ?? 0} / 3 天`,
    firstAchievedDate: familiarWinner?.visitDayEntries[2]?.eatenAt,
    firstEntryId: familiarWinner?.visitDayEntries[2]?.id,
    evidenceEntryIds: familiarWinner?.allEntryIds ?? bestShopForDays?.allEntryIds ?? [],
    ruleVersion: PASSPORT_RULE_VERSION,
    color: '#4E7552',
    rotate: 2.1,
  });

  // Individual shop rubber stamps for revisited branches (>= 2 distinct visit days)
  const revisitedBranches = shopVisitMeta
    .filter((m) => m.visitDayCount >= 2)
    .sort((a, b) => b.visitDayCount - a.visitDayCount || b.shop.totalBowls - a.shop.totalBowls)
    .slice(0, 12);

  for (const m of revisitedBranches) {
    const color = STAMP_COLORS[hashIndex(m.shop.shopKey, STAMP_COLORS.length)];
    const rotate = (hashIndex(m.shop.shopKey, 7) - 3) * 1.2;
    shopStamps.push({
      id: `shop-${m.shop.shopKey}`,
      group: 'shops',
      title: m.shop.shopName.slice(0, 12),
      subtitle: `${m.visitDayCount} 天 · ${m.shop.totalBowls} 碗`,
      description: `在 ${m.shop.shopName} 累计到店 ${m.visitDayCount} 天、记下 ${m.shop.totalBowls} 碗。`,
      ruleHint: '同一分店满 2 个不同到店日解锁小店专属回访章',
      unlocked: true,
      current: m.visitDayCount,
      target: 2,
      unit: '天',
      progressText: `${m.visitDayCount} 个到店日`,
      firstAchievedDate: m.visitDayEntries[1]?.eatenAt,
      firstEntryId: m.visitDayEntries[1]?.id,
      evidenceEntryIds: m.allEntryIds,
      ruleVersion: PASSPORT_RULE_VERSION,
      color,
      rotate,
    });
  }

  const allStamps = [...cityStamps, ...originStamps, ...shopStamps];
  const unlockedCount = allStamps.filter((s) => s.unlocked).length;

  return {
    ruleVersion: PASSPORT_RULE_VERSION,
    totalEffectiveBowls: effective.length,
    unlockedCount,
    totalStampCount: allStamps.length,
    cities,
    cityStamps,
    originStamps,
    shopStamps,
    allStamps,
    missingCityEntryIds,
    missingOriginEntryIds,
    nightWithoutTimeEntryIds,
  };
}

/**
 * AC24: Returns ONLY unlocked stamps that have NOT been celebrated previously.
 * Ensures deleting and later restoring an entry recalculates the stamp cleanly
 * WITHOUT replaying the celebration animation!
 */
export function findNewlyUnlockedStampsToCelebrate(
  stamps: PassportStamp[],
  celebratedStampIds: string[]
): PassportStamp[] {
  const seen = new Set(celebratedStampIds);
  return stamps.filter((s) => s.unlocked && !seen.has(s.id));
}

/**
 * AC24 Privacy-first Passport Share Payload:
 * Strictly outputs ONLY user-selected stamps and cities.
 * NEVER includes shop addresses, GPS coordinates, routes, prices, or private notes.
 */
export function buildPassportPosterPayload(options: {
  passport: ComputedNoodlePassport;
  selectedStampIds: string[];
  selectedCities: string[];
  title?: string;
  generatedDate?: string;
}): PassportPosterPayload {
  const { passport, selectedStampIds, selectedCities, title, generatedDate } = options;
  const stampSet = new Set(selectedStampIds);
  const citySet = new Set(selectedCities);

  const chosenStamps = passport.allStamps
    .filter((s) => s.unlocked && stampSet.has(s.id))
    .slice(0, 9)
    .map((s) => ({
      id: s.id,
      title: s.title,
      subtitle: s.subtitle,
      firstAchievedDate: s.firstAchievedDate,
      color: s.color,
      rotate: s.rotate,
    }));

  const chosenCities = passport.cities
    .map((c) => c.city)
    .filter((c) => citySet.has(c))
    .slice(0, 12);

  const today =
    generatedDate ??
    (() => {
      const d = new Date();
      return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    })();

  return {
    title: (title || '').trim().slice(0, 24) || '我的城市吃面护照',
    subtitle: `已收录 ${chosenCities.length} 座城市 · ${chosenStamps.length} 枚精选印章`,
    generatedDate: today,
    selectedCities: chosenCities,
    selectedStamps: chosenStamps,
    ruleVersion: passport.ruleVersion,
  };
}
