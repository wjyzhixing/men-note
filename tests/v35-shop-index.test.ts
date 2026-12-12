import { describe, expect, it } from 'vitest';
import type { NoodleEntry, ShopPrefRecord, WishItem } from '../src/types/noodle';
import {
  buildRepeatOrderPrefill,
  buildShopIndex,
  checkDuplicateWish,
  findNearbyPendingWishShops,
  findPendingWishesForShop,
  getFrequentShops,
  isGenericWishDish,
  resolveEntryShopKey,
} from '../src/utils/shopIndex';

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

function makeWish(overrides: Partial<WishItem> & { id: string }): WishItem {
  return {
    shopName: '木桥面馆 · 河西店',
    recommendedNoodle: '柚子盐拉面',
    visited: false,
    completionType: 'pending',
    linkStatus: 'none',
    createdAt: 1767500000000,
    updatedAt: 1767500000000,
    ...overrides,
  };
}

describe('v3.5 PRD §10.2 Fixed Test Fixture (Shop Index & F3 Revisit Archive)', () => {
  const fixtureEntries: NoodleEntry[] = [
    makeEntry({
      id: 'f-1',
      eatenAt: '2025-12-31',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      shopLat: 31.2304,
      shopLng: 121.4737,
      noodleName: '酱油拉面',
      overallScore: 4.5,
      price: 30,
      revisit: 'maybe',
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
      shopLat: 31.2304,
      shopLng: 121.4737,
      noodleName: '柚子盐拉面',
      portionSize: '普通份',
      overallScore: 5.0,
      price: 26,
      revisit: 'must',
      createdAt: 1767500100000,
    }),
    makeEntry({
      id: 'f-3',
      eatenAt: '2026-01-04',
      eatenTime: '18:40',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      shopLat: 31.2304,
      shopLng: 121.4737,
      noodleName: '味噌拉面',
      overallScore: 4.5,
      price: undefined,
      revisit: 'maybe',
      note: '同日第二碗',
      createdAt: 1767523200000,
    }),
    makeEntry({
      id: 'f-4',
      eatenAt: '2026-01-10',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopCity: '上海市',
      shopLat: 31.2304,
      shopLng: 121.4737,
      noodleName: '柚子盐拉面',
      portionSize: '普通份',
      overallScore: 4.5,
      price: 28,
      revisit: 'must',
      nextOrderReminder: '面选偏硬',
      reminderScope: 'dish',
      createdAt: 1768020000000,
    }),
    makeEntry({
      id: 'f-5',
      eatenAt: '2026-01-11',
      shopName: '木桥面馆 · 河东店',
      poiId: 'poi-hedong',
      shopCity: '上海市',
      shopLat: 31.2412,
      shopLng: 121.5015,
      noodleName: '酱油拉面',
      overallScore: 3.5,
      price: 0,
      revisit: 'maybe',
      note: '不同门店 ID，赠餐',
      createdAt: 1768100000000,
    }),
  ];

  it('computes exact visitDays=3, totalBowls=4, avgScore=4.6, and ¥2 same-spec price delta for 河西店', () => {
    const idx = buildShopIndex(fixtureEntries, []);
    const hexi = idx.byKey.get('poi:poi-hexi');
    const hedong = idx.byKey.get('poi:poi-hedong');

    expect(idx.allShops).toHaveLength(2);
    expect(hexi).toBeDefined();
    expect(hedong).toBeDefined();

    // Exact §10.2 fixture assertions
    expect(hexi!.totalBowls).toBe(4);
    expect(hexi!.visitDays).toBe(3); // 2025-12-31, 2026-01-04 (2 bowls = 1 day), 2026-01-10
    expect(hexi!.avgScore).toBe(4.6); // (4.5 + 5.0 + 4.5 + 4.5) / 4 = 4.625 -> 4.6
    expect(hexi!.pinStatus).toBe('must');
    expect(hexi!.hasFiveStar).toBe(true);
    expect(hexi!.showFiveStarCrownOnMap).toBe(true);
    expect(hexi!.firstVisitDate).toBe('2025-12-31');
    expect(hexi!.latestVisitDate).toBe('2026-01-10');

    // Private reminder scoped to 河西店 ONLY, never visible in 河东店 (AC17)
    expect(hexi!.activeReminders).toHaveLength(1);
    expect(hexi!.activeReminders[0].text).toBe('面选偏硬');
    expect(hedong!.activeReminders).toHaveLength(0);

    // Same-spec price delta for 柚子盐拉面 (普通份: ¥26 -> ¥28 = +¥2)
    const yuzu = hexi!.dishGroups.find((d) => d.canonicalName === '柚子盐拉面');
    expect(yuzu).toBeDefined();
    expect(yuzu!.count).toBe(2);
    expect(yuzu!.priceTrend).toEqual({
      portionSize: '普通份',
      firstPrice: 26,
      latestPrice: 28,
      delta: 2,
      firstDate: '2026-01-04',
      latestDate: '2026-01-10',
    });

    // Frequent shops ranking: 河西店 (3 days) above 河东店 (1 day)
    const freq = getFrequentShops(idx.allShops);
    expect(freq.map((s) => s.poiId)).toEqual(['poi-hexi', 'poi-hedong']);
  });

  it('supports manual dish alias merging & undo via ShopPrefRecord', () => {
    const entries = [
      makeEntry({ id: 'a1', poiId: 'p1', noodleName: '柚子盐拉面', overallScore: 5.0, price: 26, portionSize: '普通份', eatenAt: '2026-01-01' }),
      makeEntry({ id: 'a2', poiId: 'p1', noodleName: '柚子盐拉面（加蛋）', overallScore: 4.5, price: 30, portionSize: '普通份', eatenAt: '2026-01-05' }),
    ];
    const pref: ShopPrefRecord = {
      storageKey: 'guest::poi:p1',
      spaceId: 'guest',
      shopKey: 'poi:p1',
      dishAliases: { '柚子盐拉面（加蛋）': '柚子盐拉面' },
      dismissedReminderEntryIds: [],
      updatedAt: Date.now(),
    };

    const merged = buildShopIndex(entries, [], [pref]).byKey.get('poi:p1')!;
    expect(merged.dishGroups).toHaveLength(1);
    expect(merged.dishGroups[0].canonicalName).toBe('柚子盐拉面');
    expect(merged.dishGroups[0].aliases).toEqual(['柚子盐拉面（加蛋）']);
    expect(merged.dishGroups[0].count).toBe(2);

    // Without portionSize, priceTrend stays undefined (no fake price comparison!)
    const unspecEntries = [
      makeEntry({ id: 'u1', poiId: 'p2', noodleName: '牛肉面', price: 22, eatenAt: '2026-01-01' }),
      makeEntry({ id: 'u2', poiId: 'p2', noodleName: '牛肉面', price: 28, eatenAt: '2026-01-10' }),
    ];
    const unspec = buildShopIndex(unspecEntries, []).byKey.get('poi:p2')!;
    expect(unspec.dishGroups[0].priceTrend).toBeUndefined();
    expect(unspec.dishGroups[0].historicalPrices).toHaveLength(2);
  });
});

