import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  allocateNextSeqNode,
  evaluateCandidateNode,
  initV34SchemaNode,
  parseConstraintsNode,
  processSyncV2Node,
  publishContributionNode,
  revokeContributionNode,
  revokePublicMediaNode,
  rowToContributionNode,
  type NodeAiConstraint,
  type NodeSyncV2Op,
  type PublicContributionScope,
} from './v34.js';
import {
  handleNotePolishNode,
  handleVisionRecognizeNode,
  isVisionEnabledNode,
} from './v36.js';
import {
  closeMeetupVotingNode,
  createMeetupNode,
  decideMeetupNode,
  getMeetupPublicNode,
  getUserTastePrefsNode,
  initV40SchemaNode,
  isMeetupFeatureEnabled,
  listMyMeetupsNode,
  resolveNodeAiPersonalization,
  revokeMeetupNode,
  saveUserTastePrefsNode,
  voteMeetupNode,
} from './v40.js';
import {
  getCoverImageHostNode,
  handleCoverImageGenerateNode,
  initV41SchemaNode,
  isCoverImageEnabledNode,
  type NodeCoverImageRequestPayload,
} from './v41.js';

interface AuthUser {
  id: string;
  username: string;
  nickname: string;
  createdAt: number;
}

interface SyncEntryPayload {
  id: string;
  noodleName: string;
  shopName: string;
  isHomemade: boolean;
  category: string;
  overallScore: number;
  subScores?: {
    noodle: number;
    soupOrSauce: number;
    toppings: number;
    vibe: number;
  };
  revisit: 'must' | 'maybe' | 'no';
  stamp?: string;
  tags: string[];
  price?: number;
  eatenAt: string;
  weather?: string;
  companion?: string;
  note: string;
  photos: string[];
  useFilmFilter: boolean;
  poiId?: string;
  shopAddress?: string;
  shopLat?: number;
  shopLng?: number;
  isPublicReview?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

interface SyncWishPayload {
  id: string;
  shopName: string;
  recommendedNoodle: string;
  area?: string;
  source?: string;
  memo?: string;
  poiId?: string;
  address?: string;
  tel?: string;
  lat?: number;
  lng?: number;
  visited: boolean;
  linkedEntryId?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DIST_DIR = path.resolve(process.env.DIST_DIR || './dist');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'men-note.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS entries (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    noodle_name TEXT NOT NULL,
    shop_name TEXT NOT NULL,
    is_homemade INTEGER NOT NULL DEFAULT 0,
    category TEXT NOT NULL,
    overall_score REAL NOT NULL,
    sub_scores_json TEXT,
    revisit TEXT NOT NULL DEFAULT 'must',
    stamp TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    price REAL,
    eaten_at TEXT NOT NULL,
    weather TEXT,
    companion TEXT,
    note TEXT NOT NULL DEFAULT '',
    photos_json TEXT NOT NULL DEFAULT '[]',
    use_film_filter INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_entries_sync ON entries(user_id, updated_at);

  CREATE TABLE IF NOT EXISTS wishes (
    id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    shop_name TEXT NOT NULL,
    recommended_noodle TEXT NOT NULL,
    area TEXT,
    source TEXT,
    memo TEXT,
    visited INTEGER NOT NULL DEFAULT 0,
    linked_entry_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_wishes_sync ON wishes(user_id, updated_at);
`);

function ensureColumn(table: string, colName: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === colName)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${colName} ${definition}`);
  }
}

ensureColumn('entries', 'poi_id', 'TEXT');
ensureColumn('entries', 'shop_address', 'TEXT');
ensureColumn('entries', 'shop_lat', 'REAL');
ensureColumn('entries', 'shop_lng', 'REAL');
ensureColumn('entries', 'is_public_review', 'INTEGER NOT NULL DEFAULT 1');
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_entries_poi ON entries(poi_id, is_public_review, deleted_at);
  CREATE INDEX IF NOT EXISTS idx_entries_shop_public ON entries(shop_name, is_public_review, deleted_at);
`);

ensureColumn('wishes', 'poi_id', 'TEXT');
ensureColumn('wishes', 'address', 'TEXT');
ensureColumn('wishes', 'tel', 'TEXT');
ensureColumn('wishes', 'lat', 'REAL');
ensureColumn('wishes', 'lng', 'REAL');

initV34SchemaNode(db, ensureColumn);
initV40SchemaNode(db);
initV41SchemaNode(db, ensureColumn);

const TENCENT_LBS_KEY = process.env.TENCENT_LBS_KEY || '';
const AMAP_WEB_KEY = process.env.AMAP_WEB_KEY || '';
const BAIDU_LBS_AK = process.env.BAIDU_LBS_AK || '';
const BAIDU_ENABLED = process.env.BAIDU_ENABLED === '1' && Boolean(BAIDU_LBS_AK);
const MEETUP_ENABLED = isMeetupFeatureEnabled(process.env.MEETUP_ENABLED);
const AMAP_JS_KEY = process.env.AMAP_JS_KEY || '';
const AMAP_JS_SECURITY_CODE = process.env.AMAP_JS_SECURITY_CODE || '';
const AI_BASE_URL = process.env.AI_BASE_URL || '';
const AI_API_KEY = process.env.AI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'deepseek-v4.1-flash';
const VISION_CONFIG = {
  VISION_ENABLED: process.env.VISION_ENABLED,
  VISION_BASE_URL: process.env.VISION_BASE_URL,
  VISION_API_KEY: process.env.VISION_API_KEY,
  VISION_MODEL: process.env.VISION_MODEL,
  AI_BASE_URL,
  AI_API_KEY,
  AI_MODEL,
};
const IMAGE_CONFIG = {
  IMAGE_ENABLED: process.env.IMAGE_ENABLED,
  IMAGE_BASE_URL: process.env.IMAGE_BASE_URL,
  IMAGE_API_KEY: process.env.IMAGE_API_KEY,
  IMAGE_MODEL: process.env.IMAGE_MODEL,
  IMAGE_QUALITY: process.env.IMAGE_QUALITY,
};
const LBS_CACHE = new Map<string, { expiresAt: number; data: unknown }>();

function outOfChinaNode(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function wgs84ToGcj02Node(lat: number, lng: number): { lat: number; lng: number } {
  if (outOfChinaNode(lat, lng)) return { lat, lng };
  const PI = Math.PI;
  const A = 6378245.0;
  const EE = 0.00669342162296594323;
  const x = lng - 105.0;
  const y = lat - 35.0;
  let dLat =
    -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) +
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0 +
    ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0 +
    ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  let dLng =
    300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) +
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0 +
    ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0 +
    ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: Number((lat + dLat).toFixed(6)), lng: Number((lng + dLng).toFixed(6)) };
}

function maskNicknameNode(nickname: string): string {
  const chars = Array.from((nickname || '').trim());
  if (chars.length === 0) return '神秘面友';
  if (chars.length <= 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(Math.min(2, chars.length - 2))}${chars[chars.length - 1]}`;
}

async function fetchCachedTencent<T>(url: string, cacheKey?: string, ttlMs = 300_000): Promise<T> {
  if (cacheKey) {
    const hit = LBS_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) return hit.data as T;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  const data = (await res.json()) as T & { status?: number };
  if (cacheKey && res.ok && data && data.status === 0) {
    if (LBS_CACHE.size > 300) LBS_CACHE.clear();
    LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + ttlMs, data });
  }
  return data;
}

interface NodeAmapExternal {
  amapId: string;
  rating: number | null;
  cost: number | null;
  openTime?: string;
  openTimeWeek?: string;
  tags: string[];
  businessArea?: string;
  photos: string[];
}

interface NodeAmapPoi {
  id: string;
  name: string;
  location?: string;
  business?: {
    rating?: string;
    cost?: string;
    opentime_today?: string;
    opentime_week?: string;
    keytag?: string;
    tag?: string;
    rectag?: string;
    business_area?: string;
  };
  photos?: Array<{ url?: string }>;
}

function haversineNode(lat1: number, lng1: number, lat2: number, lng2: number): number {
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

function normalizeCoreTitleNode(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s·•\-_,.，。!！?？'"“”‘’/\\|]+/g, '')
    .trim();
}

function matchAmapPoiNode(
  title: string,
  lat: number,
  lng: number,
  amapPois: NodeAmapPoi[]
): NodeAmapExternal | null {
  const aCore = normalizeCoreTitleNode(title);
  if (!aCore || amapPois.length === 0) return null;
  let best: { poi: NodeAmapPoi; score: number } | null = null;
  for (const cand of amapPois) {
    const bCore = normalizeCoreTitleNode(cand.name);
    if (!bCore) continue;
    let sim = 0;
    if (aCore === bCore) sim = 0.95;
    else if (aCore.length >= 2 && bCore.length >= 2 && (aCore.includes(bCore) || bCore.includes(aCore))) sim = 0.85;
    else {
      const aSet = new Set(Array.from(aCore));
      const bSet = new Set(Array.from(bCore));
      let inter = 0;
      for (const ch of aSet) if (bSet.has(ch)) inter += 1;
      sim = inter / Math.max(aSet.size, bSet.size);
    }
    if (sim < 0.55) continue;
    let dist = 9999;
    if (cand.location?.includes(',')) {
      const [cLng, cLat] = cand.location.split(',').map(Number);
      if (Number.isFinite(cLat) && Number.isFinite(cLng)) dist = haversineNode(lat, lng, cLat, cLng);
    }
    if (dist > 300) continue;
    const score = sim + Math.max(0, 1 - dist / 300) * 0.25;
    if (!best || score > best.score) best = { poi: cand, score };
  }
  if (!best) return null;
  const biz = best.poi.business ?? {};
  const ratingNum = biz.rating ? Number(biz.rating) : NaN;
  const costNum = biz.cost ? Number(biz.cost) : NaN;
  const tags = Array.from(
    new Set(
      [biz.keytag, biz.rectag, ...(biz.tag ? biz.tag.split(/[,，;；\s]+/) : [])]
        .map((t) => (t || '').trim())
        .filter((t) => t.length > 0 && t.length <= 12)
    )
  ).slice(0, 4);
  const photos = (best.poi.photos ?? [])
    .map((p) => (p.url || '').trim())
    .filter((u) => u.startsWith('http://') || u.startsWith('https://'))
    .map((u) => u.replace(/^http:\/\//, 'https://'))
    .slice(0, 3);
  return {
    amapId: best.poi.id,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : null,
    cost: Number.isFinite(costNum) && costNum > 0 ? Math.round(costNum) : null,
    openTime: biz.opentime_today?.trim() || undefined,
    openTimeWeek: biz.opentime_week?.trim() || undefined,
    tags,
    businessArea: biz.business_area?.trim() || undefined,
    photos,
  };
}

async function queryAmapNode(params: URLSearchParams, cacheKey: string, ttlMs = 600_000): Promise<NodeAmapPoi[]> {
  if (!AMAP_WEB_KEY) return [];
  const hit = LBS_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.data as NodeAmapPoi[];
  params.set('key', AMAP_WEB_KEY);
  const url = `https://restapi.amap.com/v5/place/around?${params.toString()}`;
  for (const timeoutMs of [1800, 2200]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      const data = (await res.json()) as { status?: string; pois?: NodeAmapPoi[] };
      if (res.ok && data.status === '1' && Array.isArray(data.pois)) {
        if (LBS_CACHE.size > 300) LBS_CACHE.clear();
        LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + ttlMs, data: data.pois });
        return data.pois;
      }
      return [];
    } catch {
      // Retry once on timeout
    }
  }
  return [];
}

