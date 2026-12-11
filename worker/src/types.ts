export interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

export interface WorkerBindings {
  DB: D1Database;
  PHOTOS_BUCKET?: R2Bucket;
  ASSETS?: Fetcher;
  AI?: WorkersAiBinding;
  TENCENT_LBS_KEY?: string;
  AMAP_WEB_KEY?: string;
  BAIDU_LBS_AK?: string;
  BAIDU_ENABLED?: string;
  AMAP_JS_KEY?: string;
  AMAP_JS_SECURITY_CODE?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
}

export interface AuthUser {
  id: string;
  username: string;
  nickname: string;
  createdAt: number;
}

export interface SyncEntryPayload {
  id: string;
  noodleName: string;
  shopName: string;
  isHomemade: boolean;
  category: string;
  overallScore: number;
  subScores?: {
    noodle: number;
    soupOrSauce: number;
    toppings: number;
    vibe: number;
  };
  revisit: 'must' | 'maybe' | 'no';
  stamp?: string;
  tags: string[];
  price?: number;
  eatenAt: string;
  weather?: string;
  companion?: string;
  note: string;
  photos: string[];
  useFilmFilter: boolean;
  poiId?: string;
  shopAddress?: string;
  shopLat?: number;
  shopLng?: number;
  isPublicReview?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface SyncWishPayload {
  id: string;
  shopName: string;
  recommendedNoodle: string;
  area?: string;
  source?: string;
  memo?: string;
  poiId?: string;
  address?: string;
  tel?: string;
  lat?: number;
  lng?: number;
  visited: boolean;
  linkedEntryId?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}
