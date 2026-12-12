import { describe, expect, it } from 'vitest';
import {
  evaluateCandidateConstraints,
  isDishViolatingConstraints,
  parseConstraintsFromQuery,
} from '../worker/src/ai/constraints';
import { evaluateOpenAtMinutes, evaluateRouteArrival } from '../src/utils/openHours';
import { computeNoodleStats } from '../src/utils/stats';
import { createSeedEntries } from '../src/db/seedData';
import type { NoodleEntry } from '../src/types/noodle';

describe('PRD v3.4 R4: Sample isolation in personal statistics (AC09)', () => {
  it('counts 0 bowls, 0 spent, null avgScore, and 0 unlocked badges when only seed samples exist', () => {
    const samples = createSeedEntries();
    expect(samples.length).toBe(3);
    const stats = computeNoodleStats(samples);
    expect(stats.totalCount).toBe(0);
    expect(stats.totalSpent).toBe(0);
    expect(stats.pricedCount).toBe(0);
    expect(stats.avgScore).toBeNull();
    expect(stats.badges.filter((b) => b.unlocked)).toHaveLength(0);
    expect(stats.redList).toHaveLength(0);
    expect(stats.blackList).toHaveLength(0);
  });

  it('counts only real entries when samples and trashed items coexist, handling 0-yuan gift meals', () => {
    const samples = createSeedEntries();
    const realEntry: NoodleEntry = {
      id: 'real-1',
      noodleName: '柚子盐拉面',
      shopName: '木桥面馆·河西店',
      isHomemade: false,
      category: 'ramen',
      overallScore: 4.5,
      revisit: 'must',
      tags: ['清汤'],
      price: 0, // explicit 0 yuan gift meal counts as recorded
      eatenAt: '2026-01-11',
      note: '清清爽爽的一碗',
      photos: [],
      useFilmFilter: true,
      isSample: false,
      createdAt: 1000,
      updatedAt: 1000,
    };
    const trashedEntry: NoodleEntry = {
      ...realEntry,
      id: 'trashed-1',
      price: 38,
      trashedAt: 2000,
    };

    const stats = computeNoodleStats([...samples, realEntry, trashedEntry]);
    expect(stats.totalCount).toBe(1);
    expect(stats.pricedCount).toBe(1);
    expect(stats.totalSpent).toBe(0);
    expect(stats.avgScore).toBe(4.5);
    expect(stats.badges.find((b) => b.id === 'first-bowl')?.unlocked).toBe(true);
    expect(stats.badges.find((b) => b.id === 'five-star')?.unlocked).toBe(false);
  });
});