interface NodeBaiduExternal {
  baiduUid: string;
  rating: number | null;
  commentNum: number | null;
  cost: number | null;
  openTime?: string;
  tags: string[];
  detailUrl?: string;
}

interface NodeBaiduPoi {
  uid: string;
  name: string;
  location?: { lat?: number; lng?: number };
  detail_info?: {
    tag?: string;
    price?: string;
    shop_hours?: string;
    overall_rating?: string;
    comment_num?: string;
    detail_url?: string;
  };
}

function matchBaiduPoiNode(
  title: string,
  lat: number,
  lng: number,
  baiduPois: NodeBaiduPoi[]
): NodeBaiduExternal | null {
  const aCore = normalizeCoreTitleNode(title);
  if (!aCore || baiduPois.length === 0) return null;
  let best: { poi: NodeBaiduPoi; score: number } | null = null;
  for (const cand of baiduPois) {
    const bCore = normalizeCoreTitleNode(cand.name);
    if (!bCore) continue;
    let sim = 0;
    if (aCore === bCore) sim = 0.95;
    else if (aCore.length >= 2 && bCore.length >= 2 && (aCore.includes(bCore) || bCore.includes(aCore))) sim = 0.85;
    else {
      const aSet = new Set(Array.from(aCore));
      const bSet = new Set(Array.from(bCore));
      let inter = 0;
      for (const ch of aSet) if (bSet.has(ch)) inter += 1;
      sim = inter / Math.max(aSet.size, bSet.size);
    }
    if (sim < 0.55) continue;
    const cLat = Number(cand.location?.lat);
    const cLng = Number(cand.location?.lng);
    const dist = Number.isFinite(cLat) && Number.isFinite(cLng) ? haversineNode(lat, lng, cLat, cLng) : 9999;
    if (dist > 300) continue;
    const score = sim + Math.max(0, 1 - dist / 300) * 0.25;
    if (!best || score > best.score) best = { poi: cand, score };
  }
  if (!best) return null;
  const d = best.poi.detail_info ?? {};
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
  return {
    baiduUid: best.poi.uid,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : null,
    commentNum: Number.isFinite(commentNum) && commentNum > 0 ? Math.round(commentNum) : null,
    cost: Number.isFinite(costNum) && costNum > 0 ? Math.round(costNum) : null,
    openTime: d.shop_hours?.trim() || undefined,
    tags,
    detailUrl: rawUrl
      ? rawUrl.replace(/^http:\/\//i, 'https://')
      : `https://api.map.baidu.com/place/detail?uid=${encodeURIComponent(best.poi.uid)}&output=html&source=men_note`,
  };
}

async function queryBaiduNode(
  params: URLSearchParams,
  cacheKey: string,
  ttlMs = 600_000
): Promise<NodeBaiduPoi[]> {
  if (!BAIDU_ENABLED) return [];
  const hit = LBS_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.data as NodeBaiduPoi[];
  params.set('ak', BAIDU_LBS_AK);
  const qs = params.toString().replace(/location=([^&]+)/, (m) => m.replace(/%2C/gi, ','));
  const url = `https://api.map.baidu.com/place/v3/around?${qs}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1800) });
    const data = (await res.json()) as { status?: number; results?: NodeBaiduPoi[] };
    if (res.ok && data.status === 0 && Array.isArray(data.results)) {
      if (LBS_CACHE.size > 300) LBS_CACHE.clear();
      LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + ttlMs, data: data.results });
      return data.results;
    }
  } catch {
    // ignore timeout
  }
  return [];
}

function resolveOptionalUser(authHeader: string | undefined): AuthUser | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const tokenHash = sha256Hex(authHeader.slice(7).trim());
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.nickname, u.created_at, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: string; username: string; nickname: string; created_at: number; expires_at: number }
    | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  return { id: row.id, username: row.username, nickname: row.nickname, createdAt: row.created_at };
}

const PBKDF2_ITERATIONS = 100_000;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 90;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;

function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return { hash: derived.toString('hex'), salt: salt.toString('hex') };
}

function verifyPassword(password: string, expectedHash: string, saltHex: string): boolean {
  const { hash } = hashPassword(password, saltHex);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(rawToken);
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, now + SESSION_TTL_MS, now);
  return rawToken;
}

function extToMime(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === '.png') return 'image/png';
  if (lower === '.webp') return 'image/webp';
  if (lower === '.gif') return 'image/gif';
  return 'image/jpeg';
}

type AppEnv = {
  Variables: {
    user: AuthUser;
    tokenHash: string;
  };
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

app.get('/api/health', (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  return c.json({
    ok: true,
    service: 'men-note-node',
    protocolVersion: '4.1',
    appVersion: '4.1.6',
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
      visionRecognize: isVisionEnabledNode(VISION_CONFIG),
      notePolish: Boolean(AI_BASE_URL && AI_API_KEY),
      coverImage: isCoverImageEnabledNode(IMAGE_CONFIG),
      coverImageHost: getCoverImageHostNode(IMAGE_CONFIG),
      tasteProfile: true,
      meetupVote: MEETUP_ENABLED,
      passport: true,
    },
    storage: 'disk',
    lbsEnabled: Boolean(TENCENT_LBS_KEY),
    amapEnabled: Boolean(AMAP_WEB_KEY),
    baiduEnabled: BAIDU_ENABLED,
    mapEnabled: Boolean(AMAP_JS_KEY && AMAP_JS_SECURITY_CODE),
    aiEnabled: Boolean(AI_BASE_URL && AI_API_KEY),
    disk: DATA_DIR,
    time: Date.now(),
  });
});

app.get('/api/config/map', (c) => {
  const mapEnabled = Boolean(AMAP_JS_KEY && AMAP_JS_SECURITY_CODE);
  c.header('Cache-Control', 'public, max-age=300');
  return c.json({
    mapEnabled,
    amapJsKey: mapEnabled ? AMAP_JS_KEY : null,
    serviceHostPath: '/_AMapService',
  });
});

app.all('/_AMapService/*', async (c) => {
  if (!AMAP_JS_SECURITY_CODE) {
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
  targetUrl.searchParams.set('jscode', AMAP_JS_SECURITY_CODE);

  const method = c.req.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers: { 'User-Agent': 'MenNote-AMapProxy/3.2' },
    signal: AbortSignal.timeout(8000),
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
    respHeaders.set('Access-Control-Allow-Origin', '*');
    return new Response(upstreamResp.body, { status: upstreamResp.status, headers: respHeaders });
  } catch {
    return c.json({ error: 'AMap upstream unreachable' }, 502);
  }
});

type NodeRouteMode = 'walking' | 'bicycling' | 'transit' | 'driving';
interface NodeRoutePoint {
  lat: number;
  lng: number;
}

function downsampleNodePoints(pts: NodeRoutePoint[], max = 220): NodeRoutePoint[] {
  if (pts.length <= max) return pts;
  const stride = (pts.length - 1) / (max - 1);
  const out: NodeRoutePoint[] = [];
  for (let i = 0; i < max - 1; i += 1) out.push(pts[Math.round(i * stride)]);
  out.push(pts[pts.length - 1]);
  return out;
}

function decompressTencentPolyNode(raw?: number[]): NodeRoutePoint[] {
  if (!Array.isArray(raw) || raw.length < 2) return [];
  const coors = raw.slice();
  for (let i = 2; i < coors.length; i += 1) {
    coors[i] = Number(coors[i - 2]) + Number(coors[i]) / 1_000_000;
  }
  const pts: NodeRoutePoint[] = [];
  for (let i = 0; i + 1 < coors.length; i += 2) {
    const lat = Number(coors[i]);
    const lng = Number(coors[i + 1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      pts.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    }
  }
  return downsampleNodePoints(pts);
}

function parseAmapPolyNode(str?: string): NodeRoutePoint[] {
  if (!str) return [];
  const pts: NodeRoutePoint[] = [];
  for (const pair of str.split(';')) {
    const [lngS, latS] = pair.split(',');
    const lng = Number(lngS);
    const lat = Number(latS);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      pts.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    }
  }
  return downsampleNodePoints(pts);
}

async function queryPlaceRouteNode(
  mode: NodeRouteMode,
  from: NodeRoutePoint,
  to: NodeRoutePoint,
  city?: string
): Promise<Record<string, unknown> | null> {
  const cacheKey = `route:${mode}:${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const hit = LBS_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.data as Record<string, unknown>;

  if (TENCENT_LBS_KEY) {
    try {
      const url = `https://apis.map.qq.com/ws/direction/v1/${mode}/?from=${from.lat.toFixed(6)},${from.lng.toFixed(6)}&to=${to.lat.toFixed(6)},${to.lng.toFixed(6)}&key=${encodeURIComponent(TENCENT_LBS_KEY)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      const data = (await res.json()) as {
        status?: number;
        result?: { routes?: Array<Record<string, unknown>> };
      };
      const route = data.status === 0 ? data.result?.routes?.[0] : undefined;
      if (route) {
        if (mode === 'transit') {
          const steps: Array<Record<string, unknown>> = [];
          const segments: Array<Record<string, unknown>> = [];
          const lines: string[] = [];
          let walkingDistance = 0;
          let computedFare = 0;
          for (const seg of (route.steps as Array<Record<string, unknown>> | undefined) ?? []) {
            const sm = String(seg.mode || '').toUpperCase();
            if (sm === 'WALKING') {
              const dist = Math.round(Number(seg.distance ?? 0));
              walkingDistance += dist;
              const pts = decompressTencentPolyNode(seg.polyline as number[] | undefined);
              if (pts.length >= 2) segments.push({ kind: 'walk', label: '步行换乘', points: pts });
              if (dist > 0) {
                steps.push({
                  kind: 'walk',
                  instruction: `步行 ${dist} 米${seg.duration ? `（约 ${Math.max(1, Math.round(Number(seg.duration)))} 分钟）` : ''}`,
                  distance: dist,
                });
              }
            } else if (sm === 'TRANSIT') {
              const line = (seg.lines as Array<Record<string, unknown>> | undefined)?.[0];
              if (!line) continue;
              const title = String(line.title || '公交/地铁').trim();
              lines.push(title);
              if (typeof line.price === 'number' && line.price > 0) computedFare += line.price;
              const pts = decompressTencentPolyNode(line.polyline as number[] | undefined);
              if (pts.length >= 2) segments.push({ kind: 'transit', label: title, points: pts });
              const geton = line.geton as { title?: string; exit?: { title?: string } } | undefined;
              const getoff = line.getoff as { title?: string; exit?: { title?: string } } | undefined;
              const isSubway =
                String(line.vehicle || '').toUpperCase().includes('SUBWAY') || title.includes('地铁');
              steps.push({
                kind: 'transit',
                instruction: `乘 ${title}：${geton?.title || '起点站'}${geton?.exit?.title ? `（${geton.exit.title}进）` : ''} → ${getoff?.title || '下车站'}${getoff?.exit?.title ? `（${getoff.exit.title}出）` : ''}${line.station_count ? ` · ${line.station_count}站` : ''}`,
                distance: Math.round(Number(line.distance ?? 0)),
                lineName: title,
                vehicle: isSubway ? 'SUBWAY' : 'BUS',
                stationCount: Number(line.station_count || 0) || undefined,
              });
            }
          }
          const rawFare =
            typeof route.fare === 'number' && route.fare > 0
              ? route.fare
              : computedFare > 0
                ? computedFare
                : undefined;
          const payload = {
            mode: 'transit',
            provider: 'tencent',
            distance: Math.round(Number(route.distance ?? 0)),
            durationMin: Math.max(1, Math.round(Number(route.duration ?? 1))),
            fareYuan:
              rawFare !== undefined ? Number((rawFare >= 100 ? rawFare / 100 : rawFare).toFixed(1)) : undefined,
            walkingDistance,
            summary: lines.length > 0 ? `${lines.join(' → ')} · 步行 ${walkingDistance}m` : '公共交通路线',
            origin: from,
            destination: to,
            steps,
            segments,
          };
          LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + 300_000, data: payload });
          return payload;
        }
        const kind = mode === 'bicycling' ? 'ride' : mode === 'driving' ? 'drive' : 'walk';
        const pts = decompressTencentPolyNode(route.polyline as number[] | undefined);
        const rawSteps = (route.steps as Array<{ instruction?: string; distance?: number; road_name?: string }> | undefined) ?? [];
        const mainRoads = Array.from(new Set(rawSteps.map((s) => (s.road_name || '').trim()).filter(Boolean))).slice(0, 2);
        const payload = {
          mode,
          provider: 'tencent',
          distance: Math.round(Number(route.distance ?? 0)),
          durationMin: Math.max(1, Math.round(Number(route.duration ?? 1))),
          summary: mainRoads.length > 0 ? `途经 ${mainRoads.join('、')}` : '推荐路线',
          origin: from,
          destination: to,
          steps: rawSteps
            .filter((s) => Boolean(s.instruction))
            .map((s) => ({ kind, instruction: s.instruction!.trim(), distance: Math.round(Number(s.distance ?? 0)) })),
          segments: pts.length >= 2 ? [{ kind, points: pts }] : [],
        };
        LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + 300_000, data: payload });
        return payload;
      }
    } catch {
      // Fall through to Amap fallback
    }
  }

  if (AMAP_WEB_KEY && mode !== 'bicycling') {
    try {
      const origin = `${from.lng.toFixed(6)},${from.lat.toFixed(6)}`;
      const dest = `${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
      const url =
        mode === 'transit'
          ? `https://restapi.amap.com/v3/direction/transit/integrated?origin=${origin}&destination=${dest}&city=${encodeURIComponent((city || '上海').replace(/市$/, ''))}&key=${encodeURIComponent(AMAP_WEB_KEY)}`
          : `https://restapi.amap.com/v3/direction/${mode}?origin=${origin}&destination=${dest}&key=${encodeURIComponent(AMAP_WEB_KEY)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      const data = (await res.json()) as Record<string, unknown>;
      if (data.status === '1') {
        const routeObj = data.route as Record<string, unknown> | undefined;
        const path = (routeObj?.paths as Array<Record<string, unknown>> | undefined)?.[0];
        if (path) {
          const kind = mode === 'driving' ? 'drive' : 'walk';
          const allPts: NodeRoutePoint[] = [];
          const steps: Array<Record<string, unknown>> = [];
          for (const s of (path.steps as Array<{ instruction?: string; distance?: string; polyline?: string }> | undefined) ?? []) {
            if (s.instruction) steps.push({ kind, instruction: s.instruction, distance: Math.round(Number(s.distance ?? 0)) });
            allPts.push(...parseAmapPolyNode(s.polyline));
          }
          const payload = {
            mode,
            provider: 'amap',
            distance: Math.round(Number(path.distance ?? 0)),
            durationMin: Math.max(1, Math.round(Number(path.duration ?? 60) / 60)),
            summary: mode === 'walking' ? '高德推荐步行路线' : '高德推荐驾车路线',
            origin: from,
            destination: to,
            steps,
            segments: allPts.length >= 2 ? [{ kind, points: downsampleNodePoints(allPts) }] : [],
          };
          LBS_CACHE.set(cacheKey, { expiresAt: Date.now() + 300_000, data: payload });
          return payload;
        }
      }
    } catch {
      // ignore
    }
  }

  if (mode === 'transit') {
    const walkFallback = await queryPlaceRouteNode('walking', from, to, city);
    if (walkFallback) {
      return { ...walkFallback, notice: '距离很近无需换乘，已为你展示步行路线' };
    }
  }
  return null;
}

app.get('/api/places/route', async (c) => {
  if (!TENCENT_LBS_KEY && !AMAP_WEB_KEY) {
    return c.json({ error: '服务端尚未配置路线规划位置服务密钥' }, 503);
  }
  const fromLat = Number(c.req.query('fromLat'));
  const fromLng = Number(c.req.query('fromLng'));
  const toLat = Number(c.req.query('toLat'));
  const toLng = Number(c.req.query('toLng'));
  if (!Number.isFinite(fromLat) || !Number.isFinite(fromLng) || !Number.isFinite(toLat) || !Number.isFinite(toLng)) {
    return c.json({ error: '请提供有效的起点和终点经纬度' }, 400);
  }
  const rawMode = (c.req.query('mode') || 'walking').toLowerCase();
  const mode: NodeRouteMode =
    rawMode === 'bicycling' || rawMode === 'transit' || rawMode === 'driving' ? rawMode : 'walking';
  const route = await queryPlaceRouteNode(
    mode,
    { lat: fromLat, lng: fromLng },
    { lat: toLat, lng: toLng },
    (c.req.query('city') || '').trim() || undefined
  );
  if (!route) {
    return c.json({ error: '暂时无法规划该出行方式路线，可切换步行或打开外部地图导航' }, 502);
  }
  return c.json(route);
});

app.get('/api/places/regeo', async (c) => {
  if (!TENCENT_LBS_KEY) {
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
      const gcj = coordType === 'gcj02' ? { lat: rawLat, lng: rawLng } : wgs84ToGcj02Node(rawLat, rawLng);
      const data = await fetchCachedTencent<{
        status: number;
        result?: {
          address?: string;
          address_component?: { city?: string; district?: string; street?: string };
          formatted_addresses?: { recommend?: string };
          address_reference?: { town?: { title?: string }; landmark_l2?: { title?: string } };
        };
      }>(
        `https://apis.map.qq.com/ws/geocoder/v1/?location=${gcj.lat},${gcj.lng}&get_poi=0&key=${encodeURIComponent(TENCENT_LBS_KEY)}`,
        `regeo:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}`,
        600_000
      );
      const comp = data.result?.address_component;
      const ref = data.result?.address_reference;
      const landmark =
        data.result?.formatted_addresses?.recommend ||
        ref?.landmark_l2?.title ||
        ref?.town?.title ||
        comp?.street ||
        comp?.district ||
        '当前定位附近';
      return c.json({
        lat: gcj.lat,
        lng: gcj.lng,
        city: comp?.city ?? '',
        district: comp?.district ?? '',
        landmark,
        address: data.result?.address ?? landmark,
        source: 'gps',
      });
    }

    const clientIp = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
    const ipParam =
      clientIp && !clientIp.startsWith('127.') && !clientIp.startsWith('10.') && !clientIp.startsWith('192.168.')
        ? `ip=${encodeURIComponent(clientIp)}&`
        : '';
    const data = await fetchCachedTencent<{
      status: number;
      result?: {
        location?: { lat: number; lng: number };
        ad_info?: { province?: string; city?: string; district?: string };
      };
    }>(`https://apis.map.qq.com/ws/location/v1/ip?${ipParam}key=${encodeURIComponent(TENCENT_LBS_KEY)}`);
    const loc = data.result?.location;
    if (data.status !== 0 || !loc || outOfChinaNode(loc.lat, loc.lng)) {
      return c.json({
        lat: 39.908823,
        lng: 116.39747,
        city: '北京市',
        district: '东城区',
        landmark: '北京市（可点此切换商圈）',
        address: '北京市东城区',
        source: 'ip',
      });
    }
    const city = data.result?.ad_info?.city || data.result?.ad_info?.province || '';
    const district = data.result?.ad_info?.district || '';
    const landmark = [city, district].filter(Boolean).join(' · ') || '当前城市';
    return c.json({ lat: loc.lat, lng: loc.lng, city, district, landmark, address: landmark, source: 'ip' });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '位置解析失败' }, 502);
  }
});

