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

const X_PI = (PI * 3000.0) / 180.0;

export function gcj02ToBd09(lat: number, lng: number): { lat: number; lng: number } {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return {
    lat: Number((z * Math.sin(theta) + 0.006).toFixed(6)),
    lng: Number((z * Math.cos(theta) + 0.0065).toFixed(6)),
  };
}

export function bd09ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return {
    lat: Number((z * Math.sin(theta)).toFixed(6)),
    lng: Number((z * Math.cos(theta)).toFixed(6)),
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

// --- v3.3 Baidu Enterprise LBS v3 Enrichment (Rating, Comment Count, Price, Hours, Detail Link) ---

export interface ExternalBaiduInfo {
  baiduUid: string;
  rating: number | null;
  commentNum: number | null;
  cost: number | null;
  openTime?: string;
  tags: string[];
  detailUrl?: string;
}

export interface BaiduV3Poi {
  uid: string;
  name: string;
  location?: { lat?: number; lng?: number };
  address?: string;
  detail_info?: {
    tag?: string;
    price?: string;
    shop_hours?: string;
    overall_rating?: string;
    comment_num?: string;
    detail_url?: string;
  };
}

function parseBaiduExternal(poi: BaiduV3Poi): ExternalBaiduInfo {
  const d = poi.detail_info ?? {};
  const ratingNum = d.overall_rating ? Number(d.overall_rating) : NaN;
  const commentNum = d.comment_num ? Number(d.comment_num) : NaN;
  const costNum = d.price ? Number(d.price) : NaN;

  const tags = Array.from(
    new Set(
      (d.tag || '')
        .split(/[;；,，\s]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t !== '美食' && t.length <= 12)
    )
  ).slice(0, 3);

  const rawUrl = (d.detail_url || '').trim();
  const detailUrl = rawUrl
    ? rawUrl.replace(/^http:\/\//i, 'https://')
    : `https://api.map.baidu.com/place/detail?uid=${encodeURIComponent(poi.uid)}&output=html&source=men_note`;

  return {
    baiduUid: poi.uid,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : null,
    commentNum: Number.isFinite(commentNum) && commentNum > 0 ? Math.round(commentNum) : null,
    cost: Number.isFinite(costNum) && costNum > 0 ? Math.round(costNum) : null,
    openTime: d.shop_hours?.trim() || undefined,
    tags,
    detailUrl,
  };
}

async function fetchBaiduJson<T extends { status?: number }>(
  url: string,
  cacheKey: string,
  ttlSeconds = 600,
  timeoutsMs: number[] = [1300]
): Promise<{ data: T | null; timedOut: boolean }> {
  try {
    if (typeof caches !== 'undefined') {
      const cache = (caches as unknown as { default?: Cache }).default;
      if (cache) {
        const hit = await cache.match(cacheKey).catch(() => undefined);
        if (hit) {
          return { data: (await hit.json()) as T, timedOut: false };
        }
        const { ok, data } = await fetchJsonWithRetry<T>(url, timeoutsMs);
        if (ok && data && data.status === 0) {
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

export async function queryBaiduNearby(
  baiduAk: string,
  opts: {
    lat: number;
    lng: number;
    keyword: string;
    mode: 'noodle' | 'all';
    radius: number;
    page: number;
    timeoutMs?: number;
  }
): Promise<{ pois: BaiduV3Poi[]; timedOut: boolean; errCode?: string }> {
  if (!baiduAk) return { pois: [], timedOut: false };
  const { lat, lng, keyword, mode, radius, page, timeoutMs = 1300 } = opts;
  const trimmedKw = keyword.trim();
  const queryWord = mode === 'all' && !trimmedKw ? '美食' : trimmedKw || '面馆';
  const rad = Math.min(10000, Math.max(500, radius));
  const pageNum = Math.max(0, page - 1);
  const bd = gcj02ToBd09(lat, lng);
  const gridLat = lat.toFixed(3);
  const gridLng = lng.toFixed(3);
  const cacheUrl = `https://men-note-cache.local/baidu-v3-bd09-nearby?g=${gridLat},${gridLng}&r=${radius}&p=${page}&kw=${encodeURIComponent(queryWord)}`;
  // Convert GCJ-02 -> BD-09 locally so Baidu receives native BD-09 without overseas coord_type RPC issues
  const url =
    `https://api.map.baidu.com/place/v3/around?query=${encodeURIComponent(queryWord)}` +
    `&tag=${encodeURIComponent('美食')}` +
    `&location=${bd.lat},${bd.lng}` +
    `&radius=${rad}&scope=2` +
    `&filter=${encodeURIComponent('sort_name:distance|sort_rule:1')}` +
    `&page_size=20&page_num=${pageNum}&output=json&ak=${encodeURIComponent(baiduAk)}`;

  const { data, timedOut } = await fetchBaiduJson<{ status?: number; message?: string; results?: BaiduV3Poi[] }>(
    url,
    cacheUrl,
    600,
    [timeoutMs]
  );
  if (data && data.status === 0 && Array.isArray(data.results)) {
    return { pois: data.results, timedOut: false };
  }
  return { pois: [], timedOut };
}

export async function queryBaiduSingleShop(
  baiduAk: string,
  opts: {
    lat: number;
    lng: number;
    shopName: string;
  }
): Promise<ExternalBaiduInfo | null> {
  if (!baiduAk || !opts.shopName.trim()) return null;
  const cleanKw = normalizeShopTitle(opts.shopName) || opts.shopName.trim();
  const bd = gcj02ToBd09(opts.lat, opts.lng);
  const cacheUrl = `https://men-note-cache.local/baidu-v3-bd09-one?g=${opts.lat.toFixed(3)},${opts.lng.toFixed(3)}&kw=${encodeURIComponent(cleanKw)}`;
  const url =
    `https://api.map.baidu.com/place/v3/around?query=${encodeURIComponent(cleanKw)}` +
    `&location=${bd.lat},${bd.lng}` +
    `&radius=450&scope=2` +
    `&page_size=5&page_num=0&output=json&ak=${encodeURIComponent(baiduAk)}`;
  const { data } = await fetchBaiduJson<{ status?: number; results?: BaiduV3Poi[] }>(
    url,
    cacheUrl,
    1800,
    [2200]
  );
  if (!data || data.status !== 0 || !Array.isArray(data.results) || data.results.length === 0) {
    return null;
  }
  return matchBaiduPoi(opts.shopName, opts.lat, opts.lng, data.results);
}

export function matchBaiduPoi(
  shopTitle: string,
  lat: number,
  lng: number,
  baiduPois: BaiduV3Poi[]
): ExternalBaiduInfo | null {
  if (baiduPois.length === 0) return null;
  let best: { poi: BaiduV3Poi; score: number } | null = null;

  for (const cand of baiduPois) {
    const sim = titleSimilarity(shopTitle, cand.name);
    if (sim < 0.55) continue;

    let dist = 9999;
    const rawLat = Number(cand.location?.lat);
    const rawLng = Number(cand.location?.lng);
    if (Number.isFinite(rawLat) && Number.isFinite(rawLng)) {
      const gcjCand = bd09ToGcj02(rawLat, rawLng);
      dist = haversineMeters(lat, lng, gcjCand.lat, gcjCand.lng);
    }
    if (dist > 350) continue;

    const distBonus = Math.max(0, 1 - dist / 350) * 0.25;
    const total = sim + distBonus;
    if (!best || total > best.score) {
      best = { poi: cand, score: total };
    }
  }

  return best ? parseBaiduExternal(best.poi) : null;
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

  // PRD v3.4 R1: Public community stats read EXCLUSIVELY from `public_contributions WHERE revoked_at IS NULL`.
  // Private entries NEVER leak into public ratings or review counts.
  const pubWhere: string[] = [];
  const pubBinds: unknown[] = [];
  if (poiIds.length > 0) {
    pubWhere.push(`poi_id IN (${idPlaceholders})`);
    pubBinds.push(...poiIds);
  }
  if (shopNames.length > 0) {
    pubWhere.push(`shop_name IN (${namePlaceholders})`);
    pubBinds.push(...shopNames);
  }

  const pubRows =
    pubWhere.length > 0
      ? (
          await db
            .prepare(
              `SELECT user_id, poi_id, shop_name, overall_score, scope
               FROM public_contributions
               WHERE revoked_at IS NULL AND (${pubWhere.join(' OR ')})`
            )
            .bind(...pubBinds)
            .all<{
              user_id: string;
              poi_id: string;
              shop_name: string;
              overall_score: number;
              scope: string;
            }>()
            .catch(() => ({ results: [] }))
        ).results ?? []
      : [];

  // Only read private entries for the authenticated owner's own `myStats` (excluding trashed & deleted)
  let myRows: Array<{
    poi_id: string | null;
    shop_name: string;
    overall_score: number;
    revisit: 'must' | 'maybe' | 'no';
    created_at: number;
  }> = [];

  if (currentUserId && (poiIds.length > 0 || shopNames.length > 0)) {
    const myWhere: string[] = [];
    const myBinds: unknown[] = [currentUserId];
    if (poiIds.length > 0) {
      myWhere.push(`poi_id IN (${idPlaceholders})`);
      myBinds.push(...poiIds);
    }
    if (shopNames.length > 0) {
      myWhere.push(`(poi_id IS NULL AND shop_name IN (${namePlaceholders}))`);
      myBinds.push(...shopNames);
    }
    myRows =
      (
        await db
          .prepare(
            `SELECT poi_id, shop_name, overall_score, revisit, created_at
             FROM entries
             WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
               AND (${myWhere.join(' OR ')})
             ORDER BY created_at DESC`
          )
          .bind(...myBinds)
          .all<{
            poi_id: string | null;
            shop_name: string;
            overall_score: number;
            revisit: 'must' | 'maybe' | 'no';
            created_at: number;
          }>()
          .catch(() => ({ results: [] }))
      ).results ?? [];
  }

  for (const poi of pois) {
    const matchedPub = pubRows.filter(
      (r) => r.poi_id === poi.id || r.shop_name.trim() === poi.title.trim()
    );
    const pubSum = matchedPub.reduce((acc, r) => acc + r.overall_score, 0);

    const agg: PlaceStatsAggregation = {
      communityStats: {
        reviewCount: matchedPub.length,
        avgScore:
          matchedPub.length > 0 ? Number((pubSum / matchedPub.length).toFixed(1)) : null,
        topTags: [],
      },
    };

    if (currentUserId) {
      const mine = myRows.filter(
        (r) => r.poi_id === poi.id || (!r.poi_id && r.shop_name.trim() === poi.title.trim())
      );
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

// --- v3.2 Multi-Modal Route Planning (Tencent primary + Amap fallback) ---

export type RouteMode = 'walking' | 'bicycling' | 'transit' | 'driving';

export interface RoutePoint {
  lat: number;
  lng: number;
}

export interface RouteStepItem {
  kind: 'walk' | 'transit' | 'ride' | 'drive';
  instruction: string;
  distance: number;
  durationMin?: number;
  lineName?: string;
  vehicle?: 'SUBWAY' | 'BUS' | 'RAIL';
  stationCount?: number;
  departureStop?: string;
  arrivalStop?: string;
  exitInfo?: string;
}

export interface RouteSegmentPath {
  kind: 'walk' | 'transit' | 'ride' | 'drive';
  label?: string;
  points: RoutePoint[];
}

export interface PlaceRouteResponse {
  mode: RouteMode;
  provider: 'tencent' | 'amap';
  distance: number;
  durationMin: number;
  fareYuan?: number;
  walkingDistance?: number;
  summary: string;
  origin: RoutePoint;
  destination: RoutePoint;
  steps: RouteStepItem[];
  segments: RouteSegmentPath[];
  notice?: string;
}

function downsamplePoints(points: RoutePoint[], maxPoints = 220): RoutePoint[] {
  if (points.length <= maxPoints) return points;
  const stride = (points.length - 1) / (maxPoints - 1);
  const out: RoutePoint[] = [];
  for (let i = 0; i < maxPoints - 1; i += 1) {
    out.push(points[Math.round(i * stride)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

function decompressTencentPolyline(raw?: number[]): RoutePoint[] {
  if (!Array.isArray(raw) || raw.length < 2) return [];
  const coors = raw.slice();
  for (let i = 2; i < coors.length; i += 1) {
    coors[i] = Number(coors[i - 2]) + Number(coors[i]) / 1_000_000;
  }
  const points: RoutePoint[] = [];
  for (let i = 0; i + 1 < coors.length; i += 2) {
    const lat = Number(coors[i]);
    const lng = Number(coors[i + 1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      points.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    }
  }
  return downsamplePoints(points);
}

function parseAmapPolylineStr(polyline?: string): RoutePoint[] {
  if (!polyline) return [];
  const points: RoutePoint[] = [];
  for (const pair of polyline.split(';')) {
    const [lngStr, latStr] = pair.split(',');
    const lng = Number(lngStr);
    const lat = Number(latStr);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      points.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    }
  }
  return downsamplePoints(points);
}

function modeToStepKind(mode: RouteMode): 'walk' | 'ride' | 'drive' {
  if (mode === 'bicycling') return 'ride';
  if (mode === 'driving') return 'drive';
  return 'walk';
}

interface TencentSimpleRouteResponse {
  status: number;
  message?: string;
  result?: {
    routes?: Array<{
      distance?: number;
      duration?: number;
      polyline?: number[];
      steps?: Array<{
        instruction?: string;
        distance?: number;
        road_name?: string;
      }>;
    }>;
  };
}

interface TencentTransitRouteResponse {
  status: number;
  message?: string;
  result?: {
    routes?: Array<{
      distance?: number;
      duration?: number;
      fare?: number;
      steps?: Array<{
        mode?: string;
        distance?: number;
        duration?: number;
        polyline?: number[];
        steps?: Array<{ instruction?: string; distance?: number }>;
        lines?: Array<{
          title?: string;
          vehicle?: string;
          distance?: number;
          duration?: number;
          price?: number;
          station_count?: number;
          polyline?: number[];
          geton?: { title?: string; exit?: { title?: string } };
          getoff?: { title?: string; exit?: { title?: string } };
        }>;
      }>;
    }>;
  };
}

async function queryTencentDirection(
  key: string,
  mode: RouteMode,
  from: RoutePoint,
  to: RoutePoint
): Promise<PlaceRouteResponse | null> {
  const fromStr = `${from.lat.toFixed(6)},${from.lng.toFixed(6)}`;
  const toStr = `${to.lat.toFixed(6)},${to.lng.toFixed(6)}`;
  const url = `https://apis.map.qq.com/ws/direction/v1/${mode}/?from=${fromStr}&to=${toStr}&key=${encodeURIComponent(key)}`;
  const cacheUrl = `https://men-note-cache.local/route/tencent/${mode}?f=${from.lat.toFixed(4)},${from.lng.toFixed(4)}&t=${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;

  if (mode === 'transit') {
    const data = await fetchTencentJson<TencentTransitRouteResponse>(url, cacheUrl, 300);
    if (data.status !== 0 || !data.result?.routes?.length) return null;
    const route = data.result.routes[0];
    const steps: RouteStepItem[] = [];
    const segments: RouteSegmentPath[] = [];
    const lineNames: string[] = [];
    let walkingDistance = 0;
    let computedFare = 0;

    for (const seg of route.steps ?? []) {
      const segMode = (seg.mode || '').toUpperCase();
      if (segMode === 'WALKING') {
        const dist = Math.round(seg.distance ?? 0);
        walkingDistance += dist;
        const pts = decompressTencentPolyline(seg.polyline);
        if (pts.length >= 2) {
          segments.push({ kind: 'walk', label: '步行换乘', points: pts });
        }
        if (dist > 0) {
          const subText = seg.steps?.[0]?.instruction;
          steps.push({
            kind: 'walk',
            instruction:
              subText && seg.steps?.length === 1
                ? subText
                : `步行 ${dist} 米${seg.duration ? `（约 ${Math.max(1, Math.round(seg.duration))} 分钟）` : ''}`,
            distance: dist,
            durationMin: seg.duration ? Math.max(1, Math.round(seg.duration)) : undefined,
          });
        }
      } else if (segMode === 'TRANSIT' && seg.lines?.length) {
        const line = seg.lines[0];
        const title = (line.title || '公交/地铁').trim();
        lineNames.push(title);
        if (typeof line.price === 'number' && line.price > 0) {
          computedFare += line.price;
        }
        const pts = decompressTencentPolyline(line.polyline);
        if (pts.length >= 2) {
          segments.push({ kind: 'transit', label: title, points: pts });
        }
        const rawVehicle = (line.vehicle || '').toUpperCase();
        const vehicle: 'SUBWAY' | 'BUS' | 'RAIL' =
          rawVehicle.includes('SUBWAY') || title.includes('地铁')
            ? 'SUBWAY'
            : rawVehicle.includes('RAIL')
              ? 'RAIL'
              : 'BUS';
        const getonTitle = line.geton?.title || '起点站';
        const getoffTitle = line.getoff?.title || '下车站';
        const getonExit = line.geton?.exit?.title ? `（${line.geton.exit.title}进）` : '';
        const getoffExit = line.getoff?.exit?.title ? `（${line.getoff.exit.title}出）` : '';
        const stations = line.station_count ? ` · ${line.station_count}站` : '';
        steps.push({
          kind: 'transit',
          instruction: `乘 ${title}：${getonTitle}${getonExit} → ${getoffTitle}${getoffExit}${stations}`,
          distance: Math.round(line.distance ?? 0),
          durationMin: line.duration ? Math.max(1, Math.round(line.duration)) : undefined,
          lineName: title,
          vehicle,
          stationCount: line.station_count,
          departureStop: getonTitle,
          arrivalStop: getoffTitle,
          exitInfo: line.getoff?.exit?.title || undefined,
        });
      }
    }

    const fareRaw =
      typeof route.fare === 'number' && route.fare > 0
        ? route.fare
        : computedFare > 0
          ? computedFare
          : undefined;
    // Tencent transit price is sometimes in fen (>= 100) or yuan; normalize conservatively
    const fareYuan =
      fareRaw !== undefined ? Number((fareRaw >= 100 ? fareRaw / 100 : fareRaw).toFixed(1)) : undefined;

    const summary =
      lineNames.length > 0
        ? `${lineNames.join(' → ')}${walkingDistance > 0 ? ` · 步行 ${walkingDistance}m` : ''}`
        : `全程约 ${Math.round(route.distance ?? 0)} 米`;

    return {
      mode: 'transit',
      provider: 'tencent',
      distance: Math.round(route.distance ?? 0),
      durationMin: Math.max(1, Math.round(route.duration ?? 1)),
      fareYuan,
      walkingDistance,
      summary,
      origin: from,
      destination: to,
      steps,
      segments,
    };
  }

  const data = await fetchTencentJson<TencentSimpleRouteResponse>(url, cacheUrl, 300);
  if (data.status !== 0 || !data.result?.routes?.length) return null;
  const route = data.result.routes[0];
  const kind = modeToStepKind(mode);
  const points = decompressTencentPolyline(route.polyline);
  const steps: RouteStepItem[] = (route.steps ?? [])
    .filter((s) => Boolean(s.instruction))
    .map((s) => ({
      kind,
      instruction: s.instruction!.trim(),
      distance: Math.round(s.distance ?? 0),
    }));

  const mainRoads = Array.from(
    new Set((route.steps ?? []).map((s) => (s.road_name || '').trim()).filter(Boolean))
  ).slice(0, 2);
  const summary =
    mainRoads.length > 0
      ? `途经 ${mainRoads.join('、')}`
      : mode === 'walking'
        ? '推荐步行直达'
        : mode === 'bicycling'
          ? '推荐骑行路线'
          : '推荐驾车路线';

  return {
    mode,
    provider: 'tencent',
    distance: Math.round(route.distance ?? 0),
    durationMin: Math.max(1, Math.round(route.duration ?? 1)),
    summary,
    origin: from,
    destination: to,
    steps,
    segments: points.length >= 2 ? [{ kind, points }] : [],
  };
}

async function queryAmapDirectionFallback(
  key: string,
  mode: RouteMode,
  from: RoutePoint,
  to: RoutePoint,
  city?: string
): Promise<PlaceRouteResponse | null> {
  const origin = `${from.lng.toFixed(6)},${from.lat.toFixed(6)}`;
  const dest = `${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  const cacheUrl = `https://men-note-cache.local/route/amap/${mode}?f=${from.lat.toFixed(4)},${from.lng.toFixed(4)}&t=${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;

  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  if (cache) {
    const hit = await cache.match(cacheUrl).catch(() => undefined);
    if (hit) return (await hit.json()) as PlaceRouteResponse;
  }

  let url = '';
  if (mode === 'walking') {
    url = `https://restapi.amap.com/v3/direction/walking?origin=${origin}&destination=${dest}&key=${encodeURIComponent(key)}`;
  } else if (mode === 'driving') {
    url = `https://restapi.amap.com/v3/direction/driving?origin=${origin}&destination=${dest}&extensions=base&key=${encodeURIComponent(key)}`;
  } else if (mode === 'bicycling') {
    url = `https://restapi.amap.com/v4/direction/bicycling?origin=${origin}&destination=${dest}&key=${encodeURIComponent(key)}`;
  } else {
    const cityName = (city || '上海').replace(/市$/, '');
    url = `https://restapi.amap.com/v3/direction/transit/integrated?origin=${origin}&destination=${dest}&city=${encodeURIComponent(cityName)}&key=${encodeURIComponent(key)}`;
  }

  let raw: Record<string, unknown>;
  try {
    const res = await fetchJsonHardTimeout<Record<string, unknown>>(url, 2600);
    if (!res.ok) return null;
    raw = res.data;
  } catch {
    return null;
  }

  let result: PlaceRouteResponse | null = null;

  if (mode === 'bicycling') {
    const dataObj = raw.data as { paths?: Array<{ distance?: number; duration?: number; steps?: Array<{ instruction?: string; distance?: number; polyline?: string }> }> } | undefined;
    const path = dataObj?.paths?.[0];
    if (raw.errcode === 0 && path) {
      const allPts: RoutePoint[] = [];
      const steps: RouteStepItem[] = [];
      for (const s of path.steps ?? []) {
        if (s.instruction) {
          steps.push({ kind: 'ride', instruction: s.instruction, distance: Math.round(Number(s.distance ?? 0)) });
        }
        allPts.push(...parseAmapPolylineStr(s.polyline));
      }
      result = {
        mode: 'bicycling',
        provider: 'amap',
        distance: Math.round(Number(path.distance ?? 0)),
        durationMin: Math.max(1, Math.round(Number(path.duration ?? 60) / 60)),
        summary: '高德推荐骑行路线',
        origin: from,
        destination: to,
        steps,
        segments: allPts.length >= 2 ? [{ kind: 'ride', points: downsamplePoints(allPts) }] : [],
      };
    }
  } else if (mode === 'transit') {
    const routeObj = raw.route as {
      transits?: Array<{
        cost?: string;
        duration?: string;
        distance?: string;
        walking_distance?: string;
        segments?: Array<{
          walking?: { distance?: string; steps?: Array<{ instruction?: string; distance?: string; polyline?: string }> };
          bus?: {
            buslines?: Array<{
              name?: string;
              type?: string;
              via_num?: string;
              distance?: string;
              duration?: string;
              polyline?: string;
              departure_stop?: { name?: string };
              arrival_stop?: { name?: string };
            }>;
          };
          exit?: { name?: string };
        }>;
      }>;
    } | undefined;
    const transit = routeObj?.transits?.[0];
    if (raw.status === '1' && transit) {
      const steps: RouteStepItem[] = [];
      const segments: RouteSegmentPath[] = [];
      const lineNames: string[] = [];
      for (const seg of transit.segments ?? []) {
        const walkDist = Math.round(Number(seg.walking?.distance ?? 0));
        if (walkDist > 0 && seg.walking?.steps?.length) {
          const wPts: RoutePoint[] = [];
          for (const ws of seg.walking.steps) wPts.push(...parseAmapPolylineStr(ws.polyline));
          if (wPts.length >= 2) segments.push({ kind: 'walk', label: '步行', points: downsamplePoints(wPts) });
          steps.push({
            kind: 'walk',
            instruction: `步行 ${walkDist} 米`,
            distance: walkDist,
          });
        }
        const bl = seg.bus?.buslines?.[0];
        if (bl) {
          const lineName = (bl.name || '公交/地铁').split('(')[0].trim();
          lineNames.push(lineName);
          const bPts = parseAmapPolylineStr(bl.polyline);
          if (bPts.length >= 2) segments.push({ kind: 'transit', label: lineName, points: bPts });
          const isSubway = (bl.type || '').includes('地铁') || lineName.includes('地铁');
          const exitLabel = seg.exit?.name ? `（${seg.exit.name}出）` : '';
          const stations = Number(bl.via_num ?? 0) + 1;
          steps.push({
            kind: 'transit',
            instruction: `乘 ${lineName}：${bl.departure_stop?.name || '上车站'} → ${bl.arrival_stop?.name || '下车站'}${exitLabel} · ${stations}站`,
            distance: Math.round(Number(bl.distance ?? 0)),
            durationMin: bl.duration ? Math.max(1, Math.round(Number(bl.duration) / 60)) : undefined,
            lineName,
            vehicle: isSubway ? 'SUBWAY' : 'BUS',
            stationCount: stations,
            departureStop: bl.departure_stop?.name,
            arrivalStop: bl.arrival_stop?.name,
            exitInfo: seg.exit?.name || undefined,
          });
        }
      }
      const fareNum = Number(transit.cost);
      const walkingDistance = Math.round(Number(transit.walking_distance ?? 0));
      result = {
        mode: 'transit',
        provider: 'amap',
        distance: Math.round(Number(transit.distance ?? walkingDistance)),
        durationMin: Math.max(1, Math.round(Number(transit.duration ?? 60) / 60)),
        fareYuan: Number.isFinite(fareNum) && fareNum > 0 ? fareNum : undefined,
        walkingDistance,
        summary:
          lineNames.length > 0
            ? `${lineNames.join(' → ')}${walkingDistance > 0 ? ` · 步行 ${walkingDistance}m` : ''}`
            : '公共交通路线',
        origin: from,
        destination: to,
        steps,
        segments,
      };
    }
  } else {
    const routeObj = raw.route as {
      paths?: Array<{
        distance?: string;
        duration?: string;
        steps?: Array<{ instruction?: string; distance?: string; polyline?: string }>;
      }>;
    } | undefined;
    const path = routeObj?.paths?.[0];
    if (raw.status === '1' && path) {
      const kind = modeToStepKind(mode);
      const allPts: RoutePoint[] = [];
      const steps: RouteStepItem[] = [];
      for (const s of path.steps ?? []) {
        if (s.instruction) {
          steps.push({ kind, instruction: s.instruction, distance: Math.round(Number(s.distance ?? 0)) });
        }
        allPts.push(...parseAmapPolylineStr(s.polyline));
      }
      result = {
        mode,
        provider: 'amap',
        distance: Math.round(Number(path.distance ?? 0)),
        durationMin: Math.max(1, Math.round(Number(path.duration ?? 60) / 60)),
        summary: mode === 'walking' ? '高德推荐步行路线' : '高德推荐驾车路线',
        origin: from,
        destination: to,
        steps,
        segments: allPts.length >= 2 ? [{ kind, points: downsamplePoints(allPts) }] : [],
      };
    }
  }

  if (result && cache) {
    cache
      .put(
        cacheUrl,
        new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
        })
      )
      .catch(() => undefined);
  }
  return result;
}

export async function queryPlaceRoute(opts: {
  tencentKey?: string;
  amapKey?: string;
  mode: RouteMode;
  from: RoutePoint;
  to: RoutePoint;
  city?: string;
}): Promise<PlaceRouteResponse | null> {
  if (opts.tencentKey) {
    try {
      const res = await queryTencentDirection(opts.tencentKey, opts.mode, opts.from, opts.to);
      if (res) return res;
    } catch {
      // Fall through to Amap fallback
    }
  }

  if (opts.amapKey) {
    const res = await queryAmapDirectionFallback(
      opts.amapKey,
      opts.mode,
      opts.from,
      opts.to,
      opts.city
    );
    if (res) return res;
  }

  // If transit has no route (usually very short distance), gracefully return walking route
  if (opts.mode === 'transit') {
    const walkRes = await queryPlaceRoute({
      ...opts,
      mode: 'walking',
    });
    if (walkRes) {
      return {
        ...walkRes,
        notice: '距离很近无需换乘，已为你展示步行路线',
      };
    }
  }

  return null;
}
