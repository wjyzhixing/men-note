import type { ExternalAmapInfo, ExternalBaiduInfo, PlaceStatsAggregation } from '../places';
import type { AiConstraint } from './constraints';

export type AiOpenStatus = 'open' | 'closing_soon' | 'midday_break' | 'closed' | 'unknown';

export interface AiTasteSummaryInput {
  favoriteCategories?: string[];
  topTags?: string[];
  recentShopNames?: string[];
  blacklistedShopNames?: string[];
  blacklistedPoiIds?: string[];
  wishShops?: Array<{
    shopName: string;
    poiId?: string;
    area?: string;
    recommendedNoodle?: string;
  }>;
}

export interface AiRecommendRequest {
  query: string;
  location: {
    lat: number;
    lng: number;
    city?: string;
    district?: string;
    landmark?: string;
  };
  localTime?: string; // "HH:mm" or ISO string
  excludePoiIds?: string[];
  constraints?: AiConstraint[]; // PRD v3.4 R7: explicit structured constraints editable by user
  tasteSummary?: AiTasteSummaryInput;
  disablePersonalization?: boolean; // PRD v4.0 AC22: bypass historical taste profile on backend
  previousContext?: {
    lastQuery: string;
    lastKeywords: string[];
    lastMaxPrice?: number;
  };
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

export interface ResolvedTasteProfile {
  favoriteCategories: string[];
  topTags: string[];
  recentShopNames: string[];
  blacklistedShopNames: Set<string>;
  blacklistedPoiIds: Set<string>;
  wishByPoiId: Map<string, { shopName: string; recommendedNoodle?: string }>;
  wishByNormName: Map<string, { shopName: string; recommendedNoodle?: string }>;
  totalEntriesCount: number;
}

export interface HydratedNearbyPlace {
  id: string;
  title: string;
  address: string;
  tel?: string;
  category: string;
  distance: number;
  location: { lat: number; lng: number };
  city?: string;
  district?: string;
  myStats?: PlaceStatsAggregation['myStats'];
  communityStats: PlaceStatsAggregation['communityStats'];
  amap?: ExternalAmapInfo;
  baidu?: ExternalBaiduInfo;
}

export interface AiCandidateShop {
  place: HydratedNearbyPlace;
  openStatus: AiOpenStatus;
  inWishList: boolean;
  wishRecommendedNoodle?: string;
  recentlyEaten: boolean;
  preScore: number;
  bucket: 'verified' | 'pending';
  matchedCount: number;
  pendingCount: number;
  evidenceTags: string[];
  missingChecks: string[];
  verifiedWalkMin?: number;
}

export interface AiRankedPickRaw {
  poiId: string;
  matchScore: number;
  badge: string;
  suggestedDish: string;
  reason: string;
}

export interface AiRankOutputRaw {
  summaryTip: string;
  picks: AiRankedPickRaw[];
  followUpChips: string[];
}

export interface AiRecommendationPick {
  poiId: string;
  matchScore: number;
  badge: string;
  suggestedDish: string;
  reason: string;
  openStatus: AiOpenStatus;
  inWishList: boolean;
  bucket: 'verified' | 'pending';
  matchedCount: number;
  pendingCount: number;
  evidenceTags: string[];
  missingChecks: string[];
  verifiedWalkMin?: number;
  place: HydratedNearbyPlace;
}

export interface AiRelaxSuggestion {
  label: string;
  action: 'show_pending' | 'widen_radius' | 'raise_budget' | 'switch_all';
  value?: number;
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
  constraints: AiConstraint[];
  weather?: AiWeatherContext;
  summaryTip: string;
  picks: AiRecommendationPick[];
  pendingPicks: AiRecommendationPick[];
  relaxSuggestions: AiRelaxSuggestion[];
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

export type AiSseEvent =
  | { event: 'stage'; data: { step: 'planning' | 'searching' | 'ranking'; label: string } }
  | { event: 'plan'; data: AiSearchPlan }
  | { event: 'result'; data: AiRecommendResult }
  | { event: 'error'; data: { error: string } }
  | { event: 'done'; data: Record<string, never> };
