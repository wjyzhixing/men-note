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
  VISION_ENABLED?: string;
  VISION_BASE_URL?: string;
  VISION_API_KEY?: string;
  VISION_MODEL?: string;
  IMAGE_ENABLED?: string;
  IMAGE_BASE_URL?: string;
  IMAGE_API_KEY?: string;
  IMAGE_MODEL?: string;
  IMAGE_QUALITY?: string;
  MEETUP_ENABLED?: string;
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
  shopCity?: string;
  eatenTime?: string;
  portionSize?: string;
  nextOrderReminder?: string;
  reminderScope?: 'shop' | 'dish';
  customShopKey?: string;
  noodleOrigin?: string;
  noodleStyle?: string;
  explicitScore?: boolean;
  explicitCategory?: boolean;
  coverArt?: string;
  coverArtSource?: string;
  coverMode?: 'photo' | 'illustration';
  isPublicReview?: boolean;
  serverVersion?: number;
  changeSeq?: number;
  trashedAt?: number | null;
  purgeAfter?: number | null;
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
  city?: string;
  recommendReason?: string;
  refCost?: number;
  refOpenTime?: string;
  infoUpdatedAt?: number;
  completionType?: 'pending' | 'manual' | 'checkin';
  linkStatus?: 'none' | 'linked' | 'entry_removed';
  actualNoodleName?: string;
  visited: boolean;
  linkedEntryId?: string;
  serverVersion?: number;
  changeSeq?: number;
  trashedAt?: number | null;
  purgeAfter?: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export type PublicContributionScope = 'score_only' | 'short_review';

export interface PublicContributionRecord {
  id: string;
  entryId: string;
  poiId: string;
  shopName: string;
  noodleName: string;
  category: string;
  overallScore: number;
  scope: PublicContributionScope;
  shortComment: string;
  publicPhotoId?: string;
  publicPhotoUrl?: string;
  authorLabel: string;
  version: number;
  publishedAt: number;
  updatedAt: number;
  revokedAt?: number | null;
}

export interface SyncV2Op {
  opId: string;
  entityType: 'entry' | 'wish' | 'contribution';
  entityId: string;
  action: 'upsert' | 'trash' | 'restore' | 'purge' | 'revoke';
  baseVersion: number;
  localRev: number;
  payload?: SyncEntryPayload | SyncWishPayload | Record<string, unknown>;
}
