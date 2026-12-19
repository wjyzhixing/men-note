import {
  countPendingSyncItems,
  countSpaceConflicts,
  db,
  getActiveSpaceId,
  getAllEntriesRaw,
  getAllWishesRaw,
  getSessionGen,
  getSpaceSyncOps,
  getUserSpaceId,
  loadCloudSession,
  loadSpaceSyncCursor,
  makeStorageKey,
  purgeExpiredLocalTrash,
  replaceSpaceContributions,
  saveCloudSession,
  saveSpaceSyncCursor,
} from '../db/database';
import type {
  CloudSession,
  NoodleEntry,
  SyncConflictItem,
  SyncV2Op,
  WishItem,
} from '../types/noodle';
import { ApiError, apiSyncV2, apiUploadDataUrl } from './api';

export interface SyncResult {
  outcome:
    | 'synced'
    | 'pending'
    | 'conflict'
    | 'offline'
    | 'not-logged-in'
    | 'auth-expired'
    | 'stale-aborted'
    | 'error';
  pushedOps?: number;
  pulledEntries?: number;
  conflictCount?: number;
  pendingCount?: number;
  legacyPendingCount?: number;
  storageBackend?: 'r2' | 'd1' | 'disk';
  session?: CloudSession | null;
  errorMessage?: string;
}

let activeSyncPromise: Promise<SyncResult> | null = null;
let activeSyncController: AbortController | null = null;

export function abortActiveSync(): void {
  if (activeSyncController) {
    try {
      activeSyncController.abort();
    } catch {
      // ignore
    }
    activeSyncController = null;
  }
}

function isUploadableInlinePhoto(url: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(url);
}

/**
 * AC07: Upload inline base64 photos WITHOUT overwriting concurrent user text edits.
 * For each photo uploaded, we open a fresh Dexie rw transaction, re-read the LATEST entry,
 * and replace ONLY the matching dataUrl string in `latest.photos`.
 */
async function uploadPendingPhotosSafely(
  token: string,
  spaceId: string,
  expectedGen: number,
  entryId: string
): Promise<NoodleEntry | null> {
  const storageKey = makeStorageKey(spaceId, entryId);
  const initial = await db.spaceEntries.get(storageKey);
  if (!initial || initial.deletedAt) return initial ?? null;

  const hasInlinePhotos = initial.photos.some(isUploadableInlinePhoto);
  const hasInlineCoverArt = Boolean(initial.coverArt && isUploadableInlinePhoto(initial.coverArt));
  if (!hasInlinePhotos && !hasInlineCoverArt) {
    return initial;
  }

  const inlinePhotos = initial.photos.filter(isUploadableInlinePhoto);
  for (const dataUrl of inlinePhotos) {
    if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
      return null;
    }
    const uploaded = await apiUploadDataUrl(token, dataUrl);
    if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
      return null;
    }

    await db.transaction('rw', [db.spaceEntries], async () => {
      const latest = await db.spaceEntries.get(storageKey);
      if (!latest || latest.deletedAt) return;
      const idx = latest.photos.indexOf(dataUrl);
      if (idx === -1) return;
      const nextPhotos = [...latest.photos];
      nextPhotos[idx] = uploaded.url;
      await db.spaceEntries.put({
        ...latest,
        photos: nextPhotos,
        // Keep coverArtSource aligned after the referenced photo moves to /api/uploads/:id
        coverArtSource: latest.coverArtSource === dataUrl ? uploaded.url : latest.coverArtSource,
      });
    });
  }

  // Upload private v4.1 illustrated cover separately (never enters photos[]!)
  const afterPhotos = await db.spaceEntries.get(storageKey);
  if (afterPhotos?.coverArt && isUploadableInlinePhoto(afterPhotos.coverArt)) {
    const coverDataUrl = afterPhotos.coverArt;
    if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
      return null;
    }
    const uploadedCover = await apiUploadDataUrl(token, coverDataUrl);
    if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
      return null;
    }
    await db.transaction('rw', [db.spaceEntries], async () => {
      const latest = await db.spaceEntries.get(storageKey);
      if (!latest || latest.deletedAt) return;
      if (latest.coverArt !== coverDataUrl) return;
      await db.spaceEntries.put({
        ...latest,
        coverArt: uploadedCover.url,
      });
    });
  }

  return (await db.spaceEntries.get(storageKey)) ?? null;
}