describe('PRD v3.4 R7: Negation-safe AI constraint parsing & strict candidate audit (AC13)', () => {
  it('parses negations before positive flavor words so "不吃辣" never becomes prefer_spicy', () => {
    const constraints = parseConstraintsFromQuery(
      '不吃辣，不要香菜，30 元以内，现在营业，最好能走过去',
      '12:00'
    );
    expect(constraints.find((c) => c.kind === 'no_spicy')?.hard).toBe(true);
    expect(constraints.find((c) => c.kind === 'prefer_spicy')).toBeUndefined();
    expect(constraints.find((c) => c.kind === 'avoid_ingredient')?.value).toBe('香菜');
    expect(constraints.find((c) => c.kind === 'max_price')).toMatchObject({
      hard: true,
      value: 30,
    });
    expect(constraints.find((c) => c.kind === 'open_at')).toMatchObject({
      hard: true,
      value: '12:00',
    });
    expect(constraints.find((c) => c.kind === 'max_walk_min')).toMatchObject({
      hard: false,
    });
  });

  it('distinguishes soft budget ("30元左右") from hard ceiling ("30元以内")', () => {
    const soft = parseConstraintsFromQuery('30元左右清淡一点的面');
    expect(soft.find((c) => c.kind === 'max_price')).toMatchObject({
      hard: false,
      value: 30,
    });
    const hard = parseConstraintsFromQuery('不超过30块，步行15分钟内');
    expect(hard.find((c) => c.kind === 'max_price')).toMatchObject({
      hard: true,
      value: 30,
    });
    expect(hard.find((c) => c.kind === 'max_walk_min')).toMatchObject({
      hard: true,
      value: 15,
    });
  });

  it('matches PRD §4.7.3 4-shop acceptance fixture exactly at 12:00', () => {
    const constraints = parseConstraintsFromQuery('不吃辣，30 元以内，现在营业', '12:00');

    // Shop 1: ¥24, open, explicit non-spicy dish -> verified
    const shop1 = evaluateCandidateConstraints(
      {
        id: 's1',
        title: '木桥清汤面馆',
        category: '美食:面馆',
        distance: 320,
        cost: 24,
        openTime: '10:30-21:00',
        tags: ['清汤', '阳春面'],
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(shop1.bucket).toBe('verified');
    expect(shop1.eligible).toBe(true);

    // Shop 2: ¥60 -> excluded
    const shop2 = evaluateCandidateConstraints(
      {
        id: 's2',
        title: '精致清汤拉面',
        category: '美食:拉面',
        distance: 200,
        cost: 60,
        openTime: '11:00-21:00',
        tags: ['清汤'],
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(shop2.bucket).toBe('excluded');
    expect(shop2.eligible).toBe(false);

    // Shop 3: closed at 10:00 -> excluded
    const shop3 = evaluateCandidateConstraints(
      {
        id: 's3',
        title: '早市清汤素面',
        category: '美食:面馆',
        distance: 150,
        cost: 18,
        openTime: '06:00-10:00',
        tags: ['素面'],
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(shop3.bucket).toBe('excluded');

    // Shop 4: ¥25, open, spicy status unknown -> pending (NOT verified!)
    const shop4 = evaluateCandidateConstraints(
      {
        id: 's4',
        title: '街角老面馆',
        category: '美食:小吃快餐',
        distance: 280,
        cost: 25,
        openTime: '10:00-21:00',
        tags: ['面馆'],
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(shop4.bucket).toBe('pending');
    expect(shop4.missingChecks).toContain('需向店家确认能否无辣');

    // Dish violation sanitizer catches hallucinated spicy dish
    expect(isDishViolatingConstraints('招牌香辣小面', constraints)).toBe(true);
    expect(isDishViolatingConstraints('招牌柚子盐清汤拉面', constraints)).toBe(false);
  });

  it('never fakes walk-time verification from straight-line distance', () => {
    const constraints = parseConstraintsFromQuery('步行15分钟内');
    const withoutRoute = evaluateCandidateConstraints(
      {
        id: 'w1',
        title: '附近面馆',
        category: '面馆',
        distance: 100, // even 100m straight line must NOT pass without real route check
        cost: 25,
        openTime: '10:00-22:00',
        tags: [],
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(withoutRoute.bucket).toBe('pending');
    expect(withoutRoute.missingChecks).toContain('步行耗时待确认');

    const withRoute = evaluateCandidateConstraints(
      {
        id: 'w1',
        title: '附近面馆',
        category: '面馆',
        distance: 900,
        cost: 25,
        openTime: '10:00-22:00',
        tags: [],
        verifiedWalkMin: 12,
      },
      constraints,
      { localTime: '12:00' }
    );
    expect(withRoute.bucket).toBe('verified');
  });
});

describe('PRD v3.4 R7: Arrival ETA and closing-time calculator (AC14)', () => {
  it('shows closing soon warning when departing 20:35, walking 18m, closing 21:00', () => {
    const dep = new Date(2026, 0, 10, 20, 35, 0);
    const ev = evaluateRouteArrival('11:00-21:00', 18, dep);
    expect(ev.status).toBe('closing_soon');
    expect(ev.etaLabel).toBe('20:53');
    expect(ev.minutesUntilClose).toBe(7);
    expect(ev.headline).toContain('20:53');
    expect(ev.headline).toContain('7 分钟');
  });

  it('marks arriving exactly at 21:00 closing time as closed', () => {
    const dep = new Date(2026, 0, 10, 20, 42, 0);
    const ev = evaluateRouteArrival('11:00-21:00', 18, dep);
    expect(ev.status).toBe('closed');
    expect(ev.headline).toContain('已结束营业');
  });

  it('detects midday break and reports next opening time', () => {
    const dep = new Date(2026, 0, 10, 15, 0, 0);
    const ev = evaluateRouteArrival('11:00-14:30, 17:00-21:30', 10, dep);
    expect(ev.status).toBe('midday_break');
    expect(ev.nextOpenTimeLabel).toBe('17:00');
    expect(ev.detail).toContain('17:00');
  });

  it('handles overnight hours crossing midnight (18:00-02:00 covering next-day 00:30)', () => {
    const dep = new Date(2026, 0, 10, 23, 55, 0);
    const ev = evaluateRouteArrival('18:00-02:00', 35, dep);
    expect(ev.status).toBe('open');
    expect(ev.etaIsNextDay).toBe(true);
    expect(ev.etaLabel).toBe('次日 00:30');
    expect(ev.minutesUntilClose).toBe(90);

    // Direct open evaluation at 01:45 (15 min before 02:00)
    const lateNight = evaluateOpenAtMinutes('18:00-02:00', 1 * 60 + 45, 0);
    expect(lateNight.status).toBe('closing_soon');
    expect(lateNight.minutesUntilClose).toBe(15);
  });

  it('returns unknown without inventing countdown when hours or route duration missing', () => {
    const dep = new Date(2026, 0, 10, 12, 0, 0);
    const noHours = evaluateRouteArrival(undefined, 12, dep);
    expect(noHours.status).toBe('unknown');
    expect(noHours.minutesUntilClose).toBeUndefined();
    expect(noHours.headline).toContain('待确认');

    const noRoute = evaluateRouteArrival('11:00-21:00', null, dep);
    expect(noRoute.status).toBe('unknown');
    expect(noRoute.headline).toContain('待确认');
  });
});
