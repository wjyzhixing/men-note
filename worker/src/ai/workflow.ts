import type { WorkerBindings } from '../types';
import {
  isDishViolatingConstraints,
  parseConstraintsFromQuery,
  type AiConstraint,
} from './constraints';
import { invokeStructuredLlmTool } from './llm';
import {
  PLANNER_SYSTEM_PROMPT,
  PLANNER_TOOL_SCHEMA,
  RANKER_SYSTEM_PROMPT,
  RANKER_TOOL_SCHEMA,
} from './prompts';
import {
  getTimeContextLabel,
  toolEnrichAmapDetails,
  toolEnrichBaiduDetails,
  toolFilterAndScoreCandidates,
  toolGetLiveWeather,
  toolGetUserTasteProfile,
  toolQueryCommunityReviews,
  toolSearchNearbyShops,
} from './tools';
import type {
  AiCandidateShop,
  AiRankOutputRaw,
  AiRecommendationPick,
  AiRecommendRequest,
  AiRecommendResult,
  AiRelaxSuggestion,
  AiSearchPlan,
  AiSseEvent,
  ResolvedTasteProfile,
} from './types';

function sanitizeSearchKeywords(raw: unknown, mode: 'noodle' | 'all'): string[] {
  if (!Array.isArray(raw)) return mode === 'all' ? [] : ['面馆'];
  const badAdj = /^(好吃|微辣|辣|清淡|热乎|暖胃|便宜|一人食|深夜|热汤|附近|高分|网红)$/;
  const cleaned = raw
    .map((x) => String(x || '').trim())
    .filter((k) => k.length >= 1 && k.length <= 10 && !badAdj.test(k));
  const unique = Array.from(new Set(cleaned)).slice(0, 2);
  if (unique.length === 0) return mode === 'all' ? [] : ['面馆'];
  return unique;
}