app.get('/api/places/geocode', async (c) => {
  if (!TENCENT_LBS_KEY) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }
  const address = (c.req.query('address') || c.req.query('keyword') || '').trim();
  const region = (c.req.query('region') || '').trim();
  if (!address) return c.json({ error: '请输入商圈、地铁站或地名' }, 400);
  try {
    const params = new URLSearchParams({ keyword: address, page_size: '8', key: TENCENT_LBS_KEY });
    if (region) params.set('region', region);
    const data = await fetchCachedTencent<{
      status: number;
      data?: Array<{
        id: string;
        title: string;
        address?: string;
        city?: string;
        district?: string;
        location?: { lat: number; lng: number };
      }>;
    }>(`https://apis.map.qq.com/ws/place/v1/suggestion?${params.toString()}`);
    const items = (data.data ?? [])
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
    return c.json({ items });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '商圈搜索失败' }, 502);
  }
});

app.get('/api/places/nearby', async (c) => {
  if (!TENCENT_LBS_KEY) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }
  const rawLat = Number(c.req.query('lat'));
  const rawLng = Number(c.req.query('lng'));
  if (Number.isNaN(rawLat) || Number.isNaN(rawLng)) {
    return c.json({ error: '缺少有效的经纬度坐标' }, 400);
  }
  const coordType = (c.req.query('coordType') || 'gcj02').toLowerCase();
  const gcj = coordType === 'gcj02' ? { lat: rawLat, lng: rawLng } : wgs84ToGcj02Node(rawLat, rawLng);
  const keyword = (c.req.query('keyword') || '').trim();
  const mode = c.req.query('mode') === 'all' ? 'all' : 'noodle';
  const radius = Math.min(10000, Math.max(200, Number(c.req.query('radius') || 2000)));
  const page = Math.max(1, Math.min(10, Number(c.req.query('page') || 1)));
  const pageSize = Math.max(1, Math.min(20, Number(c.req.query('pageSize') || 15)));

  try {
    let url: string;
    let cacheKey: string;
    if (mode === 'all' && !keyword) {
      const params = new URLSearchParams({
        boundary: `nearby(${gcj.lat},${gcj.lng},${radius},1)`,
        filter: 'category=美食',
        page_size: String(pageSize),
        page_index: String(page),
        key: TENCENT_LBS_KEY,
      });
      url = `https://apis.map.qq.com/ws/place/v1/explore?${params.toString()}`;
      cacheKey = `explore:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}:${radius}:${page}:${pageSize}`;
    } else {
      const kw = keyword || '面馆';
      const params = new URLSearchParams({
        keyword: kw,
        boundary: `nearby(${gcj.lat},${gcj.lng},${radius},1)`,
        filter: 'category=美食',
        orderby: '_distance',
        page_size: String(pageSize),
        page_index: String(page),
        key: TENCENT_LBS_KEY,
      });
      url = `https://apis.map.qq.com/ws/place/v1/search?${params.toString()}`;
      cacheKey = `search:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}:${radius}:${page}:${pageSize}:${kw}`;
    }

    const amapParams = new URLSearchParams({
      location: `${gcj.lng.toFixed(6)},${gcj.lat.toFixed(6)}`,
      types: '050000',
      radius: String(Math.min(10000, Math.max(500, radius))),
      sortrule: 'distance',
      show_fields: 'business,photos',
      page_size: '25',
      page_num: String(page),
    });
    if (mode !== 'all' || keyword) {
      amapParams.set('keywords', keyword || '面馆');
    }
    const amapCacheKey = `amap:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}:${radius}:${page}:${mode === 'all' && !keyword ? '_all_' : keyword || '面馆'}`;
    const baiduQueryWord = mode === 'all' && !keyword ? '美食' : keyword || '面馆';
    const baiduParams = new URLSearchParams({
      query: baiduQueryWord,
      tag: '美食',
      location: `${gcj.lat.toFixed(6)},${gcj.lng.toFixed(6)}`,
      radius: String(Math.min(10000, Math.max(500, radius))),
      coord_type: '2',
      ret_coordtype: 'gcj02ll',
      scope: '2',
      filter: 'sort_name:distance|sort_rule:1',
      page_size: '20',
      page_num: String(Math.max(0, page - 1)),
      output: 'json',
    });
    const baiduCacheKey = `baidu:${gcj.lat.toFixed(3)},${gcj.lng.toFixed(3)}:${radius}:${page}:${baiduQueryWord}`;

    const [res, amapPois, baiduPois] = await Promise.all([
      fetchCachedTencent<{
        status: number;
        message?: string;
        count?: number;
        data?: Array<{
          id: string;
          title: string;
          address: string;
          tel?: string;
          category: string;
          location: { lat: number; lng: number };
          _distance?: number;
          ad_info?: { city?: string; district?: string };
        }>;
      }>(url, cacheKey, 300_000),
      queryAmapNode(amapParams, amapCacheKey, 300_000),
      queryBaiduNode(baiduParams, baiduCacheKey, 300_000),
    ]);

    if (res.status !== 0) {
      return c.json({ error: res.message || `腾讯位置服务错误 (${res.status})` }, 502);
    }

    const pois = res.data ?? [];
    const currentUser = resolveOptionalUser(c.req.header('Authorization'));

    let contribRows: Array<Record<string, unknown>> = [];
    let myEntryRows: Array<Record<string, unknown>> = [];
    if (pois.length > 0) {
      const poiIds = pois.map((p) => p.id);
      const names = Array.from(new Set(pois.map((p) => p.title.trim()).filter(Boolean)));
      const idPh = poiIds.map(() => '?').join(',');
      const namePh = names.map(() => '?').join(',');
      contribRows = db
        .prepare(
          `SELECT poi_id, shop_name, overall_score
           FROM public_contributions
           WHERE revoked_at IS NULL AND (poi_id IN (${idPh}) OR shop_name IN (${namePh}))`
        )
        .all(...poiIds, ...names) as Array<Record<string, unknown>>;

      if (currentUser) {
        myEntryRows = db
          .prepare(
            `SELECT poi_id, shop_name, overall_score, revisit, created_at
             FROM entries
             WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
               AND (poi_id IN (${idPh}) OR (poi_id IS NULL AND shop_name IN (${namePh})))
             ORDER BY created_at DESC`
          )
          .all(currentUser.id, ...poiIds, ...names) as Array<Record<string, unknown>>;
      }
    }

    const places = pois.map((poi) => {
      const pub = contribRows.filter(
        (r) => String(r.poi_id ?? '') === poi.id || String(r.shop_name).trim() === poi.title.trim()
      );
      let pubSum = 0;
      for (const r of pub) pubSum += Number(r.overall_score);

      const mine = myEntryRows.filter(
        (r) => String(r.poi_id ?? '') === poi.id || (!r.poi_id && String(r.shop_name).trim() === poi.title.trim())
      );
      const myStats =
        mine.length > 0
          ? {
              count: mine.length,
              avgScore: Number(
                (mine.reduce((acc, r) => acc + Number(r.overall_score), 0) / mine.length).toFixed(1)
              ),
              latestScore: Number(mine[0].overall_score),
              revisit: mine[0].revisit as 'must' | 'maybe' | 'no',
            }
          : undefined;

      const amap =
        amapPois.length > 0
          ? matchAmapPoiNode(poi.title, poi.location.lat, poi.location.lng, amapPois)
          : null;
      const baidu =
        baiduPois.length > 0
          ? matchBaiduPoiNode(poi.title, poi.location.lat, poi.location.lng, baiduPois)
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
        myStats,
        communityStats: {
          reviewCount: pub.length,
          avgScore: pub.length > 0 ? Number((pubSum / pub.length).toFixed(1)) : null,
          topTags: [] as string[],
        },
        amap: amap ?? undefined,
        baidu: baidu ?? undefined,
      };
    });

    const totalCount = res.count ?? places.length;
    return c.json({
      count: totalCount,
      page,
      pageSize,
      hasMore: page * pageSize < totalCount && places.length === pageSize,
      center: gcj,
      amapPending: false,
      places,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '搜索附近面馆失败' }, 502);
  }
});

