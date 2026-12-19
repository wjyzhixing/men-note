import { listActiveContributionsForUser, revokeContributionForEntry } from './contributions';
import type {
  AuthUser,
  PublicContributionRecord,
  SyncEntryPayload,
  SyncV2Op,
  SyncWishPayload,
  WorkerBindings,
} from './types';

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

interface EntryDbRow {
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
  shop_city: string | null;
  eaten_time: string | null;
  portion_size: string | null;
  next_order_reminder: string | null;
  reminder_scope: string | null;
  custom_shop_key: string | null;
  noodle_origin: string | null;
  noodle_style: string | null;
  explicit_score: number | null;
  explicit_category: number | null;
  cover_art: string | null;
  cover_art_source: string | null;
  cover_mode: string | null;
  is_public_review: number | null;
  server_version: number | null;
  change_seq: number | null;
  trashed_at: number | null;
  purge_after: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface WishDbRow {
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
  city: string | null;
  recommend_reason: string | null;
  ref_cost: number | null;
  ref_open_time: string | null;
  info_updated_at: number | null;
  completion_type: string | null;
  link_status: string | null;
  actual_noodle_name: string | null;
  visited: number;
  linked_entry_id: string | null;
  server_version: number | null;
  change_seq: number | null;
  trashed_at: number | null;
  purge_after: number | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface SyncV2AppliedAck {
  opId: string;
  entityType: 'entry' | 'wish' | 'contribution';
  entityId: string;
  action: SyncV2Op['action'];
  localRev: number;
  serverVersion: number;
  changeSeq: number;
}

export interface SyncV2Conflict {
  opId: string;
  entityType: 'entry' | 'wish';
  entityId: string;
  action: SyncV2Op['action'];
  localRev: number;
  reason: 'version_mismatch' | 'trashed_on_server' | 'purged_on_server';
  serverVersion: number;
  serverRecord: SyncEntryPayload | SyncWishPayload;
}

export interface SyncV2Response {
  serverTime: number;
  storage: 'r2' | 'd1';
  nextCursor: number;
  hasMore: boolean;
  applied: SyncV2AppliedAck[];
  conflicts: SyncV2Conflict[];
  entries: SyncEntryPayload[];
  wishes: SyncWishPayload[];
  contributions: PublicContributionRecord[];
  legacyPendingCount: number;
}

export function rowToEntryPayload(r: EntryDbRow): SyncEntryPayload {
  let subScores: SyncEntryPayload['subScores'];
  let tags: string[] = [];
  let photos: string[] = [];
  try {
    subScores = r.sub_scores_json ? JSON.parse(r.sub_scores_json) : undefined;
  } catch {
    subScores = undefined;
  }
  try {
    tags = JSON.parse(r.tags_json || '[]');
  } catch {
    tags = [];
  }
  try {
    photos = JSON.parse(r.photos_json || '[]');
  } catch {
    photos = [];
  }
  return {
    id: r.id,
    noodleName: r.noodle_name,
    shopName: r.shop_name,
    isHomemade: r.is_homemade === 1,
    category: r.category,
    overallScore: r.overall_score,
    subScores,
    revisit: r.revisit,
    stamp: r.stamp ?? undefined,
    tags,
    price: r.price ?? undefined,
    eatenAt: r.eaten_at,
    weather: r.weather ?? undefined,
    companion: r.companion ?? undefined,
    note: r.note,
    photos,
    useFilmFilter: r.use_film_filter === 1,
    poiId: r.poi_id ?? undefined,
    shopAddress: r.shop_address ?? undefined,
    shopLat: r.shop_lat ?? undefined,
    shopLng: r.shop_lng ?? undefined,
    shopCity: r.shop_city ?? undefined,
    eatenTime: r.eaten_time ?? undefined,
    portionSize: r.portion_size ?? undefined,
    nextOrderReminder: r.next_order_reminder ?? undefined,
    reminderScope:
      r.reminder_scope === 'shop' || r.reminder_scope === 'dish' ? r.reminder_scope : undefined,
    customShopKey: r.custom_shop_key ?? undefined,
    noodleOrigin: r.noodle_origin ?? undefined,
    noodleStyle: r.noodle_style ?? undefined,
    explicitScore:
      r.explicit_score === 1 ? true : r.explicit_score === 0 ? false : undefined,
    explicitCategory:
      r.explicit_category === 1 ? true : r.explicit_category === 0 ? false : undefined,
    coverArt: r.cover_art ?? undefined,
    coverArtSource: r.cover_art_source ?? undefined,
    coverMode:
      r.cover_mode === 'illustration' || r.cover_mode === 'photo' ? r.cover_mode : undefined,
    isPublicReview: r.is_public_review === 1,
    serverVersion: r.server_version ?? 1,
    changeSeq: r.change_seq ?? 0,
    trashedAt: r.trashed_at ?? null,
    purgeAfter: r.purge_after ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
  };
}

export function rowToWishPayload(r: WishDbRow): SyncWishPayload {
  return {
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
    city: r.city ?? undefined,
    recommendReason: r.recommend_reason ?? undefined,
    refCost: r.ref_cost ?? undefined,
    refOpenTime: r.ref_open_time ?? undefined,
    infoUpdatedAt: r.info_updated_at ?? undefined,
    completionType:
      r.completion_type === 'manual' || r.completion_type === 'checkin'
        ? r.completion_type
        : r.visited === 1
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
    actualNoodleName: r.actual_noodle_name ?? undefined,
    visited: r.visited === 1,
    linkedEntryId: r.linked_entry_id ?? undefined,
    serverVersion: r.server_version ?? 1,
    changeSeq: r.change_seq ?? 0,
    trashedAt: r.trashed_at ?? null,
    purgeAfter: r.purge_after ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
  };
}

export async function allocateNextSeq(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO sync_counters (user_id, last_seq) VALUES (?, 1)
       ON CONFLICT(user_id) DO UPDATE SET last_seq = last_seq + 1
       RETURNING last_seq`
    )
    .bind(userId)
    .first<{ last_seq: number }>();

  if (row && typeof row.last_seq === 'number') {
    return row.last_seq;
  }
  const fallback = await db
    .prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
    .bind(userId)
    .first<{ last_seq: number }>();
  return fallback?.last_seq ?? 1;
}

async function purgeExpiredTrash(env: WorkerBindings, userId: string, now: number): Promise<void> {
  const expiredEntries =
    (
      await env.DB.prepare(
        `SELECT id, server_version FROM entries
         WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NOT NULL
           AND purge_after IS NOT NULL AND purge_after <= ?
         LIMIT 50`
      )
        .bind(userId, now)
        .all<{ id: string; server_version: number | null }>()
    ).results ?? [];

  for (const e of expiredEntries) {
    const seq = await allocateNextSeq(env.DB, userId);
    const nextVer = (e.server_version ?? 1) + 1;
    await env.DB.prepare(
      `UPDATE entries
       SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
           note = '', next_order_reminder = NULL, photos_json = '[]',
           cover_art = NULL, cover_art_source = NULL, cover_mode = NULL, is_public_review = 0,
           server_version = ?, change_seq = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`
    )
      .bind(now, nextVer, seq, now, userId, e.id)
      .run();
    await revokeContributionForEntry(env, userId, e.id);
  }

  const expiredWishes =
    (
      await env.DB.prepare(
        `SELECT id, server_version FROM wishes
         WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NOT NULL
           AND purge_after IS NOT NULL AND purge_after <= ?
         LIMIT 50`
      )
        .bind(userId, now)
        .all<{ id: string; server_version: number | null }>()
    ).results ?? [];

  for (const w of expiredWishes) {
    const seq = await allocateNextSeq(env.DB, userId);
    const nextVer = (w.server_version ?? 1) + 1;
    await env.DB.prepare(
      `UPDATE wishes
       SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
           memo = NULL, server_version = ?, change_seq = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`
    )
      .bind(now, nextVer, seq, now, userId, w.id)
      .run();
  }
}

export async function processSyncV2(
  env: WorkerBindings,
  user: AuthUser,
  body: { cursor?: number; limit?: number; ops?: SyncV2Op[] }
): Promise<SyncV2Response> {
  const now = Date.now();
  const cursor = typeof body.cursor === 'number' && body.cursor >= 0 ? Math.floor(body.cursor) : 0;
  const limit = Math.min(300, Math.max(20, Math.floor(body.limit || 200)));
  const rawOps = Array.isArray(body.ops) ? body.ops.slice(0, 120) : [];

  await purgeExpiredTrash(env, user.id, now);

  // PRD AC03: prioritize public-review revoke operations before other ops
  const sortedOps = [...rawOps].sort((a, b) => {
    const pa = a.action === 'revoke' ? 0 : 1;
    const pb = b.action === 'revoke' ? 0 : 1;
    return pa - pb;
  });

  const applied: SyncV2AppliedAck[] = [];
  const conflicts: SyncV2Conflict[] = [];

  for (const op of sortedOps) {
    if (!op || typeof op.opId !== 'string' || typeof op.entityId !== 'string') continue;

    // 1. Idempotency check
    const prevApplied = await env.DB.prepare(
      `SELECT result_version, change_seq FROM sync_applied_ops
       WHERE user_id = ? AND op_id = ?`
    )
      .bind(user.id, op.opId)
      .first<{ result_version: number; change_seq: number }>();

    if (prevApplied) {
      applied.push({
        opId: op.opId,
        entityType: op.entityType,
        entityId: op.entityId,
        action: op.action,
        localRev: op.localRev ?? 0,
        serverVersion: prevApplied.result_version,
        changeSeq: prevApplied.change_seq,
      });
      continue;
    }

    // 2. Contribution revoke op
    if (op.entityType === 'contribution' && op.action === 'revoke') {
      await revokeContributionForEntry(env, user.id, op.entityId);
      const seq = await allocateNextSeq(env.DB, user.id);
      await env.DB.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops
         (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'contribution', ?, 1, ?, ?)`
      )
        .bind(user.id, op.opId, op.entityId, seq, now)
        .run();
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

    // 3. Entry operations
    if (op.entityType === 'entry') {
      const existing = await env.DB.prepare(
        'SELECT * FROM entries WHERE user_id = ? AND id = ?'
      )
        .bind(user.id, op.entityId)
        .first<EntryDbRow>();

      const existingVer = existing?.server_version ?? 0;

      // AC10: Permanent purge tombstone blocks resurrection by stale clients
      if (existing && existing.deleted_at != null && op.action !== 'purge') {
        conflicts.push({
          opId: op.opId,
          entityType: 'entry',
          entityId: op.entityId,
          action: op.action,
          localRev: op.localRev ?? 0,
          reason: 'purged_on_server',
          serverVersion: existingVer,
          serverRecord: rowToEntryPayload(existing),
        });
        continue;
      }

      // AC08: Optimistic version conflict detection
      if (existing && existingVer > (op.baseVersion ?? 0)) {
        const alreadySameTrash = op.action === 'trash' && existing.trashed_at != null;
        const alreadySamePurge = op.action === 'purge' && existing.deleted_at != null;
        if (!alreadySameTrash && !alreadySamePurge) {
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
            serverRecord: rowToEntryPayload(existing),
          });
          continue;
        }
      }