function buildRuleFallbackPlan(
  req: AiRecommendRequest,
  taste: ResolvedTasteProfile,
  constraints: AiConstraint[]
): AiSearchPlan {
  const q = req.query.trim();
  const hasNoSpicy = constraints.some((c) => c.kind === 'no_spicy' && c.hard);
  const keywords: string[] = [];
  const concepts: AiSearchPlan['noodleConcepts'] = [];

  const rules: Array<{ re: RegExp; kw: string; name: string; reason: string; cat: string; spicy?: boolean }> = [
    { re: /拉面|豚骨|日式|味增|酱油/, kw: '拉面', name: '浓厚日式拉面', reason: '汤底醇厚配溏心蛋超治愈', cat: 'ramen' },
    { re: /牛肉|牛腩|兰州|汤面|热汤|下雨|冷|暖/, kw: '牛肉面', name: '热乎清汤牛肉面', reason: '热汤驱寒，大口吃面最暖身', cat: 'chinese' },
    { re: /辣|川|重庆|小面|麻辣|重口|解馋/, kw: '重庆小面', name: '香辣重庆小面', reason: '红油麻香很开胃，一口解馋', cat: 'chinese', spicy: true },
    { re: /拌面|干拌|葱油|炸酱|燃面|炒面/, kw: '拌面', name: '现拌酱香干拌面', reason: '酱汁裹满每根面条，干爽过瘾', cat: 'dry' },
    { re: /意面|奶油|番茄|西餐|出片|闺蜜/, kw: '意面', name: '奶香/番茄手工意面', reason: '仪式感满满，颜值与口感双在线', cat: 'pasta' },
    { re: /乌冬|清淡|清爽|不油|养胃|荞麦/, kw: '乌冬', name: '清爽鲜汤乌冬面', reason: '低油顺滑，清爽暖胃无负担', cat: 'udon' },
    { re: /米线|粉|螺蛳|过桥|酸辣粉/, kw: '米线', name: '热乎清汤砂锅米线', reason: '爽滑弹牙，配菜丰富超满足', cat: 'rice' },
  ];

  for (const r of rules) {
    if (r.spicy && hasNoSpicy) continue; // PRD v3.4 R7: NEVER trigger spicy rule under "不吃辣"!
    if (r.re.test(q)) {
      if (!keywords.includes(r.kw)) keywords.push(r.kw);
      concepts.push({ name: r.name, reason: r.reason, category: r.cat });
    }
    if (keywords.length >= 2) break;
  }

  if (keywords.length === 0) {
    if (hasNoSpicy) {
      keywords.push('清汤面', '面馆');
      concepts.push({ name: '清汤现煮汤面', reason: '清淡不辣，暖胃顺口', category: 'chinese' });
    } else if (taste.favoriteCategories[0] === 'ramen') {
      keywords.push('拉面', '面馆');
      concepts.push({ name: '日式拉面', reason: '按你平时最爱的口味挑', category: 'ramen' });
    } else {
      keywords.push('面馆');
      concepts.push({ name: '招牌现煮汤面', reason: '热气腾腾永远不会出错', category: 'chinese' });
    }
  }
  if (concepts.length === 1) {
    concepts.push({
      name: hasNoSpicy ? '清爽清汤乌冬' : '人气特色面馆',
      reason: hasNoSpicy ? '不辣稳妥备选' : '附近口碑高分稳妥备选',
      category: hasNoSpicy ? 'udon' : 'chinese',
    });
  }

  const priceConstraint = constraints.find((c) => c.kind === 'max_price');
  const distConstraint = constraints.find((c) => c.kind === 'max_distance');
  const openConstraint = constraints.find((c) => c.kind === 'open_at' && c.hard);
  const maxPrice =
    typeof priceConstraint?.value === 'number'
      ? priceConstraint.value
      : req.previousContext?.lastMaxPrice;
  const radius =
    typeof distConstraint?.value === 'number'
      ? distConstraint.value
      : /很近|走路|步行|500|10分钟|就近/.test(q)
        ? 1000
        : 2000;

  return {
    empathyOpening: '收到你的点单啦～帮你按明确条件核对附近真实口碑，挑几家靠谱的馆子！',
    noodleConcepts: concepts.slice(0, 3),
    searchKeywords: keywords.slice(0, 2),
    mode: /不想吃面|别的餐馆|换点别的/.test(q) ? 'all' : 'noodle',
    radius,
    maxPrice: maxPrice && maxPrice >= 10 && maxPrice <= 500 ? maxPrice : undefined,
    mustBeOpenNow: Boolean(openConstraint) || true,
    preferSoloFriendly: constraints.some((c) => c.kind === 'prefer_solo'),
    preferLight: hasNoSpicy || constraints.some((c) => c.kind === 'prefer_light'),
    preferSpicy: !hasNoSpicy && constraints.some((c) => c.kind === 'prefer_spicy'),
    avoidKeywords: constraints
      .filter((c) => c.kind === 'avoid_ingredient' && typeof c.value === 'string')
      .map((c) => String(c.value)),
    checkWishList: true,
  };
}

function buildFallbackPick(
  cand: AiCandidateShop,
  idx: number,
  plan: AiSearchPlan,
  constraints: AiConstraint[]
): AiRecommendationPick {
  const { place, openStatus, inWishList, wishRecommendedNoodle } = cand;
  const badge =
    cand.bucket === 'pending'
      ? '部分信息待确认'
      : inWishList
        ? '清单顺路拔草'
        : openStatus === 'open' && idx === 0
          ? '符合全部条件'
          : place.amap?.rating && place.amap.rating >= 4.4
            ? '高德高分口碑'
            : place.distance <= 500
              ? '超近走几步到'
              : '稳妥人气备选';

  const parts: string[] = [];
  parts.push(`距你约 ${place.distance < 1000 ? `${place.distance}m` : `${(place.distance / 1000).toFixed(1)}km`}`);
  if (place.amap?.rating) parts.push(`高德 ${place.amap.rating.toFixed(1)} 分`);
  if (place.baidu?.rating) {
    parts.push(
      `百度 ${place.baidu.rating.toFixed(1)} 分${place.baidu.commentNum ? `（${place.baidu.commentNum}评）` : ''}`
    );
  }
  const refCost = place.amap?.cost ?? place.baidu?.cost;
  if (refCost) parts.push(`参考人均 ¥${refCost}（实际以点单为准）`);
  if (openStatus === 'open' && place.amap?.openTime) parts.push(`营业中（${place.amap.openTime}）`);
  else if (openStatus === 'closing_soon' && place.amap?.openTime) parts.push(`临近打烊（${place.amap.openTime}）`);
  if (inWishList) parts.push('刚好就在你的想吃清单里');

  const candidateDish =
    wishRecommendedNoodle ||
    (place.amap?.tags[0] ? `店里招牌${place.amap.tags[0]}` : plan.noodleConcepts[0]?.name || '店里清汤招牌面');
  const dish = isDishViolatingConstraints(candidateDish, constraints)
    ? '店里清淡不辣招牌面（建议向店员确认）'
    : candidateDish;

  return {
    poiId: place.id,
    matchScore: Math.max(72, Math.min(97, Math.round(95 - idx * 4))),
    badge,
    suggestedDish: dish,
    reason: `${parts.join('，')}。`,
    openStatus,
    inWishList,
    bucket: cand.bucket,
    matchedCount: cand.matchedCount,
    pendingCount: cand.pendingCount,
    evidenceTags: cand.evidenceTags,
    missingChecks: cand.missingChecks,
    verifiedWalkMin: cand.verifiedWalkMin,
    place,
  };
}

