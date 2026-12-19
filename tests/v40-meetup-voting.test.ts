import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  closeMeetupVotingNode,
  computeMeetupSchedule,
  createMeetupNode,
  decideMeetupNode,
  getMeetupPublicNode,
  initV40SchemaNode,
  isMeetupFeatureEnabled,
  listMyMeetupsNode,
  revokeMeetupNode,
  sanitizeMeetupCandidates,
  voteMeetupNode,
} from '../server/src/v40';
import {
  closeMeetupVotingD1,
  createMeetupD1,
  decideMeetupD1,
  getMeetupPublicD1,
  listMyMeetupsD1,
  revokeMeetupD1,
  voteMeetupD1,
} from '../worker/src/meetup';

/**
 * Lightweight SQLite-backed D1 shim so Worker `worker/src/meetup.ts` SQL & transactions
 * are verified against real SQLite constraints alongside `server/src/v40.ts`.
 */
function createSqliteD1Shim(sqlite: DatabaseSync): D1Database {
  const makeStatement = (sql: string, bindings: unknown[] = []) => ({
    bind(...args: unknown[]) {
      return makeStatement(sql, args);
    },
    async run() {
      sqlite.prepare(sql).run(...(bindings as never[]));
      return { success: true, meta: {} };
    },
    async first<T>() {
      const row = sqlite.prepare(sql).get(...(bindings as never[])) as T | undefined;
      return row ?? null;
    },
    async all<T>() {
      const results = sqlite.prepare(sql).all(...(bindings as never[])) as T[];
      return { results, success: true, meta: {} };
    },
  });
  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
  } as unknown as D1Database;
}

function makeNodeDb() {
  const db = new DatabaseSync(':memory:');
  initV40SchemaNode(db);
  return db;
}

function makeWorkerDb() {
  const db = new DatabaseSync(':memory:');
  const migration = new URL('../worker/migrations/0006_v40_world.sql', import.meta.url);
  db.exec(readFileSync(migration, 'utf8'));
  return db;
}

const SAMPLE_CANDIDATES = [
  {
    id: 'c1',
    shopName: '阿娘面馆',
    poiId: 'poi-1',
    address: '思南路 36 号',
    area: '新天地',
    recommendedNoodle: '黄鱼面',
    refCost: 42,
    // Private fields that MUST be stripped by sanitizer
    memo: '私密备忘：千万别外泄',
    recommendReason: '小红书闺蜜私聊推荐',
    note: '个人吐槽',
    nextOrderReminder: '加半份雪菜',
  },
  {
    id: 'c2',
    shopName: '裕兴记',
    poiId: 'poi-2',
    address: '威海路 830 号',
    area: '静安寺',
    recommendedNoodle: '三虾面',
    refCost: 58,
  },
  {
    id: 'c3',
    shopName: '逸桂禾',
    poiId: 'poi-3',
    address: '吉安路 290 号',
    area: '老西门',
    recommendedNoodle: '老上海阳春面',
    refCost: 26,
  },
];

