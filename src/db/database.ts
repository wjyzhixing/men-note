import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  BackupStagingBatch,
  CloudSession,
  EntryDraftRecord,
  NoodleEntry,
  PassportPrefs,
  PublicContribution,
  ReportPeriodPref,
  ReportPrefsMap,
  ShopPrefRecord,
  SyncConflictItem,
  SyncV2Op,
  UserTastePreferences,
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
  entryDrafts!: Table<EntryDraftRecord, string>;
  stagingBatches!: Table<BackupStagingBatch, string>;
  shopPrefs!: Table<ShopPrefRecord, string>;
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
    this.version(5)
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
        shopPrefs: 'storageKey, spaceId, shopKey',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        await tx
          .table('spaceWishes')
          .toCollection()
          .modify((wish: WishItem) => {
            if (!wish.completionType) {
              wish.completionType = wish.visited
                ? wish.linkedEntryId
                  ? 'checkin'
                  : 'manual'
                : 'pending';
            }
            if (!wish.linkStatus) {
              wish.linkStatus = wish.linkedEntryId ? 'linked' : 'none';
            }
          });
      });
    this.version(6)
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
        entryDrafts: 'storageKey, spaceId, sourceKey, updatedAt',
        stagingBatches: 'id, spaceId, createdAt',
        shopPrefs: 'storageKey, spaceId, shopKey',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const legacyDrafts = (await tx.table('drafts').toArray()) as DraftRecord[];
        const entryDraftsTable = tx.table('entryDrafts');
        for (const rec of legacyDrafts) {
          if (!rec?.spaceId || !rec.draft) continue;
          const storageKey = makeStorageKey(rec.spaceId, 'manual');
          const exists = await entryDraftsTable.get(storageKey);
          if (!exists) {
            await entryDraftsTable.put({
              storageKey,
              draftId: `draft-migrated-${rec.updatedAt || Date.now()}`,
              spaceId: rec.spaceId,
              sourceKey: 'manual',
              draft: rec.draft,
              userTouchedFields: Object.keys(rec.draft),
              updatedAt: rec.updatedAt || Date.now(),
            } satisfies EntryDraftRecord);
          }
        }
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
  options?: { markDirty?: boolean; spaceId?: string; linkWishId?: string }
): Promise<NoodleEntry> {
  const spaceId = options?.spaceId ?? activeSpaceId;
  const markDirty = options?.markDirty ?? true;
  const storageKey = makeStorageKey(spaceId, entry.id);

  return db.transaction('rw', [db.spaceEntries, db.spaceWishes, db.syncOps], async () => {
    const existing = await db.spaceEntries.get(storageKey);
    const nextLocalRev =
      !entry.isSample && markDirty
        ? Math.max(existing?.localRev ?? 0, entry.localRev ?? 0) + 1
        : entry.localRev ?? existing?.localRev ?? 0;
    const baseVersion = entry.serverVersion ?? existing?.serverVersion ?? 0;
    const now = Date.now();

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
      updatedAt: entry.updatedAt || now,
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
        createdAt: now,
      });
    }

    // F2 AC16: If user rebound an edited entry to a different branch or homemade, mark previously linked wishes as entry_removed
    if (
      existing &&
      !toStore.isSample &&
      (toStore.isHomemade ||
        (existing.poiId && toStore.poiId && existing.poiId !== toStore.poiId))
    ) {
      const linkedWishes = await db.spaceWishes
        .where('spaceId')
        .equals(spaceId)
        .filter(
          (w) =>
            !w.deletedAt &&
            !w.trashedAt &&
            w.linkedEntryId === toStore.id &&
            w.linkStatus !== 'entry_removed'
        )
        .toArray();
      for (const w of linkedWishes) {
        const wRev = (w.localRev ?? 0) + 1;
        await db.spaceWishes.put({
          ...w,
          linkStatus: 'entry_removed',
          localRev: wRev,
          updatedAt: now,
          dirty: !w.isSample,
        });
        if (!w.isSample && isUserSpace(spaceId)) {
          await db.syncOps.put({
            opId: makeOpId(),
            spaceId,
            entityType: 'wish',
            entityId: w.id,
            action: 'upsert',
            baseVersion: w.serverVersion ?? 0,
            localRev: wRev,
            createdAt: now,
          });
        }
      }
    }

    // F2 AC16: Atomic wish check-in linking inside the same IndexedDB transaction (idempotent!)
    if (options?.linkWishId && !toStore.isSample) {
      const wishKey = makeStorageKey(spaceId, options.linkWishId);
      const targetWish = await db.spaceWishes.get(wishKey);
      if (targetWish && !targetWish.deletedAt && !targetWish.trashedAt) {
        const alreadyLinkedSame =
          targetWish.visited &&
          targetWish.completionType === 'checkin' &&
          targetWish.linkedEntryId === toStore.id &&
          targetWish.linkStatus === 'linked' &&
          targetWish.actualNoodleName === toStore.noodleName;

        if (!alreadyLinkedSame) {
          const wRev = (targetWish.localRev ?? 0) + 1;
          await db.spaceWishes.put({
            ...targetWish,
            visited: true,
            completionType: 'checkin',
            linkStatus: 'linked',
            linkedEntryId: toStore.id,
            actualNoodleName: toStore.noodleName,
            localRev: wRev,
            updatedAt: now,
            dirty: !targetWish.isSample && markDirty,
          });
          if (!targetWish.isSample && markDirty && isUserSpace(spaceId)) {
            const existingWishOps = await db.syncOps
              .where('spaceId')
              .equals(spaceId)
              .filter(
                (o) =>
                  o.entityType === 'wish' &&
                  o.entityId === targetWish.id &&
                  o.action === 'upsert'
              )
              .toArray();
            if (existingWishOps.length > 0) {
              await db.syncOps.bulkDelete(existingWishOps.map((o) => o.opId));
            }
            await db.syncOps.put({
              opId: makeOpId(),
              spaceId,
              entityType: 'wish',
              entityId: targetWish.id,
              action: 'upsert',
              baseVersion: targetWish.serverVersion ?? 0,
              localRev: wRev,
              createdAt: now,
            });
          }
        }
      }
    }

    return toStore;
  });
}