/**
 * Ensure any legacy dirty records without a syncOp get an op queued before pushing.
 */
async function ensureOpsForDirtyRecords(spaceId: string): Promise<void> {
  const [entries, wishes, existingOps] = await Promise.all([
    getAllEntriesRaw(spaceId),
    getAllWishesRaw(spaceId),
    getSpaceSyncOps(spaceId),
  ]);
  const hasEntryOp = new Set(
    existingOps.filter((o) => o.entityType === 'entry').map((o) => o.entityId)
  );
  const hasWishOp = new Set(
    existingOps.filter((o) => o.entityType === 'wish').map((o) => o.entityId)
  );
  const toAdd: SyncV2Op[] = [];
  const now = Date.now();

  for (const e of entries) {
    if (e.isSample || !e.dirty || hasEntryOp.has(e.id)) continue;
    toAdd.push({
      opId: crypto.randomUUID(),
      spaceId,
      entityType: 'entry',
      entityId: e.id,
      action: e.deletedAt ? 'purge' : e.trashedAt ? 'trash' : 'upsert',
      baseVersion: e.serverVersion ?? 0,
      localRev: e.localRev ?? 1,
      createdAt: now,
    });
  }
  for (const w of wishes) {
    if (w.isSample || !w.dirty || hasWishOp.has(w.id)) continue;
    toAdd.push({
      opId: crypto.randomUUID(),
      spaceId,
      entityType: 'wish',
      entityId: w.id,
      action: w.deletedAt ? 'purge' : w.trashedAt ? 'trash' : 'upsert',
      baseVersion: w.serverVersion ?? 0,
      localRev: w.localRev ?? 1,
      createdAt: now,
    });
  }
  if (toAdd.length > 0) {
    await db.syncOps.bulkPut(toAdd);
  }
}