describe('v4.0 F7 (AC23): Meetup Schedule, Sanitizer & Dual-Backend Voting Lifecycle', () => {
  it('computes voteDeadlineAt = min(createdAt+24h, mealAt-15m), rejects <=15m, expires mealAt+24h', () => {
    const now = Date.UTC(2026, 5, 15, 10, 0, 0);

    // Rejects <= 15 minutes before meal
    expect(computeMeetupSchedule(now, now + 15 * 60_000).ok).toBe(false);
    expect(computeMeetupSchedule(now, now + 10 * 60_000).ok).toBe(false);

    // Meal in 2 hours -> deadline is mealAt - 15m
    const shortMeal = now + 2 * 3600_000;
    const s1 = computeMeetupSchedule(now, shortMeal);
    expect(s1.ok).toBe(true);
    if (s1.ok) {
      expect(s1.voteDeadlineAt).toBe(shortMeal - 15 * 60_000);
      expect(s1.expiresAt).toBe(shortMeal + 24 * 3600_000);
    }

    // Meal in 48 hours -> deadline capped at createdAt + 24h
    const longMeal = now + 48 * 3600_000;
    const s2 = computeMeetupSchedule(now, longMeal);
    expect(s2.ok).toBe(true);
    if (s2.ok) {
      expect(s2.voteDeadlineAt).toBe(now + 24 * 3600_000);
      expect(s2.expiresAt).toBe(longMeal + 24 * 3600_000);
    }
  });

  it('sanitizes public candidates strictly stripping private wish/entry fields and honors MEETUP_ENABLED gate', () => {
    const cleaned = sanitizeMeetupCandidates(SAMPLE_CANDIDATES);
    expect(cleaned).toHaveLength(3);
    const serialized = JSON.stringify(cleaned);
    expect(serialized).not.toContain('私密备忘');
    expect(serialized).not.toContain('小红书闺蜜');
    expect(serialized).not.toContain('个人吐槽');
    expect(serialized).not.toContain('加半份雪菜');
    expect(cleaned[0].shopName).toBe('阿娘面馆');
    expect(cleaned[0].recommendedNoodle).toBe('黄鱼面');

    expect(isMeetupFeatureEnabled(undefined)).toBe(true);
    expect(isMeetupFeatureEnabled('1')).toBe(true);
    expect(isMeetupFeatureEnabled('0')).toBe(false);
    expect(isMeetupFeatureEnabled('false')).toBe(false);
  });

  it('runs complete AC23 anonymous voting, idempotency, tie-decision, late-vote rejection & revoke on Node SQLite', () => {
    const db = makeNodeDb();
    const t0 = Date.UTC(2026, 5, 15, 10, 0, 0);
    const mealAt = t0 + 3 * 3600_000;

    // Candidate count validation (<2 rejected)
    const tooFew = createMeetupNode(db, 'org-1', { title: '太少', mealAt, candidates: [SAMPLE_CANDIDATES[0]] }, t0);
    expect(tooFew.ok).toBe(false);

    // Create valid meetup
    const created = createMeetupNode(
      db,
      'org-1',
      { title: '周五约面', area: '静安寺', mealAt, budgetHint: '¥40左右', candidates: SAMPLE_CANDIDATES },
      t0
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const ev = created.data;
    expect(ev.status).toBe('voting');
    expect(ev.locked).toBe(false);
    expect(ev.shareToken).toBeTruthy();

    // Wrong shareToken rejected with 403
    const badGet = getMeetupPublicNode(db, ev.id, { shareToken: 'wrong-token', now: t0 + 1000 });
    expect(badGet.ok).toBe(false);
    if (!badGet.ok) expect(badGet.status).toBe(403);

    // Anonymous Friend A double-clicks vote for c1 -> idempotent single vote + locks event
    const voterA = 'browser-a-credential-123456';
    const vA1 = voteMeetupNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterA, candidateId: 'c1', now: t0 + 5000 });
    const vA2 = voteMeetupNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterA, candidateId: 'c1', now: t0 + 6000 });
    expect(vA1.ok && vA2.ok).toBe(true);
    if (vA2.ok) {
      expect(vA2.data.totalVoters).toBe(1);
      expect(vA2.data.voteCounts).toEqual({ c1: 1, c2: 0, c3: 0 });
      expect(vA2.data.locked).toBe(true);
      expect(vA2.data.myVoteCandidateId).toBe('c1');
      // Public payload must NEVER expose voter tokens/hashes or private memos
      const rawJson = JSON.stringify(vA2.data);
      expect(rawJson).not.toContain(voterA);
      expect(rawJson).not.toContain('私密备忘');
    }

    // Anonymous Friend A changes vote from c1 -> c2 (total stays 1!)
    const vAChange = voteMeetupNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterA, candidateId: 'c2', now: t0 + 7000 });
    expect(vAChange.ok).toBe(true);
    if (vAChange.ok) {
      expect(vAChange.data.totalVoters).toBe(1);
      expect(vAChange.data.voteCounts).toEqual({ c1: 0, c2: 1, c3: 0 });
      expect(vAChange.data.myVoteCandidateId).toBe('c2');
    }

    // Anonymous Friend B votes c1 -> tie 1-1 visible consistently across both browsers
    const voterB = 'browser-b-credential-654321';
    const vB = voteMeetupNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterB, candidateId: 'c1', now: t0 + 8000 });
    expect(vB.ok).toBe(true);
    const viewByA = getMeetupPublicNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterA, now: t0 + 9000 });
    const viewByB = getMeetupPublicNode(db, ev.id, { shareToken: ev.shareToken, voterToken: voterB, now: t0 + 9000 });
    expect(viewByA.ok && viewByB.ok).toBe(true);
    if (viewByA.ok && viewByB.ok) {
      expect(viewByA.data.voteCounts).toEqual({ c1: 1, c2: 1, c3: 0 });
      expect(viewByB.data.voteCounts).toEqual({ c1: 1, c2: 1, c3: 0 });
      expect(viewByA.data.myVoteCandidateId).toBe('c2');
      expect(viewByB.data.myVoteCandidateId).toBe('c1');
    }

    // Non-organizer rejected with 403 on close/decide/revoke
    const hijackClose = closeMeetupVotingNode(db, ev.id, 'other-user', t0 + 10_000);
    expect(!hijackClose.ok && hijackClose.status === 403).toBe(true);
    const hijackDecide = decideMeetupNode(db, ev.id, 'other-user', 'c1', t0 + 10_000);
    expect(!hijackDecide.ok && hijackDecide.status === 403).toBe(true);
    const hijackRevoke = revokeMeetupNode(db, ev.id, 'other-user', t0 + 10_000);
    expect(!hijackRevoke.ok && hijackRevoke.status === 403).toBe(true);

    // Organizer closes voting early -> late vote rejected with 409
    const closed = closeMeetupVotingNode(db, ev.id, 'org-1', t0 + 11_000);
    expect(closed.ok && closed.data.status === 'pending_decision').toBe(true);
    const lateVoteAfterClose = voteMeetupNode(db, ev.id, {
      shareToken: ev.shareToken,
      voterToken: 'browser-c-late-123456',
      candidateId: 'c3',
      now: t0 + 12_000,
    });
    expect(!lateVoteAfterClose.ok && lateVoteAfterClose.status === 409).toBe(true);

    // Organizer resolves 1-1 tie by choosing c1 -> decided; late vote still rejected with 409
    const decided = decideMeetupNode(db, ev.id, 'org-1', 'c1', t0 + 13_000);
    expect(decided.ok && decided.data.status === 'decided' && decided.data.decidedCandidateId === 'c1').toBe(true);
    const lateAfterDecide = voteMeetupNode(db, ev.id, {
      shareToken: ev.shareToken,
      voterToken: voterA,
      candidateId: 'c3',
      now: t0 + 14_000,
    });
    expect(!lateAfterDecide.ok && lateAfterDecide.status === 409).toBe(true);

    // Organizer's list shows decided summary
    const mine = listMyMeetupsNode(db, 'org-1', t0 + 15_000);
    expect(mine).toHaveLength(1);
    expect(mine[0].decidedShopName).toBe('阿娘面馆');

    // Organizer revokes -> votes & candidates purged, old link shows ended notice only
    const revoked = revokeMeetupNode(db, ev.id, 'org-1', t0 + 16_000);
    expect(revoked.ok && revoked.data.status === 'revoked' && revoked.data.candidates.length === 0).toBe(true);
    const afterRevokeView = getMeetupPublicNode(db, ev.id, { shareToken: ev.shareToken, now: t0 + 17_000 });
    expect(afterRevokeView.ok).toBe(true);
    if (afterRevokeView.ok) {
      expect(afterRevokeView.data.status).toBe('revoked');
      expect(afterRevokeView.data.candidates).toEqual([]);
      expect(afterRevokeView.data.totalVoters).toBe(0);
    }
  });

  it('rejects malformed optional fields before inserting a meetup on D1', async () => {
    const sqlite = makeWorkerDb();
    const d1 = createSqliteD1Shim(sqlite);
    const now = Date.UTC(2026, 5, 15, 10);
    for (const field of ['title', 'area', 'budgetHint']) {
      const result = await createMeetupD1(d1, 'host', {
        [field]: 123, mealAt: now + 3600_000, candidates: SAMPLE_CANDIDATES,
      }, now);
      expect(result).toMatchObject({ ok: false, status: 400 });
    }
    expect(await listMyMeetupsD1(d1, 'host', now)).toEqual([]);
    sqlite.close();
  });

  it('persists the meetup area and budget for guests on the deployed D1 schema', async () => {
    const sqlite = makeWorkerDb();
    const d1 = createSqliteD1Shim(sqlite);
    const now = Date.UTC(2026, 5, 15, 10);
    const created = await createMeetupD1(d1, 'host', {
      area: ' 静安寺 ', budgetHint: ' ¥40左右 ', mealAt: now + 3600_000,
      candidates: SAMPLE_CANDIDATES,
    }, now);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { id, shareToken } = created.data;
    const guest = await getMeetupPublicD1(d1, id, { shareToken, now });
    expect(guest).toMatchObject({
      ok: true, data: { area: '静安寺', budgetHint: '¥40左右', isOrganizer: false },
    });
    sqlite.close();
  });

  it('allows voting without area or budget on D1 and cleans up expired events', async () => {
    const sqlite = makeWorkerDb();
    const d1 = createSqliteD1Shim(sqlite);
    const t0 = Date.UTC(2026, 5, 15, 10, 0, 0);
    const mealAt = t0 + 2 * 3600_000;

    const created = await createMeetupD1(
      d1,
      'org-d1',
      { title: 'D1 约面', mealAt, candidates: SAMPLE_CANDIDATES.slice(0, 2) },
      t0
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const ev = created.data;

    expect(ev.area).toBeUndefined();
    expect(ev.budgetHint).toBeUndefined();
    const mine = await listMyMeetupsD1(d1, 'org-d1', t0);
    expect(mine[0].area).toBeUndefined();

    // Anonymous vote & change
    const v1 = await voteMeetupD1(d1, ev.id, {
      shareToken: ev.shareToken,
      voterToken: 'd1-voter-token-0001',
      candidateId: 'c1',
      now: t0 + 1000,
    });
    expect(v1.ok && v1.data.totalVoters === 1).toBe(true);
    const changed = await voteMeetupD1(d1, ev.id, {
      shareToken: ev.shareToken, voterToken: 'd1-voter-token-0001',
      candidateId: 'c2', now: t0 + 1500,
    });
    expect(changed).toMatchObject({
      ok: true, data: { totalVoters: 1, voteCounts: { c1: 0, c2: 1 } },
    });

    // Zero-vote / active decide allowed for organizer
    const decided = await decideMeetupD1(d1, ev.id, 'org-d1', 'c2', t0 + 2000);
    expect(decided.ok && decided.data.status === 'decided' && decided.data.decidedCandidateId === 'c2').toBe(true);

    // Past mealAt + 24h -> expired and lazily purges votes + candidate snapshots!
    const afterExpiry = await getMeetupPublicD1(d1, ev.id, {
      shareToken: ev.shareToken,
      now: mealAt + 24 * 3600_000 + 1000,
    });
    expect(afterExpiry.ok).toBe(true);
    if (afterExpiry.ok) {
      expect(afterExpiry.data.status).toBe('expired');
      expect(afterExpiry.data.candidates).toEqual([]);
      expect(afterExpiry.data.totalVoters).toBe(0);
    }

    // Verify lazy cleanup actually deleted votes in DB
    const remainingVotes = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM meetup_votes WHERE event_id = ?')
      .get(ev.id) as { cnt: number };
    expect(remainingVotes.cnt).toBe(0);

    // Also verify Worker closeVoting + revoke path works cleanly
    const created2 = await createMeetupD1(
      d1,
      'org-d1',
      { title: 'D1 撤销测试', mealAt, candidates: SAMPLE_CANDIDATES.slice(0, 2) },
      t0
    );
    expect(created2.ok).toBe(true);
    if (created2.ok) {
      const closed2 = await closeMeetupVotingD1(d1, created2.data.id, 'org-d1', t0 + 5000);
      expect(closed2.ok && closed2.data.status === 'pending_decision').toBe(true);
      const rev2 = await revokeMeetupD1(d1, created2.data.id, 'org-d1', t0 + 6000);
      expect(rev2.ok && rev2.data.status === 'revoked').toBe(true);
    }
    sqlite.close();
  });
});
