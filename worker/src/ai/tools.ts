import {
  aggregatePlaceStatsFromD1,
  matchAmapPoi,
  matchBaiduPoi,
  queryAmapNearby,
  queryBaiduNearby,
  queryPlaceRoute,
  queryTencentNearby,
  type AmapV5Poi,
  type BaiduV3Poi,
  type PlaceStatsAggregation,
  type TencentPoiItem,
} from '../places';
import {
  evaluateCandidateConstraints,
  type AiConstraint,
} from './constraints';
import type { WorkerBindings } from '../types';
import type {
  AiCandidateShop,
  AiOpenStatus,
  AiSearchPlan,
  AiTasteSummaryInput,
  AiWeatherContext,
  HydratedNearbyPlace,
  ResolvedTasteProfile,
} from './types';

export function normalizeNameForMatch(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s·•\-_,.，。!！?？'"“”‘’/\\|]+/g, '')
    .trim();
}

function getCurrentChinaMinutes(localTime?: string): number {
  if (localTime) {
    const hm = localTime.match(/(\d{1,2}):(\d{2})/);
    if (hm) {
      const h = Number(hm[1]);
      const m = Number(hm[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
    }
    const parsed = new Date(localTime);
    if (!Number.isNaN(parsed.getTime())) {
      const bj = new Date(parsed.getTime() + 8 * 3600_000);
      return bj.getUTCHours() * 60 + bj.getUTCMinutes();
    }
  }
  const bjNow = new Date(Date.now() + 8 * 3600_000);
  return bjNow.getUTCHours() * 60 + bjNow.getUTCMinutes();
}

export function getTimeContextLabel(localTime?: string): string {
  const mins = getCurrentChinaMinutes(localTime);
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  let period = '日常时段';
  if (mins >= 330 && mins < 630) period = '早餐时段';
  else if (mins >= 630 && mins < 870) period = '午餐时段';
  else if (mins >= 870 && mins < 1020) period = '下午茶时段';
  else if (mins >= 1020 && mins < 1260) period = '晚餐时段';
  else period = '深夜食堂时段';
  return `${hh}:${mm}（${period}）`;
}

export function parseOpenStatus(openTimeStr?: string, localTime?: string): AiOpenStatus {
  if (!openTimeStr) return 'unknown';
  const raw = openTimeStr.trim();
  if (!raw) return 'unknown';
  if (raw.includes('24小时') || raw.includes('全天')) return 'open';

  const rangeRegex = /(\d{1,2}):(\d{2})\s*[-~至–—]\s*(\d{1,2}):(\d{2})/g;
  const ranges: Array<[number, number]> = [];
  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(raw)) !== null) {
    const s = Number(match[1]) * 60 + Number(match[2]);
    const e = Number(match[3]) * 60 + Number(match[4]);
    if (Number.isFinite(s) && Number.isFinite(e)) {
      ranges.push([s, e]);
    }
  }
  if (ranges.length === 0) return 'unknown';

  const now = getCurrentChinaMinutes(localTime);
  for (const [start, end] of ranges) {
    if (end > start) {
      if (now >= start && now <= end) {
        return end - now <= 35 ? 'closing_soon' : 'open';
      }
    } else {
      // Crosses midnight, e.g. 11:00-02:30
      const adjustedEnd = end + 1440;
      const adjustedNow = now < start ? now + 1440 : now;
      if (adjustedNow >= start && adjustedNow <= adjustedEnd) {
        return adjustedEnd - adjustedNow <= 35 ? 'closing_soon' : 'open';
      }
    }
  }
  return 'closed';
}

/**
 * Tool 0: get_live_weather (Amap free weatherInfo API, 30-min edge cache, 900ms hard cap)
 */
