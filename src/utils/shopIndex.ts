import type {
  FootprintPinStatus,
  FootprintStatusFilter,
  MapViewportBounds,
  NoodleEntry,
  RevisitChoice,
  RoutePoint,
  ShopAggregate,
  ShopDishSummary,
  ShopPrefRecord,
  WishItem,
} from '../types/noodle';

export const GENERIC_WISH_DISH_PLACEHOLDERS = new Set([
  '',
  '进店随缘点一碗',
  '到店尝尝招牌面',
  '招牌面',
  '待定',
]);

export const PORTION_SIZE_PRESETS = ['小份', '普通份', '大份'] as const;

export const WISH_INFO_STALE_MS = 30 * 24 * 60 * 60 * 1000;

export function isGenericWishDish(name?: string | null): boolean {
  return GENERIC_WISH_DISH_PLACEHOLDERS.has((name ?? '').trim());
}

export function normalizeText(text?: string | null): string {
  return (text ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[（）()·•・\-—_]/g, '');
}

export function extractCityLabel(city?: string | null, address?: string | null): string {
  const rawCity = (city ?? '').trim();
  if (rawCity) {
    return rawCity.replace(/市$/, '');
  }
  const addr = (address ?? '').trim();
  if (!addr) return '';
  const match = addr.match(
    /^(?:中国)?(?:[\u4e00-\u9fa5]{2,4}省)?([\u4e00-\u9fa5]{2,5}市|北京|上海|天津|重庆|香港|澳门)/
  );
  if (match?.[1]) {
    return match[1].replace(/市$/, '');
  }
  return '';
}

