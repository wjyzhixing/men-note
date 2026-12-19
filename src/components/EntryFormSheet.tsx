import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookmarkCheck,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Home,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Palette,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  COMPANION_OPTIONS,
  getSubScoreLabels,
  NOODLE_ORIGIN_PRESETS,
  NOODLE_STYLE_PRESETS,
  PRESET_TAGS,
  REVISIT_META,
  STAMPS,
  WEATHER_OPTIONS,
  type CompanionType,
  type EntryDraftRecord,
  type NearbyPlace,
  type NoodleCategory,
  type NoodleEntry,
  type NotePolishResponse,
  type RevisitChoice,
  type ShopAggregate,
  type ShopPrefRecord,
  type StampId,
  type SubScores,
  type WeatherType,
  type WishItem,
} from '../types/noodle';
import {
  deleteEntryDraft,
  getSessionGen,
  loadEntryDraft,
  saveEntryDraft,
} from '../db/database';
import { apiNearbyPlaces, apiPolishNote, apiRegeoLocation } from '../services/api';
import { readPhotoExifDate } from '../utils/exif';
import { compressImageFile } from '../utils/image';
import { formatDistance, getCurrentGpsPosition } from '../utils/location';
import {
  buildShopIndex,
  extractCityLabel,
  findPendingWishesForShop,
  isGenericWishDish,
  PORTION_SIZE_PRESETS,
  resolveEntryShopKey,
} from '../utils/shopIndex';
import { AuthImage } from './AuthImage';
import { BowlRatingInput } from './BowlRatingInput';
import { CoverArtSheet } from './CoverArtSheet';
import { CategoryArtIcon, RubberStamp, WeatherArtIcon } from './icons/NoodleIcons';
import { VisionPhotoSheet, type VisionApplySelection } from './VisionPhotoSheet';

const DETAILS_PREF_KEY = 'men-note:form-details-expanded:v36';

const VISIBLE_TOPPING_PRESETS: string[] = [
  '溏心蛋',
  '叉烧',
  '葱花',
  '牛肉片',
  '海苔',
  '青菜',
  '笋干',
  '炸酱',
  '煎蛋',
  '芝麻',
];

export interface EntryFormPrefill {
  sourceKey?: string;
  sourceLabel?: string;
  /** Optional YYYY-MM-DD backfill date from calendar (future dates ignored) */
  eatenAt?: string;
  shopName?: string;
  noodleName?: string;
  category?: NoodleCategory;
  note?: string;
  poiId?: string;
  shopAddress?: string;
  shopCity?: string;
  shopLat?: number;
  shopLng?: number;
  portionSize?: string;
  fromWishId?: string;
  repeatHint?: {
    previousPrice?: number;
    previousScore: number;
    previousNote?: string;
    previousDate: string;
    previousPortionSize?: string;
  };
}

interface EntryFormSheetProps {
  open: boolean;
  editingEntry: NoodleEntry | null;
  isPublished?: boolean;
  prefill?: EntryFormPrefill | null;
  allEntries?: NoodleEntry[];
  allShops?: ShopAggregate[];
  wishes?: WishItem[];
  shopPrefs?: ShopPrefRecord[];
  token?: string;
  visionEnabled?: boolean;
  notePolishEnabled?: boolean;
  coverImageEnabled?: boolean;
  coverImageHost?: string;
  sessionGen?: number;
  initialExpandDetails?: boolean;
  initialFocusSection?: 'note' | 'origin' | 'time';
  onDismissReminder?: (shopKey: string, entryId: string) => Promise<void>;
  onClose: () => void;
  onSave: (entry: NoodleEntry, linkedWishId?: string) => Promise<void>;
}

function getTodayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `men-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readDetailsPref(): boolean {
  try {
    return window.localStorage.getItem(DETAILS_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDetailsPref(expanded: boolean): void {
  try {
    window.localStorage.setItem(DETAILS_PREF_KEY, expanded ? '1' : '0');
  } catch {
    // ignore
  }
}

function computeDraftSourceKey(prefill?: EntryFormPrefill | null): {
  sourceKey: string;
  sourceLabel: string;
} {
  if (prefill?.sourceKey) {
    return {
      sourceKey: prefill.sourceKey,
      sourceLabel: prefill.sourceLabel || '上次未写完的记录',
    };
  }
  if (prefill?.fromWishId) {
    return {
      sourceKey: `wish:${prefill.fromWishId}`,
      sourceLabel: prefill.shopName ? `拔草 · ${prefill.shopName}` : '想吃拔草草稿',
    };
  }
  if (prefill?.repeatHint) {
    const keyPart = prefill.poiId || prefill.shopName || 'repeat';
    return {
      sourceKey: `repeat:${keyPart}`,
      sourceLabel: prefill.shopName ? `复吃 · ${prefill.shopName}` : '照上次点草稿',
    };
  }
  if (prefill?.poiId || prefill?.shopName) {
    const keyPart = prefill.poiId || prefill.shopName || 'shop';
    return {
      sourceKey: `shop:${keyPart}`,
      sourceLabel: prefill.shopName ? `${prefill.shopName} 草稿` : '门店草稿',
    };
  }
  if (prefill?.eatenAt) {
    return {
      sourceKey: `date:${prefill.eatenAt}`,
      sourceLabel: `补记 · ${prefill.eatenAt}`,
    };
  }
  return { sourceKey: 'manual', sourceLabel: '随手记面草稿' };
}

export const EntryFormSheet: React.FC<EntryFormSheetProps> = ({
  open,
  editingEntry,
  isPublished = false,
  prefill,
  allEntries = [],
  allShops = [],
  wishes = [],
  shopPrefs = [],
  token,
  visionEnabled = true,
  notePolishEnabled = true,
  coverImageEnabled = false,
  coverImageHost = 'xuseny.online',
  sessionGen,
  initialExpandDetails = false,
  initialFocusSection,
  onDismissReminder,
  onClose,
  onSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const noteSectionRef = useRef<HTMLDivElement | null>(null);
  const originSectionRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);

  const [noodleName, setNoodleName] = useState('');
  const [shopName, setShopName] = useState('');
  const [isHomemade, setIsHomemade] = useState(false);
  const [category, setCategory] = useState<NoodleCategory | null>(null);
  const [overallScore, setOverallScore] = useState<number | null>(null);
  const [enableSubScores, setEnableSubScores] = useState(false);
  const [subScores, setSubScores] = useState<SubScores>({
    noodle: 4,
    soupOrSauce: 4,
    toppings: 4,
    vibe: 4,
  });
  const [revisit, setRevisit] = useState<RevisitChoice>('must');
  const [stamp, setStamp] = useState<StampId | undefined>(undefined);
  const [tags, setTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [eatenAt, setEatenAt] = useState(getTodayStr());
  const [weather, setWeather] = useState<WeatherType | undefined>(undefined);
  const [companion, setCompanion] = useState<CompanionType | undefined>(undefined);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoDates, setPhotoDates] = useState<Array<{ date: string; time?: string } | null>>([]);
  const [dismissedExifDate, setDismissedExifDate] = useState<string | null>(null);
  const [useFilmFilter, setUseFilmFilter] = useState(true);
  const [coverArt, setCoverArt] = useState<string | undefined>(undefined);
  const [coverArtSource, setCoverArtSource] = useState<string | undefined>(undefined);
  const [coverMode, setCoverMode] = useState<'photo' | 'illustration'>('photo');
  const [coverSheetOpen, setCoverSheetOpen] = useState(false);
  const [pendingDeletePhotoIdx, setPendingDeletePhotoIdx] = useState<number | null>(null);
  const [poiId, setPoiId] = useState<string | undefined>(undefined);
  const [shopAddress, setShopAddress] = useState<string | undefined>(undefined);
  const [shopCity, setShopCity] = useState<string>('');
  const [shopLat, setShopLat] = useState<number | undefined>(undefined);
  const [shopLng, setShopLng] = useState<number | undefined>(undefined);
  const [eatenTime, setEatenTime] = useState<string>('');
  const [portionSize, setPortionSize] = useState<string>('');
  const [noodleOrigin, setNoodleOrigin] = useState<string>('');
  const [noodleStyle, setNoodleStyle] = useState<string>('');
  const [nextOrderReminder, setNextOrderReminder] = useState<string>('');
  const [reminderScope, setReminderScope] = useState<'dish' | 'shop'>('dish');
  const [selectedWishId, setSelectedWishId] = useState<string | undefined>(undefined);
  const [locallyDismissedIds, setLocallyDismissedIds] = useState<string[]>([]);

  // User-touched fields tracking (AC18: never silently overwrite user edits!)
  const [userTouchedFields, setUserTouchedFields] = useState<Set<string>>(new Set());

  // Nearby shop picker
  const [pickingNearby, setPickingNearby] = useState(false);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyOptions, setNearbyOptions] = useState<NearbyPlace[]>([]);

  // UI & Vision & Polish state
  const [showDetails, setShowDetails] = useState(false);
  const [compressionProgress, setCompressionProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<EntryDraftRecord | null>(null);
  const [draftQuotaWarning, setDraftQuotaWarning] = useState(false);
  const [justStamped, setJustStamped] = useState<StampId | null>(null);

  // Vision Sheet
  const [visionOpen, setVisionOpen] = useState(false);

  // Opt-in Note Polishing
  const [polishing, setPolishing] = useState(false);
  const [polishPreview, setPolishPreview] = useState<NotePolishResponse | null>(null);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [noteBeforePolish, setNoteBeforePolish] = useState<string | null>(null);

  const draftMeta = useMemo(() => computeDraftSourceKey(prefill), [prefill]);
  const liveSessionGen = sessionGen ?? getSessionGen();

  const markFieldTouched = useCallback((field: string) => {
    setUserTouchedFields((prev) => {
      if (prev.has(field)) return prev;
      const next = new Set(prev);
      next.add(field);
      return next;
    });
  }, []);

  // Top frequent shops for 1-tap quick fill on first screen (PRD §6.1)
  const frequentShops = useMemo(() => {
    return [...allShops]
      .filter((s) => s.shopName.trim() !== '')
      .sort(
        (a, b) =>
          b.totalBowls - a.totalBowls ||
          (b.latestVisitDate ?? '').localeCompare(a.latestVisitDate ?? '')
      )
      .slice(0, 4);
  }, [allShops]);

  // Initialize form whenever opened
  useEffect(() => {
    if (!open) return;
    submittingRef.current = false;
    setErrorMsg(null);
    setAttemptedSubmit(false);
    setCustomTagInput('');
    setPendingDraft(null);
    setDraftQuotaWarning(false);
    setVisionOpen(false);
    setCoverSheetOpen(false);
    setPendingDeletePhotoIdx(null);
    setPolishPreview(null);
    setPolishError(null);
    setNoteBeforePolish(null);
    setDismissedExifDate(null);

    if (editingEntry) {
      setNoodleName(editingEntry.noodleName);
      setShopName(editingEntry.shopName);
      setIsHomemade(editingEntry.isHomemade);
      setCategory(editingEntry.category);
      setOverallScore(editingEntry.overallScore);
      setEnableSubScores(Boolean(editingEntry.subScores));
      setSubScores(
        editingEntry.subScores ?? { noodle: 4, soupOrSauce: 4, toppings: 4, vibe: 4 }
      );
      setRevisit(editingEntry.revisit);
      setStamp(editingEntry.stamp);
      setTags(editingEntry.tags);
      setPriceStr(editingEntry.price !== undefined ? String(editingEntry.price) : '');
      setEatenAt(editingEntry.eatenAt);
      setWeather(editingEntry.weather);
      setCompanion(editingEntry.companion);
      setNote(editingEntry.note);
      setPhotos(editingEntry.photos);
      setPhotoDates(editingEntry.photos.map(() => null));
      setUseFilmFilter(editingEntry.useFilmFilter);
      setCoverArt(editingEntry.coverArt);
      setCoverArtSource(editingEntry.coverArtSource);
      setCoverMode(
        editingEntry.coverMode === 'illustration' && editingEntry.coverArt
          ? 'illustration'
          : 'photo'
      );
      setPoiId(editingEntry.poiId);
      setShopAddress(editingEntry.shopAddress);
      setShopCity(extractCityLabel(editingEntry.shopCity, editingEntry.shopAddress));
      setShopLat(editingEntry.shopLat);
      setShopLng(editingEntry.shopLng);
      setEatenTime(editingEntry.eatenTime ?? '');
      setPortionSize(editingEntry.portionSize ?? '');
      setNoodleOrigin(editingEntry.noodleOrigin ?? '');
      setNoodleStyle(editingEntry.noodleStyle ?? '');
      setNextOrderReminder(editingEntry.nextOrderReminder ?? '');
      setReminderScope(editingEntry.reminderScope ?? 'dish');
      setSelectedWishId(undefined);
      setLocallyDismissedIds([]);
      setPickingNearby(false);
      setUserTouchedFields(new Set(['noodleName', 'category', 'overallScore']));
      setShowDetails(initialExpandDetails || Boolean(initialFocusSection) ? true : true);
      if (initialFocusSection === 'origin' || initialFocusSection === 'time') {
        window.setTimeout(() => {
          originSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 220);
      } else if (initialExpandDetails) {
        window.setTimeout(() => {
          noteSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 220);
      }
      return;
    }

    // Fresh create mode (PRD §6.1: NO silent default 4.5 score, NO silent default 'ramen' on blank manual entry!)
    setNoodleName(prefill?.noodleName ?? '');
    setShopName(prefill?.shopName ?? '');
    setIsHomemade(false);
    setCategory(prefill?.category ?? null);
    setOverallScore(null);
    setEnableSubScores(false);
    setSubScores({ noodle: 4, soupOrSauce: 4, toppings: 4, vibe: 4 });
    setRevisit('must');
    setStamp(undefined);
    setTags([]);
    setPriceStr('');
    const todayStr = getTodayStr();
    const initialDate =
      prefill?.eatenAt && /^\d{4}-\d{2}-\d{2}$/.test(prefill.eatenAt) && prefill.eatenAt <= todayStr
        ? prefill.eatenAt
        : todayStr;
    setEatenAt(initialDate);
    setEatenTime('');
    setPortionSize(prefill?.portionSize ?? '');
    setNoodleOrigin('');
    setNoodleStyle('');
    setNextOrderReminder('');
    setReminderScope('dish');
    setWeather(undefined);
    setCompanion(undefined);
    setNote(prefill?.note ?? '');
    setPhotos([]);
    setPhotoDates([]);
    setUseFilmFilter(true);
    setCoverArt(undefined);
    setCoverArtSource(undefined);
    setCoverMode('photo');
    setPoiId(prefill?.poiId);
    setShopAddress(prefill?.shopAddress);
    setShopCity(extractCityLabel(prefill?.shopCity, prefill?.shopAddress));
    setShopLat(prefill?.shopLat);
    setShopLng(prefill?.shopLng);
    setSelectedWishId(prefill?.fromWishId);
    setLocallyDismissedIds([]);
    setPickingNearby(false);
    setUserTouchedFields(new Set());
    setShowDetails(initialExpandDetails ? true : readDetailsPref());

    // Multi-source keyed draft recovery (AC19: works for manual, wish:<id>, repeat:<id>, shop:<key>!)
    loadEntryDraft(draftMeta.sourceKey)
      .then((rec) => {
        if (!rec?.draft) return;
        const d = rec.draft;
        const meaningful =
          Boolean(d.noodleName?.trim()) ||
          Boolean(d.shopName?.trim()) ||
          Boolean(d.note?.trim()) ||
          Boolean(d.nextOrderReminder?.trim()) ||
          (d.photos?.length ?? 0) > 0 ||
          typeof d.overallScore === 'number';
        if (meaningful) {
          setPendingDraft(rec);
        }
      })
      .catch(() => undefined);
  }, [open, editingEntry, prefill, draftMeta.sourceKey, initialExpandDetails, initialFocusSection]);

  // Build snapshot payload for keyed draft persistence
  const buildDraftPayload = useCallback(
    (includePhotos = true) => {
      const parsedPrice = priceStr.trim() ? Number(priceStr) : undefined;
      return {
        sourceLabel: draftMeta.sourceLabel,
        selectedWishId,
        userTouchedFields: Array.from(userTouchedFields),
        photoDates: includePhotos ? photoDates : [],
        draft: {
          noodleName,
          shopName,
          isHomemade,
          category: category ?? undefined,
          overallScore: overallScore ?? undefined,
          subScores: enableSubScores ? subScores : undefined,
          revisit,
          stamp,
          tags,
          price:
            parsedPrice !== undefined && !Number.isNaN(parsedPrice) ? parsedPrice : undefined,
          eatenAt,
          eatenTime: eatenTime || undefined,
          portionSize: portionSize || undefined,
          noodleOrigin: noodleOrigin || undefined,
          noodleStyle: noodleStyle || undefined,
          nextOrderReminder: nextOrderReminder || undefined,
          reminderScope: nextOrderReminder ? reminderScope : undefined,
          weather,
          companion,
          note,
          photos: includePhotos ? photos : [],
          coverArt: includePhotos ? coverArt : undefined,
          coverArtSource: includePhotos ? coverArtSource : undefined,
          coverMode: includePhotos && coverArt ? coverMode : undefined,
          useFilmFilter,
          poiId,
          shopAddress,
          shopCity: shopCity || undefined,
          shopLat,
          shopLng,
        } satisfies Partial<NoodleEntry>,
      };
    },
    [
      draftMeta.sourceLabel,
      selectedWishId,
      userTouchedFields,
      photoDates,
      noodleName,
      shopName,
      isHomemade,
      category,
      overallScore,
      enableSubScores,
      subScores,
      revisit,
      stamp,
      tags,
      priceStr,
      eatenAt,
      eatenTime,
      portionSize,
      noodleOrigin,
      noodleStyle,
      nextOrderReminder,
      reminderScope,
      weather,
      companion,
      note,
      photos,
      coverArt,
      coverArtSource,
      coverMode,
      useFilmFilter,
      poiId,
      shopAddress,
      shopCity,
      shopLat,
      shopLng,
    ]
  );

  const hasDraftableContent = useMemo(() => {
    return (
      noodleName.trim() !== '' ||
      shopName.trim() !== '' ||
      note.trim() !== '' ||
      nextOrderReminder.trim() !== '' ||
      photos.length > 0 ||
      overallScore !== null ||
      category !== null
    );
  }, [noodleName, shopName, note, nextOrderReminder, photos.length, overallScore, category]);

  const persistCurrentDraft = useCallback(
    async (includePhotos = true) => {
      if (!open || editingEntry || !hasDraftableContent) return;
      try {
        const res = await saveEntryDraft(draftMeta.sourceKey, buildDraftPayload(includePhotos));
        if (res.quotaExceeded) {
          setDraftQuotaWarning(true);
        } else if (res.saved) {
          setDraftQuotaWarning(false);
        }
      } catch {
        // Keep form editable even if storage temporarily fails
      }
    },
    [open, editingEntry, hasDraftableContent, draftMeta.sourceKey, buildDraftPayload]
  );

  // Debounced auto-save draft (AC19)
  useEffect(() => {
    if (!open || editingEntry || !hasDraftableContent) return;
    const timer = window.setTimeout(() => {
      void persistCurrentDraft(true);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [open, editingEntry, hasDraftableContent, persistCurrentDraft]);

  // Flush draft immediately when app goes to background or closes (PRD §6.3)
  useEffect(() => {
    if (!open || editingEntry) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void persistCurrentDraft(true);
      }
    };
    const onPageHide = () => {
      void persistCurrentDraft(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [open, editingEntry, persistCurrentDraft]);

  // Detect EXIF shooting date mismatch against today (PRD §6.2 & AC19)
  const detectedExifDate = useMemo(() => {
    const today = getTodayStr();
    const first = photoDates.find((d): d is { date: string; time?: string } => Boolean(d?.date));
    if (!first) return null;
    if (first.date === today || first.date === eatenAt) return null;
    if (dismissedExifDate === first.date) return null;
    return first;
  }, [photoDates, eatenAt, dismissedExifDate]);

  const isHistoricalDate = Boolean(eatenAt && eatenAt !== getTodayStr());

  // F3: Active private "下次记得" reminders for the current shop/dish
  const currentShopReminders = useMemo(() => {
    if (!open || isHomemade || (!poiId && !shopName.trim()) || allEntries.length === 0) {
      return {
        shopKey: null as string | null,
        items: [] as Array<{
          entryId: string;
          text: string;
          scope: 'shop' | 'dish';
          dishName: string;
          eatenAt: string;
        }>,
      };
    }
    const probeKey = resolveEntryShopKey({
      id: 'probe',
      noodleName,
      shopName: shopName.trim(),
      isHomemade: false,
      category: category ?? 'other',
      overallScore: overallScore ?? 4,
      revisit,
      tags: [],
      eatenAt,
      note: '',
      photos: [],
      useFilmFilter: true,
      poiId,
      shopAddress,
      shopCity,
      createdAt: 0,
      updatedAt: 0,
    });
    if (!probeKey) return { shopKey: null, items: [] };
    const idx = buildShopIndex(allEntries, [], shopPrefs);
    const agg = idx.byKey.get(probeKey);
    if (!agg) return { shopKey: probeKey, items: [] };

    const cleanDish = noodleName.trim().toLowerCase();
    const filtered = agg.activeReminders.filter((r) => {
      if (editingEntry && r.entryId === editingEntry.id) return false;
      if (locallyDismissedIds.includes(r.entryId)) return false;
      if (r.scope === 'shop') return true;
      if (!cleanDish) return true;
      return r.dishName.trim().toLowerCase() === cleanDish;
    });
    return { shopKey: probeKey, items: filtered };
  }, [
    open,
    isHomemade,
    poiId,
    shopName,
    noodleName,
    category,
    overallScore,
    revisit,
    eatenAt,
    shopAddress,
    shopCity,
    allEntries,
    shopPrefs,
    editingEntry,
    locallyDismissedIds,
  ]);

  // F2: Pending wishes at this shop for "这次吃到了哪一碗" confirmation
  const matchingPendingWishes = useMemo(() => {
    if (!open || editingEntry || isHomemade || (!poiId && !shopName.trim())) {
      return { exactMatches: [] as WishItem[], nameOnlyMatches: [] as WishItem[] };
    }
    return findPendingWishesForShop(wishes, { poiId, shopName: shopName.trim() });
  }, [open, editingEntry, isHomemade, poiId, shopName, wishes]);

  if (!open) return null;

  const subLabels = getSubScoreLabels(category ?? 'ramen');
  const compressing = compressionProgress !== null;

  const toggleDetailsPanel = () => {
    setShowDetails((prev) => {
      const next = !prev;
      writeDetailsPref(next);
      return next;
    });
  };

  const applyDraft = () => {
    if (!pendingDraft) return;
    const d = pendingDraft.draft;
    if (d.noodleName) setNoodleName(d.noodleName);
    if (typeof d.shopName === 'string') setShopName(d.shopName);
    if (typeof d.isHomemade === 'boolean') setIsHomemade(d.isHomemade);
    if (d.category) setCategory(d.category);
    if (typeof d.overallScore === 'number') setOverallScore(d.overallScore);
    if (d.subScores) {
      setEnableSubScores(true);
      setSubScores(d.subScores);
    }
    if (d.revisit) setRevisit(d.revisit);
    if (d.stamp) setStamp(d.stamp);
    if (d.tags) setTags(d.tags);
    if (typeof d.price === 'number' && !Number.isNaN(d.price)) {
      setPriceStr(String(d.price));
    }
    if (d.eatenAt) setEatenAt(d.eatenAt);
    if (d.eatenTime) setEatenTime(d.eatenTime);
    if (d.portionSize) setPortionSize(d.portionSize);
    if (d.noodleOrigin) setNoodleOrigin(d.noodleOrigin);
    if (d.noodleStyle) setNoodleStyle(d.noodleStyle);
    if (d.nextOrderReminder) setNextOrderReminder(d.nextOrderReminder);
    if (d.reminderScope) setReminderScope(d.reminderScope);
    if (d.weather) setWeather(d.weather);
    if (d.companion) setCompanion(d.companion);
    if (d.note) setNote(d.note);
    if (d.photos) setPhotos(d.photos);
    if (pendingDraft.photoDates) setPhotoDates(pendingDraft.photoDates);
    if (typeof d.useFilmFilter === 'boolean') setUseFilmFilter(d.useFilmFilter);
    if (d.coverArt) {
      setCoverArt(d.coverArt);
      setCoverArtSource(d.coverArtSource);
      setCoverMode(d.coverMode === 'illustration' ? 'illustration' : 'photo');
    }
    if (d.poiId) setPoiId(d.poiId);
    if (d.shopAddress) setShopAddress(d.shopAddress);
    if (d.shopCity) setShopCity(d.shopCity);
    if (typeof d.shopLat === 'number') setShopLat(d.shopLat);
    if (typeof d.shopLng === 'number') setShopLng(d.shopLng);
    if (pendingDraft.selectedWishId) setSelectedWishId(pendingDraft.selectedWishId);
    if (pendingDraft.userTouchedFields?.length) {
      setUserTouchedFields(new Set(pendingDraft.userTouchedFields));
    }
    setPendingDraft(null);
  };

  const discardDraft = async () => {
    setPendingDraft(null);
    await deleteEntryDraft(draftMeta.sourceKey);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const remaining = Math.max(0, 4 - photos.length);
    const files = Array.from(fileList).slice(0, remaining);
    if (files.length === 0) return;

    setCompressionProgress({ done: 0, total: files.length });
    setErrorMsg(null);
    try {
      const nextPhotos: string[] = [];
      const nextDates: Array<{ date: string; time?: string } | null> = [];
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        // Read EXIF DateTimeOriginal BEFORE canvas compression strips metadata (PRD §6.2)
        const exifDate = await readPhotoExifDate(f).catch(() => null);
        const compressed = await compressImageFile(f);
        nextPhotos.push(compressed);
        nextDates.push(exifDate ? { date: exifDate.date, time: exifDate.time } : null);
        setCompressionProgress({ done: i + 1, total: files.length });
      }
      setPhotos((prev) => [...prev, ...nextPhotos].slice(0, 4));
      setPhotoDates((prev) => [...prev, ...nextDates].slice(0, 4));
    } catch {
      setErrorMsg('照片读取失败，请换一张图片试试哦');
    } finally {
      setCompressionProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const makeCoverPhoto = (idx: number) => {
    if (idx === 0) return;
    setPhotos((prev) => {
      const next = [...prev];
      const [picked] = next.splice(idx, 1);
      return [picked, ...next];
    });
    setPhotoDates((prev) => {
      const next = [...prev];
      const [picked] = next.splice(idx, 1);
      return [picked ?? null, ...next];
    });
  };

  const performRemovePhoto = (idx: number, removeLinkedIllustration: boolean) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
    setPhotoDates((prev) => prev.filter((_, i) => i !== idx));
    if (removeLinkedIllustration) {
      setCoverArt(undefined);
      setCoverArtSource(undefined);
      setCoverMode('photo');
    }
    setPendingDeletePhotoIdx(null);
  };

  const removePhoto = (idx: number) => {
    const targetSrc = photos[idx];
    if (coverArt && coverArtSource && targetSrc && coverArtSource === targetSrc) {
      setPendingDeletePhotoIdx(idx);
      return;
    }
    performRemovePhoto(idx, false);
  };

  const handleApplyVisionSuggestions = (selection: VisionApplySelection) => {
    if (selection.noodleName) {
      setNoodleName(selection.noodleName);
    }
    if (selection.category) {
      setCategory(selection.category);
    }
    if (selection.noodleOrigin) {
      setNoodleOrigin(selection.noodleOrigin);
    }
    if (selection.noodleStyle) {
      setNoodleStyle(selection.noodleStyle);
    }
    if (selection.visibleToppings && selection.visibleToppings.length > 0) {
      setTags((prev) => Array.from(new Set([...prev, ...selection.visibleToppings!])));
    }
  };

  const handleApplyExifDate = () => {
    if (!detectedExifDate) return;
    setEatenAt(detectedExifDate.date);
    if (detectedExifDate.time && !eatenTime) {
      setEatenTime(detectedExifDate.time);
    }
    // AC19: Historical photo should NOT inherit live weather automatically
    if (!userTouchedFields.has('weather')) {
      setWeather(undefined);
    }
    setDismissedExifDate(null);
  };

  const handlePickFrequentShop = (shop: ShopAggregate) => {
    setIsHomemade(false);
    setShopName(shop.shopName);
    setPoiId(shop.poiId);
    setShopAddress(shop.address);
    setShopCity(extractCityLabel(shop.city, shop.address));
    setShopLat(shop.lat);
    setShopLng(shop.lng);
    setPickingNearby(false);
    markFieldTouched('shopName');
  };

  const toggleHomemade = () => {
    setIsHomemade((prev) => {
      const next = !prev;
      if (next) {
        setPoiId(undefined);
        setShopAddress(undefined);
        setShopLat(undefined);
        setShopLng(undefined);
        setPickingNearby(false);
        if (!shopName.trim()) {
          setShopName('自家小厨房');
        }
      } else if (shopName === '自家小厨房') {
        setShopName('');
      }
      return next;
    });
  };

  const handleOpenNearbyPicker = async () => {
    if (pickingNearby) {
      setPickingNearby(false);
      return;
    }
    setPickingNearby(true);
    setNearbyLoading(true);
    try {
      let center: { lat: number; lng: number; coordType: 'wgs84' | 'gcj02' };
      try {
        const gps = await getCurrentGpsPosition(7000);
        center = { lat: gps.lat, lng: gps.lng, coordType: 'wgs84' };
      } catch {
        const ip = await apiRegeoLocation();
        center = { lat: ip.lat, lng: ip.lng, coordType: 'gcj02' };
      }
      const res = await apiNearbyPlaces({
        lat: center.lat,
        lng: center.lng,
        coordType: center.coordType,
        keyword: '面馆',
        mode: 'noodle',
        radius: 1500,
        pageSize: 8,
      });
      setNearbyOptions(res.places);
    } catch {
      setErrorMsg('获取附近面馆失败，你也可以直接手动输入店名');
      setPickingNearby(false);
    } finally {
      setNearbyLoading(false);
    }
  };

  const handlePickNearbyShop = (p: NearbyPlace) => {
    setIsHomemade(false);
    setShopName(p.title);
    setPoiId(p.id);
    setShopAddress(p.address);
    setShopCity(extractCityLabel(p.city, p.address));
    setShopLat(p.location.lat);
    setShopLng(p.location.lng);
    setPickingNearby(false);
    markFieldTouched('shopName');
  };

  const toggleTag = (t: string) => {
    setTags((prev) => (prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t]));
  };

  const addCustomTag = () => {
    const cleaned = customTagInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    if (!tags.includes(cleaned)) {
      setTags((prev) => [...prev, cleaned]);
    }
    setCustomTagInput('');
  };

  const handleStampToggle = (id: StampId) => {
    if (stamp === id) {
      setStamp(undefined);
      setJustStamped(null);
    } else {
      setStamp(id);
      setJustStamped(id);
    }
  };

  const handleRequestPolishNote = async () => {
    if (note.trim().length < 2 || polishing) return;
    setPolishing(true);
    setPolishError(null);
    try {
      const res = await apiPolishNote(
        {
          text: note.trim(),
          noodleName: noodleName.trim() || undefined,
          category: category ?? undefined,
          tags,
          tone: 'warm',
        },
        token
      );
      setPolishPreview(res);
    } catch (err) {
      setPolishError(err instanceof Error ? err.message : '润色服务暂时不可用，原句已保留');
    } finally {
      setPolishing(false);
    }
  };

  const handleAdoptPolishedNote = () => {
    if (!polishPreview) return;
    setNoteBeforePolish(note);
    setNote(polishPreview.polished);
    setPolishPreview(null);
    markFieldTouched('note');
  };

  const handleUndoPolishedNote = () => {
    if (noteBeforePolish === null) return;
    setNote(noteBeforePolish);
    setNoteBeforePolish(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || saving) return;
    if (compressing) {
      setErrorMsg('照片正在压缩处理中，请稍等 1 秒再保存，避免漏存图片哦～');
      return;
    }

    setAttemptedSubmit(true);

    if (!noodleName.trim()) {
      setErrorMsg('先给今天这碗面起个名字吧～');
      return;
    }
    if (!category) {
      setErrorMsg('请先点选一个面食品类（找不到可以选「其他面食」）～');
      return;
    }
    if (overallScore === null) {
      setErrorMsg('请先点击面碗为这碗面打个分吧（不会自动给默认分）～');
      return;
    }
    if (eatenAt && eatenAt > getTodayStr()) {
      setErrorMsg('未来日期不能保存为已吃记录哦～可以先记进想吃清单');
      return;
    }

    // PRD §6.1: blank non-homemade shop stores '' (displayed as 未标记门店), NEVER fake placeholder!
    const finalShop = shopName.trim() || (isHomemade ? '自家小厨房' : '');
    const parsedPrice = priceStr.trim() ? Number(priceStr) : undefined;

    submittingRef.current = true;
    setSaving(true);
    setErrorMsg(null);
    try {
      const now = Date.now();
      const entry: NoodleEntry = {
        id: editingEntry?.id ?? createId(),
        noodleName: noodleName.trim(),
        shopName: finalShop,
        isHomemade,
        category,
        overallScore,
        subScores: enableSubScores ? subScores : undefined,
        revisit,
        stamp,
        tags,
        price:
          parsedPrice !== undefined && !Number.isNaN(parsedPrice) && parsedPrice >= 0
            ? parsedPrice
            : undefined,
        eatenAt: eatenAt || getTodayStr(),
        weather,
        companion,
        note: note.trim(),
        photos,
        useFilmFilter,
        coverArt,
        coverArtSource: coverArt ? coverArtSource : undefined,
        coverMode: coverArt ? coverMode : 'photo',
        poiId: isHomemade ? undefined : poiId,
        shopAddress: isHomemade ? undefined : shopAddress,
        shopCity: isHomemade ? undefined : extractCityLabel(shopCity, shopAddress) || undefined,
        shopLat: isHomemade ? undefined : shopLat,
        shopLng: isHomemade ? undefined : shopLng,
        eatenTime: eatenTime.trim() || undefined,
        portionSize: portionSize.trim() || undefined,
        noodleOrigin: noodleOrigin.trim() || undefined,
        noodleStyle: noodleStyle.trim() || undefined,
        explicitScore: true,
        explicitCategory: true,
        nextOrderReminder: nextOrderReminder.trim() || undefined,
        reminderScope: nextOrderReminder.trim() ? reminderScope : undefined,
        customShopKey: editingEntry?.customShopKey,
        isPublicReview: false, // R1: Strictly private on create/edit
        isSample: false,
        serverVersion: editingEntry?.serverVersion,
        localRev: editingEntry?.localRev,
        createdAt: editingEntry?.createdAt ?? now,
        updatedAt: now,
      };
      await onSave(entry, editingEntry ? undefined : selectedWishId);
      if (!editingEntry) {
        // AC19: Remove ONLY this source's draft; keep other source drafts intact
        await deleteEntryDraft(draftMeta.sourceKey);
      }
      onClose();
    } catch {
      setErrorMsg('保存时遇到了一点小问题，请再试一次');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex justify-center bg-[#3B2F2A]/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={editingEntry ? '编辑吃面记录' : '记一碗新面'}
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0] overflow-hidden">
        {/* Sticky Top Header (PRD §6.1: one-handed save without scrolling!) */}
        <header className="shrink-0 flex items-center justify-between px-4 py-3 bg-[#FFFDF9]/94 backdrop-blur-md border-b border-[#EAE0D2] safe-top">
          <button
            type="button"
            onClick={async () => {
              if (!editingEntry && hasDraftableContent) {
                await persistCurrentDraft(true);
              }
              onClose();
            }}
            className="text-sm text-[#8C7C72] px-2 py-1 -ml-2 active:opacity-70"
          >
            取消
          </button>
          <div className="text-center">
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
              {editingEntry ? '编辑这碗面' : '记一碗'}
            </h2>
            <p className="text-[10.5px] text-[#4E7552] inline-flex items-center gap-0.5 justify-center">
              <Lock size={10} />
              <span>{prefill?.fromWishId ? '想吃拔草 · 仅自己可见' : '仅自己可见'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving || compressing}
            className="rounded-full bg-[#E47D55] px-4 py-1.5 text-sm font-bold text-[#FFFDF9] shadow-sm active:scale-95 transition-transform disabled:opacity-50"
          >
            {saving ? '保存中…' : compressing ? '压缩中…' : '保存'}
          </button>
        </header>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 pt-3.5 pb-10 space-y-3.5">
          {/* Multi-source Draft Recovery Banner (AC19) */}
          {pendingDraft && (
            <div className="rounded-2xl bg-[#FDF6E3] border border-[#EFE0B3] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#8B641E]">
                  发现未写完的{pendingDraft.sourceLabel || '吃面草稿'}
                </span>
                {pendingDraft.draft.noodleName && (
                  <p className="text-[11px] text-[#A27C35] truncate mt-0.5">
                    {pendingDraft.draft.noodleName}
                    {pendingDraft.draft.shopName ? ` · ${pendingDraft.draft.shopName}` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={applyDraft}
                  className="font-bold text-[#E47D55] underline underline-offset-2"
                >
                  恢复
                </button>
                <button
                  type="button"
                  onClick={discardDraft}
                  className="text-[#8C7C72]"
                >
                  忽略
                </button>
              </div>
            </div>
          )}

          {/* QuotaExceededError Explicit Banner (PRD §6.3) */}
          {draftQuotaWarning && (
            <div className="rounded-2xl bg-[#FFF4EE] border border-[#F0C6B2] px-3.5 py-2.5 space-y-2 text-xs text-[#9C4A2B]">
              <div className="flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#D95D48]" />
                <span>
                  <strong>草稿未保存</strong>（本机存储空间不足）。当前填写的内容仍在表单里，你可以移除大图或先只存文字草稿：
                </span>
              </div>
              <div className="flex items-center gap-2 pl-6">
                {photos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotos([]);
                      setPhotoDates([]);
                      setDraftQuotaWarning(false);
                      void persistCurrentDraft(false);
                    }}
                    className="rounded-full bg-[#FFFDF9] border border-[#E6B8A2] px-2.5 py-1 text-[11px] font-bold text-[#B84A27]"
                  >
                    移除大图继续
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void persistCurrentDraft(false)}
                  className="rounded-full bg-[#E47D55] px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  先只存文字草稿
                </button>
              </div>
            </div>
          )}

          {editingEntry && isPublished && (
            <div className="rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3.5 py-2.5 flex items-start gap-2 text-[11.5px] text-[#3B5F40]">
              <ShieldCheck size={15} className="shrink-0 mt-0.5" />
              <span>
                这条记录曾另行发布过面友评价。此处修改仅保存在私人手账，不会自动同步到公开评价；若切换面馆或改为在家自煮，公开评价将自动撤回。
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#B45664]">
              {errorMsg}
            </div>
          )}

          {/* Photos Section (PRD §6.1 & §6.2: local select first, then opt-in 帮我认面) */}
          <section className="paper-card rounded-[20px] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#3B2F2A]">
                拍下这碗面{' '}
                <span className="font-normal text-[#8C7C72]">（1~4 张，点选设封面）</span>
              </span>
              <button
                type="button"
                onClick={() => setUseFilmFilter((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                  useFilmFilter
                    ? 'bg-[#FDF0E9] text-[#E47D55] border-[#F4C8B3]'
                    : 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                }`}
              >
                <Sparkles size={12} />
                暖胶片
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {photos.map((src, idx) => (
                <div
                  key={`${idx}-${src.slice(0, 24)}`}
                  className="relative aspect-square rounded-xl overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]"
                >
                  <button
                    type="button"
                    onClick={() => makeCoverPhoto(idx)}
                    className="w-full h-full block"
                    title="设为封面"
                  >
                    <AuthImage
                      src={src}
                      alt={`面食照片 ${idx + 1}`}
                      className={`w-full h-full object-cover ${useFilmFilter ? 'film-filter' : ''}`}
                    />
                  </button>
                  {idx === 0 && (
                    <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-[#E47D55]/90 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                      封面
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removePhoto(idx)}
                    aria-label="删除照片"
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#3B2F2A]/70 text-white flex items-center justify-center"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}

              {photos.length < 4 && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={compressing}
                    className="aspect-square rounded-xl border-2 border-dashed border-[#DFD2C0] bg-[#FAF6F0] flex flex-col items-center justify-center gap-1 text-[#8C7C72] active:scale-95 transition-transform"
                  >
                    <ImageIcon size={19} className="text-[#E47D55]" />
                    <span className="text-[10.5px]">
                      {compressing ? '压缩中' : '选照片'}
                    </span>
                  </button>
                  {photos.length < 3 && (
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      disabled={compressing}
                      className="aspect-square rounded-xl border-2 border-dashed border-[#DFD2C0] bg-[#FAF6F0] flex flex-col items-center justify-center gap-1 text-[#8C7C72] active:scale-95 transition-transform"
                    >
                      <Camera size={19} className="text-[#C65B32]" />
                      <span className="text-[10.5px]">拍一碗</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Compression progress indicator (PRD §6.3) */}
            {compressionProgress && (
              <div className="flex items-center gap-2 rounded-xl bg-[#FDF6E3] border border-[#EFE0B3] px-3 py-1.5 text-[11.5px] text-[#8B641E]">
                <Loader2 size={13} className="animate-spin shrink-0" />
                <span>
                  正在本地压缩照片（{compressionProgress.done} / {compressionProgress.total}），请稍候再点保存…
                </span>
              </div>
            )}

            {/* Delete linked cover-art source photo confirmation */}
            {pendingDeletePhotoIdx !== null && (
              <div className="rounded-2xl bg-[#FDF6E3] border border-[#EFE0B3] px-3 py-2.5 space-y-2 text-[11.5px] text-[#7D5718]">
                <p>
                  第 {pendingDeletePhotoIdx + 1} 张照片是当前插画封面的参考图，删除时是否一并移除关联插画？
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => performRemovePhoto(pendingDeletePhotoIdx, true)}
                    className="rounded-full bg-[#C65B32] px-3 py-1 text-[11px] font-bold text-white"
                  >
                    一并移除插画
                  </button>
                  <button
                    type="button"
                    onClick={() => performRemovePhoto(pendingDeletePhotoIdx, false)}
                    className="rounded-full bg-white border border-[#DFD2C0] px-3 py-1 text-[11px] font-medium text-[#6B5B53]"
                  >
                    仅删照片
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeletePhotoIdx(null)}
                    className="rounded-full px-2.5 py-1 text-[11px] text-[#8C7C72]"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {/* Adopted cover illustration quick status strip */}
            {coverArt && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setCoverSheetOpen(true)}
                    className="relative w-10 h-10 rounded-lg overflow-hidden border border-[#CBE0CD] shrink-0 bg-[#FAF6F0]"
                    title="预览插画封面"
                  >
                    <AuthImage
                      src={coverMode === 'illustration' ? coverArt : photos[0] || coverArt}
                      alt="当前首页封面缩略图"
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-bold text-[#3B5F40] truncate">
                      {coverMode === 'illustration' ? '首页封面：插画封面' : '首页封面：实拍封面'}
                    </p>
                    <p className="text-[10.5px] text-[#5C7A60] truncate">
                      {coverMode === 'illustration'
                        ? '点开详情仍保留完整实拍相册'
                        : '已保留生成的插画，可随时切回'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCoverMode((m) => (m === 'illustration' ? 'photo' : 'illustration'))
                  }
                  className="shrink-0 whitespace-nowrap rounded-full bg-white border border-[#CBE0CD] px-2.5 py-1 text-[11px] font-bold text-[#4D7452]"
                >
                  {coverMode === 'illustration' ? '恢复实拍封面' : '用插画封面'}
                </button>
              </div>
            )}

            {/* Opt-in AI Helpers: ONLY appear AFTER >=1 photo is selected */}
            {photos.length > 0 && (
              <div className="rounded-2xl bg-[#FFF6F0] border border-[#F2D2C0] px-3 py-2.5 space-y-2">
                <div className="min-w-0">
                  <p className="text-[11.5px] font-bold text-[#3B2F2A]">
                    已存本机预览 · 不会自动上传
                  </p>
                  <p className="text-[10.5px] text-[#8C7C72]">
                    可单选 1 张处理副本，让 AI 帮认面或画同风格首页插画
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisionOpen(true)}
                    disabled={compressing}
                    className="inline-flex items-center gap-1 rounded-full bg-[#E47D55] px-3 py-1.5 text-xs font-bold text-white shadow-xs active:scale-95 transition-transform disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles size={13} />
                    帮我认面
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoverSheetOpen(true)}
                    disabled={compressing}
                    className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] border border-[#E47D55]/60 px-3 py-1.5 text-xs font-bold text-[#C65B32] shadow-xs active:scale-95 transition-transform disabled:opacity-50 whitespace-nowrap"
                  >
                    <Palette size={13} />
                    {coverArt ? '调整插画封面' : '生成插画封面'}
                  </button>
                </div>
              </div>
            )}

            {/* EXIF Shooting-Date Prompt (PRD §6.2 & AC19: never uses file.lastModified!) */}
            {detectedExifDate && (
              <div className="rounded-2xl bg-[#F2F6FA] border border-[#D1DFEC] px-3 py-2.5 space-y-2 text-[11.5px] text-[#35536F]">
                <div className="flex items-center gap-1.5">
                  <Calendar size={13} className="shrink-0 text-[#4F7CA8]" />
                  <span>
                    检测到照片拍于 <strong>{detectedExifDate.date}</strong>
                    {detectedExifDate.time ? ` ${detectedExifDate.time}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyExifDate}
                    className="flex-1 rounded-full bg-[#4F7CA8] px-3 py-1 text-[11px] font-bold text-white"
                  >
                    按拍摄日补记
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedExifDate(detectedExifDate.date)}
                    className="flex-1 rounded-full bg-white/85 border border-[#C6D6E5] px-3 py-1 text-[11px] font-medium text-[#55708B]"
                  >
                    仍选今天
                  </button>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoSelect}
              className="hidden"
            />
          </section>

          {/* First-Screen Core Card (30s Fast Capture: Required + Compact Optionals) */}
          <section className="paper-card rounded-[20px] p-4 space-y-3.5">
            {/* Required 1: Noodle Name */}
            <div>
              <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                今天吃了什么面 <span className="text-[#E47D55]">*</span>
              </label>
              <input
                type="text"
                value={noodleName}
                onChange={(e) => {
                  setNoodleName(e.target.value);
                  markFieldTouched('noodleName');
                }}
                placeholder="例如：豚骨溏心蛋拉面、葱油拌面…"
                className={`w-full rounded-xl bg-[#FAF6F0] border px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] ${
                  attemptedSubmit && !noodleName.trim()
                    ? 'border-[#D95D48] ring-2 ring-[#D95D48]/15'
                    : 'border-[#EAE0D2]'
                }`}
              />
            </div>

            {/* Required 2: Category Grid (starts unselected null on fresh create!) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-[#3B2F2A]">
                  面食品类 <span className="text-[#E47D55]">*</span>
                </span>
                {category === null && (
                  <span
                    className={`text-[11px] ${
                      attemptedSubmit ? 'text-[#C94C38] font-semibold' : 'text-[#8C7C72]'
                    }`}
                  >
                    请点选（找不到可选「其他面食」）
                  </span>
                )}
              </div>
              <div
                className={`grid grid-cols-4 gap-2 rounded-2xl p-1 -m-1 transition-colors ${
                  attemptedSubmit && !category ? 'ring-2 ring-[#D95D48]/25 bg-[#FFF5F3]' : ''
                }`}
              >
                {CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCategory(cat.id);
                        markFieldTouched('category');
                      }}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 border text-[11.5px] font-medium transition-all active:scale-95 ${
                        active
                          ? 'shadow-xs scale-[1.02]'
                          : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                      }`}
                      style={
                        active
                          ? {
                              backgroundColor: cat.bg,
                              color: cat.text,
                              borderColor: cat.accent,
                            }
                          : undefined
                      }
                    >
                      <CategoryArtIcon category={cat.id} size={20} />
                      <span>{cat.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* F3 Repeat-Order Reference Hint */}
            {prefill?.repeatHint && !editingEntry && (
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2.5 text-[11.5px] text-[#6B5B53] space-y-1">
                <div className="flex items-center justify-between flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 font-bold text-[#3B2F2A] whitespace-nowrap">
                    <RotateCcw size={12} className="text-[#E47D55]" />
                    照上次点参考（{prefill.repeatHint.previousDate}）
                  </span>
                  <span className="font-mono-receipt text-[11px] text-[#C65B32] whitespace-nowrap">
                    上次 {prefill.repeatHint.previousScore.toFixed(1)} 分
                    {typeof prefill.repeatHint.previousPrice === 'number'
                      ? ` · ¥${prefill.repeatHint.previousPrice}`
                      : ''}
                    {prefill.repeatHint.previousPortionSize
                      ? ` · ${prefill.repeatHint.previousPortionSize}`
                      : ''}
                  </span>
                </div>
                {prefill.repeatHint.previousNote && (
                  <p className="text-[11px] text-[#8C7C72] truncate">
                    上次笔记：{prefill.repeatHint.previousNote}
                  </p>
                )}
              </div>
            )}

            {/* F3 Private "下次记得" Reminder */}
            {currentShopReminders.items.length > 0 && currentShopReminders.shopKey && (
              <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#9A6510]">
                  <Bell size={12} className="text-[#D48A1F]" />
                  <span>上次留给自己的小提醒（仅本人可见）</span>
                </div>
                {currentShopReminders.items.map((rem) => (
                  <div
                    key={rem.entryId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#FFFDF9] border border-[#F2E2B6] px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-[#3B2F2A]">{rem.text}</span>
                      <span className="ml-1.5 text-[10px] text-[#9A8B81]">
                        ({rem.scope === 'shop' ? '整店' : rem.dishName} · {rem.eatenAt})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setLocallyDismissedIds((prev) => [...prev, rem.entryId]);
                        if (onDismissReminder && currentShopReminders.shopKey) {
                          await onDismissReminder(currentShopReminders.shopKey, rem.entryId);
                        }
                      }}
                      className="shrink-0 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-2 py-0.5 text-[10.5px] font-bold text-[#4E7552] active:scale-95"
                    >
                      用过了
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Required 3: Explicit Overall Score (starts null on new entry!) */}
            <BowlRatingInput
              value={overallScore}
              onChange={(score) => {
                setOverallScore(score);
                markFieldTouched('overallScore');
              }}
              highlightError={attemptedSubmit}
            />

            {/* First-screen Optional 1: Shop / Frequent Shops / Homemade */}
            <div>
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-bold text-[#3B2F2A]">
                  店名 / 地点 <span className="font-normal text-[#8C7C72]">（选填）</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleOpenNearbyPicker}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border transition-colors ${
                      pickingNearby
                        ? 'bg-[#FDF0E9] text-[#C65B32] border-[#E47D55]'
                        : 'bg-[#FAF6F0] text-[#E47D55] border-[#F4C8B3]'
                    }`}
                  >
                    <MapPin size={11} />
                    选附近面馆
                  </button>
                  <button
                    type="button"
                    onClick={toggleHomemade}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border transition-colors ${
                      isHomemade
                        ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                        : 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                    }`}
                  >
                    <Home size={11} />
                    在家自煮
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={shopName}
                onChange={(e) => {
                  setShopName(e.target.value);
                  markFieldTouched('shopName');
                  if (poiId) {
                    setPoiId(undefined);
                    setShopAddress(undefined);
                    setShopLat(undefined);
                    setShopLng(undefined);
                  }
                }}
                placeholder={
                  isHomemade
                    ? '自家小厨房'
                    : '选填；留空会显示为「未标记门店」，不会生成虚假分店'
                }
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[15.5px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />

              {/* Frequent Shops Quick Chips (PRD §6.1) */}
              {!isHomemade && frequentShops.length > 0 && !shopName.trim() && (
                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10.5px] text-[#9A8B81]">常去店：</span>
                  {frequentShops.map((shop) => (
                    <button
                      key={shop.shopKey}
                      type="button"
                      onClick={() => handlePickFrequentShop(shop)}
                      className="rounded-full bg-[#FAF6F0] border border-[#E5D8C7] px-2.5 py-0.5 text-[11px] font-medium text-[#6B5B53] hover:border-[#E47D55] active:scale-95"
                    >
                      {shop.shopName}
                    </button>
                  ))}
                </div>
              )}

              {shopAddress && !isHomemade && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-[#EEF4EE]/75 border border-[#CFE1D0] px-2.5 py-1.5 text-[11px] text-[#4E7552]">
                  <span className="truncate inline-flex items-center gap-1">
                    <MapPin size={11} className="shrink-0" />
                    已关联地址：{shopAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPoiId(undefined);
                      setShopAddress(undefined);
                      setShopLat(undefined);
                      setShopLng(undefined);
                    }}
                    aria-label="清除关联地址"
                    className="shrink-0 p-0.5"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {pickingNearby && (
                <div className="mt-2 rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5 space-y-1.5 max-h-48 overflow-y-auto">
                  {nearbyLoading ? (
                    <div className="py-3 text-center text-xs text-[#8C7C72]">
                      正在定位搜索附近 1.5km 面馆…
                    </div>
                  ) : nearbyOptions.length === 0 ? (
                    <div className="py-3 text-center text-xs text-[#8C7C72]">
                      附近暂未找到面馆，请直接手动输入店名
                    </div>
                  ) : (
                    nearbyOptions.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePickNearbyShop(p)}
                        className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 text-left flex items-center justify-between gap-2 active:scale-[0.99]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#3B2F2A] truncate">
                            {p.title}
                          </div>
                          <div className="text-[10.5px] text-[#8C7C72] truncate">{p.address}</div>
                        </div>
                        <span className="shrink-0 text-[10.5px] font-mono-receipt text-[#E47D55]">
                          {formatDistance(p.distance)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* First-screen Optional 2: Price + Date */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#3B2F2A] mb-1">
                  价格（元，选填）
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  placeholder="例如 38"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#3B2F2A] mb-1">吃面日期</label>
                <input
                  type="date"
                  max={getTodayStr()}
                  value={eatenAt}
                  onChange={(e) => {
                    setEatenAt(e.target.value);
                    markFieldTouched('eatenAt');
                  }}
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
            </div>

            {/* First-screen Optional 3: Revisit Choice */}
            <div>
              <span className="block text-xs font-bold text-[#3B2F2A] mb-1.5">还会再来吃吗？</span>
              <div className="grid grid-cols-3 gap-2">
                {(['must', 'maybe', 'no'] as RevisitChoice[]).map((choice) => {
                  const meta = REVISIT_META[choice];
                  const active = revisit === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => setRevisit(choice)}
                      className={`rounded-xl py-2 text-xs font-bold border transition-all active:scale-95 ${
                        active ? 'shadow-xs' : 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                      }`}
                      style={
                        active
                          ? {
                              backgroundColor: meta.badgeBg,
                              color: meta.badgeText,
                              borderColor: meta.badgeText,
                            }
                          : undefined
                      }
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* First-screen Optional 4: Private Next-Order Reminder */}
            {!isHomemade && (
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#3B2F2A] inline-flex items-center gap-1">
                    <Bell size={12} className="text-[#E47D55]" />
                    下次记得 <span className="font-normal text-[#8C7C72]">（私密提醒）</span>
                  </label>
                  <div className="inline-flex rounded-full bg-[#FFFDF9] border border-[#EAE0D2] p-0.5 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => setReminderScope('dish')}
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        reminderScope === 'dish' ? 'bg-[#E47D55] text-white' : 'text-[#8C7C72]'
                      }`}
                    >
                      这款面
                    </button>
                    <button
                      type="button"
                      onClick={() => setReminderScope('shop')}
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        reminderScope === 'shop' ? 'bg-[#E47D55] text-white' : 'text-[#8C7C72]'
                      }`}
                    >
                      整家店
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={nextOrderReminder}
                  onChange={(e) => setNextOrderReminder(e.target.value)}
                  placeholder="例如：面选偏硬、少咸、记得单加半颗溏心蛋…"
                  className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2 text-[14px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                />
              </div>
            )}
          </section>

          {/* Collapsible Detailed Journal Section (remembers last expand/collapse preference!) */}
          <section className="paper-card rounded-[20px] overflow-hidden">
            <button
              type="button"
              onClick={toggleDetailsPanel}
              className="w-full flex items-center justify-between px-4 py-3.5 text-left"
            >
              <div>
                <h3 className="text-xs font-bold text-[#3B2F2A]">
                  {showDetails ? '收起精细记录' : '展开精细记录'}
                </h3>
                <p className="text-[11px] text-[#8C7C72] mt-0.5">
                  四维打分 · 印章 · 配料与口感标签 · 面款与足迹 · 碎碎念润色
                </p>
              </div>
              {showDetails ? (
                <ChevronUp size={18} className="text-[#8C7C72]" />
              ) : (
                <ChevronDown size={18} className="text-[#8C7C72]" />
              )}
            </button>

            {showDetails && (
              <div className="px-4 pb-4 pt-1 space-y-5 border-t border-dashed border-[#DFD2C0]">
                {/* Dynamic 4-axis Sub-scores (default OFF on new entry!) */}
                <div className="pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#3B2F2A]">
                      四维风味打分
                      <span className="ml-1.5 font-normal text-[11px] text-[#8C7C72]">
                        （未开启不自动给分）
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEnableSubScores((v) => !v)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] border ${
                        enableSubScores
                          ? 'bg-[#FDF0E9] text-[#E47D55] border-[#F4C8B3] font-semibold'
                          : 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                      }`}
                    >
                      {enableSubScores ? '已开启' : '点击开启'}
                    </button>
                  </div>

                  {enableSubScores && (
                    <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 space-y-3">
                      {(
                        [
                          ['noodle', subLabels.noodle],
                          ['soupOrSauce', subLabels.soupOrSauce],
                          ['toppings', subLabels.toppings],
                          ['vibe', subLabels.vibe],
                        ] as [keyof SubScores, string][]
                      ).map(([key, label]) => (
                        <div key={key} className="flex items-center gap-3">
                          <span className="w-16 shrink-0 text-xs font-medium text-[#6B5B53]">
                            {label}
                          </span>
                          <input
                            type="range"
                            min={1}
                            max={5}
                            step={1}
                            value={subScores[key]}
                            onChange={(e) =>
                              setSubScores((prev) => ({
                                ...prev,
                                [key]: Number(e.target.value),
                              }))
                            }
                            className="noodle-slider flex-1"
                          />
                          <span className="w-7 text-right font-hand text-lg font-bold text-[#E47D55] tabular-nums">
                            {subScores[key]}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 面款与足迹 (PRD §6.1: city, noodleOrigin, noodleStyle, portionSize) */}
                <div
                  ref={originSectionRef}
                  className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#3B2F2A]">面款与足迹（选填）</span>
                    <span className="text-[10.5px] text-[#8C7C72]">用于同款比价与吃面护照</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {!isHomemade && (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#6B5B53] mb-1">
                          所在城市
                        </label>
                        <input
                          type="text"
                          value={shopCity}
                          onChange={(e) => setShopCity(e.target.value)}
                          placeholder="如：上海 / 苏州"
                          className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] font-semibold text-[#6B5B53] mb-1 inline-flex items-center gap-1">
                        <Clock size={11} className="text-[#8C7C72]" />
                        用餐时刻
                      </label>
                      <input
                        type="time"
                        value={eatenTime}
                        onChange={(e) => setEatenTime(e.target.value)}
                        className="w-full rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1.5 text-xs text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                  </div>

                  {/* Noodle Origin */}
                  <div>
                    <span className="block text-[11px] font-semibold text-[#6B5B53] mb-1.5">
                      面食流派
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {NOODLE_ORIGIN_PRESETS.map((origin) => {
                        const active = noodleOrigin === origin;
                        return (
                          <button
                            key={origin}
                            type="button"
                            onClick={() => setNoodleOrigin(active ? '' : origin)}
                            className={`rounded-full px-2.5 py-1 text-[11px] border transition-colors ${
                              active
                                ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                                : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#6B5B53]'
                            }`}
                          >
                            {origin}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Noodle Style */}
                  <div>
                    <span className="block text-[11px] font-semibold text-[#6B5B53] mb-1.5">
                      细分风格
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {NOODLE_STYLE_PRESETS.map((style) => {
                        const active = noodleStyle === style;
                        return (
                          <button
                            key={style}
                            type="button"
                            onClick={() => setNoodleStyle(active ? '' : style)}
                            className={`rounded-full px-2.5 py-1 text-[11px] border transition-colors ${
                              active
                                ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                                : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#6B5B53]'
                            }`}
                          >
                            {style}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Portion Size */}
                  <div>
                    <span className="block text-[11px] font-semibold text-[#6B5B53] mb-1.5">
                      份量规格
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {PORTION_SIZE_PRESETS.map((spec) => {
                        const active = portionSize === spec;
                        return (
                          <button
                            key={spec}
                            type="button"
                            onClick={() => setPortionSize(active ? '' : spec)}
                            className={`rounded-full px-2.5 py-1 text-[11px] border transition-colors ${
                              active
                                ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                                : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#6B5B53]'
                            }`}
                          >
                            {spec}
                          </button>
                        );
                      })}
                      <input
                        type="text"
                        value={
                          PORTION_SIZE_PRESETS.includes(
                            portionSize as (typeof PORTION_SIZE_PRESETS)[number]
                          )
                            ? ''
                            : portionSize
                        }
                        onChange={(e) => setPortionSize(e.target.value)}
                        placeholder="其他规格…"
                        className="flex-1 min-w-[84px] rounded-full bg-[#FFFDF9] border border-[#EAE0D2] px-2.5 py-1 text-[11px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                  </div>
                </div>

                {/* Rubber Stamps */}
                <div>
                  <span className="block text-xs font-bold text-[#3B2F2A] mb-2">
                    盖一个专属橡皮章
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {STAMPS.map((st) => {
                      const selected = stamp === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => handleStampToggle(st.id)}
                          className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold border transition-all active:scale-95 ${
                            selected
                              ? 'border-2 border-dashed shadow-xs'
                              : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                          }`}
                          style={
                            selected
                              ? {
                                  color: st.color,
                                  borderColor: st.color,
                                  backgroundColor: `${st.color}16`,
                                }
                              : undefined
                          }
                        >
                          {selected && <Check size={11} className="inline mr-1 -mt-0.5" />}
                          {st.label}
                        </button>
                      );
                    })}
                  </div>
                  {stamp && (
                    <div className="mt-3 flex items-center gap-2 text-xs text-[#8C7C72]">
                      <span>已盖章预览：</span>
                      <RubberStamp
                        key={stamp}
                        stampId={stamp}
                        size="md"
                        animated={justStamped === stamp}
                      />
                    </div>
                  )}
                </div>

                {/* Separated Tags: Photo-Visible Toppings vs Subjective Taste/Texture (PRD §6.2) */}
                <div className="space-y-3">
                  <div>
                    <span className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                      看得见的配料{' '}
                      <span className="font-normal text-[11px] text-[#8C7C72]">
                        （客观配料，可由识面建议带入）
                      </span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(
                        new Set([
                          ...VISIBLE_TOPPING_PRESETS,
                          ...tags.filter((t) => !PRESET_TAGS.includes(t)),
                        ])
                      ).map((tag) => {
                        const active = tags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className={`rounded-full px-2.5 py-1 text-[11.5px] border transition-colors ${
                              active
                                ? 'bg-[#FFF0E7] text-[#C95C35] border-[#E47D55] font-semibold'
                                : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                      口感与风味{' '}
                      <span className="font-normal text-[11px] text-[#8C7C72]">
                        （由你亲自选定）
                      </span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_TAGS.map((tag) => {
                        const active = tags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            className={`rounded-full px-2.5 py-1 text-[11.5px] border transition-colors ${
                              active
                                ? 'bg-[#E47D55] text-[#FFFDF9] border-[#E47D55] font-medium'
                                : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTag();
                        }
                      }}
                      placeholder="添加自定义配料或口感标签…"
                      className="flex-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14.5px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                    />
                    <button
                      type="button"
                      onClick={addCustomTag}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#F5EFE5] border border-[#EAE0D2] px-3 py-2 text-xs font-medium text-[#6B5B53] active:scale-95"
                    >
                      <Plus size={14} /> 添加
                    </button>
                  </div>
                </div>

                {/* Weather (AC19: never auto-filled on historical photos; optional!) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#3B2F2A]">当日天气（选填）</span>
                    <span className="text-[10.5px] text-[#8C7C72]">
                      {isHistoricalDate
                        ? '历史补记可按记忆手选或留空'
                        : '可手选，不选则留空'}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {WEATHER_OPTIONS.map((w) => {
                      const active = weather === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            setWeather(active ? undefined : w.id);
                            markFieldTouched('weather');
                          }}
                          className={`flex flex-col items-center gap-1 rounded-xl py-2 border text-[11px] transition-colors ${
                            active
                              ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-semibold'
                              : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#8C7C72]'
                          }`}
                        >
                          <WeatherArtIcon weather={w.id} size={18} />
                          <span>{w.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Companion */}
                <div>
                  <span className="block text-xs font-bold text-[#3B2F2A] mb-2">
                    和谁一起吃（选填）
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {COMPANION_OPTIONS.map((c) => {
                      const active = companion === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCompanion(active ? undefined : c.id)}
                          className={`rounded-xl py-2 border text-xs transition-colors ${
                            active
                              ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-semibold'
                              : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#6B5B53]'
                          }`}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Journal Note + Opt-In AI Note Polish with Original Diff & Undo (PRD §6.2) */}
                <div ref={noteSectionRef} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#3B2F2A]">吃面碎碎念</label>
                    <div className="flex items-center gap-1.5">
                      {noteBeforePolish !== null && (
                        <button
                          type="button"
                          onClick={handleUndoPolishedNote}
                          className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#DFD2C0] px-2.5 py-0.5 text-[11px] font-semibold text-[#6B5B53]"
                        >
                          <Undo2 size={11} />
                          撤销润色
                        </button>
                      )}
                      {notePolishEnabled && (
                        <button
                          type="button"
                          onClick={handleRequestPolishNote}
                          disabled={polishing || note.trim().length < 2}
                          className="inline-flex items-center gap-1 rounded-full bg-[#FFF2EA] border border-[#F2C9B5] px-2.5 py-0.5 text-[11px] font-bold text-[#C95C35] disabled:opacity-45 active:scale-95"
                        >
                          {polishing ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Wand2 size={11} />
                          )}
                          {polishing ? '润色中…' : '帮我润色'}
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={note}
                    onChange={(e) => {
                      setNote(e.target.value);
                      markFieldTouched('note');
                    }}
                    placeholder="写几个关键词或第一口汤的感受，写完也可以点右上角「帮我润色」…"
                    className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 text-[15.5px] leading-relaxed text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
                  />

                  {polishError && (
                    <p className="text-[11px] text-[#C94C38]">{polishError}</p>
                  )}

                  {/* Original vs Polished comparison card */}
                  {polishPreview && (
                    <div className="rounded-2xl bg-[#FFFDF9] border border-[#EBC9B5] p-3 space-y-2.5 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#C95C35]">
                          <Wand2 size={12} />
                          润色原文对比（仅私密手账，不入公开短评）
                        </span>
                        <button
                          type="button"
                          onClick={() => setPolishPreview(null)}
                          className="text-[#8C7C72]"
                          aria-label="关闭润色预览"
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 text-xs">
                        <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2">
                          <span className="block text-[10px] text-[#8C7C72] mb-0.5">你的原句</span>
                          <p className="text-[#6B5B53] leading-relaxed">{polishPreview.original}</p>
                        </div>
                        <div className="rounded-xl bg-[#FFF6F0] border border-[#F0C9B5] px-3 py-2">
                          <span className="block text-[10px] font-semibold text-[#C95C35] mb-0.5">
                            润色建议
                          </span>
                          <p className="text-[#3B2F2A] font-medium leading-relaxed">
                            {polishPreview.polished}
                          </p>
                        </div>
                      </div>
                      <p className="text-[10.5px] text-[#8C7C72]">{polishPreview.notice}</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPolishPreview(null)}
                          className="flex-1 py-1.5 rounded-xl bg-[#FAF6F0] border border-[#DFD2C0] text-xs font-semibold text-[#6B5B53]"
                        >
                          保留原句
                        </button>
                        <button
                          type="button"
                          onClick={handleAdoptPolishedNote}
                          className="flex-1 py-1.5 rounded-xl bg-[#E47D55] text-white text-xs font-bold"
                        >
                          采用润色
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* R1: Private by default guarantee */}
                <div className="flex items-center gap-2 rounded-2xl bg-[#EEF4EE]/70 border border-[#CBE0CD] px-3 py-2.5 text-[11.5px] text-[#3B5F40]">
                  <Lock size={14} className="shrink-0" />
                  <span>
                    手账正文、同行人、价格与所有照片默认仅自己可见；保存后如需分享给面友，可在详情页单独勾选发布范围。
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* F2 AC16: "这次吃到了哪一碗" Check-in Wish Linker */}
          {!editingEntry &&
            !isHomemade &&
            (matchingPendingWishes.exactMatches.length > 0 ||
              matchingPendingWishes.nameOnlyMatches.length > 0) && (
              <section className="paper-card rounded-[20px] p-3.5 space-y-2 border-[#F2DFA8] bg-[#FFFDF7]">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#8A5A12]">
                  <BookmarkCheck size={14} className="text-[#E2AC44]" />
                  <span>这次吃到了清单里的哪一碗？（可跳过）</span>
                </div>
                <div className="space-y-1.5">
                  {[
                    ...matchingPendingWishes.exactMatches.map((w) => ({ w, nameOnly: false })),
                    ...matchingPendingWishes.nameOnlyMatches.map((w) => ({ w, nameOnly: true })),
                  ].map(({ w, nameOnly }) => {
                    const active = selectedWishId === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSelectedWishId(active ? undefined : w.id)}
                        className={`w-full rounded-xl px-3 py-2 text-left border flex items-center justify-between gap-2 text-xs transition-colors ${
                          active
                            ? 'bg-[#EEF4EE] border-[#7F9E82] text-[#3B5F40]'
                            : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#5A4B43]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold truncate">
                            {isGenericWishDish(w.recommendedNoodle)
                              ? `${w.shopName}（未指定面名）`
                              : w.recommendedNoodle}
                            {nameOnly && (
                              <span className="ml-1.5 rounded-full bg-[#FFF7E0] px-1.5 py-0.5 text-[9.5px] font-medium text-[#9A6510]">
                                同名待确认分店
                              </span>
                            )}
                          </div>
                          {(w.recommendReason || w.memo) && (
                            <p className="text-[10.5px] text-[#8C7C72] truncate mt-0.5">
                              {w.recommendReason || w.memo}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-[11px] font-bold">
                          {active ? '✓ 绑定拔草' : '选择'}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedWishId(undefined)}
                    className={`w-full rounded-xl px-3 py-1.5 text-center border text-[11.5px] font-medium ${
                      !selectedWishId
                        ? 'bg-[#FAF6F0] border-[#C65B32]/40 text-[#C65B32] font-bold'
                        : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#8C7C72]'
                    }`}
                  >
                    暂不关联心愿，保留原清单待下次拔草
                  </button>
                </div>
              </section>
            )}

          <button
            type="submit"
            disabled={saving || compressing}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving
              ? '正在收进手账本…'
              : compressing
                ? '正在压缩照片，稍候可保存…'
                : editingEntry
                  ? '保存私人修改'
                  : '存入手账 · 仅自己可见'}
          </button>
        </form>
      </div>

      {/* Opt-in Single-Photo AI Vision Sheet (PRD §6.2 & AC18) */}
      <VisionPhotoSheet
        open={visionOpen}
        photos={photos}
        token={token}
        visionEnabled={visionEnabled}
        currentNoodleName={noodleName}
        currentCategory={category}
        currentOrigin={noodleOrigin}
        currentStyle={noodleStyle}
        currentTags={tags}
        userTouchedFields={userTouchedFields}
        sessionGen={liveSessionGen}
        onClose={() => setVisionOpen(false)}
        onApplySuggestions={handleApplyVisionSuggestions}
      />

      {/* Opt-in Illustrated Home Cover Sheet (v4.1 F9) */}
      <CoverArtSheet
        open={coverSheetOpen}
        photos={photos}
        token={token}
        coverImageEnabled={coverImageEnabled}
        serviceHost={coverImageHost}
        existingCoverArt={coverArt}
        existingCoverSource={coverArtSource}
        existingCoverMode={coverMode}
        previewScore={overallScore}
        previewStamp={stamp}
        sessionGen={liveSessionGen}
        onClose={() => setCoverSheetOpen(false)}
        onAdoptCover={({ coverArt: nextArt, coverArtSource: nextSource }) => {
          setCoverArt(nextArt);
          setCoverArtSource(nextSource);
          setCoverMode('illustration');
        }}
        onRestorePhotoCover={() => {
          setCoverMode('photo');
        }}
      />
    </div>
  );
};
