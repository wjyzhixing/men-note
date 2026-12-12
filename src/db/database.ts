import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  BackupStagingBatch,
  CloudSession,
  NoodleEntry,
  PublicContribution,
  SyncConflictItem,
  SyncV2Op,
  WishItem,
} from '../types/noodle';

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

interface MetaRecord {
  key: string;
  value: unknown;
}

interface DraftRecord {
  spaceId: string;
  draft: Partial<NoodleEntry>;
  updatedAt: number;
}

export function getDeploymentOrigin(): string {
  const configured = (import.meta.env?.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'local';
}

export function getGuestSpaceId(): string {
  return `${getDeploymentOrigin()}::guest`;
}

export function getUserSpaceId(userId: string): string {
  return `${getDeploymentOrigin()}::user:${userId}`;
}

export function makeStorageKey(spaceId: string, id: string): string {
  return `${spaceId}::${id}`;
}

function makeOpId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

let activeSpaceId: string = getGuestSpaceId();
let sessionGen = 1;
const spaceListeners = new Set<(event: { spaceId: string; reason: string }) => void>();
let broadcastChannel: BroadcastChannel | null = null;

if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    broadcastChannel = new BroadcastChannel('men-note-space');
    broadcastChannel.onmessage = (ev) => {
      const data = ev.data as { spaceId?: string; reason?: string } | null;
      if (!data?.spaceId) return;
      activeSpaceId = data.spaceId;
      sessionGen += 1;
      for (const listener of spaceListeners) {
        listener({ spaceId: data.spaceId, reason: data.reason || 'broadcast' });
      }
    };
  } catch {
    broadcastChannel = null;
  }
}

export function getActiveSpaceId(): string {
  return activeSpaceId;
}

export function getSessionGen(): number {
  return sessionGen;
}

export function setActiveSpaceId(spaceId: string, reason = 'switch', broadcast = true): number {
  if (activeSpaceId !== spaceId || reason === 'logout' || reason === 'login') {
    activeSpaceId = spaceId;
    sessionGen += 1;
    if (broadcast && broadcastChannel) {
      try {
        broadcastChannel.postMessage({ spaceId, reason });
      } catch {
        // ignore
      }
    }
  }
  return sessionGen;
}

export function onSpaceChange(
  listener: (event: { spaceId: string; reason: string }) => void
): () => void {
  spaceListeners.add(listener);
  return () => {
    spaceListeners.delete(listener);
  };
}

class MenNoteDatabase extends Dexie {
  // Legacy v1-v3 tables kept in schema only for lossless v3->v4 upgrade
  entries!: Table<NoodleEntry, string>;
  wishes!: Table<WishItem, string>;
  // v4 space-isolated tables (primary key = `${spaceId}::${id}`)
  spaceEntries!: Table<NoodleEntry, string>;
  spaceWishes!: Table<WishItem, string>;
  contributions!: Table<PublicContribution, string>;
  syncOps!: Table<SyncV2Op, string>;
  conflicts!: Table<SyncConflictItem, string>;
  drafts!: Table<DraftRecord, string>;
  stagingBatches!: Table<BackupStagingBatch, string>;
  meta!: Table<MetaRecord, string>;

