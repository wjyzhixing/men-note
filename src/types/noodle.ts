export type NoodleCategory =
  | 'ramen'
  | 'chinese'
  | 'dry'
  | 'pasta'
  | 'udon'
  | 'riceNoodle'
  | 'instant'
  | 'other';

export type RevisitChoice = 'must' | 'maybe' | 'no';

export type WeatherType = 'sunny' | 'cloudy' | 'rainy' | 'snowy' | 'night';

export type CompanionType = 'solo' | 'partner' | 'friends' | 'family';

export type StampId =
  | 'soul-hit'
  | 'solo-friendly'
  | 'rainy-day'
  | 'midnight'
  | 'worth-queue'
  | 'perfect-egg'
  | 'light-fresh'
  | 'ouch';

export interface SubScores {
  noodle: number;
  soupOrSauce: number;
  toppings: number;
  vibe: number;
}

export interface NoodleEntry {
  id: string;
  noodleName: string;
  shopName: string;
  isHomemade: boolean;
  category: NoodleCategory;
  overallScore: number; // 0.5 ~ 5.0 (step 0.5)
  subScores?: SubScores;
  revisit: RevisitChoice;
  stamp?: StampId;
  tags: string[];
  price?: number;
  eatenAt: string; // YYYY-MM-DD
  weather?: WeatherType;
  companion?: CompanionType;
  note: string;
  photos: string[]; // compressed DataURLs or /api/uploads/:id URLs (1~4)
  useFilmFilter: boolean;
  poiId?: string;
  shopAddress?: string;
  shopLat?: number;
  shopLng?: number;
  /** v3.5 F1/F3 shop city, exact meal time, portion spec, private order reminder & branch override */
  shopCity?: string;
  eatenTime?: string; // HH:mm (optional)
  portionSize?: string; // e.g. '小份' | '普通份' | '大份'
  nextOrderReminder?: string; // strictly private; never synced to public contributions
  reminderScope?: 'shop' | 'dish';
  customShopKey?: string;
  /** v3.6 F4 noodle origin/style metadata & explicit user-selection markers */
  noodleOrigin?: string;
  noodleStyle?: string;
  explicitScore?: boolean;
  explicitCategory?: boolean;
  /** v4.1 F9 private illustrated home cover (never stored inside photos[] or public reviews) */
  coverArt?: string;
  coverArtSource?: string;
  coverMode?: 'photo' | 'illustration';
  /** Legacy v2-v3.2 flag; v3.4 uses separate PublicContribution records */
  isPublicReview?: boolean;
  /** Flagged on v3->v4 upgrade so user can review previously auto-shared entries */
  legacyPublicPending?: boolean;
  isSample?: boolean;
  /** v3.4 R2 workspace isolation */
  spaceId?: string;
  storageKey?: string;
  migratedFromGuestId?: string;
  /** v3.4 R3 & R5 sync versioning and 30-day soft trash */
  serverVersion?: number;
  localRev?: number;
  changeSeq?: number;
  trashedAt?: number | null;
  purgeAfter?: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  dirty?: boolean;
}

export interface WishItem {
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
  /** v3.5 F2 smart wish metadata & completion lifecycle */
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
  isSample?: boolean;
  spaceId?: string;
  storageKey?: string;
  migratedFromGuestId?: string;
  serverVersion?: number;
  localRev?: number;
  changeSeq?: number;
  trashedAt?: number | null;
  purgeAfter?: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  dirty?: boolean;
}

export type PublicContributionScope = 'score_only' | 'short_review';

export interface PublicContribution {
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
  spaceId?: string;
  storageKey?: string;
  pendingRevoke?: boolean;
}

export interface SyncV2Op {
  opId: string;
  spaceId?: string;
  entityType: 'entry' | 'wish' | 'contribution';
  entityId: string;
  action: 'upsert' | 'trash' | 'restore' | 'purge' | 'revoke';
  baseVersion: number;
  localRev: number;
  payload?: Partial<NoodleEntry> | Partial<WishItem> | Record<string, unknown>;
  createdAt?: number;
}

export interface SyncConflictItem {
  id: string;
  spaceId: string;
  opId: string;
  entityType: 'entry' | 'wish';
  entityId: string;
  reason: 'version_mismatch' | 'trashed_on_server' | 'purged_on_server';
  serverVersion: number;
  localSnapshot: NoodleEntry | WishItem;
  serverSnapshot: NoodleEntry | WishItem;
  createdAt: number;
}

