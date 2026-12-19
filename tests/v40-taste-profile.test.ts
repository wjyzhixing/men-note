import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSpaceData,
  DEFAULT_USER_TASTE_PREFS,
  getSpaceTastePrefs,
  saveSpaceTastePrefs,
  setActiveSpaceId,
} from '../src/db/database';
import type { NoodleEntry, UserTastePreferences, WishItem } from '../src/types/noodle';
import {
  buildAiPayloadWithPreferences,
  buildPreferenceConstraints,
  computeTasteProfile,
  detectPreferenceConflicts,
} from '../src/utils/tasteProfile';
import { toolGetUserTasteProfile } from '../worker/src/ai/tools';
import { evaluateCandidateConstraints } from '../worker/src/ai/constraints';
import { evaluateCandidateNode } from '../server/src/v34';
import { resolveNodeAiPersonalization } from '../server/src/v40';

const TODAY = '2026-06-15';
const SPACE_A = 'http://test.local::user:v40-taste-a';
const SPACE_B = 'http://test.local::user:v40-taste-b';

function makeEntry(overrides: Partial<NoodleEntry> & { id: string }): NoodleEntry {
  const now = Date.now();
  return {
    noodleName: '豚骨拉面',
    shopName: '木桥面馆',
    isHomemade: false,
    category: 'ramen',
    overallScore: 4.5,
    revisit: 'must',
    tags: [],
    eatenAt: '2026-06-10',
    note: '',
    photos: [],
    useFilmFilter: true,
    poiId: 'poi-muqiao',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('v4.0 F6 (AC22): Explainable Taste Profile & Personalization Off Parity', () => {
  beforeEach(async () => {
    setActiveSpaceId(SPACE_A, 'test', false);
    await clearSpaceData(SPACE_A);
    await clearSpaceData(SPACE_B);
  });

  it('enforces >= 5 bowls cold-start threshold in 90-day window and reverts when deleted to 4', () => {
    const fourBowls = Array.from({ length: 4 }, (_, i) =>
      makeEntry({
        id: `e-${i + 1}`,
        eatenAt: `2026-06-0${i + 1}`,
        tags: ['清汤', '面偏硬'],
      })
    );
    const cold = computeTasteProfile(fourBowls, DEFAULT_USER_TASTE_PREFS, TODAY);
    expect(cold.hasEnoughSamples).toBe(false);
    expect(cold.windowBowlCount).toBe(4);
    expect(cold.insights).toEqual([]);

    // 5th bowl unlocks insights
    const fiveBowls = [
      ...fourBowls,
      makeEntry({ id: 'e-5', eatenAt: '2026-06-12', tags: ['清汤', '面偏硬'] }),
    ];
    const warm = computeTasteProfile(fiveBowls, DEFAULT_USER_TASTE_PREFS, TODAY);
    expect(warm.hasEnoughSamples).toBe(true);
    expect(warm.windowBowlCount).toBe(5);
    expect(warm.activeInsights.some((i) => i.id === 'broth-light')).toBe(true);
    expect(warm.activeInsights.some((i) => i.id === 'firmness-firm')).toBe(true);

    // Deleting 1 bowl (trashedAt set) drops window count back to 4 -> reverts to cold-start!
    const afterDelete = fiveBowls.map((e) => (e.id === 'e-5' ? { ...e, trashedAt: Date.now() } : e));
    const reverted = computeTasteProfile(afterDelete, DEFAULT_USER_TASTE_PREFS, TODAY);
    expect(reverted.hasEnoughSamples).toBe(false);
    expect(reverted.insights).toEqual([]);
  });

  it('requires >= 3 valid samples per group and never over-infers broth/firmness/rainy from unrelated fields', () => {
    const entries = [
      makeEntry({ id: 'o1', eatenAt: '2026-06-01', category: 'ramen', weather: 'sunny' }),
      makeEntry({ id: 'o2', eatenAt: '2026-06-02', category: 'ramen', weather: 'sunny' }),
      makeEntry({ id: 'o3', eatenAt: '2026-06-03', category: 'ramen', weather: 'sunny' }),
      makeEntry({ id: 'o4', eatenAt: '2026-06-04', category: 'chinese', weather: 'rainy' }),
      makeEntry({ id: 'o5', eatenAt: '2026-06-05', category: 'chinese', weather: 'rainy' }),
      // Entry older than 90 days must be excluded
      makeEntry({ id: 'old', eatenAt: '2025-12-01', category: 'chinese', weather: 'rainy', tags: ['清汤'] }),
    ];
    const profile = computeTasteProfile(entries, DEFAULT_USER_TASTE_PREFS, TODAY);
    expect(profile.hasEnoughSamples).toBe(true);
    expect(profile.windowBowlCount).toBe(5);
    // Category ramen has 3 samples -> emitted
    expect(profile.insights.some((i) => i.id === 'cat-ramen')).toBe(true);
    // Broth & firmness have NO explicit tags -> MUST NOT be inferred from category!
    expect(profile.insights.some((i) => i.kind === 'broth')).toBe(false);
    expect(profile.insights.some((i) => i.kind === 'firmness')).toBe(false);
    // Rainy only has 2 samples in window (<3) -> MUST NOT be inferred!
    expect(profile.insights.some((i) => i.id === 'weather-rainy')).toBe(false);
  });

  it('detects conflicts between explicit restrictions and current query without triggering on negations', () => {
    const prefs: UserTastePreferences = {
      ...DEFAULT_USER_TASTE_PREFS,
      noSpicy: true,
      avoidIngredients: ['香菜'],
    };

    const conflicts = detectPreferenceConflicts('今晚想吃重辣重庆小面，多加香菜', prefs);
    expect(conflicts.map((c) => c.kind)).toEqual(['no_spicy', 'avoid_ingredient']);

    // Negated query must NOT raise a false conflict
    const safe = detectPreferenceConflicts('今天不吃辣，也不要香菜，来碗清汤面', prefs);
    expect(safe).toEqual([]);
  });

  it('strips historical tasteSummary when personalization is OFF or bypassed while retaining explicit restrictions', () => {
    const entries = [
      makeEntry({ id: 'e1', category: 'ramen', tags: ['汤浓'] }),
      makeEntry({ id: 'e2', revisit: 'no', shopName: '历史避雷店', poiId: 'poi-hist-no' }),
    ];
    const wishes: WishItem[] = [];
    const prefs: UserTastePreferences = {
      ...DEFAULT_USER_TASTE_PREFS,
      personalizationEnabled: false,
      noSpicy: true,
      avoidIngredients: ['香菜'],
      excludedShops: [{ id: 'ex-1', shopName: '味千拉面', poiId: 'poi-ajisen', scope: 'brand', addedAt: 1 }],
      maxBudget: 40,
      maxBudgetHard: true,
    };

    const payloadOff = buildAiPayloadWithPreferences({
      entries,
      wishes,
      prefs,
      explicitConstraints: [],
    });
    expect(payloadOff.disablePersonalization).toBe(true);
    expect(payloadOff.tasteSummary).toBeUndefined();
    expect(payloadOff.excludePoiIds).toEqual(['poi-ajisen']);
    expect(payloadOff.constraints.some((c) => c.kind === 'no_spicy' && c.hard)).toBe(true);
    expect(payloadOff.constraints.some((c) => c.kind === 'avoid_ingredient' && c.value === '香菜')).toBe(true);
    expect(payloadOff.constraints.some((c) => c.kind === 'exclude_shop' && c.value === '味千拉面')).toBe(true);

    // Per-turn bypass works identically even when global personalizationEnabled is true
    const payloadBypass = buildAiPayloadWithPreferences({
      entries,
      wishes,
      prefs: { ...prefs, personalizationEnabled: true },
      explicitConstraints: [],
      bypassHistoryThisTurn: true,
    });
    expect(payloadBypass.disablePersonalization).toBe(true);
    expect(payloadBypass.tasteSummary).toBeUndefined();
    expect(payloadBypass.constraints.some((c) => c.kind === 'no_spicy' && c.hard)).toBe(true);
  });

  it('enforces disablePersonalization on BOTH Worker D1 and Node backends and filters excluded shops consistently', async () => {
    const prepareSpy = vi.fn();
    const fakeD1 = { prepare: prepareSpy } as unknown as D1Database;

    const workerTaste = await toolGetUserTasteProfile(
      fakeD1,
      'user-123',
      {
        favoriteCategories: ['拉面'],
        topTags: ['汤浓'],
        recentShopNames: ['木桥面馆'],
        blacklistedShopNames: ['历史避雷'],
        blacklistedPoiIds: ['poi-hist'],
      },
      { disablePersonalization: true }
    );
    // ZERO D1 queries executed when personalization is disabled!
    expect(prepareSpy).not.toHaveBeenCalled();
    expect(workerTaste.favoriteCategories).toEqual([]);
    expect(workerTaste.topTags).toEqual([]);
    expect(workerTaste.blacklistedPoiIds.size).toBe(0);

    // Node backend parity
    const nodeRes = resolveNodeAiPersonalization({
      disablePersonalization: true,
      excludePoiIds: ['poi-explicit-ex'],
      tasteSummary: {
        favoriteCategories: ['拉面'],
        blacklistedPoiIds: ['poi-hist'],
        blacklistedShopNames: ['历史避雷'],
      },
    });
    expect(nodeRes.disablePersonalization).toBe(true);
    expect(nodeRes.effectiveTasteSummary).toBeUndefined();
    expect(nodeRes.excludedPoiIds).toEqual(['poi-explicit-ex']);
    expect(nodeRes.blacklistedShopNames).toEqual([]);

    // Explicit exclude_shop & avoid_ingredient enforced on BOTH Worker and Node evaluators
    const constraints = buildPreferenceConstraints({
      ...DEFAULT_USER_TASTE_PREFS,
      excludedShops: [{ id: 'ex-1', shopName: '味千拉面', scope: 'brand', addedAt: 1 }],
      avoidIngredients: ['香菜'],
    });
    const workerAudit = evaluateCandidateConstraints(
      {
        id: 'p1',
        title: '味千拉面（静安寺店）',
        category: '面馆',
        distance: 300,
        cost: 35,
        tags: [],
      },
      constraints
    );
    expect(workerAudit.eligible).toBe(false);
    expect(workerAudit.bucket).toBe('excluded');

    const nodeAudit = evaluateCandidateNode(
      '味千拉面（静安寺店）',
      '面馆',
      [],
      35,
      '10:00-22:00',
      300,
      constraints
    );
    expect(nodeAudit.bucket).toBe('excluded');
  });

  it('isolates taste preferences per account space in Dexie and clears on clearSpaceData', async () => {
    setActiveSpaceId(SPACE_A, 'test', false);
    await saveSpaceTastePrefs({ noSpicy: true, personalizationEnabled: false, avoidIngredients: ['香菜'] });

    setActiveSpaceId(SPACE_B, 'test', false);
    const prefsB = await getSpaceTastePrefs();
    expect(prefsB.noSpicy).toBe(false);
    expect(prefsB.personalizationEnabled).toBe(true);

    await clearSpaceData(SPACE_A);
    const prefsA = await getSpaceTastePrefs(SPACE_A);
    expect(prefsA.noSpicy).toBe(false);
    expect(prefsA.personalizationEnabled).toBe(true);
  });
});