  constructor(name = 'MenNoteDB') {
    super(name);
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
    this.version(4)
      .stores({
        entries: 'id, eatenAt, category, overallScore, revisit, poiId, createdAt, updatedAt',
        wishes: 'id, visited, poiId, createdAt, updatedAt',
        spaceEntries:
          'storageKey, spaceId, id, [spaceId+id], [spaceId+eatenAt], [spaceId+trashedAt], createdAt, updatedAt',
        spaceWishes:
          'storageKey, spaceId, id, [spaceId+id], [spaceId+visited], [spaceId+trashedAt], createdAt, updatedAt',
        contributions: 'storageKey, spaceId, entryId, poiId, revokedAt',
        syncOps: 'opId, spaceId, entityType, entityId, createdAt',
        conflicts: 'id, spaceId, entityType, entityId, createdAt',
        drafts: 'spaceId',
        stagingBatches: 'id, spaceId, createdAt',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const metaTable = tx.table('meta');
        const sessionRec = (await metaTable.get('cloudSession')) as MetaRecord | undefined;
        const session =
          sessionRec && typeof sessionRec.value === 'object' && sessionRec.value !== null
            ? (sessionRec.value as Partial<CloudSession>)
            : null;
        const targetSpaceId = session?.user?.id
          ? getUserSpaceId(session.user.id)
          : getGuestSpaceId();

        const legacyEntries = (await tx.table('entries').toArray()) as NoodleEntry[];
        const legacyWishes = (await tx.table('wishes').toArray()) as WishItem[];
        const spaceEntriesTable = tx.table('spaceEntries');
        const spaceWishesTable = tx.table('spaceWishes');
        const syncOpsTable = tx.table('syncOps');
        const now = Date.now();

        for (const e of legacyEntries) {
          const storageKey = makeStorageKey(targetSpaceId, e.id);
          const localRev = e.dirty ? 1 : 0;
          const migrated: NoodleEntry = {
            ...e,
            spaceId: targetSpaceId,
            storageKey,
            legacyPublicPending: Boolean(!e.isSample && !e.isHomemade && e.isPublicReview),
            isPublicReview: false,
            serverVersion: e.serverVersion ?? (session?.user?.id && !e.dirty ? 1 : 0),
            localRev,
            changeSeq: e.changeSeq ?? 0,
            trashedAt: e.trashedAt ?? null,
            purgeAfter: e.purgeAfter ?? null,
            deletedAt: e.deletedAt ?? null,
            dirty: e.isSample ? false : Boolean(e.dirty),
          };
          await spaceEntriesTable.put(migrated);

          if (!e.isSample && e.dirty && session?.user?.id) {
            await syncOpsTable.put({
              opId: makeOpId(),
              spaceId: targetSpaceId,
              entityType: 'entry',
              entityId: e.id,
              action: e.deletedAt ? 'purge' : 'upsert',
              baseVersion: migrated.serverVersion ?? 0,
              localRev,
              createdAt: now,
            } satisfies SyncV2Op);
          }
        }

        for (const w of legacyWishes) {
          const storageKey = makeStorageKey(targetSpaceId, w.id);
          const localRev = w.dirty ? 1 : 0;
          const migrated: WishItem = {
            ...w,
            spaceId: targetSpaceId,
            storageKey,
            serverVersion: w.serverVersion ?? (session?.user?.id && !w.dirty ? 1 : 0),
            localRev,
            changeSeq: w.changeSeq ?? 0,
            trashedAt: w.trashedAt ?? null,
            purgeAfter: w.purgeAfter ?? null,
            deletedAt: w.deletedAt ?? null,
            dirty: w.isSample ? false : Boolean(w.dirty),
          };
          await spaceWishesTable.put(migrated);

          if (!w.isSample && w.dirty && session?.user?.id) {
            await syncOpsTable.put({
              opId: makeOpId(),
              spaceId: targetSpaceId,
              entityType: 'wish',
              entityId: w.id,
              action: w.deletedAt ? 'purge' : 'upsert',
              baseVersion: migrated.serverVersion ?? 0,
              localRev,
              createdAt: now,
            } satisfies SyncV2Op);
          }
        }

        const legacyDraft = (await metaTable.get('entryDraft')) as MetaRecord | undefined;
        if (legacyDraft && typeof legacyDraft.value === 'object' && legacyDraft.value !== null) {
          await tx.table('drafts').put({
            spaceId: targetSpaceId,
            draft: legacyDraft.value as Partial<NoodleEntry>,
            updatedAt: now,
          });
          await metaTable.delete('entryDraft');
        }

        // Clear legacy flat stores once migrated cleanly
        await tx.table('entries').clear();
        await tx.table('wishes').clear();
      });
  }
}

export const db = new MenNoteDatabase();

export const DEFAULT_SETTINGS: AppSettings = {
  enableEasterEgg: true,
  dismissedIosInstall: false,
};

function isUserSpace(spaceId: string): boolean {
  return spaceId.includes('::user:');
}

// --- Auto-purge expired local trash (30-day retention) ---
export async function purgeExpiredLocalTrash(spaceId = activeSpaceId): Promise<number> {
  const now = Date.now();
  const [entries, wishes] = await Promise.all([
    db.spaceEntries.where('spaceId').equals(spaceId).toArray(),
    db.spaceWishes.where('spaceId').equals(spaceId).toArray(),
  ]);
  let purged = 0;

  for (const e of entries) {
    if (!e.deletedAt && e.trashedAt && e.purgeAfter && e.purgeAfter <= now) {
      await purgeEntry(e.id, spaceId);
      purged += 1;
    }
  }
  for (const w of wishes) {
    if (!w.deletedAt && w.trashedAt && w.purgeAfter && w.purgeAfter <= now) {
      await purgeWish(w.id, spaceId);
      purged += 1;
    }
  }
  return purged;
}

// --- Entries CRUD + Trash + SyncOps (Atomic) ---
export async function getAllEntries(spaceId = activeSpaceId): Promise<NoodleEntry[]> {
  const list = await db.spaceEntries.where('spaceId').equals(spaceId).toArray();
  return list
    .filter((e) => !e.deletedAt && !e.trashedAt)
    .sort((a, b) => {
      if (b.eatenAt !== a.eatenAt) return b.eatenAt.localeCompare(a.eatenAt);
      return b.createdAt - a.createdAt;
    });
}

