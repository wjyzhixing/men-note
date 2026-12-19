import { resolveApiUrl } from './api';
import {
  CATEGORY_MAP,
  type AiConstraint,
  type AiRelaxSuggestion,
  type NearbyPlace,
  type NoodleEntry,
  type ResolvedLocation,
  type WishItem,
} from '../types/noodle';

export type AiOpenStatus = 'open' | 'closing_soon' | 'midday_break' | 'closed' | 'unknown';

export interface AiTasteSummary {
  favoriteCategories: string[];
  topTags: string[];
  recentShopNames: string[];
  blacklistedShopNames: string[];
  blacklistedPoiIds: string[];
  wishShops: Array<{
    shopName: string;
    poiId?: string;
    area?: string;
    recommendedNoodle?: string;
  }>;
}

export interface AiNoodleConcept {
  name: string;
  reason: string;
  category: string;
}

export interface AiSearchPlan {
  empathyOpening: string;
  noodleConcepts: AiNoodleConcept[];
  searchKeywords: string[];
  mode: 'noodle' | 'all';
  radius: number;
  maxPrice?: number;
  mustBeOpenNow: boolean;
  preferSoloFriendly: boolean;
  preferLight: boolean;
  preferSpicy: boolean;
  avoidKeywords: string[];
  checkWishList: boolean;
}

export interface AiRecommendationPick {
  poiId: string;
  matchScore: number;
  badge: string;
  suggestedDish: string;
  reason: string;
  openStatus: AiOpenStatus;
  inWishList: boolean;
  bucket?: 'verified' | 'pending';
  matchedCount?: number;
  pendingCount?: number;
  evidenceTags?: string[];
  missingChecks?: string[];
  verifiedWalkMin?: number;
  place: NearbyPlace;
}

export interface AiWeatherContext {
  city: string;
  weather: string;
  temperature: number;
  humidity?: string;
  summary: string;
}

export interface AiRecommendResult {
  plan: AiSearchPlan;
  constraints?: AiConstraint[];
  weather?: AiWeatherContext;
  summaryTip: string;
  picks: AiRecommendationPick[];
  pendingPicks?: AiRecommendationPick[];
  relaxSuggestions?: AiRelaxSuggestion[];
  followUpChips: string[];
  provider: 'primary' | 'workers_ai' | 'fallback';
  modelName: string;
  candidateCount: number;
  timingMs: {
    plan: number;
    tools: number;
    rank: number;
    total: number;
  };
}

const AI_SESSION_KEY = 'men-note:ai-last:v1';
const AI_SESSION_TTL_MS = 15 * 60_000;

export function loadCachedAiSession(): {
  query: string;
  result: AiRecommendResult;
  shownPoiIds: string[];
} | null {
  try {
    const raw = sessionStorage.getItem(AI_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      savedAt: number;
      query: string;
      result: AiRecommendResult;
      shownPoiIds: string[];
    };
    if (!parsed?.result || Date.now() - parsed.savedAt > AI_SESSION_TTL_MS) return null;
    return {
      query: parsed.query || '',
      result: parsed.result,
      shownPoiIds: Array.isArray(parsed.shownPoiIds) ? parsed.shownPoiIds : [],
    };
  } catch {
    return null;
  }
}

export function saveCachedAiSession(data: {
  query: string;
  result: AiRecommendResult;
  shownPoiIds: string[];
}): void {
  try {
    sessionStorage.setItem(AI_SESSION_KEY, JSON.stringify({ ...data, savedAt: Date.now() }));
  } catch {
    // ignore
  }
}

export interface AiStageEvent {
  step: 'planning' | 'searching' | 'ranking';
  label: string;
}

export interface AiRecommendRequestPayload {
  query: string;
  location: {
    lat: number;
    lng: number;
    city?: string;
    district?: string;
    landmark?: string;
  };
  localTime?: string;
  excludePoiIds?: string[];
  constraints?: AiConstraint[];
  tasteSummary?: AiTasteSummary;
  disablePersonalization?: boolean;
  previousContext?: {
    lastQuery: string;
    lastKeywords: string[];
    lastMaxPrice?: number;
  };
}