app.post('/api/places/amap-enrich', async (c) => {
  if (!AMAP_WEB_KEY) return c.json({ matched: {} });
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
    return c.json({ matched: {} });
  }
  const kw = (body.keyword || '').trim();
  const mode = body.mode === 'all' ? 'all' : 'noodle';
  const radius = Math.min(10000, Math.max(500, Number(body.radius || 2000)));
  const page = Math.max(1, Math.min(10, Number(body.page || 1)));
  const amapParams = new URLSearchParams({
    location: `${body.lng.toFixed(6)},${body.lat.toFixed(6)}`,
    types: '050000',
    radius: String(radius),
    sortrule: 'distance',
    show_fields: 'business,photos',
    page_size: '25',
    page_num: String(page),
  });
  if (mode !== 'all' || kw) amapParams.set('keywords', kw || '面馆');
  const pois = await queryAmapNode(
    amapParams,
    `amap:${body.lat.toFixed(3)},${body.lng.toFixed(3)}:${radius}:${page}:${mode === 'all' && !kw ? '_all_' : kw || '面馆'}`,
    600_000
  );
  const matched: Record<string, NodeAmapExternal> = {};
  for (const item of body.items.slice(0, 25)) {
    const m = matchAmapPoiNode(item.title, item.lat, item.lng, pois);
    if (m) matched[item.id] = m;
  }
  return c.json({ matched });
});

async function invokeNodeOpenAiTool<T>(opts: {
  systemPrompt: string;
  userPrompt: string;
  toolName: string;
  toolDesc: string;
  parameters: Record<string, unknown>;
  maxTokens: number;
  timeoutMs: number;
}): Promise<T | null> {
  if (!AI_BASE_URL || !AI_API_KEY) return null;
  try {
    const res = await fetch(`${AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        temperature: 0.45,
        max_tokens: opts.maxTokens,
        reasoning: { effort: 'low' },
        tools: [
          {
            type: 'function',
            function: {
              name: opts.toolName,
              description: opts.toolDesc,
              parameters: opts.parameters,
            },
          },
        ],
        tool_choice: { type: 'function', function: { name: opts.toolName } },
        messages: [
          { role: 'system', content: opts.systemPrompt },
          { role: 'user', content: opts.userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ function?: { arguments?: string } }>;
        };
      }>;
    };
    const raw =
      payload.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments ||
      payload.choices?.[0]?.message?.content ||
      '';
    const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```json\s*|```/gi, '').trim();
    if (!cleaned) return null;
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      const a = cleaned.indexOf('{');
      const b = cleaned.lastIndexOf('}');
      return a !== -1 && b > a ? (JSON.parse(cleaned.slice(a, b + 1)) as T) : null;
    }
  } catch {
    return null;
  }
}

async function fetchAmapWeatherNode(
  district?: string,
  city?: string
): Promise<{ city: string; weather: string; temperature: number; humidity?: string; summary: string } | null> {
  if (!AMAP_WEB_KEY) return null;
  const target = (district || city || '').trim();
  if (!target) return null;
  const key = `weather:${target}`;
  const hit = LBS_CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.data as { city: string; weather: string; temperature: number; humidity?: string; summary: string };
  }
  try {
    const res = await fetch(
      `https://restapi.amap.com/v3/weather/weatherInfo?key=${encodeURIComponent(AMAP_WEB_KEY)}&city=${encodeURIComponent(target)}&extensions=base`,
      { signal: AbortSignal.timeout(1000) }
    );
    const data = (await res.json()) as {
      status?: string;
      lives?: Array<{ city?: string; weather?: string; temperature?: string; humidity?: string }>;
    };
    const live = data.status === '1' ? data.lives?.[0] : undefined;
    if (!live?.weather || !live.temperature) return null;
    const temp = Math.round(Number(live.temperature));
    if (!Number.isFinite(temp)) return null;
    const feel = temp <= 10 ? '偏冷适合热汤面' : temp <= 18 ? '微凉适合暖胃面' : temp >= 28 ? '偏热适合清爽拌面/冷面' : '气温舒适';
    const out = {
      city: live.city || target,
      weather: live.weather,
      temperature: temp,
      humidity: live.humidity,
      summary: `${live.city || target} ${live.weather} ${temp}°C（${feel}）`,
    };
    LBS_CACHE.set(key, { expiresAt: Date.now() + 1800_000, data: out });
    return out;
  } catch {
    return null;
  }
}

