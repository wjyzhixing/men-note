import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import {
  createSession,
  hashPassword,
  resolveSessionUser,
  verifyPassword,
} from './auth';
import { runAiRecommendWorkflow } from './ai/workflow';
import type { AiRecommendRequest, AiSseEvent } from './ai/types';
import {
  handleNotePolish,
  handleVisionRecognize,
  isNotePolishEnabled,
  isVisionServiceEnabled,
  type NotePolishPayload,
  type VisionRecognizePayload,
} from './ai/vision';
import {
  getCoverImageHost,
  handleCoverImageGenerate,
  isCoverImageServiceEnabled,
  type CoverImageRequestPayload,
} from './ai/coverImage';
import {
  aggregatePlaceStatsFromD1,
  maskNickname,
  matchAmapPoi,
  matchBaiduPoi,
  queryAmapNearby,
  queryAmapSingleShop,
  queryBaiduNearby,
  queryBaiduSingleShop,
  queryPlaceRoute,
  queryTencentIpLocation,
  queryTencentNearby,
  queryTencentRegeo,
  queryTencentSuggestions,
  wgs84ToGcj02,
  type RouteMode,
} from './places';
import {
  dismissLegacyReviews,
  listAllContributionsAndLegacy,
  publishContribution,
  revokeAllContributions,
  revokeContributionForEntry,
} from './contributions';
import { getPhotoMedia, parseDataUrlImage, putPhotoMedia } from './storage';
import { allocateNextSeq, processSyncV2 } from './syncV2';
import {
  closeMeetupVotingD1,
  createMeetupD1,
  decideMeetupD1,
  getMeetupPublicD1,
  getUserTastePrefsD1,
  isMeetupFeatureEnabled,
  listMyMeetupsD1,
  revokeMeetupD1,
  saveUserTastePrefsD1,
  voteMeetupD1,
} from './meetup';
import type {
  AuthUser,
  PublicContributionScope,
  SyncEntryPayload,
  SyncV2Op,
  SyncWishPayload,
  WorkerBindings,
} from './types';

type AppVariables = {
  user: AuthUser;
  tokenHash: string;
};

type AppEnv = {
  Bindings: WorkerBindings;
  Variables: AppVariables;
};

const app = new Hono<AppEnv>();

app.use(
  '/api/*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Meetup-Voter'],
  })
);

// Health check
app.get('/api/health', (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  return c.json({
    ok: true,
    service: 'men-note-worker',
    protocolVersion: '4.1',
    appVersion: '4.1.0',
    capabilities: {
      syncV2: true,
      contributions: true,
      trash: true,
      strictAi: true,
      footprints: true,
      smartWish: true,
      shopArchive: true,
      quickEntry: true,
      timeJournal: true,
      visionRecognize: isVisionServiceEnabled(c.env),
      notePolish: isNotePolishEnabled(c.env),
      coverImage: isCoverImageServiceEnabled(c.env),
      coverImageHost: getCoverImageHost(c.env),
      tasteProfile: true,
      meetupVote: isMeetupFeatureEnabled(c.env.MEETUP_ENABLED),
      passport: true,
    },
    storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
    lbsEnabled: Boolean(c.env.TENCENT_LBS_KEY),
    amapEnabled: Boolean(c.env.AMAP_WEB_KEY),
    baiduEnabled: c.env.BAIDU_ENABLED === '1' && Boolean(c.env.BAIDU_LBS_AK),
    mapEnabled: Boolean(c.env.AMAP_JS_KEY && c.env.AMAP_JS_SECURITY_CODE),
    aiEnabled: Boolean((c.env.AI_BASE_URL && c.env.AI_API_KEY) || c.env.AI),
    time: Date.now(),
  });
});

// Runtime safe Amap JS API 2.0 config (never exposes AMAP_JS_SECURITY_CODE to browser)
app.get('/api/config/map', (c) => {
  const mapEnabled = Boolean(c.env.AMAP_JS_KEY && c.env.AMAP_JS_SECURITY_CODE);
  c.header('Cache-Control', 'public, max-age=300');
  return c.json({
    mapEnabled,
    amapJsKey: mapEnabled ? c.env.AMAP_JS_KEY : null,
    serviceHostPath: '/_AMapService',
  });
});

// Official Amap JS API 2.0 security proxy: injects jscode server-side so secret never leaves Worker
app.all('/_AMapService/*', async (c) => {
  const jscode = c.env.AMAP_JS_SECURITY_CODE;
  if (!jscode) {
    return c.json({ error: 'Map security proxy not configured' }, 503);
  }

  const incomingUrl = new URL(c.req.url);
  const subPath = incomingUrl.pathname.replace(/^\/_AMapService/, '') || '/';
  if (subPath.includes('..') || !/^\/(v3|v4|v5|service)\//.test(subPath)) {
    return c.json({ error: 'Forbidden proxy path' }, 403);
  }

  const upstreamHost = subPath.startsWith('/v4/map/styles')
    ? 'https://webapi.amap.com'
    : 'https://restapi.amap.com';
  const targetUrl = new URL(`${upstreamHost}${subPath}`);
  incomingUrl.searchParams.forEach((value, key) => {
    if (key !== 'jscode') targetUrl.searchParams.append(key, value);
  });
  targetUrl.searchParams.set('jscode', jscode);

  const method = c.req.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers: {
      'User-Agent': 'MenNote-AMapProxy/3.2',
    },
  };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = await c.req.arrayBuffer();
    const ct = c.req.header('Content-Type');
    if (ct) (init.headers as Record<string, string>)['Content-Type'] = ct;
  }

  try {
    const upstreamResp = await fetch(targetUrl.toString(), init);
    const respHeaders = new Headers();
    const contentType = upstreamResp.headers.get('Content-Type');
    if (contentType) respHeaders.set('Content-Type', contentType);
    const cacheControl = upstreamResp.headers.get('Cache-Control');
    if (cacheControl) respHeaders.set('Cache-Control', cacheControl);
    respHeaders.set('Access-Control-Allow-Origin', '*');

    return new Response(upstreamResp.body, {
      status: upstreamResp.status,
      headers: respHeaders,
    });
  } catch {
    return c.json({ error: 'AMap upstream unreachable' }, 502);
  }
});

