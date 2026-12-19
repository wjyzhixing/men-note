import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSpaceData,
  dismissRecapMonth,
  getAllEntries,
  getDismissedRecapMonths,
  getSpaceReportPrefs,
  restoreEntry,
  saveEntry,
  saveReportPeriodPref,
  setActiveSpaceId,
  trashEntry,
} from '../src/db/database';
import type { NoodleEntry } from '../src/types/noodle';
import {
  buildMonthlyReport,
  getPendingCompletedMonthRecap,
  resolveReportSelections,
} from '../src/utils/timeJournal';

const SPACE_A = 'http://test.local::user:v37-a';
const SPACE_B = 'http://test.local::user:v37-b';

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
    eatenAt: '2026-01-04',
    note: '',
    photos: ['data:image/png;base64,COVER'],
    useFilmFilter: true,
    poiId: 'poi-hexi',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('v3.7 F5 — Dexie Space-Scoped Report Prefs, Recap Dismissal & Trash/Restore Sync', () => {
  beforeEach(async () => {
    await clearSpaceData(SPACE_A);
    await clearSpaceData(SPACE_B);
    setActiveSpaceId(SPACE_A, 'test-init', false);
  });

  it('isolates report preferences and dismissed recap months strictly per workspace and wipes on clearSpaceData', async () => {
    await saveReportPeriodPref(
      '2026-01',
      { coverEntryId: 'e-a1', favoriteEntryId: 'e-a2' },
      SPACE_A
    );
    await saveReportPeriodPref(
      '2026',
      { annualMomentIds: ['e-a1'], nextYearWish: '京都鸡白汤' },
      SPACE_A
    );
    await dismissRecapMonth('2025-12', SPACE_A);
    await dismissRecapMonth('2025-12', SPACE_A); // idempotent

    // Space B sees nothing from Space A
    expect(await getSpaceReportPrefs(SPACE_B)).toEqual({});
    expect(await getDismissedRecapMonths(SPACE_B)).toEqual([]);

    await saveReportPeriodPref('2026-01', { coverEntryId: 'e-b1' }, SPACE_B);
    await dismissRecapMonth('2026-01', SPACE_B);

    const prefsA = await getSpaceReportPrefs(SPACE_A);
    expect(prefsA['2026-01']?.coverEntryId).toBe('e-a1');
    expect(prefsA['2026']?.nextYearWish).toBe('京都鸡白汤');
    expect(await getDismissedRecapMonths(SPACE_A)).toEqual(['2025-12']);

    // Partial patch preserves sibling fields
    await saveReportPeriodPref('2026-01', { favoriteEntryId: 'e-a3' }, SPACE_A);
    const updatedA = await getSpaceReportPrefs(SPACE_A);
    expect(updatedA['2026-01']?.coverEntryId).toBe('e-a1');
    expect(updatedA['2026-01']?.favoriteEntryId).toBe('e-a3');

    // Wipe Space A: Space A cleared, Space B untouched!
    await clearSpaceData(SPACE_A);
    expect(await getSpaceReportPrefs(SPACE_A)).toEqual({});
    expect(await getDismissedRecapMonths(SPACE_A)).toEqual([]);
    expect((await getSpaceReportPrefs(SPACE_B))['2026-01']?.coverEntryId).toBe('e-b1');
    expect(await getDismissedRecapMonths(SPACE_B)).toEqual(['2026-01']);
  });

  it('recomputes monthly report & cover fallback cleanly across Dexie trashEntry and restoreEntry (AC20)', async () => {
    await saveEntry(
      makeEntry({ id: 'dec', eatenAt: '2025-12-31', noodleName: '酱油拉面', price: 30 }),
      { markDirty: false, spaceId: SPACE_A }
    );
    await saveEntry(
      makeEntry({ id: 'jan1', eatenAt: '2026-01-04', noodleName: '柚子盐拉面', price: 26 }),
      { markDirty: false, spaceId: SPACE_A }
    );
    await saveEntry(
      makeEntry({
        id: 'jan2',
        eatenAt: '2026-01-11',
        poiId: 'poi-hedong',
        shopName: '木桥面馆 · 河东店',
        price: 0,
        photos: [],
      }),
      { markDirty: false, spaceId: SPACE_A }
    );

    await saveReportPeriodPref('2026-01', { coverEntryId: 'jan1' }, SPACE_A);

    let all = await getAllEntries(SPACE_A);
    expect(buildMonthlyReport(all, '2026-01', '2026-02-01').newShopCount).toBe(1);

    // Completed-month recap triggers for 2026-01, then stays dismissed
    expect(
      getPendingCompletedMonthRecap(all, await getDismissedRecapMonths(SPACE_A), '2026-02-01')
        ?.yearMonth
    ).toBe('2026-01');
    await dismissRecapMonth('2026-01', SPACE_A);
    expect(
      getPendingCompletedMonthRecap(all, await getDismissedRecapMonths(SPACE_A), '2026-02-01')
    ).toBeNull();

    // Trash dec entry -> jan newShopCount rises to 2
    await trashEntry('dec', SPACE_A);
    all = await getAllEntries(SPACE_A);
    expect(buildMonthlyReport(all, '2026-01', '2026-02-01').newShopCount).toBe(2);

    // Trash jan1 cover entry -> selection fallback marks coverWasRemoved
    await trashEntry('jan1', SPACE_A);
    all = await getAllEntries(SPACE_A);
    const janAfter = buildMonthlyReport(all, '2026-01', '2026-02-01');
    const prefs = await getSpaceReportPrefs(SPACE_A);
    const sel = resolveReportSelections(janAfter.entries, janAfter.defaultCoverEntry, prefs['2026-01']);
    expect(sel.coverWasRemoved).toBe(true);
    expect(sel.useIllustrationCover).toBe(true);
    expect(janAfter.mode).toBe('single');

    // Restore both -> back to original counts and chosen cover
    await restoreEntry('dec', SPACE_A);
    await restoreEntry('jan1', SPACE_A);
    all = await getAllEntries(SPACE_A);
    const janRestored = buildMonthlyReport(all, '2026-01', '2026-02-01');
    expect(janRestored.newShopCount).toBe(1);
    expect(janRestored.totalBowls).toBe(2);
    const selRestored = resolveReportSelections(
      janRestored.entries,
      janRestored.defaultCoverEntry,
      prefs['2026-01']
    );
    expect(selRestored.coverWasRemoved).toBe(false);
    expect(selRestored.coverEntry?.id).toBe('jan1');
  });
});
