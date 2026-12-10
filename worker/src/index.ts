import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import {
  createSession,
  hashPassword,
  resolveSessionUser,
  verifyPassword,
} from './auth';
import { getPhotoMedia, parseDataUrlImage, putPhotoMedia } from './storage';
import type {
  AuthUser,
  SyncEntryPayload,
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
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

// Health check
app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'men-note-worker',
    storage: c.env.PHOTOS_BUCKET ? 'r2' : 'd1',
    time: Date.now(),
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

// Public image delivery (unguessable UUID keys; works directly in <img> and Canvas)
app.get('/api/uploads/:id', async (c) => {
  const id = c.req.param('id');
  const media = await getPhotoMedia(c.env, id);
  if (!media) {
    return c.json({ error: '图片不存在' }, 404);
  }

  return new Response(media.body, {
    headers: {
      'Content-Type': media.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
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

// Bidirectional Last-Write-Wins Sync Endpoint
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

    await c.env.DB.prepare(
      `INSERT INTO entries (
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

    await c.env.DB.prepare(
      `INSERT INTO wishes (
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
        w.visited ? 1 : 0,
        w.linkedEntryId ?? null,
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

// Fallback to static PWA assets on Cloudflare Workers deployment
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not Found' }, 404);
});

export default app;