// Lightweight daily per-caller quota guard to protect AI credits on public endpoints
const AI_RATE_BUCKET = new Map<string, { day: string; count: number }>();
function checkAiDailyQuota(key: string, limit: number): boolean {
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const existing = AI_RATE_BUCKET.get(key);
  if (!existing || existing.day !== day) {
    if (AI_RATE_BUCKET.size > 500) AI_RATE_BUCKET.clear();
    AI_RATE_BUCKET.set(key, { day, count: 1 });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

// --- Tencent LBS Places & Community Reviews ---
app.get('/api/places/regeo', async (c) => {
  const key = c.env.TENCENT_LBS_KEY;
  if (!key) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }

  const latParam = c.req.query('lat');
  const lngParam = c.req.query('lng');
  const coordType = (c.req.query('coordType') || 'wgs84').toLowerCase();

  try {
    if (latParam && lngParam) {
      const rawLat = Number(latParam);
      const rawLng = Number(lngParam);
      if (Number.isNaN(rawLat) || Number.isNaN(rawLng)) {
        return c.json({ error: '无效的经纬度坐标' }, 400);
      }
      const gcj = coordType === 'gcj02' ? { lat: rawLat, lng: rawLng } : wgs84ToGcj02(rawLat, rawLng);
      const info = await queryTencentRegeo(key, gcj.lat, gcj.lng);
      return c.json({ ...info, source: 'gps' });
    }

    const clientIp =
      c.req.header('CF-Connecting-IP') ||
      c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
    const info = await queryTencentIpLocation(key, clientIp);
    return c.json({ ...info, source: 'ip' });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '位置解析失败，请稍后重试' },
      502
    );
  }
});

app.get('/api/places/geocode', async (c) => {
  const key = c.env.TENCENT_LBS_KEY;
  if (!key) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }

  const address = (c.req.query('address') || c.req.query('keyword') || '').trim();
  const region = (c.req.query('region') || '').trim() || undefined;
  if (!address) {
    return c.json({ error: '请输入商圈、地铁站或地名' }, 400);
  }

  try {
    const items = await queryTencentSuggestions(key, address, region);
    return c.json({ items });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '商圈搜索失败' },
      502
    );
  }
});

app.get('/api/places/nearby', async (c) => {
  const key = c.env.TENCENT_LBS_KEY;
  if (!key) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }

  const rawLat = Number(c.req.query('lat'));
  const rawLng = Number(c.req.query('lng'));
  if (Number.isNaN(rawLat) || Number.isNaN(rawLng)) {
    return c.json({ error: '缺少有效的经纬度坐标' }, 400);
  }

  const coordType = (c.req.query('coordType') || 'gcj02').toLowerCase();
  const gcj = coordType === 'gcj02' ? { lat: rawLat, lng: rawLng } : wgs84ToGcj02(rawLat, rawLng);
  const keyword = (c.req.query('keyword') || '').trim();
  const mode = c.req.query('mode') === 'all' ? 'all' : 'noodle';
  const radius = Math.min(10000, Math.max(200, Number(c.req.query('radius') || 2000)));
  const page = Math.max(1, Math.min(10, Number(c.req.query('page') || 1)));
  const pageSize = Math.max(1, Math.min(20, Number(c.req.query('pageSize') || 15)));

  try {
    const tStart = Date.now();
    let tencentMs = 0;
    let amapMs = 0;
    let baiduMs = 0;

    const baiduActive = c.env.BAIDU_ENABLED === '1' && Boolean(c.env.BAIDU_LBS_AK);
    const [searchRes, amapRes, baiduRes, resolvedAuth] = await Promise.all([
      queryTencentNearby(key, {
        lat: gcj.lat,
        lng: gcj.lng,
        keyword,
        mode,
        radius,
        page,
        pageSize,
      }).then((r) => {
        tencentMs = Date.now() - tStart;
        return r;
      }),
      c.env.AMAP_WEB_KEY
        ? queryAmapNearby(c.env.AMAP_WEB_KEY, {
            lat: gcj.lat,
            lng: gcj.lng,
            keyword,
            mode,
            radius,
            page,
            timeoutMs: 1300,
          }).then((r) => {
            amapMs = Date.now() - tStart;
            return r;
          })
        : Promise.resolve({ pois: [], timedOut: false }),
      baiduActive && c.env.BAIDU_LBS_AK
        ? queryBaiduNearby(c.env.BAIDU_LBS_AK, {
            lat: gcj.lat,
            lng: gcj.lng,
            keyword,
            mode,
            radius,
            page,
            timeoutMs: 1300,
          }).then((r) => {
            baiduMs = Date.now() - tStart;
            return r;
          })
        : Promise.resolve({ pois: [], timedOut: false }),
      resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(() => null),
    ]);
    const amapPois = amapRes.pois;
    const baiduPois = baiduRes.pois;

    const tD1 = Date.now();
    const statsMap = await aggregatePlaceStatsFromD1(
      c.env.DB,
      searchRes.items,
      resolvedAuth?.user.id
    );
    const d1Ms = Date.now() - tD1;
    const totalMs = Date.now() - tStart;
    c.header(
      'Server-Timing',
      `tencent;dur=${tencentMs}, amap;dur=${amapMs};desc="pois=${amapPois.length}${amapRes.timedOut ? ',pending' : ''}"${baiduActive ? `, baidu;dur=${baiduMs};desc="pois=${baiduPois.length}"` : ''}, d1;dur=${d1Ms}, total;dur=${totalMs}`
    );

    const places = searchRes.items.map((poi) => {
      const stats = statsMap.get(poi.id) ?? {
        communityStats: { reviewCount: 0, avgScore: null, topTags: [] },
      };
      const amap =
        amapPois.length > 0
          ? matchAmapPoi(poi.title, poi.location.lat, poi.location.lng, amapPois)
          : null;
      const baidu =
        baiduPois.length > 0
          ? matchBaiduPoi(poi.title, poi.location.lat, poi.location.lng, baiduPois)
          : null;
      return {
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
    });

    return c.json({
      count: searchRes.count,
      page,
      pageSize,
      hasMore: page * pageSize < searchRes.count && places.length === pageSize,
      center: gcj,
      amapPending: Boolean(
        ((c.env.AMAP_WEB_KEY && amapRes.timedOut) || (baiduActive && baiduRes.timedOut)) &&
          places.length > 0
      ),
      places,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '搜索附近面馆失败，请稍后重试' },
      502
    );
  }
});

