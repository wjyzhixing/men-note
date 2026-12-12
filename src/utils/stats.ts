import { CATEGORIES, type NoodleCategory, type NoodleEntry } from '../types/noodle';

export interface BadgeStatus {
  id: string;
  title: string;
  desc: string;
  unlocked: boolean;
  progressText: string;
  color: string;
}

export interface NoodleStats {
  totalCount: number;
  monthCount: number;
  avgScore: number | null;
  totalSpent: number;
  pricedCount: number;
  soloPercent: number;
  soloSampleCount: number;
  favoriteCategory: NoodleCategory | null;
  categoryCounts: { category: NoodleCategory; count: number; percent: number }[];
  redList: NoodleEntry[];
  blackList: NoodleEntry[];
  badges: BadgeStatus[];
}

export function computeNoodleStats(rawEntries: NoodleEntry[]): NoodleStats {
  // PRD v3.4 R4 & §3.3: Strictly exclude samples, trashed, and deleted entries from all personal stats & badges
  const entries = rawEntries.filter((e) => !e.isSample && !e.trashedAt && !e.deletedAt);
  const totalCount = entries.length;
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthCount = entries.filter((e) => e.eatenAt.startsWith(ym)).length;

  const avgScore =
    totalCount > 0
      ? Number((entries.reduce((acc, e) => acc + e.overallScore, 0) / totalCount).toFixed(1))
      : null;

  // Sum price in integer cents to avoid floating point drift; explicit 0 counts as recorded
  const pricedEntries = entries.filter((e) => typeof e.price === 'number' && Number.isFinite(e.price) && e.price >= 0);
  const pricedCount = pricedEntries.length;
  const totalSpentCents = pricedEntries.reduce((acc, e) => acc + Math.round((e.price ?? 0) * 100), 0);
  const totalSpent = Number((totalSpentCents / 100).toFixed(2));

  const companionEntries = entries.filter((e) => Boolean(e.companion));
  const soloSampleCount = companionEntries.length;
  const soloCount = companionEntries.filter((e) => e.companion === 'solo').length;
  const soloPercent = soloSampleCount > 0 ? Math.round((soloCount / soloSampleCount) * 100) : 0;

  const map = new Map<NoodleCategory, number>();
  for (const e of entries) {
    map.set(e.category, (map.get(e.category) ?? 0) + 1);
  }

  const categoryCounts = CATEGORIES.map((c) => {
    const count = map.get(c.id) ?? 0;
    return {
      category: c.id,
      count,
      percent: totalCount > 0 ? Math.round((count / totalCount) * 100) : 0,
    };
  })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);

  const favoriteCategory = categoryCounts.length > 0 ? categoryCounts[0].category : null;

  const redList = [...entries]
    .filter((e) => e.overallScore >= 4.5)
    .sort((a, b) => b.overallScore - a.overallScore || b.createdAt - a.createdAt)
    .slice(0, 6);

  const blackList = [...entries]
    .filter((e) => e.overallScore <= 2.5)
    .sort((a, b) => a.overallScore - b.overallScore || b.createdAt - a.createdAt)
    .slice(0, 6);

  const uniqueCategories = categoryCounts.length;
  const instantOrHomeCount = entries.filter((e) => e.category === 'instant' || e.isHomemade).length;
  const hasFiveStar = entries.some((e) => e.overallScore >= 5);
  const hasRamen = entries.some((e) => e.category === 'ramen');

  const badges: BadgeStatus[] = [
    {
      id: 'first-bowl',
      title: '初尝面滋味',
      desc: '记下第 1 碗面',
      unlocked: totalCount >= 1,
      progressText: totalCount >= 1 ? '已达成' : '0/1',
      color: '#E47D55',
    },
    {
      id: 'paper-apron',
      title: '纸围裙收藏家',
      desc: '打卡过日式拉面',
      unlocked: hasRamen,
      progressText: hasRamen ? '已达成' : '0/1',
      color: '#D98892',
    },
    {
      id: 'five-star',
      title: '五星鉴面师',
      desc: '邂逅 5.0 梦中情面',
      unlocked: hasFiveStar,
      progressText: hasFiveStar ? '已达成' : '0/1',
      color: '#E2AC44',
    },
    {
      id: 'solo-lover',
      title: '独享食光',
      desc: '独自吃面满 3 次',
      unlocked: soloCount >= 3,
      progressText: soloCount >= 3 ? '已达成' : `${soloCount}/3`,
      color: '#7F9E82',
    },
    {
      id: 'explorer',
      title: '全品类探索家',
      desc: '吃过 4 种面食品类',
      unlocked: uniqueCategories >= 4,
      progressText: uniqueCategories >= 4 ? '已达成' : `${uniqueCategories}/4`,
      color: '#C47755',
    },
    {
      id: 'midnight-chef',
      title: '深夜小厨娘',
      desc: '自煮或深夜泡面 2 碗',
      unlocked: instantOrHomeCount >= 2,
      progressText: instantOrHomeCount >= 2 ? '已达成' : `${instantOrHomeCount}/2`,
      color: '#917EB6',
    },
    {
      id: 'ten-bowls',
      title: '十碗面达成',
      desc: '累计记录 10 碗面',
      unlocked: totalCount >= 10,
      progressText: totalCount >= 10 ? '已达成' : `${totalCount}/10`,
      color: '#D95D48',
    },
    {
      id: 'diary-writer',
      title: '吃面文艺少女',
      desc: '写过 3 篇认真碎碎念',
      unlocked: entries.filter((e) => e.note.trim().length >= 20).length >= 3,
      progressText:
        entries.filter((e) => e.note.trim().length >= 20).length >= 3
          ? '已达成'
          : `${entries.filter((e) => e.note.trim().length >= 20).length}/3`,
      color: '#6A8BA6',
    },
  ];

  return {
    totalCount,
    monthCount,
    avgScore,
    totalSpent,
    pricedCount,
    soloPercent,
    soloSampleCount,
    favoriteCategory,
    categoryCounts,
    redList,
    blackList,
    badges,
  };
}