export function hasValidCoords(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Deterministic personal shop key (§03.3 & AC15):
 * - Homemade entries return null (never placed on map or shop archive).
 * - Confirmed poiId always wins so same-name branches (e.g. 河西店 vs 河东店) stay separate.
 * - Custom manual merge/split key overrides fallback when present.
 */
export function resolveEntryShopKey(entry: NoodleEntry): string | null {
  if (entry.isHomemade) return null;
  if (entry.customShopKey?.trim()) return entry.customShopKey.trim();
  if (entry.poiId?.trim()) return `poi:${entry.poiId.trim()}`;
  const name = normalizeText(entry.shopName);
  // v3.6 §6.1: Untagged shop (blank or placeholder) is NOT turned into a fake branch!
  if (!name || name === '未标记门店' || name === '街头偶遇的面馆') return null;
  const city = extractCityLabel(entry.shopCity, entry.shopAddress);
  const addr = normalizeText(entry.shopAddress);
  return `manual:${city}::${name}::${addr}`;
}

export function resolveWishShopKey(wish: WishItem): string {
  if (wish.poiId?.trim()) return `poi:${wish.poiId.trim()}`;
  const city = extractCityLabel(wish.city, wish.address);
  const name = normalizeText(wish.shopName);
  const addr = normalizeText(wish.address);
  return `manual:${city}::${name}::${addr}`;
}

export function compareEntriesLatestFirst(a: NoodleEntry, b: NoodleEntry): number {
  if (b.eatenAt !== a.eatenAt) return b.eatenAt.localeCompare(a.eatenAt);
  const ta = a.eatenTime ?? '';
  const tb = b.eatenTime ?? '';
  if (tb !== ta) return tb.localeCompare(ta);
  return b.createdAt - a.createdAt;
}

export function compareEntriesChronological(a: NoodleEntry, b: NoodleEntry): number {
  return -compareEntriesLatestFirst(a, b);
}

export function toYearMonth(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function calcDistanceMeters(a: RoutePoint, b: RoutePoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

export function isPointInBounds(point: RoutePoint, bounds: MapViewportBounds): boolean {
  return (
    point.lat <= bounds.north &&
    point.lat >= bounds.south &&
    point.lng <= bounds.east &&
    point.lng >= bounds.west
  );
}

export function isWishInfoStale(wish: WishItem, now = Date.now()): boolean {
  if (wish.refCost === undefined && !wish.refOpenTime) return true;
  if (!wish.infoUpdatedAt) return true;
  return now - wish.infoUpdatedAt > WISH_INFO_STALE_MS;
}

export function getWishCompletionType(wish: WishItem): 'pending' | 'manual' | 'checkin' {
  if (wish.completionType) return wish.completionType;
  if (!wish.visited) return 'pending';
  return wish.linkedEntryId ? 'checkin' : 'manual';
}

export function isWishPending(wish: WishItem): boolean {
  return getWishCompletionType(wish) === 'pending' && !wish.visited;
}

export interface DuplicateWishCheckResult {
  kind: 'none' | 'exact_duplicate' | 'same_shop_new_dish';
  existingWish?: WishItem;
  sameShopWishes: WishItem[];
}

/**
 * F2 duplicate rule:
 * - Same shop + same non-empty dish -> exact_duplicate (warn & offer view/append memo)
 * - Same shop + different dish -> same_shop_new_dish (allow creating independent wish grouped under same shop)
 */
export function checkDuplicateWish(
  wishes: WishItem[],
  candidate: {
    poiId?: string;
    shopName: string;
    recommendedNoodle?: string;
    excludeWishId?: string;
  }
): DuplicateWishCheckResult {
  const activePending = wishes.filter(
    (w) =>
      !w.isSample &&
      !w.deletedAt &&
      !w.trashedAt &&
      isWishPending(w) &&
      w.id !== candidate.excludeWishId
  );

  const candPoi = candidate.poiId?.trim();
  const candShopNorm = normalizeText(candidate.shopName);
  if (!candShopNorm) return { kind: 'none', sameShopWishes: [] };

  const sameShopWishes = activePending.filter((w) => {
    if (candPoi && w.poiId?.trim()) {
      return w.poiId.trim() === candPoi;
    }
    if (!candPoi && !w.poiId?.trim()) {
      return normalizeText(w.shopName) === candShopNorm;
    }
    // One has poiId and one doesn't: match only on exact normalized shopName
    return normalizeText(w.shopName) === candShopNorm;
  });

  if (sameShopWishes.length === 0) {
    return { kind: 'none', sameShopWishes: [] };
  }

  const candDish = isGenericWishDish(candidate.recommendedNoodle)
    ? ''
    : normalizeText(candidate.recommendedNoodle);

  const exact = sameShopWishes.find((w) => {
    const wDish = isGenericWishDish(w.recommendedNoodle)
      ? ''
      : normalizeText(w.recommendedNoodle);
    return candDish === wDish;
  });

  if (exact) {
    return { kind: 'exact_duplicate', existingWish: exact, sameShopWishes };
  }

  return { kind: 'same_shop_new_dish', sameShopWishes };
}

/**
 * F2 check-in wish matcher:
 * Finds pending wishes belonging to the shop being checked in.
 * Returns exact POI/shop matches first, and name-only candidates needing confirmation separately.
 */
export function findPendingWishesForShop(
  wishes: WishItem[],
  shop: { poiId?: string; shopName?: string }
): { exactMatches: WishItem[]; nameOnlyMatches: WishItem[] } {
  const activePending = wishes.filter(
    (w) => !w.isSample && !w.deletedAt && !w.trashedAt && isWishPending(w)
  );
  const targetPoi = shop.poiId?.trim();
  const targetName = normalizeText(shop.shopName);
  if (!targetPoi && !targetName) return { exactMatches: [], nameOnlyMatches: [] };

  const exactMatches: WishItem[] = [];
  const nameOnlyMatches: WishItem[] = [];

  for (const w of activePending) {
    const wPoi = w.poiId?.trim();
    if (targetPoi && wPoi) {
      if (wPoi === targetPoi) exactMatches.push(w);
      continue;
    }
    if (targetName && normalizeText(w.shopName) === targetName) {
      if (!targetPoi && !wPoi) exactMatches.push(w);
      else nameOnlyMatches.push(w);
    }
  }

  return { exactMatches, nameOnlyMatches };
}

function buildDishGroups(
  entries: NoodleEntry[],
  dishAliases: Record<string, string>
): ShopDishSummary[] {
  const byCanonical = new Map<string, { aliases: Set<string>; items: NoodleEntry[] }>();

  for (const e of entries) {
    const rawName = e.noodleName.trim() || '未命名面食';
    const canonical = (dishAliases[rawName] || rawName).trim();
    let bucket = byCanonical.get(canonical);
    if (!bucket) {
      bucket = { aliases: new Set<string>(), items: [] };
      byCanonical.set(canonical, bucket);
    }
    if (rawName !== canonical) {
      bucket.aliases.add(rawName);
    }
    bucket.items.push(e);
  }

  const summaries: ShopDishSummary[] = [];
  for (const [canonicalName, bucket] of byCanonical.entries()) {
    const sortedLatest = [...bucket.items].sort(compareEntriesLatestFirst);
    const sortedChrono = [...bucket.items].sort(compareEntriesChronological);
    const avgScore = Number(
      (
        sortedLatest.reduce((acc, item) => acc + item.overallScore, 0) / sortedLatest.length
      ).toFixed(1)
    );
    const latestWithPrice = sortedLatest.find((item) => typeof item.price === 'number');
    const historicalPrices = sortedChrono
      .filter((item) => typeof item.price === 'number')
      .map((item) => ({
        eatenAt: item.eatenAt,
        price: item.price!,
        portionSize: item.portionSize?.trim() || undefined,
      }));

    // F3 strict rule: price delta ONLY compares same shop + same dish + same confirmed portionSize
    const bySpec = new Map<string, NoodleEntry[]>();
    for (const item of sortedChrono) {
      const spec = item.portionSize?.trim();
      if (!spec || typeof item.price !== 'number') continue;
      const list = bySpec.get(spec) ?? [];
      list.push(item);
      bySpec.set(spec, list);
    }

    let priceTrend: ShopDishSummary['priceTrend'];
    let bestLatestTs = -1;
    for (const [spec, list] of bySpec.entries()) {
      if (list.length < 2) continue;
      const first = list[0];
      const latest = list[list.length - 1];
      if (latest.createdAt >= bestLatestTs) {
        bestLatestTs = latest.createdAt;
        priceTrend = {
          portionSize: spec,
          firstPrice: first.price!,
          latestPrice: latest.price!,
          delta: Number((latest.price! - first.price!).toFixed(2)),
          firstDate: first.eatenAt,
          latestDate: latest.eatenAt,
        };
      }
    }

    summaries.push({
      canonicalName,
      aliases: Array.from(bucket.aliases),
      count: sortedLatest.length,
      avgScore,
      latestPrice: latestWithPrice?.price,
      latestEatenAt: sortedLatest[0].eatenAt,
      entries: sortedLatest,
      priceTrend,
      historicalPrices,
    });
  }

  return summaries.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return b.latestEatenAt.localeCompare(a.latestEatenAt);
  });
}

export interface ShopIndexOptions {
  month?: string; // 'YYYY-MM'
  city?: string; // normalized city label (e.g. '上海')
  statusFilter?: FootprintStatusFilter;
  bounds?: MapViewportBounds | null;
}

export interface ShopIndexResult {
  /** All valid shops (ignoring month/city/status/bounds) for cumulative stats & F3 lookup */
  allShops: ShopAggregate[];
  /** Lookup map by shopKey */
  byKey: Map<string, ShopAggregate>;
  /** Shops matching month + city + statusFilter (both located & unlocated) */
  filteredShops: ShopAggregate[];
  /** Located shops matching month + city + statusFilter */
  locatedFilteredShops: ShopAggregate[];
  /** Located shops within active map viewport bounds (or all locatedFilteredShops if bounds unset) */
  viewportShops: ShopAggregate[];
  /** Unlocated real non-homemade entries needing location backfill (excluded from viewport count!) */
  pendingLocationEntries: NoodleEntry[];
  /** Unlocated pending wishes needing location backfill */
  pendingLocationWishes: WishItem[];
  /** Available normalized city labels across all records */
  availableCities: string[];
  /** Available YYYY-MM months across all records (newest first) */
  availableMonths: string[];
}

export function matchesFootprintFilter(
  shop: ShopAggregate,
  filter: FootprintStatusFilter
): boolean {
  switch (filter) {
    case 'all':
      return shop.entries.length > 0 || shop.pendingWishes.length > 0;
    case 'wish':
      return shop.pendingWishes.length > 0;
    case 'visited':
      return shop.entries.length > 0;
    case 'must':
      return shop.pinStatus === 'must';
    case 'blacklist':
      return shop.pinStatus === 'blacklist';
    case 'fiveStar':
      return shop.hasFiveStar;
  }
}

function buildAggregatesFromRecords(
  entries: NoodleEntry[],
  wishes: WishItem[],
  shopPrefsByKey: Map<string, ShopPrefRecord>
): ShopAggregate[] {
  const map = new Map<
    string,
    {
      poiId?: string;
      shopName: string;
      city?: string;
      area?: string;
      address?: string;
      tel?: string;
      lat?: number;
      lng?: number;
      entries: NoodleEntry[];
      pendingWishes: WishItem[];
      completedWishes: WishItem[];
    }
  >();

  for (const e of entries) {
    const key = resolveEntryShopKey(e);
    if (!key) continue;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        poiId: e.poiId,
        shopName: e.shopName.trim(),
        city: extractCityLabel(e.shopCity, e.shopAddress) || undefined,
        address: e.shopAddress,
        lat: hasValidCoords(e.shopLat, e.shopLng) ? e.shopLat : undefined,
        lng: hasValidCoords(e.shopLat, e.shopLng) ? e.shopLng : undefined,
        entries: [],
        pendingWishes: [],
        completedWishes: [],
      };
      map.set(key, bucket);
    }
    bucket.entries.push(e);
    if (!bucket.poiId && e.poiId) bucket.poiId = e.poiId;
    if (!bucket.address && e.shopAddress) bucket.address = e.shopAddress;
    if (!bucket.city) {
      const c = extractCityLabel(e.shopCity, e.shopAddress);
      if (c) bucket.city = c;
    }
    if (!hasValidCoords(bucket.lat, bucket.lng) && hasValidCoords(e.shopLat, e.shopLng)) {
      bucket.lat = e.shopLat;
      bucket.lng = e.shopLng;
    }
  }

  for (const w of wishes) {
    const key = resolveWishShopKey(w);
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        poiId: w.poiId,
        shopName: w.shopName.trim(),
        city: extractCityLabel(w.city, w.address) || undefined,
        area: w.area,
        address: w.address,
        tel: w.tel,
        lat: hasValidCoords(w.lat, w.lng) ? w.lat : undefined,
        lng: hasValidCoords(w.lat, w.lng) ? w.lng : undefined,
        entries: [],
        pendingWishes: [],
        completedWishes: [],
      };
      map.set(key, bucket);
    }
    if (isWishPending(w)) {
      bucket.pendingWishes.push(w);
    } else {
      bucket.completedWishes.push(w);
    }
    if (!bucket.poiId && w.poiId) bucket.poiId = w.poiId;
    if (!bucket.address && w.address) bucket.address = w.address;
    if (!bucket.area && w.area) bucket.area = w.area;
    if (!bucket.tel && w.tel) bucket.tel = w.tel;
    if (!bucket.city) {
      const c = extractCityLabel(w.city, w.address);
      if (c) bucket.city = c;
    }
    if (!hasValidCoords(bucket.lat, bucket.lng) && hasValidCoords(w.lat, w.lng)) {
      bucket.lat = w.lat;
      bucket.lng = w.lng;
    }
  }

  const out: ShopAggregate[] = [];
  for (const [shopKey, bucket] of map.entries()) {
    // Only emit shops that have at least one active entry OR one pending wish
    if (bucket.entries.length === 0 && bucket.pendingWishes.length === 0) {
      continue;
    }

    const sortedLatest = [...bucket.entries].sort(compareEntriesLatestFirst);
    const sortedChrono = [...bucket.entries].sort(compareEntriesChronological);
    const pendingWishes = [...bucket.pendingWishes].sort((a, b) => b.createdAt - a.createdAt);
    const completedWishes = [...bucket.completedWishes].sort((a, b) => b.updatedAt - a.updatedAt);

    const uniqueDates = new Set(sortedLatest.map((e) => e.eatenAt));
    const totalBowls = sortedLatest.length;
    const visitDays = uniqueDates.size;
    const avgScore =
      totalBowls > 0
        ? Number(
            (sortedLatest.reduce((sum, e) => sum + e.overallScore, 0) / totalBowls).toFixed(1)
          )
        : null;

    const latestEntry = sortedLatest[0];
    const latestRevisit: RevisitChoice | undefined = latestEntry?.revisit;
    const hasFiveStar = sortedLatest.some((e) => e.overallScore >= 5);

    // F1 visual priority rules
    let pinStatus: FootprintPinStatus;
    if (totalBowls === 0) {
      pinStatus = 'wish';
    } else if (latestRevisit === 'no') {
      pinStatus = 'blacklist';
    } else if (latestRevisit === 'must') {
      pinStatus = 'must';
    } else {
      pinStatus = 'visited';
    }

    const showWishBadge = totalBowls > 0 && pendingWishes.length > 0;
    const showFiveStarCrownOnMap = hasFiveStar && pinStatus !== 'blacklist';

    const pref = shopPrefsByKey.get(shopKey);
    const dismissed = new Set(pref?.dismissedReminderEntryIds ?? []);
    const activeReminders = sortedLatest
      .filter((e) => Boolean(e.nextOrderReminder?.trim()) && !dismissed.has(e.id))
      .map((e) => ({
        entryId: e.id,
        text: e.nextOrderReminder!.trim(),
        scope: (e.reminderScope ?? 'dish') as 'shop' | 'dish',
        dishName: e.noodleName,
        eatenAt: e.eatenAt,
      }));

    const dishGroups = buildDishGroups(sortedLatest, pref?.dishAliases ?? {});
    const scoreTrend = sortedChrono.map((e) => ({
      entryId: e.id,
      eatenAt: e.eatenAt,
      noodleName: e.noodleName,
      score: e.overallScore,
      price: e.price,
      portionSize: e.portionSize,
    }));

    out.push({
      shopKey,
      poiId: bucket.poiId,
      shopName: latestEntry?.shopName.trim() || bucket.shopName,
      city: bucket.city,
      area: bucket.area,
      address: bucket.address,
      tel: bucket.tel,
      lat: bucket.lat,
      lng: bucket.lng,
      hasLocation: hasValidCoords(bucket.lat, bucket.lng),
      entries: sortedLatest,
      pendingWishes,
      completedWishes,
      visitDays,
      totalBowls,
      firstVisitDate: sortedChrono[0]?.eatenAt,
      latestVisitDate: latestEntry?.eatenAt,
      avgScore,
      latestEntry,
      latestRevisit,
      hasFiveStar,
      pinStatus,
      showWishBadge,
      showFiveStarCrownOnMap,
      activeReminders,
      dishGroups,
      scoreTrend,
    });
  }

  return out.sort((a, b) => {
    const aDate = a.latestVisitDate ?? (a.pendingWishes[0] ? new Date(a.pendingWishes[0].createdAt).toISOString().slice(0, 10) : '');
    const bDate = b.latestVisitDate ?? (b.pendingWishes[0] ? new Date(b.pendingWishes[0].createdAt).toISOString().slice(0, 10) : '');
    if (bDate !== aDate) return bDate.localeCompare(aDate);
    return b.totalBowls - a.totalBowls;
  });
}

