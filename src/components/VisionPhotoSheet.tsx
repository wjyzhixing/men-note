import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Crop,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  type NoodleCategory,
  type VisionRecognizeResult,
} from '../types/noodle';
import { ApiError, apiVisionRecognize } from '../services/api';
import { isProtectedUploadUrl, resolveAuthorizedMediaUrl } from '../utils/authMedia';
import {
  prepareSanitizedVisionCopy,
  type NormalizedCropRect,
  type SanitizedVisionCopy,
} from '../utils/image';
import { AuthImage } from './AuthImage';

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

export interface VisionApplySelection {
  noodleName?: string;
  category?: NoodleCategory;
  noodleOrigin?: string;
  noodleStyle?: string;
  visibleToppings?: string[];
}

interface VisionPhotoSheetProps {
  open: boolean;
  photos: string[];
  initialIndex?: number;
  token?: string;
  visionEnabled: boolean;
  currentNoodleName: string;
  currentCategory: NoodleCategory | null;
  currentOrigin?: string;
  currentStyle?: string;
  currentTags: string[];
  userTouchedFields: Set<string>;
  sessionGen: number;
  onClose: () => void;
  onApplySuggestions: (selection: VisionApplySelection) => void;
}

type SheetStage = 'select' | 'loading' | 'result' | 'error';