export interface BackupStagingBatch {
  id: string;
  spaceId: string;
  label: string;
  createdAt: number;
  entryCount: number;
  wishCount: number;
  entries: NoodleEntry[];
  wishes: WishItem[];
}

export interface ShopPrefRecord {
  storageKey: string; // `${spaceId}::${shopKey}`
  spaceId: string;
  shopKey: string;
  /** Maps raw dish name -> canonical merged dish name for F3 in-shop menu */
  dishAliases: Record<string, string>;
  /** Entry IDs whose private nextOrderReminder has been marked "用过了" */
  dismissedReminderEntryIds: string[];
  updatedAt: number;
}

export type FootprintStatusFilter =
  | 'all'
  | 'wish'
  | 'visited'
  | 'must'
  | 'blacklist'
  | 'fiveStar';

export type FootprintPinStatus = 'visited' | 'must' | 'blacklist' | 'wish';

export interface MapViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
  zoom?: number;
}

export interface ShopDishSummary {
  canonicalName: string;
  aliases: string[];
  count: number;
  avgScore: number;
  latestPrice?: number;
  latestEatenAt: string;
  entries: NoodleEntry[];
  priceTrend?: {
    portionSize: string;
    firstPrice: number;
    latestPrice: number;
    delta: number;
    firstDate: string;
    latestDate: string;
  };
  historicalPrices: Array<{
    eatenAt: string;
    price: number;
    portionSize?: string;
  }>;
}

export interface ShopAggregate {
  shopKey: string;
  poiId?: string;
  shopName: string;
  city?: string;
  area?: string;
  address?: string;
  tel?: string;
  lat?: number;
  lng?: number;
  hasLocation: boolean;
  entries: NoodleEntry[];
  pendingWishes: WishItem[];
  completedWishes: WishItem[];
  visitDays: number;
  totalBowls: number;
  firstVisitDate?: string;
  latestVisitDate?: string;
  avgScore: number | null;
  latestEntry?: NoodleEntry;
  latestRevisit?: RevisitChoice;
  hasFiveStar: boolean;
  pinStatus: FootprintPinStatus;
  showWishBadge: boolean;
  showFiveStarCrownOnMap: boolean;
  activeReminders: Array<{
    entryId: string;
    text: string;
    scope: 'shop' | 'dish';
    dishName: string;
    eatenAt: string;
  }>;
  dishGroups: ShopDishSummary[];
  scoreTrend: Array<{
    entryId: string;
    eatenAt: string;
    noodleName: string;
    score: number;
    price?: number;
    portionSize?: string;
  }>;
}

export interface WishDraftPrefill {
  editingWish?: WishItem | null;
  shopName?: string;
  recommendedNoodle?: string;
  recommendReason?: string;
  area?: string;
  city?: string;
  source?: string;
  memo?: string;
  poiId?: string;
  address?: string;
  tel?: string;
  lat?: number;
  lng?: number;
  refCost?: number;
  refOpenTime?: string;
  infoUpdatedAt?: number;
}

export interface EntryDraftRecord {
  storageKey: string; // `${spaceId}::${sourceKey}`
  draftId: string;
  spaceId: string;
  sourceKey: string; // 'manual' | 'wish:<id>' | 'repeat:<id>' | 'shop:<key>'
  sourceLabel?: string;
  draft: Partial<NoodleEntry>;
  userTouchedFields: string[];
  selectedWishId?: string;
  photoDates?: Array<{ date: string; time?: string } | null>;
  updatedAt: number;
}

export type VisionRecognizeStatus = 'ok' | 'no_noodle' | 'multi_bowl' | 'partial';

export type VisionRecognizeErrorCode =
  | 'VISION_DISABLED'
  | 'UNSUPPORTED_FORMAT'
  | 'IMAGE_TOO_LARGE'
  | 'QUOTA_EXCEEDED'
  | 'CONCURRENT_LIMIT'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export interface VisionRecognizeResult {
  requestId: string;
  status: VisionRecognizeStatus;
  suggestedNoodleName?: string;
  category?: NoodleCategory;
  noodleOrigin?: string;
  noodleStyle?: string;
  visibleToppings: string[];
  evidence: string;
  uncertainties: string[];
  provider: 'primary_vision' | 'workers_ai_vision' | 'fallback';
  modelName: string;
  notice: string;
}

export interface NotePolishResponse {
  original: string;
  polished: string;
  provider: 'primary' | 'workers_ai' | 'local';
  notice: string;
}

export interface CoverImageGenerateResult {
  requestId: string;
  imageDataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  model: string;
  host: string;
  durationMs: number;
  notice: string;
}

