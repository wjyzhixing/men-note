import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import {
  initV34SchemaNode,
  processSyncV2Node,
  publishContributionNode,
  revokeContributionNode,
  type NodeAuthUser,
} from '../server/src/v34';
import type { NoodleEntry, WishItem } from '../src/types/noodle';
import {
  analyzeBackupImport,
  buildFullZipBackup,
  parseZipBackupBytes,
} from '../src/utils/backup';

const tempDirs: string[] = [];

function createTestBackend() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'men-note-v34-test-'));
  tempDirs.push(dir);
  const uploadsDir = path.join(dir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const db = new DatabaseSync(':memory:');

  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_lower TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE entries (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      noodle_name TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      is_homemade INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL,
      overall_score REAL NOT NULL,
      sub_scores_json TEXT,
      revisit TEXT NOT NULL DEFAULT 'must',
      stamp TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      price REAL,
      eaten_at TEXT NOT NULL,
      weather TEXT,
      companion TEXT,
      note TEXT NOT NULL DEFAULT '',
      photos_json TEXT NOT NULL DEFAULT '[]',
      use_film_filter INTEGER NOT NULL DEFAULT 1,
      poi_id TEXT,
      shop_address TEXT,
      shop_lat REAL,
      shop_lng REAL,
      is_public_review INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE wishes (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      shop_name TEXT NOT NULL,
      recommended_noodle TEXT NOT NULL,
      area TEXT,
      source TEXT,
      memo TEXT,
      poi_id TEXT,
      address TEXT,
      tel TEXT,
      lat REAL,
      lng REAL,
      visited INTEGER NOT NULL DEFAULT 0,
      linked_entry_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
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

  const user: NodeAuthUser = {
    id: 'user-a',
    username: 'alice',
    nickname: '爱吃面的小娟',
    createdAt: Date.now(),
  };
  db.prepare(
    'INSERT INTO users (id, username, username_lower, nickname, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(user.id, user.username, 'alice', user.nickname, 'h', 's', user.createdAt);

  return { db, uploadsDir, user };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('v3.4 R1 + R3 + R5 Sync v2 & Public Contributions Isolation', () => {
  it('AC01/AC02: private entry stays private; explicit publish is isolated snapshot; private edits do not mutate public review', () => {
    const { db, uploadsDir, user } = createTestBackend();

    // 1. Push new entry via Sync v2 -> MUST stay private with zero public_contributions
    const sync1 = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-1',
          entityType: 'entry',
          entityId: 'entry-1',
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          payload: {
            noodleName: '豚骨溏心蛋拉面',
            shopName: '一风堂',
            isHomemade: false,
            category: 'ramen',
            overallScore: 4.5,
            revisit: 'must',
            tags: ['浓汤'],
            price: 58,
            eatenAt: '2026-04-11',
            companion: 'partner',
            note: '超级私密的日记内容：和对象吵完架来吃面和好了',
            photos: [],
            useFilmFilter: true,
            poiId: 'poi-ippudo-1',
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ],
    });
    expect(sync1.applied).toHaveLength(1);
    expect(sync1.contributions).toHaveLength(0);

    // 2. Explicitly publish short_review with independent 140-char comment & public photo clone
    const sampleTinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const contrib = publishContributionNode(db, uploadsDir, user, (s) => `${s[0]}*`, {
      entryId: 'entry-1',
      scope: 'short_review',
      shortComment: '汤头浓郁，半熟蛋火候很好',
      photoDataUrl: sampleTinyPng,
    });
    expect(contrib.scope).toBe('short_review');
    expect(contrib.shortComment).toBe('汤头浓郁，半熟蛋火候很好');
    expect(contrib.publicPhotoId?.startsWith('pub-')).toBe(true);
    expect(fs.existsSync(path.join(uploadsDir, contrib.publicPhotoId!))).toBe(true);

    // 3. Edit private entry note -> public_contributions snapshot MUST NOT change!
    const sync2 = processSyncV2Node(db, uploadsDir, user, {
      cursor: sync1.nextCursor,
      ops: [
        {
          opId: 'op-2',
          entityType: 'entry',
          entityId: 'entry-1',
          action: 'upsert',
          baseVersion: 1,
          localRev: 2,
          payload: {
            noodleName: '豚骨溏心蛋拉面',
            shopName: '一风堂',
            isHomemade: false,
            category: 'ramen',
            overallScore: 3.0,
            revisit: 'maybe',
            tags: [],
            eatenAt: '2026-04-11',
            note: '私密修改后的新日记，绝对不能泄密',
            photos: [],
            useFilmFilter: true,
            poiId: 'poi-ippudo-1',
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ],
    });
    expect(sync2.applied).toHaveLength(1);
    expect(sync2.contributions).toHaveLength(1);
    expect(sync2.contributions[0].shortComment).toBe('汤头浓郁，半熟蛋火候很好');
    expect(sync2.contributions[0].overallScore).toBe(4.5);

    // 4. Revoke -> public photo deleted immediately & contribution removed from active list
    const rev = revokeContributionNode(db, uploadsDir, user.id, 'entry-1');
    expect(rev.revoked).toBe(true);
    expect(fs.existsSync(path.join(uploadsDir, contrib.publicPhotoId!))).toBe(false);
    const activeAfter = db
      .prepare('SELECT * FROM public_contributions WHERE user_id = ? AND revoked_at IS NULL')
      .all(user.id);
    expect(activeAfter).toHaveLength(0);
  });

  it('AC06/AC08/AC10: monotonic change_seq, idempotent opId, conflict detection, trash auto-revoke, and purge tombstone block', () => {
    const { db, uploadsDir, user } = createTestBackend();

    // Device A creates entry-2 (with stale client timestamp 500 -> server change_seq still monotonic!)
    const s1 = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-create-2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          payload: {
            noodleName: '阳春面',
            shopName: '老街面馆',
            isHomemade: false,
            category: 'chinese',
            overallScore: 4.0,
            revisit: 'must',
            tags: [],
            eatenAt: '2026-04-10',
            note: '清汤鲜美',
            photos: [],
            useFilmFilter: true,
            poiId: 'poi-2',
            createdAt: 500,
            updatedAt: 500,
          },
        },
      ],
    });
    expect(s1.applied[0].serverVersion).toBe(1);
    const seq1 = s1.applied[0].changeSeq;
    expect(seq1).toBeGreaterThan(0);

    // Duplicate opId is idempotent (same version & seq, no error)
    const s1Dup = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-create-2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          payload: { noodleName: '阳春面' },
        },
      ],
    });
    expect(s1Dup.applied[0].serverVersion).toBe(1);
    expect(s1Dup.applied[0].changeSeq).toBe(seq1);

    // Publish entry-2, then Device A updates to version 2
    publishContributionNode(db, uploadsDir, user, (s) => `${s[0]}*`, {
      entryId: 'entry-2',
      scope: 'score_only',
    });
    const s2 = processSyncV2Node(db, uploadsDir, user, {
      cursor: seq1,
      ops: [
        {
          opId: 'op-edit-v2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'upsert',
          baseVersion: 1,
          localRev: 2,
          payload: {
            noodleName: '招牌阳春面',
            shopName: '老街面馆',
            isHomemade: false,
            category: 'chinese',
            overallScore: 4.5,
            revisit: 'must',
            tags: [],
            eatenAt: '2026-04-10',
            note: '设备A的更新',
            photos: [],
            useFilmFilter: true,
            poiId: 'poi-2',
            createdAt: 500,
            updatedAt: 400, // Even older client clock!
          },
        },
      ],
    });
    expect(s2.applied[0].serverVersion).toBe(2);
    expect(s2.applied[0].changeSeq).toBeGreaterThan(seq1);

    // AC08: Stale Device B pushes with baseVersion=1 -> MUST produce conflict, NOT overwrite!
    const sConflict = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-stale-device-b',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'upsert',
          baseVersion: 1,
          localRev: 2,
          payload: {
            noodleName: '被覆盖的错误标题',
            shopName: '老街面馆',
            isHomemade: false,
            category: 'chinese',
            overallScore: 1.0,
            revisit: 'no',
            tags: [],
            eatenAt: '2026-04-10',
            note: '设备B冲突编辑',
            photos: [],
            useFilmFilter: true,
          },
        },
      ],
    });
    expect(sConflict.conflicts).toHaveLength(1);
    expect(sConflict.conflicts[0].reason).toBe('version_mismatch');
    expect((sConflict.conflicts[0].serverRecord as { noodleName: string }).noodleName).toBe('招牌阳春面');

    // R5: Moving to trash auto-revokes public contribution; restoring stays private
    const sTrash = processSyncV2Node(db, uploadsDir, user, {
      cursor: s2.nextCursor,
      ops: [
        {
          opId: 'op-trash-2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'trash',
          baseVersion: 2,
          localRev: 3,
        },
      ],
    });
    expect(sTrash.applied).toHaveLength(1);
    expect(sTrash.contributions).toHaveLength(0);

    const sRestore = processSyncV2Node(db, uploadsDir, user, {
      cursor: sTrash.nextCursor,
      ops: [
        {
          opId: 'op-restore-2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'restore',
          baseVersion: 3,
          localRev: 4,
        },
      ],
    });
    expect(sRestore.applied).toHaveLength(1);
    expect(sRestore.contributions).toHaveLength(0);

    // AC10: Permanent purge leaves tombstone blocking old-device resurrection
    const sPurge = processSyncV2Node(db, uploadsDir, user, {
      cursor: sRestore.nextCursor,
      ops: [
        {
          opId: 'op-purge-2',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'purge',
          baseVersion: 4,
          localRev: 5,
        },
      ],
    });
    expect(sPurge.applied).toHaveLength(1);

    const sResurrect = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-old-device-resurrect',
          entityType: 'entry',
          entityId: 'entry-2',
          action: 'upsert',
          baseVersion: 4,
          localRev: 9,
          payload: {
            noodleName: '试图复活',
            shopName: '老街面馆',
            isHomemade: false,
            category: 'chinese',
            overallScore: 5.0,
            revisit: 'must',
            tags: [],
            eatenAt: '2026-04-10',
            note: '旧设备上线',
            photos: [],
            useFilmFilter: true,
          },
        },
      ],
    });
    expect(sResurrect.conflicts).toHaveLength(1);
    expect(sResurrect.conflicts[0].reason).toBe('purged_on_server');
  });
});

