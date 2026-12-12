import type { WorkerBindings } from './types';

export interface StoredMedia {
  body: ArrayBuffer | ReadableStream;
  contentType: string;
  userId?: string;
  visibility: 'private' | 'public';
  revokedAt?: number | null;
}

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB safety cap (client compresses to ~150KB)

export function parseDataUrlImage(dataUrl: string): {
  bytes: Uint8Array;
  contentType: string;
} {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('图片格式无效，请上传 JPG / PNG / WebP 图片');
  }
  const contentType = match[1].toLowerCase();
  if (!ALLOWED_MIME.has(contentType)) {
    throw new Error('暂不支持该图片格式');
  }
  const binary = atob(match[2]);
  if (binary.length > MAX_IMAGE_BYTES) {
    throw new Error('单张图片过大，请压缩后再试');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, contentType };
}

export async function putPhotoMedia(
  env: WorkerBindings,
  userId: string,
  bytes: Uint8Array,
  contentType: string,
  opts?: { visibility?: 'private' | 'public'; sourceEntryId?: string }
): Promise<{ id: string; url: string; backend: 'r2' | 'd1'; visibility: 'private' | 'public' }> {
  if (!ALLOWED_MIME.has(contentType)) {
    throw new Error('暂不支持该图片格式');
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('单张图片不能超过 2.5MB');
  }

  const visibility: 'private' | 'public' = opts?.visibility === 'public' ? 'public' : 'private';
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const prefix = visibility === 'public' ? 'pub-' : '';
  const id = `${prefix}${crypto.randomUUID()}.${ext}`;

  if (env.PHOTOS_BUCKET) {
    await env.PHOTOS_BUCKET.put(id, bytes, {
      httpMetadata: {
        contentType,
        cacheControl:
          visibility === 'public'
            ? 'public, max-age=3600'
            : 'private, no-store',
      },
      customMetadata: {
        userId,
        visibility,
        sourceEntryId: opts?.sourceEntryId ?? '',
      },
    });
    // Track metadata row in D1 for uniform revocation & ownership checks
    await env.DB.prepare(
      'INSERT INTO media_blobs (id, user_id, content_type, data, size_bytes, visibility, source_entry_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(id, userId, contentType, new Uint8Array(0), bytes.byteLength, visibility, opts?.sourceEntryId ?? null, Date.now())
      .run()
      .catch(() => undefined);
    return { id, url: `/api/uploads/${id}`, backend: 'r2', visibility };
  }

  // Seamless fallback to D1 media_blobs when R2 is not bound
  await env.DB.prepare(
    'INSERT INTO media_blobs (id, user_id, content_type, data, size_bytes, visibility, source_entry_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, userId, contentType, bytes, bytes.byteLength, visibility, opts?.sourceEntryId ?? null, Date.now())
    .run();

  return { id, url: `/api/uploads/${id}`, backend: 'd1', visibility };
}

export async function getPhotoMedia(
  env: WorkerBindings,
  id: string
): Promise<StoredMedia | null> {
  // Basic path hygiene
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) return null;

  const metaRow = await env.DB.prepare(
    'SELECT user_id, content_type, data, visibility, revoked_at FROM media_blobs WHERE id = ?'
  )
    .bind(id)
    .first<{
      user_id: string;
      content_type: string;
      data: ArrayBuffer | number[];
      visibility?: string | null;
      revoked_at?: number | null;
    }>()
    .catch(() => null);

  if (metaRow?.revoked_at) {
    return {
      body: new ArrayBuffer(0),
      contentType: metaRow.content_type || 'image/jpeg',
      userId: metaRow.user_id,
      visibility: metaRow.visibility === 'public' ? 'public' : 'private',
      revokedAt: metaRow.revoked_at,
    };
  }

  if (env.PHOTOS_BUCKET) {
    const obj = await env.PHOTOS_BUCKET.get(id);
    if (obj) {
      const vis =
        metaRow?.visibility === 'public' || obj.customMetadata?.visibility === 'public'
          ? 'public'
          : 'private';
      return {
        body: obj.body,
        contentType: obj.httpMetadata?.contentType ?? metaRow?.content_type ?? 'image/jpeg',
        userId: metaRow?.user_id ?? obj.customMetadata?.userId,
        visibility: vis,
        revokedAt: null,
      };
    }
  }

  if (!metaRow) return null;

  const buffer =
    metaRow.data instanceof ArrayBuffer
      ? metaRow.data
      : new Uint8Array(metaRow.data).buffer;

  return {
    body: buffer,
    contentType: metaRow.content_type || 'image/jpeg',
    userId: metaRow.user_id,
    visibility: metaRow.visibility === 'public' ? 'public' : 'private',
    revokedAt: metaRow.revoked_at ?? null,
  };
}

export async function clonePhotoAsPublic(
  env: WorkerBindings,
  ownerUserId: string,
  source: { dataUrl?: string; sourcePhotoUrl?: string },
  entryId: string
): Promise<{ id: string; url: string }> {
  if (source.dataUrl && source.dataUrl.startsWith('data:image/')) {
    const { bytes, contentType } = parseDataUrlImage(source.dataUrl);
    const uploaded = await putPhotoMedia(env, ownerUserId, bytes, contentType, {
      visibility: 'public',
      sourceEntryId: entryId,
    });
    return { id: uploaded.id, url: uploaded.url };
  }

  const m = source.sourcePhotoUrl?.match(/\/api\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (!m) {
    throw new Error('请选择有效的手账照片作为公开配图');
  }
  const sourceId = m[1];
  const existing = await getPhotoMedia(env, sourceId);
  if (!existing || existing.revokedAt || existing.userId !== ownerUserId) {
    throw new Error('无法读取该手账原图，请先同步或重新选择图片');
  }

  let bytes: Uint8Array;
  if (existing.body instanceof ArrayBuffer) {
    bytes = new Uint8Array(existing.body);
  } else {
    bytes = new Uint8Array(await new Response(existing.body).arrayBuffer());
  }
  const uploaded = await putPhotoMedia(env, ownerUserId, bytes, existing.contentType, {
    visibility: 'public',
    sourceEntryId: entryId,
  });
  return { id: uploaded.id, url: uploaded.url };
}

export async function revokePublicMedia(
  env: WorkerBindings,
  ownerUserId: string,
  mediaId?: string | null
): Promise<void> {
  if (!mediaId || !/^[a-zA-Z0-9._-]+$/.test(mediaId)) return;
  const now = Date.now();
  await env.DB.prepare(
    'UPDATE media_blobs SET revoked_at = ?, data = ? WHERE id = ? AND user_id = ? AND visibility = ?'
  )
    .bind(now, new Uint8Array(0), mediaId, ownerUserId, 'public')
    .run()
    .catch(() => undefined);

  if (env.PHOTOS_BUCKET) {
    await env.PHOTOS_BUCKET.delete(mediaId).catch(() => undefined);
  }
}