// Node 22 isomorphic AI recommendation endpoint (real DeepSeek Tool Calling + rule fallback)
app.post('/api/ai/recommend', async (c) => {
  if (!TENCENT_LBS_KEY) {
    return c.json({ error: '服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）' }, 503);
  }
  const body = await c.req
    .json<{
      query?: string;
      location?: { lat: number; lng: number; city?: string; district?: string; landmark?: string };
      localTime?: string;
      excludePoiIds?: string[];
      constraints?: NodeAiConstraint[];
      disablePersonalization?: boolean;
      tasteSummary?: {
        favoriteCategories?: string[];
        topTags?: string[];
        recentShopNames?: string[];
        blacklistedShopNames?: string[];
        blacklistedPoiIds?: string[];
      };
      previousContext?: { lastQuery: string; lastKeywords: string[]; lastMaxPrice?: number };
    }>()
    .catch(() => null);

  const query = (body?.query || '').trim().slice(0, 200);
  if (!query || !body?.location || !Number.isFinite(Number(body.location.lat))) {
    return c.json({ error: '请提供想吃的需求描述和有效定位' }, 400);
  }

  const personalization = resolveNodeAiPersonalization(body);

  const t0 = Date.now();
  const lat = Number(body.location.lat);
  const lng = Number(body.location.lng);
  const wantsSse =
    (c.req.header('Accept') || '').includes('text/event-stream') &&
    c.req.query('format') !== 'json';

  const runNodeWorkflow = async (emit: (event: string, data: unknown) => void) => {
    emit('stage', { step: 'planning', label: '正在解析你的条件与当下心情…' });
    const weather = await fetchAmapWeatherNode(body.location?.district, body.location?.city);
    const constraints: NodeAiConstraint[] =
      Array.isArray(body.constraints) && body.constraints.length > 0
        ? body.constraints
        : parseConstraintsNode(query);
    const noSpicy = constraints.some((c) => c.kind === 'no_spicy');
    const budgetC = constraints.find((c) => c.kind === 'max_price' && typeof c.value === 'number');

    const kwFallback = noSpicy
      ? query.match(/拉面|牛肉面|乌冬|拌面|意面|阳春面|刀削面/)?.[0] || '清汤面'
      : query.match(/拉面|牛肉面|重庆小面|拌面|意面|乌冬|米线|酸辣粉|刀削面/)?.[0] || '面馆';
    const maxPriceFallback =
      typeof budgetC?.value === 'number' ? budgetC.value : body.previousContext?.lastMaxPrice;

    const llmPlan = await invokeNodeOpenAiTool<{
      empathyOpening?: string;
      noodleConcepts?: Array<{ name: string; reason: string; category: string }>;
      searchKeywords?: string[];
      mode?: 'noodle' | 'all';
      radius?: number;
      maxPrice?: number;
    }>({
      systemPrompt:
        '你是《麺と私》AI 选面小助手，性格温柔可爱。必须调用 plan_noodle_search 返回共情回应、2~3个面食建议与1~2个地图搜店名词关键词（如拉面/牛肉面/面馆/拌面/意面/乌冬/米线，禁填形容词）。',
      userPrompt: `位置：${[body.location?.city, body.location?.district, body.location?.landmark].filter(Boolean).join('·') || '附近'}${weather ? `\n实时天气：${weather.summary}` : ''}${!personalization.disablePersonalization && personalization.effectiveTasteSummary?.favoriteCategories?.length ? `\n偏好品类：${personalization.effectiveTasteSummary.favoriteCategories.join('/')}` : ''}\n用户说："""${query}"""`,
      toolName: 'plan_noodle_search',
      toolDesc: '规划吃面建议与搜店关键词',
      parameters: {
        type: 'object',
        properties: {
          empathyOpening: { type: 'string' },
          noodleConcepts: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, reason: { type: 'string' }, category: { type: 'string' } },
              required: ['name', 'reason', 'category'],
            },
          },
          searchKeywords: { type: 'array', items: { type: 'string' } },
          mode: { type: 'string', enum: ['noodle', 'all'] },
          radius: { type: 'number' },
          maxPrice: { type: 'number' },
        },
        required: ['empathyOpening', 'noodleConcepts', 'searchKeywords'],
      },
      maxTokens: 1400,
      timeoutMs: 11_000,
    });

    const keywords =
      Array.isArray(llmPlan?.searchKeywords) && llmPlan.searchKeywords.length > 0
        ? llmPlan.searchKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 2)
        : [kwFallback];
    const mode = llmPlan?.mode === 'all' ? 'all' : 'noodle';
    const radius = Math.min(5000, Math.max(500, Math.round(Number(llmPlan?.radius) || 2000)));
    const maxPrice = llmPlan?.maxPrice && Number.isFinite(llmPlan.maxPrice) ? Math.round(llmPlan.maxPrice) : maxPriceFallback;

    const plan = {
      empathyOpening:
        llmPlan?.empathyOpening?.trim() ||
        '收到你的点单啦～帮你结合当下口味和附近口碑挑几家热乎靠谱的馆子！',
      noodleConcepts:
        Array.isArray(llmPlan?.noodleConcepts) && llmPlan.noodleConcepts.length > 0
          ? llmPlan.noodleConcepts.slice(0, 3)
          : [{ name: kwFallback === '面馆' ? '招牌现煮汤面' : `特色${kwFallback}`, reason: '贴合当下想吃的口味', category: 'chinese' }],
      searchKeywords: keywords,
      mode: mode as 'noodle' | 'all',
      radius,
      maxPrice,
      mustBeOpenNow: constraints.some((c) => c.kind === 'open_at' && c.hard),
      preferSoloFriendly: /一个人|一人食/.test(query),
      preferLight: /清淡|清爽/.test(query) || noSpicy,
      preferSpicy: !noSpicy && /麻辣|重辣|特辣|想吃辣|嗜辣|酸辣|香辣|辣一点|辣的/.test(query),
      avoidKeywords: noSpicy ? ['辣', '麻辣', '红油', '重庆小面', '酸辣粉'] : [],
      checkWishList: true,
    };
    const planMs = Date.now() - t0;
    emit('plan', plan);

    emit('stage', { step: 'searching', label: `正在搜附近「${keywords.join(' / ')}」并核对高德口碑…` });
    const tTools = Date.now();
    const primaryKw = keywords[0] || '面馆';
    const qs = new URLSearchParams({
      keyword: primaryKw,
      boundary: `nearby(${lat},${lng},${radius},1)`,
      filter: 'category=美食',
      orderby: '_distance',
      page_size: '14',
      page_index: '1',
      key: TENCENT_LBS_KEY,
    });
    const amapParams = new URLSearchParams({
      location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
      keywords: primaryKw,
      types: '050000',
      radius: String(radius),
      sortrule: 'distance',
      show_fields: 'business,photos',
      page_size: '25',
      page_num: '1',
    });

    const [tRes, aPois] = await Promise.all([
      fetchCachedTencent<{
        status: number;
        data?: Array<{
          id: string;
          title: string;
          address: string;
          tel?: string;
          category: string;
          location: { lat: number; lng: number };
          _distance?: number;
          ad_info?: { city?: string; district?: string };
        }>;
      }>(`https://apis.map.qq.com/ws/place/v1/search?${qs.toString()}`, `ai-t:${lat.toFixed(3)},${lng.toFixed(3)}:${primaryKw}:${radius}`, 300_000),
      queryAmapNode(amapParams, `ai-a:${lat.toFixed(3)},${lng.toFixed(3)}:${primaryKw}:${radius}`, 600_000),
    ]);

    const excluded = new Set(personalization.excludedPoiIds);
    const blacklistedNames = new Set(
      personalization.blacklistedShopNames.map((n) => normalizeCoreTitleNode(n)).filter(Boolean)
    );
    const hydrated = (tRes.data ?? [])
      .filter((p) => !excluded.has(p.id) && !blacklistedNames.has(normalizeCoreTitleNode(p.title)))
      .slice(0, 12)
      .map((poi) => {
        const amap = matchAmapPoiNode(poi.title, poi.location.lat, poi.location.lng, aPois);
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
          communityStats: { reviewCount: 0, avgScore: null, topTags: [] as string[] },
          amap: amap ?? undefined,
        };
      });
    const toolsMs = Date.now() - tTools;

    emit('stage', { step: 'ranking', label: `已核验 ${hydrated.length} 家真店，正在挑出最合拍的几家…` });
    const tRank = Date.now();
    const compact = hydrated.map((p) => ({
      id: p.id,
      title: p.title,
      distanceM: p.distance,
      amapRating: p.amap?.rating ?? null,
      costYuan: p.amap?.cost ?? null,
      openTime: p.amap?.openTime ?? null,
      tags: p.amap?.tags ?? [],
    }));
    const llmRank =
      compact.length > 0
        ? await invokeNodeOpenAiTool<{
            summaryTip?: string;
            picks?: Array<{ poiId: string; matchScore: number; badge: string; suggestedDish: string; reason: string }>;
            followUpChips?: string[];
          }>({
            systemPrompt:
              '从真实候选门店中精选3~5家最贴合用户需求的门店，调用 emit_recommendations 输出。每条 poiId 必须严格复制自候选列表 id，禁止编造。',
            userPrompt: `用户原话："""${query}"""${weather ? `\n天气：${weather.summary}` : ''}${maxPrice ? `\n预算上限：¥${maxPrice}` : ''}\n候选门店：${JSON.stringify(compact)}`,
            toolName: 'emit_recommendations',
            toolDesc: '输出精选推荐门店列表',
            parameters: {
              type: 'object',
              properties: {
                summaryTip: { type: 'string' },
                picks: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      poiId: { type: 'string' },
                      matchScore: { type: 'number' },
                      badge: { type: 'string' },
                      suggestedDish: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: ['poiId', 'matchScore', 'badge', 'suggestedDish', 'reason'],
                  },
                },
                followUpChips: { type: 'array', items: { type: 'string' } },
              },
              required: ['summaryTip', 'picks', 'followUpChips'],
            },
            maxTokens: 2200,
            timeoutMs: 12_000,
          })
        : null;
    const rankMs = Date.now() - tRank;

    const evaluated = hydrated
      .map((place) => ({
        place,
        evalRes: evaluateCandidateNode(
          place.title,
          place.category,
          place.amap?.tags ?? [],
          place.amap?.cost ?? null,
          place.amap?.openTime,
          place.distance,
          constraints
        ),
      }))
      .filter((x) => x.evalRes.bucket !== 'excluded');

    const verifiedList = evaluated.filter((x) => x.evalRes.bucket === 'verified');
    const pendingList = evaluated.filter((x) => x.evalRes.bucket === 'pending');

    const toPick = (x: (typeof evaluated)[number], idx: number, badgeOverride?: string, dishOverride?: string, reasonOverride?: string) => ({
      poiId: x.place.id,
      matchScore: Math.max(76, 94 - idx * 4),
      badge:
        badgeOverride ||
        (x.evalRes.bucket === 'verified'
          ? idx === 0
            ? '满足已设条件'
            : '条件已核实'
          : '部分待核实'),
      suggestedDish:
        dishOverride ||
        (noSpicy
          ? '清汤/不辣招牌面（点单可备注免辣）'
          : x.place.amap?.tags[0]
            ? `招牌${x.place.amap.tags[0]}`
            : '店里招牌面'),
      reason:
        reasonOverride ||
        `距你 ${x.place.distance < 1000 ? `${x.place.distance}m` : `${(x.place.distance / 1000).toFixed(1)}km`}${x.place.amap?.rating ? `，高德 ${x.place.amap.rating} 分` : ''}${x.place.amap?.cost ? `，人均约 ¥${x.place.amap.cost}` : ''}。`,
      openStatus: 'unknown' as const,
      inWishList: false,
      bucket: x.evalRes.bucket as 'verified' | 'pending',
      matchedCount: x.evalRes.matchedCount,
      pendingCount: x.evalRes.pendingCount,
      evidenceTags: x.evalRes.evidenceTags,
      missingChecks: x.evalRes.missingChecks,
      place: x.place,
    });

    const evalById = new Map(evaluated.map((x) => [x.place.id, x]));
    const usedIds = new Set<string>();
    const picks: Array<ReturnType<typeof toPick>> = [];

    for (const rawPick of llmRank?.picks ?? []) {
      const found = evalById.get(rawPick.poiId);
      if (!found || found.evalRes.bucket !== 'verified' || usedIds.has(found.place.id)) continue;
      usedIds.add(found.place.id);
      const safeDish =
        noSpicy && /(辣|红油|藤椒|泡椒|剁椒|担担|酸辣|麻辣)/.test(rawPick.suggestedDish || '')
          ? '清汤/不辣招牌面'
          : (rawPick.suggestedDish || '店里招牌面').slice(0, 28);
      picks.push(toPick(found, picks.length, rawPick.badge?.slice(0, 10), safeDish, rawPick.reason?.slice(0, 110)));
    }

    for (const item of verifiedList) {
      if (picks.length >= 4) break;
      if (usedIds.has(item.place.id)) continue;
      usedIds.add(item.place.id);
      picks.push(toPick(item, picks.length));
    }

    const pendingPicks = pendingList.slice(0, 4).map((x, idx) => toPick(x, idx));
    const relaxSuggestions: Array<{ label: string; action: 'show_pending' | 'widen_radius' | 'raise_budget' | 'switch_all'; value?: number }> = [];
    if (picks.length === 0) {
      if (pendingPicks.length > 0) relaxSuggestions.push({ label: `查看 ${pendingPicks.length} 家待核实门店`, action: 'show_pending' });
      if (radius < 4000) relaxSuggestions.push({ label: '扩大搜索范围到 4km', action: 'widen_radius', value: 4000 });
      if (typeof budgetC?.value === 'number' && budgetC.hard) {
        relaxSuggestions.push({ label: `放宽预算至 ¥${budgetC.value + 15}`, action: 'raise_budget', value: budgetC.value + 15 });
      }
    }

    const usedLlm = Boolean(llmPlan || llmRank);
    const result = {
      plan,
      constraints,
      weather: weather ?? undefined,
      summaryTip:
        picks.length === 0
          ? '按你设定的硬条件，附近暂时没有所有项都核实通过的门店，可以先看看下方待确认门店或放宽一个非忌口条件。'
          : llmRank?.summaryTip?.trim() || '挑好心仪的那一碗就出发吧，吃完走出店门前记得摘下纸围裙哦～',
      picks,
      pendingPicks,
      relaxSuggestions,
      followUpChips:
        Array.isArray(llmRank?.followUpChips) && llmRank.followUpChips.length > 0
          ? llmRank.followUpChips.slice(0, 3)
          : ['换更近一点的', '预算再低一点', '换个口味看看'],
      provider: (usedLlm ? 'primary' : 'fallback') as 'primary' | 'fallback',
      modelName: usedLlm ? AI_MODEL : 'rule-fallback',
      candidateCount: evaluated.length,
      timingMs: { plan: planMs, tools: toolsMs, rank: rankMs, total: Date.now() - t0 },
    };
    emit('result', result);
    emit('done', {});
    return result;
  };

  if (!wantsSse) {
    const res = await runNodeWorkflow(() => undefined);
    return c.json(res);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // ignore
        }
      };
      try {
        await runNodeWorkflow(send);
      } catch (err) {
        send('error', { error: err instanceof Error ? err.message : 'AI 推荐失败' });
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
    },
  });
});

