import { resolveApiUrl } from '../services/api';

let activeSpaceKey = 'guest';
let activeToken: string | null = null;
let authMediaGen = 1;

const blobUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();

export function isProtectedUploadUrl(url: string): boolean {
  if (!url) return false;
  const match = url.match(/\/api\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (!match) return false;
  // Explicitly published photos use `pub-` prefix and are publicly readable
  return !match[1].startsWith('pub-');
}

export function revokeAllAuthMediaUrls(): void {
  authMediaGen += 1;
  for (const blobUrl of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }
  blobUrlCache.clear();
  inFlightRequests.clear();
}

export function setAuthMediaContext(spaceId: string, token: string | null): void {
  const nextSpace = spaceId || 'guest';
  const nextToken = token || null;
  if (nextSpace !== activeSpaceKey || nextToken !== activeToken) {
    revokeAllAuthMediaUrls();
    activeSpaceKey = nextSpace;
    activeToken = nextToken;
  }
}

export function getAuthMediaContext(): { spaceId: string; token: string | null; gen: number } {
  return { spaceId: activeSpaceKey, token: activeToken, gen: authMediaGen };
}

export async function resolveAuthorizedMediaUrl(rawUrl: string): Promise<string | null> {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  if (!isProtectedUploadUrl(rawUrl)) {
    return resolveApiUrl(rawUrl);
  }
  if (!activeToken) {
    return null;
  }

  const cacheKey = `${activeSpaceKey}::${rawUrl}`;
  const cached = blobUrlCache.get(cacheKey);
  if (cached) return cached;

  const existingPromise = inFlightRequests.get(cacheKey);
  if (existingPromise) return existingPromise;

  const expectedGen = authMediaGen;
  const tokenSnapshot = activeToken;
  const promise = (async () => {
    try {
      const res = await fetch(resolveApiUrl(rawUrl), {
        headers: { Authorization: `Bearer ${tokenSnapshot}` },
      });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (authMediaGen !== expectedGen) {
        return null;
      }
      const objectUrl = URL.createObjectURL(blob);
      blobUrlCache.set(cacheKey, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

export async function fetchAuthorizedPhotoBlob(
  rawUrl: string,
  tokenOverride?: string | null
): Promise<{ blob: Blob; contentType: string } | null> {
  if (!rawUrl) return null;
  try {
    if (rawUrl.startsWith('data:')) {
      const res = await fetch(rawUrl);
      const blob = await res.blob();
      return { blob, contentType: blob.type || 'image/jpeg' };
    }
    const headers: Record<string, string> = {};
    const tok = tokenOverride !== undefined ? tokenOverride : activeToken;
    if (isProtectedUploadUrl(rawUrl) && tok) {
      headers.Authorization = `Bearer ${tok}`;
    }
    const res = await fetch(resolveApiUrl(rawUrl), { headers });
    if (!res.ok) return null;
    const blob = await res.blob();
    return { blob, contentType: blob.type || res.headers.get('Content-Type') || 'image/jpeg' };
  } catch {
    return null;
  }
}

export async function fetchAuthorizedPhotoDataUrl(
  rawUrl: string,
  tokenOverride?: string | null
): Promise<string | null> {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('data:')) return rawUrl;
  const fetched = await fetchAuthorizedPhotoBlob(rawUrl, tokenOverride);
  if (!fetched) return null;
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(fetched.blob);
  });
}