export async function trashEntry(
  id: string,
  spaceId = activeSpaceId
): Promise<{ trashed: boolean; entry?: NoodleEntry }> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction(
    'rw',
    [db.spaceEntries, db.spaceWishes, db.syncOps, db.contributions],
    async () => {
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

      // F2 AC16: Keep wish completion history intact, marking linked entry as removed
      const linkedWishes = await db.spaceWishes
        .where('spaceId')
        .equals(spaceId)
        .filter(
          (w) =>
            !w.deletedAt &&
            !w.trashedAt &&
            w.linkedEntryId === id &&
            w.linkStatus !== 'entry_removed'
        )
        .toArray();
      for (const w of linkedWishes) {
        const wRev = (w.localRev ?? 0) + 1;
        await db.spaceWishes.put({
          ...w,
          linkStatus: 'entry_removed',
          localRev: wRev,
          updatedAt: now,
          dirty: !w.isSample,
        });
        if (!w.isSample && isUserSpace(spaceId)) {
          await db.syncOps.put({
            opId: makeOpId(),
            spaceId,
            entityType: 'wish',
            entityId: w.id,
            action: 'upsert',
            baseVersion: w.serverVersion ?? 0,
            localRev: wRev,
            createdAt: now,
          });
        }
      }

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
    }
  );
}

