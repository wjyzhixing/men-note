import { maskNickname } from './places';
import { clonePhotoAsPublic, revokePublicMedia } from './storage';
import type {
  AuthUser,
  PublicContributionRecord,
  PublicContributionScope,
  WorkerBindings,
} from './types';

interface ContributionDbRow {
  id: string;
  user_id: string;
  entry_id: string;
  poi_id: string;
  shop_name: string;
  noodle_name: string;
  category: string;
  overall_score: number;
  scope: PublicContributionScope;
  short_comment: string;
  public_photo_id: string | null;
  public_photo_url: string | null;
  author_label: string;
  version: number;
  published_at: number;
  updated_at: number;
  revoked_at: number | null;
}

export function rowToContribution(r: ContributionDbRow): PublicContributionRecord {
  return {
    id: r.id,
    entryId: r.entry_id,
    poiId: r.poi_id,
    shopName: r.shop_name,
    noodleName: r.noodle_name,
    category: r.category,
    overallScore: r.overall_score,
    scope: r.scope,
    shortComment: r.short_comment || '',
    publicPhotoId: r.public_photo_id ?? undefined,
    publicPhotoUrl: r.public_photo_url ?? undefined,
    authorLabel: r.author_label,
    version: r.version,
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
    revokedAt: r.revoked_at ?? null,
  };
}

export async function listActiveContributionsForUser(
  db: D1Database,
  userId: string
): Promise<PublicContributionRecord[]> {
  const res = await db
    .prepare(
      `SELECT * FROM public_contributions
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY updated_at DESC`
    )
    .bind(userId)
    .all<ContributionDbRow>();
  return (res.results ?? []).map(rowToContribution);
}