export const VisionPhotoSheet: React.FC<VisionPhotoSheetProps> = ({
  open,
  photos,
  initialIndex = 0,
  token,
  visionEnabled,
  currentNoodleName,
  currentCategory,
  currentOrigin,
  currentStyle,
  currentTags,
  userTouchedFields,
  sessionGen,
  onClose,
  onApplySuggestions,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cropPreset, setCropPreset] = useState<CropPresetId>('full');
  const [sanitized, setSanitized] = useState<SanitizedVisionCopy | null>(null);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [stage, setStage] = useState<SheetStage>('select');
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [result, setResult] = useState<VisionRecognizeResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Per-field adoption state
  const [adoptName, setAdoptName] = useState(true);
  const [adoptCategory, setAdoptCategory] = useState(true);
  const [adoptOriginStyle, setAdoptOriginStyle] = useState(true);
  const [selectedToppings, setSelectedToppings] = useState<string[]>([]);

  // Strict stale-response / cancellation guards (AC18)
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

  // Track online/offline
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

  // AC18: Account/space switch immediately aborts & discards any in-flight or stale vision result
  useEffect(() => {
    if (activeSessionGenRef.current !== sessionGen) {
      activeSessionGenRef.current = sessionGen;
      cancelInFlight();
      setResult(null);
      setStage('select');
      setMinimized(false);
    }
  }, [sessionGen]);

  // Reset when sheet freshly opens
  useEffect(() => {
    if (!open) {
      cancelInFlight();
      setMinimized(false);
      return;
    }
    const safeIdx = Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1));
    setSelectedIndex(safeIdx);
    setCropPreset('full');
    setStage('select');
    setMinimized(false);
    setResult(null);
    setErrorMsg(null);
    setErrorCode(undefined);
  }, [open, initialIndex]);

  // If the photo being recognized was removed/changed in the parent form, cancel & discard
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
      setResult(null);
      return;
    }
    const currentSrc = photos[selectedIndex];
    if (
      (stage === 'loading' || stage === 'result') &&
      activePhotoSrcRef.current &&
      activePhotoSrcRef.current !== currentSrc
    ) {
      cancelInFlight();
      setStage('select');
      setResult(null);
      setMinimized(false);
    }
  }, [photos, selectedIndex, open, stage]);

  // Cleanup on unmount
  useEffect(() => {
    return () => cancelInFlight();
  }, []);

  // Live elapsed timer during loading
  useEffect(() => {
    if (stage !== 'loading') {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Prepare sanitized EXIF-stripped single-photo preview whenever selectedIndex or cropPreset changes
  const activePhotoSrc = photos[selectedIndex] || '';
  const activeCropRect = useMemo(
    () => CROP_PRESETS.find((p) => p.id === cropPreset)?.rect ?? null,
    [cropPreset]
  );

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
        if (!cancelled) {
          setSanitized(copy);
        }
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

  // Re-evaluate default adoption choices whenever result arrives or user edits form during wait
  const hasNameConflict = Boolean(
    result?.suggestedNoodleName &&
      currentNoodleName.trim() &&
      currentNoodleName.trim() !== result.suggestedNoodleName.trim()
  );
  const hasCategoryConflict = Boolean(
    result?.category &&
      currentCategory !== null &&
      currentCategory !== result.category &&
      userTouchedFields.has('category')
  );
  const hasOriginStyleSuggestion = Boolean(result?.noodleOrigin || result?.noodleStyle);
  const hasOriginStyleConflict = Boolean(
    (result?.noodleOrigin && currentOrigin?.trim() && currentOrigin.trim() !== result.noodleOrigin) ||
      (result?.noodleStyle && currentStyle?.trim() && currentStyle.trim() !== result.noodleStyle)
  );

  const initializeSelectionFromResult = (res: VisionRecognizeResult) => {
    // PRD §6.2 & AC18: NEVER default to overwriting user-entered text!
    const nameAlreadyTyped = Boolean(currentNoodleName.trim()) || userTouchedFields.has('noodleName');
    setAdoptName(Boolean(res.suggestedNoodleName) && !nameAlreadyTyped);

    const catAlreadyChosen =
      currentCategory !== null &&
      currentCategory !== res.category &&
      userTouchedFields.has('category');
    setAdoptCategory(Boolean(res.category) && !catAlreadyChosen);

    const originFilled = Boolean(currentOrigin?.trim() || currentStyle?.trim());
    setAdoptOriginStyle(Boolean(res.noodleOrigin || res.noodleStyle) && !originFilled);

    setSelectedToppings(res.visibleToppings.filter((t) => !currentTags.includes(t)));
  };

  // If user edits noodleName while sheet is minimized or waiting and result is already present, protect their edit!
  const prevNameRef = useRef(currentNoodleName);
  useEffect(() => {
    if (prevNameRef.current !== currentNoodleName) {
      prevNameRef.current = currentNoodleName;
      if (currentNoodleName.trim() && result?.suggestedNoodleName && currentNoodleName.trim() !== result.suggestedNoodleName) {
        setAdoptName(false);
      }
    }
  }, [currentNoodleName, result]);

  const handleSelectPhotoIndex = (idx: number) => {
    cancelInFlight();
    setSelectedIndex(idx);
    setCropPreset('full');
    setStage('select');
    setResult(null);
    setErrorMsg(null);
  };

  const handleStartRecognize = async () => {
    if (!sanitized || isOffline || !visionEnabled) return;
    cancelInFlight();

    const reqId = `vis-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const controller = new AbortController();
    const capturedSrc = activePhotoSrc;
    const capturedSessionGen = sessionGen;

    abortRef.current = controller;
    activeReqIdRef.current = reqId;
    activePhotoSrcRef.current = capturedSrc;
    setStage('loading');
    setErrorMsg(null);
    setErrorCode(undefined);

    try {
      const res = await apiVisionRecognize(
        {
          imageDataUrl: sanitized.dataUrl,
          requestId: reqId,
          locale: 'zh-CN',
        },
        token,
        controller.signal
      );

      // AC18 strict discard checks: cancelled, newer request, switched photo, or switched account
      if (
        activeReqIdRef.current !== reqId ||
        activePhotoSrcRef.current !== capturedSrc ||
        activeSessionGenRef.current !== capturedSessionGen
      ) {
        return;
      }

      activeReqIdRef.current = null;
      abortRef.current = null;
      setResult(res);
      initializeSelectionFromResult(res);
      setStage('result');
    } catch (err) {
      if (
        (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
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
        setErrorMsg('识图服务暂时不可用，照片已完整留在手账中，请直接手写或稍后重试～');
        setErrorCode('UPSTREAM_ERROR');
      }
      setStage('error');
    }
  };

  const handleCancelAndContinueManual = () => {
    cancelInFlight();
    setMinimized(false);
    onClose();
  };

  const toggleTopping = (t: string) => {
    setSelectedToppings((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]
    );
  };

  const selectedFieldCount = useMemo(() => {
    if (!result || result.status === 'no_noodle') return 0;
    let count = 0;
    if (adoptName && result.suggestedNoodleName) count += 1;
    if (adoptCategory && result.category) count += 1;
    if (adoptOriginStyle && hasOriginStyleSuggestion) count += 1;
    if (selectedToppings.length > 0) count += 1;
    return count;
  }, [result, adoptName, adoptCategory, adoptOriginStyle, hasOriginStyleSuggestion, selectedToppings]);

  const handleConfirmApply = () => {
    if (!result) return;
    const payload: VisionApplySelection = {};
    if (adoptName && result.suggestedNoodleName) {
      payload.noodleName = result.suggestedNoodleName;
    }
    if (adoptCategory && result.category) {
      payload.category = result.category;
    }
    if (adoptOriginStyle) {
      if (result.noodleOrigin) payload.noodleOrigin = result.noodleOrigin;
      if (result.noodleStyle) payload.noodleStyle = result.noodleStyle;
    }
    if (selectedToppings.length > 0) {
      payload.visibleToppings = selectedToppings;
    }
    setMinimized(false);
    onApplySuggestions(payload);
    onClose();
  };

  if (!open || photos.length === 0) return null;

  // Non-blocking floating bar when user chooses to keep typing while waiting (PRD §6.2 #4)
  if (minimized) {
    return (
      <div className="fixed left-1/2 -translate-x-1/2 bottom-20 z-[75] w-[calc(100%-2rem)] max-w-[440px]">
        <div className="rounded-2xl bg-[#3D312E] text-[#FFFDF9] shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-2 border border-[#5B4944]">
          <div className="flex items-center gap-2 min-w-0">
            {stage === 'loading' ? (
              <Loader2 className="w-4 h-4 text-[#F3B08D] animate-spin shrink-0" />
            ) : stage === 'result' ? (
              <Sparkles className="w-4 h-4 text-[#F3B08D] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#F2A794] shrink-0" />
            )}
            <span className="text-xs font-medium truncate">
              {stage === 'loading'
                ? `正在识别第 ${selectedIndex + 1} 张照片（${elapsedSec}s）…可继续填写表单`
                : stage === 'result'
                  ? '识面建议已就绪（未改动你已填内容）'
                  : '识图未完成，照片已安全保留'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E47D55] text-white text-[11px] font-semibold"
            >
              <Maximize2 className="w-3 h-3" />
              {stage === 'result' ? '核对建议' : '查看'}
            </button>
            <button
              type="button"
              onClick={handleCancelAndContinueManual}
              aria-label="取消识图"
              className="w-7 h-7 rounded-full bg-white/10 text-[#F2E5DC] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canRecognize = Boolean(sanitized && !preparingPreview && !isOffline && visionEnabled);

  return (
    <div className="fixed inset-0 z-[75] bg-[#3D312E]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] max-h-[90vh] bg-[#FFFDF9] rounded-t-3xl sm:rounded-3xl border border-[#EAE0D2] shadow-2xl flex flex-col overflow-hidden animate-sheet-up">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EAE0D2] bg-[#FAF6F0] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-[#FFF0E7] border border-[#F0C8B3] flex items-center justify-center text-[#E47D55]">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[#3D312E]">AI 拍照识面（单张授权）</h3>
              <p className="text-[11px] text-[#8C7C72]">
                仅分析你主动选中的这一张，建议由你勾选后才会填入
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelAndContinueManual}
            aria-label="关闭识面弹窗"
            className="w-8 h-8 rounded-full bg-[#FFFDF9] border border-[#EAE0D2] text-[#6B5B53] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
          {/* STAGE 1: SELECT PHOTO + CROP + PRIVACY DISCLOSURE */}
          {stage === 'select' && (
            <>
              {/* 1-of-N selector */}
              {photos.length > 1 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-semibold text-[#6B5B53]">
                      1. 选择要识别的那 1 张照片
                    </span>
                    <span className="text-[11px] text-[#C96B48] font-medium">
                      已选第 {selectedIndex + 1} / {photos.length} 张（仅发这张）
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {photos.map((src, idx) => {
                      const active = idx === selectedIndex;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectPhotoIndex(idx)}
                          className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-all ${
                            active
                              ? 'border-[#E47D55] ring-2 ring-[#E47D55]/25'
                              : 'border-[#EAE0D2] opacity-75'
                          }`}
                        >
                          <AuthImage src={src} alt={`照片 ${idx + 1}`} className="w-full h-full object-cover" />
                          <span
                            className={`absolute top-1 left-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                              active ? 'bg-[#E47D55] text-white' : 'bg-black/55 text-white'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          {active && (
                            <span className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-[#E47D55] text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Crop & Sanitized Preview */}
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6B5B53]">
                    <Crop className="w-3.5 h-3.5 text-[#E47D55]" />
                    将要发送的脱敏副本预览
                  </span>
                  {sanitized && (
                    <span className="text-[10px] text-[#8C7C72] tabular-nums">
                      {sanitized.width}×{sanitized.height} · {Math.max(1, Math.round(sanitized.byteSize / 1024))} KB
                    </span>
                  )}
                </div>

                <div className="flex gap-3 items-center">
                  <div className="w-24 h-24 rounded-xl overflow-hidden border border-[#DFD2C0] bg-[#F3ECE1] shrink-0 flex items-center justify-center">
                    {preparingPreview ? (
                      <Loader2 className="w-5 h-5 text-[#E47D55] animate-spin" />
                    ) : sanitized ? (
                      <img
                        src={sanitized.dataUrl}
                        alt="待识别脱敏预览"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <AlertCircle className="w-5 h-5 text-[#C96B48]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <p className="text-[11px] text-[#6B5B53] leading-relaxed">
                      多碗合拍时可先聚焦裁剪主碗：
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {CROP_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setCropPreset(preset.id)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            cropPreset === preset.id
                              ? 'bg-[#E47D55] text-white border-[#E47D55]'
                              : 'bg-[#FFFDF9] text-[#6B5B53] border-[#DFD2C0]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {previewError && (
                  <p className="text-[11px] text-[#C94C38]">{previewError}</p>
                )}
              </div>

              {/* Transparent Privacy & Processing Disclosure (PRD §6.2 #2-#3) */}
              <div className="rounded-2xl bg-[#F5F8F4] border border-[#D4E2CF] p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4B6B47]">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>发送前处理说明（与手账云同步相互独立）</span>
                </div>
                <ul className="text-[11px] text-[#5B6E57] space-y-1 leading-relaxed list-disc pl-4">
                  <li>
                    <strong>当前服务：</strong>麺と私 视觉识面接口（云端视觉模型解析，仅此单次用途）
                  </li>
                  <li>
                    <strong>发出内容：</strong>仅发送上方这 <strong>1 张</strong> 经旋转校正、≤1200px 缩放并清除 EXIF/GPS 定位信息的图片副本；不附带账号资料、其他照片、定位坐标或手账历史
                  </li>
                  <li>
                    <strong>保存约定：</strong>服务端不持久化存储识别临时图、不写入日志；离线时不自动排队上传
                  </li>
                </ul>
              </div>

              {/* Offline or disabled service notice */}
              {(isOffline || !visionEnabled) && (
                <div className="rounded-2xl bg-[#FFF6EE] border border-[#F0D3B8] px-3 py-2.5 flex items-start gap-2 text-xs text-[#9C5C2E]">
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {isOffline ? '当前处于离线状态' : '服务端暂未开启 AI 拍照识面'}
                    </p>
                    <p className="text-[11px] mt-0.5 leading-relaxed">
                      离线期间不会排队上传照片；你的照片已安全保留在本地，点击「继续手写」即可正常记面。
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          {/* STAGE 2: LOADING (non-blocking minimize + cancel + 10s fallback) */}
          {stage === 'loading' && (
            <div className="py-4 flex flex-col items-center text-center space-y-3.5">
              <div className="relative w-28 h-28 rounded-2xl overflow-hidden border-2 border-[#E47D55]/60 shadow-sm">
                {sanitized && (
                  <img
                    src={sanitized.dataUrl}
                    alt="正在识别的照片"
                    className="w-full h-full object-cover opacity-85"
                  />
                )}
                <div className="absolute inset-0 bg-[#3D312E]/25 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                </div>
              </div>
              <div>
                <p className="text-sm font-bold text-[#3D312E]">
                  正在端详第 {selectedIndex + 1} 张照片…（{elapsedSec}s）
                </p>
                <p className="text-xs text-[#8C7C72] mt-1">
                  你可以先收起窗口继续填店名、分数或笔记，已有输入绝不会被静默覆盖
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF6F0] border border-[#DFD2C0] text-xs font-semibold text-[#5E4E46]"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  收起先填表单
                </button>
                <button
                  type="button"
                  onClick={handleCancelAndContinueManual}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FFF5F2] border border-[#EBC7BC] text-xs font-semibold text-[#B9523D]"
                >
                  <X className="w-3.5 h-3.5" />
                  取消识图
                </button>
              </div>

              {elapsedSec >= 10 && (
                <div className="w-full rounded-2xl bg-[#FFF7EE] border border-[#F0D3B8] p-3 text-left space-y-2">
                  <p className="text-xs font-semibold text-[#9C5C2E]">
                    等待已超过 10 秒，网络可能偏慢
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleStartRecognize}
                      className="flex-1 py-1.5 rounded-xl bg-[#E47D55] text-white text-xs font-semibold"
                    >
                      重新识别
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelAndContinueManual}
                      className="flex-1 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#DFD2C0] text-[#6B5B53] text-xs font-semibold"
                    >
                      继续手写
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: STRUCTURED SUGGESTION REVIEW CARD (PRD §6.2 Wireframe) */}
          {stage === 'result' && result && (
            <div className="space-y-3">
              {/* Headline card matching PRD wireframe */}
              <div className="rounded-2xl bg-[#FAF6F0] border border-[#EAE0D2] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {sanitized && (
                      <img
                        src={sanitized.dataUrl}
                        alt="已识别照片"
                        className="w-11 h-11 rounded-xl object-cover border border-[#DFD2C0] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#3D312E]">
                        {result.status === 'no_noodle'
                          ? '这张里似乎没看清面碗'
                          : result.status === 'multi_bowl'
                            ? '画面里看起来不止一碗面'
                            : `这碗看起来像${result.category ? CATEGORY_MAP[result.category].label : '一碗好面'}`}
                      </p>
                      <p className="text-[11px] text-[#8C7C72] mt-0.5 leading-snug">
                        依据：{result.evidence}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (result.status === 'multi_bowl') {
                        setCropPreset('center');
                      }
                      setStage('select');
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-[#FFFDF9] border border-[#DFD2C0] text-[11px] font-semibold text-[#6B5B53]"
                  >
                    {result.status === 'multi_bowl' ? '裁剪重选' : '换张图'}
                  </button>
                </div>

                {result.status !== 'no_noodle' && (
                  <div className="space-y-2 pt-2 border-t border-dashed border-[#DFD2C0]">
                    {/* 1. Noodle name row with conflict preservation */}
                    {result.suggestedNoodleName && (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[11px] text-[#8C7C72]">面名建议</span>
                            <p className="text-sm font-semibold text-[#3D312E] truncate">
                              可能是 {result.suggestedNoodleName}
                            </p>
                          </div>
                          {!hasNameConflict && (
                            <button
                              type="button"
                              onClick={() => setAdoptName((v) => !v)}
                              className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                                adoptName
                                  ? 'bg-[#E47D55] text-white border-[#E47D55]'
                                  : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                              }`}
                            >
                              {adoptName ? '已选' : '采用'}
                            </button>
                          )}
                        </div>
                        {hasNameConflict && (
                          <div className="mt-2 pt-2 border-t border-[#F0E8DC] space-y-1.5">
                            <p className="text-[11px] text-[#9C5C2E]">
                              你已填写过面名，请选择要保留哪一个（不会静默覆盖）：
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setAdoptName(false)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                                  !adoptName
                                    ? 'bg-[#3D312E] text-white border-[#3D312E]'
                                    : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                                }`}
                              >
                                保留我的「{currentNoodleName.trim().slice(0, 14)}」
                              </button>
                              <button
                                type="button"
                                onClick={() => setAdoptName(true)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                                  adoptName
                                    ? 'bg-[#E47D55] text-white border-[#E47D55]'
                                    : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                                }`}
                              >
                                采用建议「{result.suggestedNoodleName.slice(0, 14)}」
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 2. Category row */}
                    {result.category && (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] text-[#8C7C72]">品类建议</span>
                            <p className="text-sm font-semibold text-[#3D312E]">
                              {CATEGORY_MAP[result.category].label}
                            </p>
                          </div>
                          {!hasCategoryConflict && (
                            <button
                              type="button"
                              onClick={() => setAdoptCategory((v) => !v)}
                              className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                                adoptCategory
                                  ? 'bg-[#E47D55] text-white border-[#E47D55]'
                                  : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                              }`}
                            >
                              {adoptCategory ? '已选' : '采用'}
                            </button>
                          )}
                        </div>
                        {hasCategoryConflict && currentCategory && (
                          <div className="mt-2 pt-2 border-t border-[#F0E8DC] flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAdoptCategory(false)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                                !adoptCategory
                                  ? 'bg-[#3D312E] text-white border-[#3D312E]'
                                  : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                              }`}
                            >
                              保留我的「{CATEGORY_MAP[currentCategory].label}」
                            </button>
                            <button
                              type="button"
                              onClick={() => setAdoptCategory(true)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                                adoptCategory
                                  ? 'bg-[#E47D55] text-white border-[#E47D55]'
                                  : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                              }`}
                            >
                              采用「{CATEGORY_MAP[result.category].label}」
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. Origin / Style row */}
                    {hasOriginStyleSuggestion && (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[11px] text-[#8C7C72]">流派 / 风格（可选）</span>
                          <p className="text-xs font-semibold text-[#3D312E] truncate">
                            {[result.noodleOrigin, result.noodleStyle].filter(Boolean).join(' · ')}
                          </p>
                          {hasOriginStyleConflict && (
                            <p className="text-[10px] text-[#9C5C2E] mt-0.5">
                              已保留你原有填写，如需替换可手动点击采用
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setAdoptOriginStyle((v) => !v)}
                          className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                            adoptOriginStyle
                              ? 'bg-[#E47D55] text-white border-[#E47D55]'
                              : 'bg-[#FAF6F0] text-[#6B5B53] border-[#DFD2C0]'
                          }`}
                        >
                          {adoptOriginStyle ? '已选' : '采用'}
                        </button>
                      </div>
                    )}

                    {/* 4. Photo-visible toppings (strictly separate from subjective taste tags) */}
                    {result.visibleToppings.length > 0 && (
                      <div className="rounded-xl bg-[#FFFDF9] border border-[#EAE0D2] px-3 py-2.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[#8C7C72]">
                            看得见的配料（点选加入标签）
                          </span>
                          <span className="text-[10px] text-[#A29388]">
                            已选 {selectedToppings.length}/{result.visibleToppings.length}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {result.visibleToppings.map((topping) => {
                            const picked = selectedToppings.includes(topping);
                            return (
                              <button
                                key={topping}
                                type="button"
                                onClick={() => toggleTopping(topping)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                                  picked
                                    ? 'bg-[#FFF0E7] text-[#C95C35] border-[#E47D55]'
                                    : 'bg-[#FAF6F0] text-[#8C7C72] border-[#DFD2C0]'
                                }`}
                              >
                                {picked && <Check className="w-3 h-3" />}
                                {topping}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Uncertainty disclaimer (PRD §6.2) */}
                <p className="text-[11px] text-[#8C7C72] leading-relaxed pt-1">
                  💡 汤底和口感暂时看不出来，留给你来写。
                  {result.uncertainties[0] &&
                  !result.uncertainties[0].includes('留给你来写')
                    ? `（${result.uncertainties[0]}）`
                    : ''}
                </p>
              </div>
            </div>
          )}

          {/* STAGE 4: ERROR FALLBACK */}
          {stage === 'error' && (
            <div className="rounded-2xl bg-[#FFF6F2] border border-[#EFC9BC] p-4 space-y-3 text-center">
              <AlertCircle className="w-8 h-8 text-[#C95C35] mx-auto" />
              <div>
                <p className="text-sm font-bold text-[#3D312E]">本次识面没有完成</p>
                <p className="text-xs text-[#6B5B53] mt-1 leading-relaxed">
                  {errorMsg || '识图服务暂时忙碌，照片已完整保留在你的手账中。'}
                </p>
              </div>
              <div className="flex gap-2 pt-1">
                {errorCode !== 'VISION_DISABLED' && errorCode !== 'QUOTA_EXCEEDED' && (
                  <button
                    type="button"
                    onClick={handleStartRecognize}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#E47D55] text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    重试一次
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStage('select')}
                  className="flex-1 py-2.5 rounded-xl bg-[#FFFDF9] border border-[#DFD2C0] text-[#6B5B53] text-xs font-semibold"
                >
                  换张图
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-4 py-3 border-t border-[#EAE0D2] bg-[#FAF6F0] flex items-center gap-2.5">
          {stage === 'select' && (
            <>
              <button
                type="button"
                onClick={handleCancelAndContinueManual}
                className="flex-1 py-2.5 rounded-2xl bg-[#FFFDF9] border border-[#DFD2C0] text-sm font-semibold text-[#6B5B53]"
              >
                继续手写
              </button>
              <button
                type="button"
                onClick={handleStartRecognize}
                disabled={!canRecognize}
                className="flex-[1.4] inline-flex items-center justify-center gap-1.5 py-2.5 rounded-2xl bg-[#E47D55] text-white text-sm font-semibold shadow-sm disabled:opacity-45"
              >
                <Sparkles className="w-4 h-4" />
                识别这张
              </button>
            </>
          )}

          {stage === 'loading' && (
            <button
              type="button"
              onClick={handleCancelAndContinueManual}
              className="w-full py-2.5 rounded-2xl bg-[#FFFDF9] border border-[#DFD2C0] text-sm font-semibold text-[#6B5B53]"
            >
              取消识图，继续手写
            </button>
          )}

          {stage === 'result' && (
            <>
              <button
                type="button"
                onClick={handleCancelAndContinueManual}
                className="flex-1 py-2.5 rounded-2xl bg-[#FFFDF9] border border-[#DFD2C0] text-sm font-semibold text-[#6B5B53]"
              >
                全部跳过
              </button>
              <button
                type="button"
                onClick={handleConfirmApply}
                disabled={selectedFieldCount === 0}
                className="flex-[1.5] py-2.5 rounded-2xl bg-[#E47D55] text-white text-sm font-semibold shadow-sm disabled:opacity-45"
              >
                {selectedFieldCount > 0 ? `填入选中的 ${selectedFieldCount} 项` : '未勾选建议项'}
              </button>
            </>
          )}

          {stage === 'error' && (
            <button
              type="button"
              onClick={handleCancelAndContinueManual}
              className="w-full py-2.5 rounded-2xl bg-[#3D312E] text-white text-sm font-semibold"
            >
              继续手写记录
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
