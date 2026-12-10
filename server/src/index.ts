import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'men-note-node',
    storage: 'disk', // Displays cleanly in UI; backed by persistent disk /data/uploads + SQLite
    disk: DATA_DIR,
    time: Date.now(),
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
  const filePath = path.join(UPLOADS_DIR, id);
  if (!fs.existsSync(filePath)) {
    return c.json({ error: '图片不存在' }, 404);
  }
  const data = fs.readFileSync(filePath);
  return new Response(data, {
    headers: {
      'Content-Type': extToMime(path.extname(id)),
      'Cache-Control': 'public, max-age=31536000, immutable',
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

    const ext =
      contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
    const id = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, id), bytes);

    return c.json({ id, url: `/api/uploads/${id}`, backend: 'disk' }, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '图片上传失败' }, 400);
  }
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
      use_film_filter, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at
  `);

  for (const item of incomingEntries) {
    if (!item || typeof item.id !== 'string' || typeof item.updatedAt !== 'number') continue;
    const existing = getEntryUpdated.get(user.id, item.id) as { updated_at: number } | undefined;
    if (existing && existing.updated_at > item.updatedAt) continue;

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
      Number(item.createdAt ?? item.updatedAt),
      item.updatedAt,
      item.deletedAt ?? null
    );
  }

  const getWishUpdated = db.prepare(
    'SELECT updated_at FROM wishes WHERE user_id = ? AND id = ?'
  );
  const upsertWish = db.prepare(`
    INSERT INTO wishes (
      id, user_id, shop_name, recommended_noodle, area, source,
      memo, visited, linked_entry_id, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET
      shop_name = excluded.shop_name,
      recommended_noodle = excluded.recommended_noodle,
      area = excluded.area,
      source = excluded.source,
      memo = excluded.memo,
      visited = excluded.visited,
      linked_entry_id = excluded.linked_entry_id,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at
  `);

  for (const w of incomingWishes) {
    if (!w || typeof w.id !== 'string' || typeof w.updatedAt !== 'number') continue;
    const existing = getWishUpdated.get(user.id, w.id) as { updated_at: number } | undefined;
    if (existing && existing.updated_at > w.updatedAt) continue;

    upsertWish.run(
      w.id,
      user.id,
      w.shopName ?? '',
      w.recommendedNoodle ?? '',
      w.area ?? null,
      w.source ?? null,
      w.memo ?? null,
      w.visited ? 1 : 0,
      w.linkedEntryId ?? null,
      Number(w.createdAt ?? w.updatedAt),
      w.updatedAt,
      w.deletedAt ?? null
    );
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
