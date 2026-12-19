import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyAppUpgradeAndReload,
  buildCacheBustedReloadUrl,
  checkForAppUpdate,
  compareSemver,
  stripUpgradeQueryParam,
} from '../src/utils/appUpdate';

describe('v3.6.1 Version detection and safe PWA cache refresh', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('compares semver strings accurately across major/minor/patch and v-prefix', () => {
    expect(compareSemver('3.6.0', '3.6.1')).toBe(-1);
    expect(compareSemver('v3.6', '3.6.1')).toBe(-1);
    expect(compareSemver('3.6.1', 'v3.6.1')).toBe(0);
    expect(compareSemver('3.7.0', '3.6.9')).toBe(1);
    expect(compareSemver('3.6.2', '3.6.10')).toBe(-1);
  });

  it('builds cache-busted reload URL without clobbering existing query params or hash', () => {
    const out = buildCacheBustedReloadUrl('https://noodle.whmjack.cc.cd/?tab=profile#top', 1700000000);
    expect(out).toBe('https://noodle.whmjack.cc.cd/?tab=profile&_u=1700000000#top');
  });

  it('detects newer server appVersion and waiting Service Worker via checkForAppUpdate', async () => {
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: {
        getRegistration: vi.fn(async () => ({
          waiting: { state: 'installed' },
          installing: null,
          update: vi.fn(async () => undefined),
        })),
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            protocolVersion: '9.9',
            appVersion: '9.9.0',
            capabilities: { quickEntry: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const res = await checkForAppUpdate();
    expect(res.ok).toBe(true);
    expect(res.serverVersion).toBe('9.9.0');
    expect(res.hasNewerServerVersion).toBe(true);
    expect(res.hasWaitingSw).toBe(true);
    expect(res.needsUpgrade).toBe(true);
  });

  it('refuses cache clearing when offline and returns graceful offline status', async () => {
    const deleteSpy = vi.fn(async () => true);
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('caches', { keys: vi.fn(async () => ['workbox-precache-v2']), delete: deleteSpy });

    const checkRes = await checkForAppUpdate();
    expect(checkRes.ok).toBe(false);
    expect(checkRes.offline).toBe(true);

    const applyRes = await applyAppUpgradeAndReload();
    expect(applyRes.ok).toBe(false);
    expect(applyRes.offline).toBe(true);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('unregisters service workers and clears CacheStorage without touching IndexedDB or localStorage', async () => {
    const postMessageSpy = vi.fn();
    const unregisterSpy = vi.fn(async () => true);
    const cacheDeleteSpy = vi.fn(async () => true);
    const indexedDbDeleteSpy = vi.fn();
    const lsClearSpy = vi.fn();

    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: {
        getRegistrations: vi.fn(async () => [
          {
            waiting: { postMessage: postMessageSpy },
            unregister: unregisterSpy,
          },
        ]),
      },
    });
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => ['workbox-precache-v2-old', 'noodle-public-photos-cache']),
      delete: cacheDeleteSpy,
    });
    vi.stubGlobal('indexedDB', {
      deleteDatabase: indexedDbDeleteSpy,
    });
    vi.stubGlobal('localStorage', {
      clear: lsClearSpy,
    });
    vi.stubGlobal('window', {
      location: { href: 'https://noodle.whmjack.cc.cd/' },
    });

    const reloadedUrls: string[] = [];
    const res = await applyAppUpgradeAndReload({
      onReload: (url) => reloadedUrls.push(url),
    });

    expect(res.ok).toBe(true);
    expect(res.unregisteredWorkers).toBe(1);
    expect(res.clearedCaches).toBe(2);
    expect(postMessageSpy).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(cacheDeleteSpy).toHaveBeenCalledTimes(2);
    expect(reloadedUrls[0]).toMatch(/^https:\/\/noodle\.whmjack\.cc\.cd\/\?_u=\d+$/);
    // Critical safety checks: IndexedDB and localStorage are NEVER wiped!
    expect(indexedDbDeleteSpy).not.toHaveBeenCalled();
    expect(lsClearSpy).not.toHaveBeenCalled();
  });

  it('strips _u query parameter cleanly on boot via stripUpgradeQueryParam', () => {
    const replaceStateSpy = vi.fn();
    vi.stubGlobal('window', {
      location: {
        href: 'https://noodle.whmjack.cc.cd/?_u=1700000000',
        search: '?_u=1700000000',
      },
      history: {
        state: null,
        replaceState: replaceStateSpy,
      },
    });
    stripUpgradeQueryParam();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/');
  });
});