describe('v3.5 AC15 — Footprint Pin Rules, Same-Name Branches, Unlocated & Homemade Exclusion', () => {
  it('separates same-name branches by poiId, hides crown on blacklist, excludes homemade & unlocated from viewport count', () => {
    const entries: NoodleEntry[] = [
      // Same-name branch A: historical 5-star THEN latest visit is blacklist ('no')
      makeEntry({
        id: 'b1',
        shopName: '一兰拉面',
        poiId: 'poi-branch-a',
        shopCity: '上海市',
        shopLat: 31.22,
        shopLng: 121.45,
        overallScore: 5.0,
        revisit: 'must',
        eatenAt: '2026-01-01',
      }),
      makeEntry({
        id: 'b2',
        shopName: '一兰拉面',
        poiId: 'poi-branch-a',
        shopCity: '上海市',
        shopLat: 31.22,
        shopLng: 121.45,
        overallScore: 2.0,
        revisit: 'no',
        eatenAt: '2026-02-01',
      }),
      // Same-name branch B: different poiId
      makeEntry({
        id: 'b3',
        shopName: '一兰拉面',
        poiId: 'poi-branch-b',
        shopCity: '南京市',
        shopLat: 32.06,
        shopLng: 118.79,
        overallScore: 4.5,
        revisit: 'maybe',
        eatenAt: '2026-02-02',
      }),
      // Homemade entry -> NEVER placed on map or backfill list
      makeEntry({
        id: 'home-1',
        shopName: '自家小厨房',
        isHomemade: true,
        overallScore: 5.0,
        eatenAt: '2026-02-03',
      }),
      // Unlocated shop entry -> goes to pendingLocationEntries, NOT viewportShops
      makeEntry({
        id: 'noloc-1',
        shopName: '老巷拌面摊',
        shopCity: '上海市',
        overallScore: 4.0,
        eatenAt: '2026-02-04',
      }),
    ];

    const wishes: WishItem[] = [
      // Pending wish on visited branch B -> becomes corner badge on branch B (still 1 pin!)
      makeWish({ id: 'w1', shopName: '一兰拉面', poiId: 'poi-branch-b', city: '南京市', lat: 32.06, lng: 118.79, recommendedNoodle: '抹茶布丁面' }),
      // Unvisited pending wish -> standalone yellow bookmark pin
      makeWish({ id: 'w2', shopName: '巷口小面', poiId: 'poi-wish-only', city: '上海市', lat: 31.23, lng: 121.48, recommendedNoodle: '豌杂面' }),
      // Unlocated wish -> goes to pendingLocationWishes
      makeWish({ id: 'w3', shopName: '朋友安利的面馆', recommendedNoodle: '招牌拌面' }),
    ];

    const idx = buildShopIndex(entries, wishes);

    // Homemade must return null key and never appear
    expect(resolveEntryShopKey(entries[3])).toBeNull();
    expect(idx.allShops.some((s) => s.shopName === '自家小厨房')).toBe(false);
    expect(idx.pendingLocationEntries.map((e) => e.id)).toEqual(['noloc-1']);
    expect(idx.pendingLocationWishes.map((w) => w.id)).toEqual(['w3']);

    // Located shops = branch-a, branch-b, wish-only (3 pins total; unlocated NOT included)
    expect(idx.locatedFilteredShops).toHaveLength(3);

    const branchA = idx.byKey.get('poi:poi-branch-a')!;
    expect(branchA.pinStatus).toBe('blacklist');
    expect(branchA.hasFiveStar).toBe(true); // kept in detail!
    expect(branchA.showFiveStarCrownOnMap).toBe(false); // hidden on map when latest is blacklist!

    const branchB = idx.byKey.get('poi:poi-branch-b')!;
    expect(branchB.pinStatus).toBe('visited');
    expect(branchB.showWishBadge).toBe(true); // visited + pending wish = corner badge, 1 pin!

    const wishOnly = idx.byKey.get('poi:poi-wish-only')!;
    expect(wishOnly.pinStatus).toBe('wish');
    expect(wishOnly.showWishBadge).toBe(false);

    // City filter isolates Nanjing even without GPS
    const nanjingIdx = buildShopIndex(entries, wishes, [], { city: '南京' });
    expect(nanjingIdx.locatedFilteredShops.map((s) => s.poiId)).toEqual(['poi-branch-b']);

    // Deleting the last bowl at branch B leaves its pending wish visible as 'wish' pin!
    const afterDeleteB = buildShopIndex(
      entries.filter((e) => e.id !== 'b3'),
      wishes
    );
    const branchBAfter = afterDeleteB.byKey.get('poi:poi-branch-b')!;
    expect(branchBAfter.totalBowls).toBe(0);
    expect(branchBAfter.pinStatus).toBe('wish');
    expect(branchBAfter.pendingWishes).toHaveLength(1);
  });
});