export function buildShopIndex(
  entries: NoodleEntry[],
  wishes: WishItem[],
  shopPrefs: ShopPrefRecord[] = [],
  options: ShopIndexOptions = {}
): ShopIndexResult {
  const validEntries = entries.filter(
    (e) => !e.isSample && !e.deletedAt && !e.trashedAt && !e.isHomemade
  );
  const validWishes = wishes.filter((w) => !w.isSample && !w.deletedAt && !w.trashedAt);

  const prefMap = new Map<string, ShopPrefRecord>();
  for (const p of shopPrefs) {
    prefMap.set(p.shopKey, p);
  }

  const allShops = buildAggregatesFromRecords(validEntries, validWishes, prefMap);
  const byKey = new Map<string, ShopAggregate>(allShops.map((s) => [s.shopKey, s]));

  // Available cities & months across cumulative data
  const citySet = new Set<string>();
  const monthSet = new Set<string>();
  for (const s of allShops) {
    if (s.city) citySet.add(s.city);
  }
  for (const e of validEntries) {
    if (e.eatenAt && e.eatenAt.length >= 7) monthSet.add(e.eatenAt.slice(0, 7));
  }
  for (const w of validWishes) {
    if (isWishPending(w)) monthSet.add(toYearMonth(w.createdAt));
  }

  // Month scoping per F1 spec: visits filtered by eatenAt, pending wishes by createdAt
  const scopedEntries = options.month
    ? validEntries.filter((e) => e.eatenAt.startsWith(options.month!))
    : validEntries;
  const scopedWishes = options.month
    ? validWishes.filter((w) => !isWishPending(w) || toYearMonth(w.createdAt) === options.month)
    : validWishes;

  const monthScopedShops = options.month
    ? buildAggregatesFromRecords(scopedEntries, scopedWishes, prefMap)
    : allShops;

  const statusFilter = options.statusFilter ?? 'all';
  const targetCity = options.city ? options.city.replace(/市$/, '').trim() : '';

  const filteredShops = monthScopedShops.filter((s) => {
    if (targetCity && s.city !== targetCity) return false;
    return matchesFootprintFilter(s, statusFilter);
  });

  const locatedFilteredShops = filteredShops.filter((s) => s.hasLocation);
  const viewportShops = options.bounds
    ? locatedFilteredShops.filter((s) =>
        isPointInBounds({ lat: s.lat!, lng: s.lng! }, options.bounds!)
      )
    : locatedFilteredShops;

  // Separate unlocated entries & pending wishes (never counted as viewport shops!)
  const pendingLocationEntries = validEntries.filter(
    (e) => !hasValidCoords(e.shopLat, e.shopLng)
  );
  const pendingLocationWishes = validWishes.filter(
    (w) => isWishPending(w) && !hasValidCoords(w.lat, w.lng)
  );

  return {
    allShops,
    byKey,
    filteredShops,
    locatedFilteredShops,
    viewportShops,
    pendingLocationEntries,
    pendingLocationWishes,
    availableCities: Array.from(citySet).sort((a, b) => a.localeCompare(b, 'zh-CN')),
    availableMonths: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
  };
}

