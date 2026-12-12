import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookmarkCheck,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Home,
  Lock,
  MapPin,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  COMPANION_OPTIONS,
  getSubScoreLabels,
  PRESET_TAGS,
  REVISIT_META,
  STAMPS,
  WEATHER_OPTIONS,
  type CompanionType,
  type NearbyPlace,
  type NoodleCategory,
  type NoodleEntry,
  type RevisitChoice,
  type ShopPrefRecord,
  type StampId,
  type SubScores,
  type WeatherType,
  type WishItem,
} from '../types/noodle';
import { loadDraft, saveDraft } from '../db/database';
import { apiNearbyPlaces, apiRegeoLocation } from '../services/api';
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
import { CategoryArtIcon, RubberStamp, WeatherArtIcon } from './icons/NoodleIcons';

export interface EntryFormPrefill {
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
  wishes?: WishItem[];
  shopPrefs?: ShopPrefRecord[];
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

export const EntryFormSheet: React.FC<EntryFormSheetProps> = ({
  open,
  editingEntry,
  isPublished = false,
  prefill,
  allEntries = [],
  wishes = [],
  shopPrefs = [],
  onDismissReminder,
  onClose,
  onSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [noodleName, setNoodleName] = useState('');
  const [shopName, setShopName] = useState('');
  const [isHomemade, setIsHomemade] = useState(false);
  const [category, setCategory] = useState<NoodleCategory>('ramen');
  const [overallScore, setOverallScore] = useState<number>(4.5);
  const [enableSubScores, setEnableSubScores] = useState(true);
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
  const [weather, setWeather] = useState<WeatherType | undefined>('sunny');
  const [companion, setCompanion] = useState<CompanionType | undefined>('solo');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [useFilmFilter, setUseFilmFilter] = useState(true);
  const [poiId, setPoiId] = useState<string | undefined>(undefined);
  const [shopAddress, setShopAddress] = useState<string | undefined>(undefined);
  const [shopCity, setShopCity] = useState<string>('');
  const [shopLat, setShopLat] = useState<number | undefined>(undefined);
  const [shopLng, setShopLng] = useState<number | undefined>(undefined);
  const [eatenTime, setEatenTime] = useState<string>('');
  const [portionSize, setPortionSize] = useState<string>('');
  const [nextOrderReminder, setNextOrderReminder] = useState<string>('');
  const [reminderScope, setReminderScope] = useState<'dish' | 'shop'>('dish');
  const [selectedWishId, setSelectedWishId] = useState<string | undefined>(undefined);
  const [locallyDismissedIds, setLocallyDismissedIds] = useState<string[]>([]);

  const [pickingNearby, setPickingNearby] = useState(false);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyOptions, setNearbyOptions] = useState<NearbyPlace[]>([]);

  const [showDetails, setShowDetails] = useState(true);
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<Partial<NoodleEntry> | null>(null);
  const [justStamped, setJustStamped] = useState<StampId | null>(null);

  // Initialize form whenever opened
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setCustomTagInput('');
    setPendingDraft(null);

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
      setUseFilmFilter(editingEntry.useFilmFilter);
      setPoiId(editingEntry.poiId);
      setShopAddress(editingEntry.shopAddress);
      setShopCity(extractCityLabel(editingEntry.shopCity, editingEntry.shopAddress));
      setShopLat(editingEntry.shopLat);
      setShopLng(editingEntry.shopLng);
      setEatenTime(editingEntry.eatenTime ?? '');
      setPortionSize(editingEntry.portionSize ?? '');
      setNextOrderReminder(editingEntry.nextOrderReminder ?? '');
      setReminderScope(editingEntry.reminderScope ?? 'dish');
      setSelectedWishId(undefined);
      setLocallyDismissedIds([]);
      setPickingNearby(false);
      setShowDetails(true);
      return;
    }