describe('v3.5 AC16 & AC17 — Smart Wish Rules & Repeat-Order Prefill', () => {
  it('detects exact duplicate shop+dish vs allowing different dish at the same shop', () => {
    const existing: WishItem[] = [
      makeWish({ id: 'w-yuzu', poiId: 'poi-hexi', shopName: '木桥面馆 · 河西店', recommendedNoodle: '柚子盐拉面' }),
    ];

    const dup = checkDuplicateWish(existing, {
      poiId: 'poi-hexi',
      shopName: '木桥面馆 · 河西店',
      recommendedNoodle: '柚子盐拉面',
    });
    expect(dup.kind).toBe('exact_duplicate');
    expect(dup.existingWish?.id).toBe('w-yuzu');

    const newDish = checkDuplicateWish(existing, {
      poiId: 'poi-hexi',
      shopName: '木桥面馆 · 河西店',
      recommendedNoodle: '酱油拉面',
    });
    expect(newDish.kind).toBe('same_shop_new_dish');
    expect(newDish.sameShopWishes).toHaveLength(1);

    expect(isGenericWishDish('到店尝尝招牌面')).toBe(true);
    expect(isGenericWishDish('柚子盐拉面')).toBe(false);
  });

  it('finds nearby located pending wish shops deduplicated by shop within radius', () => {
    const wishes: WishItem[] = [
      makeWish({ id: 'w1', poiId: 'p1', shopName: '河西店', lat: 31.2305, lng: 121.4738, recommendedNoodle: '柚子盐' }),
      makeWish({ id: 'w2', poiId: 'p1', shopName: '河西店', lat: 31.2305, lng: 121.4738, recommendedNoodle: '酱油面' }),
      makeWish({ id: 'w3', poiId: 'p2', shopName: '远郊店', lat: 31.4000, lng: 121.6000, recommendedNoodle: '牛肉面' }),
      makeWish({ id: 'w4', poiId: 'p3', shopName: '无坐标店', recommendedNoodle: '干拌面' }),
    ];

    const nearby = findNearbyPendingWishShops(wishes, { lat: 31.2304, lng: 121.4737 }, 1500);
    expect(nearby.shopCount).toBe(1);
    expect(nearby.wishCount).toBe(2);

    const matched = findPendingWishesForShop(wishes, { poiId: 'p1', shopName: '河西店' });
    expect(matched.exactMatches.map((w) => w.id)).toEqual(['w1', 'w2']);
  });

  it('builds F3 repeat-order prefill copying ONLY shop/dish/category/spec and excluding photos/scores/notes', () => {
    const source = makeEntry({
      id: 'orig-1',
      shopName: '木桥面馆 · 河西店',
      poiId: 'poi-hexi',
      shopAddress: '河西路 88 号',
      shopCity: '上海市',
      shopLat: 31.2304,
      shopLng: 121.4737,
      noodleName: '柚子盐拉面',
      category: 'ramen',
      portionSize: '普通份',
      overallScore: 5.0,
      price: 26,
      revisit: 'must',
      note: '汤很清爽',
      photos: ['/api/uploads/private-1.jpg'],
      eatenAt: '2026-01-04',
    });

    const prefill = buildRepeatOrderPrefill(source);
    expect(prefill.shopName).toBe('木桥面馆 · 河西店');
    expect(prefill.noodleName).toBe('柚子盐拉面');
    expect(prefill.poiId).toBe('poi-hexi');
    expect(prefill.portionSize).toBe('普通份');
    expect(prefill.repeatHint.previousPrice).toBe(26);
    expect(prefill.repeatHint.previousScore).toBe(5.0);
    expect(prefill.repeatHint.previousNote).toBe('汤很清爽');
    // Must not carry photos / score / revisit / id as form fields
    expect((prefill as Record<string, unknown>).photos).toBeUndefined();
    expect((prefill as Record<string, unknown>).overallScore).toBeUndefined();
    expect((prefill as Record<string, unknown>).revisit).toBeUndefined();
    expect((prefill as Record<string, unknown>).id).toBeUndefined();
  });
});
