import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export type PublicContributionScope = 'score_only' | 'short_review';

export interface NodeAuthUser {
  id: string;
  username: string;
  nickname: string;
  createdAt: number;
}

export interface NodePublicContribution {
  id: string;
  entryId: string;
  poiId: string;
  shopName: string;
  noodleName: string;
  category: string;
  overallScore: number;
  scope: PublicContributionScope;
  shortComment: string;
  publicPhotoId?: string;
  publicPhotoUrl?: string;
  authorLabel: string;
  version: number;
  publishedAt: number;
  updatedAt: number;
  revokedAt?: number | null;
}

export interface NodeSyncV2Op {
  opId: string;
  entityType: 'entry' | 'wish' | 'contribution';
  entityId: string;
  action: 'upsert' | 'trash' | 'restore' | 'purge' | 'revoke';
  baseVersion: number;
  localRev: number;
  payload?: Record<string, unknown>;
}

export type NodeAiConstraintKind =
  | 'no_spicy'
  | 'avoid_ingredient'
  | 'max_price'
  | 'open_at'
  | 'max_distance'
  | 'max_walk_min'
  | 'exclude_shop'
  | 'prefer_light'
  | 'prefer_spicy'
  | 'prefer_solo';

export interface NodeAiConstraint {
  id: string;
  kind: NodeAiConstraintKind;
  label: string;
  hard: boolean;
  value?: string | number;
  source: 'user_query' | 'user_edit' | 'preference';
}