      const seq = await allocateNextSeq(env.DB, user.id);
      const nextVer = existing ? existingVer + 1 : 1;

      if (op.action === 'upsert') {
        const item = op.payload as SyncEntryPayload | undefined;
        if (!item) continue;

        await env.DB.prepare(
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
            shop_city = excluded.shop_city,
            eaten_time = excluded.eaten_time,
            portion_size = excluded.portion_size,
            next_order_reminder = excluded.next_order_reminder,
            reminder_scope = excluded.reminder_scope,
            custom_shop_key = excluded.custom_shop_key,
            noodle_origin = excluded.noodle_origin,
            noodle_style = excluded.noodle_style,
            explicit_score = excluded.explicit_score,
            explicit_category = excluded.explicit_category,
            cover_art = excluded.cover_art,
            cover_art_source = excluded.cover_art_source,
            cover_mode = excluded.cover_mode,
            server_version = excluded.server_version,
            change_seq = excluded.change_seq,
            trashed_at = excluded.trashed_at,
            purge_after = excluded.purge_after,
            updated_at = excluded.updated_at,
            deleted_at = NULL`
        )
          .bind(
            op.entityId,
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
            item.eatenAt ?? new Date(now).toISOString().slice(0, 10),
            item.weather ?? null,
            item.companion ?? null,
            item.note ?? '',
            JSON.stringify(Array.isArray(item.photos) ? item.photos : []),
            item.useFilmFilter ? 1 : 0,
            item.poiId ?? null,
            item.shopAddress ?? null,
            typeof item.shopLat === 'number' ? item.shopLat : null,
            typeof item.shopLng === 'number' ? item.shopLng : null,
            item.shopCity ?? null,
            item.eatenTime ?? null,
            item.portionSize ?? null,
            item.nextOrderReminder ?? null,
            item.reminderScope ?? null,
            item.customShopKey ?? null,
            item.noodleOrigin ?? null,
            item.noodleStyle ?? null,
            typeof item.explicitScore === 'boolean' ? (item.explicitScore ? 1 : 0) : null,
            typeof item.explicitCategory === 'boolean' ? (item.explicitCategory ? 1 : 0) : null,
            item.coverArt ?? null,
            item.coverArtSource ?? null,
            item.coverMode === 'illustration' || item.coverMode === 'photo' ? item.coverMode : null,
            nextVer,
            seq,
            item.trashedAt ?? null,
            item.purgeAfter ?? null,
            Number(item.createdAt ?? now),
            Math.max(Number(item.updatedAt ?? now), now)
          )
          .run();

        // R1 safety: if user changed an entry to homemade or switched POI, auto-revoke active public review
        if (
          existing &&
          (item.isHomemade ||
            (existing.poi_id && item.poiId && existing.poi_id !== item.poiId) ||
            (existing.poi_id && !item.poiId))
        ) {
          await revokeContributionForEntry(env, user.id, op.entityId);
        }
      } else if (op.action === 'trash') {
        const trashedAt =
          typeof (op.payload as SyncEntryPayload | undefined)?.trashedAt === 'number'
            ? (op.payload as SyncEntryPayload).trashedAt!
            : now;
        const purgeAfter = trashedAt + TRASH_RETENTION_MS;
        if (existing) {
          await env.DB.prepare(
            `UPDATE entries
             SET trashed_at = ?, purge_after = ?, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(trashedAt, purgeAfter, nextVer, seq, now, user.id, op.entityId)
            .run();
        }
        // R5: moving to recycle bin auto-revokes any public contribution
        await revokeContributionForEntry(env, user.id, op.entityId);
      } else if (op.action === 'restore') {
        if (existing) {
          await env.DB.prepare(
            `UPDATE entries
             SET trashed_at = NULL, purge_after = NULL, is_public_review = 0,
                 server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(nextVer, seq, now, user.id, op.entityId)
            .run();
        }
      } else if (op.action === 'purge') {
        if (existing) {
          await env.DB.prepare(
            `UPDATE entries
             SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
                 note = '', next_order_reminder = NULL, photos_json = '[]', is_public_review = 0,
                 server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(now, nextVer, seq, now, user.id, op.entityId)
            .run();
        } else {
          // Insert minimal permanent tombstone so old devices cannot resurrect
          await env.DB.prepare(
            `INSERT INTO entries (
              id, user_id, noodle_name, shop_name, is_homemade, category,
              overall_score, revisit, tags_json, eaten_at, note, photos_json,
              use_film_filter, is_public_review, server_version, change_seq,
              created_at, updated_at, deleted_at
            ) VALUES (?, ?, '', '', 0, 'other', 0, 'no', '[]', '', '', '[]', 0, 0, ?, ?, ?, ?, ?)`
          )
            .bind(op.entityId, user.id, nextVer, seq, now, now, now)
            .run();
        }
        await revokeContributionForEntry(env, user.id, op.entityId);
      }

      await env.DB.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops
         (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'entry', ?, ?, ?, ?)`
      )
        .bind(user.id, op.opId, op.entityId, nextVer, seq, now)
        .run();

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

    // 4. Wish operations
    if (op.entityType === 'wish') {
      const existing = await env.DB.prepare(
        'SELECT * FROM wishes WHERE user_id = ? AND id = ?'
      )
        .bind(user.id, op.entityId)
        .first<WishDbRow>();

      const existingVer = existing?.server_version ?? 0;

      if (existing && existing.deleted_at != null && op.action !== 'purge') {
        conflicts.push({
          opId: op.opId,
          entityType: 'wish',
          entityId: op.entityId,
          action: op.action,
          localRev: op.localRev ?? 0,
          reason: 'purged_on_server',
          serverVersion: existingVer,
          serverRecord: rowToWishPayload(existing),
        });
        continue;
      }

      if (existing && existingVer > (op.baseVersion ?? 0)) {
        const alreadySameTrash = op.action === 'trash' && existing.trashed_at != null;
        const alreadySamePurge = op.action === 'purge' && existing.deleted_at != null;
        if (!alreadySameTrash && !alreadySamePurge) {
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
            serverRecord: rowToWishPayload(existing),
          });
          continue;
        }
      }

      const seq = await allocateNextSeq(env.DB, user.id);
      const nextVer = existing ? existingVer + 1 : 1;

      if (op.action === 'upsert') {
        const w = op.payload as SyncWishPayload | undefined;
        if (!w) continue;
        await env.DB.prepare(
          `INSERT INTO wishes (
            id, user_id, shop_name, recommended_noodle, area, source,
            memo, poi_id, address, tel, lat, lng,
            city, recommend_reason, ref_cost, ref_open_time, info_updated_at,
            completion_type, link_status, actual_noodle_name,
            visited, linked_entry_id, server_version, change_seq,
            trashed_at, purge_after, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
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
            city = excluded.city,
            recommend_reason = excluded.recommend_reason,
            ref_cost = excluded.ref_cost,
            ref_open_time = excluded.ref_open_time,
            info_updated_at = excluded.info_updated_at,
            completion_type = excluded.completion_type,
            link_status = excluded.link_status,
            actual_noodle_name = excluded.actual_noodle_name,
            visited = excluded.visited,
            linked_entry_id = excluded.linked_entry_id,
            server_version = excluded.server_version,
            change_seq = excluded.change_seq,
            trashed_at = excluded.trashed_at,
            purge_after = excluded.purge_after,
            updated_at = excluded.updated_at,
            deleted_at = NULL`
        )
          .bind(
            op.entityId,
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
            w.city ?? null,
            w.recommendReason ?? null,
            typeof w.refCost === 'number' ? w.refCost : null,
            w.refOpenTime ?? null,
            typeof w.infoUpdatedAt === 'number' ? w.infoUpdatedAt : null,
            w.completionType ?? (w.visited ? (w.linkedEntryId ? 'checkin' : 'manual') : 'pending'),
            w.linkStatus ?? (w.linkedEntryId ? 'linked' : 'none'),
            w.actualNoodleName ?? null,
            w.visited ? 1 : 0,
            w.linkedEntryId ?? null,
            nextVer,
            seq,
            w.trashedAt ?? null,
            w.purgeAfter ?? null,
            Number(w.createdAt ?? now),
            Math.max(Number(w.updatedAt ?? now), now)
          )
          .run();
      } else if (op.action === 'trash') {
        const trashedAt =
          typeof (op.payload as SyncWishPayload | undefined)?.trashedAt === 'number'
            ? (op.payload as SyncWishPayload).trashedAt!
            : now;
        const purgeAfter = trashedAt + TRASH_RETENTION_MS;
        if (existing) {
          await env.DB.prepare(
            `UPDATE wishes
             SET trashed_at = ?, purge_after = ?, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(trashedAt, purgeAfter, nextVer, seq, now, user.id, op.entityId)
            .run();
        }
      } else if (op.action === 'restore') {
        if (existing) {
          await env.DB.prepare(
            `UPDATE wishes
             SET trashed_at = NULL, purge_after = NULL, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(nextVer, seq, now, user.id, op.entityId)
            .run();
        }
      } else if (op.action === 'purge') {
        if (existing) {
          await env.DB.prepare(
            `UPDATE wishes
             SET deleted_at = ?, trashed_at = NULL, purge_after = NULL,
                 memo = NULL, server_version = ?, change_seq = ?, updated_at = ?
             WHERE user_id = ? AND id = ?`
          )
            .bind(now, nextVer, seq, now, user.id, op.entityId)
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO wishes (
              id, user_id, shop_name, recommended_noodle, visited,
              server_version, change_seq, created_at, updated_at, deleted_at
            ) VALUES (?, ?, '', '', 0, ?, ?, ?, ?, ?)`
          )
            .bind(op.entityId, user.id, nextVer, seq, now, now, now)
            .run();
        }
      }