describe('v3.4 R6 Offline ZIP Backup, Tamper Detection & Idempotent Dry-Run (AC11)', () => {
  const sampleTinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

  it('packs real entries + deduplicated media, excludes samples, detects tampering, and is idempotent on re-import', async () => {
    const entries: NoodleEntry[] = [
      {
        id: 'real-1',
        noodleName: '葱油拌面',
        shopName: '阿娘面馆',
        isHomemade: false,
        category: 'dry',
        overallScore: 4.5,
        revisit: 'must',
        tags: ['葱香'],
        price: 28,
        eatenAt: '2026-04-11',
        note: '香迷糊了',
        photos: [sampleTinyPng, sampleTinyPng], // duplicate image should deduplicate to 1 media file
        useFilmFilter: true,
        isSample: false,
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'sample-1',
        noodleName: '示例拉面',
        shopName: '示例面馆',
        isHomemade: false,
        category: 'ramen',
        overallScore: 5.0,
        revisit: 'must',
        tags: [],
        eatenAt: '2026-04-01',
        note: '不应进入备份',
        photos: [],
        useFilmFilter: true,
        isSample: true,
        createdAt: 900,
        updatedAt: 900,
      },
    ];
    const wishes: WishItem[] = [
      {
        id: 'wish-1',
        shopName: '裕兴记',
        recommendedNoodle: '三虾面',
        visited: false,
        isSample: false,
        createdAt: 1100,
        updatedAt: 1100,
      },
    ];

    const built = await buildFullZipBackup({ entries, wishes, includeDraft: false });
    expect(built.manifest.complete).toBe(true);
    expect(built.manifest.entryCount).toBe(1);
    expect(built.manifest.mediaCount).toBe(1); // deduplicated!
    expect(built.manifest.wishCount).toBe(1);

    const bytes = new Uint8Array(await built.blob.arrayBuffer());
    const parsed = await parseZipBackupBytes(bytes);
    expect(parsed.format).toBe('zip-v2');
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].id).toBe('real-1');
    expect(parsed.entries[0].photos).toHaveLength(2);
    expect(parsed.entries[0].photos[0].startsWith('data:image/png;base64,')).toBe(true);

    // Dry-run against empty target -> 1 added entry, 1 added wish
    const dryEmpty = analyzeBackupImport(parsed, [], []);
    expect(dryEmpty.addedEntries).toHaveLength(1);
    expect(dryEmpty.unchangedEntries).toHaveLength(0);
    expect(dryEmpty.addedWishes).toHaveLength(1);

    // Dry-run against already-imported target (AC11 idempotency) -> 0 added, 1 unchanged!
    const dryRepeat = analyzeBackupImport(parsed, parsed.entries, parsed.wishes);
    expect(dryRepeat.addedEntries).toHaveLength(0);
    expect(dryRepeat.unchangedEntries).toHaveLength(1);
    expect(dryRepeat.conflictingEntries).toHaveLength(0);

    // Tamper 1 byte inside data.json -> SHA-256 verification MUST reject!
    const rawFiles = unzipSync(bytes);
    const tamperedData = new Uint8Array(rawFiles['data.json']);
    tamperedData[0] = tamperedData[0] ^ 0x01;
    rawFiles['data.json'] = tamperedData;
    const tamperedZip = zipSync(rawFiles);
    await expect(parseZipBackupBytes(tamperedZip)).rejects.toThrow(/校验失败/);
  });
});
