import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  batchBindLocation,
  clearSpaceData,
  dismissShopReminder,
  getAllEntries,
  getAllWishes,
  getSpaceShopPrefs,
  mergeShopDishAlias,
  restoreEntry,
  saveEntry,
  saveWish,
  setActiveSpaceId,
  splitEntryFromShop,
  toggleWishManualComplete,
  trashEntry,
  undoLocationBind,
  undoShopDishAlias,
  unlinkWishFromEntry,
} from '../src/db/database';
import type { NoodleEntry, WishItem } from '../src/types/noodle';
import {
  initV34SchemaNode,
  processSyncV2Node,
  publishContributionNode,
} from '../server/src/v34';

const TEST_SPACE = 'http://test.local::user:u-v35';

function makeEntry(overrides: Partial<NoodleEntry> & { id: string }): NoodleEntry {
  const now = Date.now();
  return {
    noodleName: '柚子盐拉面',
    shopName: '木桥面馆 · 河西店',
    isHomemade: false,
    category: 'ramen',
    overallScore: 4.5,
    revisit: 'must',
    tags: [],
    eatenAt: '2026-01-10',
    note: '清爽好喝',
    photos: [],
    useFilmFilter: true,
    poiId: 'poi-hexi',
    shopAddress: '河西路 88 号',
    shopCity: '上海市',
    shopLat: 31.2304,
    shopLng: 121.4737,
    portionSize: '普通份',
    nextOrderReminder: '面选偏硬，加半颗糖心蛋',
    reminderScope: 'dish',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeWish(overrides: Partial<WishItem> & { id: string }): WishItem {
  const now = Date.now();
  return {
    shopName: '木桥面馆 · 河西店',
    recommendedNoodle: '柚子盐拉面',
    recommendReason: 'AI 推荐：步行可达且清汤解腻',
    memo: '周末午市去，记得加蛋',
    source: 'AI 选面推荐',
    poiId: 'poi-hexi',
    city: '上海市',
    address: '河西路 88 号',
    lat: 31.2304,
    lng: 121.4737,
    refCost: 28,
    refOpenTime: '11:00-21:30',
    infoUpdatedAt: now,
    visited: false,
    completionType: 'pending',
    linkStatus: 'none',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('v3.5 Dexie v5 Storage — Wish-Entry Atomic Linking, Trash/Restore, ShopPrefs & Backfill Undo', () => {
  beforeEach(async () => {
    setActiveSpaceId(TEST_SPACE, 'test', false);
    await clearSpaceData(TEST_SPACE);
  });

  it('AC16: atomically links wish on check-in, preserves original dish vs actual dish, unlinks without deleting entry, and handles trash/restore cleanly', async () => {
    const wish = await saveWish(makeWish({ id: 'w-ai-1' }), { spaceId: TEST_SPACE });
    expect(wish.completionType).toBe('pending');

    // User actually ate 酱油拉面 instead of 柚子盐拉面, and linked wish w-ai-1
    await saveEntry(
      makeEntry({ id: 'e-actual-1', noodleName: '酱油拉面' }),
      { spaceId: TEST_SPACE, linkWishId: 'w-ai-1' }
    );

    let wishes = await getAllWishes(TEST_SPACE);
    expect(wishes).toHaveLength(1);
    expect(wishes[0].visited).toBe(true);
    expect(wishes[0].completionType).toBe('checkin');
    expect(wishes[0].linkStatus).toBe('linked');
    expect(wishes[0].linkedEntryId).toBe('e-actual-1');
    expect(wishes[0].recommendedNoodle).toBe('柚子盐拉面'); // original intent preserved!
    expect(wishes[0].recommendReason).toBe('AI 推荐：步行可达且清汤解腻');
    expect(wishes[0].actualNoodleName).toBe('酱油拉面'); // actual dish preserved separately!

    // Trash entry -> wish keeps completion history with linkStatus='entry_removed'
    await trashEntry('e-actual-1', TEST_SPACE);
    wishes = await getAllWishes(TEST_SPACE);
    expect(wishes[0].visited).toBe(true);
    expect(wishes[0].completionType).toBe('checkin');
    expect(wishes[0].linkStatus).toBe('entry_removed');

    // Restore entry -> wish automatically restores linkStatus='linked' since user didn't modify it!
    await restoreEntry('e-actual-1', TEST_SPACE);
    wishes = await getAllWishes(TEST_SPACE);
    expect(wishes[0].linkStatus).toBe('linked');

    // Unlink wish -> returns wish to pending WITHOUT deleting the entry!
    await unlinkWishFromEntry('w-ai-1', TEST_SPACE);
    wishes = await getAllWishes(TEST_SPACE);
    const entries = await getAllEntries(TEST_SPACE);
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('e-actual-1');
    expect(wishes[0].visited).toBe(false);
    expect(wishes[0].completionType).toBe('pending');
    expect(wishes[0].linkStatus).toBe('none');
    expect(wishes[0].linkedEntryId).toBeUndefined();
  });

  it('AC16: manual check-off marks completionType=manual without creating a fake entry, and does not auto-relink if user reverted during trash', async () => {
    await saveWish(makeWish({ id: 'w-manual' }), { spaceId: TEST_SPACE });
    await toggleWishManualComplete('w-manual', TEST_SPACE);

    const wishes = await getAllWishes(TEST_SPACE);
    const entries = await getAllEntries(TEST_SPACE);
    expect(entries).toHaveLength(0);
    expect(wishes[0].visited).toBe(true);
    expect(wishes[0].completionType).toBe('manual');

    // Also verify: if entry is trashed, user reverts wish to pending, then restores entry -> wish stays pending!
    await saveWish(makeWish({ id: 'w-revert' }), { spaceId: TEST_SPACE });
    await saveEntry(makeEntry({ id: 'e-rev-1' }), { spaceId: TEST_SPACE, linkWishId: 'w-revert' });
    await trashEntry('e-rev-1', TEST_SPACE);
    await unlinkWishFromEntry('w-revert', TEST_SPACE);
    await restoreEntry('e-rev-1', TEST_SPACE);

    const wRevert = (await getAllWishes(TEST_SPACE)).find((w) => w.id === 'w-revert')!;
    expect(wRevert.visited).toBe(false);
    expect(wRevert.completionType).toBe('pending');
    expect(wRevert.linkStatus).toBe('none');
  });

  it('F1 & F3: supports dish alias merge/undo, reminder dismiss, location backfill undo, and branch split', async () => {
    await mergeShopDishAlias('poi:poi-hexi', '柚子盐（加蛋）', '柚子盐拉面', TEST_SPACE);
    await dismissShopReminder('poi:poi-hexi', 'e-1', TEST_SPACE);
    let prefs = await getSpaceShopPrefs(TEST_SPACE);
    expect(prefs).toHaveLength(1);
    expect(prefs[0].dishAliases['柚子盐（加蛋）']).toBe('柚子盐拉面');
    expect(prefs[0].dismissedReminderEntryIds).toContain('e-1');

    await undoShopDishAlias('poi:poi-hexi', '柚子盐（加蛋）', TEST_SPACE);
    prefs = await getSpaceShopPrefs(TEST_SPACE);
    expect(prefs[0].dishAliases['柚子盐（加蛋）']).toBeUndefined();

    // Location backfill binds ONLY selected entry, and undo restores cleanly
    await saveEntry(
      makeEntry({
        id: 'e-noloc',
        poiId: undefined,
        shopAddress: undefined,
        shopLat: undefined,
        shopLng: undefined,
      }),
      { spaceId: TEST_SPACE }
    );
    const snap = await batchBindLocation({
      entryIds: ['e-noloc'],
      wishIds: [],
      poiId: 'poi-bound-1',
      address: '安福路 10 号',
      city: '上海市',
      lat: 31.213,
      lng: 121.442,
      spaceId: TEST_SPACE,
    });

    let bound = (await getAllEntries(TEST_SPACE)).find((e) => e.id === 'e-noloc')!;
    expect(bound.poiId).toBe('poi-bound-1');
    expect(bound.shopLat).toBe(31.213);

    await undoLocationBind(snap);
    bound = (await getAllEntries(TEST_SPACE)).find((e) => e.id === 'e-noloc')!;
    expect(bound.poiId).toBeUndefined();
    expect(bound.shopLat).toBeUndefined();

    // Split wrongly merged entry into independent branch
    await saveEntry(makeEntry({ id: 'e-merged', poiId: 'poi-hexi' }), { spaceId: TEST_SPACE });
    const split = await splitEntryFromShop('e-merged', TEST_SPACE);
    expect(split?.poiId).toBeUndefined();
    expect(split?.customShopKey).toBe('split:e-merged');
  });
});

describe('v3.5 Node Sync v2 Parity & Private Reminder Isolation', () => {
  it('round-trips all v3.5 entry & wish fields via Sync v2 and NEVER leaks nextOrderReminder into public_contributions', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, nickname TEXT, created_at INTEGER);
      CREATE TABLE entries (
        id TEXT NOT NULL, user_id TEXT NOT NULL, noodle_name TEXT NOT NULL, shop_name TEXT NOT NULL,
        is_homemade INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL, overall_score REAL NOT NULL,
        sub_scores_json TEXT, revisit TEXT NOT NULL, stamp TEXT, tags_json TEXT NOT NULL DEFAULT '[]',
        price REAL, eaten_at TEXT NOT NULL, weather TEXT, companion TEXT, note TEXT NOT NULL DEFAULT '',
        photos_json TEXT NOT NULL DEFAULT '[]', use_film_filter INTEGER NOT NULL DEFAULT 1,
        poi_id TEXT, shop_address TEXT, shop_lat REAL, shop_lng REAL, is_public_review INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
        PRIMARY KEY (user_id, id)
      );
      CREATE TABLE wishes (
        id TEXT NOT NULL, user_id TEXT NOT NULL, shop_name TEXT NOT NULL, recommended_noodle TEXT NOT NULL,
        area TEXT, source TEXT, memo TEXT, poi_id TEXT, address TEXT, tel TEXT, lat REAL, lng REAL,
        visited INTEGER NOT NULL DEFAULT 0, linked_entry_id TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
        PRIMARY KEY (user_id, id)
      );
    `);

    const ensureColumn = (table: string, col: string, def: string) => {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      }
    };
    initV34SchemaNode(db, ensureColumn);

    const user = { id: 'u1', username: 'alice', nickname: '阿面', createdAt: Date.now() };
    db.prepare('INSERT INTO users (id, username, nickname, created_at) VALUES (?, ?, ?, ?)').run(
      user.id,
      user.username,
      user.nickname,
      user.createdAt
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'men-note-v35-'));
    try {
      const entry = makeEntry({ id: 'sync-e1', eatenTime: '12:30' });
      const wish = makeWish({ id: 'sync-w1', visited: true, completionType: 'checkin', linkStatus: 'linked', linkedEntryId: 'sync-e1', actualNoodleName: '酱油拉面' });

      const pushRes = processSyncV2Node(db, tmpDir, user, {
        cursor: 0,
        ops: [
          { opId: 'op-e1', entityType: 'entry', entityId: entry.id, action: 'upsert', baseVersion: 0, localRev: 1, payload: entry as unknown as Record<string, unknown> },
          { opId: 'op-w1', entityType: 'wish', entityId: wish.id, action: 'upsert', baseVersion: 0, localRev: 1, payload: wish as unknown as Record<string, unknown> },
        ],
      });

      expect(pushRes.applied).toHaveLength(2);
      const pulledEntry = pushRes.entries.find((e) => e.id === 'sync-e1')!;
      expect(pulledEntry.shopCity).toBe('上海市');
      expect(pulledEntry.eatenTime).toBe('12:30');
      expect(pulledEntry.portionSize).toBe('普通份');
      expect(pulledEntry.nextOrderReminder).toBe('面选偏硬，加半颗糖心蛋');
      expect(pulledEntry.reminderScope).toBe('dish');

      const pulledWish = pushRes.wishes.find((w) => w.id === 'sync-w1')!;
      expect(pulledWish.city).toBe('上海市');
      expect(pulledWish.recommendReason).toBe('AI 推荐：步行可达且清汤解腻');
      expect(pulledWish.refCost).toBe(28);
      expect(pulledWish.completionType).toBe('checkin');
      expect(pulledWish.linkStatus).toBe('linked');
      expect(pulledWish.actualNoodleName).toBe('酱油拉面');

      // Publish public review -> verify private nextOrderReminder is NOT present anywhere in public contribution!
      const pub = publishContributionNode(db, tmpDir, user, (s) => `${s[0]}***`, {
        entryId: 'sync-e1',
        scope: 'short_review',
        shortComment: '清汤很好喝',
      });
      expect(JSON.stringify(pub)).not.toContain('面选偏硬');
      expect(JSON.stringify(pub)).not.toContain('糖心蛋');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