// Background hydration endpoint when initial nearby Amap/Baidu fetch timed out at 1.3s
app.post('/api/places/amap-enrich', async (c) => {
  const baiduActive = c.env.BAIDU_ENABLED === '1' && Boolean(c.env.BAIDU_LBS_AK);
  if (!c.env.AMAP_WEB_KEY && !baiduActive) {
    return c.json({ matched: {}, baiduMatched: {} });
  }
  const body = await c.req
    .json<{
      lat: number;
      lng: number;
      keyword?: string;
      mode?: 'noodle' | 'all';
      radius?: number;
      page?: number;
      items?: Array<{ id: string; title: string; lat: number; lng: number }>;
    }>()
    .catch(() => null);

  if (!body || !Number.isFinite(body.lat) || !Number.isFinite(body.lng) || !Array.isArray(body.items)) {
    return c.json({ matched: {}, baiduMatched: {} });
  }

  const common = {
    lat: body.lat,
    lng: body.lng,
    keyword: (body.keyword || '').trim(),
    mode: (body.mode === 'all' ? 'all' : 'noodle') as 'noodle' | 'all',
    radius: Math.min(10000, Math.max(200, Number(body.radius || 2000))),
    page: Math.max(1, Math.min(10, Number(body.page || 1))),
    timeoutMs: 2500,
  };

  const [amapRes, baiduRes] = await Promise.all([
    c.env.AMAP_WEB_KEY ? queryAmapNearby(c.env.AMAP_WEB_KEY, common) : Promise.resolve({ pois: [], timedOut: false }),
    baiduActive && c.env.BAIDU_LBS_AK ? queryBaiduNearby(c.env.BAIDU_LBS_AK, common) : Promise.resolve({ pois: [], timedOut: false }),
  ]);

  const matched: Record<string, ReturnType<typeof matchAmapPoi>> = {};
  const baiduMatched: Record<string, ReturnType<typeof matchBaiduPoi>> = {};
  for (const item of body.items.slice(0, 25)) {
    if (amapRes.pois.length > 0) {
      const m = matchAmapPoi(item.title, item.lat, item.lng, amapRes.pois);
      if (m) matched[item.id] = m;
    }
    if (baiduRes.pois.length > 0) {
      const b = matchBaiduPoi(item.title, item.lat, item.lng, baiduRes.pois);
      if (b) baiduMatched[item.id] = b;
    }
  }
  return c.json({ matched, baiduMatched });
});

// Multi-modal LBS Route Planning (walking / bicycling / transit / driving)
app.get('/api/places/route', async (c) => {
  if (!c.env.TENCENT_LBS_KEY && !c.env.AMAP_WEB_KEY) {
    return c.json({ error: '服务端尚未配置路线规划位置服务密钥' }, 503);
  }

  const fromLat = Number(c.req.query('fromLat'));
  const fromLng = Number(c.req.query('fromLng'));
  const toLat = Number(c.req.query('toLat'));
  const toLng = Number(c.req.query('toLng'));
  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLng) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLng)
  ) {
    return c.json({ error: '请提供有效的起点和终点经纬度' }, 400);
  }

  const rawMode = (c.req.query('mode') || 'walking').toLowerCase();
  const mode: RouteMode =
    rawMode === 'bicycling' || rawMode === 'transit' || rawMode === 'driving'
      ? rawMode
      : 'walking';
  const city = (c.req.query('city') || '').trim() || undefined;

  const route = await queryPlaceRoute({
    tencentKey: c.env.TENCENT_LBS_KEY,
    amapKey: c.env.AMAP_WEB_KEY,
    mode,
    from: { lat: fromLat, lng: fromLng },
    to: { lat: toLat, lng: toLng },
    city,
  });

  if (!route) {
    return c.json({ error: '暂时无法规划该出行方式路线，可切换步行或打开外部地图导航' }, 502);
  }

  return c.json(route);
});