    // Fresh create mode (optionally prefilled from Wish List, Nearby Place, F3 Repeat Order, or Sample Template)
    setNoodleName(prefill?.noodleName ?? '');
    setShopName(prefill?.shopName ?? '');
    setIsHomemade(false);
    setCategory(prefill?.category ?? 'ramen');
    setOverallScore(4.5);
    setEnableSubScores(true);
    setSubScores({ noodle: 4, soupOrSauce: 4, toppings: 4, vibe: 4 });
    setRevisit('must');
    setStamp(undefined);
    setTags([]);
    setPriceStr('');
    setEatenAt(getTodayStr());
    setEatenTime('');
    setPortionSize(prefill?.portionSize ?? '');
    setNextOrderReminder('');
    setReminderScope('dish');
    setWeather('sunny');
    setCompanion('solo');
    setNote(prefill?.note ?? '');
    setPhotos([]);
    setUseFilmFilter(true);
    setPoiId(prefill?.poiId);
    setShopAddress(prefill?.shopAddress);
    setShopCity(extractCityLabel(prefill?.shopCity, prefill?.shopAddress));
    setShopLat(prefill?.shopLat);
    setShopLng(prefill?.shopLng);
    setSelectedWishId(prefill?.fromWishId);
    setLocallyDismissedIds([]);
    setPickingNearby(false);
    setShowDetails(true);