export function buildLocalTasteSummary(
  entries: NoodleEntry[],
  wishes: WishItem[]
): { summary: AiTasteSummary; realEntryCount: number; blacklistCount: number; wishCount: number } {
  const realEntries = entries.filter((e) => !e.isSample && !e.trashedAt && !e.deletedAt);
  const catFreq = new Map<string, number>();
  const tagFreq = new Map<string, number>();
  const recentShopNames: string[] = [];
  const blacklistedShopNames: string[] = [];
  const blacklistedPoiIds: string[] = [];

  const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);

  for (const e of realEntries) {
    if (e.revisit === 'no') {
      if (e.poiId && !blacklistedPoiIds.includes(e.poiId)) blacklistedPoiIds.push(e.poiId);
      if (e.shopName && !blacklistedShopNames.includes(e.shopName)) {
        blacklistedShopNames.push(e.shopName);
      }
    }
    if (e.overallScore >= 4.0) {
      const catLabel = CATEGORY_MAP[e.category]?.label || e.category;
      catFreq.set(catLabel, (catFreq.get(catLabel) ?? 0) + 1);
      for (const t of e.tags) {
        tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);
      }
    }
    if (e.eatenAt >= sevenDaysAgo && !e.isHomemade && e.shopName && !recentShopNames.includes(e.shopName)) {
      recentShopNames.push(e.shopName);
    }
  }

  const pendingWishes = wishes.filter((w) => !w.visited && !w.isSample && !w.trashedAt && !w.deletedAt);

  return {
    summary: {
      favoriteCategories: Array.from(catFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([c]) => c),
      topTags: Array.from(tagFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([t]) => t),
      recentShopNames: recentShopNames.slice(0, 6),
      blacklistedShopNames: blacklistedShopNames.slice(0, 20),
      blacklistedPoiIds: blacklistedPoiIds.slice(0, 20),
      wishShops: pendingWishes.slice(0, 25).map((w) => ({
        shopName: w.shopName,
        poiId: w.poiId,
        area: w.area,
        recommendedNoodle: w.recommendedNoodle,
      })),
    },
    realEntryCount: realEntries.length,
    blacklistCount: Math.max(blacklistedShopNames.length, blacklistedPoiIds.length),
    wishCount: pendingWishes.length,
  };
}

export function getLocalHmTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function toAiLocation(loc: ResolvedLocation) {
  return {
    lat: loc.lat,
    lng: loc.lng,
    city: loc.city,
    district: loc.district,
    landmark: loc.landmark,
  };
}

export async function streamAiNoodleRecommend(
  payload: AiRecommendRequestPayload,
  token: string | undefined,
  handlers: {
    onStage?: (stage: AiStageEvent) => void;
    onPlan?: (plan: AiSearchPlan) => void;
    onResult?: (result: AiRecommendResult) => void;
    onError?: (message: string) => void;
  },
  signal?: AbortSignal
): Promise<AiRecommendResult | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(resolveApiUrl('/api/ai/recommend'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson?.error) msg = errJson.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const json = (await res.json()) as AiRecommendResult;
    handlers.onPlan?.(json.plan);
    handlers.onResult?.(json);
    return json;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: AiRecommendResult | null = null;

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawData);
      if (eventName === 'stage') handlers.onStage?.(parsed as AiStageEvent);
      else if (eventName === 'plan') handlers.onPlan?.(parsed as AiSearchPlan);
      else if (eventName === 'result') {
        finalResult = parsed as AiRecommendResult;
        handlers.onResult?.(finalResult);
      } else if (eventName === 'error') {
        handlers.onError?.((parsed as { error?: string }).error || 'AI 选面暂时遇到一点小状况');
      }
    } catch {
      // ignore malformed SSE chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) processBlock(part);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }

  return finalResult;
}