export async function getTrashedEntries(spaceId = activeSpaceId): Promise<NoodleEntry[]> {
  const list = await db.spaceEntries.where('spaceId').equals(spaceId).toArray();
  return list
    .filter((e) => !e.deletedAt && Boolean(e.trashedAt))
    .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
}

export async function getAllEntriesRaw(spaceId = activeSpaceId): Promise<NoodleEntry[]> {
  return db.spaceEntries.where('spaceId').equals(spaceId).toArray();
}

export async function saveEntry(
  entry: NoodleEntry,
  options?: { markDirty?: boolean; spaceId?: string }
): Promise<NoodleEntry> {
  const spaceId = options?.spaceId ?? activeSpaceId;
  const markDirty = options?.markDirty ?? true;
  const storageKey = makeStorageKey(spaceId, entry.id);

  return db.transaction('rw', [db.spaceEntries, db.syncOps], async () => {
    const existing = await db.spaceEntries.get(storageKey);
    const nextLocalRev =
      !entry.isSample && markDirty
        ? Math.max(existing?.localRev ?? 0, entry.localRev ?? 0) + 1
        : entry.localRev ?? existing?.localRev ?? 0;
    const baseVersion = entry.serverVersion ?? existing?.serverVersion ?? 0;

    const toStore: NoodleEntry = {
      ...entry,
      spaceId,
      storageKey,
      isPublicReview: false, // R1: Private by default; public reviews live in PublicContribution
      serverVersion: baseVersion,
      localRev: nextLocalRev,
      changeSeq: entry.changeSeq ?? existing?.changeSeq ?? 0,
      trashedAt: entry.trashedAt ?? null,
      purgeAfter: entry.purgeAfter ?? null,
      deletedAt: entry.deletedAt ?? null,
      updatedAt: entry.updatedAt || Date.now(),
      dirty: entry.isSample ? false : markDirty,
    };

    await db.spaceEntries.put(toStore);

    if (!toStore.isSample && markDirty && isUserSpace(spaceId)) {
      // Collapse older un-sent upsert ops for same entity into one fresh op
      const existingOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'entry' && o.entityId === toStore.id && o.action === 'upsert')
        .toArray();
      if (existingOps.length > 0) {
        await db.syncOps.bulkDelete(existingOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'entry',
        entityId: toStore.id,
        action: 'upsert',
        baseVersion,
        localRev: nextLocalRev,
        createdAt: Date.now(),
      });
    }

    return toStore;
  });
}

export async function trashEntry(
  id: string,
  spaceId = activeSpaceId
): Promise<{ trashed: boolean; entry?: NoodleEntry }> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction('rw', [db.spaceEntries, db.syncOps, db.contributions], async () => {
    const existing = await db.spaceEntries.get(storageKey);
    if (!existing || existing.deletedAt) return { trashed: false };

    if (existing.isSample) {
      await db.spaceEntries.delete(storageKey);
      return { trashed: true, entry: existing };
    }

    const now = Date.now();
    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;
    const updated: NoodleEntry = {
      ...existing,
      trashedAt: now,
      purgeAfter: now + TRASH_RETENTION_MS,
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    };
    await db.spaceEntries.put(updated);

    // R5: Mark any local public contribution as pending revoke immediately
    const contribKey = makeStorageKey(spaceId, id);
    const contrib = await db.contributions.get(contribKey);
    if (contrib && !contrib.revokedAt) {
      await db.contributions.put({
        ...contrib,
        pendingRevoke: true,
        updatedAt: now,
      });
    }

    if (isUserSpace(spaceId)) {
      const priorOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'entry' && o.entityId === id)
        .toArray();
      if (priorOps.length > 0) {
        await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'entry',
        entityId: id,
        action: 'trash',
        baseVersion,
        localRev: nextLocalRev,
        payload: { trashedAt: now, purgeAfter: now + TRASH_RETENTION_MS },
        createdAt: now,
      });
      if (contrib && !contrib.revokedAt) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'contribution',
          entityId: id,
          action: 'revoke',
          baseVersion: 0,
          localRev: nextLocalRev,
          createdAt: now,
        });
      }
    }

    return { trashed: true, entry: updated };
  });
}