// v3.6 F4 Opt-in Single-Photo Vision Recognition (Node parity)
app.post('/api/ai/vision-recognize', async (c) => {
  const body = await c.req.json<{ imageDataUrl?: string; requestId?: string }>().catch(() => null);
  const currentUser = resolveOptionalUser(c.req.header('Authorization'));
  const callerKey = currentUser ? `u:${currentUser.id}` : `ip:${c.req.header('x-forwarded-for') || 'local'}`;
  const res = await handleVisionRecognizeNode(VISION_CONFIG, callerKey, Boolean(currentUser), body);
  return c.json(res.body, res.status as 200 | 400 | 413 | 429 | 502 | 503 | 504);
});

// v3.6 F4 Opt-in Private Note Polishing (Node parity)
app.post('/api/ai/polish-note', async (c) => {
  const body = await c.req
    .json<{ text?: string; noodleName?: string; tags?: string[]; tone?: 'warm' | 'concise' }>()
    .catch(() => null);
  const res = await handleNotePolishNode(VISION_CONFIG, body);
  return c.json(res.body, res.status as 200 | 400);
});

// v4.1 F9 Opt-in Illustrated Home Cover (Node parity)
app.post('/api/ai/cover-image', async (c) => {
  const body = await c.req.json<NodeCoverImageRequestPayload>().catch(() => null);
  const currentUser = resolveOptionalUser(c.req.header('Authorization'));
  const callerKey = currentUser
    ? `u:${currentUser.id}`
    : `ip:${c.req.header('x-forwarded-for') || 'local'}`;
  const res = await handleCoverImageGenerateNode(
    IMAGE_CONFIG,
    callerKey,
    Boolean(currentUser),
    body
  );
  return c.json(res.body, res.status as 200 | 400 | 409 | 413 | 429 | 502 | 503 | 504);
});