      await env.DB.prepare(
        `INSERT OR IGNORE INTO sync_applied_ops
         (user_id, op_id, entity_type, entity_id, result_version, change_seq, applied_at)
         VALUES (?, ?, 'wish', ?, ?, ?, ?)`
      )
        .bind(user.id, op.opId, op.entityId, nextVer, seq, now)
        .run();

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

  // 5. Paginated pull strictly ordered by server monotonic change_seq
  const [entryPull, wishPull, contributions, legacyCountRow, counterRow] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM entries
       WHERE user_id = ? AND change_seq > ?
       ORDER BY change_seq ASC
       LIMIT ?`
    )
      .bind(user.id, cursor, limit + 1)
      .all<EntryDbRow>(),
    env.DB.prepare(
      `SELECT * FROM wishes
       WHERE user_id = ? AND change_seq > ?
       ORDER BY change_seq ASC
       LIMIT ?`
    )
      .bind(user.id, cursor, limit + 1)
      .all<WishDbRow>(),
    listActiveContributionsForUser(env.DB, user.id),
    env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM entries
       WHERE user_id = ? AND deleted_at IS NULL AND trashed_at IS NULL
         AND is_homemade = 0 AND is_public_review = 1`
    )
      .bind(user.id)
      .first<{ cnt: number }>(),
    env.DB.prepare('SELECT last_seq FROM sync_counters WHERE user_id = ?')
      .bind(user.id)
      .first<{ last_seq: number }>(),
  ]);

  const rawEntries = entryPull.results ?? [];
  const rawWishes = wishPull.results ?? [];
  const entriesMore = rawEntries.length > limit;
  const wishesMore = rawWishes.length > limit;
  const hasMore = entriesMore || wishesMore;

  let pageEntries = entriesMore ? rawEntries.slice(0, limit) : rawEntries;
  let pageWishes = wishesMore ? rawWishes.slice(0, limit) : rawWishes;

  let nextCursor = cursor;
  if (hasMore) {
    const capCandidates: number[] = [];
    if (entriesMore && pageEntries.length > 0) {
      capCandidates.push(pageEntries[pageEntries.length - 1].change_seq ?? cursor);
    }
    if (wishesMore && pageWishes.length > 0) {
      capCandidates.push(pageWishes[pageWishes.length - 1].change_seq ?? cursor);
    }
    const safeCap = Math.min(...capCandidates);
    pageEntries = pageEntries.filter((r) => (r.change_seq ?? 0) <= safeCap);
    pageWishes = pageWishes.filter((r) => (r.change_seq ?? 0) <= safeCap);
    nextCursor = Math.max(cursor, safeCap);
  } else {
    const maxEntrySeq = pageEntries.reduce((m, r) => Math.max(m, r.change_seq ?? 0), cursor);
    const maxWishSeq = pageWishes.reduce((m, r) => Math.max(m, r.change_seq ?? 0), cursor);
    nextCursor = Math.max(cursor, maxEntrySeq, maxWishSeq, counterRow?.last_seq ?? cursor);
  }

  return {
    serverTime: now,
    storage: env.PHOTOS_BUCKET ? 'r2' : 'd1',
    nextCursor,
    hasMore,
    applied,
    conflicts,
    entries: pageEntries.map(rowToEntryPayload),
    wishes: pageWishes.map(rowToWishPayload),
    contributions,
    legacyPendingCount: legacyCountRow?.cnt ?? 0,
  };
}
