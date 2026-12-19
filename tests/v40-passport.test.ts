import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSpaceData,
  getAllEntries,
  getSpacePassportPrefs,
  markPassportStampsCelebrated,
  restoreEntry,
  saveEntry,
  setActiveSpaceId,
  trashEntry,
} from '../src/db/database';
import type { NoodleEntry } from '../src/types/noodle';
import {
  buildPassportPosterPayload,
  computeNoodlePassport,
  findNewlyUnlockedStampsToCelebrate,
  isExplicitMidnightTime,
} from '../src/utils/passport';

const SPACE = 'http://test.local::user:v40-passport';

function makeEntry(overrides: Partial<NoodleEntry> & { id: string }): NoodleEntry {
  const now = Date.now();
  return {
    noodleName: '招牌面',
    shopName: '木桥面馆',
    isHomemade: false,
    category: 'chinese',
    overallScore: 4.5,
    revisit: 'must',
    tags: [],
    eatenAt: '2026-05-01',
    note: '私密备注：今天下班很累',
    price: 38,
    photos: [],
    useFilmFilter: true,
    poiId: 'poi-default',
    shopCity: '上海',
    shopAddress: '静安区愚园路 188 号',
    shopLat: 31.2245,
    shopLng: 121.4455,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('v4.0 F8 (AC24): City Noodle Passport Rules, Recalculation & Privacy Poster', () => {
  beforeEach(async () => {
    setActiveSpaceId(SPACE, 'test', false);
    await clearSpaceData(SPACE);
  });

  it('strictly enforces [22:00, 04:00) explicit eatenTime for 深夜食堂 and excludes night icon without time', () => {
    expect(isExplicitMidnightTime('21:59')).toBe(false);
    expect(isExplicitMidnightTime('22:00')).toBe(true);
    expect(isExplicitMidnightTime('23:59')).toBe(true);
    expect(isExplicitMidnightTime('00:00')).toBe(true);
    expect(isExplicitMidnightTime('03:59')).toBe(true);
    expect(isExplicitMidnightTime('04:00')).toBe(false);
    expect(isExplicitMidnightTime('')).toBe(false);
    expect(isExplicitMidnightTime(undefined)).toBe(false);

    const entries: NoodleEntry[] = [
      // 9 explicit midnight bowls (including 1 homemade!)
      ...Array.from({ length: 9 }, (_, i) =>
        makeEntry({
          id: `mid-${i + 1}`,
          eatenAt: `2026-05-${String(i + 1).padStart(2, '0')}`,
          eatenTime: i === 0 ? '22:00' : i === 8 ? '03:59' : '23:15',
          isHomemade: i === 4,
        })
      ),
      // Boundary non-qualifying entries
      makeEntry({ id: 'too-early', eatenAt: '2026-05-11', eatenTime: '21:59', weather: 'night' }),
      makeEntry({ id: 'too-late', eatenAt: '2026-05-12', eatenTime: '04:00', weather: 'night' }),
      makeEntry({ id: 'night-only', eatenAt: '2026-05-13', weather: 'night', eatenTime: undefined }),
    ];

    const p9 = computeNoodlePassport(entries);
    const midnight9 = p9.originStamps.find((s) => s.id === 'origin-midnight-diner')!;
    expect(midnight9.unlocked).toBe(false);
    expect(midnight9.current).toBe(9);
    expect(p9.nightWithoutTimeEntryIds).toContain('night-only');

    // Adding explicit 22:30 on night-only pushes count to 10 -> unlocked!
    const updated = entries.map((e) => (e.id === 'night-only' ? { ...e, eatenTime: '22:30' } : e));
    const p10 = computeNoodlePassport(updated);
    const midnight10 = p10.originStamps.find((s) => s.id === 'origin-midnight-diner')!;
    expect(midnight10.unlocked).toBe(true);
    expect(midnight10.current).toBe(10);
    expect(midnight10.firstAchievedDate).toBe('2026-05-13');
    expect(midnight10.firstEntryId).toBe('night-only');
  });

  it('requires explicit confirmed origin/style (never guesses 上海本帮面 from Shanghai shop) and deduplicates dishes & ramen styles', () => {
    const entries: NoodleEntry[] = [
      // Located in Shanghai, NO noodleOrigin -> MUST NOT unlock 上海本帮面!
      makeEntry({ id: 'sh-shop-only', shopCity: '上海', noodleOrigin: undefined }),
      // 川渝寻味: two bowls of same dish -> only 1 distinct dish
      makeEntry({ id: 'cy-1', noodleName: '重庆小面', noodleOrigin: '川渝面食', eatenAt: '2026-05-02' }),
      makeEntry({ id: 'cy-2', noodleName: '重庆小面', noodleOrigin: '川渝面食', eatenAt: '2026-05-03' }),
      // 拉面研究员: 4 distinct styles + 1 duplicate style -> 4/5
      makeEntry({ id: 'rm-1', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '豚骨', eatenAt: '2026-05-04' }),
      makeEntry({ id: 'rm-2', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '豚骨', eatenAt: '2026-05-05' }),
      makeEntry({ id: 'rm-3', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '酱油', eatenAt: '2026-05-06' }),
      makeEntry({ id: 'rm-4', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '盐味', eatenAt: '2026-05-07' }),
      makeEntry({ id: 'rm-5', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '味增', eatenAt: '2026-05-08' }),
    ];

    const p1 = computeNoodlePassport(entries);
    expect(p1.originStamps.find((s) => s.id === 'origin-shanghai-benbang')?.unlocked).toBe(false);
    expect(p1.originStamps.find((s) => s.id === 'origin-chuanyu-quest')?.current).toBe(1);
    expect(p1.originStamps.find((s) => s.id === 'origin-chuanyu-quest')?.unlocked).toBe(false);
    expect(p1.originStamps.find((s) => s.id === 'origin-ramen-researcher')?.current).toBe(4);
    expect(p1.originStamps.find((s) => s.id === 'origin-ramen-researcher')?.unlocked).toBe(false);

    // Confirming homemade 上海本帮面 + 2nd 川渝 dish + 5th ramen style unlocks all three!
    const p2 = computeNoodlePassport([
      ...entries,
      makeEntry({ id: 'bb-home', isHomemade: true, shopCity: '', noodleOrigin: '上海本帮面', noodleName: '葱油开洋拌面', eatenAt: '2026-05-09' }),
      makeEntry({ id: 'cy-3', noodleName: '担担面', noodleOrigin: '川渝面食', eatenAt: '2026-05-10' }),
      makeEntry({ id: 'rm-6', category: 'ramen', noodleOrigin: '日式拉面', noodleStyle: '沾面', eatenAt: '2026-05-11' }),
    ]);
    expect(p2.originStamps.find((s) => s.id === 'origin-shanghai-benbang')?.unlocked).toBe(true);
    expect(p2.originStamps.find((s) => s.id === 'origin-chuanyu-quest')?.unlocked).toBe(true);
    expect(p2.originStamps.find((s) => s.id === 'origin-ramen-researcher')?.unlocked).toBe(true);
    expect(p2.originStamps.find((s) => s.id === 'origin-ramen-researcher')?.firstAchievedDate).toBe('2026-05-11');
  });

  it('deduplicates cities (excluding homemade) and shop visit days (same-day multi-bowls = 1 day)', () => {
    const cityEntries: NoodleEntry[] = [
      makeEntry({ id: 'c1', shopCity: '上海市', eatenAt: '2026-04-01' }),
      makeEntry({ id: 'c1b', shopCity: '上海', eatenAt: '2026-04-02' }), // duplicate city
      makeEntry({ id: 'c2', shopCity: '苏州', eatenAt: '2026-04-03' }),
      makeEntry({ id: 'c3', shopCity: '杭州', eatenAt: '2026-04-04' }),
      makeEntry({ id: 'c4', shopCity: '成都', eatenAt: '2026-04-05' }),
      makeEntry({ id: 'c-home', isHomemade: true, shopCity: '北京', eatenAt: '2026-04-06' }), // homemade excluded!
    ];
    const p4 = computeNoodlePassport(cityEntries);
    expect(p4.cities.map((c) => c.city)).toEqual(['上海', '苏州', '杭州', '成都']);
    expect(p4.cityStamps.find((s) => s.id === 'milestone-city-traveler')?.unlocked).toBe(false);

    const p5 = computeNoodlePassport([
      ...cityEntries,
      makeEntry({ id: 'c5', shopCity: '西安', eatenAt: '2026-04-07' }),
    ]);
    const traveler = p5.cityStamps.find((s) => s.id === 'milestone-city-traveler')!;
    expect(traveler.unlocked).toBe(true);
    expect(traveler.firstAchievedDate).toBe('2026-04-07');

    // Old Haunt (老地方): 10 bowls on ONLY 2 days at same branch -> current is 2, NOT unlocked!
    const sameDayBowls = Array.from({ length: 10 }, (_, i) =>
      makeEntry({
        id: `sd-${i + 1}`,
        poiId: 'poi-haunt',
        shopName: '老巷面馆（静安店）',
        eatenAt: i < 5 ? '2026-05-01' : '2026-05-02',
      })
    );
    const pSameDay = computeNoodlePassport(sameDayBowls);
    const oldHaunt2 = pSameDay.shopStamps.find((s) => s.id === 'milestone-old-haunt')!;
    expect(oldHaunt2.unlocked).toBe(false);
    expect(oldHaunt2.current).toBe(2);

    // 10 distinct visit days at same branch -> unlocks 老地方!
    const tenDayBowls = Array.from({ length: 10 }, (_, i) =>
      makeEntry({
        id: `td-${i + 1}`,
        poiId: 'poi-haunt',
        shopName: '老巷面馆（静安店）',
        eatenAt: `2026-05-${String(i + 1).padStart(2, '0')}`,
      })
    );
    const pTenDays = computeNoodlePassport(tenDayBowls);
    const oldHaunt10 = pTenDays.shopStamps.find((s) => s.id === 'milestone-old-haunt')!;
    expect(oldHaunt10.unlocked).toBe(true);
    expect(oldHaunt10.firstAchievedDate).toBe('2026-05-10');
  });

  it('recalculates on delete & restore WITHOUT replaying celebration, and builds privacy-safe poster payload', async () => {
    const entry = makeEntry({
      id: 'benbang-1',
      noodleOrigin: '上海本帮面',
      shopCity: '上海',
      shopAddress: '黄浦区秘密街道 999 号',
      note: '私密日记绝对不能出现在海报里',
      price: 68,
    });
    await saveEntry(entry, { markDirty: false });

    // Initial unlock celebrates ONCE
    const pInit = computeNoodlePassport(await getAllEntries());
    const prefs0 = await getSpacePassportPrefs();
    const firstCelebrate = findNewlyUnlockedStampsToCelebrate(pInit.allStamps, prefs0.celebratedStampIds);
    expect(firstCelebrate.some((s) => s.id === 'origin-shanghai-benbang')).toBe(true);
    await markPassportStampsCelebrated(firstCelebrate.map((s) => s.id));

    // Delete (soft-trash) -> stamp reverts to locked progress state
    await trashEntry('benbang-1');
    const pDeleted = computeNoodlePassport(await getAllEntries());
    expect(pDeleted.originStamps.find((s) => s.id === 'origin-shanghai-benbang')?.unlocked).toBe(false);

    // Restore -> stamp re-unlocks, but celebratedStampIds prevents duplicate celebration!
    await restoreEntry('benbang-1');
    const pRestored = computeNoodlePassport(await getAllEntries());
    expect(pRestored.originStamps.find((s) => s.id === 'origin-shanghai-benbang')?.unlocked).toBe(true);
    const prefsAfter = await getSpacePassportPrefs();
    const replayCelebrate = findNewlyUnlockedStampsToCelebrate(pRestored.allStamps, prefsAfter.celebratedStampIds);
    expect(replayCelebrate).toEqual([]);

    // Privacy-first share poster payload contains ONLY selected stamps & cities
    const posterPayload = buildPassportPosterPayload({
      passport: pRestored,
      selectedStampIds: ['origin-shanghai-benbang'],
      selectedCities: ['上海'],
      title: '我的面食护照',
    });
    const json = JSON.stringify(posterPayload);
    expect(posterPayload.selectedCities).toEqual(['上海']);
    expect(posterPayload.selectedStamps.map((s) => s.id)).toEqual(['origin-shanghai-benbang']);
    expect(json).not.toContain('黄浦区秘密街道');
    expect(json).not.toContain('私密日记');
    expect(json).not.toContain('31.2245');
    expect(json).not.toContain('121.4455');
    expect(json).not.toContain('68');
  });
});
