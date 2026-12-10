import {
  db,
  getAllEntriesRaw,
  getAllWishesRaw,
  loadCloudSession,
  saveCloudSession,
} from '../db/database';
import type { CloudSession, NoodleEntry } from '../types/noodle';
import { ApiError, apiSync, apiUploadDataUrl } from './api';

export interface SyncResult {
  outcome: 'synced' | 'offline' | 'not-logged-in' | 'auth-expired' | 'error';
  pushedEntries?: number;
  pulledEntries?: number;
  storageBackend?: 'r2' | 'd1' | 'disk';
  session?: CloudSession | null;
  errorMessage?: string;
}

let activeSyncPromise: Promise<SyncResult> | null = null;

function isUploadableInlinePhoto(url: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(url);
}

async function uploadPendingPhotosForEntry(
  token: string,
  entry: NoodleEntry
): Promise<NoodleEntry> {
  if (entry.deletedAt || !entry.photos.some(isUploadableInlinePhoto)) {
    return entry;
  }

  let changed = false;
  const nextPhotos: string[] = [];

  for (const photo of entry.photos) {
    if (isUploadableInlinePhoto(photo)) {
      const uploaded = await apiUploadDataUrl(token, photo);
      nextPhotos.push(uploaded.url);
      changed = true;
    } else {
      nextPhotos.push(photo);
    }
  }

  if (!changed) return entry;
  const updated: NoodleEntry = { ...entry, photos: nextPhotos };
  await db.entries.put(updated);
  return updated;
}

async function performSync(forceFull = false): Promise<SyncResult> {
  const session = await loadCloudSession();
  if (!session) {
    return { outcome: 'not-logged-in', session: null };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { outcome: 'offline', session };
  }

  try {
    const [allEntries, allWishes] = await Promise.all([
      getAllEntriesRaw(),
      getAllWishesRaw(),
    ]);

    const realEntries = allEntries.filter((e) => !e.isSample);
    const realWishes = allWishes.filter((w) => !w.isSample);

    const isInitialOrFull = forceFull || session.lastSyncAt === 0;

    const candidateEntries = isInitialOrFull
      ? realEntries
      : realEntries.filter((e) => e.dirty);

    const candidateWishes = isInitialOrFull
      ? realWishes
      : realWishes.filter((w) => w.dirty);

    // 1. Upload any local base64 photos to R2 / D1 before syncing records
    const preparedEntries: NoodleEntry[] = [];
    for (const entry of candidateEntries) {
      const withRemotePhotos = await uploadPendingPhotosForEntry(session.token, entry);
      preparedEntries.push(withRemotePhotos);
    }

    // 2. Bidirectional LWW sync
    const res = await apiSync(session.token, {
      since: isInitialOrFull ? 0 : session.lastSyncAt,
      entries: preparedEntries,
      wishes: candidateWishes,
    });

    // 3. Apply server entries cleanly to local IndexedDB
    const localEntryMap = new Map(allEntries.map((e) => [e.id, e]));
    for (const pushed of preparedEntries) {
      if (pushed.deletedAt) {
        await db.entries.delete(pushed.id);
      } else {
        await db.entries.put({ ...pushed, dirty: false });
      }
    }

    let pulledEntries = 0;
    for (const remote of res.entries) {
      const local = localEntryMap.get(remote.id);
      if (local && local.updatedAt > remote.updatedAt && local.dirty) {
        continue;
      }
      if (remote.deletedAt) {
        await db.entries.delete(remote.id);
      } else {
        await db.entries.put({
          ...remote,
          isSample: false,
          dirty: false,
        });
        pulledEntries += 1;
      }
    }

    // 4. Apply server wishes cleanly to local IndexedDB
    const localWishMap = new Map(allWishes.map((w) => [w.id, w]));
    for (const pushed of candidateWishes) {
      if (pushed.deletedAt) {
        await db.wishes.delete(pushed.id);
      } else {
        await db.wishes.put({ ...pushed, dirty: false });
      }
    }

    for (const remote of res.wishes) {
      const local = localWishMap.get(remote.id);
      if (local && local.updatedAt > remote.updatedAt && local.dirty) {
        continue;
      }
      if (remote.deletedAt) {
        await db.wishes.delete(remote.id);
      } else {
        await db.wishes.put({
          ...remote,
          isSample: false,
          dirty: false,
        });
      }
    }

    // Remove pre-populated sample entries if cloud already has real user data
    if (pulledEntries > 0) {
      const sampleIds = allEntries.filter((e) => e.isSample).map((e) => e.id);
      const sampleWishIds = allWishes.filter((w) => w.isSample).map((w) => w.id);
      await Promise.all([
        ...sampleIds.map((id) => db.entries.delete(id)),
        ...sampleWishIds.map((id) => db.wishes.delete(id)),
      ]);
    }

    const updatedSession: CloudSession = {
      ...session,
      storageBackend: res.storage,
      lastSyncAt: res.serverTime,
    };
    await saveCloudSession(updatedSession);

    return {
      outcome: 'synced',
      pushedEntries: preparedEntries.length,
      pulledEntries,
      storageBackend: res.storage,
      session: updatedSession,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await saveCloudSession(null);
      return {
        outcome: 'auth-expired',
        session: null,
        errorMessage: '登录状态已过期，请重新登录以继续云端同步',
      };
    }
    return {
      outcome: 'error',
      session,
      errorMessage: err instanceof Error ? err.message : '云端同步失败，已暂存在本机',
    };
  }
}

export function runCloudSync(options?: { forceFull?: boolean }): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = performSync(Boolean(options?.forceFull)).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}