/**
 * F3 Frequent Shops ranking: sorted by visitDays DESC, tie-broken by latestVisitDate DESC.
 */
export function getFrequentShops(allShops: ShopAggregate[]): ShopAggregate[] {
  return allShops
    .filter((s) => s.totalBowls > 0)
    .sort((a, b) => {
      if (b.visitDays !== a.visitDays) return b.visitDays - a.visitDays;
      const aDate = a.latestVisitDate ?? '';
      const bDate = b.latestVisitDate ?? '';
      if (bDate !== aDate) return bDate.localeCompare(aDate);
      return b.totalBowls - a.totalBowls;
    });
}

/**
 * F2 Nearby Pending Wish summary within active search radius.
 * Groups by unique located shop so multiple wishes at one shop count as 1 shop.
 */
export function findNearbyPendingWishShops(
  wishes: WishItem[],
  center: RoutePoint | null,
  radiusMeters: number
): { shopCount: number; wishCount: number; shops: Array<{ shopKey: string; shopName: string; distance: number; wishes: WishItem[] }> } {
  if (!center) return { shopCount: 0, wishCount: 0, shops: [] };
  const grouped = new Map<string, { shopKey: string; shopName: string; distance: number; wishes: WishItem[] }>();
  let wishCount = 0;

  for (const w of wishes) {
    if (w.isSample || w.deletedAt || w.trashedAt || !isWishPending(w)) continue;
    if (!hasValidCoords(w.lat, w.lng)) continue;
    const dist = calcDistanceMeters(center, { lat: w.lat!, lng: w.lng! });
    if (dist > radiusMeters) continue;

    wishCount += 1;
    const key = resolveWishShopKey(w);
    let item = grouped.get(key);
    if (!item) {
      item = { shopKey: key, shopName: w.shopName, distance: dist, wishes: [] };
      grouped.set(key, item);
    }
    item.wishes.push(w);
    if (dist < item.distance) item.distance = dist;
  }

  const shops = Array.from(grouped.values()).sort((a, b) => a.distance - b.distance);
  return { shopCount: shops.length, wishCount, shops };
}