export async function restoreEntry(
  id: string,
  spaceId = activeSpaceId
): Promise<NoodleEntry | null> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction('rw', [db.spaceEntries, db.syncOps], async () => {
    const existing = await db.spaceEntries.get(storageKey);
    if (!existing || existing.deletedAt) return null;

    const now = Date.now();
    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;
    const restored: NoodleEntry = {
      ...existing,
      trashedAt: null,
      purgeAfter: null,
      isPublicReview: false, // R5: restored entries are ALWAYS private
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    };
    await db.spaceEntries.put(restored);

    if (isUserSpace(spaceId)) {
      const priorOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'entry' && o.entityId === id)
        .toArray();
      if (priorOps.length > 0) {
        await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'entry',
        entityId: id,
        action: baseVersion > 0 ? 'restore' : 'upsert',
        baseVersion,
        localRev: nextLocalRev,
        createdAt: now,
      });
    }
    return restored;
  });
}

export async function purgeEntry(id: string, spaceId = activeSpaceId): Promise<void> {
  const storageKey = makeStorageKey(spaceId, id);
  await db.transaction('rw', [db.spaceEntries, db.syncOps, db.contributions, db.conflicts], async () => {
    const existing = await db.spaceEntries.get(storageKey);
    const now = Date.now();

    if (!existing || existing.isSample || !isUserSpace(spaceId)) {
      await db.spaceEntries.delete(storageKey);
      await db.contributions.delete(storageKey);
      return;
    }

    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;

    // Keep minimal local tombstone until server confirms purge (blocks resurrection)
    await db.spaceEntries.put({
      ...existing,
      note: '',
      photos: [],
      trashedAt: null,
      purgeAfter: null,
      deletedAt: now,
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    });
    await db.contributions.delete(storageKey);

    const priorOps = await db.syncOps
      .where('spaceId')
      .equals(spaceId)
      .filter((o) => o.entityType === 'entry' && o.entityId === id)
      .toArray();
    if (priorOps.length > 0) {
      await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
    }
    await db.syncOps.put({
      opId: makeOpId(),
      spaceId,
      entityType: 'entry',
      entityId: id,
      action: 'purge',
      baseVersion,
      localRev: nextLocalRev,
      createdAt: now,
    });

    const relatedConflicts = await db.conflicts
      .where('spaceId')
      .equals(spaceId)
      .filter((c) => c.entityType === 'entry' && c.entityId === id)
      .toArray();
    if (relatedConflicts.length > 0) {
      await db.conflicts.bulkDelete(relatedConflicts.map((c) => c.id));
    }
  });
}

// Legacy alias kept for compatibility (routes to soft trash)
export async function deleteEntry(id: string): Promise<void> {
  await trashEntry(id);
}

// --- Wishes CRUD + Trash + SyncOps ---
export async function getAllWishes(spaceId = activeSpaceId): Promise<WishItem[]> {
  const list = await db.spaceWishes.where('spaceId').equals(spaceId).toArray();
  return list
    .filter((w) => !w.deletedAt && !w.trashedAt)
    .sort((a, b) => {
      if (a.visited !== b.visited) return a.visited ? 1 : -1;
      return b.createdAt - a.createdAt;
    });
}

export async function getTrashedWishes(spaceId = activeSpaceId): Promise<WishItem[]> {
  const list = await db.spaceWishes.where('spaceId').equals(spaceId).toArray();
  return list
    .filter((w) => !w.deletedAt && Boolean(w.trashedAt))
    .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
}

export async function getAllWishesRaw(spaceId = activeSpaceId): Promise<WishItem[]> {
  return db.spaceWishes.where('spaceId').equals(spaceId).toArray();
}

export async function saveWish(
  item: WishItem,
  options?: { markDirty?: boolean; spaceId?: string }
): Promise<WishItem> {
  const spaceId = options?.spaceId ?? activeSpaceId;
  const markDirty = options?.markDirty ?? true;
  const storageKey = makeStorageKey(spaceId, item.id);

  return db.transaction('rw', [db.spaceWishes, db.syncOps], async () => {
    const existing = await db.spaceWishes.get(storageKey);
    const nextLocalRev =
      !item.isSample && markDirty
        ? Math.max(existing?.localRev ?? 0, item.localRev ?? 0) + 1
        : item.localRev ?? existing?.localRev ?? 0;
    const baseVersion = item.serverVersion ?? existing?.serverVersion ?? 0;

    const toStore: WishItem = {
      ...item,
      spaceId,
      storageKey,
      serverVersion: baseVersion,
      localRev: nextLocalRev,
      changeSeq: item.changeSeq ?? existing?.changeSeq ?? 0,
      trashedAt: item.trashedAt ?? null,
      purgeAfter: item.purgeAfter ?? null,
      deletedAt: item.deletedAt ?? null,
      updatedAt: item.updatedAt || Date.now(),
      dirty: item.isSample ? false : markDirty,
    };
    await db.spaceWishes.put(toStore);

    if (!toStore.isSample && markDirty && isUserSpace(spaceId)) {
      const existingOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'wish' && o.entityId === toStore.id && o.action === 'upsert')
        .toArray();
      if (existingOps.length > 0) {
        await db.syncOps.bulkDelete(existingOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'wish',
        entityId: toStore.id,
        action: 'upsert',
        baseVersion,
        localRev: nextLocalRev,
        createdAt: Date.now(),
      });
    }

    return toStore;
  });
}