app.get('/api/places/:poiId/reviews', async (c) => {
  const poiId = c.req.param('poiId');
  const shopName = (c.req.query('shopName') || '').trim();
  const needAmap = c.req.query('needAmap') === '1';
  const qLat = Number(c.req.query('lat'));
  const qLng = Number(c.req.query('lng'));
  const currentUser = resolveOptionalUser(c.req.header('Authorization'));

  let amapFallback: NodeAmapExternal | null = null;
  if (needAmap && AMAP_WEB_KEY && shopName && Number.isFinite(qLat) && Number.isFinite(qLng)) {
    const cleanKw = normalizeCoreTitleNode(shopName) || shopName;
    const p = new URLSearchParams({
      location: `${qLng.toFixed(6)},${qLat.toFixed(6)}`,
      keywords: cleanKw,
      types: '050000',
      radius: '400',
      sortrule: 'distance',
      show_fields: 'business,photos',
      page_size: '5',
      page_num: '1',
    });
    const list = await queryAmapNode(p, `amap-one:${qLat.toFixed(3)},${qLng.toFixed(3)}:${cleanKw}`, 1800_000);
    amapFallback = matchAmapPoiNode(shopName, qLat, qLng, list);
  }

  const contribSql = shopName
    ? `SELECT * FROM public_contributions WHERE revoked_at IS NULL AND (poi_id = ? OR shop_name = ?) ORDER BY published_at DESC LIMIT 50`
    : `SELECT * FROM public_contributions WHERE revoked_at IS NULL AND poi_id = ? ORDER BY published_at DESC LIMIT 50`;
  const pubRows = (shopName
    ? db.prepare(contribSql).all(poiId, shopName)
    : db.prepare(contribSql).all(poiId)) as Array<Record<string, unknown>>;

  let mineRows: Array<Record<string, unknown>> = [];
  if (currentUser) {
    const mySql = shopName
      ? `SELECT e.*, u.nickname FROM entries e JOIN users u ON u.id = e.user_id
         WHERE e.user_id = ? AND e.deleted_at IS NULL AND e.trashed_at IS NULL
           AND (e.poi_id = ? OR (e.poi_id IS NULL AND e.shop_name = ?))
         ORDER BY e.eaten_at DESC, e.created_at DESC LIMIT 30`
      : `SELECT e.*, u.nickname FROM entries e JOIN users u ON u.id = e.user_id
         WHERE e.user_id = ? AND e.deleted_at IS NULL AND e.trashed_at IS NULL AND e.poi_id = ?
         ORDER BY e.eaten_at DESC, e.created_at DESC LIMIT 30`;
    mineRows = (shopName
      ? db.prepare(mySql).all(currentUser.id, poiId, shopName)
      : db.prepare(mySql).all(currentUser.id, poiId)) as Array<Record<string, unknown>>;
  }

  let sum = 0;
  let scoreOnlyCount = 0;
  let shortReviewCount = 0;
  for (const r of pubRows) {
    sum += Number(r.overall_score);
    if (r.scope === 'short_review') shortReviewCount += 1;
    else scoreOnlyCount += 1;
  }

  const fmtMine = (r: Record<string, unknown>) => {
    const photos = JSON.parse(String(r.photos_json || '[]')) as string[];
    const tags = JSON.parse(String(r.tags_json || '[]')) as string[];
    return {
      id: String(r.id),
      isMine: true,
      authorLabel: `${String(r.nickname)}（我）`,
      noodleName: String(r.noodle_name),
      category: String(r.category),
      overallScore: Number(r.overall_score),
      revisit: r.revisit as 'must' | 'maybe' | 'no',
      stamp: r.stamp ? String(r.stamp) : undefined,
      tags,
      price: r.price !== null && r.price !== undefined ? Number(r.price) : undefined,
      eatenAt: String(r.eaten_at),
      note: String(r.note ?? ''),
      coverPhoto: photos[0] ?? undefined,
    };
  };

  return c.json({
    summary: {
      reviewCount: pubRows.length,
      scoreOnlyCount,
      shortReviewCount,
      avgScore: pubRows.length > 0 ? Number((sum / pubRows.length).toFixed(1)) : null,
      revisitMustPercent: 0,
      subScoreAvg: null,
      topTags: [],
    },
    myReviews: mineRows.map(fmtMine),
    publicReviews: pubRows
      .filter((r) => r.scope === 'short_review')
      .map((r) => ({
        id: String(r.id),
        entryId: String(r.entry_id),
        isMine: Boolean(currentUser && String(r.user_id) === currentUser.id),
        authorLabel:
          currentUser && String(r.user_id) === currentUser.id
            ? `${String(r.author_label)}（我已公开）`
            : String(r.author_label || maskNicknameNode('面友')),
        noodleName: String(r.noodle_name),
        category: String(r.category),
        overallScore: Number(r.overall_score),
        revisit: (Number(r.overall_score) >= 4 ? 'must' : 'maybe') as 'must' | 'maybe' | 'no',
        tags: [] as string[],
        eatenAt: new Date(Number(r.published_at)).toISOString().slice(0, 10),
        note: String(r.short_comment ?? ''),
        coverPhoto: r.public_photo_url ? String(r.public_photo_url) : undefined,
        publishedAt: Number(r.published_at),
      })),
    amap: amapFallback ?? undefined,
  });
});