/**
 * F3 "照上次点" prefill builder (AC17):
 * Copies ONLY shop identity, noodleName, category, confirmed POI/address/coords/city & portionSize,
 * sets eatenAt = today, and supplies previous price/note/score as read-only reference hint.
 * Photos, overallScore, subScores, revisit, stamp, tags & note are NEVER copied as pre-filled answers.
 */
export function buildRepeatOrderPrefill(entry: NoodleEntry): {
  shopName: string;
  noodleName: string;
  category: NoodleEntry['category'];
  poiId?: string;
  shopAddress?: string;
  shopLat?: number;
  shopLng?: number;
  shopCity?: string;
  portionSize?: string;
  repeatHint: {
    previousPrice?: number;
    previousScore: number;
    previousNote?: string;
    previousDate: string;
    previousPortionSize?: string;
  };
} {
  return {
    shopName: entry.shopName,
    noodleName: entry.noodleName,
    category: entry.category,
    poiId: entry.isHomemade ? undefined : entry.poiId,
    shopAddress: entry.isHomemade ? undefined : entry.shopAddress,
    shopLat: entry.isHomemade ? undefined : entry.shopLat,
    shopLng: entry.isHomemade ? undefined : entry.shopLng,
    shopCity: entry.isHomemade ? undefined : entry.shopCity,
    portionSize: entry.portionSize,
    repeatHint: {
      previousPrice: entry.price,
      previousScore: entry.overallScore,
      previousNote: entry.note.trim() ? entry.note.trim().slice(0, 80) : undefined,
      previousDate: entry.eatenAt,
      previousPortionSize: entry.portionSize,
    },
  };
}
