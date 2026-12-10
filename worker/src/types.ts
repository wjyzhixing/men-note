export interface WorkerBindings {
  DB: D1Database;
  PHOTOS_BUCKET?: R2Bucket;
  ASSETS?: Fetcher;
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
  visited: boolean;
  linkedEntryId?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}