// --- v3.0 AI Noodle Sommelier (4-stage Workflow + Tools with SSE streaming) ---
app.post('/api/ai/recommend', async (c) => {
  if (!c.env.TENCENT_LBS_KEY) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }

  const body = await c.req.json<Partial<AiRecommendRequest>>().catch(() => null);
  const query = (body?.query || '').trim();
  if (!query) {
    return c.json({ error: '请先告诉我你现在想吃什么口味或心情呀～' }, 400);
  }
  if (
    !body?.location ||
    !Number.isFinite(Number(body.location.lat)) ||
    !Number.isFinite(Number(body.location.lng))
  ) {
    return c.json({ error: '缺少有效定位坐标，请先获取位置或选择一个商圈' }, 400);
  }

  const resolvedAuth = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(
    () => null
  );
  const callerIp = c.req.header('CF-Connecting-IP') || 'anon';
  const rateKey = resolvedAuth ? `u:${resolvedAuth.user.id}` : `ip:${callerIp}`;
  const dailyLimit = resolvedAuth ? 40 : 15;
  if (!checkAiDailyQuota(rateKey, dailyLimit)) {
    return c.json({ error: '今天 AI 选面次数已经用完啦，明天再继续陪你探店哦～' }, 429);
  }

  const normalizedReq: AiRecommendRequest = {
    query: query.slice(0, 200),
    location: {
      lat: Number(body.location.lat),
      lng: Number(body.location.lng),
      city: body.location.city,
      district: body.location.district,
      landmark: body.location.landmark,
    },
    localTime: body.localTime,
    excludePoiIds: Array.isArray(body.excludePoiIds) ? body.excludePoiIds.slice(0, 20) : undefined,
    constraints: Array.isArray(body.constraints) ? body.constraints.slice(0, 12) : undefined,
    tasteSummary: body.disablePersonalization ? undefined : body.tasteSummary,
    disablePersonalization: Boolean(body.disablePersonalization),
    previousContext: body.previousContext,
  };

  const wantsSse =
    (c.req.header('Accept') || '').includes('text/event-stream') &&
    c.req.query('format') !== 'json';

  if (!wantsSse) {
    try {
      const result = await runAiRecommendWorkflow(
        c.env,
        normalizedReq,
        resolvedAuth?.user.id,
        () => undefined
      );
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'AI 选面服务暂时开小差了，请稍后重试' },
        502
      );
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (ev: AiSseEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`)
          );
        } catch {
          // client disconnected
        }
      };
      try {
        await runAiRecommendWorkflow(c.env, normalizedReq, resolvedAuth?.user.id, send);
      } catch (err) {
        send({
          event: 'error',
          data: {
            error: err instanceof Error ? err.message : 'AI 选面服务暂时开小差了，请稍后重试',
          },
        });
      } finally {
        try {
          controller.close();
        } catch {
          // ignore
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    },
  });
});

// --- v3.6 F4 Opt-in Single-Photo Vision Recognition (zero persistence, magic-byte checked) ---
app.post('/api/ai/vision-recognize', async (c) => {
  const body = await c.req.json<VisionRecognizePayload>().catch(() => null);
  const resolvedAuth = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(
    () => null
  );
  const callerIp = c.req.header('CF-Connecting-IP') || 'anon';
  const callerKey = resolvedAuth ? `u:${resolvedAuth.user.id}` : `ip:${callerIp}`;
  const res = await handleVisionRecognize(c.env, callerKey, Boolean(resolvedAuth), body);
  return c.json(res.body, res.status as 200 | 400 | 413 | 429 | 502 | 503 | 504);
});

// --- v3.6 F4 Opt-in Private Note Polishing (polishes user's own text only, zero fabrication) ---
app.post('/api/ai/polish-note', async (c) => {
  const body = await c.req.json<NotePolishPayload>().catch(() => null);
  const res = await handleNotePolish(c.env, body);
  return c.json(res.body, res.status as 200 | 400);
});

// --- v4.1 F9 Opt-in Illustrated Home Cover (single photo -> demo style SVG-like illustration) ---
app.post('/api/ai/cover-image', async (c) => {
  const body = await c.req.json<CoverImageRequestPayload>().catch(() => null);
  const resolvedAuth = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(
    () => null
  );
  const callerIp = c.req.header('CF-Connecting-IP') || 'anon';
  const callerKey = resolvedAuth ? `u:${resolvedAuth.user.id}` : `ip:${callerIp}`;
  const res = await handleCoverImageGenerate(c.env, callerKey, Boolean(resolvedAuth), body);
  return c.json(res.body, res.status as 200 | 400 | 409 | 413 | 429 | 502 | 503 | 504);
});

app.get('/api/places/:poiId/reviews', async (c) => {
  const poiId = c.req.param('poiId');
  const shopName = (c.req.query('shopName') || '').trim();
  const needAmap = c.req.query('needAmap') === '1';
  const needBaidu = c.req.query('needBaidu') === '1';
  const qLat = Number(c.req.query('lat'));
  const qLng = Number(c.req.query('lng'));

  const baiduActive = c.env.BAIDU_ENABLED === '1' && Boolean(c.env.BAIDU_LBS_AK);
  const [resolvedAuth, amapFallback, baiduFallback] = await Promise.all([
    resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(() => null),
    needAmap && c.env.AMAP_WEB_KEY && shopName && Number.isFinite(qLat) && Number.isFinite(qLng)
      ? queryAmapSingleShop(c.env.AMAP_WEB_KEY, { lat: qLat, lng: qLng, shopName })
      : Promise.resolve(null),
    baiduActive && needBaidu && c.env.BAIDU_LBS_AK && shopName && Number.isFinite(qLat) && Number.isFinite(qLng)
      ? queryBaiduSingleShop(c.env.BAIDU_LBS_AK, { lat: qLat, lng: qLng, shopName })
      : Promise.resolve(null),
  ]);
  const currentUserId = resolvedAuth?.user.id;

  const contribWhere = shopName ? '(poi_id = ? OR shop_name = ?)' : 'poi_id = ?';
  const contribBinds = shopName ? [poiId, shopName] : [poiId];

  // R1: Public stats & reviews come EXCLUSIVELY from active public_contributions snapshots
  const publicRows =
    (
      await c.env.DB.prepare(
        `SELECT id, user_id, entry_id, poi_id, shop_name, noodle_name, category,
                overall_score, scope, short_comment, public_photo_url, author_label, published_at
         FROM public_contributions
         WHERE revoked_at IS NULL AND ${contribWhere}
         ORDER BY published_at DESC
         LIMIT 50`
      )
        .bind(...contribBinds)
        .all<{
          id: string;
          user_id: string;
          entry_id: string;
          poi_id: string;
          shop_name: string;
          noodle_name: string;
          category: string;
          overall_score: number;
          scope: 'score_only' | 'short_review';
          short_comment: string;
          public_photo_url: string | null;
          author_label: string;
          published_at: number;
        }>()
    ).results ?? [];

  // Owner's own private entries for this shop (only when logged in, excluding trashed/deleted)
  let myRows: Array<{
    id: string;
    user_id: string;
    nickname: string;
    noodle_name: string;
    shop_name: string;
    category: string;
    overall_score: number;
    revisit: 'must' | 'maybe' | 'no';
    stamp: string | null;
    tags_json: string;
    price: number | null;
    eaten_at: string;
    note: string;
    photos_json: string;
  }> = [];

  if (currentUserId) {
    const myWhere = shopName
      ? '(e.poi_id = ? OR (e.poi_id IS NULL AND e.shop_name = ?))'
      : 'e.poi_id = ?';
    const myBinds = shopName ? [currentUserId, poiId, shopName] : [currentUserId, poiId];
    myRows =
      (
        await c.env.DB.prepare(
          `SELECT e.id, e.user_id, u.nickname, e.noodle_name, e.shop_name, e.category,
                  e.overall_score, e.revisit, e.stamp, e.tags_json,
                  e.price, e.eaten_at, e.note, e.photos_json
           FROM entries e
           JOIN users u ON u.id = e.user_id
           WHERE e.user_id = ? AND e.deleted_at IS NULL AND e.trashed_at IS NULL AND ${myWhere}
           ORDER BY e.eaten_at DESC, e.created_at DESC
           LIMIT 30`
        )
          .bind(...myBinds)
          .all<(typeof myRows)[number]>()
      ).results ?? [];
  }

  let scoreSum = 0;
  let scoreOnlyCount = 0;
  let shortReviewCount = 0;
  for (const r of publicRows) {
    scoreSum += r.overall_score;
    if (r.scope === 'short_review') shortReviewCount += 1;
    else scoreOnlyCount += 1;
  }

  const formatMyReview = (r: (typeof myRows)[number]) => {
    let photos: string[] = [];
    let tags: string[] = [];
    try {
      photos = JSON.parse(r.photos_json || '[]') as string[];
    } catch {
      photos = [];
    }
    try {
      tags = JSON.parse(r.tags_json || '[]') as string[];
    } catch {
      tags = [];
    }
    return {
      id: r.id,
      isMine: true,
      authorLabel: `${r.nickname}（我）`,
      noodleName: r.noodle_name,
      category: r.category,
      overallScore: r.overall_score,
      revisit: r.revisit,
      stamp: r.stamp ?? undefined,
      tags,
      price: r.price ?? undefined,
      eatenAt: r.eaten_at,
      note: r.note,
      coverPhoto: photos[0] ?? undefined,
    };
  };

  return c.json({
    summary: {
      reviewCount: publicRows.length,
      scoreOnlyCount,
      shortReviewCount,
      avgScore:
        publicRows.length > 0 ? Number((scoreSum / publicRows.length).toFixed(1)) : null,
      revisitMustPercent: 0,
      subScoreAvg: null,
      topTags: [],
    },
    myReviews: myRows.map(formatMyReview),
    publicReviews: publicRows
      .filter((r) => r.scope === 'short_review')
      .map((r) => ({
        id: r.id,
        entryId: r.entry_id,
        isMine: Boolean(currentUserId && r.user_id === currentUserId),
        authorLabel:
          currentUserId && r.user_id === currentUserId
            ? `${r.author_label}（我已公开）`
            : r.author_label || maskNickname('面友'),
        noodleName: r.noodle_name,
        category: r.category,
        overallScore: r.overall_score,
        revisit: (r.overall_score >= 4 ? 'must' : 'maybe') as 'must' | 'maybe' | 'no',
        tags: [] as string[],
        eatenAt: new Date(r.published_at).toISOString().slice(0, 10),
        note: r.short_comment,
        coverPhoto: r.public_photo_url ?? undefined,
        publishedAt: r.published_at,
      })),
    amap: amapFallback ?? undefined,
    baidu: baiduFallback ?? undefined,
  });
});

// Register
app.post('/api/auth/register', async (c) => {
  const body = await c.req.json<{
    username?: string;
    password?: string;
    nickname?: string;
  }>().catch(() => null);

  const username = body?.username?.trim() ?? '';
  const password = body?.password ?? '';
  const nickname = body?.nickname?.trim() || username;

  if (username.length < 2 || username.length > 24) {
    return c.json({ error: '用户名需要 2～24 个字符哦' }, 400);
  }
  if (!/^[a-zA-Z0-9_\u4e00-\u9fa5-]+$/.test(username)) {
    return c.json({ error: '用户名仅支持中英文、数字、下划线或连字符' }, 400);
  }
  if (password.length < 6 || password.length > 64) {
    return c.json({ error: '密码长度需要在 6～64 位之间' }, 400);
  }

  const usernameLower = username.toLowerCase();
  const existing = await c.env.DB.prepare(
    'SELECT id FROM users WHERE username_lower = ?'
  )
    .bind(usernameLower)
    .first<{ id: string }>();

  if (existing) {
    return c.json({ error: '这个用户名已经被占用了，换一个或者直接登录吧' }, 409);
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  const { hash, salt } = await hashPassword(password);

  await c.env.DB.prepare(
    `INSERT INTO users (id, username, username_lower, nickname, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(userId, username, usernameLower, nickname, hash, salt, now)
    .run();

  const token = await createSession(c.env.DB, userId);

  return c.json(
    {
      token,
      storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
      user: {
        id: userId,
        username,
        nickname,
        createdAt: now,
      },
    },
    201
  );
});

// Login
app.post('/api/auth/login', async (c) => {
  const body = await c.req.json<{
    username?: string;
    password?: string;
  }>().catch(() => null);

  const username = body?.username?.trim() ?? '';
  const password = body?.password ?? '';

  if (!username || !password) {
    return c.json({ error: '请输入用户名和密码' }, 400);
  }

  const row = await c.env.DB.prepare(
    `SELECT id, username, nickname, password_hash, password_salt, created_at
     FROM users WHERE username_lower = ?`
  )
    .bind(username.toLowerCase())
    .first<{
      id: string;
      username: string;
      nickname: string;
      password_hash: string;
      password_salt: string;
      created_at: number;
    }>();

  if (!row) {
    return c.json({ error: '用户名或密码不正确' }, 401);
  }

  const valid = await verifyPassword(password, row.password_hash, row.password_salt);
  if (!valid) {
    return c.json({ error: '用户名或密码不正确' }, 401);
  }

  const token = await createSession(c.env.DB, row.id);

  return c.json({
    token,
    storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
    user: {
      id: row.id,
      username: row.username,
      nickname: row.nickname,
      createdAt: row.created_at,
    },
  });
});

// R1: Private vs Public media delivery with strict ownership & revocation enforcement
app.get('/api/uploads/:id', async (c) => {
  const id = c.req.param('id');
  const media = await getPhotoMedia(c.env, id);
  if (!media) {
    return c.json({ error: '图片不存在' }, 404);
  }
  if (media.revokedAt) {
    c.header('Cache-Control', 'no-store');
    return c.json({ error: '该公开图片已被作者撤回' }, 410);
  }

  if (media.visibility !== 'public') {
    const resolved = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(
      () => null
    );
    if (!resolved) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: '私密手账照片需要登录后才能查看' }, 401);
    }
    if (media.userId && resolved.user.id !== media.userId) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: '无权访问其他用户的私密照片' }, 403);
    }
    return new Response(media.body, {
      headers: {
        'Content-Type': media.contentType,
        'Cache-Control': 'private, no-store',
        Vary: 'Authorization',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  return new Response(media.body, {
    headers: {
      'Content-Type': media.contentType,
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
});

// Auth middleware for protected routes
const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const resolved = await resolveSessionUser(c.env.DB, c.req.header('Authorization'));
  if (!resolved) {
    return c.json({ error: '登录已失效，请重新登录' }, 401);
  }
  c.set('user', resolved.user);
  c.set('tokenHash', resolved.tokenHash);
  await next();
};

app.get('/api/auth/me', requireAuth, (c) => {
  return c.json({
    user: c.get('user'),
    storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
  });
});

app.post('/api/auth/logout', requireAuth, async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(c.get('tokenHash'))
    .run();
  return c.json({ ok: true });
});

// Upload compressed photo (accepts JSON { dataUrl } or multipart/form-data file)
app.post('/api/uploads', requireAuth, async (c) => {
  const user = c.get('user');
  const contentTypeHeader = c.req.header('Content-Type') ?? '';

  try {
    if (contentTypeHeader.includes('multipart/form-data')) {
      const formBody = await c.req.parseBody();
      const file = formBody.file;
      if (!file || typeof file === 'string') {
        return c.json({ error: '缺少上传图片文件' }, 400);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const uploaded = await putPhotoMedia(
        c.env,
        user.id,
        bytes,
        file.type || 'image/jpeg'
      );
      return c.json(uploaded, 201);
    }

    const body = await c.req.json<{ dataUrl?: string }>().catch(() => null);
    if (!body?.dataUrl) {
      return c.json({ error: '缺少图片内容' }, 400);
    }
    const { bytes, contentType } = parseDataUrlImage(body.dataUrl);
    const uploaded = await putPhotoMedia(c.env, user.id, bytes, contentType);
    return c.json(uploaded, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '图片上传失败' },
      400
    );
  }
});

// --- R1: Explicit Public Review Contributions (isolated from private entries) ---
app.get('/api/contributions/mine', requireAuth, async (c) => {
  const user = c.get('user');
  const data = await listAllContributionsAndLegacy(c.env.DB, user.id);
  return c.json(data);
});

app.post('/api/contributions', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      entryId?: string;
      scope?: PublicContributionScope;
      shortComment?: string;
      poiId?: string;
      shopName?: string;
      noodleName?: string;
      category?: string;
      overallScore?: number;
      sourcePhotoUrl?: string;
      photoDataUrl?: string;
      keepExistingPhoto?: boolean;
    }>()
    .catch(() => null);

  if (!body?.entryId) {
    return c.json({ error: '缺少手账 ID' }, 400);
  }

  try {
    const record = await publishContribution(c.env, user, {
      entryId: body.entryId,
      scope: body.scope === 'short_review' ? 'short_review' : 'score_only',
      shortComment: body.shortComment,
      poiId: body.poiId,
      shopName: body.shopName,
      noodleName: body.noodleName,
      category: body.category,
      overallScore: body.overallScore,
      sourcePhotoUrl: body.sourcePhotoUrl,
      photoDataUrl: body.photoDataUrl,
      keepExistingPhoto: body.keepExistingPhoto,
    });
    return c.json({ contribution: record }, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : '发布公开评价失败' },
      400
    );
  }
});

