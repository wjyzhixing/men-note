import { describe, expect, it } from 'vitest';
import type { NoodleEntry } from '../src/types/noodle';
import {
  buildAnnualPosterPayload,
  buildAnnualReport,
  buildCalendarMonth,
  buildMonthlyPosterPayload,
  buildMonthlyReport,
  classifyMealTimeSlot,
  createDefaultReportPosterPrivacy,
  getDaysInMonth,
  getIsoWeekdayMonFirst,
  getPendingCompletedMonthRecap,
  isFutureDateStr,
  parseDateParts,
  resolveReportSelections,
} from '../src/utils/timeJournal';

function makeEntry(overrides: Partial<NoodleEntry> & { id: string }): NoodleEntry {
  return {
    noodleName: '酱油拉面',
    shopName: '木桥面馆 · 河西店',
    isHomemade: false,
    category: 'ramen',
    overallScore: 4.5,
    revisit: 'must',
    tags: [],
    eatenAt: '2026-01-04',
    note: '',
    photos: [],
    useFilmFilter: true,
    createdAt: 1767500000000,
    updatedAt: 1767500000000,
    ...overrides,
  };
}

describe('v3.7 F5 — PRD §10.2 Fixed Test Fixture (Monthly, Annual & Calendar)', () => {
  const fixture: NoodleEntry[] = [
    makeEntry({
      id: 'f-1',
      eatenAt: '2025-12-31',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      noodleName: '酱油拉面',
      overallScore: 4.5,
      price: 30,
      note: '首次去河西店',
      createdAt: 1767150000000,
    }),
    makeEntry({
      id: 'f-2',
      eatenAt: '2026-01-04',
      eatenTime: '12:15',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      noodleName: '柚子盐拉面',
      portionSize: '普通份',
      overallScore: 5.0,
      price: 26,
      photos: ['data:image/png;base64,LUNCH'],
      createdAt: 1767500100000,
    }),
    makeEntry({
      id: 'f-3',
      eatenAt: '2026-01-04',
      eatenTime: '18:40',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      noodleName: '味噌拉面',
      overallScore: 4.5,
      price: undefined,
      note: '同日第二碗',
      photos: [],
      createdAt: 1767523200000,
    }),
    makeEntry({
      id: 'f-4',
      eatenAt: '2026-01-10',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      noodleName: '柚子盐拉面',
      portionSize: '普通份',
      overallScore: 4.5,
      price: 28,
      nextOrderReminder: '面选偏硬',
      createdAt: 1768020000000,
    }),
    makeEntry({
      id: 'f-5',
      eatenAt: '2026-01-11',
      shopName: '木桥面馆 · 河东店',
      poiId: 'poi-hedong',
      shopCity: '上海市',
      noodleName: '酱油拉面',
      overallScore: 3.5,
      price: 0,
      note: '赠餐',
      createdAt: 1768100000000,
    }),
  ];

  it('matches the exact PRD §10.2 January 2026 report numbers (including ¥0 coverage and first-visit attribution)', () => {
    const jan = buildMonthlyReport(fixture, '2026-01', '2026-02-01');
    expect(jan.status).toBe('completed');
    expect(jan.mode).toBe('full');
    expect(jan.totalBowls).toBe(4);
    expect(jan.eatingDays).toBe(3);
    expect(jan.visitedShopCount).toBe(2);
    expect(jan.newShopCount).toBe(1);
    expect(jan.newShops.map((s) => s.shopName)).toEqual(['木桥面馆 · 河东店']);
    expect(jan.spending.hideCard).toBe(false);
    expect(jan.spending.totalYuan).toBe(54);
    expect(jan.spending.pricedCount).toBe(3); // 26 + 28 + explicit 0
    expect(jan.spending.totalBowls).toBe(4);
    expect(jan.spending.avgPerPricedBowl).toBe(18);
    expect(jan.topShops).toHaveLength(1);
    expect(jan.topShops[0].visitDays).toBe(2);
    expect(jan.topShops[0].bowls).toBe(3);
    expect(jan.topRatedScore).toBe(5.0);
    expect(jan.topRatedEntries.map((e) => e.id)).toEqual(['f-2']);

    // Calendar 2026-01-04 shows 2 bowls; list is ordered ascending by eatenTime;
    // cover thumbnail picks latest entry WITH a photo (f-2) since f-3 has no photo!
    const cal = buildCalendarMonth({ allEntries: fixture, yearMonth: '2026-01', todayStr: '2026-01-15' });
    const jan4 = cal.cells.find((c) => c.date === '2026-01-04');
    expect(jan4?.count).toBe(2);
    expect(jan4?.entries.map((e) => e.id)).toEqual(['f-2', 'f-3']);
    expect(jan4?.coverEntry?.id).toBe('f-2');
    expect(cal.fullSummary).toEqual({ bowls: 4, eatingDays: 3, newShops: 1, visitedShops: 2 });
  });

  it('recomputes new shops on deleting and restoring the 2025-12-31 entry, and on moving across months (AC20)', () => {
    const trashed = fixture.map((e) => (e.id === 'f-1' ? { ...e, trashedAt: Date.now() } : e));
    const janAfterDelete = buildMonthlyReport(trashed, '2026-01', '2026-02-01');
    expect(janAfterDelete.newShopCount).toBe(2);
    const decAfterDelete = buildMonthlyReport(trashed, '2025-12', '2026-02-01');
    expect(decAfterDelete.totalBowls).toBe(0);
    expect(decAfterDelete.mode).toBe('empty');

    // Restore
    const restored = trashed.map((e) => (e.id === 'f-1' ? { ...e, trashedAt: null } : e));
    expect(buildMonthlyReport(restored, '2026-01', '2026-02-01').newShopCount).toBe(1);

    // Move f-5 from 2026-01-11 to 2026-02-02
    const moved = fixture.map((e) => (e.id === 'f-5' ? { ...e, eatenAt: '2026-02-02' } : e));
    const janMoved = buildMonthlyReport(moved, '2026-01', '2026-03-01');
    const febMoved = buildMonthlyReport(moved, '2026-02', '2026-03-01');
    expect(janMoved.totalBowls).toBe(3);
    expect(janMoved.newShopCount).toBe(0);
    expect(febMoved.totalBowls).toBe(1);
    expect(febMoved.mode).toBe('single');
    expect(febMoved.newShopCount).toBe(1);

    // Move f-5 to 2025-12-20 (cross-year)
    const crossYear = fixture.map((e) => (e.id === 'f-5' ? { ...e, eatenAt: '2025-12-20' } : e));
    expect(buildAnnualReport(crossYear, 2025, '2026-03-01').totalBowls).toBe(2);
    expect(buildAnnualReport(crossYear, 2026, '2026-03-01').totalBowls).toBe(3);
    expect(buildAnnualReport(crossYear, 2026, '2026-03-01').newShopCount).toBe(0);
  });
});