export interface ServerHealthCapabilities {
  protocolVersion: string;
  appVersion?: string;
  capabilities: {
    syncV2?: boolean;
    contributions?: boolean;
    trash?: boolean;
    strictAi?: boolean;
    footprints?: boolean;
    smartWish?: boolean;
    shopArchive?: boolean;
    quickEntry?: boolean;
    visionRecognize?: boolean;
    notePolish?: boolean;
    coverImage?: boolean;
    coverImageHost?: string;
    timeJournal?: boolean;
    tasteProfile?: boolean;
    meetupVote?: boolean;
    passport?: boolean;
  };
  aiEnabled?: boolean;
  mapEnabled?: boolean;
}

export const NOODLE_ORIGIN_PRESETS: string[] = [
  '日式拉面系',
  '上海本帮面',
  '苏式 / 江南面',
  '西北面食',
  '川渝小面',
  '意式意面',
  '广式 / 米线粉',
  '韩式 / 东南亚',
  '家常手做',
];

export const NOODLE_STYLE_PRESETS: string[] = [
  '清汤鲜香',
  '浓汤豚骨',
  '红油麻辣',
  '葱油干拌',
  '浓郁浇头',
  '酸辣开胃',
  '冷面 / 蘸面',
  '番茄 / 奶油',
];

export type AiConstraintKind =
  | 'no_spicy'
  | 'avoid_ingredient'
  | 'max_price'
  | 'open_at'
  | 'max_distance'
  | 'max_walk_min'
  | 'exclude_shop'
  | 'prefer_light'
  | 'prefer_spicy'
  | 'prefer_solo';

export interface AiConstraint {
  id: string;
  kind: AiConstraintKind;
  label: string;
  hard: boolean;
  value?: string | number;
  source: 'user_query' | 'user_edit' | 'preference';
}

export interface AiRelaxSuggestion {
  label: string;
  action: 'show_pending' | 'widen_radius' | 'raise_budget' | 'switch_all';
  value?: number;
}

export interface ExternalAmapInfo {
  amapId: string;
  rating: number | null;
  cost: number | null;
  openTime?: string;
  openTimeWeek?: string;
  tags: string[];
  businessArea?: string;
  photos: string[];
}

export interface ExternalBaiduInfo {
  baiduUid: string;
  rating: number | null;
  commentNum: number | null;
  cost: number | null;
  openTime?: string;
  tags: string[];
  detailUrl?: string;
}

export interface NearbyPlace {
  id: string;
  title: string;
  address: string;
  tel?: string;
  category: string;
  distance: number;
  location: { lat: number; lng: number };
  city?: string;
  district?: string;
  myStats?: {
    count: number;
    avgScore: number;
    latestScore: number;
    revisit: RevisitChoice;
  };
  communityStats: {
    reviewCount: number;
    avgScore: number | null;
    topTags: string[];
  };
  amap?: ExternalAmapInfo;
  baidu?: ExternalBaiduInfo;
}

export interface PlaceReviewItem {
  id: string;
  isMine: boolean;
  authorLabel: string;
  noodleName: string;
  category: NoodleCategory;
  overallScore: number;
  revisit: RevisitChoice;
  stamp?: StampId;
  tags: string[];
  price?: number;
  eatenAt: string;
  note: string;
  coverPhoto?: string;
}

export interface PlaceReviewsResponse {
  summary: {
    reviewCount: number;
    scoreOnlyCount?: number;
    shortReviewCount?: number;
    avgScore: number | null;
    revisitMustPercent: number;
    subScoreAvg: SubScores | null;
    topTags: { tag: string; count: number }[];
  };
  myReviews: PlaceReviewItem[];
  publicReviews: PlaceReviewItem[];
  amap?: ExternalAmapInfo;
  baidu?: ExternalBaiduInfo;
}

export interface ResolvedLocation {
  lat: number;
  lng: number;
  city: string;
  district: string;
  landmark: string;
  address: string;
  source: 'gps' | 'ip' | 'manual';
}

export interface LocationSuggestion {
  id: string;
  title: string;
  address: string;
  city: string;
  district: string;
  lat: number;
  lng: number;
}

export type RouteMode = 'walking' | 'bicycling' | 'transit' | 'driving';

export interface RoutePoint {
  lat: number;
  lng: number;
}