app.post('/api/contributions/:entryId/revoke', requireAuth, async (c) => {
  const user = c.get('user');
  const entryId = c.req.param('entryId');
  const res = await revokeContributionForEntry(c.env, user.id, entryId);
  return c.json({ ok: true, ...res });
});

app.post('/api/contributions/revoke-all', requireAuth, async (c) => {
  const user = c.get('user');
  const res = await revokeAllContributions(c.env, user.id);
  return c.json({ ok: true, ...res });
});

app.post('/api/contributions/dismiss-legacy', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ entryIds?: string[] }>().catch(() => null);
  const res = await dismissLegacyReviews(c.env.DB, user.id, body?.entryIds);
  return c.json({ ok: true, ...res });
});

// --- R3 & R5: Reliable Sync v2 (monotonic change_seq, idempotent opId, conflict detection, trash) ---
app.post('/api/sync/v2', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ cursor?: number; limit?: number; ops?: SyncV2Op[] }>()
    .catch(() => null);

  const result = await processSyncV2(c.env, user, body ?? {});
  return c.json(result);
});

// Legacy v1 Sync Endpoint (kept for backward compatibility; never auto-publishes into public_contributions)
app.post('/api/sync', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      since?: number;
      entries?: SyncEntryPayload[];
      wishes?: SyncWishPayload[];
    }>()
    .catch(() => null);

  const since = typeof body?.since === 'number' && body.since > 0 ? body.since : 0;
  const incomingEntries = Array.isArray(body?.entries) ? body.entries : [];
  const incomingWishes = Array.isArray(body?.wishes) ? body.wishes : [];

  // 1. Merge incoming entries (Last-Write-Wins by updatedAt)
  for (const item of incomingEntries) {
    if (!item || typeof item.id !== 'string' || typeof item.updatedAt !== 'number') continue;

    const existing = await c.env.DB.prepare(
      'SELECT updated_at FROM entries WHERE user_id = ? AND id = ?'
    )
      .bind(user.id, item.id)
      .first<{ updated_at: number }>();

    if (existing && existing.updated_at > item.updatedAt) {
      continue;
    }

    const seq = await allocateNextSeq(c.env.DB, user.id);

    await c.env.DB.prepare(
      `INSERT INTO entries (
        id, user_id, noodle_name, shop_name, is_homemade, category,
        overall_score, sub_scores_json, revisit, stamp, tags_json,
        price, eaten_at, weather, companion, note, photos_json,
        use_film_filter, poi_id, shop_address, shop_lat, shop_lng, is_public_review,
        server_version, change_seq, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?)
      ON CONFLICT(user_id, id) DO UPDATE SET
        noodle_name = excluded.noodle_name,
        shop_name = excluded.shop_name,
        is_homemade = excluded.is_homemade,
        category = excluded.category,
        overall_score = excluded.overall_score,
        sub_scores_json = excluded.sub_scores_json,
        revisit = excluded.revisit,
        stamp = excluded.stamp,
        tags_json = excluded.tags_json,
        price = excluded.price,
        eaten_at = excluded.eaten_at,
        weather = excluded.weather,
        companion = excluded.companion,
        note = excluded.note,
        photos_json = excluded.photos_json,
        use_film_filter = excluded.use_film_filter,
        poi_id = excluded.poi_id,
        shop_address = excluded.shop_address,
        shop_lat = excluded.shop_lat,
        shop_lng = excluded.shop_lng,
        server_version = entries.server_version + 1,
        change_seq = excluded.change_seq,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at`
    )
      .bind(
        item.id,
        user.id,
        item.noodleName ?? '',
        item.shopName ?? '',
        item.isHomemade ? 1 : 0,
        item.category ?? 'ramen',
        Number(item.overallScore ?? 4),
        item.subScores ? JSON.stringify(item.subScores) : null,
        item.revisit ?? 'must',
        item.stamp ?? null,
        JSON.stringify(Array.isArray(item.tags) ? item.tags : []),
        typeof item.price === 'number' ? item.price : null,
        item.eatenAt ?? new Date().toISOString().slice(0, 10),
        item.weather ?? null,
        item.companion ?? null,
        item.note ?? '',
        JSON.stringify(Array.isArray(item.photos) ? item.photos : []),
        item.useFilmFilter ? 1 : 0,
        item.poiId ?? null,
        item.shopAddress ?? null,
        typeof item.shopLat === 'number' ? item.shopLat : null,
        typeof item.shopLng === 'number' ? item.shopLng : null,
        seq,
        Number(item.createdAt ?? item.updatedAt),
        item.updatedAt,
        item.deletedAt ?? null
      )
      .run();
  }

  // 2. Merge incoming wishes (Last-Write-Wins by updatedAt)
  for (const w of incomingWishes) {
    if (!w || typeof w.id !== 'string' || typeof w.updatedAt !== 'number') continue;

    const existing = await c.env.DB.prepare(
      'SELECT updated_at FROM wishes WHERE user_id = ? AND id = ?'
    )
      .bind(user.id, w.id)
      .first<{ updated_at: number }>();

    if (existing && existing.updated_at > w.updatedAt) {
      continue;
    }

    const wSeq = await allocateNextSeq(c.env.DB, user.id);

    await c.env.DB.prepare(
      `INSERT INTO wishes (
        id, user_id, shop_name, recommended_noodle, area, source,
        memo, poi_id, address, tel, lat, lng,
        visited, linked_entry_id, server_version, change_seq, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(user_id, id) DO UPDATE SET
        shop_name = excluded.shop_name,
        recommended_noodle = excluded.recommended_noodle,
        area = excluded.area,
        source = excluded.source,
        memo = excluded.memo,
        poi_id = excluded.poi_id,
        address = excluded.address,
        tel = excluded.tel,
        lat = excluded.lat,
        lng = excluded.lng,
        visited = excluded.visited,
        linked_entry_id = excluded.linked_entry_id,
        server_version = wishes.server_version + 1,
        change_seq = excluded.change_seq,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at`
    )
      .bind(
        w.id,
        user.id,
        w.shopName ?? '',
        w.recommendedNoodle ?? '',
        w.area ?? null,
        w.source ?? null,
        w.memo ?? null,
        w.poiId ?? null,
        w.address ?? null,
        w.tel ?? null,
        typeof w.lat === 'number' ? w.lat : null,
        typeof w.lng === 'number' ? w.lng : null,
        w.visited ? 1 : 0,
        w.linkedEntryId ?? null,
        wSeq,
        Number(w.createdAt ?? w.updatedAt),
        w.updatedAt,
        w.deletedAt ?? null
      )
      .run();
  }

  // 3. Query server changes since `since`
  const entryRows = await c.env.DB.prepare(
    `SELECT * FROM entries WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC`
  )
    .bind(user.id, since)
    .all<{
      id: string;
      noodle_name: string;
      shop_name: string;
      is_homemade: number;
      category: string;
      overall_score: number;
      sub_scores_json: string | null;
      revisit: 'must' | 'maybe' | 'no';
      stamp: string | null;
      tags_json: string;
      price: number | null;
      eaten_at: string;
      weather: string | null;
      companion: string | null;
      note: string;
      photos_json: string;
      use_film_filter: number;
      poi_id: string | null;
      shop_address: string | null;
      shop_lat: number | null;
      shop_lng: number | null;
      is_public_review: number | null;
      created_at: number;
      updated_at: number;
      deleted_at: number | null;
    }>();

  const wishRows = await c.env.DB.prepare(
    `SELECT * FROM wishes WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC`
  )
    .bind(user.id, since)
    .all<{
      id: string;
      shop_name: string;
      recommended_noodle: string;
      area: string | null;
      source: string | null;
      memo: string | null;
      poi_id: string | null;
      address: string | null;
      tel: string | null;
      lat: number | null;
      lng: number | null;
      visited: number;
      linked_entry_id: string | null;
      created_at: number;
      updated_at: number;
      deleted_at: number | null;
    }>();

  const entries: SyncEntryPayload[] = (entryRows.results ?? []).map((r) => ({
    id: r.id,
    noodleName: r.noodle_name,
    shopName: r.shop_name,
    isHomemade: r.is_homemade === 1,
    category: r.category,
    overallScore: r.overall_score,
    subScores: r.sub_scores_json ? JSON.parse(r.sub_scores_json) : undefined,
    revisit: r.revisit,
    stamp: r.stamp ?? undefined,
    tags: JSON.parse(r.tags_json || '[]'),
    price: r.price ?? undefined,
    eatenAt: r.eaten_at,
    weather: r.weather ?? undefined,
    companion: r.companion ?? undefined,
    note: r.note,
    photos: JSON.parse(r.photos_json || '[]'),
    useFilmFilter: r.use_film_filter === 1,
    poiId: r.poi_id ?? undefined,
    shopAddress: r.shop_address ?? undefined,
    shopLat: r.shop_lat ?? undefined,
    shopLng: r.shop_lng ?? undefined,
    isPublicReview: r.is_public_review === 0 ? false : true,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? undefined,
  }));

  const wishes: SyncWishPayload[] = (wishRows.results ?? []).map((r) => ({
    id: r.id,
    shopName: r.shop_name,
    recommendedNoodle: r.recommended_noodle,
    area: r.area ?? undefined,
    source: r.source ?? undefined,
    memo: r.memo ?? undefined,
    poiId: r.poi_id ?? undefined,
    address: r.address ?? undefined,
    tel: r.tel ?? undefined,
    lat: r.lat ?? undefined,
    lng: r.lng ?? undefined,
    visited: r.visited === 1,
    linkedEntryId: r.linked_entry_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? undefined,
  }));

  return c.json({
    serverTime: Date.now(),
    storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
    entries,
    wishes,
  });
});

