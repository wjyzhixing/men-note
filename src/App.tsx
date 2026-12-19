import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EASTER_EGG_MESSAGES,
  type AppSettings,
  type CloudSession,
  type MeetupCandidateSnapshot,
  type MeetupEventSummary,
  type NearbyPlace,
  type NoodleEntry,
  type PublicContribution,
  type ReportPeriodPref,
  type ReportPrefsMap,
  type ResolvedLocation,
  type ShopAggregate,
  type ShopPrefRecord,
  type SyncConflictItem,
  type SyncStatus,
  type TimeReportTab,
  type UserTastePreferences,
  type WishDraftPrefill,
  type WishItem,
} from './types/noodle';
import {
  clearSpaceData,
  countPendingRevokes,
  countPendingSyncItems,
  DEFAULT_SETTINGS,
  DEFAULT_USER_TASTE_PREFS,
  dismissRecapMonth,
  dismissShopReminder,
  getActiveSpaceId,
  getAllEntries,
  getAllWishes,
  getDismissedRecapMonths,
  getGuestMergeCandidates,
  getGuestSpaceId,
  getMetaFlag,
  getSessionGen,
  getSettings,
  getSpaceConflicts,
  getSpaceContributions,
  getSpacePassportPrefs,
  getSpaceReportPrefs,
  getSpaceShopPrefs,
  getSpaceTastePrefs,
  getTrashedEntries,
  getTrashedWishes,
  getUserSpaceId,
  loadCloudSession,
  markPassportStampsCelebrated,
  mergeShopDishAlias,
  onSpaceChange,
  purgeExpiredLocalTrash,
  relinkWishToEntry,
  requestPersistentStorage,
  restoreEntry,
  restoreWish,
  saveCloudSession,
  saveEntry,
  saveReportPeriodPref,
  saveSpaceTastePrefs,
  saveWish,
  setActiveSpaceId,
  setMetaFlag,
  splitEntryFromShop,
  toggleWishManualComplete,
  trashEntry,
  trashWish,
  undoShopDishAlias,
  unlinkWishFromEntry,
  updateSettings,
} from './db/database';
import { createSeedEntries, createSeedWishes } from './db/seedData';
import {
  apiGetTastePrefs,
  apiListMyMeetups,
  apiSaveTastePrefs,
  apiServerHealth,
} from './services/api';
import { abortActiveSync, runCloudSync } from './services/sync';
import { CLIENT_APP_VERSION, compareSemver, stripUpgradeQueryParam } from './utils/appUpdate';
import { revokeAllAuthMediaUrls, setAuthMediaContext } from './utils/authMedia';
import { shouldShowIosInstallPrompt } from './utils/ios';
import { loadCachedNearbyState } from './utils/location';
import {
  computeNoodlePassport,
  findNewlyUnlockedStampsToCelebrate,
} from './utils/passport';
import {
  buildRepeatOrderPrefill,
  buildShopIndex,
  isGenericWishDish,
  resolveEntryShopKey,
} from './utils/shopIndex';
import {
  getLocalTodayStr,
  getPendingCompletedMonthRecap,
  isFutureDateStr,
} from './utils/timeJournal';
import { BottomNav, type ActiveTab } from './components/BottomNav';
import { IosInstallBanner } from './components/IosInstallBanner';
import { EasterEggToast, type ToastActionItem } from './components/EasterEggToast';
import type { EntryFormPrefill } from './components/EntryFormSheet';
import { JournalHome } from './pages/JournalHome';