export interface RouteStepItem {
  kind: 'walk' | 'transit' | 'ride' | 'drive';
  instruction: string;
  distance: number;
  durationMin?: number;
  lineName?: string;
  vehicle?: 'SUBWAY' | 'BUS' | 'RAIL';
  stationCount?: number;
  departureStop?: string;
  arrivalStop?: string;
  exitInfo?: string;
}

export interface RouteSegmentPath {
  kind: 'walk' | 'transit' | 'ride' | 'drive';
  label?: string;
  points: RoutePoint[];
}

export interface PlaceRouteResponse {
  mode: RouteMode;
  provider: 'tencent' | 'amap';
  distance: number;
  durationMin: number;
  fareYuan?: number;
  walkingDistance?: number;
  summary: string;
  origin: RoutePoint;
  destination: RoutePoint;
  steps: RouteStepItem[];
  segments: RouteSegmentPath[];
  notice?: string;
}

export interface MapClientConfig {
  mapEnabled: boolean;
  amapJsKey: string | null;
  serviceHostPath: string;
}

export interface CloudUser {
  id: string;
  username: string;
  nickname: string;
  createdAt: number;
}

export interface CloudSession {
  token: string;
  user: CloudUser;
  storageBackend?: 'r2' | 'd1' | 'disk';
  lastSyncAt: number;
  syncCursor?: number;
  sessionLocked?: boolean;
}

export type SyncStatus =
  | 'local-only'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'auth-expired'
  | 'conflict';

export interface AppSettings {
  enableEasterEgg: boolean;
  dismissedIosInstall: boolean;
  lastBackupAt?: number;
}

export type PosterTemplateId = 'journal' | 'receipt' | 'polaroid';

export interface PosterOptions {
  template: PosterTemplateId;
  showPrice: boolean;
  showShop: boolean;
  showWatermark: boolean;
}

/** v3.7 F5 Time Journal (Calendar, Monthly/Annual Report & Privacy-first Poster Studio) */
export type JournalViewMode = 'journal' | 'polaroid' | 'calendar';

export type TimeReportTab = 'calendar' | 'monthly' | 'annual';

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export type MealTimeSlotId = 'morning' | 'lunch' | 'afternoon' | 'dinner' | 'lateNight';

export interface ReportPeriodPref {
  /** User-chosen cover entry ID (null explicitly means "use hand-drawn illustration") */
  coverEntryId?: string | null;
  coverPhotoIndex?: number;
  /** Monthly: user-chosen entry they most want to revisit */
  favoriteEntryId?: string | null;
  /** Annual: up to 3 user-chosen moment entry IDs */
  annualMomentIds?: string[];
  /** Annual: one bowl of noodles the user wants to eat next year */
  nextYearWish?: string;
  /** Optional custom short title override for poster export */
  customTitle?: string;
  updatedAt: number;
}

export type ReportPrefsMap = Record<string, ReportPeriodPref>;

export type MonthlyPosterLayout = 'editorial' | 'postage';

export type AnnualPosterLayout = 'editorial' | 'minimal';

export type AnnualPosterPageId = 'cover' | 'rhythm' | 'places' | 'moments';

export interface ReportPosterPrivacyOptions {
  showShops: boolean;
  showSpending: boolean;
  showPhotos: boolean;
  showCustomNote: boolean;
  showWatermark: boolean;
  customTitle: string;
  customNote: string;
}

/** v4.0 F6 Personal Taste Profile & Long-Term Preferences */
export interface ExcludedShopRule {
  id: string;
  shopKey?: string;
  poiId?: string;
  shopName: string;
  scope: 'branch' | 'brand';
  addedAt: number;
}

export interface UserTastePreferences {
  noSpicy: boolean;
  avoidIngredients: string[];
  excludedShops: ExcludedShopRule[];
  maxBudget?: number;
  maxBudgetHard: boolean;
  maxWalkMin?: number;
  maxWalkMinHard: boolean;
  noodleFirmness: 'firm' | 'balanced' | 'soft' | 'any';
  noodleFirmnessHard: boolean;
  brothStyle: 'light' | 'rich' | 'any';
  brothStyleHard: boolean;
  exploreMode: 'new' | 'revisit' | 'any';
  exploreModeHard: boolean;
  /** When false, history summary is neither sent nor queried on server */
  personalizationEnabled: boolean;
  /** Purely cosmetic badge toggle; never adds recommendation restrictions */
  showPersonaTitle: boolean;
  customPersonaTitle?: string;
  /** Insight IDs dismissed via "这条不准 / 暂时不用于推荐" */
  dismissedInsightIds: string[];
  ruleVersion: number;
  updatedAt: number;
}