export async function listAllContributionsAndLegacy(
  db: D1Database,
  userId: string
): Promise<{
  active: PublicContributionRecord[];
  revoked: PublicContributionRecord[];
  legacyPending: Array<{
    id: string;
    noodleName: string;
    shopName: string;
    poiId?: string;
    overallScore: number;
    eatenAt: string;
  }>;
}> {
  const [contribRes, legacyRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM public_contributions
         WHERE user_id = ?
         ORDER BY updated_at DESC
         LIMIT 200`
      )
      .bind(userId)
      .all<ContributionDbRow>(),
    db
      .prepare(
        `SELECT id, noodle_name, shop_name, poi_id, overall_score, eaten_at
         FROM entries
         WHERE user_id = ?
           AND deleted_at IS NULL
           AND trashed_at IS NULL
           AND is_homemade = 0
           AND is_public_review = 1
         ORDER BY eaten_at DESC, updated_at DESC
         LIMIT 100`
      )
      .bind(userId)
      .all<{
        id: string;
        noodle_name: string;
        shop_name: string;
        poi_id: string | null;
        overall_score: number;
        eaten_at: string;
      }>(),
  ]);

  const active: PublicContributionRecord[] = [];
  const revoked: PublicContributionRecord[] = [];
  for (const row of contribRes.results ?? []) {
    const rec = rowToContribution(row);
    if (rec.revokedAt) {
      revoked.push(rec);
    } else {
      active.push(rec);
    }
  }

  const activeEntryIds = new Set(active.map((c) => c.entryId));
  const legacyPending = (legacyRes.results ?? [])
    .filter((e) => !activeEntryIds.has(e.id))
    .map((e) => ({
      id: e.id,
      noodleName: e.noodle_name,
      shopName: e.shop_name,
      poiId: e.poi_id ?? undefined,
      overallScore: e.overall_score,
      eatenAt: e.eaten_at,
    }));

  return { active, revoked, legacyPending };
}

export interface PublishContributionInput {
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

export async function publishContribution(
  env: WorkerBindings,
  user: AuthUser,
  input: PublishContributionInput
): Promise<PublicContributionRecord> {
  const entryId = (input.entryId || '').trim();
  if (!entryId) {
    throw new Error('缺少要发布的手账记录 ID');
  }
  const scope: PublicContributionScope =
    input.scope === 'short_review' ? 'short_review' : 'score_only';

  const entryRow = await env.DB.prepare(
    `SELECT id, noodle_name, shop_name, is_homemade, category, overall_score, poi_id, trashed_at, deleted_at
     FROM entries
     WHERE user_id = ? AND id = ?`
  )
    .bind(user.id, entryId)
    .first<{
      id: string;
      noodle_name: string;
      shop_name: string;
      is_homemade: number;
      category: string;
      overall_score: number;
      poi_id: string | null;
      trashed_at: number | null;
      deleted_at: number | null;
    }>();

  if (!entryRow || entryRow.deleted_at != null || entryRow.trashed_at != null) {
    throw new Error('请先将这条手账同步到云端后再发布面友评价');
  }
  if (entryRow.is_homemade === 1) {
    throw new Error('自己在家做的面仅限私人珍藏，不能发布到面馆评价哦');
  }

  const poiId = (entryRow.poi_id || input.poiId || '').trim();
  if (!poiId) {
    throw new Error('请先为这碗面绑定具体面馆（POI），再发布给面友参考');
  }

  const shortComment =
    scope === 'short_review' ? (input.shortComment || '').trim().slice(0, 140) : '';
  if (scope === 'short_review' && shortComment.length === 0 && !input.sourcePhotoUrl && !input.photoDataUrl && !input.keepExistingPhoto) {
    throw new Error('选择「公开短评」时请写一句 140 字以内的简短评价，或改选「仅贡献评分」');
  }

  const existing = await env.DB.prepare(
    'SELECT * FROM public_contributions WHERE user_id = ? AND entry_id = ?'
  )
    .bind(user.id, entryId)
    .first<ContributionDbRow>();

  let publicPhotoId: string | null = null;
  let publicPhotoUrl: string | null = null;
  let oldPhotoToRevoke: string | null = null;

  if (scope === 'short_review') {
    if (input.photoDataUrl || input.sourcePhotoUrl) {
      const cloned = await clonePhotoAsPublic(
        env,
        user.id,
        { dataUrl: input.photoDataUrl, sourcePhotoUrl: input.sourcePhotoUrl },
        entryId
      );
      publicPhotoId = cloned.id;
      publicPhotoUrl = cloned.url;
      if (existing?.public_photo_id && existing.public_photo_id !== cloned.id) {
        oldPhotoToRevoke = existing.public_photo_id;
      }
    } else if (input.keepExistingPhoto && existing && !existing.revoked_at && existing.public_photo_id) {
      publicPhotoId = existing.public_photo_id;
      publicPhotoUrl = existing.public_photo_url;
    } else if (existing?.public_photo_id) {
      oldPhotoToRevoke = existing.public_photo_id;
    }
  } else if (existing?.public_photo_id) {
    oldPhotoToRevoke = existing.public_photo_id;
  }

  const now = Date.now();
  const id = existing?.id || crypto.randomUUID();
  const version = existing ? existing.version + 1 : 1;
  const publishedAt = existing && !existing.revoked_at ? existing.published_at : now;
  const authorLabel = maskNickname(user.nickname || user.username);
  const shopName = entryRow.shop_name || input.shopName || '未知面馆';
  const noodleName = entryRow.noodle_name || input.noodleName || '一碗面';
  const category = entryRow.category || input.category || 'ramen';
  const overallScore = Number(entryRow.overall_score);

  await env.DB.prepare(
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
  )
    .bind(
      id,
      user.id,
      entryId,
      poiId,
      shopName,
      noodleName,
      category,
      overallScore,
      scope,
      shortComment,
      publicPhotoId,
      publicPhotoUrl,
      authorLabel,
      version,
      publishedAt,
      now
    )
    .run();

  // Clear legacy v2/v3.2 flag once explicitly published in v3.4
  await env.DB.prepare(
    'UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id = ?'
  )
    .bind(user.id, entryId)
    .run();

  if (oldPhotoToRevoke) {
    await revokePublicMedia(env, user.id, oldPhotoToRevoke);
  }

  return {
    id,
    entryId,
    poiId,
    shopName,
    noodleName,
    category,
    overallScore,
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

export async function revokeContributionForEntry(
  env: WorkerBindings,
  userId: string,
  entryId: string
): Promise<{ revoked: boolean }> {
  const existing = await env.DB.prepare(
    'SELECT id, public_photo_id, revoked_at FROM public_contributions WHERE user_id = ? AND entry_id = ?'
  )
    .bind(userId, entryId)
    .first<{ id: string; public_photo_id: string | null; revoked_at: number | null }>();

  // Always clear legacy flag too
  await env.DB.prepare(
    'UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id = ?'
  )
    .bind(userId, entryId)
    .run()
    .catch(() => undefined);

  if (!existing || existing.revoked_at != null) {
    return { revoked: false };
  }

  const now = Date.now();
  await env.DB.prepare(
    `UPDATE public_contributions
     SET revoked_at = ?, updated_at = ?, public_photo_url = NULL
     WHERE user_id = ? AND entry_id = ?`
  )
    .bind(now, now, userId, entryId)
    .run();

  if (existing.public_photo_id) {
    await revokePublicMedia(env, userId, existing.public_photo_id);
  }

  return { revoked: true };
}

export async function revokeAllContributions(
  env: WorkerBindings,
  userId: string
): Promise<{ revokedCount: number }> {
  const rows =
    (
      await env.DB.prepare(
        'SELECT entry_id, public_photo_id FROM public_contributions WHERE user_id = ? AND revoked_at IS NULL'
      )
        .bind(userId)
        .all<{ entry_id: string; public_photo_id: string | null }>()
    ).results ?? [];

  const now = Date.now();
  if (rows.length > 0) {
    await env.DB.prepare(
      `UPDATE public_contributions
       SET revoked_at = ?, updated_at = ?, public_photo_url = NULL
       WHERE user_id = ? AND revoked_at IS NULL`
    )
      .bind(now, now, userId)
      .run();

    for (const r of rows) {
      if (r.public_photo_id) {
        await revokePublicMedia(env, userId, r.public_photo_id);
      }
    }
  }

  // Also clear all legacy flags
  await env.DB.prepare(
    'UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND is_public_review = 1'
  )
    .bind(userId)
    .run()
    .catch(() => undefined);

  return { revokedCount: rows.length };
}

export async function dismissLegacyReviews(
  db: D1Database,
  userId: string,
  entryIds?: string[]
): Promise<{ cleared: number }> {
  if (Array.isArray(entryIds) && entryIds.length > 0) {
    const clean = entryIds.slice(0, 100);
    const placeholders = clean.map(() => '?').join(',');
    const res = await db
      .prepare(
        `UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND id IN (${placeholders})`
      )
      .bind(userId, ...clean)
      .run();
    return { cleared: res.meta?.changes ?? clean.length };
  }
  const res = await db
    .prepare('UPDATE entries SET is_public_review = 0 WHERE user_id = ? AND is_public_review = 1')
    .bind(userId)
    .run();
  return { cleared: res.meta?.changes ?? 0 };
}
