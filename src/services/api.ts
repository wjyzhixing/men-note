import type {
  CloudUser,
  ExternalAmapInfo,
  ExternalBaiduInfo,
  LocationSuggestion,
  MapClientConfig,
  NearbyPlace,
  NoodleEntry,
  PlaceReviewsResponse,
  PlaceRouteResponse,
  ResolvedLocation,
  RouteMode,
  WishItem,
} from '../types/noodle';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError('无法连接云端服务器，请检查网络或确认后端已启动', 0);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export interface AuthResponse {
  token: string;
  storage: 'r2' | 'd1' | 'disk';
  user: CloudUser;
}

export function apiRegister(payload: {
  username: string;
  password: string;
  nickname?: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiLogin(payload: {
  username: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiMe(token: string): Promise<{ user: CloudUser; storage: 'r2' | 'd1' | 'disk' }> {
  return apiRequest('/api/auth/me', { method: 'GET' }, token);
}

export function apiLogout(token: string): Promise<{ ok: boolean }> {
  return apiRequest('/api/auth/logout', { method: 'POST' }, token);
}

export function apiUploadDataUrl(
  token: string,
  dataUrl: string
): Promise<{ id: string; url: string; backend: 'r2' | 'd1' | 'disk' }> {
  return apiRequest(
    '/api/uploads',
    {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    },
    token
  );
}

export interface SyncResponse {
  serverTime: number;
  storage: 'r2' | 'd1' | 'disk';
  entries: NoodleEntry[];
  wishes: WishItem[];
}

export function apiSync(
  token: string,
  payload: {
    since: number;
    entries: NoodleEntry[];
    wishes: WishItem[];
  }
): Promise<SyncResponse> {
  return apiRequest<SyncResponse>(
    '/api/sync',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

// --- Tencent LBS Places & Reviews API ---
export function apiRegeoLocation(coords?: {
  lat: number;
  lng: number;
  coordType?: 'wgs84' | 'gcj02';
}): Promise<ResolvedLocation> {
  const params = new URLSearchParams();
  if (coords) {
    params.set('lat', String(coords.lat));
    params.set('lng', String(coords.lng));
    params.set('coordType', coords.coordType ?? 'wgs84');
  }
  const qs = params.toString();
  return apiRequest<ResolvedLocation>(`/api/places/regeo${qs ? `?${qs}` : ''}`, {
    method: 'GET',
  });
}

export function apiSearchLocations(
  address: string,
  region?: string
): Promise<{ items: LocationSuggestion[] }> {
  const params = new URLSearchParams({ address });
  if (region) params.set('region', region);
  return apiRequest<{ items: LocationSuggestion[] }>(
    `/api/places/geocode?${params.toString()}`,
    { method: 'GET' }
  );
}

export interface NearbyPlacesResponse {
  count: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  center: { lat: number; lng: number };
  amapPending?: boolean;
  places: NearbyPlace[];
}

export function apiNearbyPlaces(
  params: {
    lat: number;
    lng: number;
    coordType?: 'gcj02' | 'wgs84';
    keyword?: string;
    mode?: 'noodle' | 'all';
    radius?: number;
    page?: number;
    pageSize?: number;
  },
  token?: string
): Promise<NearbyPlacesResponse> {
  const qs = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    coordType: params.coordType ?? 'gcj02',
    mode: params.mode ?? 'noodle',
    radius: String(params.radius ?? 2000),
    page: String(params.page ?? 1),
    pageSize: String(params.pageSize ?? 15),
  });
  if (params.keyword?.trim()) {
    qs.set('keyword', params.keyword.trim());
  }
  return apiRequest<NearbyPlacesResponse>(`/api/places/nearby?${qs.toString()}`, {
    method: 'GET',
  }, token);
}

export function apiEnrichNearbyAmap(params: {
  lat: number;
  lng: number;
  keyword?: string;
  mode?: 'noodle' | 'all';
  radius?: number;
  page?: number;
  items: Array<{ id: string; title: string; lat: number; lng: number }>;
}): Promise<{
  matched: Record<string, ExternalAmapInfo>;
  baiduMatched?: Record<string, ExternalBaiduInfo>;
}> {
  return apiRequest<{
    matched: Record<string, ExternalAmapInfo>;
    baiduMatched?: Record<string, ExternalBaiduInfo>;
  }>('/api/places/amap-enrich', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function apiPlaceReviews(
  poiId: string,
  options?: {
    shopName?: string;
    lat?: number;
    lng?: number;
    needAmap?: boolean;
    needBaidu?: boolean;
  },
  token?: string
): Promise<PlaceReviewsResponse> {
  const qs = new URLSearchParams();
  if (options?.shopName) qs.set('shopName', options.shopName);
  if ((options?.needAmap || options?.needBaidu) && options.lat !== undefined && options.lng !== undefined) {
    if (options.needAmap) qs.set('needAmap', '1');
    if (options.needBaidu) qs.set('needBaidu', '1');
    qs.set('lat', String(options.lat));
    qs.set('lng', String(options.lng));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<PlaceReviewsResponse>(
    `/api/places/${encodeURIComponent(poiId)}/reviews${suffix}`,
    { method: 'GET' },
    token
  );
}

let cachedMapConfigPromise: Promise<MapClientConfig> | null = null;

export function apiMapConfig(): Promise<MapClientConfig> {
  if (!cachedMapConfigPromise) {
    cachedMapConfigPromise = apiRequest<MapClientConfig>('/api/config/map', {
      method: 'GET',
    }).catch((err) => {
      cachedMapConfigPromise = null;
      throw err;
    });
  }
  return cachedMapConfigPromise;
}

const ROUTE_CACHE = new Map<string, { ts: number; data: PlaceRouteResponse }>();
const ROUTE_CACHE_TTL_MS = 10 * 60 * 1000;

export async function apiPlaceRoute(params: {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  mode: RouteMode;
  city?: string;
}): Promise<PlaceRouteResponse> {
  const key = `${params.mode}:${params.fromLat.toFixed(4)},${params.fromLng.toFixed(4)}->${params.toLat.toFixed(4)},${params.toLng.toFixed(4)}`;
  const cached = ROUTE_CACHE.get(key);
  if (cached && Date.now() - cached.ts < ROUTE_CACHE_TTL_MS) {
    return cached.data;
  }

  const qs = new URLSearchParams({
    fromLat: String(params.fromLat),
    fromLng: String(params.fromLng),
    toLat: String(params.toLat),
    toLng: String(params.toLng),
    mode: params.mode,
  });
  if (params.city) qs.set('city', params.city);

  const data = await apiRequest<PlaceRouteResponse>(`/api/places/route?${qs.toString()}`, {
    method: 'GET',
  });
  if (ROUTE_CACHE.size > 60) ROUTE_CACHE.clear();
  ROUTE_CACHE.set(key, { ts: Date.now(), data });
  return data;
}