export async function restoreEntry(
  id: string,
  spaceId = activeSpaceId
): Promise<NoodleEntry | null> {
  const storageKey = makeStorageKey(spaceId, id);
  return db.transaction('rw', [db.spaceEntries, db.spaceWishes, db.syncOps], async () => {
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

    // F2 AC16: Auto-relink wish ONLY if it wasn't manually reverted or relinked to another entry
    const removableWishes = await db.spaceWishes
      .where('spaceId')
      .equals(spaceId)
      .filter(
        (w) =>
          !w.deletedAt &&
          !w.trashedAt &&
          w.visited &&
          w.completionType === 'checkin' &&
          w.linkedEntryId === id &&
          w.linkStatus === 'entry_removed'
      )
      .toArray();
    for (const w of removableWishes) {
      const wRev = (w.localRev ?? 0) + 1;
      await db.spaceWishes.put({
        ...w,
        linkStatus: 'linked',
        localRev: wRev,
        updatedAt: now,
        dirty: !w.isSample,
      });
      if (!w.isSample && isUserSpace(spaceId)) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'wish',
          entityId: w.id,
          action: 'upsert',
          baseVersion: w.serverVersion ?? 0,
          localRev: wRev,
          createdAt: now,
        });
      }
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
  await db.transaction(
    'rw',
    [db.spaceEntries, db.spaceWishes, db.syncOps, db.contributions, db.conflicts],
    async () => {
      const existing = await db.spaceEntries.get(storageKey);
      const now = Date.now();

      // F2 AC16: Keep wish completion history intact with linkStatus='entry_removed'
      const linkedWishes = await db.spaceWishes
        .where('spaceId')
        .equals(spaceId)
        .filter(
          (w) =>
            !w.deletedAt &&
            !w.trashedAt &&
            w.linkedEntryId === id &&
            w.linkStatus !== 'entry_removed'
        )
        .toArray();
      for (const w of linkedWishes) {
        const wRev = (w.localRev ?? 0) + 1;
        await db.spaceWishes.put({
          ...w,
          linkStatus: 'entry_removed',
          localRev: wRev,
          updatedAt: now,
          dirty: !w.isSample,
        });
        if (!w.isSample && isUserSpace(spaceId)) {
          await db.syncOps.put({
            opId: makeOpId(),
            spaceId,
            entityType: 'wish',
            entityId: w.id,
            action: 'upsert',
            baseVersion: w.serverVersion ?? 0,
            localRev: wRev,
            createdAt: now,
          });
        }
      }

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
        nextOrderReminder: undefined,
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
    }
  );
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
      completionType:
        item.completionType ??
        (item.visited ? (item.linkedEntryId ? 'checkin' : 'manual') : 'pending'),
      linkStatus: item.linkStatus ?? (item.linkedEntryId ? 'linked' : 'none'),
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

// --- v3.5 F2 Wish Lifecycle Actions (AC16) ---
export async function unlinkWishFromEntry(
  wishId: string,
  spaceId = activeSpaceId
): Promise<WishItem | null> {
  const existing = await db.spaceWishes.get(makeStorageKey(spaceId, wishId));
  if (!existing || existing.deletedAt || existing.trashedAt) return null;
  return saveWish(
    {
      ...existing,
      visited: false,
      completionType: 'pending',
      linkStatus: 'none',
      linkedEntryId: undefined,
      actualNoodleName: undefined,
      updatedAt: Date.now(),
    },
    { markDirty: true, spaceId }
  );
}

export async function toggleWishManualComplete(
  wishId: string,
  spaceId = activeSpaceId
): Promise<WishItem | null> {
  const existing = await db.spaceWishes.get(makeStorageKey(spaceId, wishId));
  if (!existing || existing.deletedAt || existing.trashedAt) return null;
  const becomingVisited = !existing.visited;
  return saveWish(
    {
      ...existing,
      visited: becomingVisited,
      completionType: becomingVisited ? 'manual' : 'pending',
      linkStatus: 'none',
      linkedEntryId: undefined,
      actualNoodleName: becomingVisited ? existing.actualNoodleName : undefined,
      updatedAt: Date.now(),
    },
    { markDirty: true, spaceId }
  );
}

export async function relinkWishToEntry(
  wishId: string,
  entry: NoodleEntry,
  spaceId = activeSpaceId
): Promise<WishItem | null> {
  const existing = await db.spaceWishes.get(makeStorageKey(spaceId, wishId));
  if (!existing || existing.deletedAt || existing.trashedAt) return null;
  return saveWish(
    {
      ...existing,
      visited: true,
      completionType: 'checkin',
      linkStatus: 'linked',
      linkedEntryId: entry.id,
      actualNoodleName: entry.noodleName,
      updatedAt: Date.now(),
    },
    { markDirty: true, spaceId }
  );
}

// --- v3.5 F3 Shop Preferences (Dish Alias Merge/Undo & Reminder Dismissal) ---
export async function getSpaceShopPrefs(spaceId = activeSpaceId): Promise<ShopPrefRecord[]> {
  return db.shopPrefs.where('spaceId').equals(spaceId).toArray();
}

export async function mergeShopDishAlias(
  shopKey: string,
  aliasDishName: string,
  canonicalDishName: string,
  spaceId = activeSpaceId
): Promise<ShopPrefRecord> {
  const source = aliasDishName.trim();
  const target = canonicalDishName.trim();
  const storageKey = makeStorageKey(spaceId, shopKey);
  return db.transaction('rw', [db.shopPrefs], async () => {
    const existing = await db.shopPrefs.get(storageKey);
    const nextAliases: Record<string, string> = { ...(existing?.dishAliases ?? {}) };
    if (source && target && source !== target) {
      // Flatten any prior aliases pointing at source -> target
      for (const [k, v] of Object.entries(nextAliases)) {
        if (v === source) nextAliases[k] = target;
      }
      nextAliases[source] = target;
      delete nextAliases[target];
    }
    const updated: ShopPrefRecord = {
      storageKey,
      spaceId,
      shopKey,
      dishAliases: nextAliases,
      dismissedReminderEntryIds: existing?.dismissedReminderEntryIds ?? [],
      updatedAt: Date.now(),
    };
    await db.shopPrefs.put(updated);
    return updated;
  });
}

export async function undoShopDishAlias(
  shopKey: string,
  aliasDishName: string,
  spaceId = activeSpaceId
): Promise<ShopPrefRecord | null> {
  const storageKey = makeStorageKey(spaceId, shopKey);
  return db.transaction('rw', [db.shopPrefs], async () => {
    const existing = await db.shopPrefs.get(storageKey);
    if (!existing) return null;
    const nextAliases = { ...existing.dishAliases };
    delete nextAliases[aliasDishName];
    const updated: ShopPrefRecord = {
      ...existing,
      dishAliases: nextAliases,
      updatedAt: Date.now(),
    };
    await db.shopPrefs.put(updated);
    return updated;
  });
}

export async function dismissShopReminder(
  shopKey: string,
  entryId: string,
  spaceId = activeSpaceId
): Promise<ShopPrefRecord> {
  const storageKey = makeStorageKey(spaceId, shopKey);
  return db.transaction('rw', [db.shopPrefs], async () => {
    const existing = await db.shopPrefs.get(storageKey);
    const dismissed = new Set(existing?.dismissedReminderEntryIds ?? []);
    dismissed.add(entryId);
    const updated: ShopPrefRecord = {
      storageKey,
      spaceId,
      shopKey,
      dishAliases: existing?.dishAliases ?? {},
      dismissedReminderEntryIds: Array.from(dismissed),
      updatedAt: Date.now(),
    };
    await db.shopPrefs.put(updated);
    return updated;
  });
}

// --- v3.5 F1 Location Backfill + Undo & Branch Split ---
export interface LocationBindUndoSnapshot {
  spaceId: string;
  entries: Array<{
    id: string;
    poiId?: string;
    shopAddress?: string;
    shopCity?: string;
    shopLat?: number;
    shopLng?: number;
    customShopKey?: string;
  }>;
  wishes: Array<{
    id: string;
    poiId?: string;
    address?: string;
    city?: string;
    lat?: number;
    lng?: number;
  }>;
}

export async function batchBindLocation(input: {
  entryIds: string[];
  wishIds: string[];
  poiId?: string;
  address?: string;
  city?: string;
  lat: number;
  lng: number;
  spaceId?: string;
}): Promise<LocationBindUndoSnapshot> {
  const spaceId = input.spaceId ?? activeSpaceId;
  const now = Date.now();
  const snapshot: LocationBindUndoSnapshot = { spaceId, entries: [], wishes: [] };

  await db.transaction('rw', [db.spaceEntries, db.spaceWishes, db.syncOps], async () => {
    for (const id of input.entryIds) {
      const key = makeStorageKey(spaceId, id);
      const existing = await db.spaceEntries.get(key);
      if (!existing || existing.deletedAt || existing.trashedAt || existing.isHomemade) continue;
      snapshot.entries.push({
        id,
        poiId: existing.poiId,
        shopAddress: existing.shopAddress,
        shopCity: existing.shopCity,
        shopLat: existing.shopLat,
        shopLng: existing.shopLng,
        customShopKey: existing.customShopKey,
      });
      const nextRev = (existing.localRev ?? 0) + 1;
      await db.spaceEntries.put({
        ...existing,
        poiId: input.poiId ?? existing.poiId,
        shopAddress: input.address ?? existing.shopAddress,
        shopCity: input.city ?? existing.shopCity,
        shopLat: input.lat,
        shopLng: input.lng,
        customShopKey: undefined,
        localRev: nextRev,
        updatedAt: now,
        dirty: !existing.isSample,
      });
      if (!existing.isSample && isUserSpace(spaceId)) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'entry',
          entityId: id,
          action: 'upsert',
          baseVersion: existing.serverVersion ?? 0,
          localRev: nextRev,
          createdAt: now,
        });
      }
    }

    for (const id of input.wishIds) {
      const key = makeStorageKey(spaceId, id);
      const existing = await db.spaceWishes.get(key);
      if (!existing || existing.deletedAt || existing.trashedAt) continue;
      snapshot.wishes.push({
        id,
        poiId: existing.poiId,
        address: existing.address,
        city: existing.city,
        lat: existing.lat,
        lng: existing.lng,
      });
      const nextRev = (existing.localRev ?? 0) + 1;
      await db.spaceWishes.put({
        ...existing,
        poiId: input.poiId ?? existing.poiId,
        address: input.address ?? existing.address,
        city: input.city ?? existing.city,
        lat: input.lat,
        lng: input.lng,
        localRev: nextRev,
        updatedAt: now,
        dirty: !existing.isSample,
      });
      if (!existing.isSample && isUserSpace(spaceId)) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'wish',
          entityId: id,
          action: 'upsert',
          baseVersion: existing.serverVersion ?? 0,
          localRev: nextRev,
          createdAt: now,
        });
      }
    }
  });

  return snapshot;
}

