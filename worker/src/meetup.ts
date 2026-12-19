export type MeetupEventStatus =
  | 'voting'
  | 'pending_decision'
  | 'decided'
  | 'revoked'
  | 'expired';

export interface MeetupCandidateSnapshot {
  id: string;
  shopName: string;
  poiId?: string;
  address?: string;
  area?: string;
  city?: string;
  lat?: number;
  lng?: number;
  recommendedNoodle?: string;
  refCost?: number;
  refOpenTime?: string;
  amapRating?: number;
}

export interface MeetupEventPublic {
  id: string;
  title: string;
  area?: string;
  mealAt: number;
  budgetHint?: string;
  voteDeadlineAt: number;
  expiresAt: number;
  status: MeetupEventStatus;
  locked: boolean;
  candidates: MeetupCandidateSnapshot[];
  voteCounts: Record<string, number>;
  totalVoters: number;
  myVoteCandidateId?: string | null;
  decidedCandidateId?: string | null;
  decidedAt?: number | null;
  revokedAt?: number | null;
  createdAt: number;
  isOrganizer: boolean;
  shareToken?: string;
}

export interface MeetupEventSummary {
  id: string;
  title: string;
  area?: string;
  mealAt: number;
  voteDeadlineAt: number;
  expiresAt: number;
  status: MeetupEventStatus;
  candidateCount: number;
  totalVoters: number;
  decidedShopName?: string;
  shareToken: string;
  createdAt: number;
}

export interface MeetupServiceError {
  ok: false;
  status: number;
  error: string;
}

export type MeetupServiceResult<T> = { ok: true; data: T } | MeetupServiceError;

export const MEETUP_MIN_CANDIDATES = 2;
export const MEETUP_MAX_CANDIDATES = 5;
export const MEETUP_MIN_LEAD_MS = 15 * 60_000; // 15 minutes
export const MEETUP_MAX_VOTE_WINDOW_MS = 24 * 60 * 60_000; // 24 hours
export const MEETUP_EXPIRY_AFTER_MEAL_MS = 24 * 60 * 60_000; // mealAt + 24h

export function isMeetupFeatureEnabled(flag?: string): boolean {
  if (!flag) return true;
  const norm = flag.trim().toLowerCase();
  return norm !== '0' && norm !== 'false' && norm !== 'off';
}

export function computeMeetupSchedule(
  createdAt: number,
  mealAt: number
): { ok: true; voteDeadlineAt: number; expiresAt: number } | { ok: false; error: string } {
  if (!Number.isFinite(mealAt) || !Number.isFinite(createdAt)) {
    return { ok: false, error: '请选择有效的约饭时间' };
  }
  if (mealAt - createdAt <= MEETUP_MIN_LEAD_MS) {
    return {
      ok: false,
      error: '距离开饭时间不足 15 分钟，已错过投票窗口，建议直接用「复制约饭」定店哦～',
    };
  }
  // Cap reasonable future horizon to 30 days
  if (mealAt - createdAt > 30 * 24 * 60 * 60_000) {
    return { ok: false, error: '约饭时间请选择 30 天以内哦' };
  }
  const voteDeadlineAt = Math.min(createdAt + MEETUP_MAX_VOTE_WINDOW_MS, mealAt - MEETUP_MIN_LEAD_MS);
  const expiresAt = mealAt + MEETUP_EXPIRY_AFTER_MEAL_MS;
  return { ok: true, voteDeadlineAt, expiresAt };
}

export function resolveMeetupStatus(
  row: {
    status: string;
    voteDeadlineAt: number;
    expiresAt: number;
    revokedAt: number | null;
    decidedAt: number | null;
    decidedCandidateId: string | null;
  },
  now = Date.now()
): MeetupEventStatus {
  if (row.revokedAt !== null || row.status === 'revoked') return 'revoked';
  if (now >= row.expiresAt || row.status === 'expired') return 'expired';
  if (row.decidedCandidateId || row.decidedAt !== null || row.status === 'decided') return 'decided';
  if (row.status === 'pending_decision' || now >= row.voteDeadlineAt) return 'pending_decision';
  return 'voting';
}

