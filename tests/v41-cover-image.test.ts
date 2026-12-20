import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_COVER_ART_PROMPT,
  detectOutputMagicMime,
  handleCoverImageGenerate,
  inspectImageDimensions,
  resetCoverImageLimitersForTest,
} from '../worker/src/ai/coverImage';
import {
  handleCoverImageGenerateNode,
  initV41SchemaNode,
  resetCoverImageLimitersNodeForTest,
} from '../server/src/v41';
import {
  initV34SchemaNode,
  processSyncV2Node,
  publishContributionNode,
  type NodeAuthUser,
} from '../server/src/v34';
import type { NoodleEntry } from '../src/types/noodle';
import { buildFullZipBackup, parseZipBackupBytes } from '../src/utils/backup';
import { buildCalendarMonth, resolveEntryHomeCover } from '../src/utils/timeJournal';

function makePngBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

const VALID_INPUT_JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]).toString('base64')}`;

const VALID_OUTPUT_PNG_B64 = makePngBuffer(1024, 1024).toString('base64');

const tempDirs: string[] = [];

function createTempSqliteWithV41() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'men-note-v41-test-'));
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
      db.exec(`ALTER TABLE entries ADD COLUMN ${col} ${def}`.replace('entries', table));
    }
  };
  initV34SchemaNode(db, ensureColumn);
  initV41SchemaNode(db, ensureColumn);

  const user: NodeAuthUser = {
    id: 'user-v41',
    username: 'noodler',
    nickname: '面条君',
    createdAt: Date.now(),
  };
  db.prepare(
    'INSERT INTO users (id, username, username_lower, nickname, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(user.id, user.username, user.username, user.nickname, 'h', 's', user.createdAt);

  return { db, user, uploadsDir };
}

beforeEach(() => {
  resetCoverImageLimitersForTest();
  resetCoverImageLimitersNodeForTest();
});

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('v4.1 F9 cover-image binary checks', () => {
  it('detects magic bytes and parses PNG dimensions accurately', () => {
    const png = makePngBuffer(1024, 1024);
    expect(detectOutputMagicMime(png)).toBe('image/png');
    expect(inspectImageDimensions(png, 'image/png')).toEqual({ width: 1024, height: 1024 });
    expect(detectOutputMagicMime(Buffer.from('not an image at all!'))).toBeNull();
  });
});

describe('v4.1 F9 worker & node handleCoverImageGenerate parity', () => {
  const backends = [
    { name: 'worker', fn: handleCoverImageGenerate },
    { name: 'node', fn: handleCoverImageGenerateNode },
  ] as const;

  for (const { name, fn } of backends) {
    describe(`[${name}]`, () => {
      it('returns 503 IMAGE_DISABLED when key is missing or explicitly disabled', async () => {
        const res1 = await fn({}, 'u:1', true, {
          requestId: 'req-disabled-1',
          imageDataUrl: VALID_INPUT_JPEG_DATA_URL,
        });
        expect(res1.status).toBe(503);
        expect(res1.body.code).toBe('IMAGE_DISABLED');

        const res2 = await fn(
          { IMAGE_API_KEY: 'sk-test', IMAGE_ENABLED: 'false' },
          'u:1',
          true,
          { requestId: 'req-disabled-2', imageDataUrl: VALID_INPUT_JPEG_DATA_URL }
        );
        expect(res2.status).toBe(503);
        expect(res2.body.code).toBe('IMAGE_DISABLED');
      });

      it('rejects missing/invalid requestId and non-image input before calling upstream', async () => {
        let called = 0;
        const mockFetch: typeof fetch = async () => {
          called += 1;
          return new Response('{}');
        };
        const cfg = { IMAGE_API_KEY: 'sk-test' };

        const badId = await fn(cfg, 'u:1', true, {
          requestId: 'bad id with spaces!',
          imageDataUrl: VALID_INPUT_JPEG_DATA_URL,
        }, mockFetch);
        expect(badId.status).toBe(400);
        expect(badId.body.code).toBe('INVALID_REQUEST');

        const badImg = await fn(cfg, 'u:1', true, {
          requestId: 'req-ok-1',
          imageDataUrl: 'data:text/plain;base64,SGVsbG8=',
        }, mockFetch);
        expect(badImg.status).toBe(400);
        expect(called).toBe(0);
      });

      it('sends exact multipart/form-data contract to /images/edits with fixed prompt', async () => {
        const seen: Array<{ url: string; method?: string; auth?: string | null; form: FormData }> = [];
        const mockFetch: typeof fetch = async (input, init) => {
          seen.push({
            url: String(input),
            method: init?.method,
            auth: new Headers(init?.headers).get('Authorization'),
            form: init?.body as FormData,
          });
          return new Response(
            JSON.stringify({ data: [{ b64_json: VALID_OUTPUT_PNG_B64 }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        };

        const res = await fn(
          {
            IMAGE_API_KEY: 'sk-live-secret',
            IMAGE_BASE_URL: 'https://xuseny.online/v1/',
            IMAGE_MODEL: 'gpt-image-2',
            IMAGE_QUALITY: 'low',
          },
          'u:1',
          true,
          { requestId: 'cov-contract-1', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          mockFetch
        );

        expect(res.status).toBe(200);
        expect(res.body.mimeType).toBe('image/png');
        expect(res.body.width).toBe(1024);
        expect(res.body.height).toBe(1024);
        expect(res.body.host).toBe('xuseny.online');
        expect(seen).toHaveLength(1);
        expect(seen[0].url).toBe('https://xuseny.online/v1/images/edits');
        expect(seen[0].method).toBe('POST');
        expect(seen[0].auth).toBe('Bearer sk-live-secret');
        expect(seen[0].form.get('model')).toBe('gpt-image-2');
        expect(seen[0].form.get('size')).toBe('1024x1024');
        expect(seen[0].form.get('quality')).toBe('low');
        expect(seen[0].form.get('n')).toBe('1');
        expect(seen[0].form.get('prompt')).toBe(DEFAULT_COVER_ART_PROMPT);
        expect(seen[0].form.get('image')).toBeTruthy();
      });

      it('never retries or falls back to /images/generations on upstream 500 or timeout', async () => {
        const urls: string[] = [];
        const mock500: typeof fetch = async (input) => {
          urls.push(String(input));
          return new Response('boom', { status: 500 });
        };

        const r1 = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'u:1',
          true,
          { requestId: 'cov-fail-500', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          mock500
        );
        expect(r1.status).toBe(502);
        expect(r1.body.code).toBe('UPSTREAM_ERROR');
        expect(urls).toEqual(['https://xuseny.online/v1/images/edits']);

        const abortUrls: string[] = [];
        const mockTimeout: typeof fetch = async (input) => {
          abortUrls.push(String(input));
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        };
        const r2 = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'u:1',
          true,
          { requestId: 'cov-timeout-1', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          mockTimeout
        );
        expect(r2.status).toBe(504);
        expect(r2.body.code).toBe('TIMEOUT');
        expect(abortUrls).toEqual(['https://xuseny.online/v1/images/edits']);
      });

      it('rejects corrupt or undersized outputs with INVALID_OUTPUT', async () => {
        const mockBadMime: typeof fetch = async () =>
          new Response(
            JSON.stringify({ data: [{ b64_json: Buffer.from('not-an-image-bytes').toString('base64') }] }),
            { status: 200 }
          );
        const r1 = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'u:1',
          true,
          { requestId: 'cov-bad-mime', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          mockBadMime
        );
        expect(r1.status).toBe(502);
        expect(r1.body.code).toBe('INVALID_OUTPUT');

        const mockTiny: typeof fetch = async () =>
          new Response(
            JSON.stringify({ data: [{ b64_json: makePngBuffer(64, 64).toString('base64') }] }),
            { status: 200 }
          );
        const r2 = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'u:1',
          true,
          { requestId: 'cov-tiny', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          mockTiny
        );
        expect(r2.status).toBe(502);
        expect(r2.body.code).toBe('INVALID_OUTPUT');
      });

      it('blocks duplicate/concurrent requests with 409 and enforces anon quota=4 with failure refund', async () => {
        let releaseFirst!: () => void;
        const firstGate = new Promise<void>((r) => {
          releaseFirst = r;
        });

        const slowFetch: typeof fetch = async () => {
          await firstGate;
          return new Response(
            JSON.stringify({ data: [{ b64_json: VALID_OUTPUT_PNG_B64 }] }),
            { status: 200 }
          );
        };

        const p1 = fn(
          { IMAGE_API_KEY: 'sk-test' },
          'ip:1',
          false,
          { requestId: 'cov-in-flight', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          slowFetch
        );
        const dup = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'ip:2',
          false,
          { requestId: 'cov-in-flight', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          slowFetch
        );
        expect(dup.status).toBe(409);
        expect(dup.body.code).toBe('DUPLICATE_REQUEST');

        const conc = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'ip:1',
          false,
          { requestId: 'cov-second-same-caller', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          slowFetch
        );
        expect(conc.status).toBe(409);
        expect(conc.body.code).toBe('CONCURRENT_LIMIT');

        releaseFirst();
        const r1 = await p1;
        expect(r1.status).toBe(200);

        const okFetch: typeof fetch = async () =>
          new Response(
            JSON.stringify({ data: [{ b64_json: VALID_OUTPUT_PNG_B64 }] }),
            { status: 200 }
          );
        const failFetch: typeof fetch = async () => new Response('err', { status: 502 });

        const rf = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'ip:1',
          false,
          { requestId: 'cov-refund-1', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          failFetch
        );
        expect(rf.status).toBe(502);

        for (let i = 2; i <= 4; i += 1) {
          const ok = await fn(
            { IMAGE_API_KEY: 'sk-test' },
            'ip:1',
            false,
            { requestId: `cov-q-${i}`, imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
            okFetch
          );
          expect(ok.status).toBe(200);
        }

        const over = await fn(
          { IMAGE_API_KEY: 'sk-test' },
          'ip:1',
          false,
          { requestId: 'cov-q-5', imageDataUrl: VALID_INPUT_JPEG_DATA_URL },
          okFetch
        );
        expect(over.status).toBe(429);
        expect(over.body.code).toBe('QUOTA_EXCEEDED');
      });
    });
  }
});

describe('v4.1 F9 Sync v2 SQLite round-trip & privacy isolation', () => {
  it('syncs coverArt/coverArtSource/coverMode separately from 4 photos, preserves order, never leaks to public contribution, and clears on purge', () => {
    const { db, user, uploadsDir } = createTempSqliteWithV41();
    const now = Date.now();
    const fourPhotos = [
      '/api/uploads/p1',
      '/api/uploads/p2',
      '/api/uploads/p3',
      '/api/uploads/p4',
    ];

    const push1 = processSyncV2Node(db, uploadsDir, user, {
      cursor: 0,
      ops: [
        {
          opId: 'op-v41-1',
          entityType: 'entry',
          entityId: 'entry-beef',
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          payload: {
            noodleName: '清汤牛肉面',
            shopName: '老巷牛面馆',
            poiId: 'poi-beef-1',
            category: 'beef',
            overallScore: 4.5,
            revisit: 'must',
            eatenAt: '2026-12-19',
            photos: fourPhotos,
            useFilmFilter: true,
            coverArt: '/api/uploads/cover-beef-1',
            coverArtSource: fourPhotos[2],
            coverMode: 'illustration',
            createdAt: now,
            updatedAt: now,
          },
        },
      ],
    });
    expect(push1.applied.map((a) => a.opId)).toContain('op-v41-1');
    const saved = push1.entries.find((e) => e.id === 'entry-beef') as Record<string, unknown>;
    expect(saved.photos).toEqual(fourPhotos);
    expect(saved.coverArt).toBe('/api/uploads/cover-beef-1');
    expect(saved.coverArtSource).toBe(fourPhotos[2]);
    expect(saved.coverMode).toBe('illustration');

    const pub = publishContributionNode(db, uploadsDir, user, (s) => `${s[0]}*`, {
      entryId: 'entry-beef',
      scope: 'text_only',
      shortComment: '汤头很清鲜',
    });
    expect('error' in pub).toBe(false);
    if (!('error' in pub)) {
      const serialized = JSON.stringify(pub);
      expect(serialized).not.toContain('cover-beef-1');
      expect(serialized).not.toContain('coverArt');
    }

    const push2 = processSyncV2Node(db, uploadsDir, user, {
      cursor: push1.nextCursor,
      ops: [
        {
          opId: 'op-v41-2',
          entityType: 'entry',
          entityId: 'entry-beef',
          action: 'upsert',
          baseVersion: 1,
          localRev: 2,
          payload: {
            noodleName: '清汤牛肉面',
            shopName: '老巷牛面馆',
            poiId: 'poi-beef-1',
            category: 'beef',
            overallScore: 4.5,
            revisit: 'must',
            eatenAt: '2026-12-19',
            photos: fourPhotos,
            useFilmFilter: true,
            coverArt: '/api/uploads/cover-beef-1',
            coverArtSource: fourPhotos[2],
            coverMode: 'photo',
            createdAt: now,
            updatedAt: now + 1000,
          },
        },
      ],
    });
    const afterRestore = push2.entries.find((e) => e.id === 'entry-beef') as Record<string, unknown>;
    expect(afterRestore.coverArt).toBe('/api/uploads/cover-beef-1');
    expect(afterRestore.coverMode).toBe('photo');

    const push3 = processSyncV2Node(db, uploadsDir, user, {
      cursor: push2.nextCursor,
      ops: [
        {
          opId: 'op-v41-3',
          entityType: 'entry',
          entityId: 'entry-beef',
          action: 'purge',
          baseVersion: 2,
          localRev: 3,
        },
      ],
    });
    expect(push3.applied.map((a) => a.opId)).toContain('op-v41-3');
    const row = db
      .prepare('SELECT cover_art, cover_art_source, cover_mode FROM entries WHERE user_id = ? AND id = ?')
      .get(user.id, 'entry-beef') as {
      cover_art: string | null;
      cover_art_source: string | null;
      cover_mode: string | null;
    };
    expect(row.cover_art).toBeNull();
    expect(row.cover_art_source).toBeNull();
    expect(row.cover_mode).toBeNull();

    db.close();
  });
});

describe('v4.1 F9 ZIP backup round-trip', () => {
  it('packs and restores coverArt separately from photos[]', async () => {
    const photoData = VALID_INPUT_JPEG_DATA_URL;
    const coverData = `data:image/png;base64,${VALID_OUTPUT_PNG_B64}`;
    const entry: NoodleEntry = {
      id: 'zip-v41-1',
      noodleName: '葱油拌面',
      shopName: '弄堂小面',
      isHomemade: false,
      category: 'dry',
      overallScore: 4.5,
      revisit: 'must',
      tags: ['葱香'],
      eatenAt: '2026-12-19',
      note: '拌匀超香',
      photos: [photoData],
      coverArt: coverData,
      coverArtSource: photoData,
      coverMode: 'illustration',
      useFilmFilter: true,
      createdAt: 1734566400000,
      updatedAt: 1734566400000,
    };

    const zipRes = await buildFullZipBackup({
      entries: [entry],
      wishes: [],
    });
    const rawBytes = new Uint8Array(await zipRes.blob.arrayBuffer());
    const parsed = await parseZipBackupBytes(rawBytes);
    expect(parsed.entries).toHaveLength(1);
    const restored = parsed.entries[0];
    expect(restored.photos).toEqual([photoData]);
    expect(restored.coverArt).toBe(coverData);
    expect(restored.coverArtSource).toBe(photoData);
    expect(restored.coverMode).toBe('illustration');
  });
});

describe('v4.1.6 Calendar thumbnail follows adopted home cover', () => {
  it('uses adopted illustration in buildCalendarMonth when coverMode=illustration and falls back to photo when coverMode=photo', () => {
    const baseEntry: NoodleEntry = {
      id: 'cal-v416-1',
      noodleName: '卤肉老卤面',
      shopName: '东久创新中心',
      isHomemade: false,
      category: 'chinese',
      overallScore: 4.5,
      revisit: 'must',
      tags: [],
      eatenAt: '2026-12-19',
      note: '',
      photos: ['/api/uploads/real-1.jpg'],
      coverArt: '/api/uploads/anime-cover-1.png',
      coverArtSource: '/api/uploads/real-1.jpg',
      coverMode: 'illustration',
      useFilmFilter: true,
      createdAt: 1734566400000,
      updatedAt: 1734566400000,
    };

    expect(resolveEntryHomeCover(baseEntry)).toEqual({
      src: '/api/uploads/anime-cover-1.png',
      isIllustration: true,
    });

    const calIllustrated = buildCalendarMonth({
      allEntries: [baseEntry],
      yearMonth: '2026-12',
      todayStr: '2026-12-19',
    });
    const cell1 = calIllustrated.cells.find((c) => c.date === '2026-12-19');
    expect(cell1?.coverPhoto).toBe('/api/uploads/anime-cover-1.png');
    expect(cell1?.coverIsIllustration).toBe(true);

    const photoModeEntry: NoodleEntry = { ...baseEntry, coverMode: 'photo' };
    expect(resolveEntryHomeCover(photoModeEntry)).toEqual({
      src: '/api/uploads/real-1.jpg',
      isIllustration: false,
    });

    const calPhoto = buildCalendarMonth({
      allEntries: [photoModeEntry],
      yearMonth: '2026-12',
      todayStr: '2026-12-19',
    });
    const cell2 = calPhoto.cells.find((c) => c.date === '2026-12-19');
    expect(cell2?.coverPhoto).toBe('/api/uploads/real-1.jpg');
    expect(cell2?.coverIsIllustration).toBe(false);
  });
});