export async function undoLocationBind(snapshot: LocationBindUndoSnapshot): Promise<void> {
  const { spaceId } = snapshot;
  const now = Date.now();
  await db.transaction('rw', [db.spaceEntries, db.spaceWishes, db.syncOps], async () => {
    for (const prev of snapshot.entries) {
      const key = makeStorageKey(spaceId, prev.id);
      const cur = await db.spaceEntries.get(key);
      if (!cur || cur.deletedAt) continue;
      const nextRev = (cur.localRev ?? 0) + 1;
      await db.spaceEntries.put({
        ...cur,
        poiId: prev.poiId,
        shopAddress: prev.shopAddress,
        shopCity: prev.shopCity,
        shopLat: prev.shopLat,
        shopLng: prev.shopLng,
        customShopKey: prev.customShopKey,
        localRev: nextRev,
        updatedAt: now,
        dirty: !cur.isSample,
      });
      if (!cur.isSample && isUserSpace(spaceId)) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'entry',
          entityId: prev.id,
          action: 'upsert',
          baseVersion: cur.serverVersion ?? 0,
          localRev: nextRev,
          createdAt: now,
        });
      }
    }

    for (const prev of snapshot.wishes) {
      const key = makeStorageKey(spaceId, prev.id);
      const cur = await db.spaceWishes.get(key);
      if (!cur || cur.deletedAt) continue;
      const nextRev = (cur.localRev ?? 0) + 1;
      await db.spaceWishes.put({
        ...cur,
        poiId: prev.poiId,
        address: prev.address,
        city: prev.city,
        lat: prev.lat,
        lng: prev.lng,
        localRev: nextRev,
        updatedAt: now,
        dirty: !cur.isSample,
      });
      if (!cur.isSample && isUserSpace(spaceId)) {
        await db.syncOps.put({
          opId: makeOpId(),
          spaceId,
          entityType: 'wish',
          entityId: prev.id,
          action: 'upsert',
          baseVersion: cur.serverVersion ?? 0,
          localRev: nextRev,
          createdAt: now,
        });
      }
    }
  });
}