export async function trashWish(
  id: string,
  spaceId = activeSpaceId
): Promise<{ trashed: boolean; wish?: WishItem }> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction('rw', [db.spaceWishes, db.syncOps], async () => {
    const existing = await db.spaceWishes.get(storageKey);
    if (!existing || existing.deletedAt) return { trashed: false };

    if (existing.isSample) {
      await db.spaceWishes.delete(storageKey);
      return { trashed: true, wish: existing };
    }

    const now = Date.now();
    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;
    const updated: WishItem = {
      ...existing,
      trashedAt: now,
      purgeAfter: now + TRASH_RETENTION_MS,
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    };
    await db.spaceWishes.put(updated);

    if (isUserSpace(spaceId)) {
      const priorOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'wish' && o.entityId === id)
        .toArray();
      if (priorOps.length > 0) {
        await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'wish',
        entityId: id,
        action: 'trash',
        baseVersion,
        localRev: nextLocalRev,
        payload: { trashedAt: now, purgeAfter: now + TRASH_RETENTION_MS },
        createdAt: now,
      });
    }
    return { trashed: true, wish: updated };
  });
}

export async function restoreWish(id: string, spaceId = activeSpaceId): Promise<WishItem | null> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction('rw', [db.spaceWishes, db.syncOps], async () => {
    const existing = await db.spaceWishes.get(storageKey);
    if (!existing || existing.deletedAt) return null;

    const now = Date.now();
    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;
    const restored: WishItem = {
      ...existing,
      trashedAt: null,
      purgeAfter: null,
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    };
    await db.spaceWishes.put(restored);

    if (isUserSpace(spaceId)) {
      const priorOps = await db.syncOps
        .where('spaceId')
        .equals(spaceId)
        .filter((o) => o.entityType === 'wish' && o.entityId === id)
        .toArray();
      if (priorOps.length > 0) {
        await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
      }
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'wish',
        entityId: id,
        action: baseVersion > 0 ? 'restore' : 'upsert',
        baseVersion,
        localRev: nextLocalRev,
        createdAt: now,
      });
    }
    return restored;
  });
}

export async function purgeWish(id: string, spaceId = activeSpaceId): Promise<void> {
  const storageKey = makeStorageKey(spaceId, id);
  await db.transaction('rw', [db.spaceWishes, db.syncOps, db.conflicts], async () => {
    const existing = await db.spaceWishes.get(storageKey);
    const now = Date.now();
    if (!existing || existing.isSample || !isUserSpace(spaceId)) {
      await db.spaceWishes.delete(storageKey);
      return;
    }

    const nextLocalRev = (existing.localRev ?? 0) + 1;
    const baseVersion = existing.serverVersion ?? 0;
    await db.spaceWishes.put({
      ...existing,
      memo: undefined,
      trashedAt: null,
      purgeAfter: null,
      deletedAt: now,
      updatedAt: now,
      localRev: nextLocalRev,
      dirty: true,
    });

    const priorOps = await db.syncOps
      .where('spaceId')
      .equals(spaceId)
      .filter((o) => o.entityType === 'wish' && o.entityId === id)
      .toArray();
    if (priorOps.length > 0) {
      await db.syncOps.bulkDelete(priorOps.map((o) => o.opId));
    }
    await db.syncOps.put({
      opId: makeOpId(),
      spaceId,
      entityType: 'wish',
      entityId: id,
      action: 'purge',
      baseVersion,
      localRev: nextLocalRev,
      createdAt: now,
    });
  });
}

export async function deleteWish(id: string): Promise<void> {
  await trashWish(id);
}

// --- Public Contributions local mirror & offline revoke queue (R1 / AC03) ---
export async function getSpaceContributions(
  spaceId = activeSpaceId
): Promise<PublicContribution[]> {
  return db.contributions.where('spaceId').equals(spaceId).toArray();
}

export async function upsertLocalContribution(
  contrib: PublicContribution,
  spaceId = activeSpaceId
): Promise<void> {
  const storageKey = makeStorageKey(spaceId, contrib.entryId);
  await db.contributions.put({
    ...contrib,
    spaceId,
    storageKey,
    pendingRevoke: false,
  });
}