/**
 * Strictly picks ONLY public shop fields for meetup cards.
 * Never allows private wish memos, recommend reasons, personal notes, or nextOrderReminder.
 */
export function sanitizeMeetupCandidates(raw: unknown): MeetupCandidateSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: MeetupCandidateSnapshot[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && out.length < MEETUP_MAX_CANDIDATES; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const shopName = typeof obj.shopName === 'string' ? obj.shopName.trim().slice(0, 48) : '';
    if (!shopName) continue;

    const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 40) : `cand-${i + 1}`;
    const id = seenIds.has(rawId) ? `cand-${i + 1}-${out.length + 1}` : rawId;
    seenIds.add(id);

    const snap: MeetupCandidateSnapshot = { id, shopName };
    if (typeof obj.poiId === 'string' && obj.poiId.trim()) snap.poiId = obj.poiId.trim().slice(0, 64);
    if (typeof obj.address === 'string' && obj.address.trim()) snap.address = obj.address.trim().slice(0, 120);
    if (typeof obj.area === 'string' && obj.area.trim()) snap.area = obj.area.trim().slice(0, 40);
    if (typeof obj.city === 'string' && obj.city.trim()) snap.city = obj.city.trim().slice(0, 32);
    if (typeof obj.lat === 'number' && Number.isFinite(obj.lat)) snap.lat = Number(obj.lat.toFixed(6));
    if (typeof obj.lng === 'number' && Number.isFinite(obj.lng)) snap.lng = Number(obj.lng.toFixed(6));
    if (typeof obj.recommendedNoodle === 'string' && obj.recommendedNoodle.trim()) {
      snap.recommendedNoodle = obj.recommendedNoodle.trim().slice(0, 40);
    }
    if (typeof obj.refCost === 'number' && Number.isFinite(obj.refCost) && obj.refCost > 0) {
      snap.refCost = Math.round(obj.refCost);
    }
    if (typeof obj.refOpenTime === 'string' && obj.refOpenTime.trim()) {
      snap.refOpenTime = obj.refOpenTime.trim().slice(0, 60);
    }
    if (typeof obj.amapRating === 'number' && Number.isFinite(obj.amapRating) && obj.amapRating > 0) {
      snap.amapRating = Number(obj.amapRating.toFixed(1));
    }

    out.push(snap);
  }
  return out;
}