    if (!prefill) {
      loadDraft().then((draft) => {
        if (draft && (draft.noodleName || draft.shopName || draft.note || (draft.photos?.length ?? 0) > 0)) {
          setPendingDraft(draft);
        }
      });
    }
  }, [open, editingEntry, prefill]);

  // Auto-save draft when creating a new entry
  useEffect(() => {
    if (!open || editingEntry || prefill?.fromWishId) return;
    const hasContent =
      noodleName.trim() !== '' ||
      shopName.trim() !== '' ||
      note.trim() !== '' ||
      photos.length > 0;
    if (!hasContent) return;

    const timer = window.setTimeout(() => {
      saveDraft({
        noodleName,
        shopName,
        isHomemade,
        category,
        overallScore,
        subScores: enableSubScores ? subScores : undefined,
        revisit,
        stamp,
        tags,
        price: priceStr ? Number(priceStr) : undefined,
        eatenAt,
        weather,
        companion,
        note,
        photos,
        useFilmFilter,
        poiId,
        shopAddress,
        shopLat,
        shopLng,
      }).catch(() => {
        // Ignore silent draft errors
      });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    open,
    editingEntry,
    prefill,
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
    weather,
    companion,
    note,
    photos,
    useFilmFilter,
    poiId,
    shopAddress,
    shopLat,
    shopLng,
  ]);

  // F3: Active private "下次记得" reminders for the current shop/dish
  const currentShopReminders = useMemo(() => {
    if (!open || isHomemade || (!poiId && !shopName.trim()) || allEntries.length === 0) {
      return { shopKey: null as string | null, items: [] as Array<{ entryId: string; text: string; scope: 'shop' | 'dish'; dishName: string; eatenAt: string }> };
    }
    const probeKey = resolveEntryShopKey({
      id: 'probe',
      noodleName,
      shopName: shopName.trim(),
      isHomemade: false,
      category,
      overallScore,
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

  const subLabels = getSubScoreLabels(category);

  const applyDraft = () => {
    if (!pendingDraft) return;
    if (pendingDraft.noodleName) setNoodleName(pendingDraft.noodleName);
    if (pendingDraft.shopName) setShopName(pendingDraft.shopName);
    if (typeof pendingDraft.isHomemade === 'boolean') setIsHomemade(pendingDraft.isHomemade);
    if (pendingDraft.category) setCategory(pendingDraft.category);
    if (typeof pendingDraft.overallScore === 'number') setOverallScore(pendingDraft.overallScore);
    if (pendingDraft.subScores) {
      setEnableSubScores(true);
      setSubScores(pendingDraft.subScores);
    }
    if (pendingDraft.revisit) setRevisit(pendingDraft.revisit);
    if (pendingDraft.stamp) setStamp(pendingDraft.stamp);
    if (pendingDraft.tags) setTags(pendingDraft.tags);
    if (typeof pendingDraft.price === 'number' && !Number.isNaN(pendingDraft.price)) {
      setPriceStr(String(pendingDraft.price));
    }
    if (pendingDraft.eatenAt) setEatenAt(pendingDraft.eatenAt);
    if (pendingDraft.weather) setWeather(pendingDraft.weather);
    if (pendingDraft.companion) setCompanion(pendingDraft.companion);
    if (pendingDraft.note) setNote(pendingDraft.note);
    if (pendingDraft.photos) setPhotos(pendingDraft.photos);
    if (typeof pendingDraft.useFilmFilter === 'boolean') setUseFilmFilter(pendingDraft.useFilmFilter);
    if (pendingDraft.poiId) setPoiId(pendingDraft.poiId);
    if (pendingDraft.shopAddress) setShopAddress(pendingDraft.shopAddress);
    if (typeof pendingDraft.shopLat === 'number') setShopLat(pendingDraft.shopLat);
    if (typeof pendingDraft.shopLng === 'number') setShopLng(pendingDraft.shopLng);
    setPendingDraft(null);
  };

  const discardDraft = async () => {
    setPendingDraft(null);
    await saveDraft(null);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const remaining = Math.max(0, 4 - photos.length);
    const files = Array.from(fileList).slice(0, remaining);
    if (files.length === 0) return;

    setCompressing(true);
    setErrorMsg(null);
    try {
      const compressed = await Promise.all(files.map((f) => compressImageFile(f)));
      setPhotos((prev) => [...prev, ...compressed].slice(0, 4));
    } catch {
      setErrorMsg('照片读取失败，请换一张图片试试哦');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const makeCoverPhoto = (idx: number) => {
    if (idx === 0) return;
    setPhotos((prev) => {
      const next = [...prev];
      const [picked] = next.splice(idx, 1);
      return [picked, ...next];
    });
  };

  const removePhoto = (idx: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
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
        if (!shopName.trim() || shopName === '') {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noodleName.trim()) {
      setErrorMsg('先给今天这碗面起个名字吧～');
      return;
    }

    const finalShop = shopName.trim() || (isHomemade ? '自家小厨房' : '街头偶遇的面馆');
    const parsedPrice = priceStr.trim() ? Number(priceStr) : undefined;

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
        price: parsedPrice !== undefined && !Number.isNaN(parsedPrice) && parsedPrice >= 0 ? parsedPrice : undefined,
        eatenAt: eatenAt || getTodayStr(),
        weather,
        companion,
        note: note.trim(),
        photos,
        useFilmFilter,
        poiId: isHomemade ? undefined : poiId,
        shopAddress: isHomemade ? undefined : shopAddress,
        shopCity: isHomemade ? undefined : extractCityLabel(shopCity, shopAddress) || undefined,
        shopLat: isHomemade ? undefined : shopLat,
        shopLng: isHomemade ? undefined : shopLng,
        eatenTime: eatenTime.trim() || undefined,
        portionSize: portionSize.trim() || undefined,
        nextOrderReminder: nextOrderReminder.trim() || undefined,
        reminderScope: nextOrderReminder.trim() ? reminderScope : undefined,
        customShopKey: editingEntry?.customShopKey,
        isPublicReview: false, // R1: Strictly private on create/edit; public publishing is explicit in detail view
        isSample: false,
        serverVersion: editingEntry?.serverVersion,
        localRev: editingEntry?.localRev,
        createdAt: editingEntry?.createdAt ?? now,
        updatedAt: now,
      };
      await onSave(entry, editingEntry ? undefined : selectedWishId);
      if (!editingEntry) {
        await saveDraft(null);
      }
      onClose();
    } catch {
      setErrorMsg('保存时遇到了一点小问题，请再试一次');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-[#3B2F2A]/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={editingEntry ? '编辑吃面记录' : '记一碗新面'}
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0] overflow-hidden">
        {/* Sticky Top Header */}
        <header className="shrink-0 flex items-center justify-between px-4 py-3 bg-[#FFFDF9]/94 backdrop-blur-md border-b border-[#EAE0D2] safe-top">
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-[#8C7C72] px-2 py-1 -ml-2 active:opacity-70"
          >
            取消
          </button>
          <div className="text-center">
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
              {editingEntry ? '编辑这碗面' : '记一碗新面'}
            </h2>
            <p className="text-[10.5px] text-[#4E7552] inline-flex items-center gap-0.5 justify-center">
              <Lock size={10} />
              <span>{prefill?.fromWishId ? '想吃拔草 · 仅自己可见' : '仅自己可见'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="rounded-full bg-[#E47D55] px-4 py-1.5 text-sm font-bold text-[#FFFDF9] shadow-sm active:scale-95 transition-transform disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </header>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 pt-4 pb-10 space-y-4">
          {/* Draft Recovery Banner */}
          {pendingDraft && (
            <div className="rounded-2xl bg-[#FDF6E3] border border-[#EFE0B3] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#8B641E]">发现上次未写完的吃面草稿</span>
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

          {/* Photos Section */}
          <section className="paper-card rounded-[20px] p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold text-[#3B2F2A]">
                拍下这碗面 <span className="font-normal text-[#8C7C72]">（最多 4 张，点选设封面）</span>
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
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={compressing}
                  className="aspect-square rounded-xl border-2 border-dashed border-[#DFD2C0] bg-[#FAF6F0] flex flex-col items-center justify-center gap-1 text-[#8C7C72] active:scale-95 transition-transform"
                >
                  <Camera size={20} className="text-[#E47D55]" />
                  <span className="text-[10.5px]">
                    {compressing ? '处理中…' : photos.length === 0 ? '选照片' : '加一张'}
                  </span>
                </button>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoSelect}
              className="hidden"
            />
          </section>

          {/* Basic Info Card */}
          <section className="paper-card rounded-[20px] p-4 space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                今天吃了什么面 <span className="text-[#E47D55]">*</span>
              </label>
              <input
                type="text"
                value={noodleName}
                onChange={(e) => setNoodleName(e.target.value)}
                placeholder="例如：豚骨溏心蛋拉面、番茄肥牛乌冬…"
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-bold text-[#3B2F2A]">店名 / 地点</label>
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
                  if (poiId) {
                    setPoiId(undefined);
                    setShopAddress(undefined);
                    setShopLat(undefined);
                    setShopLng(undefined);
                  }
                }}
                placeholder={isHomemade ? '自家小厨房' : '例如：麺の坊 砦、或点右上角选附近面馆…'}
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />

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

            {/* Category Grid */}
            <div>
              <span className="block text-xs font-bold text-[#3B2F2A] mb-2">面食品类</span>
              <div className="grid grid-cols-4 gap-2">
                {CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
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

            {/* F3 Repeat-Order Reference Hint (AC17: read-only reference, never pre-fills score/note) */}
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

            {/* F3 Private "下次记得" Reminder displayed right above score input */}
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

            {/* Overall Score */}
            <BowlRatingInput value={overallScore} onChange={setOverallScore} />

            {/* Revisit Choice */}
            <div>
              <span className="block text-xs font-bold text-[#3B2F2A] mb-2">还会再来吃吗？</span>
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
          </section>

          {/* Collapsible Detailed Journal Section */}
          <section className="paper-card rounded-[20px] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3.5 text-left"
            >
              <div>
                <h3 className="text-xs font-bold text-[#3B2F2A]">精细打分、印章与碎碎念</h3>
                <p className="text-[11px] text-[#8C7C72] mt-0.5">
                  四维风味 · 橡皮印章 · 口感标签 · 天气日期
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
                {/* Dynamic 4-axis Sub-scores */}
                <div className="pt-3">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-bold text-[#3B2F2A]">
                      四维风味打分
                      <span className="ml-1.5 font-normal text-[11px] text-[#8C7C72]">
                        （随品类自动切换）
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEnableSubScores((v) => !v)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] border ${
                        enableSubScores
                          ? 'bg-[#FDF0E9] text-[#E47D55] border-[#F4C8B3]'
                          : 'bg-[#FAF6F0] text-[#8C7C72] border-[#EAE0D2]'
                      }`}
                    >
                      {enableSubScores ? '已开启' : '未开启'}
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
                              setSubScores((prev) => ({ ...prev, [key]: Number(e.target.value) }))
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

                {/* Flavor Tags */}
                <div>
                  <span className="block text-xs font-bold text-[#3B2F2A] mb-2">风味与口感标签</span>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([...PRESET_TAGS, ...tags])).map((tag) => {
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
                  <div className="mt-2.5 flex items-center gap-2">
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
                      placeholder="添加自定义标签…"
                      className="flex-1 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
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

                {/* Date, Time, Price, Portion Size, City */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">吃面日期</label>
                    <input
                      type="date"
                      value={eatenAt}
                      onChange={(e) => setEatenAt(e.target.value)}
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                      价格（元，选填）
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.5"
                      value={priceStr}
                      onChange={(e) => setPriceStr(e.target.value)}
                      placeholder="例如 48"
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[15px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>
                </div>

                {/* v3.5 F3 Portion Spec, Optional Meal Time & City */}
                <div className="space-y-2.5">
                  <div>
                    <span className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                      份量规格 <span className="font-normal text-[#8C7C72]">（选填，用于老店同款比价）</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {PORTION_SIZE_PRESETS.map((spec) => {
                        const active = portionSize === spec;
                        return (
                          <button
                            key={spec}
                            type="button"
                            onClick={() => setPortionSize(active ? '' : spec)}
                            className={`rounded-full px-3 py-1 text-xs border transition-colors ${
                              active
                                ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] font-bold'
                                : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#6B5B53]'
                            }`}
                          >
                            {spec}
                          </button>
                        );
                      })}
                      <input
                        type="text"
                        value={
                          PORTION_SIZE_PRESETS.includes(portionSize as (typeof PORTION_SIZE_PRESETS)[number])
                            ? ''
                            : portionSize
                        }
                        onChange={(e) => setPortionSize(e.target.value)}
                        placeholder="其他规格…"
                        className="flex-1 min-w-[90px] rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#3B2F2A] mb-1 inline-flex items-center gap-1">
                        <Clock size={11} className="text-[#8C7C72]" />
                        用餐时刻（选填）
                      </label>
                      <input
                        type="time"
                        value={eatenTime}
                        onChange={(e) => setEatenTime(e.target.value)}
                        className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] focus:outline-none focus:border-[#E47D55]"
                      />
                    </div>
                    {!isHomemade && (
                      <div>
                        <label className="block text-xs font-bold text-[#3B2F2A] mb-1">
                          所在城市（选填）
                        </label>
                        <input
                          type="text"
                          value={shopCity}
                          onChange={(e) => setShopCity(e.target.value)}
                          placeholder="如：上海"
                          className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[14px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* v3.5 F3 Private Next-Order Reminder (independent from note, NEVER published!) */}
                {!isHomemade && (
                  <div className="rounded-2xl bg-[#FFFDF9] border border-[#EFE2CE] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[#3B2F2A] inline-flex items-center gap-1">
                        <Bell size={12} className="text-[#E47D55]" />
                        下次记得（私人点单提醒）
                      </label>
                      <div className="inline-flex rounded-full bg-[#FAF6F0] border border-[#EAE0D2] p-0.5 text-[10.5px]">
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
                      placeholder="例如：面选偏硬、少咸、记得单加半颗糖心蛋…"
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-[14px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                    />
                    <p className="text-[10.5px] text-[#8C7C72]">
                      仅保存在本机与你的私密云端，绝不会随面友评价公开发布。
                    </p>
                  </div>
                )}

                <div>
                  <span className="block text-xs font-bold text-[#3B2F2A] mb-2">当日天气</span>
                  <div className="grid grid-cols-5 gap-1.5">
                    {WEATHER_OPTIONS.map((w) => {
                      const active = weather === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setWeather(active ? undefined : w.id)}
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

                <div>
                  <span className="block text-xs font-bold text-[#3B2F2A] mb-2">和谁一起吃</span>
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

                {/* Journal Note */}
                <div>
                  <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">吃面碎碎念</label>
                  <textarea
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="第一口汤是什么感觉？面条筋道吗？今天吃面时心情怎么样…"
                    className="w-full rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 text-[15.5px] leading-relaxed text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
                  />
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
            disabled={saving}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving
              ? '正在收进手账本…'
              : editingEntry
                ? '保存私人修改'
                : '存入手账 · 仅自己可见'}
          </button>
        </form>
      </div>
    </div>
  );
};