async function performSyncV2(forceFull = false): Promise<SyncResult> {
  const session = await loadCloudSession();
  if (!session) {
    return { outcome: 'not-logged-in', session: null };
  }
  if (session.sessionLocked || !session.token) {
    return {
      outcome: 'auth-expired',
      session,
      errorMessage: '登录状态已过期，请重新登录以恢复云端同步（本机手账已安全锁定保留）',
    };
  }

  const spaceId = getUserSpaceId(session.user.id);
  const expectedGen = getSessionGen();
  if (getActiveSpaceId() !== spaceId) {
    return { outcome: 'stale-aborted', session };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pendingCount = await countPendingSyncItems(spaceId);
    return { outcome: 'offline', session, pendingCount };
  }

  const controller = new AbortController();
  activeSyncController = controller;

  try {
    await purgeExpiredLocalTrash(spaceId);
    await ensureOpsForDirtyRecords(spaceId);

    let cursor = forceFull ? 0 : await loadSpaceSyncCursor(spaceId);
    let totalPushed = 0;
    let totalPulledEntries = 0;
    let lastLegacyPendingCount = 0;
    let lastStorage: 'r2' | 'd1' | 'disk' = session.storageBackend ?? 'd1';
    let lastServerTime = session.lastSyncAt;
    let hasMore = true;
    let round = 0;

    while (hasMore && round < 10) {
      round += 1;
      if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
        return { outcome: 'stale-aborted', session };
      }

      // 1. Gather pending ops for first round (prioritizing revoke ops first - AC03)
      const pendingOps = round === 1 ? await getSpaceSyncOps(spaceId) : [];
      const sortedOps = [...pendingOps].sort(
        (a, b) => (a.action === 'revoke' ? 0 : 1) - (b.action === 'revoke' ? 0 : 1)
      );

      const preparedOps: SyncV2Op[] = [];
      for (const op of sortedOps) {
        if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
          return { outcome: 'stale-aborted', session };
        }
        if (op.entityType === 'contribution') {
          preparedOps.push({
            opId: op.opId,
            entityType: 'contribution',
            entityId: op.entityId,
            action: 'revoke',
            baseVersion: 0,
            localRev: op.localRev ?? 0,
          });
          continue;
        }
        if (op.entityType === 'entry') {
          if (op.action === 'upsert') {
            const latest = await uploadPendingPhotosSafely(
              session.token,
              spaceId,
              expectedGen,
              op.entityId
            );
            if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
              return { outcome: 'stale-aborted', session };
            }
            if (!latest || latest.isSample) {
              await db.syncOps.delete(op.opId);
              continue;
            }
            preparedOps.push({
              opId: op.opId,
              entityType: 'entry',
              entityId: latest.id,
              action: 'upsert',
              baseVersion: op.baseVersion ?? latest.serverVersion ?? 0,
              localRev: latest.localRev ?? op.localRev ?? 1,
              payload: latest,
            });
          } else {
            const latest = await db.spaceEntries.get(makeStorageKey(spaceId, op.entityId));
            preparedOps.push({
              opId: op.opId,
              entityType: 'entry',
              entityId: op.entityId,
              action: op.action,
              baseVersion: op.baseVersion ?? latest?.serverVersion ?? 0,
              localRev: latest?.localRev ?? op.localRev ?? 1,
              payload: op.payload,
            });
          }
          continue;
        }
        if (op.entityType === 'wish') {
          const latest = await db.spaceWishes.get(makeStorageKey(spaceId, op.entityId));
          if (op.action === 'upsert' && (!latest || latest.isSample)) {
            await db.syncOps.delete(op.opId);
            continue;
          }
          preparedOps.push({
            opId: op.opId,
            entityType: 'wish',
            entityId: op.entityId,
            action: op.action,
            baseVersion: op.baseVersion ?? latest?.serverVersion ?? 0,
            localRev: latest?.localRev ?? op.localRev ?? 1,
            payload: op.action === 'upsert' ? latest : op.payload,
          });
        }
      }

      // 2. Call POST /api/sync/v2
      const res = await apiSyncV2(
        session.token,
        { cursor, limit: 200, ops: preparedOps },
        controller.signal
      );

      // AC04: Discard response immediately if account switched while request was in flight
      if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
        return { outcome: 'stale-aborted', session };
      }

      lastStorage = res.storage;
      lastServerTime = res.serverTime;
      lastLegacyPendingCount = res.legacyPendingCount ?? 0;

      // 3. Apply acks, conflicts, and pulled server changes in one atomic Dexie transaction
      await db.transaction(
        'rw',
        [db.spaceEntries, db.spaceWishes, db.syncOps, db.conflicts],
        async () => {
          // 3a. Process ACKed ops (AC07: only clear dirty/op if localRev hasn't advanced!)
          for (const ack of res.applied) {
            totalPushed += 1;
            if (ack.entityType === 'contribution') {
              await db.syncOps.delete(ack.opId);
              continue;
            }
            if (ack.entityType === 'entry') {
              const key = makeStorageKey(spaceId, ack.entityId);
              const latest = await db.spaceEntries.get(key);
              const noConcurrentEdit = !latest || (latest.localRev ?? 0) === ack.localRev;

              if (noConcurrentEdit) {
                await db.syncOps.delete(ack.opId);
                if (latest) {
                  if (latest.deletedAt) {
                    await db.spaceEntries.delete(key);
                  } else {
                    await db.spaceEntries.put({
                      ...latest,
                      serverVersion: ack.serverVersion,
                      changeSeq: ack.changeSeq,
                      dirty: false,
                    });
                  }
                }
              } else if (latest) {
                // User edited again while sync was in flight: advance baseVersion & keep op pending!
                await db.spaceEntries.put({
                  ...latest,
                  serverVersion: ack.serverVersion,
                  changeSeq: ack.changeSeq,
                });
                const queuedOp = await db.syncOps.get(ack.opId);
                if (queuedOp) {
                  await db.syncOps.delete(ack.opId);
                  await db.syncOps.put({
                    ...queuedOp,
                    opId: crypto.randomUUID(),
                    baseVersion: ack.serverVersion,
                    localRev: latest.localRev ?? ack.localRev + 1,
                  });
                }
              }
              continue;
            }
            if (ack.entityType === 'wish') {
              const key = makeStorageKey(spaceId, ack.entityId);
              const latest = await db.spaceWishes.get(key);
              const noConcurrentEdit = !latest || (latest.localRev ?? 0) === ack.localRev;
              if (noConcurrentEdit) {
                await db.syncOps.delete(ack.opId);
                if (latest) {
                  if (latest.deletedAt) {
                    await db.spaceWishes.delete(key);
                  } else {
                    await db.spaceWishes.put({
                      ...latest,
                      serverVersion: ack.serverVersion,
                      changeSeq: ack.changeSeq,
                      dirty: false,
                    });
                  }
                }
              } else if (latest) {
                await db.spaceWishes.put({
                  ...latest,
                  serverVersion: ack.serverVersion,
                  changeSeq: ack.changeSeq,
                });
                const queuedOp = await db.syncOps.get(ack.opId);
                if (queuedOp) {
                  await db.syncOps.delete(ack.opId);
                  await db.syncOps.put({
                    ...queuedOp,
                    opId: crypto.randomUUID(),
                    baseVersion: ack.serverVersion,
                    localRev: latest.localRev ?? ack.localRev + 1,
                  });
                }
              }
            }
          }

          // 3b. Record conflicts without silently overwriting user edits (AC08)
          const conflictedKeys = new Set<string>();
          for (const cf of res.conflicts) {
            conflictedKeys.add(`${cf.entityType}:${cf.entityId}`);
            const storageKey = makeStorageKey(spaceId, cf.entityId);
            const localRec =
              cf.entityType === 'entry'
                ? await db.spaceEntries.get(storageKey)
                : await db.spaceWishes.get(storageKey);

            // Pause the failed op until user resolves conflict
            await db.syncOps.delete(cf.opId);

            if (localRec) {
              const conflictItem: SyncConflictItem = {
                id: `${spaceId}::${cf.entityType}::${cf.entityId}`,
                spaceId,
                opId: cf.opId,
                entityType: cf.entityType,
                entityId: cf.entityId,
                reason: cf.reason,
                serverVersion: cf.serverVersion,
                localSnapshot: localRec,
                serverSnapshot: cf.serverRecord,
                createdAt: Date.now(),
              };
              await db.conflicts.put(conflictItem);
            }
          }

          // 3c. Apply pulled server entries (skip items with pending local dirty edits or open conflicts)
          for (const remote of res.entries) {
            if (conflictedKeys.has(`entry:${remote.id}`)) continue;
            const key = makeStorageKey(spaceId, remote.id);
            const local = await db.spaceEntries.get(key);
            if (local?.dirty) continue;

            if (remote.deletedAt) {
              await db.spaceEntries.delete(key);
            } else {
              await db.spaceEntries.put({
                ...remote,
                spaceId,
                storageKey: key,
                isSample: false,
                legacyPublicPending: Boolean(
                  !remote.isHomemade && remote.isPublicReview && !remote.trashedAt
                ),
                isPublicReview: false,
                localRev: local?.localRev ?? 0,
                dirty: false,
              });
              totalPulledEntries += 1;
            }
          }

          // 3d. Apply pulled server wishes
          for (const remote of res.wishes) {
            if (conflictedKeys.has(`wish:${remote.id}`)) continue;
            const key = makeStorageKey(spaceId, remote.id);
            const local = await db.spaceWishes.get(key);
            if (local?.dirty) continue;

            if (remote.deletedAt) {
              await db.spaceWishes.delete(key);
            } else {
              await db.spaceWishes.put({
                ...remote,
                spaceId,
                storageKey: key,
                isSample: false,
                localRev: local?.localRev ?? 0,
                dirty: false,
              });
            }
          }
        }
      );

      // Update local public contributions mirror
      await replaceSpaceContributions(res.contributions ?? [], spaceId);

      // Advance monotonic cursor atomically after applying page
      cursor = Math.max(cursor, res.nextCursor);
      await saveSpaceSyncCursor(cursor, spaceId);
      hasMore = Boolean(res.hasMore);
    }

    if (getSessionGen() !== expectedGen || getActiveSpaceId() !== spaceId) {
      return { outcome: 'stale-aborted', session };
    }

    const updatedSession: CloudSession = {
      ...session,
      storageBackend: lastStorage,
      lastSyncAt: lastServerTime,
      syncCursor: cursor,
      sessionLocked: false,
    };
    await saveCloudSession(updatedSession);

    const [conflictCount, pendingCount] = await Promise.all([
      countSpaceConflicts(spaceId),
      countPendingSyncItems(spaceId),
    ]);

    const outcome =
      conflictCount > 0 ? 'conflict' : pendingCount > 0 ? 'pending' : 'synced';

    return {
      outcome,
      pushedOps: totalPushed,
      pulledEntries: totalPulledEntries,
      conflictCount,
      pendingCount,
      legacyPendingCount: lastLegacyPendingCount,
      storageBackend: lastStorage,
      session: updatedSession,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { outcome: 'stale-aborted', session };
    }
    if (err instanceof ApiError && err.status === 401) {
      // R2/R3: Lock session instead of wiping user's local workspace or leaking to guest!
      const lockedSession: CloudSession = {
        ...session,
        token: '',
        sessionLocked: true,
      };
      await saveCloudSession(lockedSession);
      return {
        outcome: 'auth-expired',
        session: lockedSession,
        errorMessage: '登录状态已过期，请重新登录以恢复云端同步（本机数据已安全锁定）',
      };
    }
    const pendingCount = await countPendingSyncItems(spaceId);
    return {
      outcome: 'error',
      session,
      pendingCount,
      errorMessage: err instanceof Error ? err.message : '云端同步失败，改动已安全保存在本机',
    };
  } finally {
    if (activeSyncController === controller) {
      activeSyncController = null;
    }
  }
}

