import Dexie, { type Table } from 'dexie';
import type { AppSettings, CloudSession, NoodleEntry, WishItem } from '../types/noodle';

interface MetaRecord {
  key: string;
  value: unknown;
}

class MenNoteDatabase extends Dexie {
  entries!: Table<NoodleEntry, string>;
  wishes!: Table<WishItem, string>;
  meta!: Table<MetaRecord, string>;

  constructor() {
    super('MenNoteDB');
    this.version(1).stores({
      entries: 'id, eatenAt, category, overallScore, revisit, createdAt',
      wishes: 'id, visited, createdAt',
      meta: 'key',
    });
    this.version(2)
      .stores({
        entries: 'id, eatenAt, category, overallScore, revisit, createdAt, updatedAt',
        wishes: 'id, visited, createdAt, updatedAt',
        meta: 'key',
      })
      .upgrade((tx) => {
        return tx
          .table('wishes')
          .toCollection()
          .modify((wish: WishItem) => {
            if (!wish.updatedAt) {
              wish.updatedAt = wish.createdAt || Date.now();
            }
          });
      });
    this.version(3)
      .stores({
        entries: 'id, eatenAt, category, overallScore, revisit, poiId, createdAt, updatedAt',
        wishes: 'id, visited, poiId, createdAt, updatedAt',
        meta: 'key',
      })
      .upgrade((tx) => {
        return tx
          .table('entries')
          .toCollection()
          .modify((entry: NoodleEntry) => {
            if (entry.isPublicReview === undefined) {
              entry.isPublicReview = true;
            }
          });
      });
  }
}

export const db = new MenNoteDatabase();

export const DEFAULT_SETTINGS: AppSettings = {
  enableEasterEgg: true,
  dismissedIosInstall: false,
};

export async function getAllEntries(): Promise<NoodleEntry[]> {
  const list = await db.entries.toArray();
  return list
    .filter((e) => !e.deletedAt)
    .sort((a, b) => {
      if (b.eatenAt !== a.eatenAt) return b.eatenAt.localeCompare(a.eatenAt);
      return b.createdAt - a.createdAt;
    });
}

export async function getAllEntriesRaw(): Promise<NoodleEntry[]> {
  return db.entries.toArray();
}

export async function saveEntry(entry: NoodleEntry, markDirty = true): Promise<void> {
  const toStore: NoodleEntry = {
    ...entry,
    updatedAt: entry.updatedAt || Date.now(),
    dirty: entry.isSample ? false : markDirty,
  };
  await db.entries.put(toStore);
}

export async function deleteEntry(id: string, keepTombstone = false): Promise<void> {
  const existing = await db.entries.get(id);
  if (!existing) return;

  if (keepTombstone && !existing.isSample) {
    const now = Date.now();
    await db.entries.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      dirty: true,
    });
  } else {
    await db.entries.delete(id);
  }
}

export async function getAllWishes(): Promise<WishItem[]> {
  const list = await db.wishes.toArray();
  return list
    .filter((w) => !w.deletedAt)
    .sort((a, b) => {
      if (a.visited !== b.visited) return a.visited ? 1 : -1;
      return b.createdAt - a.createdAt;
    });
}

export async function getAllWishesRaw(): Promise<WishItem[]> {
  return db.wishes.toArray();
}

export async function saveWish(item: WishItem, markDirty = true): Promise<void> {
  const toStore: WishItem = {
    ...item,
    updatedAt: item.updatedAt || Date.now(),
    dirty: item.isSample ? false : markDirty,
  };
  await db.wishes.put(toStore);
}

export async function deleteWish(id: string, keepTombstone = false): Promise<void> {
  const existing = await db.wishes.get(id);
  if (!existing) return;

  if (keepTombstone && !existing.isSample) {
    const now = Date.now();
    await db.wishes.put({
      ...existing,
      deletedAt: now,
      updatedAt: now,
      dirty: true,
    });
  } else {
    await db.wishes.delete(id);
  }
}

export async function countPendingSyncItems(): Promise<number> {
  const [entries, wishes] = await Promise.all([db.entries.toArray(), db.wishes.toArray()]);
  const dirtyEntries = entries.filter((e) => !e.isSample && e.dirty).length;
  const dirtyWishes = wishes.filter((w) => !w.isSample && w.dirty).length;
  return dirtyEntries + dirtyWishes;
}

export async function clearAllLocalUserData(): Promise<void> {
  await Promise.all([db.entries.clear(), db.wishes.clear()]);
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  const rec = await db.meta.get('cloudSession');
  if (!rec || typeof rec.value !== 'object' || rec.value === null) return null;
  const session = rec.value as Partial<CloudSession>;
  if (!session.token || !session.user) return null;
  return {
    token: session.token,
    user: session.user,
    storageBackend: session.storageBackend,
    lastSyncAt: typeof session.lastSyncAt === 'number' ? session.lastSyncAt : 0,
  };
}

export async function saveCloudSession(session: CloudSession | null): Promise<void> {
  if (!session) {
    await db.meta.delete('cloudSession');
  } else {
    await db.meta.put({ key: 'cloudSession', value: session });
  }
}

export async function getSettings(): Promise<AppSettings> {
  const rec = await db.meta.get('settings');
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...(rec.value as Partial<AppSettings>) };
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await db.meta.put({ key: 'settings', value: next });
  return next;
}

export async function getMetaFlag(key: string): Promise<boolean> {
  const rec = await db.meta.get(key);
  return Boolean(rec?.value);
}

export async function setMetaFlag(key: string, value: boolean): Promise<void> {
  await db.meta.put({ key, value });
}

export async function saveDraft(draft: Partial<NoodleEntry> | null): Promise<void> {
  if (!draft) {
    await db.meta.delete('entryDraft');
  } else {
    await db.meta.put({ key: 'entryDraft', value: draft });
  }
}

export async function loadDraft(): Promise<Partial<NoodleEntry> | null> {
  const rec = await db.meta.get('entryDraft');
  if (!rec || typeof rec.value !== 'object' || rec.value === null) return null;
  return rec.value as Partial<NoodleEntry>;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore storage persistence errors on restricted browsers
  }
  return false;
}
