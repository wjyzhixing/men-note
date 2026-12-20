import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import {
  clearSpaceData,
  deleteEntryDraft,
  getGuestSpaceId,
  isQuotaExceededError,
  listSpaceEntryDrafts,
  loadEntryDraft,
  saveEntryDraft,
  setActiveSpaceId,
} from '../src/db/database';
import {
  handleNotePolish,
  handleVisionRecognize,
  isVisionServiceEnabled,
  normalizeVisionResult,
  polishNoteLocally,
  resetVisionLimitersForTest,
  validateVisionDataUrl,
} from '../worker/src/ai/vision';
import { initV34SchemaNode, processSyncV2Node } from '../server/src/v34';
import {
  handleNotePolishNode,
  handleVisionRecognizeNode,
  resetNodeVisionLimitersForTest,
  validateVisionDataUrlNode,
} from '../server/src/v36';
import type { WorkerBindings } from '../worker/src/types';

// Minimal valid 1x1 JPEG header + padding (>= 12 bytes)
const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);
const VALID_JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from(VALID_JPEG_BYTES).toString('base64')}`;

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_PNG_DATA_URL = `data:image/png;base64,${Buffer.from(VALID_PNG_BYTES).toString('base64')}`;

const FAKE_JPEG_WITH_TEXT_HEADER = `data:image/jpeg;base64,${Buffer.from('<html>not-an-image</html>').toString('base64')}`;

describe('v3.6 F4 Vision API validation, normalization, quota & concurrency (Worker + Node)', () => {
  beforeEach(() => {
    resetVisionLimitersForTest();
    resetNodeVisionLimitersForTest();
    vi.restoreAllMocks();
  });

  it('validates real JPEG/PNG magic bytes and rejects spoofed or oversized payloads', () => {
    expect(validateVisionDataUrl(VALID_JPEG_DATA_URL).ok).toBe(true);
    expect(validateVisionDataUrl(VALID_PNG_DATA_URL).ok).toBe(true);

    const spoofed = validateVisionDataUrl(FAKE_JPEG_WITH_TEXT_HEADER);
    expect(spoofed.ok).toBe(false);
    if (!spoofed.ok) expect(spoofed.code).toBe('UNSUPPORTED_FORMAT');

    // Node parity check
    expect(validateVisionDataUrlNode(VALID_JPEG_DATA_URL).ok).toBe(true);
    const nodeSpoofed = validateVisionDataUrlNode(FAKE_JPEG_WITH_TEXT_HEADER);
    expect(nodeSpoofed.ok).toBe(false);
    if (!nodeSpoofed.ok) expect(nodeSpoofed.code).toBe('UNSUPPORTED_FORMAT');

    // Oversized > 2.5MB
    const bigBuf = Buffer.alloc(2.6 * 1024 * 1024);
    bigBuf[0] = 0xff;
    bigBuf[1] = 0xd8;
    bigBuf[2] = 0xff;
    const tooLarge = validateVisionDataUrl(`data:image/jpeg;base64,${bigBuf.toString('base64')}`);
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.code).toBe('IMAGE_TOO_LARGE');
  });

  it('normalizes 8-category enum and strips subjective taste words from visibleToppings', () => {
    const normalized = normalizeVisionResult(
      {
        status: 'ok',
        suggestedNoodleName: '黑蒜豚骨拉面',
        category: '日式拉面',
        noodleOrigin: '日式拉面系',
        noodleStyle: '浓汤豚骨',
        visibleToppings: ['叉烧', '溏心蛋', '很香', '弹牙筋道', '海苔', '葱花', '微辣'],
        evidence: '乳白色汤面上有两片叉烧、半颗溏心蛋和海苔。',
        uncertainties: [],
      },
      'req-1',
      'primary_vision',
      'test-vision'
    );

    expect(normalized.category).toBe('ramen');
    expect(normalized.visibleToppings).toEqual(['叉烧', '溏心蛋', '海苔', '葱花']);
    expect(normalized.uncertainties.length).toBeGreaterThan(0);
  });

  it('honors independent VISION_ENABLED=0 switch and enforces quota + single concurrency', async () => {
    const disabledEnv = {
      VISION_ENABLED: '0',
      AI_BASE_URL: 'https://example.invalid/v1',
      AI_API_KEY: 'test-key',
    } as unknown as WorkerBindings;
    expect(isVisionServiceEnabled(disabledEnv)).toBe(false);

    const disabledRes = await handleVisionRecognize(disabledEnv, 'u:1', true, {
      imageDataUrl: VALID_JPEG_DATA_URL,
      requestId: 'r-disabled',
    });
    expect(disabledRes.status).toBe(503);
    expect('code' in disabledRes.body && disabledRes.body.code).toBe('VISION_DISABLED');

    // Concurrency & quota test with mocked Workers AI
    let releaseFirst!: () => void;
    const gate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    const envWithAi = {
      AI: {
        run: vi.fn(async () => {
          await gate;
          return {
            response: JSON.stringify({
              status: 'ok',
              suggestedNoodleName: '葱油拌面',
              category: 'dry',
              visibleToppings: ['葱段', '虾米'],
              evidence: '深色拌面配炸葱段',
            }),
          };
        }),
      },
    } as unknown as WorkerBindings;

    const firstPromise = handleVisionRecognize(
      envWithAi,
      'u:concurrent',
      true,
      { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'r-1' },
      { dailyLimitOverride: 1 }
    );
    const secondRes = await handleVisionRecognize(
      envWithAi,
      'u:concurrent',
      true,
      { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'r-2' },
      { dailyLimitOverride: 1 }
    );
    expect(secondRes.status).toBe(429);
    expect('code' in secondRes.body && secondRes.body.code).toBe('CONCURRENT_LIMIT');

    releaseFirst();
    const firstRes = await firstPromise;
    expect(firstRes.status).toBe(200);
    if ('suggestedNoodleName' in firstRes.body) {
      expect(firstRes.body.category).toBe('dry');
      expect(firstRes.body.visibleToppings).toEqual(['葱段', '虾米']);
    }

    // Daily quota now exhausted for u:concurrent (limit = 1)
    const thirdRes = await handleVisionRecognize(
      envWithAi,
      'u:concurrent',
      true,
      { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'r-3' },
      { dailyLimitOverride: 1 }
    );
    expect(thirdRes.status).toBe(429);
    expect('code' in thirdRes.body && thirdRes.body.code).toBe('QUOTA_EXCEEDED');

    // Node VISION_ENABLED=0 parity
    const nodeDisabled = await handleVisionRecognizeNode(
      { VISION_ENABLED: '0', AI_BASE_URL: 'https://example.invalid', AI_API_KEY: 'k' },
      'u:1',
      true,
      { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'nr-1' }
    );
    expect(nodeDisabled.status).toBe(503);
  });

  it('sends reasoning.effort=low + max_tokens>=800, handles array/object responses, and refunds quota on failure', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const parsedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      capturedBodies.push(parsedBody);
      if (capturedBodies.length === 1) {
        return new Response('upstream error', { status: 500 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      status: 'ok',
                      suggestedNoodleName: '卤肉老卤面',
                      category: 'chinese',
                      visibleToppings: ['卤肉', '青菜', '葱花'],
                      evidence: '碗中有卤肉块与青菜',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const env = {
        AI_BASE_URL: 'https://mock-vision.invalid/v1',
        AI_API_KEY: 'k-test',
        AI_MODEL: 'deepseek-v4.1-flash',
      } as unknown as WorkerBindings;

      // 1st call fails -> quota (limit=1) MUST be refunded so 2nd call succeeds!
      const failRes = await handleVisionRecognize(
        env,
        'u:refund',
        true,
        { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'r-fail' },
        { dailyLimitOverride: 1 }
      );
      expect(failRes.status).toBe(502);

      const okRes = await handleVisionRecognize(
        env,
        'u:refund',
        true,
        { imageDataUrl: VALID_JPEG_DATA_URL, requestId: 'r-ok' },
        { dailyLimitOverride: 1 }
      );
      expect(okRes.status).toBe(200);
      if ('suggestedNoodleName' in okRes.body) {
        expect(okRes.body.suggestedNoodleName).toBe('卤肉老卤面');
        expect(okRes.body.category).toBe('chinese');
      }

      expect(capturedBodies[1].reasoning).toEqual({ effort: 'low' });
      expect(Number(capturedBodies[1].max_tokens)).toBeGreaterThanOrEqual(800);

      // Workers AI pre-parsed object response fallback
      const objEnv = {
        AI: {
          run: vi.fn(async () => ({
            response: {
              status: 'ok',
              suggestedNoodleName: '豚骨拉面',
              category: 'ramen',
              visibleToppings: ['叉烧'],
              evidence: '白汤拉面',
            },
          })),
        },
      } as unknown as WorkerBindings;
      const objRes = await handleVisionRecognize(objEnv, 'u:obj', true, {
        imageDataUrl: VALID_JPEG_DATA_URL,
        requestId: 'r-obj',
      });
      expect(objRes.status).toBe(200);
      if ('suggestedNoodleName' in objRes.body) {
        expect(objRes.body.suggestedNoodleName).toBe('豚骨拉面');
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('polishes user note locally without fabricating facts when no external LLM is configured', async () => {
    const emptyEnv = {} as unknown as WorkerBindings;
    const bad = await handleNotePolish(emptyEnv, { text: 'a' });
    expect(bad.status).toBe(400);

    const res = await handleNotePolish(emptyEnv, {
      text: '下雨天喝热汤  面条偏硬  下次多加葱',
      noodleName: '阳春面',
    });
    expect(res.status).toBe(200);
    if ('polished' in res.body) {
      expect(res.body.original).toBe('下雨天喝热汤  面条偏硬  下次多加葱');
      expect(res.body.polished).toContain('下雨天喝热汤');
      expect(res.body.provider).toBe('local');
    }

    expect(polishNoteLocally('很烫，葱花多')).toBe('很烫，葱花多。');

    const nodeRes = await handleNotePolishNode({}, { text: '汤很鲜 蛋正好' });
    expect(nodeRes.status).toBe(200);
    if ('polished' in nodeRes.body) {
      expect(nodeRes.body.polished).toContain('汤很鲜');
    }
  });
});

describe('v3.6 AC19 Multi-source keyed drafts in Dexie v6 & Node Sync v2 v3.6 fields', () => {
  beforeEach(async () => {
    const guest = getGuestSpaceId();
    setActiveSpaceId(guest, 'test', false);
    await clearSpaceData(guest);
  });

  it('isolates drafts by sourceKey (manual vs wish:<id>) and deleting one keeps the other intact', async () => {
    const manualSave = await saveEntryDraft('manual', {
      draft: {
        noodleName: '半成品手工面',
        shopName: '',
        eatenAt: '2026-12-10',
        note: '先记一半',
      },
      userTouchedFields: ['noodleName', 'note'],
    });
    expect(manualSave.saved).toBe(true);

    const wishSave = await saveEntryDraft('wish:w-ramen-01', {
      sourceLabel: '拔草 · 一兰风味面屋',
      selectedWishId: 'w-ramen-01',
      draft: {
        noodleName: '豚骨秘制拉面',
        shopName: '一兰风味面屋',
        poiId: 'poi-yilan',
        eatenAt: '2026-12-08',
        photos: [VALID_JPEG_DATA_URL],
        nextOrderReminder: '下次要硬面少葱',
      },
      userTouchedFields: ['noodleName', 'eatenAt', 'nextOrderReminder'],
      photoDates: [{ date: '2026-12-08', time: '12:30' }],
    });
    expect(wishSave.saved).toBe(true);

    const allDrafts = await listSpaceEntryDrafts();
    expect(allDrafts.length).toBe(2);

    // Deleting manual draft must NOT affect wish draft (AC19)
    await deleteEntryDraft('manual');
    expect(await loadEntryDraft('manual')).toBeNull();

    const restoredWish = await loadEntryDraft('wish:w-ramen-01');
    expect(restoredWish).not.toBeNull();
    expect(restoredWish?.selectedWishId).toBe('w-ramen-01');
    expect(restoredWish?.draft.eatenAt).toBe('2026-12-08');
    expect(restoredWish?.draft.shopName).toBe('一兰风味面屋');
    expect(restoredWish?.draft.photos).toHaveLength(1);
    expect(restoredWish?.draft.nextOrderReminder).toBe('下次要硬面少葱');
    expect(restoredWish?.photoDates?.[0]?.date).toBe('2026-12-08');
  });

  it('detects QuotaExceededError cleanly', () => {
    const err = new Error('Storage quota exceeded');
    err.name = 'QuotaExceededError';
    expect(isQuotaExceededError(err)).toBe(true);
    expect(isQuotaExceededError({ inner: { name: 'NS_ERROR_DOM_QUOTA_REACHED' } })).toBe(true);
    expect(isQuotaExceededError(new Error('other'))).toBe(false);
  });

  it('round-trips v3.6 additive fields (noodleOrigin, noodleStyle, explicitScore, explicitCategory) via Node Sync v2', () => {
    const memDb = new DatabaseSync(':memory:');
    memDb.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, username_lower TEXT, nickname TEXT, password_hash TEXT, password_salt TEXT, created_at INTEGER);
      CREATE TABLE entries (
        id TEXT NOT NULL, user_id TEXT NOT NULL, noodle_name TEXT NOT NULL, shop_name TEXT NOT NULL,
        is_homemade INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL, overall_score REAL NOT NULL,
        sub_scores_json TEXT, revisit TEXT NOT NULL DEFAULT 'must', stamp TEXT, tags_json TEXT NOT NULL DEFAULT '[]',
        price REAL, eaten_at TEXT NOT NULL, weather TEXT, companion TEXT, note TEXT NOT NULL DEFAULT '',
        photos_json TEXT NOT NULL DEFAULT '[]', use_film_filter INTEGER NOT NULL DEFAULT 1,
        poi_id TEXT, shop_address TEXT, shop_lat REAL, shop_lng REAL, is_public_review INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
        PRIMARY KEY (user_id, id)
      );
      CREATE TABLE wishes (
        id TEXT NOT NULL, user_id TEXT NOT NULL, shop_name TEXT NOT NULL, recommended_noodle TEXT NOT NULL,
        area TEXT, source TEXT, memo TEXT, poi_id TEXT, address TEXT, tel TEXT, lat REAL, lng REAL,
        visited INTEGER NOT NULL DEFAULT 0, linked_entry_id TEXT, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, deleted_at INTEGER, PRIMARY KEY (user_id, id)
      );
    `);
    const ensureCol = (table: string, col: string, def: string) => {
      const cols = memDb.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === col)) {
        memDb.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      }
    };
    initV34SchemaNode(memDb, ensureCol);
    memDb
      .prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('u1', 'noodlelover', 'noodlelover', '阿面', 'h', 's', 1000);

    const res = processSyncV2Node(memDb, '/tmp', { id: 'u1', username: 'noodlelover', nickname: '阿面', createdAt: 1000 }, {
      cursor: 0,
      ops: [
        {
          opId: 'op-v36-1',
          entityType: 'entry',
          entityId: 'e-v36-1',
          action: 'upsert',
          baseVersion: 0,
          localRev: 1,
          payload: {
            id: 'e-v36-1',
            noodleName: '红汤焖肉面',
            shopName: '',
            isHomemade: false,
            category: 'chinese',
            overallScore: 4.5,
            revisit: 'must',
            tags: ['焖肉', '葱花'],
            eatenAt: '2026-12-12',
            note: '清早头汤面',
            photos: [],
            useFilmFilter: true,
            noodleOrigin: '苏式 / 江南面',
            noodleStyle: '清汤鲜香',
            explicitScore: true,
            explicitCategory: true,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ],
    });

    expect(res.applied).toHaveLength(1);
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0].shopName).toBe('');
    expect(res.entries[0].noodleOrigin).toBe('苏式 / 江南面');
    expect(res.entries[0].noodleStyle).toBe('清汤鲜香');
    expect(res.entries[0].explicitScore).toBe(true);
    expect(res.entries[0].explicitCategory).toBe(true);
  });
});