export function runCloudSync(options?: { forceFull?: boolean }): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;
  activeSyncPromise = performSyncV2(Boolean(options?.forceFull)).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

// --- Conflict Resolution Helpers (R3 / AC08) ---
export async function resolveSyncConflict(
  conflict: SyncConflictItem,
  choice: 'keep-local' | 'take-cloud' | 'save-as-new'
): Promise<void> {
  const spaceId = conflict.spaceId;
  const key = makeStorageKey(spaceId, conflict.entityId);
  const now = Date.now();

  await db.transaction(
    'rw',
    [db.spaceEntries, db.spaceWishes, db.syncOps, db.conflicts],
    async () => {
      if (choice === 'take-cloud') {
        if (conflict.entityType === 'entry') {
          const remote = conflict.serverSnapshot as NoodleEntry;
          if (remote.deletedAt) {
            await db.spaceEntries.delete(key);
          } else {
            await db.spaceEntries.put({
              ...remote,
              spaceId,
              storageKey: key,
              isSample: false,
              isPublicReview: false,
              dirty: false,
            });
          }
        } else {
          const remote = conflict.serverSnapshot as WishItem;
          if (remote.deletedAt) {
            await db.spaceWishes.delete(key);
          } else {
            await db.spaceWishes.put({
              ...remote,
              spaceId,
              storageKey: key,
              isSample: false,
              dirty: false,
            });
          }
        }
      } else if (choice === 'keep-local') {
        if (conflict.reason === 'purged_on_server') {
          // Cannot overwrite permanently purged tombstone with same ID -> save as new ID cleanly
          const newId = crypto.randomUUID();
          const newKey = makeStorageKey(spaceId, newId);
          if (conflict.entityType === 'entry') {
            const local = conflict.localSnapshot as NoodleEntry;
            await db.spaceEntries.delete(key);
            await db.spaceEntries.put({
              ...local,
              id: newId,
              spaceId,
              storageKey: newKey,
              trashedAt: null,
              purgeAfter: null,
              deletedAt: null,
              serverVersion: 0,
              localRev: 1,
              dirty: true,
              updatedAt: now,
            });
            await db.syncOps.put({
              opId: crypto.randomUUID(),
              spaceId,
              entityType: 'entry',
              entityId: newId,
              action: 'upsert',
              baseVersion: 0,
              localRev: 1,
              createdAt: now,
            });
          } else {
            const local = conflict.localSnapshot as WishItem;
            await db.spaceWishes.delete(key);
            await db.spaceWishes.put({
              ...local,
              id: newId,
              spaceId,
              storageKey: newKey,
              trashedAt: null,
              purgeAfter: null,
              deletedAt: null,
              serverVersion: 0,
              localRev: 1,
              dirty: true,
              updatedAt: now,
            });
            await db.syncOps.put({
              opId: crypto.randomUUID(),
              spaceId,
              entityType: 'wish',
              entityId: newId,
              action: 'upsert',
              baseVersion: 0,
              localRev: 1,
              createdAt: now,
            });
          }
        } else if (conflict.entityType === 'entry') {
          const local = conflict.localSnapshot as NoodleEntry;
          const nextRev = (local.localRev ?? 0) + 1;
          await db.spaceEntries.put({
            ...local,
            spaceId,
            storageKey: key,
            trashedAt: null,
            purgeAfter: null,
            deletedAt: null,
            serverVersion: conflict.serverVersion,
            localRev: nextRev,
            dirty: true,
            updatedAt: now,
          });
          await db.syncOps.put({
            opId: crypto.randomUUID(),
            spaceId,
            entityType: 'entry',
            entityId: conflict.entityId,
            action: 'upsert',
            baseVersion: conflict.serverVersion,
            localRev: nextRev,
            createdAt: now,
          });
        } else {
          const local = conflict.localSnapshot as WishItem;
          const nextRev = (local.localRev ?? 0) + 1;
          await db.spaceWishes.put({
            ...local,
            spaceId,
            storageKey: key,
            trashedAt: null,
            purgeAfter: null,
            deletedAt: null,
            serverVersion: conflict.serverVersion,
            localRev: nextRev,
            dirty: true,
            updatedAt: now,
          });
          await db.syncOps.put({
            opId: crypto.randomUUID(),
            spaceId,
            entityType: 'wish',
            entityId: conflict.entityId,
            action: 'upsert',
            baseVersion: conflict.serverVersion,
            localRev: nextRev,
            createdAt: now,
          });
        }
      } else if (choice === 'save-as-new') {
        // Keep cloud version under original ID AND save local edit as a new private copy
        const newId = crypto.randomUUID();
        const newKey = makeStorageKey(spaceId, newId);
        if (conflict.entityType === 'entry') {
          const remote = conflict.serverSnapshot as NoodleEntry;
          const local = conflict.localSnapshot as NoodleEntry;
          if (remote.deletedAt) {
            await db.spaceEntries.delete(key);
          } else {
            await db.spaceEntries.put({
              ...remote,
              spaceId,
              storageKey: key,
              isSample: false,
              isPublicReview: false,
              dirty: false,
            });
          }
          await db.spaceEntries.put({
            ...local,
            id: newId,
            noodleName: `${local.noodleName}（本机副本）`,
            spaceId,
            storageKey: newKey,
            trashedAt: null,
            purgeAfter: null,
            deletedAt: null,
            isPublicReview: false,
            serverVersion: 0,
            localRev: 1,
            dirty: true,
            updatedAt: now,
          });
          await db.syncOps.put({
            opId: crypto.randomUUID(),
            spaceId,
            entityType: 'entry',
            entityId: newId,
            action: 'upsert',
            baseVersion: 0,
            localRev: 1,
            createdAt: now,
          });
        } else {
          const remote = conflict.serverSnapshot as WishItem;
          const local = conflict.localSnapshot as WishItem;
          if (remote.deletedAt) {
            await db.spaceWishes.delete(key);
          } else {
            await db.spaceWishes.put({
              ...remote,
              spaceId,
              storageKey: key,
              isSample: false,
              dirty: false,
            });
          }
          await db.spaceWishes.put({
            ...local,
            id: newId,
            spaceId,
            storageKey: newKey,
            trashedAt: null,
            purgeAfter: null,
            deletedAt: null,
            serverVersion: 0,
            localRev: 1,
            dirty: true,
            updatedAt: now,
          });
          await db.syncOps.put({
            opId: crypto.randomUUID(),
            spaceId,
            entityType: 'wish',
            entityId: newId,
            action: 'upsert',
            baseVersion: 0,
            localRev: 1,
            createdAt: now,
          });
        }
      }

      await db.conflicts.delete(conflict.id);
    }
  );
}