function buildRelaxSuggestions(
  constraints: AiConstraint[],
  plan: AiSearchPlan,
  pendingCount: number
): AiRelaxSuggestion[] {
  const suggestions: AiRelaxSuggestion[] = [];
  if (pendingCount > 0) {
    suggestions.push({
      label: `看信息待确认的 ${pendingCount} 家`,
      action: 'show_pending',
    });
  }
  if (plan.radius < 3000) {
    suggestions.push({
      label: '扩大到 3 公里',
      action: 'widen_radius',
      value: 3000,
    });
  } else if (plan.radius < 5000) {
    suggestions.push({
      label: '扩大到 5 公里',
      action: 'widen_radius',
      value: 5000,
    });
  }
  const priceHard = constraints.find((c) => c.kind === 'max_price' && c.hard && typeof c.value === 'number');
  if (priceHard && typeof priceHard.value === 'number') {
    const bumped = Math.min(200, priceHard.value + 15);
    suggestions.push({
      label: `把预算放宽到 ¥${bumped}`,
      action: 'raise_budget',
      value: bumped,
    });
  }
  if (plan.mode === 'noodle') {
    suggestions.push({
      label: '看看附近全部餐馆',
      action: 'switch_all',
    });
  }
  // Note: PRD v3.4 §4.7.2: Dietary constraints (no_spicy / avoid_ingredient) are NEVER auto-relaxed!
  return suggestions.slice(0, 3);
}

function normalizeSearchPlan(raw: Partial<AiSearchPlan>, fallback: AiSearchPlan): AiSearchPlan {
  const mode = raw.mode === 'all' ? 'all' : 'noodle';
  const radiusRaw = Number(raw.radius);
  const radius = Number.isFinite(radiusRaw)
    ? Math.min(5000, Math.max(500, Math.round(radiusRaw)))
    : fallback.radius;
  const maxPriceNum = raw.maxPrice !== undefined ? Number(raw.maxPrice) : undefined;

  const concepts =
    Array.isArray(raw.noodleConcepts) && raw.noodleConcepts.length > 0
      ? raw.noodleConcepts
          .filter((c) => c && typeof c.name === 'string' && c.name.trim())
          .slice(0, 3)
          .map((c) => ({
            name: c.name.trim().slice(0, 20),
            reason: (c.reason || '很贴合当下心情').trim().slice(0, 40),
            category: c.category || 'chinese',
          }))
      : fallback.noodleConcepts;

  return {
    empathyOpening: (raw.empathyOpening || fallback.empathyOpening).trim().slice(0, 120),
    noodleConcepts: concepts,
    searchKeywords: sanitizeSearchKeywords(raw.searchKeywords, mode),
    mode,
    radius,
    maxPrice:
      maxPriceNum !== undefined && Number.isFinite(maxPriceNum) && maxPriceNum >= 10 && maxPriceNum <= 500
        ? Math.round(maxPriceNum)
        : fallback.maxPrice,
    mustBeOpenNow: raw.mustBeOpenNow !== false,
    preferSoloFriendly: Boolean(raw.preferSoloFriendly),
    preferLight: Boolean(raw.preferLight),
    preferSpicy: Boolean(raw.preferSpicy),
    avoidKeywords: Array.isArray(raw.avoidKeywords)
      ? raw.avoidKeywords.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : [],
    checkWishList: raw.checkWishList !== false,
  };
}