/** v4.0 F7 Friend Meetup & Time-Limited Voting */
export type MeetupEventStatus = 'voting' | 'pending_decision' | 'decided' | 'revoked' | 'expired';

export interface MeetupCandidateSnapshot {
  id: string;
  poiId?: string;
  shopName: string;
  address?: string;
  area?: string;
  city?: string;
  refCost?: number;
  refOpenTime?: string;
  amapRating?: number;
  recommendedNoodle?: string;
  lat?: number;
  lng?: number;
}

export interface MeetupEventPublic {
  id: string;
  shareToken?: string;
  isOrganizer: boolean;
  title: string;
  area?: string;
  mealAt: number;
  budgetHint?: string;
  status: MeetupEventStatus;
  locked: boolean;
  voteDeadlineAt: number;
  expiresAt: number;
  decidedCandidateId?: string | null;
  decidedAt?: number | null;
  revokedAt?: number | null;
  totalVoters: number;
  voteCounts: Record<string, number>;
  myVoteCandidateId?: string | null;
  candidates: MeetupCandidateSnapshot[];
  createdAt: number;
}

export interface MeetupEventSummary {
  id: string;
  shareToken: string;
  title: string;
  area?: string;
  mealAt: number;
  status: MeetupEventStatus;
  voteDeadlineAt: number;
  expiresAt: number;
  totalVoters: number;
  candidateCount: number;
  decidedShopName?: string;
  createdAt: number;
}

/** v4.0 F8 City Noodle Passport */
export type PassportTabId = 'cities' | 'origins' | 'shops';

export interface PassportPrefs {
  /** Stamp IDs whose unlock celebration has already been shown (AC24: no repeat on restore) */
  celebratedStampIds: string[];
  updatedAt: number;
}

export interface CategoryMeta {
  id: NoodleCategory;
  label: string;
  shortLabel: string;
  jpLabel: string;
  isDry: boolean;
  bg: string;
  text: string;
  border: string;
  accent: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'ramen',
    label: '日式拉面',
    shortLabel: '拉面',
    jpLabel: 'ラーメン',
    isDry: false,
    bg: '#FDF0E9',
    text: '#C65B32',
    border: '#F5D2C1',
    accent: '#E47D55',
  },
  {
    id: 'chinese',
    label: '中式汤面',
    shortLabel: '汤面',
    jpLabel: '中華麺',
    isDry: false,
    bg: '#FDF6E3',
    text: '#B17D1E',
    border: '#F2DFA8',
    accent: '#E2AC44',
  },
  {
    id: 'dry',
    label: '拌面炒面',
    shortLabel: '拌面',
    jpLabel: 'まぜ麺',
    isDry: true,
    bg: '#F8EDE6',
    text: '#9B563A',
    border: '#E9CDBC',
    accent: '#C47755',
  },
  {
    id: 'pasta',
    label: '意面',
    shortLabel: '意面',
    jpLabel: 'パスタ',
    isDry: true,
    bg: '#EEF4EE',
    text: '#4E7552',
    border: '#CFE1D0',
    accent: '#7F9E82',
  },
  {
    id: 'udon',
    label: '乌冬荞麦',
    shortLabel: '乌冬',
    jpLabel: 'うどん',
    isDry: false,
    bg: '#F4F0E8',
    text: '#7A644B',
    border: '#E1D6C5',
    accent: '#A98D6C',
  },
  {
    id: 'riceNoodle',
    label: '米线粉类',
    shortLabel: '粉类',
    jpLabel: '米粉麺',
    isDry: false,
    bg: '#FAEEF0',
    text: '#B45664',
    border: '#EFCFD4',
    accent: '#D98892',
  },
  {
    id: 'instant',
    label: '深夜泡面',
    shortLabel: '泡面',
    jpLabel: '夜食麺',
    isDry: false,
    bg: '#F1EEF8',
    text: '#6E5B94',
    border: '#DAD1EC',
    accent: '#917EB6',
  },
  {
    id: 'other',
    label: '其他面食',
    shortLabel: '其他',
    jpLabel: 'その他',
    isDry: true,
    bg: '#F4F1EC',
    text: '#6F635B',
    border: '#E0D7CE',
    accent: '#9B8C81',
  },
];

export const CATEGORY_MAP: Record<NoodleCategory, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<NoodleCategory, CategoryMeta>;

