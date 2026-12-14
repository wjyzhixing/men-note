import { apiServerHealth } from '../services/api';
import type { ServerHealthCapabilities } from '../types/noodle';

export const CLIENT_APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '3.6.1';

export interface AppUpdateCheckResult {
  ok: boolean;
  offline?: boolean;
  clientVersion: string;
  serverVersion: string | null;
  hasNewerServerVersion: boolean;
  hasWaitingSw: boolean;
  needsUpgrade: boolean;
  checkedAt: number;
  health?: ServerHealthCapabilities;
  errorMessage?: string;
}

export interface AppUpgradeApplyResult {
  ok: boolean;
  offline?: boolean;
  clearedCaches: number;
  unregisteredWorkers: number;
  reloadUrl?: string;
  message: string;
}

function parseSemverTuple(raw: string): [number, number, number] {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Compares two semver strings (e.g. "v3.6.0" vs "3.6.1").
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

export function buildCacheBustedReloadUrl(currentHref: string, ts = Date.now()): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.set('_u', String(ts));
    return url.toString();
  } catch {
    const sep = currentHref.includes('?') ? '&' : '?';
    return `${currentHref}${sep}_u=${ts}`;
  }
}

export function stripUpgradeQueryParam(): void {
  if (typeof window === 'undefined' || !window.location?.search) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_u')) return;
    url.searchParams.delete('_u');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', clean || '/');
  } catch {
    // ignore URL errors
  }
}

export async function checkForAppUpdate(): Promise<AppUpdateCheckResult> {
  const checkedAt = Date.now();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      clientVersion: CLIENT_APP_VERSION,
      serverVersion: null,
      hasNewerServerVersion: false,
      hasWaitingSw: false,
      needsUpgrade: false,
      checkedAt,
      errorMessage: '当前处于离线状态，联网后即可检测云端最新版本',
    };
  }

  let serverVersion: string | null = null;
  let health: ServerHealthCapabilities | undefined;
  let errorMessage: string | undefined;

  try {
    health = await apiServerHealth();
    serverVersion = (health.appVersion || health.protocolVersion || '').trim() || null;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : '版本检测请求失败，请稍后重试';
  }

  let hasWaitingSw = false;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration?.();
      if (reg) {
        await reg.update().catch(() => undefined);
        hasWaitingSw = Boolean(reg.waiting || reg.installing);
      }
    }
  } catch {
    // ignore SW inspection failures
  }

  const hasNewerServerVersion = Boolean(
    serverVersion && compareSemver(CLIENT_APP_VERSION, serverVersion) < 0
  );

  return {
    ok: serverVersion !== null || hasWaitingSw,
    offline: false,
    clientVersion: CLIENT_APP_VERSION,
    serverVersion,
    hasNewerServerVersion,
    hasWaitingSw,
    needsUpgrade: hasNewerServerVersion || hasWaitingSw,
    checkedAt,
    health,
    errorMessage: serverVersion === null && !hasWaitingSw ? errorMessage : undefined,
  };
}

/**
 * Clears ONLY Service Worker registrations & static Workbox/asset CacheStorage caches
 * so iOS Safari / standalone PWA fetches fresh HTML & JS bundles cleanly.
 * NEVER touches IndexedDB (MenNoteDB) or localStorage user data!
 */
export async function applyAppUpgradeAndReload(opts?: {
  onReload?: (nextUrl: string) => void;
}): Promise<AppUpgradeApplyResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      clearedCaches: 0,
      unregisteredWorkers: 0,
      message: '当前处于离线状态，暂不清理缓存；联网后再点升级即可，本机手账完全安全。',
    };
  }

  let unregisteredWorkers = 0;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations?.();
      if (Array.isArray(regs)) {
        for (const reg of regs) {
          try {
            reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
          } catch {
            // ignore
          }
          const ok = await reg.unregister().catch(() => false);
          if (ok) unregisteredWorkers += 1;
        }
      }
    }
  } catch {
    // continue clearing HTTP caches
  }

  let clearedCaches = 0;
  try {
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      for (const k of keys) {
        const deleted = await caches.delete(k).catch(() => false);
        if (deleted) clearedCaches += 1;
      }
    }
  } catch {
    // ignore CacheStorage errors on restricted contexts
  }

  const reloadUrl =
    typeof window !== 'undefined' && window.location?.href
      ? buildCacheBustedReloadUrl(window.location.href)
      : '/?_u=1';

  if (opts?.onReload) {
    opts.onReload(reloadUrl);
  } else if (typeof window !== 'undefined' && window.location) {
    window.location.replace(reloadUrl);
  }

  return {
    ok: true,
    clearedCaches,
    unregisteredWorkers,
    reloadUrl,
    message: '已清理旧版静态缓存，正在刷新进入最新版本…',
  };
}
