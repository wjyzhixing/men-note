import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Crop,
  Loader2,
  Maximize2,
  Minimize2,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiError, apiGenerateCoverImage } from '../services/api';
import { isProtectedUploadUrl, resolveAuthorizedMediaUrl } from '../utils/authMedia';
import {
  optimizeCoverArtForStorage,
  prepareSanitizedVisionCopy,
  type NormalizedCropRect,
  type SanitizedVisionCopy,
} from '../utils/image';
import { AuthImage } from './AuthImage';
import { BowlScoreIcon, RubberStamp } from './icons/NoodleIcons';
import type { StampId } from '../types/noodle';

const COVER_CONSENT_KEY = 'men-note:cover-art-consent:v1';

interface StoredCoverConsent {
  serviceHost: string;
  acceptedAt: number;
}

function readCoverConsent(serviceHost: string): boolean {
  try {
    const raw = window.localStorage.getItem(COVER_CONSENT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as StoredCoverConsent;
    return Boolean(parsed?.serviceHost && parsed.serviceHost === serviceHost);
  } catch {
    return false;
  }
}

function writeCoverConsent(serviceHost: string): void {
  try {
    const payload: StoredCoverConsent = {
      serviceHost,
      acceptedAt: Date.now(),
    };
    window.localStorage.setItem(COVER_CONSENT_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

type CropPresetId = 'full' | 'center' | 'top' | 'bottom';

const CROP_PRESETS: Array<{
  id: CropPresetId;
  label: string;
  rect: NormalizedCropRect | null;
}> = [
  { id: 'full', label: '整张图', rect: null },
  {
    id: 'center',
    label: '聚焦中心面碗',
    rect: { x: 0.14, y: 0.14, width: 0.72, height: 0.72 },
  },
  {
    id: 'top',
    label: '上半碗',
    rect: { x: 0.08, y: 0.04, width: 0.84, height: 0.54 },
  },
  {
    id: 'bottom',
    label: '下半碗',
    rect: { x: 0.08, y: 0.42, width: 0.84, height: 0.54 },
  },
];

interface CoverArtSheetProps {
  open: boolean;
  photos: string[];
  initialIndex?: number;
  token?: string;
  coverImageEnabled: boolean;
  serviceHost?: string;
  existingCoverArt?: string;
  existingCoverSource?: string;
  existingCoverMode?: 'photo' | 'illustration';
  previewScore?: number | null;
  previewStamp?: StampId;
  sessionGen: number;
  onClose: () => void;
  onAdoptCover: (payload: { coverArt: string; coverArtSource: string }) => void;
  onRestorePhotoCover: () => void;
}

type SheetStage = 'select' | 'loading' | 'result' | 'error';
type CompareTab = 'side' | 'illustration' | 'photo';

export const CoverArtSheet: React.FC<CoverArtSheetProps> = ({
  open,
  photos,
  initialIndex = 0,
  token,
  coverImageEnabled,
  serviceHost = 'xuseny.online',
  existingCoverArt,
  existingCoverSource,
  existingCoverMode = 'photo',
  previewScore,
  previewStamp,
  sessionGen,
  onClose,
  onAdoptCover,
  onRestorePhotoCover,
}) => {
  const normalizedHost = (serviceHost || 'xuseny.online').trim() || 'xuseny.online';

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cropPreset, setCropPreset] = useState<CropPresetId>('full');
  const [sanitized, setSanitized] = useState<SanitizedVisionCopy | null>(null);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [consented, setConsented] = useState(() => readCoverConsent(normalizedHost));
  const [stage, setStage] = useState<SheetStage>('select');
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [generatedArt, setGeneratedArt] = useState<string | null>(null);
  const [generatedSource, setGeneratedSource] = useState<string | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<{
    host: string;
    durationMs: number;
    width: number;
    height: number;
  } | null>(null);
  const [compareTab, setCompareTab] = useState<CompareTab>('side');
  const [confirmRedraw, setConfirmRedraw] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Strict stale-response / cancellation guards
  const abortRef = useRef<AbortController | null>(null);
  const activeReqIdRef = useRef<string | null>(null);
  const activePhotoSrcRef = useRef<string | null>(null);
  const activeSessionGenRef = useRef<number>(sessionGen);

  const cancelInFlight = () => {
    activeReqIdRef.current = null;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Re-check consent whenever host changes
  useEffect(() => {
    setConsented(readCoverConsent(normalizedHost));
  }, [normalizedHost, open]);

  // Account/space switch immediately aborts & discards any in-flight or stale illustration
  useEffect(() => {
    if (activeSessionGenRef.current !== sessionGen) {
      activeSessionGenRef.current = sessionGen;
      cancelInFlight();
      setGeneratedArt(null);
      setGeneratedSource(null);
      setGeneratedMeta(null);
      setStage('select');
      setMinimized(false);
      setConfirmRedraw(false);
    }
  }, [sessionGen]);

  // Reset when sheet freshly opens
  useEffect(() => {
    if (!open) {
      cancelInFlight();
      setMinimized(false);
      setConfirmRedraw(false);
      return;
    }
    const sourceIdx =
      existingCoverSource && photos.indexOf(existingCoverSource) >= 0
        ? photos.indexOf(existingCoverSource)
        : initialIndex;
    const safeIdx = Math.min(Math.max(0, sourceIdx), Math.max(0, photos.length - 1));
    setSelectedIndex(safeIdx);
    setCropPreset('full');
    setCompareTab('side');
    setConfirmRedraw(false);
    setMinimized(false);
    setErrorMsg(null);
    setErrorCode(undefined);

    if (existingCoverArt) {
      setGeneratedArt(existingCoverArt);
      setGeneratedSource(existingCoverSource ?? photos[safeIdx] ?? null);
      setGeneratedMeta(null);
      setStage('result');
    } else {
      setGeneratedArt(null);
      setGeneratedSource(null);
      setGeneratedMeta(null);
      setStage('select');
    }
  }, [open, initialIndex, existingCoverArt, existingCoverSource]);

  // If the selected source photo was removed or replaced, cancel & discard in-flight work
  useEffect(() => {
    if (!open) return;
    if (photos.length === 0) {
      cancelInFlight();
      onClose();
      return;
    }
    if (selectedIndex >= photos.length) {
      cancelInFlight();
      setSelectedIndex(0);
      setStage('select');
      setGeneratedArt(null);
      setGeneratedSource(null);
      return;
    }
    const currentSrc = photos[selectedIndex];
    if (stage === 'loading' && activePhotoSrcRef.current && activePhotoSrcRef.current !== currentSrc) {
      cancelInFlight();
      setStage('select');
      setMinimized(false);
    }
  }, [photos, selectedIndex, open, stage, onClose]);

  useEffect(() => {
    return () => cancelInFlight();
  }, []);

  useEffect(() => {
    if (stage !== 'loading') {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(0);
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  const activePhotoSrc = photos[selectedIndex] || '';
  const activeCropRect = useMemo(
    () => CROP_PRESETS.find((p) => p.id === cropPreset)?.rect ?? null,
    [cropPreset]
  );

  // Build EXIF-stripped sanitized preview copy (<=1200px, <=2.5MB); supports protected /api/uploads/* photos
  useEffect(() => {
    if (!open || !activePhotoSrc) return;
    let cancelled = false;
    setPreparingPreview(true);
    setPreviewError(null);
    (async () => {
      let readableSrc = activePhotoSrc;
      if (isProtectedUploadUrl(activePhotoSrc)) {
        const resolved = await resolveAuthorizedMediaUrl(activePhotoSrc);
        if (!resolved) {
          throw new Error('无法读取这张云端照片，请确认登录后重试');
        }
        readableSrc = resolved;
      }
      return prepareSanitizedVisionCopy(readableSrc, activeCropRect, 1200);
    })()
      .then((copy) => {
        if (!cancelled) setSanitized(copy);
      })
      .catch((err) => {
        if (!cancelled) {
          setSanitized(null);
          setPreviewError(err instanceof Error ? err.message : '无法处理该照片预览');
        }
      })
      .finally(() => {
        if (!cancelled) setPreparingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activePhotoSrc, activeCropRect]);

  const handleSelectPhotoIndex = (idx: number) => {
    cancelInFlight();
    setSelectedIndex(idx);
    setCropPreset('full');
    setConfirmRedraw(false);
    setErrorMsg(null);
    setErrorCode(undefined);
    if (generatedArt && generatedSource === photos[idx]) {
      setStage('result');
    } else {
      setStage('select');
    }
  };

  const handleStartGenerate = async (grantConsentNow = false) => {
    if (!sanitized || isOffline || !coverImageEnabled || stage === 'loading') return;
    if (grantConsentNow && !consented) {
      writeCoverConsent(normalizedHost);
      setConsented(true);
    } else if (!consented) {
      return;
    }

    cancelInFlight();
    const reqId = `cov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    const capturedSrc = activePhotoSrc;
    const capturedSessionGen = sessionGen;

    abortRef.current = controller;
    activeReqIdRef.current = reqId;
    activePhotoSrcRef.current = capturedSrc;
    setConfirmRedraw(false);
    setStage('loading');
    setErrorMsg(null);
    setErrorCode(undefined);

    try {
      const res = await apiGenerateCoverImage(
        {
          requestId: reqId,
          imageDataUrl: sanitized.dataUrl,
        },
        token,
        controller.signal
      );

      if (
        activeReqIdRef.current !== reqId ||
        activePhotoSrcRef.current !== capturedSrc ||
        activeSessionGenRef.current !== capturedSessionGen
      ) {
        return;
      }

      const optimized = await optimizeCoverArtForStorage(res.imageDataUrl).catch(
        () => res.imageDataUrl
      );

      if (
        activeReqIdRef.current !== reqId ||
        activePhotoSrcRef.current !== capturedSrc ||
        activeSessionGenRef.current !== capturedSessionGen
      ) {
        return;
      }

      activeReqIdRef.current = null;
      abortRef.current = null;
      setGeneratedArt(optimized);
      setGeneratedSource(capturedSrc);
      setGeneratedMeta({
        host: res.host || normalizedHost,
        durationMs: res.durationMs,
        width: res.width,
        height: res.height,
      });
      setCompareTab('side');
      setStage('result');
    } catch (err) {
      if (
        (typeof DOMException !== 'undefined' &&
          err instanceof DOMException &&
          err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      if (
        activeReqIdRef.current !== reqId ||
        activeSessionGenRef.current !== capturedSessionGen
      ) {
        return;
      }
      activeReqIdRef.current = null;
      abortRef.current = null;
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        setErrorCode(err.code);
      } else {
        setErrorMsg('绘面服务暂时不可用，原实拍封面已完整保留，可稍后再试～');
        setErrorCode('UPSTREAM_ERROR');
      }
      setStage('error');
    }
  };

  const handleCancelAndKeepOriginal = () => {
    cancelInFlight();
    setMinimized(false);
    setConfirmRedraw(false);
    onClose();
  };

  const handleAdopt = () => {
    if (!generatedArt) return;
    const sourceToSave = generatedSource || activePhotoSrc;
    onAdoptCover({ coverArt: generatedArt, coverArtSource: sourceToSave });
    setMinimized(false);
    onClose();
  };

  const handleRestore = () => {
    onRestorePhotoCover();
    setMinimized(false);
    onClose();
  };

  if (!open || photos.length === 0) return null;

  const displayScore = typeof previewScore === 'number' ? previewScore : 4.5;
  const compareSourceSrc = generatedSource || activePhotoSrc;
  const hasCurrentIllustration = Boolean(existingCoverArt);

  // Non-blocking floating bar while user keeps filling the entry form
  if (minimized) {
    return (
      <div className="fixed left-1/2 -translate-x-1/2 bottom-20 z-[75] w-[calc(100%-2rem)] max-w-[420px]">
        <div className="rounded-2xl bg-[#3D312E] text-[#FFFDF9] shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-2 border border-[#5B4944]">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="flex items-center gap-2 min-w-0 text-left"
          >
            {stage === 'loading' ? (
              <Loader2 size={15} className="animate-spin text-[#F2C166] shrink-0" />
            ) : stage === 'result' ? (
              <Check size={15} className="text-[#9BC49E] shrink-0" />
            ) : (
              <AlertCircle size={15} className="text-[#F29C9C] shrink-0" />
            )}
            <span className="text-xs truncate">
              {stage === 'loading'
                ? `正在画这碗面… ${elapsedSec}s（点开查看）`
                : stage === 'result'
                  ? '插画封面画好啦 · 点开挑封面'
                  : '绘面未完成 · 点开重试或保留实拍'}
            </span>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="p-1 rounded-lg hover:bg-white/10"
              aria-label="展开插画封面窗口"
            >
              <Maximize2 size={14} />
            </button>
            <button
              type="button"
              onClick={handleCancelAndKeepOriginal}
              className="p-1 rounded-lg hover:bg-white/10"
              aria-label="关闭并保留实拍"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[#3B2F2A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="画一碗面 · 首页插画封面"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[90dvh] rounded-t-[26px] bg-[#FAF6F0] border-t border-[#EAE0D2] shadow-2xl overflow-hidden">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center shrink-0">
              <Palette size={15} className="text-[#E47D55]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A] truncate">
                画一碗面 · 插画封面
              </h2>
              <p className="text-[10.5px] text-[#8C7C72] truncate">
                只换首页插画，不改相册原图与手账内容
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {stage === 'loading' && (
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[11px] font-medium text-[#6B5B53]"
              >
                <Minimize2 size={12} />
                收起
              </button>
            )}
            <button
              type="button"
              onClick={stage === 'loading' ? () => setMinimized(true) : handleCancelAndKeepOriginal}
              aria-label="关闭"
              className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5">
          {/* Offline or disabled banners */}
          {isOffline && (
            <div className="flex items-start gap-2 rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3 py-2.5 text-xs text-[#9C4754]">
              <WifiOff size={15} className="shrink-0 mt-0.5" />
              <span>当前处于离线状态，暂时无法绘面；你可以先保留实拍并正常保存手账。</span>
            </div>
          )}

          {!isOffline && !coverImageEnabled && (
            <div className="flex items-start gap-2 rounded-2xl bg-[#FDF6E3] border border-[#EFE0B3] px-3 py-2.5 text-xs text-[#8B641E]">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>
                当前服务端尚未开启绘面功能（缺少生图密钥配置）。你仍可正常使用实拍照片记录手账。
              </span>
            </div>
          )}

          {/* Existing cover quick strip when already saved */}
          {hasCurrentIllustration && stage === 'select' && (
            <div className="rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AuthImage
                  src={existingCoverArt}
                  alt="已生成的插画封面"
                  className="w-11 h-11 rounded-xl object-cover border border-[#CBE0CD] shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11.5px] font-bold text-[#3B5F40]">
                    当前已保存插画（首页：{existingCoverMode === 'illustration' ? '插画' : '实拍'}）
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setGeneratedArt(existingCoverArt ?? null);
                      setGeneratedSource(existingCoverSource ?? activePhotoSrc);
                      setStage('result');
                    }}
                    className="text-[11px] font-medium text-[#4D7452] underline underline-offset-2"
                  >
                    查看预览 / 切换封面
                  </button>
                </div>
              </div>
              {existingCoverMode === 'illustration' && (
                <button
                  type="button"
                  onClick={handleRestore}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#4D7452] border border-[#CBE0CD]"
                >
                  <RotateCcw size={12} />
                  恢复实拍
                </button>
              )}
            </div>
          )}

          {/* Stage: Select & Consent */}
          {stage === 'select' && (
            <>
              {/* Multi-photo picker (preserves album order) */}
              {photos.length > 1 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#3B2F2A]">
                    选 1 张参考照片 <span className="font-normal text-[#8C7C72]">（不改变相册顺序）</span>
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {photos.map((src, idx) => {
                      const active = idx === selectedIndex;
                      return (
                        <button
                          key={`${idx}-${src.slice(0, 24)}`}
                          type="button"
                          onClick={() => handleSelectPhotoIndex(idx)}
                          className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-all ${
                            active
                              ? 'border-[#E47D55] shadow-sm scale-[1.02]'
                              : 'border-[#EAE0D2] opacity-80'
                          }`}
                        >
                          <AuthImage
                            src={src}
                            alt={`候选照片 ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 rounded bg-[#3B2F2A]/68 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                            第{idx + 1}张
                          </span>
                          {active && (
                            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#E47D55] text-white flex items-center justify-center">
                              <Check size={10} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Sanitized Preview Card */}
              <div className="paper-card rounded-[20px] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3B2F2A]">
                    <Crop size={13} className="text-[#E47D55]" />
                    裁切参考图（可避开路人或只选一碗）
                  </span>
                </div>

                <div className="relative aspect-square w-full max-w-[230px] mx-auto rounded-2xl overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                  {preparingPreview ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-xs text-[#8C7C72]">
                      <Loader2 size={18} className="animate-spin text-[#E47D55]" />
                      <span>正在生成脱敏副本…</span>
                    </div>
                  ) : previewError ? (
                    <div className="w-full h-full flex items-center justify-center px-3 text-center text-xs text-[#B45664]">
                      {previewError}
                    </div>
                  ) : sanitized ? (
                    <img
                      src={sanitized.dataUrl}
                      alt="将发送给绘面服务的处理副本"
                      className="w-full h-full object-contain bg-[#FAF6F0]"
                    />
                  ) : null}
                </div>

                {/* Crop presets */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {CROP_PRESETS.map((p) => {
                    const active = p.id === cropPreset;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setCropPreset(p.id)}
                        className={`rounded-xl px-2 py-1.5 text-[11px] font-medium border transition-colors ${
                          active
                            ? 'bg-[#FDF0E9] text-[#C65B32] border-[#E47D55] font-bold'
                            : 'bg-[#FAF6F0] text-[#6B5B53] border-[#EAE0D2]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {sanitized && (
                  <p className="text-center text-[10.5px] text-[#8C7C72]">
                    处理副本：{sanitized.width} × {sanitized.height} · 约{' '}
                    {Math.max(1, Math.round(sanitized.byteSize / 1024))} KB · 已清除拍摄定位等元数据
                  </p>
                )}
              </div>

              {/* Dedicated cover-art privacy consent disclosure (separate from vision recognition!) */}
              <div className="rounded-2xl bg-[#FFFDF9] border border-[#EAE0D2] p-3 space-y-1.5">
                <div className="flex items-start gap-2">
                  <ShieldCheck size={15} className="text-[#4D7452] shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1 text-[11.5px] leading-relaxed text-[#5A4B43]">
                    <p className="font-bold text-[#3B2F2A]">
                      仅将这张照片的处理副本发给 {normalizedHost}，用来画封面
                    </p>
                    <p className="text-[11px] text-[#8C7C72]">
                      不附带日记文字、门店位置、账户信息或其他照片。第三方生图服务仅处理本次请求，不会公开展示；认面授权与绘面授权分开记录，更换服务时将重新询问。
                    </p>
                  </div>
                </div>
                {consented && (
                  <p className="pl-5 text-[10.5px] font-medium text-[#4D7452]">
                    已同意发往 {normalizedHost}（每次仍需你主动点击才生成）
                  </p>
                )}
              </div>
            </>
          )}

          {/* Stage: Loading */}
          {stage === 'loading' && (
            <div className="paper-card rounded-[22px] px-4 py-8 text-center space-y-3">
              <div className="relative mx-auto w-16 h-16 rounded-full bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center">
                <Palette size={26} className="text-[#E47D55]" />
                <Loader2
                  size={64}
                  strokeWidth={1.5}
                  className="absolute inset-0 animate-spin text-[#E47D55]/55"
                />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif-jp text-base font-bold text-[#3B2F2A]">
                  正在画这碗面…
                </h3>
                <p className="text-xs text-[#8C7C72]">
                  约需 20～40 秒（已等待 <span className="font-mono-receipt tabular-nums">{elapsedSec}s</span>）
                </p>
                <p className="text-[11px] text-[#9E8B7A] pt-1">
                  你可以先点右上角「收起」继续填写评分和笔记，原封面不会被提前替换。
                </p>
              </div>
            </div>
          )}

          {/* Stage: Result Compare + Real Home Card Previews */}
          {stage === 'result' && generatedArt && (
            <div className="space-y-3.5">
              {/* Switcher */}
              <div className="flex items-center gap-1 rounded-full bg-[#EFE7DB] p-1">
                {(
                  [
                    { id: 'side', label: '并排对照' },
                    { id: 'illustration', label: '插画原图' },
                    { id: 'photo', label: '实拍参考' },
                  ] as Array<{ id: CompareTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCompareTab(t.id)}
                    className={`flex-1 rounded-full py-1.5 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      compareTab === t.id
                        ? 'bg-[#FFFDF9] text-[#3B2F2A] font-bold shadow-xs'
                        : 'text-[#7A6A5F]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Compare area */}
              {compareTab === 'side' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                      <AuthImage
                        src={compareSourceSrc}
                        alt="实拍参考图"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-center text-[11px] text-[#8C7C72]">实拍参考</p>
                  </div>
                  <div className="space-y-1">
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5EFE5] border-2 border-[#E47D55]/75">
                      <AuthImage
                        src={generatedArt}
                        alt="生成的插画封面"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-center text-[11px] font-bold text-[#C65B32]">插画封面</p>
                  </div>
                </div>
              ) : (
                <div className="max-w-[260px] mx-auto space-y-1">
                  <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                    <AuthImage
                      src={compareTab === 'illustration' ? generatedArt : compareSourceSrc}
                      alt={compareTab === 'illustration' ? '插画原图' : '实拍参考'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <p className="text-center text-[11px] text-[#8C7C72]">
                    {compareTab === 'illustration'
                      ? '1:1 完整插画（不叠加滤镜或照片序号）'
                      : '原始实拍照片（点开详情仍保留完整相册）'}
                  </p>
                </div>
              )}

              {/* Real Home Card Crop Previews: 16:11 Journal & 1:1 Polaroid */}
              <div className="paper-card rounded-[20px] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3B2F2A]">首页真实卡片裁切预览</span>
                  {generatedMeta && (
                    <span className="text-[10px] text-[#8C7C72] font-mono-receipt">
                      {(generatedMeta.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-[1.45fr_1fr] gap-2.5 items-start">
                  {/* Journal 16:11 */}
                  <div className="space-y-1 min-w-0">
                    <div className="relative aspect-[16/11] w-full rounded-[13px] overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                      <AuthImage
                        src={generatedArt}
                        alt="手账流 16:11 裁切预览"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-[#FFFDF9]/94 px-1.5 py-0.5 border border-[#EAE0D2] shadow-xs">
                        <BowlScoreIcon fill="full" size={12} />
                        <span className="font-hand text-sm font-bold text-[#E47D55] leading-none tabular-nums">
                          {displayScore.toFixed(1)}
                        </span>
                      </div>
                    </div>
                    <p className="text-center text-[10.5px] text-[#6B5B53]">手账流 · 16:11</p>
                  </div>

                  {/* Polaroid 1:1 */}
                  <div className="space-y-1 min-w-0">
                    <div className="relative aspect-square w-full rounded-[11px] overflow-hidden bg-[#F5EFE5] border border-[#EAE0D2]">
                      <AuthImage
                        src={generatedArt}
                        alt="拍立得 1:1 裁切预览"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-full bg-[#FFFDF9]/92 px-1.5 py-0.5 border border-[#EAE0D2] shadow-xs">
                        <BowlScoreIcon fill="full" size={10} />
                        <span className="font-hand text-xs font-bold text-[#E47D55] leading-none tabular-nums">
                          {displayScore.toFixed(1)}
                        </span>
                      </div>
                      {previewStamp && (
                        <div className="absolute bottom-1 left-1 scale-75 origin-bottom-left">
                          <RubberStamp stampId={previewStamp} size="sm" />
                        </div>
                      )}
                    </div>
                    <p className="text-center text-[10.5px] text-[#6B5B53]">拍立得 · 1:1</p>
                  </div>
                </div>

                <p className="text-[10.5px] leading-relaxed text-[#8C7C72]">
                  请留意两种画幅里碗沿和主要配料是否完整、面种是否正确；点「设为首页封面」并保存手账后才会更新首页。
                </p>
              </div>

              {/* Inline Redraw Quota Confirm */}
              {confirmRedraw && (
                <div className="rounded-2xl bg-[#FDF6E3] border border-[#EFE0B3] p-3 space-y-2">
                  <p className="text-xs text-[#8B641E] leading-relaxed">
                    <strong>再画一张会再次消耗今日生图额度</strong>（当前仅支持单张重新生成，不会自动重试）。确定重画吗？
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleStartGenerate(false)}
                      disabled={isOffline || !coverImageEnabled || !sanitized}
                      className="flex-1 rounded-full bg-[#E47D55] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      确认重画
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRedraw(false)}
                      className="flex-1 rounded-full bg-white border border-[#DFD2C0] px-3 py-1.5 text-xs font-medium text-[#6B5B53]"
                    >
                      先取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Stage: Error */}
          {stage === 'error' && (
            <div className="paper-card rounded-[22px] p-5 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-full bg-[#FAEEF0] border border-[#EFCFD4] flex items-center justify-center">
                <AlertCircle size={22} className="text-[#B45664]" />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif-jp text-[15px] font-bold text-[#3B2F2A]">
                  这次没能画成
                </h3>
                <p className="text-xs text-[#6B5B53] leading-relaxed">
                  {errorMsg || '绘面服务暂时不可用，原实拍封面已完整保留。'}
                </p>
                {errorCode && (
                  <p className="text-[10.5px] text-[#9E8B7A] font-mono-receipt">
                    状态：{errorCode}
                  </p>
                )}
              </div>
              <p className="text-[11px] text-[#8C7C72]">
                已自动保留原有封面和相册照片，不会改写手账内容。
              </p>
            </div>
          )}
        </div>

        {/* Pinned Footer */}
        <footer className="shrink-0 px-4 py-3 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] safe-bottom space-y-2">
          {stage === 'select' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelAndKeepOriginal}
                className="rounded-2xl bg-[#FAF6F0] border border-[#DFD2C0] px-4 py-2.5 text-xs font-medium text-[#6B5B53] whitespace-nowrap"
              >
                {consented ? '先不用' : '暂不用'}
              </button>
              <button
                type="button"
                onClick={() => handleStartGenerate(!consented)}
                disabled={
                  !sanitized || preparingPreview || isOffline || !coverImageEnabled
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#E47D55] px-4 py-2.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(228,125,85,0.3)] active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                <Palette size={15} />
                {consented ? '生成插画封面' : '同意并生成'}
              </button>
            </div>
          )}

          {stage === 'loading' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelAndKeepOriginal}
                className="flex-1 rounded-2xl bg-[#FAF6F0] border border-[#DFD2C0] px-3 py-2.5 text-xs font-medium text-[#6B5B53]"
              >
                取消生成
              </button>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="flex-1 rounded-2xl bg-[#3B2F2A] px-3 py-2.5 text-xs font-bold text-[#FFFDF9]"
              >
                收起继续填写
              </button>
            </div>
          )}

          {stage === 'result' && (
            <>
              <button
                type="button"
                onClick={handleAdopt}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#E47D55] px-4 py-2.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(228,125,85,0.3)] active:scale-[0.98] transition-transform"
              >
                <Check size={16} />
                设为首页封面
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRedraw(true)}
                  disabled={isOffline || !coverImageEnabled}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#FAF6F0] border border-[#DFD2C0] px-3 py-2 text-xs font-medium text-[#6B5B53] disabled:opacity-50"
                >
                  <RefreshCw size={13} />
                  再画一张
                </button>
                <button
                  type="button"
                  onClick={hasCurrentIllustration && existingCoverMode === 'illustration' ? handleRestore : handleCancelAndKeepOriginal}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#FAF6F0] border border-[#DFD2C0] px-3 py-2 text-xs font-medium text-[#6B5B53]"
                >
                  <RotateCcw size={13} />
                  保留实拍
                </button>
              </div>
            </>
          )}

          {stage === 'error' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelAndKeepOriginal}
                className="flex-1 rounded-2xl bg-[#FAF6F0] border border-[#DFD2C0] px-3 py-2.5 text-xs font-medium text-[#6B5B53]"
              >
                保留实拍
              </button>
              <button
                type="button"
                onClick={() => setStage('select')}
                className="flex-1 rounded-2xl bg-[#E47D55] px-3 py-2.5 text-xs font-bold text-white"
              >
                返回重试
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};