export async function toolGetLiveWeather(
  amapKey: string | undefined,
  district?: string,
  city?: string
): Promise<AiWeatherContext | null> {
  if (!amapKey) return null;
  const target = (district || city || '').trim();
  if (!target) return null;

  const cacheUrl = `https://men-note-cache.local/amap-weather?city=${encodeURIComponent(target)}`;
  const url = `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(amapKey)}&city=${encodeURIComponent(target)}&extensions=base`;

  const parseLive = (data: {
    status?: string;
    lives?: Array<{ city?: string; weather?: string; temperature?: string; humidity?: string }>;
  }): AiWeatherContext | null => {
    const live = data?.status === '1' ? data.lives?.[0] : undefined;
    if (!live || !live.weather || !live.temperature) return null;
    const temp = Number(live.temperature);
    if (!Number.isFinite(temp)) return null;
    const feel =
      temp <= 10 ? '偏冷适合热汤面' : temp <= 18 ? '微凉适合暖胃面' : temp >= 28 ? '偏热适合清爽拌面/冷面' : '气温舒适';
    return {
      city: live.city || target,
      weather: live.weather,
      temperature: Math.round(temp),
      humidity: live.humidity,
      summary: `${live.city || target} ${live.weather} ${Math.round(temp)}°C（${feel}）`,
    };
  };

  try {
    const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
    if (cache) {
      const hit = await cache.match(cacheUrl).catch(() => undefined);
      if (hit) {
        return parseLive((await hit.json()) as Parameters<typeof parseLive>[0]);
      }
    }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutP = new Promise<never>((_, rej) => {
      timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {}
        rej(new Error('WEATHER_TIMEOUT'));
      }, 900);
    });
    const fetchP = (async () => {
      const res = await fetch(url, { signal: controller.signal });
      const json = (await res.json()) as Parameters<typeof parseLive>[0];
      if (res.ok && json?.status === '1' && cache) {
        cache
          .put(
            cacheUrl,
            new Response(JSON.stringify(json), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' },
            })
          )
          .catch(() => undefined);
      }
      return parseLive(json);
    })();
    fetchP.catch(() => undefined);

    try {
      return await Promise.race([fetchP, timeoutP]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * Tool 1: get_user_taste_profile
 * Reads user's D1 entries & wishes (if logged in) and merges with client IndexedDB summary.
 * PRD v4.0 AC22: When `disablePersonalization` is true, skips ALL historical D1 queries and
 * clientSummary ingestion so only explicit constraints & excludePoiIds apply.
 */
export async function toolGetUserTasteProfile(
  db: WorkerBindings['DB'],
  userId?: string,
  clientSummary?: AiTasteSummaryInput,
  opts?: { disablePersonalization?: boolean }
): Promise<ResolvedTasteProfile> {
  const catFreq = new Map<string, number>();
  const tagFreq = new Map<string, number>();
  const recentShopNames: string[] = [];
  const blacklistedShopNames = new Set<string>();
  const blacklistedPoiIds = new Set<string>();
  const wishByPoiId = new Map<string, { shopName: string; recommendedNoodle?: string }>();
  const wishByNormName = new Map<string, { shopName: string; recommendedNoodle?: string }>();
  let totalEntriesCount = 0;

  if (opts?.disablePersonalization) {
    return {
      favoriteCategories: [],
      topTags: [],
      recentShopNames: [],
      blacklistedShopNames,
      blacklistedPoiIds,
      wishByPoiId,
      wishByNormName,
      totalEntriesCount: 0,
    };
  }

  if (clientSummary) {
    for (const c of clientSummary.favoriteCategories ?? []) {
      if (c) catFreq.set(c, (catFreq.get(c) ?? 0) + 2);
    }
    for (const t of clientSummary.topTags ?? []) {
      if (t) tagFreq.set(t, (tagFreq.get(t) ?? 0) + 2);
    }
    for (const s of clientSummary.recentShopNames ?? []) {
      if (s && !recentShopNames.includes(s)) recentShopNames.push(s);
    }
    for (const s of clientSummary.blacklistedShopNames ?? []) {
      const n = normalizeNameForMatch(s);
      if (n) blacklistedShopNames.add(n);
    }
    for (const id of clientSummary.blacklistedPoiIds ?? []) {
      if (id) blacklistedPoiIds.add(id);
    }
    for (const w of clientSummary.wishShops ?? []) {
      const info = { shopName: w.shopName, recommendedNoodle: w.recommendedNoodle };
      if (w.poiId) wishByPoiId.set(w.poiId, info);
      const n = normalizeNameForMatch(w.shopName);
      if (n) wishByNormName.set(n, info);
    }
  }

  if (userId) {
    const [entryRowsRes, wishRowsRes] = await Promise.all([
      db
        .prepare(
          `SELECT poi_id, shop_name, category, overall_score, revisit, tags_json, eaten_at
           FROM entries
           WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
           ORDER BY eaten_at DESC, created_at DESC
           LIMIT 60`
        )
        .bind(userId)
        .all<{
          poi_id: string | null;
          shop_name: string;
          category: string;
          overall_score: number;
          revisit: 'must' | 'maybe' | 'no';
          tags_json: string;
          eaten_at: string;
        }>()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT poi_id, shop_name, recommended_noodle
           FROM wishes
           WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL AND visited = 0
           LIMIT 40`
        )
        .bind(userId)
        .all<{
          poi_id: string | null;
          shop_name: string;
          recommended_noodle: string;
        }>()
        .catch(() => ({ results: [] })),
    ]);

    const rows = entryRowsRes.results ?? [];
    totalEntriesCount = rows.length;
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);

    for (const r of rows) {
      if (r.revisit === 'no') {
        if (r.poi_id) blacklistedPoiIds.add(r.poi_id);
        const n = normalizeNameForMatch(r.shop_name);
        if (n) blacklistedShopNames.add(n);
      }
      if (r.overall_score >= 4.0) {
        catFreq.set(r.category, (catFreq.get(r.category) ?? 0) + 1);
        try {
          for (const t of JSON.parse(r.tags_json || '[]') as string[]) {
            tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);
          }
        } catch {
          // ignore
        }
      }
      if (r.eaten_at >= sevenDaysAgo && r.shop_name && !recentShopNames.includes(r.shop_name)) {
        recentShopNames.push(r.shop_name);
      }
    }

    for (const w of wishRowsRes.results ?? []) {
      const info = { shopName: w.shop_name, recommendedNoodle: w.recommended_noodle || undefined };
      if (w.poi_id) wishByPoiId.set(w.poi_id, info);
      const n = normalizeNameForMatch(w.shop_name);
      if (n) wishByNormName.set(n, info);
    }
  }

  return {
    favoriteCategories: Array.from(catFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([c]) => c),
    topTags: Array.from(tagFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([t]) => t),
    recentShopNames: recentShopNames.slice(0, 8),
    blacklistedShopNames,
    blacklistedPoiIds,
    wishByPoiId,
    wishByNormName,
    totalEntriesCount,
  };
}

/**
 * Tool 2: search_nearby_shops
 * Runs up to 2 planned keywords concurrently on Tencent LBS and merges deduplicated POIs.
 */
export async function toolSearchNearbyShops(
  tencentKey: string,
  opts: {
    lat: number;
    lng: number;
    keywords: string[];
    mode: 'noodle' | 'all';
    radius: number;
  }
): Promise<TencentPoiItem[]> {
  const kws =
    opts.mode === 'all' && opts.keywords.length === 0
      ? ['']
      : Array.from(new Set(opts.keywords.map((k) => k.trim()).filter(Boolean))).slice(0, 2);
  if (kws.length === 0) kws.push('面馆');

  const settled = await Promise.allSettled(
    kws.map((kw) =>
      queryTencentNearby(tencentKey, {
        lat: opts.lat,
        lng: opts.lng,
        keyword: kw,
        mode: opts.mode,
        radius: opts.radius,
        page: 1,
        pageSize: kws.length === 1 ? 15 : 10,
      })
    )
  );

  const byId = new Map<string, TencentPoiItem>();
  const seenTitles = new Set<string>();
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const poi of res.value.items) {
      if (byId.has(poi.id)) continue;
      const norm = normalizeNameForMatch(poi.title);
      if (norm && seenTitles.has(norm)) continue;
      byId.set(poi.id, poi);
      if (norm) seenTitles.add(norm);
    }
  }

  return Array.from(byId.values()).sort((a, b) => (a._distance ?? 99999) - (b._distance ?? 99999));
}

/**
 * Tool 3: enrich_amap_details
 * Runs up to 2 planned keywords concurrently on Amap v5 with 1.3s hard timeout.
 */
export async function toolEnrichAmapDetails(
  amapKey: string | undefined,
  opts: {
    lat: number;
    lng: number;
    keywords: string[];
    mode: 'noodle' | 'all';
    radius: number;
  }
): Promise<AmapV5Poi[]> {
  if (!amapKey) return [];
  const kws =
    opts.mode === 'all' && opts.keywords.length === 0
      ? ['']
      : Array.from(new Set(opts.keywords.map((k) => k.trim()).filter(Boolean))).slice(0, 2);
  if (kws.length === 0) kws.push('面馆');

  const settled = await Promise.allSettled(
    kws.map((kw) =>
      queryAmapNearby(amapKey, {
        lat: opts.lat,
        lng: opts.lng,
        keyword: kw,
        mode: opts.mode,
        radius: opts.radius,
        page: 1,
        timeoutMs: 1300,
      })
    )
  );

  const map = new Map<string, AmapV5Poi>();
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const p of res.value.pois) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
  }
  return Array.from(map.values());
}

/**
 * Tool 3b: enrich_baidu_details
 * Runs up to 2 planned keywords concurrently on Baidu Enterprise Place v3 with 1.3s hard timeout.
 */
export async function toolEnrichBaiduDetails(
  baiduAk: string | undefined,
  opts: {
    lat: number;
    lng: number;
    keywords: string[];
    mode: 'noodle' | 'all';
    radius: number;
  }
): Promise<BaiduV3Poi[]> {
  if (!baiduAk) return [];
  const kws =
    opts.mode === 'all' && opts.keywords.length === 0
      ? ['']
      : Array.from(new Set(opts.keywords.map((k) => k.trim()).filter(Boolean))).slice(0, 2);
  if (kws.length === 0) kws.push('面馆');

  const settled = await Promise.allSettled(
    kws.map((kw) =>
      queryBaiduNearby(baiduAk, {
        lat: opts.lat,
        lng: opts.lng,
        keyword: kw,
        mode: opts.mode,
        radius: opts.radius,
        page: 1,
        timeoutMs: 1300,
      })
    )
  );

  const map = new Map<string, BaiduV3Poi>();
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const p of res.value.pois) {
      if (p.uid && !map.has(p.uid)) map.set(p.uid, p);
    }
  }
  return Array.from(map.values());
}

/**
 * Tool 4: query_community_reviews
 */
export async function toolQueryCommunityReviews(
  db: WorkerBindings['DB'],
  pois: TencentPoiItem[],
  userId?: string
): Promise<Map<string, PlaceStatsAggregation>> {
  return aggregatePlaceStatsFromD1(db, pois, userId);
}

/**
 * Tool 5: filter_and_score_candidates (PRD v3.4 R7 strict hard-constraint filtering)
 * - Known hard-constraint violators are strictly excluded (never backfilled).
 * - Remaining shops split deterministically into `verified` vs `pending` (with explicit missingChecks).
 * - If hard `max_walk_min` is active, optionally queries real walking route for top 5 closest candidates.
 */
export async function toolFilterAndScoreCandidates(
  pois: TencentPoiItem[],
  amapPois: AmapV5Poi[],
  baiduPois: BaiduV3Poi[],
  statsMap: Map<string, PlaceStatsAggregation>,
  taste: ResolvedTasteProfile,
  plan: AiSearchPlan,
  opts: {
    localTime?: string;
    excludePoiIds?: string[];
    constraints?: AiConstraint[];
    origin?: { lat: number; lng: number };
    tencentKey?: string;
    amapKey?: string;
  }
): Promise<AiCandidateShop[]> {
  const excludedSet = new Set(opts.excludePoiIds ?? []);
  const recentNormSet = new Set(taste.recentShopNames.map((n) => normalizeNameForMatch(n)).filter(Boolean));
  const avoidLower = plan.avoidKeywords.map((k) => k.toLowerCase().trim()).filter(Boolean);
  const constraints = opts.constraints ?? [];
  const hasHardWalkMin = constraints.some((c) => c.hard && c.kind === 'max_walk_min');

  const prelim: Array<{
    poi: TencentPoiItem;
    place: HydratedNearbyPlace;
    inWishList: boolean;
    wishRecommendedNoodle?: string;
    recentlyEaten: boolean;
  }> = [];

  for (const poi of pois) {
    if (excludedSet.has(poi.id)) continue;
    const normTitle = normalizeNameForMatch(poi.title);
    if (taste.blacklistedPoiIds.has(poi.id) || (normTitle && taste.blacklistedShopNames.has(normTitle))) {
      continue;
    }

    const titleLower = `${poi.title} ${poi.category}`.toLowerCase();
    if (avoidLower.some((bad) => bad.length >= 2 && titleLower.includes(bad))) {
      continue;
    }

    const stats = statsMap.get(poi.id) ?? {
      communityStats: { reviewCount: 0, avgScore: null, topTags: [] },
    };
    if (stats.myStats?.revisit === 'no') continue;

    const amap =
      amapPois.length > 0
        ? matchAmapPoi(poi.title, poi.location.lat, poi.location.lng, amapPois)
        : null;
    const baidu =
      baiduPois.length > 0
        ? matchBaiduPoi(poi.title, poi.location.lat, poi.location.lng, baiduPois)
        : null;

    const place: HydratedNearbyPlace = {
      id: poi.id,
      title: poi.title,
      address: poi.address,
      tel: poi.tel || undefined,
      category: poi.category,
      distance: Math.round(poi._distance ?? 0),
      location: poi.location,
      city: poi.ad_info?.city,
      district: poi.ad_info?.district,
      myStats: stats.myStats,
      communityStats: stats.communityStats,
      amap: amap ?? undefined,
      baidu: baidu ?? undefined,
    };

    const wishHit =
      taste.wishByPoiId.get(poi.id) ?? (normTitle ? taste.wishByNormName.get(normTitle) : undefined);

    prelim.push({
      poi,
      place,
      inWishList: Boolean(wishHit),
      wishRecommendedNoodle: wishHit?.recommendedNoodle,
      recentlyEaten: Boolean(normTitle && recentNormSet.has(normTitle)),
    });
  }

  // On-demand walking route verification for top 5 closest shops ONLY when hard max_walk_min is set
  const walkMinMap = new Map<string, number>();
  if (hasHardWalkMin && opts.origin && (opts.tencentKey || opts.amapKey)) {
    const topForWalk = prelim.slice(0, 5);
    const routeResults = await Promise.allSettled(
      topForWalk.map((item) =>
        queryPlaceRoute({
          tencentKey: opts.tencentKey,
          amapKey: opts.amapKey,
          mode: 'walking',
          from: opts.origin!,
          to: item.place.location,
          city: item.place.city,
        })
      )
    );
    routeResults.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value) {
        walkMinMap.set(topForWalk[idx].place.id, res.value.durationMin);
      }
    });
  }

  const candidates: AiCandidateShop[] = [];
  for (const item of prelim) {
    const { place, inWishList, wishRecommendedNoodle, recentlyEaten } = item;
    const effectiveCost = place.amap?.cost ?? place.baidu?.cost ?? null;
    const verifiedWalkMin = walkMinMap.get(place.id);
    const mergedTags = Array.from(
      new Set([
        ...(place.amap?.tags ?? []),
        ...(place.baidu?.tags ?? []),
        ...place.communityStats.topTags,
      ])
    );

    const audit = evaluateCandidateConstraints(
      {
        id: place.id,
        title: place.title,
        category: place.category,
        distance: place.distance,
        cost: effectiveCost,
        openTime: place.amap?.openTime ?? place.baidu?.openTime,
        openTimeWeek: place.amap?.openTimeWeek,
        tags: mergedTags,
        verifiedWalkMin,
      },
      constraints,
      { localTime: opts.localTime }
    );

    // Strictly drop known hard-constraint violators!
    if (!audit.eligible || audit.bucket === 'excluded') {
      continue;
    }

    const openStatus = audit.openStatus;

    // Composite ranking score (verified bucket always sorts ahead of pending bucket)
    let score = audit.bucket === 'verified' ? 80 : 40;
    if (place.amap?.rating) {
      score += (place.amap.rating - 3.5) * 14;
    }
    if (place.baidu?.rating) {
      score += (place.baidu.rating - 3.5) * (place.amap?.rating ? 7 : 12);
    }
    if (place.baidu?.commentNum && place.baidu.commentNum >= 20) {
      score += Math.min(6, Math.log10(place.baidu.commentNum) * 2.2);
    }
    if (place.communityStats.avgScore !== null) {
      score += (place.communityStats.avgScore - 3.5) * 12;
    }
    if (place.myStats?.revisit === 'must') score += 10;
    if (inWishList && plan.checkWishList) score += 18;
    if (openStatus === 'open') score += 10;
    else if (openStatus === 'closing_soon') score += 2;
    else if (openStatus === 'closed' || openStatus === 'midday_break') score -= 24;

    if (plan.maxPrice && effectiveCost) {
      if (effectiveCost <= plan.maxPrice) score += 10;
      else if (effectiveCost <= plan.maxPrice * 1.25) score -= 4;
      else score -= 18;
    }

    score += Math.max(-10, 12 - place.distance / 220);
    if (recentlyEaten) score -= 8;

    candidates.push({
      place,
      openStatus,
      inWishList,
      wishRecommendedNoodle,
      recentlyEaten,
      preScore: Number(score.toFixed(1)),
      bucket: audit.bucket,
      matchedCount: audit.matchedCount,
      pendingCount: audit.pendingCount,
      evidenceTags: audit.evidenceTags,
      missingChecks: audit.missingChecks,
      verifiedWalkMin,
    });
  }

  return candidates.sort((a, b) => {
    if (a.bucket !== b.bucket) return a.bucket === 'verified' ? -1 : 1;
    return b.preScore - a.preScore;
  }).slice(0, 14);
}
