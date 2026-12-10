import type { WorkerBindings } from './types';

export interface StoredMedia {
  body: ArrayBuffer | ReadableStream;
  contentType: string;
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
  contentType: string
): Promise<{ id: string; url: string; backend: 'r2' | 'd1' }> {
  if (!ALLOWED_MIME.has(contentType)) {
    throw new Error('暂不支持该图片格式');
  }
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('单张图片不能超过 2.5MB');
  }

  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const id = `${crypto.randomUUID()}.${ext}`;

  if (env.PHOTOS_BUCKET) {
    await env.PHOTOS_BUCKET.put(id, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: { userId },
    });
    return { id, url: `/api/uploads/${id}`, backend: 'r2' };
  }

  // Seamless fallback to D1 media_blobs when R2 is not bound
  await env.DB.prepare(
    'INSERT INTO media_blobs (id, user_id, content_type, data, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, userId, contentType, bytes, bytes.byteLength, Date.now())
    .run();

  return { id, url: `/api/uploads/${id}`, backend: 'd1' };
}

export async function getPhotoMedia(
  env: WorkerBindings,
  id: string
): Promise<StoredMedia | null> {
  // Basic path hygiene
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) return null;

  if (env.PHOTOS_BUCKET) {
    const obj = await env.PHOTOS_BUCKET.get(id);
    if (obj) {
      return {
        body: obj.body,
        contentType: obj.httpMetadata?.contentType ?? 'image/jpeg',
      };
    }
  }

  const row = await env.DB.prepare(
    'SELECT content_type, data FROM media_blobs WHERE id = ?'
  )
    .bind(id)
    .first<{ content_type: string; data: ArrayBuffer | number[] }>();

  if (!row) return null;

  const buffer =
    row.data instanceof ArrayBuffer
      ? row.data
      : new Uint8Array(row.data).buffer;

  return {
    body: buffer,
    contentType: row.content_type || 'image/jpeg',
  };
}