export function initV34SchemaNode(
  db: DatabaseSync,
  ensureColumn: (table: string, col: string, def: string) => void
): void {
  ensureColumn('entries', 'server_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('entries', 'change_seq', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('entries', 'trashed_at', 'INTEGER');
  ensureColumn('entries', 'purge_after', 'INTEGER');
  ensureColumn('entries', 'shop_city', 'TEXT');
  ensureColumn('entries', 'eaten_time', 'TEXT');
  ensureColumn('entries', 'portion_size', 'TEXT');
  ensureColumn('entries', 'next_order_reminder', 'TEXT');
  ensureColumn('entries', 'reminder_scope', 'TEXT');
  ensureColumn('entries', 'custom_shop_key', 'TEXT');
  ensureColumn('entries', 'noodle_origin', 'TEXT');
  ensureColumn('entries', 'noodle_style', 'TEXT');
  ensureColumn('entries', 'explicit_score', 'INTEGER');
  ensureColumn('entries', 'explicit_category', 'INTEGER');
  ensureColumn('entries', 'cover_art', 'TEXT');
  ensureColumn('entries', 'cover_art_source', 'TEXT');
  ensureColumn('entries', 'cover_mode', 'TEXT');

  ensureColumn('wishes', 'server_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('wishes', 'change_seq', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('wishes', 'trashed_at', 'INTEGER');
  ensureColumn('wishes', 'purge_after', 'INTEGER');
  ensureColumn('wishes', 'city', 'TEXT');
  ensureColumn('wishes', 'recommend_reason', 'TEXT');
  ensureColumn('wishes', 'ref_cost', 'REAL');
  ensureColumn('wishes', 'ref_open_time', 'TEXT');
  ensureColumn('wishes', 'info_updated_at', 'INTEGER');
  ensureColumn('wishes', 'completion_type', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('wishes', 'link_status', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('wishes', 'actual_noodle_name', 'TEXT');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_entries_change_seq ON entries(user_id, change_seq);
    CREATE INDEX IF NOT EXISTS idx_entries_trashed ON entries(user_id, trashed_at, purge_after);
    CREATE INDEX IF NOT EXISTS idx_wishes_change_seq ON wishes(user_id, change_seq);
    CREATE INDEX IF NOT EXISTS idx_wishes_trashed ON wishes(user_id, trashed_at, purge_after);

    CREATE TABLE IF NOT EXISTS media_meta (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      content_type TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'private',
      source_entry_id TEXT,
      revoked_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_meta_owner ON media_meta(user_id, visibility, revoked_at);

    CREATE TABLE IF NOT EXISTS public_contributions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      entry_id TEXT NOT NULL,
      poi_id TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      noodle_name TEXT NOT NULL,
      category TEXT NOT NULL,
      overall_score REAL NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('score_only', 'short_review')),
      short_comment TEXT NOT NULL DEFAULT '',
      public_photo_id TEXT,
      public_photo_url TEXT,
      author_label TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      published_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      revoked_at INTEGER,
      UNIQUE(user_id, entry_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_pub_contrib_poi ON public_contributions(poi_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_pub_contrib_shop ON public_contributions(shop_name, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_pub_contrib_user ON public_contributions(user_id, revoked_at);

    CREATE TABLE IF NOT EXISTS sync_counters (
      user_id TEXT PRIMARY KEY,
      last_seq INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sync_applied_ops (
      user_id TEXT NOT NULL,
      op_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      result_version INTEGER NOT NULL,
      change_seq INTEGER NOT NULL,
      applied_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, op_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    UPDATE entries SET change_seq = 1 WHERE change_seq = 0;
    UPDATE wishes SET change_seq = 1 WHERE change_seq = 0;
    INSERT OR IGNORE INTO sync_counters (user_id, last_seq) SELECT id, 1 FROM users;
  `);
}

export function allocateNextSeqNode(db: DatabaseSync, userId: string): number {
  const row = db
    .prepare(
      `INSERT INTO sync_counters (user_id, last_seq) VALUES (?, 1)
       ON CONFLICT(user_id) DO UPDATE SET last_seq = last_seq + 1
       RETURNING last_seq`
    )
    .get(userId) as { last_seq: number } | undefined;
  return row?.last_seq ?? 1;
}

export function rowToContributionNode(r: Record<string, unknown>): NodePublicContribution {
  return {
    id: String(r.id),
    entryId: String(r.entry_id),
    poiId: String(r.poi_id),
    shopName: String(r.shop_name),
    noodleName: String(r.noodle_name),
    category: String(r.category),
    overallScore: Number(r.overall_score),
    scope: r.scope === 'short_review' ? 'short_review' : 'score_only',
    shortComment: String(r.short_comment ?? ''),
    publicPhotoId: r.public_photo_id ? String(r.public_photo_id) : undefined,
    publicPhotoUrl: r.public_photo_url ? String(r.public_photo_url) : undefined,
    authorLabel: String(r.author_label),
    version: Number(r.version ?? 1),
    publishedAt: Number(r.published_at),
    updatedAt: Number(r.updated_at),
    revokedAt: r.revoked_at !== null && r.revoked_at !== undefined ? Number(r.revoked_at) : null,
  };
}

export function revokePublicMediaNode(
  db: DatabaseSync,
  uploadsDir: string,
  userId: string,
  mediaId?: string | null
): void {
  if (!mediaId || !/^[a-zA-Z0-9._-]+$/.test(mediaId)) return;
  db.prepare(
    'UPDATE media_meta SET revoked_at = ? WHERE id = ? AND user_id = ? AND visibility = ?'
  ).run(Date.now(), mediaId, userId, 'public');
  try {
    const p = path.join(uploadsDir, mediaId);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

export function revokeContributionNode(
  db: DatabaseSync,
  uploadsDir: string,
  userId: string,
  entryId: string
): { revoked: boolean } {
  const existing = db
    .prepare(
      'SELECT id, public_photo_id, revoked_at FROM public_contributions WHERE user_id = ? AND entry_id = ?'
    )
    .get(userId, entryId) as
    | { id: string; public_photo_id: string | null; revoked_at: number | null }
    | undefined;

  db.prepare('UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id = ?').run(
    userId,
    entryId
  );

  if (!existing || existing.revoked_at !== null) {
    return { revoked: false };
  }

  const now = Date.now();
  db.prepare(
    'UPDATE public_contributions SET revoked_at = ?, updated_at = ?, public_photo_url = NULL WHERE user_id = ? AND entry_id = ?'
  ).run(now, now, userId, entryId);

  if (existing.public_photo_id) {
    revokePublicMediaNode(db, uploadsDir, userId, existing.public_photo_id);
  }
  return { revoked: true };
}

export function publishContributionNode(
  db: DatabaseSync,
  uploadsDir: string,
  user: NodeAuthUser,
  maskNickname: (s: string) => string,
  input: {
    entryId: string;
    scope: PublicContributionScope;
    shortComment?: string;
    poiId?: string;
    sourcePhotoUrl?: string;
    photoDataUrl?: string;
    keepExistingPhoto?: boolean;
  }
): NodePublicContribution {
  const entryRow = db
    .prepare(
      `SELECT id, noodle_name, shop_name, is_homemade, category, overall_score, poi_id, trashed_at, deleted_at
       FROM entries WHERE user_id = ? AND id = ?`
    )
    .get(user.id, input.entryId) as Record<string, unknown> | undefined;

  if (!entryRow || entryRow.deleted_at != null || entryRow.trashed_at != null) {
    throw new Error('请先将这条手账同步到云端后再发布面友评价');
  }
  if (Number(entryRow.is_homemade) === 1) {
    throw new Error('自己在家做的面仅限私人珍藏，不能发布到面馆评价哦');
  }

  const poiId = String(entryRow.poi_id || input.poiId || '').trim();
  if (!poiId) {
    throw new Error('请先为这碗面绑定具体面馆（POI），再发布给面友参考');
  }

  const scope: PublicContributionScope =
    input.scope === 'short_review' ? 'short_review' : 'score_only';
  const shortComment =
    scope === 'short_review' ? (input.shortComment || '').trim().slice(0, 140) : '';
  if (
    scope === 'short_review' &&
    !shortComment &&
    !input.sourcePhotoUrl &&
    !input.photoDataUrl &&
    !input.keepExistingPhoto
  ) {
    throw new Error('选择「公开短评」时请写一句 140 字以内的简短评价，或改选「仅贡献评分」');
  }

  const existing = db
    .prepare('SELECT * FROM public_contributions WHERE user_id = ? AND entry_id = ?')
    .get(user.id, input.entryId) as Record<string, unknown> | undefined;

  let publicPhotoId: string | null = null;
  let publicPhotoUrl: string | null = null;
  let oldPhotoToRevoke: string | null = null;

  if (scope === 'short_review') {
    if (input.photoDataUrl && input.photoDataUrl.startsWith('data:image/')) {
      const m = input.photoDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!m) throw new Error('图片格式无效');
      const mime = m[1].toLowerCase();
      const bytes = Buffer.from(m[2], 'base64');
      if (bytes.byteLength > 2.5 * 1024 * 1024) throw new Error('单张图片不能超过 2.5MB');
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      publicPhotoId = `pub-${crypto.randomUUID()}.${ext}`;
      publicPhotoUrl = `/api/uploads/${publicPhotoId}`;
      fs.writeFileSync(path.join(uploadsDir, publicPhotoId), bytes);
      db.prepare(
        `INSERT INTO media_meta (id, user_id, content_type, visibility, source_entry_id, created_at)
         VALUES (?, ?, ?, 'public', ?, ?)`
      ).run(publicPhotoId, user.id, mime, input.entryId, Date.now());
      if (existing?.public_photo_id && String(existing.public_photo_id) !== publicPhotoId) {
        oldPhotoToRevoke = String(existing.public_photo_id);
      }
    } else if (input.sourcePhotoUrl) {
      const m = input.sourcePhotoUrl.match(/\/api\/uploads\/([a-zA-Z0-9._-]+)$/);
      if (!m) throw new Error('请选择有效的手账照片');
      const srcId = m[1];
      const meta = db
        .prepare('SELECT user_id, content_type FROM media_meta WHERE id = ?')
        .get(srcId) as { user_id: string; content_type: string } | undefined;
      if (meta && meta.user_id !== user.id) {
        throw new Error('无权读取该照片');
      }
      const srcPath = path.join(uploadsDir, srcId);
      if (!fs.existsSync(srcPath)) throw new Error('无法读取该手账原图');
      const ext = path.extname(srcId) || '.jpg';
      publicPhotoId = `pub-${crypto.randomUUID()}${ext}`;
      publicPhotoUrl = `/api/uploads/${publicPhotoId}`;
      fs.copyFileSync(srcPath, path.join(uploadsDir, publicPhotoId));
      db.prepare(
        `INSERT INTO media_meta (id, user_id, content_type, visibility, source_entry_id, created_at)
         VALUES (?, ?, ?, 'public', ?, ?)`
      ).run(publicPhotoId, user.id, meta?.content_type || 'image/jpeg', input.entryId, Date.now());
      if (existing?.public_photo_id && String(existing.public_photo_id) !== publicPhotoId) {
        oldPhotoToRevoke = String(existing.public_photo_id);
      }
    } else if (input.keepExistingPhoto && existing && existing.revoked_at == null && existing.public_photo_id) {
      publicPhotoId = String(existing.public_photo_id);
      publicPhotoUrl = existing.public_photo_url ? String(existing.public_photo_url) : null;
    } else if (existing?.public_photo_id) {
      oldPhotoToRevoke = String(existing.public_photo_id);
    }
  } else if (existing?.public_photo_id) {
    oldPhotoToRevoke = String(existing.public_photo_id);
  }

  const now = Date.now();
  const id = existing ? String(existing.id) : crypto.randomUUID();
  const version = existing ? Number(existing.version ?? 1) + 1 : 1;
  const publishedAt = existing && existing.revoked_at == null ? Number(existing.published_at) : now;
  const authorLabel = maskNickname(user.nickname || user.username);

  db.prepare(
    `INSERT INTO public_contributions (
      id, user_id, entry_id, poi_id, shop_name, noodle_name, category,
      overall_score, scope, short_comment, public_photo_id, public_photo_url,
      author_label, version, published_at, updated_at, revoked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(user_id, entry_id) DO UPDATE SET
      poi_id = excluded.poi_id,
      shop_name = excluded.shop_name,
      noodle_name = excluded.noodle_name,
      category = excluded.category,
      overall_score = excluded.overall_score,
      scope = excluded.scope,
      short_comment = excluded.short_comment,
      public_photo_id = excluded.public_photo_id,
      public_photo_url = excluded.public_photo_url,
      author_label = excluded.author_label,
      version = excluded.version,
      published_at = excluded.published_at,
      updated_at = excluded.updated_at,
      revoked_at = NULL`
  ).run(
    id,
    user.id,
    input.entryId,
    poiId,
    String(entryRow.shop_name || '未知面馆'),
    String(entryRow.noodle_name || '一碗面'),
    String(entryRow.category || 'ramen'),
    Number(entryRow.overall_score),
    scope,
    shortComment,
    publicPhotoId,
    publicPhotoUrl,
    authorLabel,
    version,
    publishedAt,
    now
  );

  db.prepare('UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id = ?').run(
    user.id,
    input.entryId
  );

  if (oldPhotoToRevoke) {
    revokePublicMediaNode(db, uploadsDir, user.id, oldPhotoToRevoke);
  }

  return {
    id,
    entryId: input.entryId,
    poiId,
    shopName: String(entryRow.shop_name || '未知面馆'),
    noodleName: String(entryRow.noodle_name || '一碗面'),
    category: String(entryRow.category || 'ramen'),
    overallScore: Number(entryRow.overall_score),
    scope,
    shortComment,
    publicPhotoId: publicPhotoId ?? undefined,
    publicPhotoUrl: publicPhotoUrl ?? undefined,
    authorLabel,
    version,
    publishedAt,
    updatedAt: now,
    revokedAt: null,
  };
}

export function rowToEntryNode(r: Record<string, unknown>) {
  return {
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
    shopCity: r.shop_city ? String(r.shop_city) : undefined,
    eatenTime: r.eaten_time ? String(r.eaten_time) : undefined,
    portionSize: r.portion_size ? String(r.portion_size) : undefined,
    nextOrderReminder: r.next_order_reminder ? String(r.next_order_reminder) : undefined,
    reminderScope:
      r.reminder_scope === 'shop' || r.reminder_scope === 'dish' ? r.reminder_scope : undefined,
    customShopKey: r.custom_shop_key ? String(r.custom_shop_key) : undefined,
    noodleOrigin: r.noodle_origin ? String(r.noodle_origin) : undefined,
    noodleStyle: r.noodle_style ? String(r.noodle_style) : undefined,
    explicitScore:
      r.explicit_score === 1 ? true : r.explicit_score === 0 ? false : undefined,
    explicitCategory:
      r.explicit_category === 1 ? true : r.explicit_category === 0 ? false : undefined,
    coverArt: r.cover_art ? String(r.cover_art) : undefined,
    coverArtSource: r.cover_art_source ? String(r.cover_art_source) : undefined,
    coverMode:
      r.cover_mode === 'illustration' || r.cover_mode === 'photo'
        ? (r.cover_mode as 'illustration' | 'photo')
        : undefined,
    isPublicReview: Number(r.is_public_review ?? 0) === 1,
    serverVersion: Number(r.server_version ?? 1),
    changeSeq: Number(r.change_seq ?? 0),
    trashedAt: r.trashed_at !== null && r.trashed_at !== undefined ? Number(r.trashed_at) : null,
    purgeAfter: r.purge_after !== null && r.purge_after !== undefined ? Number(r.purge_after) : null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : null,
  };
}

export function rowToWishNode(r: Record<string, unknown>) {
  return {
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
    city: r.city ? String(r.city) : undefined,
    recommendReason: r.recommend_reason ? String(r.recommend_reason) : undefined,
    refCost: r.ref_cost !== null && r.ref_cost !== undefined ? Number(r.ref_cost) : undefined,
    refOpenTime: r.ref_open_time ? String(r.ref_open_time) : undefined,
    infoUpdatedAt:
      r.info_updated_at !== null && r.info_updated_at !== undefined
        ? Number(r.info_updated_at)
        : undefined,
    completionType:
      r.completion_type === 'manual' || r.completion_type === 'checkin'
        ? r.completion_type
        : Number(r.visited) === 1
          ? r.linked_entry_id
            ? 'checkin'
            : 'manual'
          : 'pending',
    linkStatus:
      r.link_status === 'linked' || r.link_status === 'entry_removed'
        ? r.link_status
        : r.linked_entry_id
          ? 'linked'
          : 'none',
    actualNoodleName: r.actual_noodle_name ? String(r.actual_noodle_name) : undefined,
    visited: Number(r.visited) === 1,
    linkedEntryId: r.linked_entry_id ? String(r.linked_entry_id) : undefined,
    serverVersion: Number(r.server_version ?? 1),
    changeSeq: Number(r.change_seq ?? 0),
    trashedAt: r.trashed_at !== null && r.trashed_at !== undefined ? Number(r.trashed_at) : null,
    purgeAfter: r.purge_after !== null && r.purge_after !== undefined ? Number(r.purge_after) : null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    deletedAt: r.deleted_at !== null && r.deleted_at !== undefined ? Number(r.deleted_at) : null,
  };
}

export function processSyncV2Node(
  db: DatabaseSync,
  uploadsDir: string,
  user: NodeAuthUser,
  body: { cursor?: number; limit?: number; ops?: NodeSyncV2Op[] }
) {
  const now = Date.now();
  const cursor = typeof body.cursor === 'number' && body.cursor >= 0 ? Math.floor(body.cursor) : 0;
  const limit = Math.min(300, Math.max(20, Math.floor(body.limit || 200)));
  const rawOps = Array.isArray(body.ops) ? body.ops.slice(0, 120) : [];

  // Purge expired trash rows
  const expEntries = db
    .prepare(
      `SELECT id, server_version FROM entries
       WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NOT NULL
         AND purge_after IS NOT NULL AND purge_after <= ? LIMIT 50`
    )
    .all(user.id, now) as Array<{ id: string; server_version: number }>;
  for (const e of expEntries) {
    const seq = allocateNextSeqNode(db, user.id);
    db.prepare(
      `UPDATE entries SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
       note = '', next_order_reminder = NULL, photos_json = '[]',
       cover_art = NULL, cover_art_source = NULL, cover_mode = NULL, is_public_review = 0,
       server_version = ?, change_seq = ?, updated_at = ? WHERE user_id = ? AND id = ?`
    ).run(now, (e.server_version ?? 1) + 1, seq, now, user.id, e.id);
    revokeContributionNode(db, uploadsDir, user.id, e.id);
  }

  const expWishes = db
    .prepare(
      `SELECT id, server_version FROM wishes
       WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NOT NULL
         AND purge_after IS NOT NULL AND purge_after <= ? LIMIT 50`
    )
    .all(user.id, now) as Array<{ id: string; server_version: number }>;
  for (const w of expWishes) {
    const seq = allocateNextSeqNode(db, user.id);
    db.prepare(
      `UPDATE wishes SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
       memo = NULL, server_version = ?, change_seq = ?, updated_at = ? WHERE user_id = ? AND id = ?`
    ).run(now, (w.server_version ?? 1) + 1, seq, now, user.id, w.id);
  }

  const sortedOps = [...rawOps].sort((a, b) => (a.action === 'revoke' ? 0 : 1) - (b.action === 'revoke' ? 0 : 1));
  const applied: Array<Record<string, unknown>> = [];
  const conflicts: Array<Record<string, unknown>> = [];

  for (const op of sortedOps) {
    if (!op || typeof op.opId !== 'string' || typeof op.entityId !== 'string') continue;

    const prev = db
      .prepare('SELECT result_version, change_seq FROM sync_applied_ops WHERE user_id = ? AND op_id = ?')
      .get(user.id, op.opId) as { result_version: number; change_seq: number } | undefined;

    if (prev) {
      applied.push({
        opId: op.opId,
        entityType: op.entityType,
        entityId: op.entityId,
        action: op.action,
        localRev: op.localRev ?? 0,
        serverVersion: prev.result_version,
        changeSeq: prev.change_seq,
      });
      continue;
    }

    if (op.entityType === 'contribution' && op.action === 'revoke') {
      revokeContributionNode(db, uploadsDir, user.id, op.entityId);
      const seq = allocateNextSeqNode(db, user.id);
      db.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'contribution', ?, 1, ?, ?)`
      ).run(user.id, op.opId, op.entityId, seq, now);
      applied.push({
        opId: op.opId,
        entityType: 'contribution',
        entityId: op.entityId,
        action: 'revoke',
        localRev: op.localRev ?? 0,
        serverVersion: 1,
        changeSeq: seq,
      });
      continue;
    }

    if (op.entityType === 'entry') {
      const existing = db
        .prepare('SELECT * FROM entries WHERE user_id = ? AND id = ?')
        .get(user.id, op.entityId) as Record<string, unknown> | undefined;
      const existingVer = existing ? Number(existing.server_version ?? 1) : 0;

      if (existing && existing.deleted_at != null && op.action !== 'purge') {
        conflicts.push({
          opId: op.opId,
          entityType: 'entry',
          entityId: op.entityId,
          action: op.action,
          localRev: op.localRev ?? 0,
          reason: 'purged_on_server',
          serverVersion: existingVer,
          serverRecord: rowToEntryNode(existing),
        });
        continue;
      }

      if (existing && existingVer > (op.baseVersion ?? 0)) {
        const sameTrash = op.action === 'trash' && existing.trashed_at != null;
        const samePurge = op.action === 'purge' && existing.deleted_at != null;
        if (!sameTrash && !samePurge) {
          conflicts.push({
            opId: op.opId,
            entityType: 'entry',
            entityId: op.entityId,
            action: op.action,
            localRev: op.localRev ?? 0,
            reason:
              existing.trashed_at != null && op.action === 'upsert'
                ? 'trashed_on_server'
                : 'version_mismatch',
            serverVersion: existingVer,
            serverRecord: rowToEntryNode(existing),
          });
          continue;
        }
      }

      const seq = allocateNextSeqNode(db, user.id);
      const nextVer = existing ? existingVer + 1 : 1;

      if (op.action === 'upsert' && op.payload) {
        const item = op.payload;
        db.prepare(
          `INSERT INTO entries (
            id, user_id, noodle_name, shop_name, is_homemade, category,
            overall_score, sub_scores_json, revisit, stamp, tags_json,
            price, eaten_at, weather, companion, note, photos_json,
            use_film_filter, poi_id, shop_address, shop_lat, shop_lng,
            shop_city, eaten_time, portion_size, next_order_reminder, reminder_scope, custom_shop_key,
            noodle_origin, noodle_style, explicit_score, explicit_category,
            cover_art, cover_art_source, cover_mode,
            is_public_review, server_version, change_seq, trashed_at, purge_after,
            created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL)
          ON CONFLICT(user_id, id) DO UPDATE SET
            noodle_name = excluded.noodle_name, shop_name = excluded.shop_name,
            is_homemade = excluded.is_homemade, category = excluded.category,
            overall_score = excluded.overall_score, sub_scores_json = excluded.sub_scores_json,
            revisit = excluded.revisit, stamp = excluded.stamp, tags_json = excluded.tags_json,
            price = excluded.price, eaten_at = excluded.eaten_at, weather = excluded.weather,
            companion = excluded.companion, note = excluded.note, photos_json = excluded.photos_json,
            use_film_filter = excluded.use_film_filter, poi_id = excluded.poi_id,
            shop_address = excluded.shop_address, shop_lat = excluded.shop_lat, shop_lng = excluded.shop_lng,
            shop_city = excluded.shop_city, eaten_time = excluded.eaten_time,
            portion_size = excluded.portion_size, next_order_reminder = excluded.next_order_reminder,
            reminder_scope = excluded.reminder_scope, custom_shop_key = excluded.custom_shop_key,
            noodle_origin = excluded.noodle_origin, noodle_style = excluded.noodle_style,
            explicit_score = excluded.explicit_score, explicit_category = excluded.explicit_category,
            cover_art = excluded.cover_art, cover_art_source = excluded.cover_art_source,
            cover_mode = excluded.cover_mode,
            server_version = excluded.server_version, change_seq = excluded.change_seq,
            trashed_at = excluded.trashed_at, purge_after = excluded.purge_after,
            updated_at = excluded.updated_at, deleted_at = NULL`
        ).run(
          op.entityId,
          user.id,
          String(item.noodleName ?? ''),
          String(item.shopName ?? ''),
          item.isHomemade ? 1 : 0,
          String(item.category ?? 'ramen'),
          Number(item.overallScore ?? 4),
          item.subScores ? JSON.stringify(item.subScores) : null,
          String(item.revisit ?? 'must'),
          item.stamp ? String(item.stamp) : null,
          JSON.stringify(Array.isArray(item.tags) ? item.tags : []),
          typeof item.price === 'number' ? item.price : null,
          String(item.eatenAt ?? new Date(now).toISOString().slice(0, 10)),
          item.weather ? String(item.weather) : null,
          item.companion ? String(item.companion) : null,
          String(item.note ?? ''),
          JSON.stringify(Array.isArray(item.photos) ? item.photos : []),
          item.useFilmFilter ? 1 : 0,
          item.poiId ? String(item.poiId) : null,
          item.shopAddress ? String(item.shopAddress) : null,
          typeof item.shopLat === 'number' ? item.shopLat : null,
          typeof item.shopLng === 'number' ? item.shopLng : null,
          item.shopCity ? String(item.shopCity) : null,
          item.eatenTime ? String(item.eatenTime) : null,
          item.portionSize ? String(item.portionSize) : null,
          item.nextOrderReminder ? String(item.nextOrderReminder) : null,
          item.reminderScope ? String(item.reminderScope) : null,
          item.customShopKey ? String(item.customShopKey) : null,
          item.noodleOrigin ? String(item.noodleOrigin) : null,
          item.noodleStyle ? String(item.noodleStyle) : null,
          typeof item.explicitScore === 'boolean' ? (item.explicitScore ? 1 : 0) : null,
          typeof item.explicitCategory === 'boolean' ? (item.explicitCategory ? 1 : 0) : null,
          item.coverArt ? String(item.coverArt) : null,
          item.coverArtSource ? String(item.coverArtSource) : null,
          item.coverMode === 'illustration' || item.coverMode === 'photo' ? String(item.coverMode) : null,
          nextVer,
          seq,
          typeof item.trashedAt === 'number' ? item.trashedAt : null,
          typeof item.purgeAfter === 'number' ? item.purgeAfter : null,
          Number(item.createdAt ?? now),
          Math.max(Number(item.updatedAt ?? now), now)
        );
        if (
          existing &&
          (item.isHomemade ||
            (existing.poi_id && item.poiId && String(existing.poi_id) !== String(item.poiId)) ||
            (existing.poi_id && !item.poiId))
        ) {
          revokeContributionNode(db, uploadsDir, user.id, op.entityId);
        }
      } else if (op.action === 'trash') {
        const trashedAt = typeof op.payload?.trashedAt === 'number' ? op.payload.trashedAt : now;
        if (existing) {
          db.prepare(
            `UPDATE entries SET trashed_at = ?, purge_after = ?, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          ).run(trashedAt, trashedAt + TRASH_RETENTION_MS, nextVer, seq, now, user.id, op.entityId);
        }
        revokeContributionNode(db, uploadsDir, user.id, op.entityId);
      } else if (op.action === 'restore') {
        if (existing) {
          db.prepare(
            `UPDATE entries SET trashed_at = NULL, purge_after = NULL, is_public_review = 0,
             server_version = ?, change_seq = ?, updated_at = ? WHERE user_id = ? AND id = ?`
          ).run(nextVer, seq, now, user.id, op.entityId);
        }
      } else if (op.action === 'purge') {
        if (existing) {
          db.prepare(
            `UPDATE entries SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
             note = '', next_order_reminder = NULL, photos_json = '[]',
             cover_art = NULL, cover_art_source = NULL, cover_mode = NULL, is_public_review = 0,
             server_version = ?, change_seq = ?, updated_at = ? WHERE user_id = ? AND id = ?`
          ).run(now, nextVer, seq, now, user.id, op.entityId);
        } else {
          db.prepare(
            `INSERT INTO entries (
              id, user_id, noodle_name, shop_name, is_homemade, category,
              overall_score, revisit, tags_json, eaten_at, note, photos_json,
              use_film_filter, is_public_review, server_version, change_seq,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, '', '', 0, 'other', 0, 'no', '[]', '', '', '[]', 0, 0, ?, ?, ?, ?, ?)`
          ).run(op.entityId, user.id, nextVer, seq, now, now, now);
        }
        revokeContributionNode(db, uploadsDir, user.id, op.entityId);
      }

      db.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'entry', ?, ?, ?, ?)`
      ).run(user.id, op.opId, op.entityId, nextVer, seq, now);

      applied.push({
        opId: op.opId,
        entityType: 'entry',
        entityId: op.entityId,
        action: op.action,
        localRev: op.localRev ?? 0,
        serverVersion: nextVer,
        changeSeq: seq,
      });
      continue;
    }

    if (op.entityType === 'wish') {
      const existing = db
        .prepare('SELECT * FROM wishes WHERE user_id = ? AND id = ?')
        .get(user.id, op.entityId) as Record<string, unknown> | undefined;
      const existingVer = existing ? Number(existing.server_version ?? 1) : 0;

      if (existing && existing.deleted_at != null && op.action !== 'purge') {
        conflicts.push({
          opId: op.opId,
          entityType: 'wish',
          entityId: op.entityId,
          action: op.action,
          localRev: op.localRev ?? 0,
          reason: 'purged_on_server',
          serverVersion: existingVer,
          serverRecord: rowToWishNode(existing),
        });
        continue;
      }

      if (existing && existingVer > (op.baseVersion ?? 0)) {
        const sameTrash = op.action === 'trash' && existing.trashed_at != null;
        const samePurge = op.action === 'purge' && existing.deleted_at != null;
        if (!sameTrash && !samePurge) {
          conflicts.push({
            opId: op.opId,
            entityType: 'wish',
            entityId: op.entityId,
            action: op.action,
            localRev: op.localRev ?? 0,
            reason:
              existing.trashed_at != null && op.action === 'upsert'
                ? 'trashed_on_server'
                : 'version_mismatch',
            serverVersion: existingVer,
            serverRecord: rowToWishNode(existing),
          });
          continue;
        }
      }

      const seq = allocateNextSeqNode(db, user.id);
      const nextVer = existing ? existingVer + 1 : 1;

      if (op.action === 'upsert' && op.payload) {
        const w = op.payload;
        db.prepare(
          `INSERT INTO wishes (
            id, user_id, shop_name, recommended_noodle, area, source,
            memo, poi_id, address, tel, lat, lng,
            city, recommend_reason, ref_cost, ref_open_time, info_updated_at,
            completion_type, link_status, actual_noodle_name,
            visited, linked_entry_id, server_version, change_seq,
            trashed_at, purge_after, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
          ON CONFLICT(user_id, id) DO UPDATE SET
            shop_name = excluded.shop_name, recommended_noodle = excluded.recommended_noodle,
            area = excluded.area, source = excluded.source, memo = excluded.memo,
            poi_id = excluded.poi_id, address = excluded.address, tel = excluded.tel,
            lat = excluded.lat, lng = excluded.lng,
            city = excluded.city, recommend_reason = excluded.recommend_reason,
            ref_cost = excluded.ref_cost, ref_open_time = excluded.ref_open_time,
            info_updated_at = excluded.info_updated_at,
            completion_type = excluded.completion_type, link_status = excluded.link_status,
            actual_noodle_name = excluded.actual_noodle_name,
            visited = excluded.visited, linked_entry_id = excluded.linked_entry_id,
            server_version = excluded.server_version, change_seq = excluded.change_seq,
            trashed_at = excluded.trashed_at, purge_after = excluded.purge_after,
            updated_at = excluded.updated_at, deleted_at = NULL`
        ).run(
          op.entityId,
          user.id,
          String(w.shopName ?? ''),
          String(w.recommendedNoodle ?? ''),
          w.area ? String(w.area) : null,
          w.source ? String(w.source) : null,
          w.memo ? String(w.memo) : null,
          w.poiId ? String(w.poiId) : null,
          w.address ? String(w.address) : null,
          w.tel ? String(w.tel) : null,
          typeof w.lat === 'number' ? w.lat : null,
          typeof w.lng === 'number' ? w.lng : null,
          w.city ? String(w.city) : null,
          w.recommendReason ? String(w.recommendReason) : null,
          typeof w.refCost === 'number' ? w.refCost : null,
          w.refOpenTime ? String(w.refOpenTime) : null,
          typeof w.infoUpdatedAt === 'number' ? w.infoUpdatedAt : null,
          String(w.completionType ?? (w.visited ? (w.linkedEntryId ? 'checkin' : 'manual') : 'pending')),
          String(w.linkStatus ?? (w.linkedEntryId ? 'linked' : 'none')),
          w.actualNoodleName ? String(w.actualNoodleName) : null,
          w.visited ? 1 : 0,
          w.linkedEntryId ? String(w.linkedEntryId) : null,
          nextVer,
          seq,
          typeof w.trashedAt === 'number' ? w.trashedAt : null,
          typeof w.purgeAfter === 'number' ? w.purgeAfter : null,
          Number(w.createdAt ?? now),
          Math.max(Number(w.updatedAt ?? now), now)
        );
      } else if (op.action === 'trash') {
        const trashedAt = typeof op.payload?.trashedAt === 'number' ? op.payload.trashedAt : now;
        if (existing) {
          db.prepare(
            `UPDATE wishes SET trashed_at = ?, purge_after = ?, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          ).run(trashedAt, trashedAt + TRASH_RETENTION_MS, nextVer, seq, now, user.id, op.entityId);
        }
      } else if (op.action === 'restore') {
        if (existing) {
          db.prepare(
            `UPDATE wishes SET trashed_at = NULL, purge_after = NULL, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          ).run(nextVer, seq, now, user.id, op.entityId);
        }
      } else if (op.action === 'purge') {
        if (existing) {
          db.prepare(
            `UPDATE wishes SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
             memo = NULL, server_version = ?, change_seq = ?, updated_at = ? WHERE user_id = ? AND id = ?`
          ).run(now, nextVer, seq, now, user.id, op.entityId);
        } else {
          db.prepare(
            `INSERT INTO wishes (
              id, user_id, shop_name, recommended_noodle, visited,
              server_version, change_seq, created_at, updated_at, deleted_at
            ) VALUES (?, ?, '', '', 0, ?, ?, ?, ?, ?)`
          ).run(op.entityId, user.id, nextVer, seq, now, now, now);
        }
      }

      db.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'wish', ?, ?, ?, ?)`
      ).run(user.id, op.opId, op.entityId, nextVer, seq, now);

      applied.push({
        opId: op.opId,
        entityType: 'wish',
        entityId: op.entityId,
        action: op.action,
        localRev: op.localRev ?? 0,
        serverVersion: nextVer,
        changeSeq: seq,
      });
    }
  }

  const rawEntries = db
    .prepare('SELECT * FROM entries WHERE user_id = ? AND change_seq > ? ORDER BY change_seq ASC LIMIT ?')
    .all(user.id, cursor, limit + 1) as Array<Record<string, unknown>>;
  const rawWishes = db
    .prepare('SELECT * FROM wishes WHERE user_id = ? AND change_seq > ? ORDER BY change_seq ASC LIMIT ?')
    .all(user.id, cursor, limit + 1) as Array<Record<string, unknown>>;

  const eMore = rawEntries.length > limit;
  const wMore = rawWishes.length > limit;
  const hasMore = eMore || wMore;
  let pageEntries = eMore ? rawEntries.slice(0, limit) : rawEntries;
  let pageWishes = wMore ? rawWishes.slice(0, limit) : rawWishes;

  const counterRow = db
    .prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
    .get(user.id) as { last_seq: number } | undefined;

  let nextCursor = cursor;
  if (hasMore) {
    const caps: number[] = [];
    if (eMore && pageEntries.length > 0) caps.push(Number(pageEntries[pageEntries.length - 1].change_seq ?? cursor));
    if (wMore && pageWishes.length > 0) caps.push(Number(pageWishes[pageWishes.length - 1].change_seq ?? cursor));
    const safeCap = Math.min(...caps);
    pageEntries = pageEntries.filter((r) => Number(r.change_seq ?? 0) <= safeCap);
    pageWishes = pageWishes.filter((r) => Number(r.change_seq ?? 0) <= safeCap);
    nextCursor = Math.max(cursor, safeCap);
  } else {
    const maxE = pageEntries.reduce((m, r) => Math.max(m, Number(r.change_seq ?? 0)), cursor);
    const maxW = pageWishes.reduce((m, r) => Math.max(m, Number(r.change_seq ?? 0)), cursor);
    nextCursor = Math.max(cursor, maxE, maxW, counterRow?.last_seq ?? cursor);
  }

  const contribRows = db
    .prepare('SELECT * FROM public_contributions WHERE user_id = ? AND revoked_at IS NULL ORDER BY updated_at DESC')
    .all(user.id) as Array<Record<string, unknown>>;
  const legacyCnt = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM entries
       WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
         AND is_homemade = 0 AND is_public_review = 1`
    )
    .get(user.id) as { cnt: number } | undefined;

  return {
    serverTime: now,
    storage: 'disk',
    nextCursor,
    hasMore,
    applied,
    conflicts,
    entries: pageEntries.map(rowToEntryNode),
    wishes: pageWishes.map(rowToWishNode),
    contributions: contribRows.map(rowToContributionNode),
    legacyPendingCount: legacyCnt?.cnt ?? 0,
  };
}

// Negation-first R7 constraint parser for Node parity (matches Worker AiConstraint schema)
export function parseConstraintsNode(query: string): NodeAiConstraint[] {
  const q = (query || '').trim();
  const out: NodeAiConstraint[] = [];
  const seen = new Set<string>();
  const add = (c: NodeAiConstraint) => {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      out.push(c);
    }
  };

  if (/(?:不吃|不要|忌|免|别放|无)[^\s，,。！？!?.]{0,3}辣/.test(q) || /微辣都不要|完全不辣/.test(q)) {
    add({ id: 'c-no-spicy', kind: 'no_spicy', label: '不吃辣', hard: true, source: 'user_query' });
  }
  if (/(?:不吃|不要|忌|免|别放)[^\s，,。！？!?.]{0,3}香菜/.test(q)) {
    add({ id: 'c-avoid-香菜', kind: 'avoid_ingredient', value: '香菜', label: '不要香菜', hard: true, source: 'user_query' });
  }
  if (/(?:不吃|不要|忌)[^\s，,。！？!?.]{0,2}(?:猪肉|猪油)/.test(q) || /清真/.test(q)) {
    add({ id: 'c-avoid-猪肉', kind: 'avoid_ingredient', value: '猪肉', label: '不吃猪肉/清真', hard: true, source: 'user_query' });
  }
  const hardBudget =
    q.match(/(\d{1,3})\s*(?:元|块|块钱)?\s*(?:以内|以下|封顶|之内|不超过)/) ||
    q.match(/(?:不超过|低于|少于|最多)\s*(\d{1,3})\s*(?:元|块|块钱)?/);
  const softBudget = q.match(/(\d{1,3})\s*(?:元|块|块钱)?\s*(?:左右|上下|预算)/);
  if (hardBudget) {
    const v = Number(hardBudget[1]);
    if (v >= 5 && v <= 500) {
      add({ id: 'c-max-price', kind: 'max_price', value: v, label: `人均 ≤ ¥${v}`, hard: true, source: 'user_query' });
    }
  } else if (softBudget) {
    const v = Number(softBudget[1]);
    if (v >= 5 && v <= 500) {
      add({ id: 'c-max-price', kind: 'max_price', value: v, label: `人均约 ¥${v}`, hard: false, source: 'user_query' });
    }
  }
  if (/现在营业|现在开着|还开着|营业中|马上吃|现在去|宵夜|夜宵|凌晨/.test(q)) {
    add({ id: 'c-open-at', kind: 'open_at', label: '现在营业', hard: true, source: 'user_query' });
  }
  const walk = q.match(/(?:步行|走路|走过去)\s*(\d{1,2})\s*分钟/);
  if (walk) {
    const mins = Number(walk[1]);
    if (mins >= 1 && mins <= 60) {
      add({ id: 'c-max-walk', kind: 'max_walk_min', value: mins, label: `步行 ≤ ${mins} 分钟`, hard: true, source: 'user_query' });
    }
  }
  if (/一个人|一人食|独自/.test(q)) {
    add({ id: 'c-prefer-solo', kind: 'prefer_solo', label: '适合一人食', hard: false, source: 'user_query' });
  }
  if (/清淡|清爽|养胃|暖胃/.test(q)) {
    add({ id: 'c-prefer-light', kind: 'prefer_light', label: '清淡暖胃', hard: false, source: 'user_query' });
  }
  if (!seen.has('c-no-spicy') && /麻辣|重辣|特辣|想吃辣|嗜辣|酸辣|香辣|辣一点|辣的/.test(q)) {
    add({ id: 'c-prefer-spicy', kind: 'prefer_spicy', label: '偏辣重口', hard: false, source: 'user_query' });
  }
  return out;
}

export function evaluateCandidateNode(
  title: string,
  category: string,
  tags: string[],
  cost: number | null,
  openTime: string | undefined,
  distanceM: number,
  constraints: NodeAiConstraint[]
): { bucket: 'verified' | 'pending' | 'excluded'; matchedCount: number; pendingCount: number; evidenceTags: string[]; missingChecks: string[] } {
  const text = `${title} ${category} ${tags.join(' ')}`.toLowerCase();
  let matchedCount = 0;
  let pendingCount = 0;
  const evidenceTags: string[] = [];
  const missingChecks: string[] = [];

  for (const c of constraints) {
    if (!c.hard) continue;
    if (c.kind === 'exclude_shop') {
      const target = String(c.value || '').trim().toLowerCase();
      const normTarget = target.replace(/[（(][^）)]*[）)]/g, '').replace(/[\s·•\-_,.，。]+/g, '');
      const normTitle = title.toLowerCase().replace(/[（(][^）)]*[）)]/g, '').replace(/[\s·•\-_,.，。]+/g, '');
      if ((target && text.includes(target)) || (normTarget.length >= 2 && normTitle.includes(normTarget))) {
        return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
      }
    } else if (c.kind === 'no_spicy') {
      if (/(重庆小面|酸辣粉|麻辣|川味|川面|红油|辣面|湘菜|冒菜|藤椒|泡椒|剁椒|火鸡面|担担面|泼辣|油泼辣子|香辣)/.test(text)) {
        return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
      }
      if (/(清汤|白汤|原汤|阳春面|苏式|焖肉|乌冬|猪骨|豚骨|鸡汤|菌菇|番茄|葱油|片儿川|拌川|兰拉|兰州)/.test(text)) {
        matchedCount += 1;
        evidenceTags.push('非辣系店型');
      } else {
        pendingCount += 1;
        missingChecks.push('到店确认可做不辣');
      }
    } else if (c.kind === 'avoid_ingredient' && c.value === '猪肉') {
      if (/(猪蹄|猪脚|豚骨|猪骨|猪肝|大肠|肥肠|焖肉|爆鱼焖肉|叉烧|排骨|五花肉|肉燥|卤肉)/.test(text)) {
        return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
      }
      if (/(清真|兰州|牛肉拉面|牛肉面|羊肉|羊汤)/.test(text)) {
        matchedCount += 1;
        evidenceTags.push('牛肉/清真品类');
      } else {
        pendingCount += 1;
        missingChecks.push('汤底不含猪肉待确认');
      }
    } else if (c.kind === 'avoid_ingredient' && typeof c.value === 'string' && c.value.trim()) {
      const ing = c.value.trim().toLowerCase();
      if (text.includes(ing)) {
        return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
      }
      pendingCount += 1;
      missingChecks.push(`点单时备注不要${c.value}`);
    } else if (c.kind === 'max_price' && typeof c.value === 'number') {
      if (cost !== null) {
        if (cost > c.value) return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
        matchedCount += 1;
        evidenceTags.push(`人均 ¥${cost} ≤ ¥${c.value}`);
      } else {
        pendingCount += 1;
        missingChecks.push(`人均未标明（预算 ≤ ¥${c.value}）`);
      }
    } else if (c.kind === 'open_at') {
      if (!openTime) {
        pendingCount += 1;
        missingChecks.push('营业时间未核实');
      } else {
        matchedCount += 1;
        evidenceTags.push(`营业时间 ${openTime}`);
      }
    } else if (c.kind === 'max_walk_min' && typeof c.value === 'number') {
      const estWalk = Math.ceil(distanceM / 68);
      if (estWalk > c.value + 3) {
        return { bucket: 'excluded', matchedCount: 0, pendingCount: 0, evidenceTags: [], missingChecks: [] };
      }
      pendingCount += 1;
      missingChecks.push(`直线 ${distanceM}m，点路线核实实际步行时长`);
    }
  }

  return {
    bucket: pendingCount === 0 ? 'verified' : 'pending',
    matchedCount,
    pendingCount,
    evidenceTags,
    missingChecks,
  };
}