export async function replaceSpaceContributions(
  list: PublicContribution[],
  spaceId = activeSpaceId
): Promise<void> {
  await db.transaction('rw', [db.contributions, db.syncOps], async () => {
    const pendingRevokeOps = await db.syncOps
      .where('spaceId')
      .equals(spaceId)
      .filter((o) => o.entityType === 'contribution' && o.action === 'revoke')
      .toArray();
    const pendingRevokeEntryIds = new Set(pendingRevokeOps.map((o) => o.entityId));

    const existing = await db.contributions.where('spaceId').equals(spaceId).toArray();
    if (existing.length > 0) {
      await db.contributions.bulkDelete(existing.map((c) => c.storageKey!));
    }
    for (const item of list) {
      await db.contributions.put({
        ...item,
        spaceId,
        storageKey: makeStorageKey(spaceId, item.entryId),
        pendingRevoke: pendingRevokeEntryIds.has(item.entryId),
      });
    }
  });
}

export async function enqueueOfflineRevokeContribution(
  entryId: string,
  spaceId = activeSpaceId
): Promise<void> {
  const storageKey = makeStorageKey(spaceId, entryId);
  await db.transaction('rw', [db.contributions, db.syncOps], async () => {
    const existing = await db.contributions.get(storageKey);
    if (existing) {
      await db.contributions.put({
        ...existing,
        pendingRevoke: true,
        updatedAt: Date.now(),
      });
    }
    const existingOp = await db.syncOps
      .where('spaceId')
      .equals(spaceId)
      .filter((o) => o.entityType === 'contribution' && o.entityId === entryId && o.action === 'revoke')
      .first();
    if (!existingOp && isUserSpace(spaceId)) {
      await db.syncOps.put({
        opId: makeOpId(),
        spaceId,
        entityType: 'contribution',
        entityId: entryId,
        action: 'revoke',
        baseVersion: 0,
        localRev: 0,
        createdAt: Date.now(),
      });
    }
  });
}

export async function removeLocalContribution(
  entryId: string,
  spaceId = activeSpaceId
): Promise<void> {
  await db.contributions.delete(makeStorageKey(spaceId, entryId));
}

// --- Conflicts & SyncOps inspection (R3) ---
export async function getSpaceSyncOps(spaceId = activeSpaceId): Promise<SyncV2Op[]> {
  const ops = await db.syncOps.where('spaceId').equals(spaceId).toArray();
  return ops.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export async function getSpaceConflicts(spaceId = activeSpaceId): Promise<SyncConflictItem[]> {
  return db.conflicts.where('spaceId').equals(spaceId).toArray();
}

export async function countPendingSyncItems(spaceId = activeSpaceId): Promise<number> {
  const [ops, entries, wishes] = await Promise.all([
    db.syncOps.where('spaceId').equals(spaceId).toArray(),
    db.spaceEntries.where('spaceId').equals(spaceId).toArray(),
    db.spaceWishes.where('spaceId').equals(spaceId).toArray(),
  ]);
  const opCount = ops.length;
  const dirtyCount =
    entries.filter((e) => !e.isSample && e.dirty).length +
    wishes.filter((w) => !w.isSample && w.dirty).length;
  return Math.max(opCount, dirtyCount);
}

export async function countPendingRevokes(spaceId = activeSpaceId): Promise<number> {
  const ops = await db.syncOps.where('spaceId').equals(spaceId).toArray();
  return ops.filter((o) => o.entityType === 'contribution' && o.action === 'revoke').length;
}

export async function countSpaceConflicts(spaceId = activeSpaceId): Promise<number> {
  return db.conflicts.where('spaceId').equals(spaceId).count();
}

export async function getSpaceSummary(spaceId = activeSpaceId): Promise<{
  realEntries: number;
  realWishes: number;
  trashedCount: number;
  pendingOps: number;
  pendingRevokes: number;
  conflictCount: number;
  hasDraft: boolean;
}> {
  const [entries, wishes, ops, conflictCount, draft] = await Promise.all([
    db.spaceEntries.where('spaceId').equals(spaceId).toArray(),
    db.spaceWishes.where('spaceId').equals(spaceId).toArray(),
    db.syncOps.where('spaceId').equals(spaceId).toArray(),
    db.conflicts.where('spaceId').equals(spaceId).count(),
    db.drafts.get(spaceId),
  ]);
  const realEntries = entries.filter((e) => !e.isSample && !e.deletedAt && !e.trashedAt).length;
  const realWishes = wishes.filter((w) => !w.isSample && !w.deletedAt && !w.trashedAt).length;
  const trashedCount =
    entries.filter((e) => !e.isSample && !e.deletedAt && Boolean(e.trashedAt)).length +
    wishes.filter((w) => !w.isSample && !w.deletedAt && Boolean(w.trashedAt)).length;
  const pendingRevokes = ops.filter(
    (o) => o.entityType === 'contribution' && o.action === 'revoke'
  ).length;
  return {
    realEntries,
    realWishes,
    trashedCount,
    pendingOps: ops.length,
    pendingRevokes,
    conflictCount,
    hasDraft: Boolean(draft?.draft),
  };
}

// --- Space wiping & Guest -> User selective idempotent merge (R2 / AC05) ---
export async function clearSpaceData(spaceId: string): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.spaceEntries,
      db.spaceWishes,
      db.contributions,
      db.syncOps,
      db.conflicts,
      db.drafts,
      db.stagingBatches,
      db.meta,
    ],
    async () => {
      const [eKeys, wKeys, cKeys, oKeys, cfKeys, stKeys] = await Promise.all([
        db.spaceEntries.where('spaceId').equals(spaceId).primaryKeys(),
        db.spaceWishes.where('spaceId').equals(spaceId).primaryKeys(),
        db.contributions.where('spaceId').equals(spaceId).primaryKeys(),
        db.syncOps.where('spaceId').equals(spaceId).primaryKeys(),
        db.conflicts.where('spaceId').equals(spaceId).primaryKeys(),
        db.stagingBatches.where('spaceId').equals(spaceId).primaryKeys(),
      ]);
      await Promise.all([
        db.spaceEntries.bulkDelete(eKeys),
        db.spaceWishes.bulkDelete(wKeys),
        db.contributions.bulkDelete(cKeys),
        db.syncOps.bulkDelete(oKeys),
        db.conflicts.bulkDelete(cfKeys),
        db.stagingBatches.bulkDelete(stKeys),
        db.drafts.delete(spaceId),
        db.meta.delete(`syncCursor::${spaceId}`),
      ]);
    }
  );
}