/**
 * 4-stage deterministic Workflow + Tools orchestrator.
 */
export async function runAiRecommendWorkflow(
  env: WorkerBindings,
  req: AiRecommendRequest,
  userId: string | undefined,
  emit: (ev: AiSseEvent) => void
): Promise<AiRecommendResult> {
  const t0 = Date.now();
  const cleanQuery = req.query.trim().slice(0, 200);
  const timeLabel = getTimeContextLabel(req.localTime);

  if (!env.TENCENT_LBS_KEY) {
    throw new Error('服务端尚未配置腾讯位置服务密钥（TENCENT_LBS_KEY）');
  }

  // Start user taste profile + live Amap weather lookup concurrently (zero added latency!)
  const disablePersonalization = Boolean(req.disablePersonalization);
  const tastePromise = toolGetUserTasteProfile(env.DB, userId, req.tasteSummary, {
    disablePersonalization,
  });
  const weatherPromise = toolGetLiveWeather(env.AMAP_WEB_KEY, req.location.district, req.location.city);

  // --- STAGE 1: Intent & Craving Planner ---
  emit({ event: 'stage', data: { step: 'planning', label: '正在读懂你的胃口与当下心情…' } });
  const tPlanStart = Date.now();

  const [taste, weather] = await Promise.all([tastePromise, weatherPromise]);
  // PRD v3.4 R7: Use explicit user-edited constraints if passed, else parse deterministically from query
  const activeConstraints: AiConstraint[] =
    Array.isArray(req.constraints) && req.constraints.length > 0
      ? req.constraints
      : parseConstraintsFromQuery(cleanQuery, req.localTime);
  const fallbackPlan = buildRuleFallbackPlan(req, taste, activeConstraints);
  const hardSummary = activeConstraints
    .filter((c) => c.hard)
    .map((c) => c.label)
    .join('、');

  const tasteBriefParts: string[] = [];
  if (taste.favoriteCategories.length > 0) tasteBriefParts.push(`常吃高分品类: ${taste.favoriteCategories.join('/')}`);
  if (taste.topTags.length > 0) tasteBriefParts.push(`喜欢标签: ${taste.topTags.slice(0, 4).join('、')}`);
  if (taste.recentShopNames.length > 0) tasteBriefParts.push(`近7天吃过(尽量换口味): ${taste.recentShopNames.slice(0, 4).join('、')}`);
  const weatherLine = weather ? `\n当前实时天气：${weather.summary}` : '';
  const hardLine = hardSummary ? `\n用户明确硬性条件（必须严格遵守，绝不能推荐冲突项）：${hardSummary}` : '';
  const prevBrief = req.previousContext
    ? `\n上一轮上下文：原需求「${req.previousContext.lastQuery}」，关键词 [${req.previousContext.lastKeywords.join(',')}]${req.previousContext.lastMaxPrice ? `，预算<=¥${req.previousContext.lastMaxPrice}` : ''}；本轮是用户的追问微调。`
    : '';

  const plannerUserPrompt = `当前时间：${timeLabel}
当前位置：${[req.location.city, req.location.district, req.location.landmark].filter(Boolean).join(' · ') || '用户当前位置'}${weatherLine}${hardLine}
用户口味画像：${disablePersonalization ? '已关闭历史个性化（仅严格按本次需求与已设显式条件筛选）' : tasteBriefParts.join('；') || '暂无历史记录'}${prevBrief}

用户说："""${cleanQuery}"""`;

  const planRes = await invokeStructuredLlmTool<Partial<AiSearchPlan>>(env, {
    systemPrompt: PLANNER_SYSTEM_PROMPT,
    userPrompt: plannerUserPrompt,
    tool: PLANNER_TOOL_SCHEMA,
    maxTokens: 1600,
    primaryTimeoutMs: 11_000,
    fallbackTimeoutMs: 9_000,
  });

  const plan = planRes ? normalizeSearchPlan(planRes.data, fallbackPlan) : fallbackPlan;
  // Re-enforce explicit user constraints over LLM plan
  const hardDist = activeConstraints.find((c) => c.kind === 'max_distance' && typeof c.value === 'number');
  if (hardDist && typeof hardDist.value === 'number') {
    plan.radius = Math.min(5000, Math.max(500, hardDist.value));
  }
  const hardPrice = activeConstraints.find((c) => c.kind === 'max_price' && typeof c.value === 'number');
  if (hardPrice && typeof hardPrice.value === 'number') {
    plan.maxPrice = hardPrice.value;
  }
  if (activeConstraints.some((c) => c.kind === 'no_spicy' && c.hard)) {
    plan.preferSpicy = false;
    plan.searchKeywords = plan.searchKeywords.filter((k) => !/辣|重庆|小面|螺蛳/.test(k));
    if (plan.searchKeywords.length === 0) plan.searchKeywords = ['清汤面', '面馆'];
    plan.noodleConcepts = plan.noodleConcepts.filter(
      (c) => !isDishViolatingConstraints(c.name, activeConstraints)
    );
    if (plan.noodleConcepts.length === 0) {
      plan.noodleConcepts = fallbackPlan.noodleConcepts;
    }
  }
  const planMs = Date.now() - tPlanStart;

  // Stream Stage 1 plan immediately so user sees empathy reply & noodle ideas in ~1-2s!
  emit({ event: 'plan', data: plan });

  // --- STAGE 2: Parallel Deterministic Tool Runner ---
  const kwLabel = plan.searchKeywords.length > 0 ? plan.searchKeywords.join(' / ') : '附近美食';
  const baiduAk = env.BAIDU_ENABLED === '1' ? env.BAIDU_LBS_AK : undefined;
  emit({
    event: 'stage',
    data: { step: 'searching', label: `正在搜附近「${kwLabel}」并核对高德评分与营业时间…` },
  });
  const tToolsStart = Date.now();

  let [tencentPois, amapPois, baiduPois] = await Promise.all([
    toolSearchNearbyShops(env.TENCENT_LBS_KEY, {
      lat: req.location.lat,
      lng: req.location.lng,
      keywords: plan.searchKeywords,
      mode: plan.mode,
      radius: plan.radius,
    }),
    toolEnrichAmapDetails(env.AMAP_WEB_KEY, {
      lat: req.location.lat,
      lng: req.location.lng,
      keywords: plan.searchKeywords,
      mode: plan.mode,
      radius: plan.radius,
    }),
    toolEnrichBaiduDetails(baiduAk, {
      lat: req.location.lat,
      lng: req.location.lng,
      keywords: plan.searchKeywords,
      mode: plan.mode,
      radius: plan.radius,
    }),
  ]);

  // Automatic fallback widen if niche keywords returned fewer than 3 shops
  if (tencentPois.length < 3 && plan.mode === 'noodle') {
    const widenRadius = Math.max(plan.radius, 3000);
    const [extraTencent, extraAmap, extraBaidu] = await Promise.all([
      toolSearchNearbyShops(env.TENCENT_LBS_KEY, {
        lat: req.location.lat,
        lng: req.location.lng,
        keywords: ['面馆'],
        mode: 'noodle',
        radius: widenRadius,
      }),
      toolEnrichAmapDetails(env.AMAP_WEB_KEY, {
        lat: req.location.lat,
        lng: req.location.lng,
        keywords: ['面馆'],
        mode: 'noodle',
        radius: widenRadius,
      }),
      toolEnrichBaiduDetails(baiduAk, {
        lat: req.location.lat,
        lng: req.location.lng,
        keywords: ['面馆'],
        mode: 'noodle',
        radius: widenRadius,
      }),
    ]);
    const existingIds = new Set(tencentPois.map((p) => p.id));
    for (const p of extraTencent) {
      if (!existingIds.has(p.id)) {
        tencentPois.push(p);
        existingIds.add(p.id);
      }
    }
    const existingAmap = new Set(amapPois.map((p) => p.id));
    for (const a of extraAmap) {
      if (!existingAmap.has(a.id)) {
        amapPois.push(a);
        existingAmap.add(a.id);
      }
    }
    const existingBaidu = new Set(baiduPois.map((b) => b.uid));
    for (const b of extraBaidu) {
      if (b.uid && !existingBaidu.has(b.uid)) {
        baiduPois.push(b);
        existingBaidu.add(b.uid);
      }
    }
  }

  const statsMap = await toolQueryCommunityReviews(
    env.DB,
    tencentPois,
    disablePersonalization ? undefined : userId
  );
  const candidates = await toolFilterAndScoreCandidates(tencentPois, amapPois, baiduPois, statsMap, taste, plan, {
    localTime: req.localTime,
    excludePoiIds: req.excludePoiIds,
    constraints: activeConstraints,
    origin: { lat: req.location.lat, lng: req.location.lng },
    tencentKey: env.TENCENT_LBS_KEY,
    amapKey: env.AMAP_WEB_KEY,
  });
  const toolsMs = Date.now() - tToolsStart;

  if (candidates.length === 0) {
    const hardDesc = hardSummary || '当前筛选条件';
    const emptyResult: AiRecommendResult = {
      plan,
      constraints: activeConstraints,
      weather: weather ?? undefined,
      summaryTip: `附近暂未找到符合「${hardDesc}」的门店，可按下方按钮单独放宽非忌口条件再试试～`,
      picks: [],
      pendingPicks: [],
      relaxSuggestions: buildRelaxSuggestions(activeConstraints, plan, 0),
      followUpChips: ['扩大到3公里看看', '换成附近全部餐馆', '放宽预算试试'],
      provider: planRes?.provider ?? 'fallback',
      modelName: planRes?.modelName ?? 'rule-fallback',
      candidateCount: 0,
      timingMs: {
        plan: planMs,
        tools: toolsMs,
        rank: 0,
        total: Date.now() - t0,
      },
    };
    emit({ event: 'result', data: emptyResult });
    emit({ event: 'done', data: {} });
    return emptyResult;
  }

  // --- STAGE 3: Candidate Reranker & Reason Synthesis ---
  emit({
    event: 'stage',
    data: {
      step: 'ranking',
      label: `已核验 ${candidates.length} 家真实门店，正在挑出最合拍的几家…`,
    },
  });
  const tRankStart = Date.now();

  const compactCandidates = candidates.map((c) => ({
    id: c.place.id,
    title: c.place.title,
    distanceM: c.place.distance,
    category: c.place.category.split(':').pop() || c.place.category,
    amapRating: c.place.amap?.rating ?? null,
    baiduRating: c.place.baidu?.rating ?? null,
    baiduComments: c.place.baidu?.commentNum ?? null,
    costYuan: c.place.amap?.cost ?? c.place.baidu?.cost ?? null,
    openTime: c.place.amap?.openTime ?? c.place.baidu?.openTime ?? null,
    openStatus: c.openStatus,
    tags: Array.from(
      new Set([
        ...(c.place.amap?.tags ?? []),
        ...(c.place.baidu?.tags ?? []),
        ...c.place.communityStats.topTags,
      ])
    ).slice(0, 4),
    myScore: c.place.myStats?.avgScore ?? null,
    communityScore: c.place.communityStats.avgScore,
    communityReviews: c.place.communityStats.reviewCount,
    inWishList: c.inWishList,
    wishNote: c.wishRecommendedNoodle ?? null,
    recentlyEaten: c.recentlyEaten,
  }));

  const rankerUserPrompt = `当前时间：${timeLabel}${weatherLine}
用户原话："""${cleanQuery}"""
阶段1建议面类：${plan.noodleConcepts.map((c) => c.name).join('、')}${plan.maxPrice ? `；预算上限：¥${plan.maxPrice}` : ''}

以下为附近真实核验通过的 ${compactCandidates.length} 家候选门店（每家 id 均真实有效，请从中精选 3~5 家）：
${JSON.stringify(compactCandidates)}`;

  const rankRes = await invokeStructuredLlmTool<AiRankOutputRaw>(env, {
    systemPrompt: RANKER_SYSTEM_PROMPT,
    userPrompt: rankerUserPrompt,
    tool: RANKER_TOOL_SCHEMA,
    maxTokens: 2400,
    primaryTimeoutMs: 13_000,
    fallbackTimeoutMs: 10_000,
  });
  const rankMs = Date.now() - tRankStart;

  // --- STAGE 4: Grounding Verifier, Bucket Split & Dish Safety Check ---
  const candidateMap = new Map(candidates.map((c) => [c.place.id, c]));
  const verifiedPicks: AiRecommendationPick[] = [];
  const pendingPicks: AiRecommendationPick[] = [];
  const usedIds = new Set<string>();

  if (rankRes?.data && Array.isArray(rankRes.data.picks)) {
    for (const rawPick of rankRes.data.picks) {
      if (!rawPick || typeof rawPick.poiId !== 'string') continue;
      const cand = candidateMap.get(rawPick.poiId);
      if (!cand || usedIds.has(rawPick.poiId)) continue;
      usedIds.add(rawPick.poiId);

      const rawDish = (rawPick.suggestedDish || plan.noodleConcepts[0]?.name || '招牌面').trim().slice(0, 28);
      const safeDish = isDishViolatingConstraints(rawDish, activeConstraints)
        ? '清淡不辣招牌面（点单请与店家确认）'
        : rawDish;

      const scoreNum = Number(rawPick.matchScore);
      const hydrated: AiRecommendationPick = {
        poiId: cand.place.id,
        matchScore: Number.isFinite(scoreNum) ? Math.max(60, Math.min(99, Math.round(scoreNum))) : 90,
        badge:
          cand.bucket === 'pending'
            ? '信息待确认'
            : (rawPick.badge || '符合已知条件').trim().slice(0, 10),
        suggestedDish: safeDish,
        reason: (rawPick.reason || '贴合你本次筛选条件。').trim().slice(0, 110),
        openStatus: cand.openStatus,
        inWishList: cand.inWishList,
        bucket: cand.bucket,
        matchedCount: cand.matchedCount,
        pendingCount: cand.pendingCount,
        evidenceTags: cand.evidenceTags,
        missingChecks: cand.missingChecks,
        verifiedWalkMin: cand.verifiedWalkMin,
        place: cand.place,
      };
      if (cand.bucket === 'verified') {
        if (verifiedPicks.length < 5) verifiedPicks.push(hydrated);
      } else {
        if (pendingPicks.length < 5) pendingPicks.push(hydrated);
      }
    }
  }

  // Deterministic backfill WITHIN each bucket ONLY (never promotes pending to verified or adds excluded shops!)
  const verifiedCands = candidates.filter((c) => c.bucket === 'verified');
  const pendingCands = candidates.filter((c) => c.bucket === 'pending');

  for (const c of verifiedCands) {
    if (verifiedPicks.length >= Math.min(4, verifiedCands.length)) break;
    if (usedIds.has(c.place.id)) continue;
    usedIds.add(c.place.id);
    verifiedPicks.push(buildFallbackPick(c, verifiedPicks.length, plan, activeConstraints));
  }
  for (const c of pendingCands) {
    if (pendingPicks.length >= Math.min(5, pendingCands.length)) break;
    if (usedIds.has(c.place.id)) continue;
    usedIds.add(c.place.id);
    pendingPicks.push(buildFallbackPick(c, pendingPicks.length, plan, activeConstraints));
  }

  const followUpChips =
    rankRes?.data && Array.isArray(rankRes.data.followUpChips) && rankRes.data.followUpChips.length > 0
      ? rankRes.data.followUpChips
          .map((x) => String(x || '').trim())
          .filter((x) => x.length >= 2 && x.length <= 16)
          .slice(0, 3)
      : ['换更近一点的', '预算再低一点', '换个清爽口味'];

  const summaryTip =
    verifiedPicks.length === 0 && pendingPicks.length > 0
      ? `附近暂没有所有条件均已核实的门店，下方整理了 ${pendingPicks.length} 家无冲突但部分信息待确认的候选，出发前可致电店家确认～`
      : (rankRes?.data?.summaryTip || '').trim().slice(0, 60) ||
        '挑好心仪的那一碗就出发吧，吃完走出店门前记得摘下纸围裙哦～';

  const relaxSuggestions =
    verifiedPicks.length === 0
      ? buildRelaxSuggestions(activeConstraints, plan, pendingPicks.length)
      : [];

  const result: AiRecommendResult = {
    plan,
    constraints: activeConstraints,
    weather: weather ?? undefined,
    summaryTip,
    picks: verifiedPicks,
    pendingPicks,
    relaxSuggestions,
    followUpChips,
    provider: rankRes?.provider ?? planRes?.provider ?? 'fallback',
    modelName: rankRes?.modelName ?? planRes?.modelName ?? 'rule-fallback',
    candidateCount: candidates.length,
    timingMs: {
      plan: planMs,
      tools: toolsMs,
      rank: rankMs,
      total: Date.now() - t0,
    },
  };

  emit({ event: 'result', data: result });
  emit({ event: 'done', data: {} });
  return result;
}
