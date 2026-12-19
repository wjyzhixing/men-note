import type {
  CloudUser,
  ExternalAmapInfo,
  ExternalBaiduInfo,
  LocationSuggestion,
  MapClientConfig,
  NearbyPlace,
  NoodleEntry,
  NotePolishResponse,
  PlaceReviewsResponse,
  PlaceRouteResponse,
  PublicContribution,
  PublicContributionScope,
  ResolvedLocation,
  RouteMode,
  ServerHealthCapabilities,
  SyncV2Op,
  VisionRecognizeResult,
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
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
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
  } catch (err) {
    if (
      (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      throw err;
    }
    throw new ApiError('无法连接云端服务器，请检查网络或确认后端已启动', 0);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    const code =
      typeof (data as { code?: string }).code === 'string'
        ? (data as { code: string }).code
        : undefined;
    throw new ApiError(msg, res.status, code);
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

// --- v3.4 R3 Sync v2 & R1 Public Contributions API ---
export interface SyncV2AppliedAck {
  opId: string;
  entityType: 'entry' | 'wish' | 'contribution';
  entityId: string;
  action: SyncV2Op['action'];
  localRev: number;
  serverVersion: number;
  changeSeq: number;
}

export interface SyncV2ServerConflict {
  opId: string;
  entityType: 'entry' | 'wish';
  entityId: string;
  action: SyncV2Op['action'];
  localRev: number;
  reason: 'version_mismatch' | 'trashed_on_server' | 'purged_on_server';
  serverVersion: number;
  serverRecord: NoodleEntry | WishItem;
}

export interface SyncV2Response {
  serverTime: number;
  storage: 'r2' | 'd1' | 'disk';
  nextCursor: number;
  hasMore: boolean;
  applied: SyncV2AppliedAck[];
  conflicts: SyncV2ServerConflict[];
  entries: NoodleEntry[];
  wishes: WishItem[];
  contributions: PublicContribution[];
  legacyPendingCount: number;
}

export function apiSyncV2(
  token: string,
  payload: { cursor: number; limit?: number; ops: SyncV2Op[] },
  signal?: AbortSignal
): Promise<SyncV2Response> {
  return apiRequest<SyncV2Response>(
    '/api/sync/v2',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
    token
  );
}

export interface LegacyPendingReviewItem {
  id: string;
  noodleName: string;
  shopName: string;
  poiId?: string;
  overallScore: number;
  eatenAt: string;
}

export function apiListMyContributions(token: string): Promise<{
  active: PublicContribution[];
  revoked: PublicContribution[];
  legacyPending: LegacyPendingReviewItem[];
}> {
  return apiRequest('/api/contributions/mine', { method: 'GET' }, token);
}

export function apiPublishContribution(
  token: string,
  payload: {
    entryId: string;
    scope: PublicContributionScope;
    shortComment?: string;
    poiId?: string;
    shopName?: string;
    noodleName?: string;
    category?: string;
    overallScore?: number;
    sourcePhotoUrl?: string;
    photoDataUrl?: string;
    keepExistingPhoto?: boolean;
  }
): Promise<{ contribution: PublicContribution }> {
  return apiRequest(
    '/api/contributions',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export function apiRevokeContribution(
  token: string,
  entryId: string
): Promise<{ ok: boolean; revoked: boolean }> {
  return apiRequest(
    `/api/contributions/${encodeURIComponent(entryId)}/revoke`,
    { method: 'POST' },
    token
  );
}

export function apiRevokeAllContributions(
  token: string
): Promise<{ ok: boolean; revokedCount: number }> {
  return apiRequest('/api/contributions/revoke-all', { method: 'POST' }, token);
}

export function apiDismissLegacyReviews(
  token: string,
  entryIds?: string[]
): Promise<{ ok: boolean; cleared: number }> {
  return apiRequest(
    '/api/contributions/dismiss-legacy',
    {
      method: 'POST',
      body: JSON.stringify({ entryIds }),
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

// --- v3.6 Server Capabilities, Opt-in Vision Recognize & Opt-in Note Polish ---
export function apiServerHealth(): Promise<ServerHealthCapabilities> {
  return apiRequest<ServerHealthCapabilities>(`/api/health?_t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
  });
}

export function apiVisionRecognize(
  payload: { imageDataUrl: string; requestId: string; locale?: string },
  token?: string,
  signal?: AbortSignal
): Promise<VisionRecognizeResult> {
  return apiRequest<VisionRecognizeResult>(
    '/api/ai/vision-recognize',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
    token
  );
}

export function apiPolishNote(
  payload: {
    text: string;
    noodleName?: string;
    category?: string;
    tags?: string[];
    tone?: 'warm' | 'concise';
  },
  token?: string,
  signal?: AbortSignal
): Promise<NotePolishResponse> {
  return apiRequest<NotePolishResponse>(
    '/api/ai/polish-note',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
    token
  );
}

// --- v4.1 F9 Opt-in Illustrated Home Cover ---
export function apiGenerateCoverImage(
  payload: { requestId: string; imageDataUrl: string },
  token?: string,
  signal?: AbortSignal
): Promise<import('../types/noodle').CoverImageGenerateResult> {
  return apiRequest(
    '/api/ai/cover-image',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    },
    token
  );
}

// --- v4.0 F6 Taste Preferences Sync ---
export function apiGetTastePrefs(
  token: string
): Promise<{ prefs: Partial<import('../types/noodle').UserTastePreferences> | null; updatedAt: number | null }> {
  return apiRequest('/api/preferences/taste', { method: 'GET', cache: 'no-store' }, token);
}

export function apiSaveTastePrefs(
  prefs: import('../types/noodle').UserTastePreferences,
  token: string
): Promise<{ prefs: import('../types/noodle').UserTastePreferences; updatedAt: number }> {
  return apiRequest(
    '/api/preferences/taste',
    { method: 'PUT', body: JSON.stringify({ prefs }) },
    token
  );
}

// --- v4.0 F7 Friend Meetup & Time-Limited Voting ---
const MEETUP_VOTER_PREFIX = 'men-note:meetup-voter:v1:';

export function getOrCreateMeetupVoterToken(eventId: string): string {
  const key = `${MEETUP_VOTER_PREFIX}${eventId}`;
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, token);
    return token;
  } catch {
    return `fallback-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  }
}

export function apiListMyMeetups(
  token: string
): Promise<{ events: import('../types/noodle').MeetupEventSummary[] }> {
  return apiRequest('/api/meetups/mine', { method: 'GET', cache: 'no-store' }, token);
}

export function apiCreateMeetup(
  payload: {
    title: string;
    area?: string;
    mealAt: number;
    budgetHint?: string;
    candidates: import('../types/noodle').MeetupCandidateSnapshot[];
  },
  token: string
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  return apiRequest(
    '/api/meetups',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
}

export function apiGetMeetup(
  eventId: string,
  opts: { shareToken?: string; voterToken?: string; authToken?: string }
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  const qs = new URLSearchParams();
  if (opts.shareToken) qs.set('t', opts.shareToken);
  const headers: Record<string, string> = {};
  if (opts.voterToken) headers['X-Meetup-Voter'] = opts.voterToken;
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest(
    `/api/meetups/${encodeURIComponent(eventId)}${suffix}`,
    { method: 'GET', cache: 'no-store', headers },
    opts.authToken
  );
}

export function apiVoteMeetup(
  eventId: string,
  payload: { shareToken?: string; voterToken: string; candidateId: string },
  authToken?: string
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  return apiRequest(
    `/api/meetups/${encodeURIComponent(eventId)}/vote`,
    {
      method: 'POST',
      headers: { 'X-Meetup-Voter': payload.voterToken },
      body: JSON.stringify(payload),
    },
    authToken
  );
}

export function apiCloseMeetupVoting(
  eventId: string,
  token: string
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  return apiRequest(
    `/api/meetups/${encodeURIComponent(eventId)}/close-voting`,
    { method: 'POST' },
    token
  );
}

export function apiDecideMeetup(
  eventId: string,
  candidateId: string,
  token: string
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  return apiRequest(
    `/api/meetups/${encodeURIComponent(eventId)}/decide`,
    { method: 'POST', body: JSON.stringify({ candidateId }) },
    token
  );
}

export function apiRevokeMeetup(
  eventId: string,
  token: string
): Promise<{ event: import('../types/noodle').MeetupEventPublic }> {
  return apiRequest(
    `/api/meetups/${encodeURIComponent(eventId)}/revoke`,
    { method: 'POST' },
    token
  );
}