export async function clearAllLocalUserData(): Promise<void> {
  await clearSpaceData(activeSpaceId);
}

export async function getGuestMergeCandidates(targetSpaceId: string): Promise<{
  entries: NoodleEntry[];
  wishes: WishItem[];
  hasDraft: boolean;
}> {
  const guestSpace = getGuestSpaceId();
  const [guestEntries, guestWishes, targetEntries, targetWishes, guestDraft] = await Promise.all([
    db.spaceEntries.where('spaceId').equals(guestSpace).toArray(),
    db.spaceWishes.where('spaceId').equals(guestSpace).toArray(),
    db.spaceEntries.where('spaceId').equals(targetSpaceId).toArray(),
    db.spaceWishes.where('spaceId').equals(targetSpaceId).toArray(),
    db.drafts.get(guestSpace),
  ]);

  const migratedEntryIds = new Set(
    targetEntries.map((e) => e.migratedFromGuestId).filter(Boolean) as string[]
  );
  const targetEntryIds = new Set(targetEntries.map((e) => e.id));
  const migratedWishIds = new Set(
    targetWishes.map((w) => w.migratedFromGuestId).filter(Boolean) as string[]
  );
  const targetWishIds = new Set(targetWishes.map((w) => w.id));

  const entries = guestEntries.filter(
    (e) =>
      !e.isSample &&
      !e.deletedAt &&
      !e.trashedAt &&
      !migratedEntryIds.has(e.id) &&
      !targetEntryIds.has(e.id)
  );
  const wishes = guestWishes.filter(
    (w) =>
      !w.isSample &&
      !w.deletedAt &&
      !w.trashedAt &&
      !migratedWishIds.has(w.id) &&
      !targetWishIds.has(w.id)
  );

  return {
    entries,
    wishes,
    hasDraft: Boolean(guestDraft?.draft),
  };
}