// --- v4.0 F6 Taste Preferences Cloud Sync ---
app.get('/api/preferences/taste', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  const user = c.get('user');
  const data = await getUserTastePrefsD1(c.env.DB, user.id);
  return c.json(data);
});

app.put('/api/preferences/taste', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  const user = c.get('user');
  const body = await c.req.json<{ prefs?: Record<string, unknown> }>().catch(() => null);
  if (!body?.prefs || typeof body.prefs !== 'object') {
    return c.json({ error: '缺少有效的偏好配置数据' }, 400);
  }
  const saved = await saveUserTastePrefsD1(c.env.DB, user.id, body.prefs);
  return c.json(saved);
});

// --- v4.0 F7 Friend Meetup & Time-Limited Voting ---
app.get('/api/meetups/mine', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const user = c.get('user');
  const events = await listMyMeetupsD1(c.env.DB, user.id);
  return c.json({ events });
});

app.post('/api/meetups', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const user = c.get('user');
  const body = await c.req
    .json<{
      title?: string;
      area?: string;
      mealAt?: number;
      budgetHint?: string;
      candidates?: unknown;
    }>()
    .catch(() => null);
  if (!body) return c.json({ error: '请求格式错误' }, 400);
  const res = await createMeetupD1(c.env.DB, user.id, body);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data }, 201);
});