export function getSubScoreLabels(category: NoodleCategory): {
  noodle: string;
  soupOrSauce: string;
  toppings: string;
  vibe: string;
} {
  const isDry = CATEGORY_MAP[category]?.isDry ?? false;
  if (isDry) {
    return {
      noodle: '面条劲道',
      soupOrSauce: '酱汁挂味',
      toppings: '配料丰富',
      vibe: '氛围回味',
    };
  }
  return {
    noodle: '面条口感',
    soupOrSauce: '汤底灵魂',
    toppings: '浇头配菜',
    vibe: '氛围回味',
  };
}

export interface StampMeta {
  id: StampId;
  label: string;
  subLabel: string;
  color: string;
  rotate: number;
}

export const STAMPS: StampMeta[] = [
  { id: 'soul-hit', label: '灵魂暴击', subLabel: 'SUPER YUM', color: '#D95D48', rotate: -7 },
  { id: 'solo-friendly', label: '一人食友好', subLabel: 'SOLO GOOD', color: '#6E9172', rotate: 5 },
  { id: 'rainy-day', label: '下雨天必吃', subLabel: 'RAINY WARM', color: '#6A8BA6', rotate: -5 },
  { id: 'midnight', label: '深夜救赎', subLabel: 'MIDNIGHT', color: '#7D689E', rotate: 6 },
  { id: 'worth-queue', label: '排队也值', subLabel: 'WORTH IT', color: '#D38B3A', rotate: -8 },
  { id: 'perfect-egg', label: '溏心蛋满分', subLabel: 'BEST EGG', color: '#E07A48', rotate: 4 },
  { id: 'light-fresh', label: '清爽无负担', subLabel: 'LIGHT', color: '#7FA185', rotate: -4 },
  { id: 'ouch', label: '微踩雷', subLabel: 'NEXT TIME', color: '#B46A74', rotate: 7 },
];

export const STAMP_MAP: Record<StampId, StampMeta> = Object.fromEntries(
  STAMPS.map((s) => [s.id, s])
) as Record<StampId, StampMeta>;

export const PRESET_TAGS: string[] = [
  '面偏硬',
  '软硬刚好',
  '面偏软',
  '汤浓挂嘴',
  '清爽不腻',
  '微辣过瘾',
  '暴辣警告',
  '麻香十足',
  '溏心蛋绝了',
  '叉烧厚实',
  '分量刚好',
  '性价比高',
  '出片好看',
  '排队超久',
  '老板温柔',
  '想再加面',
];

export const WEATHER_OPTIONS: { id: WeatherType; label: string }[] = [
  { id: 'sunny', label: '晴天' },
  { id: 'cloudy', label: '多云' },
  { id: 'rainy', label: '下雨' },
  { id: 'snowy', label: '微冷' },
  { id: 'night', label: '夜晚' },
];

export const COMPANION_OPTIONS: { id: CompanionType; label: string }[] = [
  { id: 'solo', label: '独自一人' },
  { id: 'partner', label: '和TA' },
  { id: 'friends', label: '和闺蜜' },
  { id: 'family', label: '和家人' },
];

export const REVISIT_META: Record<
  RevisitChoice,
  { label: string; badgeBg: string; badgeText: string; border: string }
> = {
  must: {
    label: '必二刷',
    badgeBg: '#EEF4EE',
    badgeText: '#4D7452',
    border: '#CBE0CD',
  },
  maybe: {
    label: '看心情',
    badgeBg: '#FDF6E3',
    badgeText: '#A87822',
    border: '#EFE0B3',
  },
  no: {
    label: '达咩',
    badgeBg: '#FAEEF0',
    badgeText: '#B45664',
    border: '#EFCFD4',
  },
};

export function getScoreComment(score: number): string {
  if (score >= 5) return '神仙级别 · 梦中情面';
  if (score >= 4.5) return '超满足 · 还会专门来吃';
  if (score >= 4) return '很好吃 · 稳妥不踩雷';
  if (score >= 3.5) return '还不错 · 路过可以吃';
  if (score >= 3) return '普普通通 · 吃个饱腹';
  if (score >= 2) return '略有遗憾 · 口味不太合';
  return '达咩警告 · 下次换一家';
}

export const EASTER_EGG_MESSAGES: string[] = [
  '记好啦！走出店门前记得摘下纸围裙哦',
  '满足的一碗，适合沿着河堤慢慢散步消化一下',
  '这碗面的香气已经乖乖收进你的手账本里啦',
  '认真吃面的女孩子，今天也有被好好治愈到',
  '纸围裙检查通过！下一碗想去哪家探店呢？',
  '把这一口热气腾腾，偷偷存进今天的记忆胶囊',
];