const EntryFormSheet = lazy(() =>
  import('./components/EntryFormSheet').then((m) => ({ default: m.EntryFormSheet }))
);
const EntryDetailView = lazy(() =>
  import('./components/EntryDetailView').then((m) => ({ default: m.EntryDetailView }))
);
const PosterStudioModal = lazy(() =>
  import('./components/PosterStudioModal').then((m) => ({ default: m.PosterStudioModal }))
);
const CloudAccountModal = lazy(() =>
  import('./components/CloudAccountModal').then((m) => ({ default: m.CloudAccountModal }))
);
const AiNoodleSheet = lazy(() =>
  import('./components/AiNoodleSheet').then((m) => ({ default: m.AiNoodleSheet }))
);
const PlaceDetailSheet = lazy(() =>
  import('./components/PlaceDetailSheet').then((m) => ({ default: m.PlaceDetailSheet }))
);
const NearbyPage = lazy(() =>
  import('./pages/NearbyPage').then((m) => ({ default: m.NearbyPage }))
);
const PavilionPage = lazy(() =>
  import('./pages/PavilionPage').then((m) => ({ default: m.PavilionPage }))
);
const PublishReviewSheet = lazy(() =>
  import('./components/PublishReviewSheet').then((m) => ({ default: m.PublishReviewSheet }))
);
const PrivacyReviewsModal = lazy(() =>
  import('./components/PrivacyReviewsModal').then((m) => ({ default: m.PrivacyReviewsModal }))
);
const TrashModal = lazy(() =>
  import('./components/TrashModal').then((m) => ({ default: m.TrashModal }))
);
const BackupModal = lazy(() =>
  import('./components/BackupModal').then((m) => ({ default: m.BackupModal }))
);
const SyncConflictModal = lazy(() =>
  import('./components/SyncConflictModal').then((m) => ({ default: m.SyncConflictModal }))
);
const GuestMergeModal = lazy(() =>
  import('./components/GuestMergeModal').then((m) => ({ default: m.GuestMergeModal }))
);
const WishFormSheet = lazy(() =>
  import('./components/WishFormSheet').then((m) => ({ default: m.WishFormSheet }))
);
const ShopArchiveSheet = lazy(() =>
  import('./components/ShopArchiveSheet').then((m) => ({ default: m.ShopArchiveSheet }))
);
const TimeReportModal = lazy(() =>
  import('./components/TimeReportModal').then((m) => ({ default: m.TimeReportModal }))
);
const TasteProfileModal = lazy(() =>
  import('./components/TasteProfileModal').then((m) => ({ default: m.TasteProfileModal }))
);
const NoodlePassportModal = lazy(() =>
  import('./components/NoodlePassportModal').then((m) => ({ default: m.NoodlePassportModal }))
);
const MeetupCreateSheet = lazy(() =>
  import('./components/MeetupCreateSheet').then((m) => ({ default: m.MeetupCreateSheet }))
);
const MeetupRoomModal = lazy(() =>
  import('./components/MeetupRoomModal').then((m) => ({ default: m.MeetupRoomModal }))
);

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actions?: ToastActionItem[];
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('journal');
  const [entries, setEntries] = useState<NoodleEntry[]>([]);
  const [wishes, setWishes] = useState<WishItem[]>([]);
  const [shopPrefs, setShopPrefs] = useState<ShopPrefRecord[]>([]);
  const [reportPrefs, setReportPrefs] = useState<ReportPrefsMap>({});
  const [dismissedRecapMonths, setDismissedRecapMonths] = useState<string[]>([]);
  const [tastePrefs, setTastePrefs] = useState<UserTastePreferences>(DEFAULT_USER_TASTE_PREFS);
  const [myMeetups, setMyMeetups] = useState<MeetupEventSummary[]>([]);
  const [contributions, setContributions] = useState<PublicContribution[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [trashCount, setTrashCount] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  // Cloud Sync State
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local-only');
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingRevokeCount, setPendingRevokeCount] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);

  // Overlays & v3.4/v3.6/v4.0 Modals
  const [formOpen, setFormOpen] = useState(false);
  const [formExpandDetails, setFormExpandDetails] = useState(false);
  const [formFocusSection, setFormFocusSection] = useState<'note' | 'origin' | 'time' | undefined>(
    undefined
  );
  const [editingEntry, setEditingEntry] = useState<NoodleEntry | null>(null);
  const [formPrefill, setFormPrefill] = useState<EntryFormPrefill | null>(null);
  const [serverCapabilities, setServerCapabilities] = useState<{
    visionRecognize: boolean;
    notePolish: boolean;
    meetupVote: boolean;
    coverImage: boolean;
    coverImageHost: string;
  }>({
    visionRecognize: true,
    notePolish: true,
    meetupVote: true,
    coverImage: false,
    coverImageHost: 'xuseny.online',
  });
  const [serverVersionHint, setServerVersionHint] = useState<string | null>(null);
  const [spaceGenTick, setSpaceGenTick] = useState(() => getSessionGen());
  const [selectedEntry, setSelectedEntry] = useState<NoodleEntry | null>(null);
  const [posterEntry, setPosterEntry] = useState<NoodleEntry | null>(null);
  const [publishEntry, setPublishEntry] = useState<NoodleEntry | null>(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [guestMergeState, setGuestMergeState] = useState<{
    targetSpaceId: string;
    accountLabel: string;
    entries: NoodleEntry[];
    wishes: WishItem[];
    hasDraft: boolean;
  } | null>(null);

  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [aiInitialLocation, setAiInitialLocation] = useState<ResolvedLocation | null>(null);
  const [aiDetailPlace, setAiDetailPlace] = useState<NearbyPlace | null>(null);
  const [wishEditorPrefill, setWishEditorPrefill] = useState<WishDraftPrefill | null>(null);
  const [wishEditorOpen, setWishEditorOpen] = useState(false);
  const [archiveShopKey, setArchiveShopKey] = useState<string | null>(null);
  const [timeReportState, setTimeReportState] = useState<{
    tab: TimeReportTab;
    yearMonth: string;
    year: number;
  } | null>(null);
  const [tasteProfileOpen, setTasteProfileOpen] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [meetupCreateState, setMeetupCreateState] = useState<{
    open: boolean;
    nearbyPlaces?: NearbyPlace[];
  }>({ open: false });
  const [meetupRoomState, setMeetupRoomState] = useState<{
    eventId: string;
    shareToken?: string;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const pendingRecapMonth = useMemo(
    () => getPendingCompletedMonthRecap(entries, dismissedRecapMonths),
    [entries, dismissedRecapMonths]
  );

  const shopIndex = useMemo(
    () => buildShopIndex(entries, wishes, shopPrefs),
    [entries, wishes, shopPrefs]
  );
  const activeArchiveShop = useMemo(
    () => (archiveShopKey ? shopIndex.byKey.get(archiveShopKey) ?? null : null),
    [archiveShopKey, shopIndex]
  );

  const syncTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (
      msg: string,
      opts?: { actionLabel?: string; onAction?: () => void; actions?: ToastActionItem[] }
    ) => {
      setToast({
        message: msg,
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
        actions: opts?.actions,
      });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const duration = toast.actions?.length ? 7500 : toast.actionLabel ? 6000 : 4200;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const computeHonestSyncStatus = useCallback(
    (
      session: CloudSession | null,
      pending: number,
      pendingRevokes: number,
      conflictLen: number,
      errorStr: string | null
    ): SyncStatus => {
      if (!session) return 'local-only';
      if (session.sessionLocked || !session.token) return 'auth-expired';
      if (conflictLen > 0) return 'conflict';
      if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
      if (errorStr) return 'error';
      if (pending > 0 || pendingRevokes > 0) return 'pending';
      return 'synced';
    },
    []
  );

  const reloadData = useCallback(
    async (errorOverride?: string | null) => {
      const spaceId = getActiveSpaceId();
      const [
        loadedEntries,
        loadedWishes,
        loadedShopPrefs,
        loadedReportPrefs,
        loadedDismissedRecaps,
        loadedTastePrefs,
        loadedPassportPrefs,
        loadedContribs,
        loadedConflicts,
        trashedE,
        trashedW,
        loadedSettings,
        loadedSession,
        pending,
        pendingRevokes,
      ] = await Promise.all([
        getAllEntries(spaceId),
        getAllWishes(spaceId),
        getSpaceShopPrefs(spaceId),
        getSpaceReportPrefs(spaceId),
        getDismissedRecapMonths(spaceId),
        getSpaceTastePrefs(spaceId),
        getSpacePassportPrefs(spaceId),
        getSpaceContributions(spaceId),
        getSpaceConflicts(spaceId),
        getTrashedEntries(spaceId),
        getTrashedWishes(spaceId),
        getSettings(),
        loadCloudSession(),
        countPendingSyncItems(spaceId),
        countPendingRevokes(spaceId),
      ]);

      setEntries(loadedEntries);
      setWishes(loadedWishes);
      setShopPrefs(loadedShopPrefs);
      setReportPrefs(loadedReportPrefs);
      setDismissedRecapMonths(loadedDismissedRecaps);
      setTastePrefs(loadedTastePrefs);
      setContributions(loadedContribs);
      setConflicts(loadedConflicts);
      setTrashCount(trashedE.length + trashedW.length);
      setSettings(loadedSettings);
      setCloudSession(loadedSession);
      setPendingCount(pending);
      setPendingRevokeCount(pendingRevokes);

      const errToUse = errorOverride !== undefined ? errorOverride : lastSyncError;
      setSyncStatus(
        computeHonestSyncStatus(
          loadedSession,
          pending,
          pendingRevokes,
          loadedConflicts.length,
          errToUse
        )
      );

      return { loadedEntries, loadedSession, loadedTastePrefs, loadedPassportPrefs };
    },
    [computeHonestSyncStatus, lastSyncError]
  );

  const triggerSync = useCallback(
    async (opts?: { forceFull?: boolean; silent?: boolean }) => {
      const currentSession = await loadCloudSession();
      if (!currentSession) {
        setSyncStatus('local-only');
        return;
      }
      if (currentSession.sessionLocked || !currentSession.token) {
        setSyncStatus('auth-expired');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
        return;
      }

      setSyncStatus('syncing');
      setLastSyncError(null);
      const result = await runCloudSync({ forceFull: opts?.forceFull });

      if (result.outcome === 'stale-aborted') {
        return;
      }

      const nextError =
        result.outcome === 'error' || result.outcome === 'auth-expired'
          ? result.errorMessage ?? '同步未完成'
          : null;
      setLastSyncError(nextError);

      const { loadedEntries, loadedPassportPrefs } = await reloadData(nextError);

      setSelectedEntry((prev) =>
        prev ? loadedEntries.find((e) => e.id === prev.id) ?? null : null
      );

      // AC24: Summarize any newly unlocked passport stamps once after bulk sync without repeating prior ones
      const syncPassport = computeNoodlePassport(loadedEntries);
      const newlyUnlocked = findNewlyUnlockedStampsToCelebrate(
        syncPassport.allStamps,
        loadedPassportPrefs.celebratedStampIds
      );
      if (newlyUnlocked.length > 0) {
        await markPassportStampsCelebrated(newlyUnlocked.map((s) => s.id));
      }

      if (result.outcome === 'synced') {
        if (!opts?.silent) {
          showToast('云端手账已双向同步完成');
        }
      } else if (result.outcome === 'conflict') {
        showToast(`发现 ${result.conflictCount ?? 1} 条多端编辑冲突，请手动确认保留方式`, {
          actionLabel: '去处理',
          onAction: () => {
            setToast(null);
            setConflictModalOpen(true);
          },
        });
      } else if (result.outcome === 'auth-expired') {
        setAuthMediaContext(getActiveSpaceId(), null);
        showToast('登录状态已过期，本机手账已锁定保留，请重新登录');
      } else if (result.outcome === 'error') {
        if (!opts?.silent) {
          showToast(result.errorMessage ?? '云端暂时连不上，记录已安全存在本机');
        }
      }
    },
    [reloadData, showToast]
  );

  const scheduleBackgroundSync = useCallback(() => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      triggerSync({ silent: true }).catch(() => undefined);
    }, 450);
  }, [triggerSync]);

  const refreshMyMeetups = useCallback(async (token?: string) => {
    if (!token) {
      setMyMeetups([]);
      return;
    }
    try {
      const res = await apiListMyMeetups(token);
      setMyMeetups(res.events ?? []);
    } catch {
      // ignore offline/disabled errors
    }
  }, []);

  const syncTastePrefsFromCloud = useCallback(async (token: string, localPrefs: UserTastePreferences) => {
    try {
      const res = await apiGetTastePrefs(token);
      if (res.prefs && typeof res.updatedAt === 'number' && res.updatedAt > (localPrefs.updatedAt ?? 0)) {
        const merged = await saveSpaceTastePrefs(res.prefs);
        setTastePrefs(merged);
      } else if ((localPrefs.updatedAt ?? 0) > (res.updatedAt ?? 0)) {
        await apiSaveTastePrefs(localPrefs, token).catch(() => undefined);
      }
    } catch {
      // keep local prefs cleanly
    }
  }, []);

  // Initial load, space binding & startup sync
  useEffect(() => {
    stripUpgradeQueryParam();
    // Parse v4.0 F7 meetup deep link: /?meetup=<id>&t=<token> (friends need NO login!)
    try {
      const params = new URLSearchParams(window.location.search);
      const meetupId = params.get('meetup')?.trim();
      const meetupToken = params.get('t')?.trim() || undefined;
      if (meetupId) {
        setMeetupRoomState({ eventId: meetupId, shareToken: meetupToken });
      }
    } catch {
      // ignore invalid URL
    }
    let mounted = true;
    (async () => {
      requestPersistentStorage().catch(() => undefined);
      const existingSession = await loadCloudSession();
      const targetSpace = existingSession?.user?.id
        ? getUserSpaceId(existingSession.user.id)
        : getGuestSpaceId();

      setActiveSpaceId(targetSpace, 'init', false);
      setAuthMediaContext(
        targetSpace,
        existingSession && !existingSession.sessionLocked ? existingSession.token : null
      );

      await purgeExpiredLocalTrash(targetSpace);

      // Seed cute samples ONLY for fresh guest space
      if (!existingSession) {
        const guestInitKey = `initialized::${targetSpace}`;
        const legacyInit = await getMetaFlag('initialized');
        const guestInit = await getMetaFlag(guestInitKey);
        const existing = await getAllEntries(targetSpace);
        if (!legacyInit && !guestInit && existing.length === 0) {
          const seedEntries = createSeedEntries();
          const seedWishes = createSeedWishes();
          await Promise.all([
            ...seedEntries.map((e) => saveEntry(e, { markDirty: false, spaceId: targetSpace })),
            ...seedWishes.map((w) => saveWish(w, { markDirty: false, spaceId: targetSpace })),
            setMetaFlag('initialized', true),
            setMetaFlag(guestInitKey, true),
          ]);
        }
      }

      if (mounted) {
        const { loadedSession, loadedTastePrefs } = await reloadData(null);
        setReady(true);
        if (loadedSession && !loadedSession.sessionLocked && loadedSession.token) {
          triggerSync({ silent: true }).catch(() => undefined);
          syncTastePrefsFromCloud(loadedSession.token, loadedTastePrefs).catch(() => undefined);
          refreshMyMeetups(loadedSession.token).catch(() => undefined);
        }
        apiServerHealth()
          .then((h) => {
            if (!mounted) return;
            setServerCapabilities({
              visionRecognize: h.capabilities?.visionRecognize ?? true,
              notePolish: h.capabilities?.notePolish ?? true,
              meetupVote: h.capabilities?.meetupVote ?? true,
              coverImage: h.capabilities?.coverImage ?? false,
              coverImageHost: h.capabilities?.coverImageHost || 'xuseny.online',
            });
            const srvVer = (h.appVersion || h.protocolVersion || '').trim();
            if (srvVer) {
              setServerVersionHint(srvVer);
            }
          })
          .catch(() => undefined);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [reloadData, triggerSync, syncTastePrefsFromCloud, refreshMyMeetups]);

  // R2: Cross-tab space switch listener via BroadcastChannel
  useEffect(() => {
    return onSpaceChange(async ({ spaceId }) => {
      abortActiveSync();
      revokeAllAuthMediaUrls();
      const session = await loadCloudSession();
      setAuthMediaContext(
        spaceId,
        session && !session.sessionLocked && getUserSpaceId(session.user.id) === spaceId
          ? session.token
          : null
      );
      setSelectedEntry(null);
      setFormOpen(false);
      setPublishEntry(null);
      setTimeReportState(null);
      setTasteProfileOpen(false);
      setPassportOpen(false);
      setMeetupCreateState({ open: false });
      setMyMeetups([]);
      setSpaceGenTick(getSessionGen());
      await reloadData(null);
    });
  }, [reloadData]);

  // Auto-sync on network recovery or returning to PWA foreground
  useEffect(() => {
    const handleOnline = () => {
      triggerSync({ silent: true }).catch(() => undefined);
    };
    const handleOffline = () => {
      if (cloudSession && !cloudSession.sessionLocked) setSyncStatus('offline');
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        cloudSession &&
        !cloudSession.sessionLocked &&
        cloudSession.token
      ) {
        triggerSync({ silent: true }).catch(() => undefined);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [cloudSession, triggerSync]);

  const handleOpenNewEntry = () => {
    setEditingEntry(null);
    setFormPrefill(null);
    setFormExpandDetails(false);
    setFormOpen(true);
  };

  const handleBackfillDate = (dateStr: string) => {
    if (isFutureDateStr(dateStr)) {
      showToast('未来日期不能生成已吃记录哦～可以先记进想吃清单');
      return;
    }
    setEditingEntry(null);
    setFormPrefill({
      eatenAt: dateStr,
      sourceKey: `date:${dateStr}`,
      sourceLabel: `补记 · ${dateStr}`,
    });
    setFormExpandDetails(false);
    setFormOpen(true);
  };

  const handleOpenTimeReport = (opts: {
    tab: TimeReportTab;
    yearMonth?: string;
    year?: number;
  }) => {
    const todayYm = getLocalTodayStr().slice(0, 7);
    const targetYm = opts.yearMonth || todayYm;
    const targetYear = opts.year || Number(targetYm.slice(0, 4));
    setTimeReportState({ tab: opts.tab, yearMonth: targetYm, year: targetYear });
  };

  const handleSaveReportPref = async (
    periodKey: string,
    patch: Partial<Omit<ReportPeriodPref, 'updatedAt'>>
  ) => {
    const next = await saveReportPeriodPref(periodKey, patch);
    setReportPrefs(next);
  };

  const handleDismissRecapMonth = async (yearMonth: string) => {
    const next = await dismissRecapMonth(yearMonth);
    setDismissedRecapMonths(next);
  };

  const handleSaveTastePrefs = async (patch: Partial<UserTastePreferences>) => {
    const next = await saveSpaceTastePrefs(patch);
    setTastePrefs(next);
    if (cloudSession && !cloudSession.sessionLocked && cloudSession.token) {
      apiSaveTastePrefs(next, cloudSession.token).catch(() => undefined);
    }
  };

  const handleCloseMeetupRoom = () => {
    setMeetupRoomState(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('meetup') || url.searchParams.has('t')) {
        url.searchParams.delete('meetup');
        url.searchParams.delete('t');
        const clean = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState(window.history.state, '', clean || '/');
      }
    } catch {
      // ignore
    }
  };

  const handleJournalDecidedMeetupShop = (shop: MeetupCandidateSnapshot) => {
    setEditingEntry(null);
    setFormPrefill({
      shopName: shop.shopName,
      noodleName: shop.recommendedNoodle,
      poiId: shop.poiId,
      shopAddress: shop.address,
      shopCity: shop.city,
      shopLat: shop.lat,
      shopLng: shop.lng,
      sourceKey: `meetup:${shop.poiId || shop.shopName}`,
      sourceLabel: `约饭打卡 · ${shop.shopName}`,
    });
    setFormExpandDetails(false);
    setFormFocusSection(undefined);
    setFormOpen(true);
  };

  const handleSaveEntry = async (entry: NoodleEntry, linkedWishId?: string) => {
    const isCreate = !editingEntry;
    const saved = await saveEntry(entry, { markDirty: true, linkWishId: linkedWishId });

    const { loadedEntries, loadedPassportPrefs } = await reloadData();

    if (selectedEntry && selectedEntry.id === saved.id) {
      setSelectedEntry(saved);
    }

    // AC24: Check newly unlocked passport stamps (never replays already-celebrated stamps!)
    const updatedPassport = computeNoodlePassport(loadedEntries);
    const newlyUnlocked = findNewlyUnlockedStampsToCelebrate(
      updatedPassport.allStamps,
      loadedPassportPrefs.celebratedStampIds
    );
    let stampCelebrationSuffix = '';
    if (newlyUnlocked.length > 0) {
      await markPassportStampsCelebrated(newlyUnlocked.map((s) => s.id));
      const titles = newlyUnlocked
        .slice(0, 2)
        .map((s) => `「${s.title}」`)
        .join('、');
      stampCelebrationSuffix =
        newlyUnlocked.length > 2
          ? ` · 🏅 解锁 ${titles} 等 ${newlyUnlocked.length} 枚护照印章`
          : ` · 🏅 解锁护照印章 ${titles}`;
    }

    if (isCreate) {
      const easterMsg = settings.enableEasterEgg
        ? EASTER_EGG_MESSAGES[Math.floor(Math.random() * EASTER_EGG_MESSAGES.length)]
        : '';
      const baseText = linkedWishId
        ? `已收进手账（已拔草心愿）${stampCelebrationSuffix || (easterMsg ? ` · ${easterMsg}` : '')}`
        : `已收进手账${stampCelebrationSuffix || (easterMsg ? ` · ${easterMsg}` : '')}`;
      showToast(baseText, {
        actions: [
          {
            label: '查看',
            primary: true,
            onClick: () => {
              setToast(null);
              setSelectedEntry(saved);
            },
          },
          {
            label: '补两句',
            onClick: () => {
              setToast(null);
              setEditingEntry(saved);
              setFormPrefill(null);
              setFormExpandDetails(true);
              setFormFocusSection('note');
              setFormOpen(true);
            },
          },
          {
            label: '做海报',
            onClick: () => {
              setToast(null);
              setPosterEntry(saved);
            },
          },
        ],
      });
    } else {
      showToast(`私人手账修改已保存${stampCelebrationSuffix}`);
    }

    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  // R5: Soft trash + Undo Toast
  const handleDeleteEntry = async (id: string) => {
    const res = await trashEntry(id);
    await reloadData();
    if (res.entry?.isSample) {
      showToast('已移除示例手账');
      return;
    }
    showToast('已移到回收站（保留 30 天）', {
      actionLabel: '撤销',
      onAction: async () => {
        setToast(null);
        await restoreEntry(id);
        await reloadData();
        showToast('已恢复到手账（仅自己可见）');
        if (cloudSession && !cloudSession.sessionLocked) {
          scheduleBackgroundSync();
        }
      },
    });
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleClearSamples = async () => {
    const sampleEntries = entries.filter((e) => e.isSample);
    const sampleWishes = wishes.filter((w) => w.isSample);
    await Promise.all([
      ...sampleEntries.map((e) => trashEntry(e.id)),
      ...sampleWishes.map((w) => trashWish(w.id)),
    ]);
    await reloadData();
    showToast('已清空示例手账，开始记录属于你的第一碗面吧！');
  };

  const handleLoadSamples = async () => {
    const seedEntries = createSeedEntries();
    await Promise.all(seedEntries.map((e) => saveEntry(e, { markDirty: false })));
    await reloadData();
    showToast('已放入 3 篇示例手账（仅用于翻看，不计入任何统计）');
  };

  const handleUseSampleAsTemplate = (sample: NoodleEntry) => {
    setEditingEntry(null);
    setFormPrefill({
      noodleName: sample.noodleName,
      category: sample.category,
    });
    setFormOpen(true);
  };

  const handleOpenWishEditor = (prefill: WishDraftPrefill) => {
    setWishEditorPrefill(prefill);
    setWishEditorOpen(true);
  };

  const handleSaveWishFromSheet = async (wish: WishItem) => {
    const isEdit = wishes.some((w) => w.id === wish.id);
    await saveWish(wish, { markDirty: true });
    await reloadData();
    showToast(
      isEdit ? '已更新想吃心愿（保留首次收藏日）' : `已把「${wish.shopName}」收进想吃清单！`
    );
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleToggleWishManual = async (item: WishItem) => {
    const updated = await toggleWishManualComplete(item.id);
    await reloadData();
    if (updated?.visited) {
      showToast('已标为手动吃过（不创建虚构手账，随时可撤销）');
    } else {
      showToast('已恢复到待拔草清单');
    }
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleUnlinkWish = async (wishId: string) => {
    await unlinkWishFromEntry(wishId);
    await reloadData();
    showToast('已撤销关联，原手账完整保留，心愿已回到待拔草');
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleRelinkWish = async (wishId: string, entry: NoodleEntry) => {
    await relinkWishToEntry(wishId, entry);
    await reloadData();
    showToast(`已关联到手账「${entry.noodleName}」`);
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleDeleteWish = async (id: string) => {
    const res = await trashWish(id);
    await reloadData();
    if (!res.wish?.isSample) {
      showToast('想吃记录已移到回收站', {
        actionLabel: '撤销',
        onAction: async () => {
          setToast(null);
          await restoreWish(id);
          await reloadData();
          showToast('已恢复到想吃清单');
          if (cloudSession && !cloudSession.sessionLocked) {
            scheduleBackgroundSync();
          }
        },
      });
    }
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleConvertWishToEntry = (item: WishItem) => {
    setEditingEntry(null);
    setFormPrefill({
      shopName: item.shopName,
      noodleName: isGenericWishDish(item.recommendedNoodle) ? '' : item.recommendedNoodle,
      note: item.memo ? `种草笔记：${item.memo}\n` : '',
      poiId: item.poiId,
      shopAddress: item.address,
      shopCity: item.city,
      shopLat: item.lat,
      shopLng: item.lng,
      fromWishId: item.id,
    });
    setFormOpen(true);
  };

  const handleRateNearbyPlace = (place: NearbyPlace) => {
    setEditingEntry(null);
    setFormPrefill({
      shopName: place.title,
      poiId: place.id,
      shopAddress: place.address,
      shopCity: place.city,
      shopLat: place.location.lat,
      shopLng: place.location.lng,
    });
    setFormOpen(true);
  };

  const handleRepeatOrder = (entry: NoodleEntry) => {
    setEditingEntry(null);
    setFormPrefill(buildRepeatOrderPrefill(entry));
    setFormOpen(true);
  };

  const handleRateShopNewBowl = (shop: ShopAggregate) => {
    setEditingEntry(null);
    setFormPrefill({
      shopName: shop.shopName,
      poiId: shop.poiId,
      shopAddress: shop.address,
      shopCity: shop.city,
      shopLat: shop.lat,
      shopLng: shop.lng,
    });
    setFormOpen(true);
  };

  const handleOpenArchiveForEntry = (entry: NoodleEntry) => {
    const key = resolveEntryShopKey(entry);
    if (key && shopIndex.byKey.has(key)) {
      setSelectedEntry(null);
      setArchiveShopKey(key);
    }
  };

  const handleMergeDishAlias = async (
    shopKey: string,
    aliasDish: string,
    targetCanonical: string
  ) => {
    await mergeShopDishAlias(shopKey, aliasDish, targetCanonical);
    await reloadData();
    showToast(`已将「${aliasDish}」合并归入「${targetCanonical}」（随时可撤销）`);
  };

  const handleUndoDishAlias = async (shopKey: string, aliasDish: string) => {
    await undoShopDishAlias(shopKey, aliasDish);
    await reloadData();
    showToast(`已撤销「${aliasDish}」的别名合并`);
  };

  const handleDismissReminder = async (shopKey: string, entryId: string) => {
    await dismissShopReminder(shopKey, entryId);
    await reloadData();
    showToast('已标记这条点单提醒「用过了」');
  };

  const handleSplitEntryFromShop = async (entryId: string) => {
    await splitEntryFromShop(entryId);
    await reloadData();
    showToast('已拆出为独立记录，可在「待补位置」重新绑定正确分店');
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleLocationBackfilled = async (msg: string) => {
    await reloadData();
    showToast(msg);
    if (cloudSession && !cloudSession.sessionLocked) {
      scheduleBackgroundSync();
    }
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  };

  // R2: Strict space isolation on login + optional idempotent guest merge wizard
  const handleAuthSuccess = async (nextSession: CloudSession, isNewUser: boolean) => {
    abortActiveSync();
    revokeAllAuthMediaUrls();

    const targetSpace = getUserSpaceId(nextSession.user.id);
    setActiveSpaceId(targetSpace, 'login', true);
    setAuthMediaContext(targetSpace, nextSession.token);
    await saveCloudSession(nextSession);
    setCloudSession(nextSession);
    setSelectedEntry(null);
    setTimeReportState(null);
    setTasteProfileOpen(false);
    setPassportOpen(false);
    setMeetupCreateState({ open: false });

    await triggerSync({ forceFull: true, silent: true });
    const latestTaste = await getSpaceTastePrefs(targetSpace);
    syncTastePrefsFromCloud(nextSession.token, latestTaste).catch(() => undefined);
    refreshMyMeetups(nextSession.token).catch(() => undefined);

    // Check if there are real guest items waiting for user's merge decision (AC05)
    const guestCandidates = await getGuestMergeCandidates(targetSpace);
    if (
      guestCandidates.entries.length > 0 ||
      guestCandidates.wishes.length > 0 ||
      guestCandidates.hasDraft
    ) {
      setCloudModalOpen(false);
      setGuestMergeState({
        targetSpaceId: targetSpace,
        accountLabel: nextSession.user.nickname || nextSession.user.username,
        entries: guestCandidates.entries,
        wishes: guestCandidates.wishes,
        hasDraft: guestCandidates.hasDraft,
      });
    } else {
      showToast(
        isNewUser
          ? `欢迎 ${nextSession.user.nickname}！你的专属云端手账空间已就绪`
          : `欢迎回来 ${nextSession.user.nickname}，云端手账已安全同步`
      );
    }
  };

  // R2: Strict space isolation on logout (retain-locked vs wipe-confirmed)
  const handleLogout = async (clearLocalData: boolean) => {
    abortActiveSync();
    revokeAllAuthMediaUrls();

    const prevSpace = getActiveSpaceId();
    await saveCloudSession(null);
    if (clearLocalData && prevSpace.includes('::user:')) {
      await clearSpaceData(prevSpace);
    }

    const guestSpace = getGuestSpaceId();
    setActiveSpaceId(guestSpace, 'logout', true);
    setAuthMediaContext(guestSpace, null);
    setCloudSession(null);
    setSelectedEntry(null);
    setPublishEntry(null);
    setTimeReportState(null);
    setTasteProfileOpen(false);
    setPassportOpen(false);
    setMeetupCreateState({ open: false });
    setMyMeetups([]);
    setLastSyncError(null);
    await reloadData(null);

    showToast(
      clearLocalData
        ? '已退出登录并清空该账号在本机的缓存'
        : '已退出并锁定本机副本，现已切回游客空间'
    );
  };

  const showInstallGuide =
    ready && shouldShowIosInstallPrompt() && !settings.dismissedIosInstall;

  const activeContributionFor = (entryId?: string): PublicContribution | null => {
    if (!entryId) return null;
    return contributions.find((c) => c.entryId === entryId && !c.revokedAt) ?? null;
  };

  return (
    <div className="app-shell">
      <div className="paper-grain" aria-hidden="true" />

      <EasterEggToast
        message={toast?.message ?? null}
        actionLabel={toast?.actionLabel}
        onAction={toast?.onAction}
        actions={toast?.actions}
        onClose={() => setToast(null)}
      />

      {showInstallGuide && (
        <IosInstallBanner
          onDismiss={() => handleUpdateSettings({ dismissedIosInstall: true })}
        />
      )}

      {!ready ? (
        <div className="min-h-[80dvh] flex items-center justify-center text-sm text-[#8C7C72]">
          正在翻开你的吃面手账…
        </div>
      ) : activeTab === 'journal' ? (
        <JournalHome
          entries={entries}
          cloudSession={cloudSession}
          syncStatus={syncStatus}
          pendingCount={pendingCount}
          conflictCount={conflicts.length}
          pendingRecapMonth={pendingRecapMonth}
          onSelectEntry={(entry) => setSelectedEntry(entry)}
          onOpenNewEntry={handleOpenNewEntry}
          onBackfillDate={handleBackfillDate}
          onOpenTimeReport={handleOpenTimeReport}
          onDismissRecapMonth={handleDismissRecapMonth}
          onOpenCloudModal={() => {
            if (conflicts.length > 0) setConflictModalOpen(true);
            else setCloudModalOpen(true);
          }}
          onOpenAiAssistant={() => setAiSheetOpen(true)}
          onClearSamples={handleClearSamples}
          onLoadSamples={handleLoadSamples}
          onUseSampleTemplate={handleUseSampleAsTemplate}
        />
      ) : activeTab === 'nearby' ? (
        <Suspense
          fallback={
            <div className="min-h-[75dvh] flex items-center justify-center text-xs text-[#8C7C72]">
              正在展开附近找面雷达…
            </div>
          }
        >
          <NearbyPage
            token={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            localEntries={entries}
            wishes={wishes}
            shopPrefs={shopPrefs}
            allShops={shopIndex.allShops}
            onRatePlace={handleRateNearbyPlace}
            onOpenWishEditor={handleOpenWishEditor}
            onOpenShopArchive={(key) => setArchiveShopKey(key)}
            onRepeatOrder={handleRepeatOrder}
            onRateShopNewBowl={handleRateShopNewBowl}
            onConvertWishToEntry={handleConvertWishToEntry}
            onLocationBackfilled={handleLocationBackfilled}
            onSelectLocalEntry={(entry) => setSelectedEntry(entry)}
            onOpenAiAssistant={(loc) => {
              if (loc) setAiInitialLocation(loc);
              setAiSheetOpen(true);
            }}
            meetupEnabled={serverCapabilities.meetupVote}
            onOpenMeetupCreate={(nearbyList) =>
              setMeetupCreateState({ open: true, nearbyPlaces: nearbyList })
            }
            onShowToast={(m) => showToast(m)}
          />
        </Suspense>
      ) : (
        <Suspense
          fallback={
            <div className="min-h-[75dvh] flex items-center justify-center text-xs text-[#8C7C72]">
              正在翻开我的面食小馆…
            </div>
          }
        >
          <PavilionPage
            section={activeTab === 'lists' ? 'lists' : 'profile'}
            entries={entries}
            wishes={wishes}
            allShops={shopIndex.allShops}
            userLocation={
              aiInitialLocation ??
              loadCachedNearbyState<NearbyPlace, ResolvedLocation>()?.location ??
              null
            }
            settings={settings}
            cloudSession={cloudSession}
            syncStatus={syncStatus}
            pendingCount={pendingCount}
            conflictCount={conflicts.length}
            trashCount={trashCount}
            publishedCount={contributions.filter((c) => !c.revokedAt && !c.pendingRevoke).length}
            serverAppVersion={serverVersionHint}
            hasNewerAppVersion={Boolean(
              serverVersionHint && compareSemver(CLIENT_APP_VERSION, serverVersionHint) < 0
            )}
            tastePrefs={tastePrefs}
            meetupEnabled={serverCapabilities.meetupVote}
            myMeetups={myMeetups}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onOpenNewEntry={handleOpenNewEntry}
            onOpenTimeReport={handleOpenTimeReport}
            onOpenTasteProfile={() => setTasteProfileOpen(true)}
            onOpenPassport={() => setPassportOpen(true)}
            onOpenMeetupCreate={() => setMeetupCreateState({ open: true })}
            onOpenMeetupRoom={(eventId, shareToken) =>
              setMeetupRoomState({ eventId, shareToken })
            }
            onOpenWishEditor={handleOpenWishEditor}
            onToggleWishManual={handleToggleWishManual}
            onUnlinkWish={handleUnlinkWish}
            onRelinkWish={handleRelinkWish}
            onDeleteWish={handleDeleteWish}
            onConvertWishToEntry={handleConvertWishToEntry}
            onOpenShopArchive={(key) => setArchiveShopKey(key)}
            onUpdateSettings={handleUpdateSettings}
            onOpenCloudModal={() => setCloudModalOpen(true)}
            onOpenPrivacyModal={() => setPrivacyModalOpen(true)}
            onOpenTrashModal={() => setTrashModalOpen(true)}
            onOpenBackupModal={() => setBackupModalOpen(true)}
            onOpenConflictModal={() => setConflictModalOpen(true)}
            onManualSync={() => triggerSync({ forceFull: true })}
            onShowToast={(m) => showToast(m)}
          />
        </Suspense>
      )}

      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenNewEntry={handleOpenNewEntry}
      />

      <Suspense fallback={null}>
        {timeReportState && (
          <TimeReportModal
            open={Boolean(timeReportState)}
            initialTab={timeReportState.tab}
            initialYearMonth={timeReportState.yearMonth}
            initialYear={timeReportState.year}
            entries={entries}
            wishes={wishes}
            reportPrefs={reportPrefs}
            onSavePref={handleSaveReportPref}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onOpenShopArchive={(key) => setArchiveShopKey(key)}
            onBackfillDate={handleBackfillDate}
            onClose={() => setTimeReportState(null)}
            onShowToast={(m) => showToast(m)}
          />
        )}

        {tasteProfileOpen && (
          <TasteProfileModal
            open={tasteProfileOpen}
            entries={entries}
            allShops={shopIndex.allShops}
            prefs={tastePrefs}
            onSavePrefs={handleSaveTastePrefs}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onClose={() => setTasteProfileOpen(false)}
            onShowToast={(m) => showToast(m)}
          />
        )}

        {passportOpen && (
          <NoodlePassportModal
            open={passportOpen}
            entries={entries}
            onClose={() => setPassportOpen(false)}
            onOpenEntry={(entry) => setSelectedEntry(entry)}
            onEditEntryForSupplement={(entry, focusSection) => {
              setEditingEntry(entry);
              setFormPrefill(null);
              setFormExpandDetails(true);
              setFormFocusSection(focusSection);
              setFormOpen(true);
            }}
            onShowToast={(m) => showToast(m)}
          />
        )}

        {meetupRoomState && (
          <MeetupRoomModal
            open={Boolean(meetupRoomState)}
            eventId={meetupRoomState.eventId}
            shareToken={meetupRoomState.shareToken}
            authToken={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            onClose={handleCloseMeetupRoom}
            onJournalDecidedShop={handleJournalDecidedMeetupShop}
            onShowToast={(m) => showToast(m)}
            onEventChanged={() => {
              if (cloudSession && !cloudSession.sessionLocked && cloudSession.token) {
                refreshMyMeetups(cloudSession.token).catch(() => undefined);
              }
            }}
          />
        )}

        {formOpen && (
          <EntryFormSheet
            open={formOpen}
            editingEntry={editingEntry}
            isPublished={Boolean(
              editingEntry &&
                activeContributionFor(editingEntry.id) &&
                !activeContributionFor(editingEntry.id)?.pendingRevoke
            )}
            prefill={formPrefill}
            allEntries={entries}
            allShops={shopIndex.allShops}
            wishes={wishes}
            shopPrefs={shopPrefs}
            token={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            visionEnabled={serverCapabilities.visionRecognize}
            notePolishEnabled={serverCapabilities.notePolish}
            coverImageEnabled={serverCapabilities.coverImage}
            coverImageHost={serverCapabilities.coverImageHost}
            sessionGen={spaceGenTick}
            initialExpandDetails={formExpandDetails}
            initialFocusSection={formFocusSection}
            onDismissReminder={handleDismissReminder}
            onClose={() => {
              setFormOpen(false);
              setFormExpandDetails(false);
              setFormFocusSection(undefined);
            }}
            onSave={handleSaveEntry}
          />
        )}

        {selectedEntry && (
          <EntryDetailView
            entry={selectedEntry}
            contribution={activeContributionFor(selectedEntry.id)}
            shopVisitCount={(() => {
              const key = resolveEntryShopKey(selectedEntry);
              return key ? (shopIndex.byKey.get(key)?.totalBowls ?? 0) : 0;
            })()}
            onClose={() => setSelectedEntry(null)}
            onEdit={(entry) => {
              setEditingEntry(entry);
              setFormPrefill(null);
              setFormOpen(true);
            }}
            onDelete={handleDeleteEntry}
            onOpenPoster={(entry) => setPosterEntry(entry)}
            onOpenPublish={(entry) => setPublishEntry(entry)}
            onUseAsTemplate={handleUseSampleAsTemplate}
            onOpenShopArchive={handleOpenArchiveForEntry}
          />
        )}

        {wishEditorOpen && (
          <WishFormSheet
            open={wishEditorOpen}
            prefill={wishEditorPrefill}
            existingWishes={wishes}
            onClose={() => {
              setWishEditorOpen(false);
              setWishEditorPrefill(null);
            }}
            onSaveWish={handleSaveWishFromSheet}
            onJumpToExistingWish={() => {
              setActiveTab('lists');
            }}
          />
        )}

        {activeArchiveShop && (
          <ShopArchiveSheet
            shop={activeArchiveShop}
            onClose={() => setArchiveShopKey(null)}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onRepeatOrder={handleRepeatOrder}
            onRateShopNewBowl={handleRateShopNewBowl}
            onConvertWishToEntry={handleConvertWishToEntry}
            onMergeDishAlias={handleMergeDishAlias}
            onUndoDishAlias={handleUndoDishAlias}
            onDismissReminder={handleDismissReminder}
            onSplitEntry={handleSplitEntryFromShop}
          />
        )}

        {publishEntry && (
          <PublishReviewSheet
            entry={publishEntry}
            existingContribution={activeContributionFor(publishEntry.id)}
            cloudSession={cloudSession}
            onClose={() => setPublishEntry(null)}
            onOpenCloudAuth={() => setCloudModalOpen(true)}
            onSyncNeeded={() => triggerSync({ silent: true })}
            onPublished={async () => {
              await reloadData();
              showToast('已公开发布给附近面友参考');
            }}
            onRevoked={async (_entryId, offlineQueued) => {
              await reloadData();
              showToast(
                offlineQueued
                  ? '已加入撤回队列，联网后将优先从云端撤回'
                  : '已撤回公开发布，私人手账完整保留'
              );
            }}
          />
        )}

        {privacyModalOpen && (
          <PrivacyReviewsModal
            cloudSession={cloudSession}
            onClose={() => setPrivacyModalOpen(false)}
            onOpenCloudAuth={() => setCloudModalOpen(true)}
            onSelectEntry={(id) => {
              const found = entries.find((e) => e.id === id);
              if (found) setSelectedEntry(found);
            }}
            onChanged={() => {
              reloadData().catch(() => undefined);
            }}
          />
        )}

        {trashModalOpen && (
          <TrashModal
            onClose={() => setTrashModalOpen(false)}
            onChanged={async (msg) => {
              await reloadData();
              if (msg) showToast(msg);
              if (cloudSession && !cloudSession.sessionLocked) {
                scheduleBackgroundSync();
              }
            }}
          />
        )}

        {backupModalOpen && (
          <BackupModal
            cloudSession={cloudSession}
            lastBackupAt={settings.lastBackupAt}
            onClose={() => setBackupModalOpen(false)}
            onImported={async (msg, shouldSync) => {
              const { loadedEntries, loadedPassportPrefs } = await reloadData();
              const impPassport = computeNoodlePassport(loadedEntries);
              const newlyUnlocked = findNewlyUnlockedStampsToCelebrate(
                impPassport.allStamps,
                loadedPassportPrefs.celebratedStampIds
              );
              if (newlyUnlocked.length > 0) {
                await markPassportStampsCelebrated(
                  newlyUnlocked.map((s) => s.id)
                );
                showToast(`${msg} · 🏅 同步解锁 ${newlyUnlocked.length} 枚吃面护照印章`);
              } else {
                showToast(msg);
              }
              if (shouldSync) scheduleBackgroundSync();
            }}
            onBackupDone={(ts) => {
              setSettings((prev) => ({ ...prev, lastBackupAt: ts }));
            }}
          />
        )}

        {conflictModalOpen && (
          <SyncConflictModal
            conflicts={conflicts}
            onClose={() => setConflictModalOpen(false)}
            onResolved={async () => {
              await reloadData();
              if (cloudSession && !cloudSession.sessionLocked) {
                scheduleBackgroundSync();
              }
            }}
          />
        )}

        {guestMergeState && (
          <GuestMergeModal
            targetSpaceId={guestMergeState.targetSpaceId}
            accountLabel={guestMergeState.accountLabel}
            guestEntries={guestMergeState.entries}
            guestWishes={guestMergeState.wishes}
            hasGuestDraft={guestMergeState.hasDraft}
            onClose={() => setGuestMergeState(null)}
            onMerged={async ({ mergedEntries, mergedWishes }) => {
              await reloadData();
              showToast(
                `已合并 ${mergedEntries} 碗游客记录与 ${mergedWishes} 条想吃到当前账号，正在上云…`
              );
              scheduleBackgroundSync();
            }}
          />
        )}

        {posterEntry && (
          <PosterStudioModal
            entry={posterEntry}
            onClose={() => setPosterEntry(null)}
          />
        )}

        {cloudModalOpen && (
          <CloudAccountModal
            open={cloudModalOpen}
            session={cloudSession}
            syncStatus={syncStatus}
            pendingCount={pendingCount}
            pendingRevokeCount={pendingRevokeCount}
            conflictCount={conflicts.length}
            lastError={lastSyncError}
            onClose={() => setCloudModalOpen(false)}
            onAuthSuccess={handleAuthSuccess}
            onManualSync={() => triggerSync({ forceFull: true })}
            onOpenConflicts={() => setConflictModalOpen(true)}
            onLogout={handleLogout}
          />
        )}

        {meetupCreateState.open && (
          <MeetupCreateSheet
            open={meetupCreateState.open}
            authToken={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            entries={entries}
            wishes={wishes}
            nearbyPlaces={meetupCreateState.nearbyPlaces}
            onClose={() => setMeetupCreateState({ open: false })}
            onRequestLogin={() => {
              setMeetupCreateState({ open: false });
              setCloudModalOpen(true);
            }}
            onCreated={(ev) => {
              if (cloudSession && !cloudSession.sessionLocked && cloudSession.token) {
                refreshMyMeetups(cloudSession.token).catch(() => undefined);
              }
              setMeetupRoomState({ eventId: ev.id, shareToken: ev.shareToken });
            }}
            onShowToast={(m) => showToast(m)}
          />
        )}

        {aiSheetOpen && (
          <AiNoodleSheet
            open={aiSheetOpen}
            token={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            initialLocation={aiInitialLocation}
            entries={entries}
            wishes={wishes}
            tastePrefs={tastePrefs}
            onSaveTastePrefs={handleSaveTastePrefs}
            onOpenTasteProfile={() => {
              setAiSheetOpen(false);
              setTasteProfileOpen(true);
            }}
            onClose={() => setAiSheetOpen(false)}
            onSelectPlace={(place) => setAiDetailPlace(place)}
            onRatePlace={handleRateNearbyPlace}
            onOpenWishEditor={handleOpenWishEditor}
            onShowToast={(m) => showToast(m)}
          />
        )}

        {aiDetailPlace && (
          <PlaceDetailSheet
            place={aiDetailPlace}
            userLocation={
              aiInitialLocation ??
              loadCachedNearbyState<NearbyPlace, ResolvedLocation>()?.location ??
              null
            }
            token={cloudSession && !cloudSession.sessionLocked ? cloudSession.token : undefined}
            localEntries={entries}
            wishes={wishes}
            shopAggregate={
              shopIndex.allShops.find(
                (s) =>
                  (s.poiId && s.poiId === aiDetailPlace.id) ||
                  s.shopName.trim() === aiDetailPlace.title.trim()
              ) ?? null
            }
            onClose={() => setAiDetailPlace(null)}
            onRatePlace={(place) => {
              setAiDetailPlace(null);
              setAiSheetOpen(false);
              handleRateNearbyPlace(place);
            }}
            onOpenWishEditor={handleOpenWishEditor}
            onOpenShopArchive={(key) => {
              setAiDetailPlace(null);
              setAiSheetOpen(false);
              setArchiveShopKey(key);
            }}
            onSelectLocalEntry={(entry) => {
              setAiDetailPlace(null);
              setAiSheetOpen(false);
              setSelectedEntry(entry);
            }}
            onShowToast={(m) => showToast(m)}
          />
        )}
      </Suspense>
    </div>
  );
};

export default App;