app.get('/api/meetups/:id', async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const eventId = c.req.param('id');
  const shareToken = c.req.query('t') || undefined;
  const voterToken = c.req.header('X-Meetup-Voter') || c.req.query('voter') || undefined;
  const resolvedAuth = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(() => null);
  const res = await getMeetupPublicD1(c.env.DB, eventId, {
    shareToken,
    viewerUserId: resolvedAuth?.user.id,
    voterToken,
  });
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/vote', async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const eventId = c.req.param('id');
  const body = await c.req
    .json<{ shareToken?: string; voterToken?: string; candidateId?: string }>()
    .catch(() => null);
  if (!body) return c.json({ error: '请求格式错误' }, 400);
  const resolvedAuth = await resolveSessionUser(c.env.DB, c.req.header('Authorization')).catch(() => null);
  const res = await voteMeetupD1(c.env.DB, eventId, {
    shareToken: body.shareToken,
    voterToken: body.voterToken || c.req.header('X-Meetup-Voter') || undefined,
    candidateId: body.candidateId,
    viewerUserId: resolvedAuth?.user.id,
  });
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/close-voting', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const user = c.get('user');
  const res = await closeMeetupVotingD1(c.env.DB, c.req.param('id'), user.id);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/decide', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const user = c.get('user');
  const body = await c.req.json<{ candidateId?: string }>().catch(() => null);
  const res = await decideMeetupD1(c.env.DB, c.req.param('id'), user.id, body?.candidateId || '');
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/revoke', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!isMeetupFeatureEnabled(c.env.MEETUP_ENABLED)) {
    return c.json({ error: '约饭投票功能暂未开启' }, 503);
  }
  const user = c.get('user');
  const res = await revokeMeetupD1(c.env.DB, c.req.param('id'), user.id);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

// Fallback to static PWA assets on Cloudflare Workers deployment
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not Found' }, 404);
});

export default app;
