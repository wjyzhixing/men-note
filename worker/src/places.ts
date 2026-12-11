import type { WorkerBindings } from './types';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  if (outOfChina(lat, lng)) return { lat, lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return {
    lat: Number((lat + dLat).toFixed(6)),
    lng: Number((lng + dLng).toFixed(6)),
  };
}

export function maskNickname(nickname: string): string {
  const chars = Array.from((nickname || '').trim());
  if (chars.length === 0) return '神秘面友';
  if (chars.length === 1) return `${chars[0]}*`;
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(Math.min(2, chars.length - 2))}${chars[chars.length - 1]}`;
}

export interface TencentPoiItem {
  id: string;
  title: string;
  address: string;
  tel?: string;
  category: string;
  location: { lat: number; lng: number };
  _distance?: number;
  ad_info?: {
    province?: string;
    city?: string;
    district?: string;
  };
}

interface CachedPoiSearchResult {
  count: number;
  items: TencentPoiItem[];
}

async function fetchJsonHardTimeout<T>(
  url: string,
  timeoutMs: number
): Promise<{ ok: boolean; data: T }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // ignore
      }
      reject(new Error(`HARD_TIMEOUT_${timeoutMs}ms`));
    }, timeoutMs);
  });

  const workPromise = (async () => {
    const res = await fetch(url, { signal: controller.signal });
    const data = (await res.json()) as T;
    return { ok: res.ok, data };
  })();
  // Prevent unhandled rejection if timeoutPromise wins and workPromise later aborts
  workPromise.catch(() => undefined);

  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function fetchJsonWithRetry<T>(
  url: string,
  timeoutsMs: number[]
): Promise<{ ok: boolean; data: T; attempts: number }> {
  let lastErr: unknown;
  for (let i = 0; i < timeoutsMs.length; i += 1) {
    const attemptUrl =
      i === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}_rt=${i}`;
    try {
      const res = await fetchJsonHardTimeout<T>(attemptUrl, timeoutsMs[i]);
      return { ...res, attempts: i + 1 };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream fetch timeout');
}