describe('v3.7 F5 — Calendar, Leap Day, Filtering, Ties & Boundary Rules (AC20)', () => {
  it('handles leap day 2024-02-29 accurately on Monday-first grid and rejects invalid 2025-02-29', () => {
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2025, 2)).toBe(28);
    expect(parseDateParts('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseDateParts('2025-02-29')).toBeNull();
    // 2024-02-29 is Thursday -> index 3 (Mon=0, Tue=1, Wed=2, Thu=3)
    expect(getIsoWeekdayMonFirst(2024, 2, 29)).toBe(3);

    const entries = [
      makeEntry({ id: 'leap', eatenAt: '2024-02-29', noodleName: '闰日拉面' }),
      makeEntry({ id: 'invalid', eatenAt: '2025-02-29', noodleName: '无效日期' }),
    ];
    const cal = buildCalendarMonth({ allEntries: entries, yearMonth: '2024-02', todayStr: '2026-01-01' });
    expect(cal.cells.length % 7).toBe(0);
    const feb29 = cal.cells.find((c) => c.date === '2024-02-29');
    expect(feb29?.inCurrentMonth).toBe(true);
    expect(feb29?.count).toBe(1);
    const feb2025 = buildMonthlyReport(entries, '2025-02', '2026-01-01');
    expect(feb2025.totalBowls).toBe(0);
  });

  it('inherits filtered displayEntries on calendar while keeping full-month summary intact', () => {
    const entries = [
      makeEntry({ id: 'a', eatenAt: '2026-03-05', category: 'ramen', poiId: 'p1', shopName: '店A' }),
      makeEntry({ id: 'b', eatenAt: '2026-03-08', category: 'dry', poiId: 'p2', shopName: '店B' }),
    ];
    const cal = buildCalendarMonth({
      allEntries: entries,
      displayEntries: [entries[0]],
      yearMonth: '2026-03',
      todayStr: '2026-03-10',
    });
    expect(cal.filteredSummary).toEqual({ bowls: 1, eatingDays: 1 });
    expect(cal.fullSummary).toEqual({ bowls: 2, eatingDays: 2, newShops: 2, visitedShops: 2 });
    expect(cal.cells.find((c) => c.date === '2026-03-11')?.isFuture).toBe(true);
    expect(cal.cells.find((c) => c.date === '2026-03-09')?.isPast).toBe(true);
    expect(isFutureDateStr('2026-03-11', '2026-03-10')).toBe(true);
    expect(isFutureDateStr('2026-03-10', '2026-03-10')).toBe(false);
  });

  it('hides spending when all prices missing, keeps ¥0, avoids float drift, and respects sample/trash/dedup', () => {
    const unpriced = [
      makeEntry({ id: 'u1', eatenAt: '2026-04-01', price: undefined }),
      makeEntry({ id: 'u2', eatenAt: '2026-04-02', price: undefined }),
    ];
    expect(buildMonthlyReport(unpriced, '2026-04', '2026-05-01').spending.hideCard).toBe(true);

    const zeroOnly = [
      makeEntry({ id: 'z1', eatenAt: '2026-04-01', price: 0 }),
      makeEntry({ id: 'z2', eatenAt: '2026-04-02', price: undefined }),
    ];
    const zRep = buildMonthlyReport(zeroOnly, '2026-04', '2026-05-01');
    expect(zRep.spending.hideCard).toBe(false);
    expect(zRep.spending.totalYuan).toBe(0);
    expect(zRep.spending.pricedCount).toBe(1);

    const mixed = [
      makeEntry({ id: 'm1', eatenAt: '2026-05-01', price: 26.3, updatedAt: 100 }),
      makeEntry({ id: 'm1', eatenAt: '2026-05-01', price: 26.3, updatedAt: 200 }), // duplicate id
      makeEntry({ id: 'm2', eatenAt: '2026-05-02', price: 28.7 }),
      makeEntry({ id: 'sample', eatenAt: '2026-05-03', price: 99, isSample: true }),
      makeEntry({ id: 'del', eatenAt: '2026-05-04', price: 88, deletedAt: 1000 }),
    ];
    const mRep = buildMonthlyReport(mixed, '2026-05', '2026-05-15');
    expect(mRep.status).toBe('in_progress');
    expect(mRep.totalBowls).toBe(2);
    expect(mRep.spending.totalYuan).toBe(55);
  });

  it('never classifies backdated midnight createdAt or night weather as late-night meal slot without eatenTime', () => {
    const midnightTs = new Date(2026, 4, 10, 23, 55, 0).getTime();
    const entries = [
      makeEntry({
        id: 'c1',
        eatenAt: '2026-05-01',
        eatenTime: undefined,
        weather: 'night',
        companion: undefined,
        createdAt: midnightTs,
      }),
      makeEntry({
        id: 'c2',
        eatenAt: '2026-05-02',
        eatenTime: '22:30',
        weather: 'rainy',
        companion: 'solo',
      }),
    ];
    expect(classifyMealTimeSlot(undefined)).toBeNull();
    expect(classifyMealTimeSlot('22:30')).toBe('lateNight');
    expect(classifyMealTimeSlot('01:15')).toBe('lateNight');
    expect(classifyMealTimeSlot('12:00')).toBe('lunch');

    const rep = buildMonthlyReport(entries, '2026-05', '2026-06-01');
    expect(rep.context.mealSlotSampleCount).toBe(1);
    expect(rep.context.mealSlots).toEqual([{ id: 'lateNight', label: '夜宵', count: 1, percent: 100 }]);
    expect(rep.context.companionSampleCount).toBe(1);
    expect(rep.context.weatherSampleCount).toBe(2);
  });

  it('preserves tied top-rated entries, tied top shops, competition ranks, and excludes unknown cities/homemade/untagged shops', () => {
    const entries = [
      makeEntry({ id: 't1', eatenAt: '2026-06-01', poiId: 'pa', shopName: '店A', shopCity: '上海', overallScore: 5.0 }),
      makeEntry({ id: 't2', eatenAt: '2026-06-02', poiId: 'pb', shopName: '店B', shopCity: '', overallScore: 5.0 }),
      makeEntry({ id: 't3', eatenAt: '2026-06-03', isHomemade: true, shopName: '自家小厨房', overallScore: 4.0 }),
      makeEntry({ id: 't4', eatenAt: '2026-06-04', shopName: '', overallScore: 3.5 }),
    ];
    const mRep = buildMonthlyReport(entries, '2026-06', '2026-07-01');
    expect(mRep.topRatedEntries.map((e) => e.id).sort()).toEqual(['t1', 't2']);
    expect(mRep.topShops.map((s) => s.shopName).sort()).toEqual(['店A', '店B']);
    expect(mRep.visitedShopCount).toBe(2);
    expect(mRep.homemadeCount).toBe(1);
    expect(mRep.untaggedShopCount).toBe(1);

    const aRep = buildAnnualReport(entries, 2026, '2027-01-01');
    expect(aRep.cityCount).toBe(1);
    expect(aRep.cities.map((c) => c.city)).toEqual(['上海']);
    expect(aRep.unknownCityEntryCount).toBe(2); // t2 + t4 (non-homemade without city)
    expect(aRep.topShops.map((s) => s.rank)).toEqual([1, 1]);
  });

  it('handles completed-month recap banner and deleted selection fallback', () => {
    const entries = [
      makeEntry({ id: 'r1', eatenAt: '2026-10-12', photos: ['data:image/png;base64,A'] }),
      makeEntry({ id: 'r2', eatenAt: '2026-11-05', photos: ['data:image/png;base64,B'] }),
      makeEntry({ id: 'r3', eatenAt: '2026-12-02', photos: ['data:image/png;base64,C'] }),
    ];
    const banner = getPendingCompletedMonthRecap(entries, [], '2026-12-18');
    expect(banner?.yearMonth).toBe('2026-11');
    expect(banner?.bowls).toBe(1);
    // Once dismissed, does not re-appear
    expect(getPendingCompletedMonthRecap(entries, ['2026-11'], '2026-12-18')).toBeNull();
    // On next month (2027-01), 2026-12 shows up
    expect(getPendingCompletedMonthRecap(entries, ['2026-11'], '2027-01-02')?.yearMonth).toBe('2026-12');

    // Selection fallback when referenced entry is deleted
    const resolved = resolveReportSelections([entries[1]], entries[1], {
      coverEntryId: 'deleted-id',
      favoriteEntryId: 'deleted-fav',
      annualMomentIds: ['deleted-id', 'r2'],
      updatedAt: 1,
    });
    expect(resolved.coverWasRemoved).toBe(true);
    expect(resolved.coverEntry?.id).toBe('r2');
    expect(resolved.favoriteWasRemoved).toBe(true);
    expect(resolved.favoriteEntry).toBeNull();
    expect(resolved.annualMoments.map((m) => m.id)).toEqual(['r2']);

    // Explicit null means illustration cover (not treated as removed)
    const illus = resolveReportSelections([entries[1]], entries[1], {
      coverEntryId: null,
      updatedAt: 1,
    });
    expect(illus.useIllustrationCover).toBe(true);
    expect(illus.coverWasRemoved).toBe(false);
  });
});