app.post('/api/auth/register', async (c) => {
  const body = await c.req
    .json<{ username?: string; password?: string; nickname?: string }>()
    .catch(() => null);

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
  const existing = db
    .prepare('SELECT id FROM users WHERE username_lower = ?')
    .get(usernameLower) as { id: string } | undefined;

  if (existing) {
    return c.json({ error: '这个用户名已经被占用了，换一个或者直接登录吧' }, 409);
  }

  const userId = crypto.randomUUID();
  const now = Date.now();
  const { hash, salt } = hashPassword(password);

  db.prepare(
    `INSERT INTO users (id, username, username_lower, nickname, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(userId, username, usernameLower, nickname, hash, salt, now);

  const token = createSession(userId);
  return c.json(
    {
      token,
      storage: 'disk',
      user: { id: userId, username, nickname, createdAt: now },
    },
    201
  );
});

app.post('/api/auth/login', async (c) => {
  const body = await c.req
    .json<{ username?: string; password?: string }>()
    .catch(() => null);

  const username = body?.username?.trim() ?? '';
  const password = body?.password ?? '';
  if (!username || !password) {
    return c.json({ error: '请输入用户名和密码' }, 400);
  }

  const row = db
    .prepare(
      `SELECT id, username, nickname, password_hash, password_salt, created_at
       FROM users WHERE username_lower = ?`
    )
    .get(username.toLowerCase()) as
    | {
        id: string;
        username: string;
        nickname: string;
        password_hash: string;
        password_salt: string;
        created_at: number;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
    return c.json({ error: '用户名或密码不正确' }, 401);
  }

  const token = createSession(row.id);
  return c.json({
    token,
    storage: 'disk',
    user: {
      id: row.id,
      username: row.username,
      nickname: row.nickname,
      createdAt: row.created_at,
    },
  });
});

app.get('/api/uploads/:id', (c) => {
  const id = c.req.param('id');
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
    return c.json({ error: '无效图片路径' }, 400);
  }
  const meta = db
    .prepare('SELECT user_id, content_type, visibility, revoked_at FROM media_meta WHERE id = ?')
    .get(id) as
    | { user_id: string; content_type: string; visibility: string; revoked_at: number | null }
    | undefined;

  if (meta?.revoked_at) {
    c.header('Cache-Control', 'no-store');
    return c.json({ error: '该公开图片已被作者撤回' }, 410);
  }

  const isPublic = meta ? meta.visibility === 'public' : id.startsWith('pub-');
  if (!isPublic) {
    const user = resolveOptionalUser(c.req.header('Authorization'));
    if (!user) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: '私密手账照片需要登录后才能查看' }, 401);
    }
    if (meta && meta.user_id !== user.id) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: '无权访问其他用户的私密照片' }, 403);
    }
  }

  const filePath = path.join(UPLOADS_DIR, id);
  if (!fs.existsSync(filePath)) {
    return c.json({ error: '图片不存在' }, 404);
  }
  const data = fs.readFileSync(filePath);
  return new Response(data, {
    headers: {
      'Content-Type': meta?.content_type || extToMime(path.extname(id)),
      'Cache-Control': isPublic ? 'public, max-age=3600' : 'private, no-store',
      ...(isPublic ? {} : { Vary: 'Authorization' }),
      'Access-Control-Allow-Origin': '*',
    },
  });
});

const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: '登录已失效，请重新登录' }, 401);
  }
  const tokenHash = sha256Hex(authHeader.slice(7).trim());
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.nickname, u.created_at, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: string;
        username: string;
        nickname: string;
        created_at: number;
        expires_at: number;
      }
    | undefined;

  if (!row || row.expires_at < Date.now()) {
    if (row) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return c.json({ error: '登录已失效，请重新登录' }, 401);
  }

  c.set('user', {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    createdAt: row.created_at,
  });
  c.set('tokenHash', tokenHash);
  await next();
};

app.get('/api/auth/me', requireAuth, (c) => {
  return c.json({ user: c.get('user'), storage: 'r2' });
});

app.post('/api/auth/logout', requireAuth, (c) => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(c.get('tokenHash'));
  return c.json({ ok: true });
});

app.post('/api/uploads', requireAuth, async (c) => {
  const contentTypeHeader = c.req.header('Content-Type') ?? '';
  try {
    let bytes: Buffer;
    let contentType: string;

    if (contentTypeHeader.includes('multipart/form-data')) {
      const formBody = await c.req.parseBody();
      const file = formBody.file;
      if (!file || typeof file === 'string') {
        return c.json({ error: '缺少上传图片文件' }, 400);
      }
      bytes = Buffer.from(await file.arrayBuffer());
      contentType = (file.type || 'image/jpeg').toLowerCase();
    } else {
      const body = await c.req.json<{ dataUrl?: string }>().catch(() => null);
      if (!body?.dataUrl) {
        return c.json({ error: '缺少图片内容' }, 400);
      }
      const match = body.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) {
        return c.json({ error: '图片格式无效' }, 400);
      }
      contentType = match[1].toLowerCase();
      bytes = Buffer.from(match[2], 'base64');
    }

    if (!ALLOWED_MIME.has(contentType)) {
      return c.json({ error: '暂不支持该图片格式' }, 400);
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      return c.json({ error: '单张图片不能超过 2.5MB' }, 400);
    }

    const user = c.get('user');
    const ext =
      contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
    const id = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, id), bytes);
    db.prepare(
      `INSERT INTO media_meta (id, user_id, content_type, visibility, created_at)
       VALUES (?, ?, ?, 'private', ?)`
    ).run(id, user.id, contentType, Date.now());

    return c.json({ id, url: `/api/uploads/${id}`, backend: 'disk', visibility: 'private' }, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '图片上传失败' }, 400);
  }
});

// --- R1: Public Review Contributions ---
app.get('/api/contributions/mine', requireAuth, (c) => {
  const user = c.get('user');
  const allRows = db
    .prepare('SELECT * FROM public_contributions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200')
    .all(user.id) as Array<Record<string, unknown>>;
  const active = allRows.filter((r) => r.revoked_at == null).map(rowToContributionNode);
  const revoked = allRows.filter((r) => r.revoked_at != null).map(rowToContributionNode);
  const activeEntryIds = new Set(active.map((a) => a.entryId));
  const legacyRows = db
    .prepare(
      `SELECT id, noodle_name, shop_name, poi_id, overall_score, eaten_at
       FROM entries WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
         AND is_homemade = 0 AND is_public_review = 1
       ORDER BY eaten_at DESC, updated_at DESC LIMIT 100`
    )
    .all(user.id) as Array<Record<string, unknown>>;
  const legacyPending = legacyRows
    .filter((r) => !activeEntryIds.has(String(r.id)))
    .map((r) => ({
      id: String(r.id),
      noodleName: String(r.noodle_name),
      shopName: String(r.shop_name),
      poiId: r.poi_id ? String(r.poi_id) : undefined,
      overallScore: Number(r.overall_score),
      eatenAt: String(r.eaten_at),
    }));
  return c.json({ active, revoked, legacyPending });
});

app.post('/api/contributions', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{
      entryId?: string;
      scope?: PublicContributionScope;
      shortComment?: string;
      poiId?: string;
      sourcePhotoUrl?: string;
      photoDataUrl?: string;
      keepExistingPhoto?: boolean;
    }>()
    .catch(() => null);
  if (!body?.entryId) return c.json({ error: '缺少手账 ID' }, 400);
  try {
    const contribution = publishContributionNode(db, UPLOADS_DIR, user, maskNicknameNode, {
      entryId: body.entryId,
      scope: body.scope === 'short_review' ? 'short_review' : 'score_only',
      shortComment: body.shortComment,
      poiId: body.poiId,
      sourcePhotoUrl: body.sourcePhotoUrl,
      photoDataUrl: body.photoDataUrl,
      keepExistingPhoto: body.keepExistingPhoto,
    });
    return c.json({ contribution }, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '发布公开评价失败' }, 400);
  }
});

app.post('/api/contributions/:entryId/revoke', requireAuth, (c) => {
  const user = c.get('user');
  const res = revokeContributionNode(db, UPLOADS_DIR, user.id, c.req.param('entryId'));
  return c.json({ ok: true, ...res });
});

app.post('/api/contributions/revoke-all', requireAuth, (c) => {
  const user = c.get('user');
  const rows = db
    .prepare('SELECT entry_id, public_photo_id FROM public_contributions WHERE user_id = ? AND revoked_at IS NULL')
    .all(user.id) as Array<{ entry_id: string; public_photo_id: string | null }>;
  const now = Date.now();
  db.prepare(
    'UPDATE public_contributions SET revoked_at = ?, updated_at = ?, public_photo_url = NULL WHERE user_id = ? AND revoked_at IS NULL'
  ).run(now, now, user.id);
  for (const r of rows) {
    if (r.public_photo_id) revokePublicMediaNode(db, UPLOADS_DIR, user.id, r.public_photo_id);
  }
  db.prepare('UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND is_public_review = 1').run(user.id);
  return c.json({ ok: true, revokedCount: rows.length });
});

app.post('/api/contributions/dismiss-legacy', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ entryIds?: string[] }>().catch(() => null);
  if (Array.isArray(body?.entryIds) && body.entryIds.length > 0) {
    const clean = body.entryIds.slice(0, 100);
    const ph = clean.map(() => '?').join(',');
    db.prepare(`UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id IN (${ph})`).run(user.id, ...clean);
    return c.json({ ok: true, cleared: clean.length });
  }
  db.prepare('UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND is_public_review = 1').run(user.id);
  return c.json({ ok: true, cleared: 0 });
});

// --- R3 & R5: Sync v2 ---
app.post('/api/sync/v2', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await c.req
    .json<{ cursor?: number; limit?: number; ops?: NodeSyncV2Op[] }>()
    .catch(() => null);
  return c.json(processSyncV2Node(db, UPLOADS_DIR, user, body ?? {}));
});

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

  const getEntryUpdated = db.prepare(
    'SELECT updated_at FROM entries WHERE user_id = ? AND id = ?'
  );
  const upsertEntry = db.prepare(`
    INSERT INTO entries (
      id, user_id, noodle_name, shop_name, is_homemade, category,
      overall_score, sub_scores_json, revisit, stamp, tags_json,
      price, eaten_at, weather, companion, note, photos_json,
      use_film_filter, poi_id, shop_address, shop_lat, shop_lng, is_public_review,
      created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      is_public_review = excluded.is_public_review,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at
  `);

  for (const item of incomingEntries) {
    if (!item || typeof item.id !== 'string' || typeof item.updatedAt !== 'number') continue;
    const existing = getEntryUpdated.get(user.id, item.id) as { updated_at: number } | undefined;
    if (existing && existing.updated_at > item.updatedAt) continue;

    const seq = allocateNextSeqNode(db, user.id);
    upsertEntry.run(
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
      0,
      Number(item.createdAt ?? item.updatedAt),
      item.updatedAt,
      item.deletedAt ?? null
    );
    db.prepare('UPDATE entries SET server_version = server_version + 1, change_seq = ? WHERE user_id = ? AND id = ?').run(seq, user.id, item.id);
  }

  const getWishUpdated = db.prepare(
    'SELECT updated_at FROM wishes WHERE user_id = ? AND id = ?'
  );
  const upsertWish = db.prepare(`
    INSERT INTO wishes (
      id, user_id, shop_name, recommended_noodle, area, source,
      memo, poi_id, address, tel, lat, lng,
      visited, linked_entry_id, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at
  `);

  for (const w of incomingWishes) {
    if (!w || typeof w.id !== 'string' || typeof w.updatedAt !== 'number') continue;
    const existing = getWishUpdated.get(user.id, w.id) as { updated_at: number } | undefined;
    if (existing && existing.updated_at > w.updatedAt) continue;

    const wSeq = allocateNextSeqNode(db, user.id);
    upsertWish.run(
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
      Number(w.createdAt ?? w.updatedAt),
      w.updatedAt,
      w.deletedAt ?? null
    );
    db.prepare('UPDATE wishes SET server_version = server_version + 1, change_seq = ? WHERE user_id = ? AND id = ?').run(wSeq, user.id, w.id);
  }

  const entryRows = db
    .prepare('SELECT * FROM entries WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC')
    .all(user.id, since) as Array<Record<string, unknown>>;

  const wishRows = db
    .prepare('SELECT * FROM wishes WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC')
    .all(user.id, since) as Array<Record<string, unknown>>;

  const entries: SyncEntryPayload[] = entryRows.map((r) => ({
    id: String(r.id),
    noodleName: String(r.noodle_name),
    shopName: String(r.shop_name),
    isHomemade: Number(r.is_homemade) === 1,
    category: String(r.category),
    overallScore: Number(r.overall_score),
    subScores: r.sub_scores_json ? JSON.parse(String(r.sub_scores_json)) : undefined,
    revisit: r.revisit as 'must' | 'maybe' | 'no',
    stamp: r.stamp ? String(r.stamp) : undefined,
    tags: JSON.parse(String(r.tags_json || '[]')),
    price: r.price !== null && r.price !== undefined ? Number(r.price) : undefined,
    eatenAt: String(r.eaten_at),
    weather: r.weather ? String(r.weather) : undefined,
    companion: r.companion ? String(r.companion) : undefined,
    note: String(r.note ?? ''),
    photos: JSON.parse(String(r.photos_json || '[]')),
    useFilmFilter: Number(r.use_film_filter) === 1,
    poiId: r.poi_id ? String(r.poi_id) : undefined,
    shopAddress: r.shop_address ? String(r.shop_address) : undefined,
    shopLat: r.shop_lat !== null && r.shop_lat !== undefined ? Number(r.shop_lat) : undefined,
    shopLng: r.shop_lng !== null && r.shop_lng !== undefined ? Number(r.shop_lng) : undefined,
    isPublicReview: Number(r.is_public_review ?? 1) !== 0,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : undefined,
  }));

  const wishes: SyncWishPayload[] = wishRows.map((r) => ({
    id: String(r.id),
    shopName: String(r.shop_name),
    recommendedNoodle: String(r.recommended_noodle),
    area: r.area ? String(r.area) : undefined,
    source: r.source ? String(r.source) : undefined,
    memo: r.memo ? String(r.memo) : undefined,
    poiId: r.poi_id ? String(r.poi_id) : undefined,
    address: r.address ? String(r.address) : undefined,
    tel: r.tel ? String(r.tel) : undefined,
    lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : undefined,
    lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : undefined,
    visited: Number(r.visited) === 1,
    linkedEntryId: r.linked_entry_id ? String(r.linked_entry_id) : undefined,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : undefined,
  }));

  return c.json({
    serverTime: Date.now(),
    storage: 'disk',
    entries,
    wishes,
  });
});

// --- v4.0 F6 Taste Preferences Cloud Sync (Node parity) ---
app.get('/api/preferences/taste', requireAuth, (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  const user = c.get('user');
  return c.json(getUserTastePrefsNode(db, user.id));
});

app.put('/api/preferences/taste', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  const user = c.get('user');
  const body = await c.req.json<{ prefs?: Record<string, unknown> }>().catch(() => null);
  if (!body?.prefs || typeof body.prefs !== 'object') {
    return c.json({ error: '缺少有效的偏好配置数据' }, 400);
  }
  return c.json(saveUserTastePrefsNode(db, user.id, body.prefs));
});

// --- v4.0 F7 Friend Meetup & Time-Limited Voting (Node parity) ---
app.get('/api/meetups/mine', requireAuth, (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const user = c.get('user');
  return c.json({ events: listMyMeetupsNode(db, user.id) });
});

app.post('/api/meetups', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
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
  const res = createMeetupNode(db, user.id, body);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data }, 201);
});

app.get('/api/meetups/:id', (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const eventId = c.req.param('id');
  const shareToken = c.req.query('t') || undefined;
  const voterToken = c.req.header('X-Meetup-Voter') || c.req.query('voter') || undefined;
  const currentUser = resolveOptionalUser(c.req.header('Authorization'));
  const res = getMeetupPublicNode(db, eventId, {
    shareToken,
    viewerUserId: currentUser?.id,
    voterToken,
  });
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/vote', async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const eventId = c.req.param('id');
  const body = await c.req
    .json<{ shareToken?: string; voterToken?: string; candidateId?: string }>()
    .catch(() => null);
  if (!body) return c.json({ error: '请求格式错误' }, 400);
  const currentUser = resolveOptionalUser(c.req.header('Authorization'));
  const res = voteMeetupNode(db, eventId, {
    shareToken: body.shareToken,
    voterToken: body.voterToken || c.req.header('X-Meetup-Voter') || undefined,
    candidateId: body.candidateId,
    viewerUserId: currentUser?.id,
  });
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/close-voting', requireAuth, (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const user = c.get('user');
  const res = closeMeetupVotingNode(db, c.req.param('id'), user.id);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/decide', requireAuth, async (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const user = c.get('user');
  const body = await c.req.json<{ candidateId?: string }>().catch(() => null);
  const res = decideMeetupNode(db, c.req.param('id'), user.id, body?.candidateId || '');
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

app.post('/api/meetups/:id/revoke', requireAuth, (c) => {
  c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (!MEETUP_ENABLED) return c.json({ error: '约饭投票功能暂未开启' }, 503);
  const user = c.get('user');
  const res = revokeMeetupNode(db, c.req.param('id'), user.id);
  if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409);
  return c.json({ event: res.data });
});

// Serve built Vite PWA static files
const relativeDist = path.relative(process.cwd(), DIST_DIR) || './dist';
app.use('/*', serveStatic({ root: relativeDist }));

// SPA fallback for client routes
app.get('*', (c) => {
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    return c.html(fs.readFileSync(indexPath, 'utf-8'));
  }
  return c.text('Frontend build missing. Run `pnpm build` first.', 404);
});

serve({ fetch: app.fetch, port: PORT, hostname: '0.0.0.0' }, (info) => {
  console.log(`🍜 MenNote server running at http://0.0.0.0:${info.port}`);
  console.log(`📁 Data dir: ${DATA_DIR}`);
});