export function generateSecureMeetupToken(byteLen = 18): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function hashMeetupVoterToken(eventId: string, voterToken: string): Promise<string> {
  const data = new TextEncoder().encode(`men-note-meetup-v4:${eventId}:${voterToken.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function safeTokenEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

interface MeetupRowD1 {
  id: string;
  organizer_user_id: string;
  share_token: string;
  title: string;
  area: string;
  meal_at: number;
  budget_text: string;
  vote_deadline_at: number;
  expires_at: number;
  status: string;
  locked_at: number | null;
  candidates_json: string;
  decided_candidate_id: string | null;
  decided_at: number | null;
  revoked_at: number | null;
  created_at: number;
  updated_at: number;
}

function parseCandidatesJson(raw: string): MeetupCandidateSnapshot[] {
  try {
    return sanitizeMeetupCandidates(JSON.parse(raw || '[]'));
  } catch {
    return [];
  }
}

async function buildPublicEventD1(
  db: D1Database,
  row: MeetupRowD1,
  opts: { isOrganizer: boolean; voterToken?: string; now: number }
): Promise<MeetupEventPublic> {
  const status = resolveMeetupStatus(
    {
      status: row.status,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      decidedAt: row.decided_at,
      decidedCandidateId: row.decided_candidate_id,
    },
    opts.now
  );

  // Lazy expiry cleanup: strip votes & candidate snapshots once expired
  if (status === 'expired' && (row.status !== 'expired' || row.candidates_json !== '[]')) {
    await Promise.all([
      db.prepare('DELETE FROM meetup_votes WHERE event_id = ?').bind(row.id).run().catch(() => undefined),
      db
        .prepare("UPDATE meetup_events SET status = 'expired', candidates_json = '[]', updated_at = ? WHERE id = ?")
        .bind(opts.now, row.id)
        .run()
        .catch(() => undefined),
    ]);
  }

  // Revoked or expired: return minimal ended notice without exposing candidates or votes
  if (status === 'revoked' || status === 'expired') {
    return {
      id: row.id,
      title: row.title,
      area: row.area || undefined,
      mealAt: row.meal_at,
      budgetHint: undefined,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      status,
      locked: true,
      candidates: [],
      voteCounts: {},
      totalVoters: 0,
      myVoteCandidateId: null,
      decidedCandidateId: null,
      decidedAt: null,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
      isOrganizer: opts.isOrganizer,
      shareToken: undefined,
    };
  }

  const candidates = parseCandidatesJson(row.candidates_json);
  const countsRes = await db
    .prepare('SELECT candidate_id, COUNT(*) AS cnt FROM meetup_votes WHERE event_id = ? GROUP BY candidate_id')
    .bind(row.id)
    .all<{ candidate_id: string; cnt: number }>();

  const voteCounts: Record<string, number> = {};
  for (const c of candidates) voteCounts[c.id] = 0;
  let totalVoters = 0;
  for (const r of countsRes.results ?? []) {
    const cnt = Number(r.cnt ?? 0);
    if (r.candidate_id in voteCounts) {
      voteCounts[r.candidate_id] = cnt;
    }
    totalVoters += cnt;
  }

  let myVoteCandidateId: string | null = null;
  if (opts.voterToken && opts.voterToken.trim().length >= 8) {
    const hash = await hashMeetupVoterToken(row.id, opts.voterToken);
    const mine = await db
      .prepare('SELECT candidate_id FROM meetup_votes WHERE event_id = ? AND voter_token_hash = ? LIMIT 1')
      .bind(row.id, hash)
      .first<{ candidate_id: string }>();
    myVoteCandidateId = mine?.candidate_id ?? null;
  }

  return {
    id: row.id,
    title: row.title,
    area: row.area || undefined,
    mealAt: row.meal_at,
    budgetHint: row.budget_text || undefined,
    voteDeadlineAt: row.vote_deadline_at,
    expiresAt: row.expires_at,
    status,
    locked: row.locked_at !== null || totalVoters > 0,
    candidates,
    voteCounts,
    totalVoters,
    myVoteCandidateId,
    decidedCandidateId: row.decided_candidate_id,
    decidedAt: row.decided_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    isOrganizer: opts.isOrganizer,
    shareToken: opts.isOrganizer ? row.share_token : undefined,
  };
}

export async function createMeetupD1(
  db: D1Database,
  organizerUserId: string,
  input: {
    title?: string;
    area?: string;
    mealAt?: number;
    budgetHint?: string;
    candidates?: unknown;
  },
  now = Date.now()
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const candidates = sanitizeMeetupCandidates(input.candidates);
  if (candidates.length < MEETUP_MIN_CANDIDATES || candidates.length > MEETUP_MAX_CANDIDATES) {
    return {
      ok: false,
      status: 400,
      error: `请选择 ${MEETUP_MIN_CANDIDATES}～${MEETUP_MAX_CANDIDATES} 家候选面馆发起投票`,
    };
  }

  const mealAt = Number(input.mealAt);
  const schedule = computeMeetupSchedule(now, mealAt);
  if (!schedule.ok) {
    return { ok: false, status: 400, error: schedule.error };
  }

  const fields = [input.title, input.area, input.budgetHint];
  if (fields.some((value) => value != null && typeof value !== 'string')) {
    return { ok: false, status: 400, error: '约饭标题、区域和预算应为文本' };
  }
  const title = (input.title ?? '').trim().slice(0, 48) || '面友约饭投票';
  const area = (input.area ?? '').trim().slice(0, 40);
  const budgetHint = (input.budgetHint ?? '').trim().slice(0, 32);
  const id = `mtp_${generateSecureMeetupToken(10)}`;
  const shareToken = generateSecureMeetupToken(18);
  const candidatesJson = JSON.stringify(candidates);

  await db
    .prepare(
      `INSERT INTO meetup_events (
         id, organizer_user_id, share_token, title, area, meal_at, budget_text,
         vote_deadline_at, expires_at, status, locked_at, candidates_json,
         decided_candidate_id, decided_at, revoked_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'voting', NULL, ?, NULL, NULL, NULL, ?, ?)`
    )
    .bind(
      id,
      organizerUserId,
      shareToken,
      title,
      area,
      mealAt,
      budgetHint,
      schedule.voteDeadlineAt,
      schedule.expiresAt,
      candidatesJson,
      now,
      now
    )
    .run();

  const row: MeetupRowD1 = {
    id,
    organizer_user_id: organizerUserId,
    share_token: shareToken,
    title,
    area,
    meal_at: mealAt,
    budget_text: budgetHint,
    vote_deadline_at: schedule.voteDeadlineAt,
    expires_at: schedule.expiresAt,
    status: 'voting',
    locked_at: null,
    candidates_json: candidatesJson,
    decided_candidate_id: null,
    decided_at: null,
    revoked_at: null,
    created_at: now,
    updated_at: now,
  };

  return {
    ok: true,
    data: await buildPublicEventD1(db, row, { isOrganizer: true, now }),
  };
}

export async function listMyMeetupsD1(
  db: D1Database,
  organizerUserId: string,
  now = Date.now()
): Promise<MeetupEventSummary[]> {
  const rowsRes = await db
    .prepare('SELECT * FROM meetup_events WHERE organizer_user_id = ? ORDER BY created_at DESC LIMIT 20')
    .bind(organizerUserId)
    .all<MeetupRowD1>();

  const out: MeetupEventSummary[] = [];
  for (const row of rowsRes.results ?? []) {
    const status = resolveMeetupStatus(
      {
        status: row.status,
        voteDeadlineAt: row.vote_deadline_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        decidedAt: row.decided_at,
        decidedCandidateId: row.decided_candidate_id,
      },
      now
    );
    const candidates = status === 'revoked' || status === 'expired' ? [] : parseCandidatesJson(row.candidates_json);
    const cntRow =
      status === 'revoked' || status === 'expired'
        ? { cnt: 0 }
        : await db
            .prepare('SELECT COUNT(*) AS cnt FROM meetup_votes WHERE event_id = ?')
            .bind(row.id)
            .first<{ cnt: number }>();

    const decidedShop = row.decided_candidate_id
      ? candidates.find((c) => c.id === row.decided_candidate_id)?.shopName
      : undefined;

    out.push({
      id: row.id,
      title: row.title,
      area: row.area || undefined,
      mealAt: row.meal_at,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      status,
      candidateCount: candidates.length,
      totalVoters: Number(cntRow?.cnt ?? 0),
      decidedShopName: decidedShop,
      shareToken: row.share_token,
      createdAt: row.created_at,
    });
  }
  return out;
}

export async function getMeetupPublicD1(
  db: D1Database,
  eventId: string,
  opts: { shareToken?: string; viewerUserId?: string; voterToken?: string; now?: number }
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const now = opts.now ?? Date.now();
  const row = await db
    .prepare('SELECT * FROM meetup_events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<MeetupRowD1>();
  if (!row) {
    return { ok: false, status: 404, error: '约饭活动不存在或已清理' };
  }

  const isOrganizer = Boolean(opts.viewerUserId && opts.viewerUserId === row.organizer_user_id);
  const tokenOk = safeTokenEqual(opts.shareToken, row.share_token);
  if (!isOrganizer && !tokenOk) {
    return { ok: false, status: 403, error: '约饭链接凭证无效，请联系发起人重新分享' };
  }

  return {
    ok: true,
    data: await buildPublicEventD1(db, row, {
      isOrganizer,
      voterToken: opts.voterToken,
      now,
    }),
  };
}

export async function voteMeetupD1(
  db: D1Database,
  eventId: string,
  input: {
    shareToken?: string;
    voterToken?: string;
    candidateId?: string;
    viewerUserId?: string;
    now?: number;
  }
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const now = input.now ?? Date.now();
  const row = await db
    .prepare('SELECT * FROM meetup_events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<MeetupRowD1>();
  if (!row) {
    return { ok: false, status: 404, error: '约饭活动不存在或已清理' };
  }

  const isOrganizer = Boolean(input.viewerUserId && input.viewerUserId === row.organizer_user_id);
  const tokenOk = safeTokenEqual(input.shareToken, row.share_token);
  if (!isOrganizer && !tokenOk) {
    return { ok: false, status: 403, error: '投票链接凭证无效' };
  }

  const voterToken = (input.voterToken || '').trim();
  if (voterToken.length < 8 || voterToken.length > 128) {
    return { ok: false, status: 400, error: '缺少有效投票凭证，请刷新页面后重试' };
  }

  const status = resolveMeetupStatus(
    {
      status: row.status,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      decidedAt: row.decided_at,
      decidedCandidateId: row.decided_candidate_id,
    },
    now
  );
  if (status !== 'voting') {
    const msg =
      status === 'decided'
        ? '发起人已确认最终面馆，投票已结束'
        : status === 'revoked'
          ? '该约饭活动已被发起人撤销'
          : status === 'expired'
            ? '该约饭链接已过期失效'
            : '投票已截止，等待发起人最终定店';
    return { ok: false, status: 409, error: msg };
  }

  const candidates = parseCandidatesJson(row.candidates_json);
  const candidateId = (input.candidateId || '').trim();
  if (!candidates.some((c) => c.id === candidateId)) {
    return { ok: false, status: 400, error: '所选候选面馆无效' };
  }

  const voterHash = await hashMeetupVoterToken(row.id, voterToken);

  await db
    .prepare(
      `INSERT INTO meetup_votes (event_id, voter_token_hash, candidate_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(event_id, voter_token_hash)
       DO UPDATE SET candidate_id = excluded.candidate_id, updated_at = excluded.updated_at`
    )
    .bind(row.id, voterHash, candidateId, now, now)
    .run();

  if (row.locked_at === null) {
    await db
      .prepare('UPDATE meetup_events SET locked_at = COALESCE(locked_at, ?), updated_at = ? WHERE id = ?')
      .bind(now, now, row.id)
      .run();
    row.locked_at = now;
  }

  return {
    ok: true,
    data: await buildPublicEventD1(db, row, {
      isOrganizer,
      voterToken,
      now,
    }),
  };
}

export async function closeMeetupVotingD1(
  db: D1Database,
  eventId: string,
  organizerUserId: string,
  now = Date.now()
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const row = await db
    .prepare('SELECT * FROM meetup_events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<MeetupRowD1>();
  if (!row) return { ok: false, status: 404, error: '约饭活动不存在' };
  if (row.organizer_user_id !== organizerUserId) {
    return { ok: false, status: 403, error: '只有活动发起人可以提前截止投票' };
  }

  const status = resolveMeetupStatus(
    {
      status: row.status,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      decidedAt: row.decided_at,
      decidedCandidateId: row.decided_candidate_id,
    },
    now
  );
  if (status === 'revoked' || status === 'expired' || status === 'decided') {
    return { ok: false, status: 409, error: '当前活动状态已结束，无法截止投票' };
  }

  const effectiveDeadline = Math.min(row.vote_deadline_at, now);
  await db
    .prepare("UPDATE meetup_events SET status = 'pending_decision', vote_deadline_at = ?, updated_at = ? WHERE id = ?")
    .bind(effectiveDeadline, now, row.id)
    .run();

  row.status = 'pending_decision';
  row.vote_deadline_at = effectiveDeadline;
  row.updated_at = now;

  return { ok: true, data: await buildPublicEventD1(db, row, { isOrganizer: true, now }) };
}

export async function decideMeetupD1(
  db: D1Database,
  eventId: string,
  organizerUserId: string,
  candidateId: string,
  now = Date.now()
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const row = await db
    .prepare('SELECT * FROM meetup_events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<MeetupRowD1>();
  if (!row) return { ok: false, status: 404, error: '约饭活动不存在' };
  if (row.organizer_user_id !== organizerUserId) {
    return { ok: false, status: 403, error: '只有活动发起人可以确认最终定店' };
  }

  const status = resolveMeetupStatus(
    {
      status: row.status,
      voteDeadlineAt: row.vote_deadline_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      decidedAt: row.decided_at,
      decidedCandidateId: row.decided_candidate_id,
    },
    now
  );
  if (status === 'revoked' || status === 'expired') {
    return { ok: false, status: 409, error: '该活动已撤销或过期，无法定店' };
  }

  const candidates = parseCandidatesJson(row.candidates_json);
  const cleanCand = (candidateId || '').trim();
  if (!candidates.some((c) => c.id === cleanCand)) {
    return { ok: false, status: 400, error: '请选择有效的候选面馆定店' };
  }

  await db
    .prepare(
      "UPDATE meetup_events SET status = 'decided', decided_candidate_id = ?, decided_at = ?, locked_at = COALESCE(locked_at, ?), updated_at = ? WHERE id = ?"
    )
    .bind(cleanCand, now, now, now, row.id)
    .run();

  row.status = 'decided';
  row.decided_candidate_id = cleanCand;
  row.decided_at = now;
  row.locked_at = row.locked_at ?? now;
  row.updated_at = now;

  return { ok: true, data: await buildPublicEventD1(db, row, { isOrganizer: true, now }) };
}

export async function revokeMeetupD1(
  db: D1Database,
  eventId: string,
  organizerUserId: string,
  now = Date.now()
): Promise<MeetupServiceResult<MeetupEventPublic>> {
  const row = await db
    .prepare('SELECT * FROM meetup_events WHERE id = ? LIMIT 1')
    .bind(eventId)
    .first<MeetupRowD1>();
  if (!row) return { ok: false, status: 404, error: '约饭活动不存在' };
  if (row.organizer_user_id !== organizerUserId) {
    return { ok: false, status: 403, error: '只有活动发起人可以撤销约饭活动' };
  }

  await db.prepare('DELETE FROM meetup_votes WHERE event_id = ?').bind(row.id).run();
  await db
    .prepare(
      "UPDATE meetup_events SET status = 'revoked', revoked_at = ?, candidates_json = '[]', decided_candidate_id = NULL, decided_at = NULL, updated_at = ? WHERE id = ?"
    )
    .bind(now, now, row.id)
    .run();

  row.status = 'revoked';
  row.revoked_at = now;
  row.candidates_json = '[]';
  row.decided_candidate_id = null;
  row.decided_at = null;
  row.updated_at = now;

  return { ok: true, data: await buildPublicEventD1(db, row, { isOrganizer: true, now }) };
}

export async function getUserTastePrefsD1(
  db: D1Database,
  userId: string
): Promise<{ prefs: Record<string, unknown> | null; updatedAt: number | null }> {
  const row = await db
    .prepare('SELECT prefs_json, updated_at FROM user_taste_prefs WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first<{ prefs_json: string; updated_at: number }>();
  if (!row) return { prefs: null, updatedAt: null };
  try {
    return {
      prefs: JSON.parse(row.prefs_json || '{}') as Record<string, unknown>,
      updatedAt: Number(row.updated_at ?? 0),
    };
  } catch {
    return { prefs: null, updatedAt: null };
  }
}

export async function saveUserTastePrefsD1(
  db: D1Database,
  userId: string,
  prefs: Record<string, unknown>,
  now = Date.now()
): Promise<{ prefs: Record<string, unknown>; updatedAt: number }> {
  const cleanJson = JSON.stringify(prefs);
  await db
    .prepare(
      `INSERT INTO user_taste_prefs (user_id, prefs_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id)
       DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at`
    )
    .bind(userId, cleanJson, now)
    .run();
  return { prefs, updatedAt: now };
}