describe('v3.7 F5 — Privacy-First Poster Payload Sanitization (AC21)', () => {
  const sensitiveEntries: NoodleEntry[] = [
    makeEntry({
      id: 's1',
      eatenAt: '2026-08-01',
      shopName: '超长秘境手作拉面屋·静安寺北广场旗舰分店',
      poiId: 'poi-secret',
      shopCity: '上海市',
      shopAddress: '南京西路 1688 号 B1-08 秘密门牌',
      shopLat: 31.223456,
      shopLng: 121.445678,
      noodleName: '黑蒜豚骨拉面',
      overallScore: 5.0,
      price: 68,
      companion: 'partner',
      note: '今天和男朋友吵架后独自哭着吃完这碗私密日记内容',
      nextOrderReminder: '私人暗号：老板娘认识我',
      photos: ['data:image/png;base64,SECRET_PHOTO_1'],
    }),
    makeEntry({
      id: 's2',
      eatenAt: '2026-08-12',
      shopName: '超长秘境手作拉面屋·静安寺北广场旗舰分店',
      poiId: 'poi-secret',
      shopCity: '上海市',
      shopAddress: '南京西路 1688 号 B1-08 秘密门牌',
      noodleName: '沾面',
      overallScore: 4.5,
      price: 52,
      companion: 'family',
      note: '另一段绝不能外泄的原始碎碎念',
      photos: ['data:image/png;base64,SECRET_PHOTO_2'],
    }),
  ];

  it('defaults to hiding shops, cities, spending, photos, and custom note on both monthly and annual payloads', () => {
    const defaults = createDefaultReportPosterPrivacy();
    expect(defaults.showShops).toBe(false);
    expect(defaults.showSpending).toBe(false);
    expect(defaults.showPhotos).toBe(false);
    expect(defaults.showCustomNote).toBe(false);

    const mRep = buildMonthlyReport(sensitiveEntries, '2026-08', '2026-09-01');
    const mPayload = buildMonthlyPosterPayload(mRep, defaults);
    const mJson = JSON.stringify(mPayload);
    expect(mPayload.topShopLabel).toBeNull();
    expect(mPayload.spendingLine).toBeNull();
    expect(mPayload.coverPhotoSrc).toBeNull();
    expect(mPayload.customNote).toBeNull();
    expect(mJson).not.toContain('超长秘境');
    expect(mJson).not.toContain('120');
    expect(mJson).not.toContain('SECRET_PHOTO');
    expect(mJson).not.toContain('上海');
    expect(mJson).not.toContain('南京西路');
    expect(mJson).not.toContain('31.223456');
    expect(mJson).not.toContain('私密日记');
    expect(mJson).not.toContain('私人暗号');
    expect(mJson).not.toContain('partner');

    const aRep = buildAnnualReport(sensitiveEntries, 2026, '2027-01-01');
    const aPayload = buildAnnualPosterPayload(aRep, defaults, {
      annualMomentIds: ['s1'],
      updatedAt: 1,
    });
    const aJson = JSON.stringify(aPayload);
    expect(aPayload.pages).toEqual(['cover', 'rhythm', 'places', 'moments']);
    expect(aPayload.topShops).toEqual([]);
    expect(aPayload.cityLabels).toEqual([]);
    expect(aPayload.spending).toBeNull();
    expect(aPayload.coverPhotoSrc).toBeNull();
    expect(aPayload.moments[0].shopName).toBeNull();
    expect(aJson).not.toContain('超长秘境');
    expect(aJson).not.toContain('上海');
    expect(aJson).not.toContain('SECRET_PHOTO');
    expect(aJson).not.toContain('私密日记');
  });

  it('never leaks address, coordinates, companion, raw diary, or private reminder even when ALL toggles are ON', () => {
    const allOn = {
      ...createDefaultReportPosterPrivacy('我的八月吃面志'),
      showShops: true,
      showSpending: true,
      showPhotos: true,
      showCustomNote: true,
      customNote: '', // stays null even when toggled ON — never auto-fills entry.note!
    };
    const mRep = buildMonthlyReport(sensitiveEntries, '2026-08', '2026-09-01');
    const mPayload = buildMonthlyPosterPayload(mRep, allOn);
    expect(mPayload.topShopLabel).toContain('超长秘境');
    expect(mPayload.spendingLine).toContain('¥120');
    expect(mPayload.coverPhotoSrc).toBe('data:image/png;base64,SECRET_PHOTO_1');
    expect(mPayload.customNote).toBeNull();

    const aRep = buildAnnualReport(sensitiveEntries, 2026, '2027-01-01');
    const aPayload = buildAnnualPosterPayload(
      aRep,
      { ...allOn, customNote: '来年想再吃一碗清汤面' },
      { annualMomentIds: ['s1', 's2'], updatedAt: 1 }
    );
    expect(aPayload.cityLabels).toEqual(['上海']);
    expect(aPayload.customNote).toBe('来年想再吃一碗清汤面');

    const combined = JSON.stringify({ mPayload, aPayload });
    expect(combined).not.toContain('南京西路');
    expect(combined).not.toContain('31.223456');
    expect(combined).not.toContain('121.445678');
    expect(combined).not.toContain('私密日记');
    expect(combined).not.toContain('原始碎碎念');
    expect(combined).not.toContain('私人暗号');
    expect(combined).not.toContain('partner');
    expect(combined).not.toContain('family');
  });

  it('uses a single cover page for single-bowl annual reports', () => {
    const singleAnnual = buildAnnualReport([sensitiveEntries[0]], 2026, '2027-01-01');
    expect(singleAnnual.mode).toBe('single');
    const payload = buildAnnualPosterPayload(singleAnnual, createDefaultReportPosterPrivacy());
    expect(payload.pages).toEqual(['cover']);
  });
});