export async function fetchTencentJson<T>(
  url: string,
  cacheKey?: string,
  ttlSeconds = 300
): Promise<T> {
  if (cacheKey && typeof caches !== 'undefined') {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      const hit = await cache.match(cacheKey).catch(() => undefined);
      if (hit) {
        return (await hit.json()) as T;
      }
      const { ok, data } = await fetchJsonWithRetry<T & { status?: number }>(url, [3000, 4000]);
      if (ok && data && data.status === 0) {
        const cacheResp = new Response(JSON.stringify(data), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${ttlSeconds}`,
          },
        });
        cache.put(cacheKey, cacheResp).catch(() => undefined);
      }
      return data;
    }
  }

  const { data } = await fetchJsonWithRetry<T>(url, [3000, 4000]);
  return data;
}

export async function queryTencentRegeo(
  key: string,
  lat: number,
  lng: number
): Promise<{
  lat: number;
  lng: number;
  city: string;
  district: string;
  landmark: string;
  address: string;
}> {
  const url = `https://apis.map.qq.com/ws/geocoder/v1/?location=${lat},${lng}&get_poi=0&key=${encodeURIComponent(key)}`;
  const cacheUrl = `https://men-note-cache.local/regeo?lat=${lat.toFixed(3)}&lng=${lng.toFixed(3)}`;
  const data = await fetchTencentJson<{
    status: number;
    message?: string;
    result?: {
      address?: string;
      address_component?: {
        city?: string;
        district?: string;
        street?: string;
      };
      formatted_addresses?: {
        recommend?: string;
        rough?: string;
      };
      address_reference?: {
        town?: { title?: string };
        landmark_l2?: { title?: string };
      };
    };
  }>(url, cacheUrl, 600);

  if (data.status !== 0 || !data.result) {
    return {
      lat,
      lng,
      city: '',
      district: '',
      landmark: '当前定位附近',
      address: '',
    };
  }

  const comp = data.result.address_component;
  const ref = data.result.address_reference;
  const city = comp?.city ?? '';
  const district = comp?.district ?? '';
  const landmark =
    data.result.formatted_addresses?.recommend ||
    ref?.landmark_l2?.title ||
    ref?.town?.title ||
    comp?.street ||
    district ||
    city ||
    '当前定位附近';

  return {
    lat,
    lng,
    city,
    district,
    landmark,
    address: data.result.address ?? landmark,
  };
}

export async function queryTencentIpLocation(
  key: string,
  ip?: string
): Promise<{
  lat: number;
  lng: number;
  city: string;
  district: string;
  landmark: string;
  address: string;
}> {
  const ipParam = ip && !ip.startsWith('127.') && !ip.startsWith('10.') && !ip.startsWith('192.168.') && ip !== '::1'
    ? `ip=${encodeURIComponent(ip)}&`
    : '';
  const url = `https://apis.map.qq.com/ws/location/v1/ip?${ipParam}key=${encodeURIComponent(key)}`;
  const data = await fetchTencentJson<{
    status: number;
    result?: {
      location?: { lat: number; lng: number };
      ad_info?: {
        nation?: string;
        province?: string;
        city?: string;
        district?: string;
      };
    };
  }>(url);

  const loc = data.result?.location;
  const ad = data.result?.ad_info;

  // If IP is overseas / proxy / non-China, fall back gently to Beijing city center so search still works
  if (data.status !== 0 || !loc || outOfChina(loc.lat, loc.lng)) {
    return {
      lat: 39.908823,
      lng: 116.39747,
      city: '北京市',
      district: '东城区',
      landmark: '北京市（可点此切换商圈）',
      address: '北京市东城区',
    };
  }

  const city = ad?.city || ad?.province || '';
  const district = ad?.district || '';
  const landmark = [city, district].filter(Boolean).join(' · ') || '当前城市';
  return {
    lat: loc.lat,
    lng: loc.lng,
    city,
    district,
    landmark,
    address: landmark,
  };
}

export async function queryTencentSuggestions(
  key: string,
  keyword: string,
  region?: string
): Promise<
  Array<{
    id: string;
    title: string;
    address: string;
    city: string;
    district: string;
    lat: number;
    lng: number;
  }>
> {
  const params = new URLSearchParams({
    keyword,
    page_size: '8',
    key,
  });
  if (region) params.set('region', region);

  const url = `https://apis.map.qq.com/ws/place/v1/suggestion?${params.toString()}`;
  const data = await fetchTencentJson<{
    status: number;
    data?: Array<{
      id: string;
      title: string;
      address?: string;
      city?: string;
      district?: string;
      location?: { lat: number; lng: number };
    }>;
  }>(url);

  if (data.status === 0 && Array.isArray(data.data) && data.data.length > 0) {
    return data.data
      .filter((d) => d.location && typeof d.location.lat === 'number')
      .map((d) => ({
        id: d.id,
        title: d.title,
        address: d.address ?? '',
        city: d.city ?? '',
        district: d.district ?? '',
        lat: d.location!.lat,
        lng: d.location!.lng,
      }));
  }

  // Fallback to geocoder address resolution
  const geoUrl = `https://apis.map.qq.com/ws/geocoder/v1/?address=${encodeURIComponent(keyword)}&key=${encodeURIComponent(key)}`;
  const geo = await fetchTencentJson<{
    status: number;
    result?: {
      title?: string;
      location?: { lat: number; lng: number };
      address_components?: { city?: string; district?: string };
    };
  }>(geoUrl);

  if (geo.status === 0 && geo.result?.location) {
    return [
      {
        id: `geo-${keyword}`,
        title: geo.result.title || keyword,
        address: keyword,
        city: geo.result.address_components?.city ?? '',
        district: geo.result.address_components?.district ?? '',
        lat: geo.result.location.lat,
        lng: geo.result.location.lng,
      },
    ];
  }

  return [];
}

export async function queryTencentNearby(
  key: string,
  opts: {
    lat: number;
    lng: number;
    keyword: string;
    mode: 'noodle' | 'all';
    radius: number;
    page: number;
    pageSize: number;
  }
): Promise<CachedPoiSearchResult> {
  const { lat, lng, keyword, mode, radius, page, pageSize } = opts;
  const gridLat = lat.toFixed(3);
  const gridLng = lng.toFixed(3);
  const trimmedKw = keyword.trim();

  let url: string;
  let cacheUrl: string;

  if (mode === 'all' && !trimmedKw) {
    const params = new URLSearchParams({
      boundary: `nearby(${lat},${lng},${radius},1)`,
      filter: 'category=美食',
      page_size: String(pageSize),
      page_index: String(page),
      key,
    });
    url = `https://apis.map.qq.com/ws/place/v1/explore?${params.toString()}`;
    cacheUrl = `https://men-note-cache.local/explore?g=${gridLat},${gridLng}&r=${radius}&p=${page}&s=${pageSize}`;
  } else {
    const searchKw = trimmedKw || '面馆';
    const params = new URLSearchParams({
      keyword: searchKw,
      boundary: `nearby(${lat},${lng},${radius},1)`,
      filter: 'category=美食',
      orderby: '_distance',
      page_size: String(pageSize),
      page_index: String(page),
      key,
    });
    url = `https://apis.map.qq.com/ws/place/v1/search?${params.toString()}`;
    cacheUrl = `https://men-note-cache.local/search?g=${gridLat},${gridLng}&r=${radius}&p=${page}&s=${pageSize}&kw=${encodeURIComponent(searchKw)}`;
  }

  const data = await fetchTencentJson<{
    status: number;
    message?: string;
    count?: number;
    data?: TencentPoiItem[];
  }>(url, cacheUrl, 300);

  if (data.status !== 0) {
    throw new Error(data.message || `腾讯位置服务返回错误 (${data.status})`);
  }

  return {
    count: data.count ?? 0,
    items: Array.isArray(data.data) ? data.data : [],
  };
}

export interface ExternalAmapInfo {
  amapId: string;
  rating: number | null;
  cost: number | null;
  openTime?: string;
  openTimeWeek?: string;
  tags: string[];
  businessArea?: string;
  photos: string[];
}

export interface AmapV5Poi {
  id: string;
  name: string;
  location?: string; // "lng,lat"
  address?: string;
  business?: {
    rating?: string;
    cost?: string;
    opentime_today?: string;
    opentime_week?: string;
    keytag?: string;
    tag?: string;
    rectag?: string;
    business_area?: string;
    tel?: string;
  };
  photos?: Array<{ title?: string; url?: string }>;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeShopTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s·•\-_,.，。!！?？'"“”‘’/\\|]+/g, '')
    .trim();
}

function normalizeFullTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\s·•\-_,.，。!！?？'"“”‘’()（）/\\|]+/g, '')
    .trim();
}

function titleSimilarity(aRaw: string, bRaw: string): number {
  const aFull = normalizeFullTitle(aRaw);
  const bFull = normalizeFullTitle(bRaw);
  if (!aFull || !bFull) return 0;
  if (aFull === bFull) return 1;

  const aCore = normalizeShopTitle(aRaw) || aFull;
  const bCore = normalizeShopTitle(bRaw) || bFull;
  if (aCore === bCore) return 0.95;
  if (aCore.length >= 2 && bCore.length >= 2 && (aCore.includes(bCore) || bCore.includes(aCore))) {
    return 0.85;
  }

  const aChars = new Set(Array.from(aCore));
  const bChars = new Set(Array.from(bCore));
  let inter = 0;
  for (const ch of aChars) {
    if (bChars.has(ch)) inter += 1;
  }
  return inter / Math.max(aChars.size, bChars.size);
}

function parseAmapExternal(poi: AmapV5Poi): ExternalAmapInfo {
  const biz = poi.business ?? {};
  const ratingNum = biz.rating ? Number(biz.rating) : NaN;
  const costNum = biz.cost ? Number(biz.cost) : NaN;

  const rawTags = [biz.keytag, biz.rectag, ...(biz.tag ? biz.tag.split(/[,，;；\s]+/) : [])]
    .map((t) => (t || '').trim())
    .filter((t) => t.length > 0 && t.length <= 12);
  const tags = Array.from(new Set(rawTags)).slice(0, 4);

  const photos = (poi.photos ?? [])
    .map((p) => (p.url || '').trim())
    .filter((u) => u.startsWith('http://') || u.startsWith('https://'))
    .map((u) => u.replace(/^http:\/\//, 'https://'))
    .slice(0, 3);

  return {
    amapId: poi.id,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : null,
    cost: Number.isFinite(costNum) && costNum > 0 ? Math.round(costNum) : null,
    openTime: biz.opentime_today?.trim() || undefined,
    openTimeWeek: biz.opentime_week?.trim() || undefined,
    tags,
    businessArea: biz.business_area?.trim() || undefined,
    photos,
  };
}

async function fetchAmapJson<T>(
  url: string,
  cacheKey?: string,
  ttlSeconds = 600,
  timeoutsMs: number[] = [1300]
): Promise<{ data: T | null; timedOut: boolean }> {
  try {
    if (cacheKey && typeof caches !== 'undefined') {
      const cache = (caches as unknown as { default?: Cache }).default;
      if (cache) {
        const hit = await cache.match(cacheKey).catch(() => undefined);
        if (hit) {
          return { data: (await hit.json()) as T, timedOut: false };
        }
        // Hard JS Promise.race timeout prevents CF workerd 20s stalled egress sockets
        const { ok, data } = await fetchJsonWithRetry<T & { status?: string }>(url, timeoutsMs);
        if (ok && data && data.status === '1') {
          const cacheResp = new Response(JSON.stringify(data), {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': `public, max-age=${ttlSeconds}`,
            },
          });
          cache.put(cacheKey, cacheResp).catch(() => undefined);
        }
        return { data, timedOut: false };
      }
    }

    const { data } = await fetchJsonWithRetry<T>(url, timeoutsMs);
    return { data, timedOut: false };
  } catch (err) {
    const timedOut = err instanceof Error && err.message.startsWith('HARD_TIMEOUT_');
    return { data: null, timedOut };
  }
}

export async function queryAmapNearby(
  amapKey: string,
  opts: {
    lat: number;
    lng: number;
    keyword: string;
    mode: 'noodle' | 'all';
    radius: number;
    page: number;
    timeoutMs?: number;
  }
): Promise<{ pois: AmapV5Poi[]; timedOut: boolean }> {
  if (!amapKey) return { pois: [], timedOut: false };
  const { lat, lng, keyword, mode, radius, page, timeoutMs = 1300 } = opts;
  const trimmedKw = keyword.trim();
  const params = new URLSearchParams({
    key: amapKey,
    location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
    types: '050000',
    radius: String(Math.min(10000, Math.max(500, radius))),
    sortrule: 'distance',
    show_fields: 'business,photos',
    page_size: '25',
    page_num: String(page),
  });
  if (mode !== 'all' || trimmedKw) {
    params.set('keywords', trimmedKw || '面馆');
  }

  const gridLat = lat.toFixed(3);
  const gridLng = lng.toFixed(3);
  const kwKey = encodeURIComponent(mode === 'all' && !trimmedKw ? '_all_' : trimmedKw || '面馆');
  const cacheUrl = `https://men-note-cache.local/amap-v5-nearby?g=${gridLat},${gridLng}&r=${radius}&p=${page}&kw=${kwKey}`;
  const url = `https://restapi.amap.com/v5/place/around?${params.toString()}`;

  const { data, timedOut } = await fetchAmapJson<{ status?: string; pois?: AmapV5Poi[] }>(
    url,
    cacheUrl,
    600,
    [timeoutMs]
  );
  if (!data || data.status !== '1' || !Array.isArray(data.pois)) {
    return { pois: [], timedOut };
  }
  return { pois: data.pois, timedOut: false };
}

export async function queryAmapSingleShop(
  amapKey: string,
  opts: {
    lat: number;
    lng: number;
    shopName: string;
  }
): Promise<ExternalAmapInfo | null> {
  if (!amapKey || !opts.shopName.trim()) return null;
  const cleanKw = normalizeShopTitle(opts.shopName) || opts.shopName.trim();
  const params = new URLSearchParams({
    key: amapKey,
    location: `${opts.lng.toFixed(6)},${opts.lat.toFixed(6)}`,
    keywords: cleanKw,
    types: '050000',
    radius: '400',
    sortrule: 'distance',
    show_fields: 'business,photos',
    page_size: '5',
    page_num: '1',
  });
  const cacheUrl = `https://men-note-cache.local/amap-v5-one?g=${opts.lat.toFixed(3)},${opts.lng.toFixed(3)}&kw=${encodeURIComponent(cleanKw)}`;
  const url = `https://restapi.amap.com/v5/place/around?${params.toString()}`;
  const { data } = await fetchAmapJson<{ status?: string; pois?: AmapV5Poi[] }>(
    url,
    cacheUrl,
    1800,
    [2200]
  );
  if (!data || data.status !== '1' || !Array.isArray(data.pois) || data.pois.length === 0) {
    return null;
  }
  return matchAmapPoi(opts.shopName, opts.lat, opts.lng, data.pois);
}

export function matchAmapPoi(
  shopTitle: string,
  lat: number,
  lng: number,
  amapPois: AmapV5Poi[]
): ExternalAmapInfo | null {
  if (amapPois.length === 0) return null;
  let best: { poi: AmapV5Poi; score: number } | null = null;

  for (const cand of amapPois) {
    const sim = titleSimilarity(shopTitle, cand.name);
    if (sim < 0.55) continue;

    let dist = 9999;
    if (cand.location && cand.location.includes(',')) {
      const [cLngStr, cLatStr] = cand.location.split(',');
      const cLat = Number(cLatStr);
      const cLng = Number(cLngStr);
      if (Number.isFinite(cLat) && Number.isFinite(cLng)) {
        dist = haversineMeters(lat, lng, cLat, cLng);
      }
    }
    if (dist > 300) continue;

    const distBonus = Math.max(0, 1 - dist / 300) * 0.25;
    const total = sim + distBonus;
    if (!best || total > best.score) {
      best = { poi: cand, score: total };
    }
  }

  return best ? parseAmapExternal(best.poi) : null;
}

export interface PlaceStatsAggregation {
  myStats?: {
    count: number;
    avgScore: number;
    latestScore: number;
    revisit: 'must' | 'maybe' | 'no';
  };
  communityStats: {
    reviewCount: number;
    avgScore: number | null;
    topTags: string[];
  };
}

export async function aggregatePlaceStatsFromD1(
  db: WorkerBindings['DB'],
  pois: TencentPoiItem[],
  currentUserId?: string
): Promise<Map<string, PlaceStatsAggregation>> {
  const result = new Map<string, PlaceStatsAggregation>();
  if (pois.length === 0) return result;

  const poiIds = pois.map((p) => p.id);
  const shopNames = Array.from(new Set(pois.map((p) => p.title.trim()).filter(Boolean)));

  const idPlaceholders = poiIds.map(() => '?').join(',');
  const namePlaceholders = shopNames.map(() => '?').join(',');

  const whereParts: string[] = [];
  const binds: unknown[] = [];
  if (poiIds.length > 0) {
    whereParts.push(`poi_id IN (${idPlaceholders})`);
    binds.push(...poiIds);
  }
  if (shopNames.length > 0) {
    whereParts.push(`(poi_id IS NULL AND shop_name IN (${namePlaceholders}))`);
    binds.push(...shopNames);
  }

  const sql = `
    SELECT user_id, poi_id, shop_name, overall_score, revisit, tags_json, is_public_review, created_at
    FROM entries
    WHERE deleted_at IS NULL
      AND (${whereParts.join(' OR ')})
    ORDER BY created_at DESC
  `;

  const rows = (
    await db
      .prepare(sql)
      .bind(...binds)
      .all<{
        user_id: string;
        poi_id: string | null;
        shop_name: string;
        overall_score: number;
        revisit: 'must' | 'maybe' | 'no';
        tags_json: string;
        is_public_review: number;
        created_at: number;
      }>()
  ).results ?? [];

  for (const poi of pois) {
    const matched = rows.filter(
      (r) => r.poi_id === poi.id || (!r.poi_id && r.shop_name.trim() === poi.title.trim())
    );

    const publicRows = matched.filter((r) => r.is_public_review === 1);
    const tagFreq = new Map<string, number>();
    let publicSum = 0;
    for (const r of publicRows) {
      publicSum += r.overall_score;
      try {
        const parsedTags = JSON.parse(r.tags_json || '[]') as string[];
        for (const t of parsedTags) {
          tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);
        }
      } catch {
        // Ignore malformed tags
      }
    }

    const topTags = Array.from(tagFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tag]) => tag);

    const agg: PlaceStatsAggregation = {
      communityStats: {
        reviewCount: publicRows.length,
        avgScore:
          publicRows.length > 0
            ? Number((publicSum / publicRows.length).toFixed(1))
            : null,
        topTags,
      },
    };

    if (currentUserId) {
      const mine = matched.filter((r) => r.user_id === currentUserId);
      if (mine.length > 0) {
        const mySum = mine.reduce((acc, r) => acc + r.overall_score, 0);
        agg.myStats = {
          count: mine.length,
          avgScore: Number((mySum / mine.length).toFixed(1)),
          latestScore: mine[0].overall_score,
          revisit: mine[0].revisit,
        };
      }
    }

    result.set(poi.id, agg);
  }

  return result;
}