export async function mergeGuestItemsIntoAccount(
  targetSpaceId: string,
  selection: { entryIds: string[]; wishIds: string[]; includeDraft?: boolean }
): Promise<{ mergedEntries: number; mergedWishes: number; mergedDraft: boolean }> {
  const guestSpace = getGuestSpaceId();
  const selectedEntries = new Set(selection.entryIds);
  const selectedWishes = new Set(selection.wishIds);

  return db.transaction(
    'rw',
    [db.spaceEntries, db.spaceWishes, db.syncOps, db.drafts],
    async () => {
      const [guestEntries, guestWishes, targetEntries, targetWishes, guestDraft] = await Promise.all([
        db.spaceEntries.where('spaceId').equals(guestSpace).toArray(),
        db.spaceWishes.where('spaceId').equals(guestSpace).toArray(),
        db.spaceEntries.where('spaceId').equals(targetSpaceId).toArray(),
        db.spaceWishes.where('spaceId').equals(targetSpaceId).toArray(),
        db.drafts.get(guestSpace),
      ]);

      const alreadyMigratedE = new Set(
        targetEntries.map((e) => e.migratedFromGuestId || e.id)
      );
      const alreadyMigratedW = new Set(
        targetWishes.map((w) => w.migratedFromGuestId || w.id)
      );

      let mergedEntries = 0;
      let mergedWishes = 0;
      const now = Date.now();

      for (const e of guestEntries) {
        if (!selectedEntries.has(e.id) || e.isSample || e.deletedAt || e.trashedAt) continue;
        if (alreadyMigratedE.has(e.id)) continue;

        const targetKey = makeStorageKey(targetSpaceId, e.id);
        const copied: NoodleEntry = {
          ...e,
          spaceId: targetSpaceId,
          storageKey: targetKey,
          migratedFromGuestId: e.id,
          isPublicReview: false,
          serverVersion: 0,
          localRev: 1,
          changeSeq: 0,
          dirty: true,
          updatedAt: now,
        };
        await db.spaceEntries.put(copied);
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId: targetSpaceId,
          entityType: 'entry',
          entityId: e.id,
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          createdAt: now,
        });
        mergedEntries += 1;
      }

      for (const w of guestWishes) {
        if (!selectedWishes.has(w.id) || w.isSample || w.deletedAt || w.trashedAt) continue;
        if (alreadyMigratedW.has(w.id)) continue;

        const targetKey = makeStorageKey(targetSpaceId, w.id);
        const copied: WishItem = {
          ...w,
          spaceId: targetSpaceId,
          storageKey: targetKey,
          migratedFromGuestId: w.id,
          serverVersion: 0,
          localRev: 1,
          changeSeq: 0,
          dirty: true,
          updatedAt: now,
        };
        await db.spaceWishes.put(copied);
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId: targetSpaceId,
          entityType: 'wish',
          entityId: w.id,
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          createdAt: now,
        });
        mergedWishes += 1;
      }

      let mergedDraft = false;
      if (selection.includeDraft && guestDraft?.draft) {
        await db.drafts.put({
          spaceId: targetSpaceId,
          draft: guestDraft.draft,
          updatedAt: now,
        });
        mergedDraft = true;
      }

      return { mergedEntries, mergedWishes, mergedDraft };
    }
  );
}

// --- Staging batches for R6 backup local-isolated imports ---
export async function saveBackupStagingBatch(
  batch: BackupStagingBatch
): Promise<void> {
  await db.stagingBatches.put(batch);
}

export async function getBackupStagingBatches(
  spaceId = activeSpaceId
): Promise<BackupStagingBatch[]> {
  return db.stagingBatches.where('spaceId').equals(spaceId).toArray();
}

export async function deleteBackupStagingBatch(id: string): Promise<void> {
  await db.stagingBatches.delete(id);
}

// --- Sync cursor & Session & Settings & Space-scoped Drafts ---
export async function loadSpaceSyncCursor(spaceId = activeSpaceId): Promise<number> {
  const rec = await db.meta.get(`syncCursor::${spaceId}`);
  return typeof rec?.value === 'number' && rec.value >= 0 ? rec.value : 0;
}

export async function saveSpaceSyncCursor(cursor: number, spaceId = activeSpaceId): Promise<void> {
  await db.meta.put({ key: `syncCursor::${spaceId}`, value: cursor });
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  const rec = await db.meta.get('cloudSession');
  if (!rec || typeof rec.value !== 'object' || rec.value === null) return null;
  const session = rec.value as Partial<CloudSession>;
  if (!session.user) return null;
  if (!session.token && !session.sessionLocked) return null;
  return {
    token: session.token || '',
    user: session.user,
    storageBackend: session.storageBackend,
    lastSyncAt: typeof session.lastSyncAt === 'number' ? session.lastSyncAt : 0,
    syncCursor: typeof session.syncCursor === 'number' ? session.syncCursor : 0,
    sessionLocked: Boolean(session.sessionLocked),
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

export async function saveDraft(
  draft: Partial<NoodleEntry> | null,
  spaceId = activeSpaceId
): Promise<void> {
  if (!draft) {
    await db.drafts.delete(spaceId);
  } else {
    await db.drafts.put({ spaceId, draft, updatedAt: Date.now() });
  }
}

export async function loadDraft(spaceId = activeSpaceId): Promise<Partial<NoodleEntry> | null> {
  const rec = await db.drafts.get(spaceId);
  return rec?.draft ?? null;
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
