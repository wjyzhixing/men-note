import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  EASTER_EGG_MESSAGES,
  type AppSettings,
  type CloudSession,
  type NearbyPlace,
  type NoodleEntry,
  type ResolvedLocation,
  type SyncStatus,
  type WishItem,
} from './types/noodle';
import {
  clearAllLocalUserData,
  countPendingSyncItems,
  DEFAULT_SETTINGS,
  deleteEntry,
  deleteWish,
  getAllEntries,
  getAllWishes,
  getMetaFlag,
  getSettings,
  loadCloudSession,
  requestPersistentStorage,
  saveCloudSession,
  saveEntry,
  saveWish,
  setMetaFlag,
  updateSettings,
} from './db/database';
import { createSeedEntries, createSeedWishes } from './db/seedData';
import { runCloudSync } from './services/sync';
import { shouldShowIosInstallPrompt } from './utils/ios';
import { loadCachedNearbyState } from './utils/location';
import { BottomNav, type ActiveTab } from './components/BottomNav';
import { IosInstallBanner } from './components/IosInstallBanner';
import { EasterEggToast } from './components/EasterEggToast';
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

function createWishId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wish-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('journal');
  const [entries, setEntries] = useState<NoodleEntry[]>([]);
  const [wishes, setWishes] = useState<WishItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  // Cloud Sync State
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local-only');
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);

  // Overlays
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<NoodleEntry | null>(null);
  const [formPrefill, setFormPrefill] = useState<EntryFormPrefill | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<NoodleEntry | null>(null);
  const [posterEntry, setPosterEntry] = useState<NoodleEntry | null>(null);
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [aiInitialLocation, setAiInitialLocation] = useState<ResolvedLocation | null>(null);
  const [aiDetailPlace, setAiDetailPlace] = useState<NearbyPlace | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const syncTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const reloadData = useCallback(async () => {
    const [loadedEntries, loadedWishes, loadedSettings, loadedSession, pending] =
      await Promise.all([
        getAllEntries(),
        getAllWishes(),
        getSettings(),
        loadCloudSession(),
        countPendingSyncItems(),
      ]);
    setEntries(loadedEntries);
    setWishes(loadedWishes);
    setSettings(loadedSettings);
    setCloudSession(loadedSession);
    setPendingCount(pending);
    if (!loadedSession) {
      setSyncStatus('local-only');
    }
    return { loadedEntries, loadedSession };
  }, []);

  const triggerSync = useCallback(
    async (opts?: { forceFull?: boolean; silent?: boolean }) => {
      const currentSession = await loadCloudSession();
      if (!currentSession) {
        setSyncStatus('local-only');
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
        return;
      }

      setSyncStatus('syncing');
      setLastSyncError(null);
      const result = await runCloudSync({ forceFull: opts?.forceFull });

      const { loadedEntries } = await reloadData();

      // Keep currently opened detail entry fresh after sync
      setSelectedEntry((prev) =>
        prev ? loadedEntries.find((e) => e.id === prev.id) ?? null : null
      );

      if (result.outcome === 'synced') {
        setSyncStatus('synced');
        if (!opts?.silent) {
          showToast('云端手账已双向同步完成 ✨');
        }
      } else if (result.outcome === 'offline') {
        setSyncStatus('offline');
      } else if (result.outcome === 'auth-expired') {
        setSyncStatus('local-only');
        setLastSyncError(result.errorMessage ?? '登录已失效');
        showToast('云端登录已失效，请重新登录');
      } else if (result.outcome === 'error') {
        setSyncStatus('error');
        setLastSyncError(result.errorMessage ?? '同步失败');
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

  // Initial load & startup sync
  useEffect(() => {
    let mounted = true;
    (async () => {
      requestPersistentStorage().catch(() => undefined);
      const alreadyInitialized = await getMetaFlag('initialized');
      const existing = await getAllEntries();
      const existingSession = await loadCloudSession();

      if (!alreadyInitialized && existing.length === 0 && !existingSession) {
        const seedEntries = createSeedEntries();
        const seedWishes = createSeedWishes();
        await Promise.all([
          ...seedEntries.map((e) => saveEntry(e, false)),
          ...seedWishes.map((w) => saveWish(w, false)),
          setMetaFlag('initialized', true),
        ]);
      }

      if (mounted) {
        const { loadedSession } = await reloadData();
        setReady(true);
        if (loadedSession) {
          triggerSync({ silent: true }).catch(() => undefined);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [reloadData, triggerSync]);

  // Auto-sync on network recovery or returning to PWA foreground
  useEffect(() => {
    const handleOnline = () => {
      triggerSync({ silent: true }).catch(() => undefined);
    };
    const handleOffline = () => {
      if (cloudSession) setSyncStatus('offline');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && cloudSession) {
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
    setFormOpen(true);
  };

  const handleSaveEntry = async (entry: NoodleEntry, fromWishId?: string) => {
    const isCreate = !editingEntry;
    await saveEntry(entry, true);

    if (fromWishId) {
      const targetWish = wishes.find((w) => w.id === fromWishId);
      if (targetWish) {
        await saveWish(
          {
            ...targetWish,
            visited: true,
            linkedEntryId: entry.id,
            updatedAt: Date.now(),
          },
          true
        );
      }
    }

    await reloadData();

    if (selectedEntry && selectedEntry.id === entry.id) {
      setSelectedEntry(entry);
    }

    if (isCreate && settings.enableEasterEgg) {
      const msg =
        EASTER_EGG_MESSAGES[Math.floor(Math.random() * EASTER_EGG_MESSAGES.length)];
      showToast(msg);
    } else if (!isCreate) {
      showToast('手账修改已保存');
    }

    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleDeleteEntry = async (id: string) => {
    await deleteEntry(id, Boolean(cloudSession));
    await reloadData();
    showToast('已删除这碗面的手账记录');
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleClearSamples = async () => {
    const sampleEntries = entries.filter((e) => e.isSample);
    const sampleWishes = wishes.filter((w) => w.isSample);
    await Promise.all([
      ...sampleEntries.map((e) => deleteEntry(e.id, false)),
      ...sampleWishes.map((w) => deleteWish(w.id, false)),
    ]);
    await reloadData();
    showToast('已清空示例手账，开始记录属于你的第一碗面吧！');
  };

  const handleLoadSamples = async () => {
    const seedEntries = createSeedEntries();
    await Promise.all(seedEntries.map((e) => saveEntry(e, false)));
    await reloadData();
    showToast('已放入 3 篇《花束》风示例手账');
  };

  const handleAddWish = async (
    item: Omit<WishItem, 'id' | 'visited' | 'createdAt' | 'updatedAt'>
  ) => {
    const now = Date.now();
    await saveWish(
      {
        ...item,
        id: createWishId(),
        visited: false,
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    await reloadData();
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleToggleWish = async (item: WishItem) => {
    await saveWish(
      {
        ...item,
        visited: !item.visited,
        updatedAt: Date.now(),
      },
      true
    );
    await reloadData();
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleDeleteWish = async (id: string) => {
    await deleteWish(id, Boolean(cloudSession));
    await reloadData();
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleConvertWishToEntry = (item: WishItem) => {
    setEditingEntry(null);
    setFormPrefill({
      shopName: item.shopName,
      noodleName: item.recommendedNoodle,
      note: item.memo ? `种草笔记：${item.memo}\n` : '',
      poiId: item.poiId,
      shopAddress: item.address,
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
      shopLat: place.location.lat,
      shopLng: place.location.lng,
    });
    setFormOpen(true);
  };

  const handleAddWishFromPlace = async (place: NearbyPlace) => {
    const now = Date.now();
    await saveWish(
      {
        id: createWishId(),
        shopName: place.title,
        recommendedNoodle: '到店尝尝招牌面',
        area: place.district || place.city,
        source: '附近找面发现',
        poiId: place.id,
        address: place.address,
        tel: place.tel,
        lat: place.location.lat,
        lng: place.location.lng,
        visited: false,
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    await reloadData();
    showToast(`已把「${place.title}」收进想吃清单！`);
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  };

  const handleImportBackup = async (data: { entries: NoodleEntry[]; wishes: WishItem[] }) => {
    const now = Date.now();
    await Promise.all([
      ...data.entries.map((e) =>
        saveEntry({ ...e, updatedAt: e.updatedAt || now, isSample: false }, true)
      ),
      ...data.wishes.map((w) =>
        saveWish({ ...w, updatedAt: w.updatedAt || w.createdAt || now, isSample: false }, true)
      ),
    ]);
    await reloadData();
    if (cloudSession) {
      scheduleBackgroundSync();
    }
  };

  const handleAuthSuccess = async (nextSession: CloudSession, isNewUser: boolean) => {
    await saveCloudSession(nextSession);
    setCloudSession(nextSession);
    await triggerSync({ forceFull: true, silent: true });
    showToast(
      isNewUser
        ? `欢迎 ${nextSession.user.nickname}！你的吃面手账已开启云端同步`
        : `欢迎回来 ${nextSession.user.nickname}，云端手账已同步到这台设备`
    );
  };

  const handleLogout = async (clearLocalData: boolean) => {
    await saveCloudSession(null);
    if (clearLocalData) {
      await clearAllLocalUserData();
    }
    setCloudSession(null);
    setSyncStatus('local-only');
    setLastSyncError(null);
    await reloadData();
    showToast(clearLocalData ? '已退出登录并清空本机副本' : '已退出云端账号，本机手账已保留');
  };

  const showInstallGuide =
    ready && shouldShowIosInstallPrompt() && !settings.dismissedIosInstall;

  return (
    <div className="app-shell">
      <div className="paper-grain" aria-hidden="true" />

      <EasterEggToast message={toastMsg} onClose={() => setToastMsg(null)} />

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
          onSelectEntry={(entry) => setSelectedEntry(entry)}
          onOpenNewEntry={handleOpenNewEntry}
          onOpenCloudModal={() => setCloudModalOpen(true)}
          onOpenAiAssistant={() => {
            setAiSheetOpen(true);
          }}
          onClearSamples={handleClearSamples}
          onLoadSamples={handleLoadSamples}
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
            token={cloudSession?.token}
            localEntries={entries}
            wishes={wishes}
            onRatePlace={handleRateNearbyPlace}
            onAddWishFromPlace={handleAddWishFromPlace}
            onSelectLocalEntry={(entry) => setSelectedEntry(entry)}
            onOpenAiAssistant={(loc) => {
              if (loc) setAiInitialLocation(loc);
              setAiSheetOpen(true);
            }}
            onShowToast={showToast}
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
            settings={settings}
            cloudSession={cloudSession}
            syncStatus={syncStatus}
            pendingCount={pendingCount}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onAddWish={handleAddWish}
            onToggleWish={handleToggleWish}
            onDeleteWish={handleDeleteWish}
            onConvertWishToEntry={handleConvertWishToEntry}
            onUpdateSettings={handleUpdateSettings}
            onImportBackup={handleImportBackup}
            onOpenCloudModal={() => setCloudModalOpen(true)}
            onManualSync={() => triggerSync({ forceFull: true })}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenNewEntry={handleOpenNewEntry}
      />

      <Suspense fallback={null}>
        {formOpen && (
          <EntryFormSheet
            open={formOpen}
            editingEntry={editingEntry}
            prefill={formPrefill}
            onClose={() => setFormOpen(false)}
            onSave={handleSaveEntry}
          />
        )}

        {selectedEntry && (
          <EntryDetailView
            entry={selectedEntry}
            onClose={() => setSelectedEntry(null)}
            onEdit={(entry) => {
              setEditingEntry(entry);
              setFormPrefill(null);
              setFormOpen(true);
            }}
            onDelete={handleDeleteEntry}
            onOpenPoster={(entry) => setPosterEntry(entry)}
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
            lastError={lastSyncError}
            onClose={() => setCloudModalOpen(false)}
            onAuthSuccess={handleAuthSuccess}
            onManualSync={() => triggerSync({ forceFull: true })}
            onLogout={handleLogout}
          />
        )}

        {aiSheetOpen && (
          <AiNoodleSheet
            open={aiSheetOpen}
            token={cloudSession?.token}
            initialLocation={aiInitialLocation}
            entries={entries}
            wishes={wishes}
            onClose={() => setAiSheetOpen(false)}
            onSelectPlace={(place) => setAiDetailPlace(place)}
            onRatePlace={handleRateNearbyPlace}
            onAddWishFromPlace={handleAddWishFromPlace}
            onShowToast={showToast}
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
            token={cloudSession?.token}
            localEntries={entries}
            wishes={wishes}
            onClose={() => setAiDetailPlace(null)}
            onRatePlace={(place) => {
              setAiDetailPlace(null);
              setAiSheetOpen(false);
              handleRateNearbyPlace(place);
            }}
            onAddWishFromPlace={handleAddWishFromPlace}
            onSelectLocalEntry={(entry) => {
              setAiDetailPlace(null);
              setAiSheetOpen(false);
              setSelectedEntry(entry);
            }}
            onShowToast={showToast}
          />
        )}
      </Suspense>
    </div>
  );
};

export default App;