export async function splitEntryFromShop(
  entryId: string,
  spaceId = activeSpaceId
): Promise<NoodleEntry | null> {
  const existing = await db.spaceEntries.get(makeStorageKey(spaceId, entryId));
  if (!existing || existing.deletedAt || existing.trashedAt || existing.isHomemade) return null;
  return saveEntry(
    {
      ...existing,
      poiId: undefined,
      shopLat: undefined,
      shopLng: undefined,
      customShopKey: `split:${entryId}`,
      updatedAt: Date.now(),
    },
    { markDirty: true, spaceId }
  );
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
  const [entries, wishes, ops, conflictCount, draft, multiDraftCount] = await Promise.all([
    db.spaceEntries.where('spaceId').equals(spaceId).toArray(),
    db.spaceWishes.where('spaceId').equals(spaceId).toArray(),
    db.syncOps.where('spaceId').equals(spaceId).toArray(),
    db.conflicts.where('spaceId').equals(spaceId).count(),
    db.drafts.get(spaceId),
    db.entryDrafts.where('spaceId').equals(spaceId).count(),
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
    hasDraft: Boolean(draft?.draft) || multiDraftCount > 0,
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
      db.entryDrafts,
      db.stagingBatches,
      db.shopPrefs,
      db.meta,
    ],
    async () => {
      const [eKeys, wKeys, cKeys, oKeys, cfKeys, edKeys, stKeys, spKeys] = await Promise.all([
        db.spaceEntries.where('spaceId').equals(spaceId).primaryKeys(),
        db.spaceWishes.where('spaceId').equals(spaceId).primaryKeys(),
        db.contributions.where('spaceId').equals(spaceId).primaryKeys(),
        db.syncOps.where('spaceId').equals(spaceId).primaryKeys(),
        db.conflicts.where('spaceId').equals(spaceId).primaryKeys(),
        db.entryDrafts.where('spaceId').equals(spaceId).primaryKeys(),
        db.stagingBatches.where('spaceId').equals(spaceId).primaryKeys(),
        db.shopPrefs.where('spaceId').equals(spaceId).primaryKeys(),
      ]);
      await Promise.all([
        db.spaceEntries.bulkDelete(eKeys),
        db.spaceWishes.bulkDelete(wKeys),
        db.contributions.bulkDelete(cKeys),
        db.syncOps.bulkDelete(oKeys),
        db.conflicts.bulkDelete(cfKeys),
        db.entryDrafts.bulkDelete(edKeys),
        db.stagingBatches.bulkDelete(stKeys),
        db.shopPrefs.bulkDelete(spKeys),
        db.drafts.delete(spaceId),
        db.meta.delete(`syncCursor::${spaceId}`),
        db.meta.delete(`reportPrefs::${spaceId}`),
        db.meta.delete(`dismissedRecapMonths::${spaceId}`),
        db.meta.delete(`tastePrefs::${spaceId}`),
        db.meta.delete(`passportPrefs::${spaceId}`),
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
  const [guestEntries, guestWishes, targetEntries, targetWishes, guestDraft, guestMultiDraftCount] =
    await Promise.all([
      db.spaceEntries.where('spaceId').equals(guestSpace).toArray(),
      db.spaceWishes.where('spaceId').equals(guestSpace).toArray(),
      db.spaceEntries.where('spaceId').equals(targetSpaceId).toArray(),
      db.spaceWishes.where('spaceId').equals(targetSpaceId).toArray(),
      db.drafts.get(guestSpace),
      db.entryDrafts.where('spaceId').equals(guestSpace).count(),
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
    hasDraft: Boolean(guestDraft?.draft) || guestMultiDraftCount > 0,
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
    [db.spaceEntries, db.spaceWishes, db.syncOps, db.drafts, db.entryDrafts],
    async () => {
      const [guestEntries, guestWishes, targetEntries, targetWishes, guestDraft, guestMultiDrafts] =
        await Promise.all([
          db.spaceEntries.where('spaceId').equals(guestSpace).toArray(),
          db.spaceWishes.where('spaceId').equals(guestSpace).toArray(),
          db.spaceEntries.where('spaceId').equals(targetSpaceId).toArray(),
          db.spaceWishes.where('spaceId').equals(targetSpaceId).toArray(),
          db.drafts.get(guestSpace),
          db.entryDrafts.where('spaceId').equals(guestSpace).toArray(),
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
      if (selection.includeDraft && guestMultiDrafts.length > 0) {
        for (const rec of guestMultiDrafts) {
          await db.entryDrafts.put({
            ...rec,
            storageKey: makeStorageKey(targetSpaceId, rec.sourceKey),
            spaceId: targetSpaceId,
            updatedAt: now,
          });
        }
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

// --- v3.6 F4 Multi-source keyed drafts (AC19) ---
export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; inner?: { name?: string; message?: string } };
  const names = [e.name, e.inner?.name].filter(Boolean) as string[];
  if (
    names.some(
      (n) =>
        n === 'QuotaExceededError' ||
        n === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        n === 'QuotaExceeded'
    )
  ) {
    return true;
  }
  const msg = `${e.message || ''} ${e.inner?.message || ''}`.toLowerCase();
  return msg.includes('quota') && (msg.includes('exceed') || msg.includes('full'));
}

export async function saveEntryDraft(
  sourceKey: string,
  payload: {
    draft: Partial<NoodleEntry>;
    userTouchedFields?: string[];
    selectedWishId?: string;
    sourceLabel?: string;
    photoDates?: Array<{ date: string; time?: string } | null>;
  },
  spaceId = activeSpaceId
): Promise<{ saved: boolean; quotaExceeded?: boolean; record?: EntryDraftRecord }> {
  const normalizedKey = (sourceKey || 'manual').trim() || 'manual';
  const storageKey = makeStorageKey(spaceId, normalizedKey);
  const existing = await db.entryDrafts.get(storageKey).catch(() => undefined);
  const record: EntryDraftRecord = {
    storageKey,
    draftId: existing?.draftId || `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    spaceId,
    sourceKey: normalizedKey,
    sourceLabel: payload.sourceLabel ?? existing?.sourceLabel,
    draft: payload.draft,
    userTouchedFields: Array.from(new Set(payload.userTouchedFields ?? [])),
    selectedWishId: payload.selectedWishId,
    photoDates: payload.photoDates,
    updatedAt: Date.now(),
  };

  try {
    await db.entryDrafts.put(record);
    return { saved: true, record };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return { saved: false, quotaExceeded: true };
    }
    throw err;
  }
}

export async function loadEntryDraft(
  sourceKey: string,
  spaceId = activeSpaceId
): Promise<EntryDraftRecord | null> {
  const normalizedKey = (sourceKey || 'manual').trim() || 'manual';
  const storageKey = makeStorageKey(spaceId, normalizedKey);
  const rec = await db.entryDrafts.get(storageKey);
  return rec ?? null;
}

export async function deleteEntryDraft(
  sourceKey: string,
  spaceId = activeSpaceId
): Promise<void> {
  const normalizedKey = (sourceKey || 'manual').trim() || 'manual';
  const storageKey = makeStorageKey(spaceId, normalizedKey);
  await db.entryDrafts.delete(storageKey);
  if (normalizedKey === 'manual') {
    await db.drafts.delete(spaceId).catch(() => undefined);
  }
}

export async function listSpaceEntryDrafts(
  spaceId = activeSpaceId
): Promise<EntryDraftRecord[]> {
  const list = await db.entryDrafts.where('spaceId').equals(spaceId).toArray();
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

// --- v3.7 F5 Space-scoped time report preferences & dismissed recap months (R2 isolated) ---
export async function getSpaceReportPrefs(spaceId = activeSpaceId): Promise<ReportPrefsMap> {
  const rec = await db.meta.get(`reportPrefs::${spaceId}`);
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return {};
  }
  return rec.value as ReportPrefsMap;
}

export async function saveReportPeriodPref(
  periodKey: string,
  patch: Partial<Omit<ReportPeriodPref, 'updatedAt'>>,
  spaceId = activeSpaceId
): Promise<ReportPrefsMap> {
  const current = await getSpaceReportPrefs(spaceId);
  const prev = current[periodKey] ?? { updatedAt: 0 };
  const next: ReportPrefsMap = {
    ...current,
    [periodKey]: {
      ...prev,
      ...patch,
      updatedAt: Date.now(),
    },
  };
  await db.meta.put({ key: `reportPrefs::${spaceId}`, value: next });
  return next;
}

export async function getDismissedRecapMonths(spaceId = activeSpaceId): Promise<string[]> {
  const rec = await db.meta.get(`dismissedRecapMonths::${spaceId}`);
  if (!Array.isArray(rec?.value)) return [];
  return rec.value.filter((item): item is string => typeof item === 'string');
}

export async function dismissRecapMonth(
  yearMonth: string,
  spaceId = activeSpaceId
): Promise<string[]> {
  const current = await getDismissedRecapMonths(spaceId);
  if (current.includes(yearMonth)) return current;
  const next = [...current, yearMonth].slice(-36);
  await db.meta.put({ key: `dismissedRecapMonths::${spaceId}`, value: next });
  return next;
}

// --- v4.0 F6/F8 Space-scoped Taste Preferences & Passport Celebration State (R2 isolated) ---
export const DEFAULT_USER_TASTE_PREFS: UserTastePreferences = {
  noSpicy: false,
  avoidIngredients: [],
  excludedShops: [],
  maxBudget: undefined,
  maxBudgetHard: false,
  maxWalkMin: undefined,
  maxWalkMinHard: false,
  noodleFirmness: 'any',
  noodleFirmnessHard: false,
  brothStyle: 'any',
  brothStyleHard: false,
  exploreMode: 'any',
  exploreModeHard: false,
  personalizationEnabled: true,
  showPersonaTitle: true,
  customPersonaTitle: undefined,
  dismissedInsightIds: [],
  ruleVersion: 1,
  updatedAt: 0,
};

export async function getSpaceTastePrefs(
  spaceId = activeSpaceId
): Promise<UserTastePreferences> {
  const rec = await db.meta.get(`tastePrefs::${spaceId}`);
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return { ...DEFAULT_USER_TASTE_PREFS };
  }
  return {
    ...DEFAULT_USER_TASTE_PREFS,
    ...(rec.value as Partial<UserTastePreferences>),
  };
}

export async function saveSpaceTastePrefs(
  patch: Partial<UserTastePreferences>,
  spaceId = activeSpaceId
): Promise<UserTastePreferences> {
  const current = await getSpaceTastePrefs(spaceId);
  const next: UserTastePreferences = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  await db.meta.put({ key: `tastePrefs::${spaceId}`, value: next });
  return next;
}

export async function getSpacePassportPrefs(spaceId = activeSpaceId): Promise<PassportPrefs> {
  const rec = await db.meta.get(`passportPrefs::${spaceId}`);
  if (!rec || typeof rec.value !== 'object' || rec.value === null) {
    return { celebratedStampIds: [], updatedAt: 0 };
  }
  const val = rec.value as Partial<PassportPrefs>;
  return {
    celebratedStampIds: Array.isArray(val.celebratedStampIds)
      ? val.celebratedStampIds.filter((x): x is string => typeof x === 'string')
      : [],
    updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : 0,
  };
}

export async function markPassportStampsCelebrated(
  stampIds: string[],
  spaceId = activeSpaceId
): Promise<PassportPrefs> {
  const current = await getSpacePassportPrefs(spaceId);
  const merged = Array.from(new Set([...current.celebratedStampIds, ...stampIds]));
  const next: PassportPrefs = {
    celebratedStampIds: merged,
    updatedAt: Date.now(),
  };
  await db.meta.put({ key: `passportPrefs::${spaceId}`, value: next });
  return next;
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
