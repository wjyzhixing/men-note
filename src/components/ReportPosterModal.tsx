import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Share2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AnnualPosterLayout,
  AnnualPosterPageId,
  MonthlyPosterLayout,
  ReportPeriodPref,
  ReportPosterPrivacyOptions,
} from '../types/noodle';
import {
  buildAnnualPosterPayload,
  buildMonthlyPosterPayload,
  createDefaultReportPosterPrivacy,
  MAX_POSTER_NOTE_CHARS,
  MAX_POSTER_TITLE_CHARS,
  type AnnualReport,
  type MonthlyReport,
} from '../utils/timeJournal';
import {
  ANNUAL_PAGE_META,
  renderAnnualReportPosterPage,
  renderMonthlyReportPoster,
} from '../utils/reportPosterRenderer';
import { isIosDevice, shareOrDownloadPoster } from '../utils/ios';
import { AuthImage } from './AuthImage';

interface ReportPosterModalProps {
  open: boolean;
  initialFormat: 'monthly' | 'annual';
  monthlyReport: MonthlyReport;
  annualReport: AnnualReport;
  monthlyPref?: ReportPeriodPref;
  annualPref?: ReportPeriodPref;
  onChangeFormat: (fmt: 'monthly' | 'annual') => void;
  onSavePref: (
    periodKey: string,
    patch: Partial<Omit<ReportPeriodPref, 'updatedAt'>>
  ) => Promise<void>;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

const MONTHLY_LAYOUTS: Array<{ id: MonthlyPosterLayout; label: string; desc: string }> = [
  { id: 'editorial', label: '暖纸月刊', desc: '胶带杂志风' },
  { id: 'postage', label: '邮票手账', desc: '齿孔明信片' },
];

const ANNUAL_LAYOUTS: Array<{ id: AnnualPosterLayout; label: string; desc: string }> = [
  { id: 'editorial', label: '手账杂志', desc: '暖色卡片风' },
  { id: 'minimal', label: '极简留白', desc: '清淡细线风' },
];

export const ReportPosterModal: React.FC<ReportPosterModalProps> = ({
  open,
  initialFormat,
  monthlyReport,
  annualReport,
  monthlyPref,
  annualPref,
  onChangeFormat,
  onSavePref,
  onClose,
  onShowToast,
}) => {
  const [format, setFormat] = useState<'monthly' | 'annual'>(initialFormat);
  const [monthlyLayout, setMonthlyLayout] = useState<MonthlyPosterLayout>('editorial');
  const [annualLayout, setAnnualLayout] = useState<AnnualPosterLayout>('editorial');
  const [annualPageIdx, setAnnualPageIdx] = useState(0);
  // PRD §7.3: First entry shows ONLY title, counts, and illustration (all optional fields OFF!)
  const [privacy, setPrivacy] = useState<ReportPosterPrivacyOptions>(() =>
    createDefaultReportPosterPrivacy()
  );
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [missingPhotoCount, setMissingPhotoCount] = useState(0);
  const [usedScale, setUsedScale] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [exportingAll, setExportingAll] = useState<string | null>(null);
  const [statusTip, setStatusTip] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormat(initialFormat);
    setAnnualPageIdx(0);
    setPrivacy(createDefaultReportPosterPrivacy());
    setPhotoPickerOpen(false);
    setStatusTip(null);
  }, [open, initialFormat]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      if (photoPickerOpen) setPhotoPickerOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, photoPickerOpen, onClose]);

  const activeReport = format === 'annual' ? annualReport : monthlyReport;
  const activePref = format === 'annual' ? annualPref : monthlyPref;

  // If user explicitly toggles "showPhotos" ON inside poster studio, use their cover or fall back to recommended photo
  const effectivePref = useMemo<ReportPeriodPref | undefined>(() => {
    if (!privacy.showPhotos) return activePref;
    if (activePref?.coverEntryId === null && activeReport.defaultCoverEntry) {
      return { ...activePref, coverEntryId: activeReport.defaultCoverEntry.id };
    }
    return activePref;
  }, [activePref, activeReport.defaultCoverEntry, privacy.showPhotos]);

  const monthlyPayload = useMemo(
    () => buildMonthlyPosterPayload(monthlyReport, privacy, format === 'monthly' ? effectivePref : monthlyPref),
    [monthlyReport, privacy, format, effectivePref, monthlyPref]
  );

  const annualPayload = useMemo(
    () => buildAnnualPosterPayload(annualReport, privacy, format === 'annual' ? effectivePref : annualPref),
    [annualReport, privacy, format, effectivePref, annualPref]
  );

  const annualPages = annualPayload.pages;
  const safeAnnualIdx = Math.min(annualPageIdx, Math.max(0, annualPages.length - 1));
  const currentAnnualPageId: AnnualPosterPageId = annualPages[safeAnnualIdx] ?? 'cover';

  useEffect(() => {
    if (!open) return;
    if (activeReport.totalBowls === 0) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    setRendering(true);

    const task =
      format === 'monthly'
        ? renderMonthlyReportPoster(monthlyPayload, monthlyLayout)
        : renderAnnualReportPosterPage(annualPayload, currentAnnualPageId, annualLayout);

    task
      .then((res) => {
        if (cancelled) return;
        setPreviewUrl(res.dataUrl);
        setMissingPhotoCount(res.missingPhotoCount);
        setUsedScale(res.usedScale);
      })
      .catch(() => {
        if (cancelled) return;
        setStatusTip('海报生成失败，请试着关闭照片或切换布局后重试');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    activeReport.totalBowls,
    format,
    monthlyPayload,
    monthlyLayout,
    annualPayload,
    currentAnnualPageId,
    annualLayout,
  ]);

  if (!open) return null;

  const ios = isIosDevice();
  const hasAnyPhoto = activeReport.entriesWithPhotos.length > 0;
  const hasSpending = !activeReport.spending.hideCard;
  const titleTooLong = Array.from(privacy.customTitle.trim()).length > MAX_POSTER_TITLE_CHARS;
  const anyOptionalOn =
    privacy.showShops || privacy.showSpending || privacy.showPhotos || privacy.showCustomNote;
  const defaultTitlePlaceholder =
    format === 'monthly'
      ? `${monthlyReport.chineseMonth}的 ${monthlyReport.totalBowls} 碗面`
      : `${annualReport.year} · ${annualReport.totalBowls} 碗热气`;

  const handleSwitchFormat = (next: 'monthly' | 'annual') => {
    if (next === format) return;
    if (next === 'monthly' && monthlyReport.totalBowls === 0) {
      onShowToast('当前月份暂无有效记录，无法生成月度海报');
      return;
    }
    if (next === 'annual' && annualReport.totalBowls === 0) {
      onShowToast('当前年份暂无有效记录，无法生成年度海报');
      return;
    }
    setFormat(next);
    setAnnualPageIdx(0);
    setPrivacy(createDefaultReportPosterPrivacy());
    setStatusTip(null);
    onChangeFormat(next);
  };

  const handleHideAll = () => {
    setPrivacy((prev) => ({
      ...prev,
      showShops: false,
      showSpending: false,
      showPhotos: false,
      showCustomNote: false,
    }));
    setStatusTip('已全部隐藏可选字段，当前仅显示标题、计数、偏爱风味与插画');
  };

  const handleShareCurrent = async () => {
    if (!previewUrl || rendering || exportingAll) return;
    const filename =
      format === 'monthly'
        ? `men-note-monthly-${monthlyReport.periodKey}-${monthlyLayout}.png`
        : `men-note-annual-${annualReport.year}-p${safeAnnualIdx + 1}-${currentAnnualPageId}.png`;
    const title = format === 'monthly' ? monthlyPayload.title : annualPayload.title;
    const result = await shareOrDownloadPoster(previewUrl, title, filename);
    if (result === 'shared') {
      // PRD §7.3: Record as initiated share only — never claim it was sent!
      setStatusTip('已发起系统分享（可在系统面板中选择保存或发送，不会改变面友评价可见性）');
    } else if (result === 'cancelled') {
      setStatusTip('已取消分享，仍停留在当前预览');
    } else if (result === 'downloaded') {
      setStatusTip('已下载当前页 PNG（纯本地绘制，预览与导出完全一致）');
    } else {
      setStatusTip('当前浏览器不支持直接分享，请长按上方海报图片「存储到“照片”」');
    }
  };

  const handleExportAllAnnualPages = async () => {
    if (format !== 'annual' || annualPages.length <= 1 || exportingAll) return;
    setStatusTip(null);
    try {
      let exported = 0;
      for (let i = 0; i < annualPages.length; i++) {
        const pid = annualPages[i];
        setExportingAll(`正在导出 ${i + 1}/${annualPages.length}…`);
        const res =
          i === safeAnnualIdx && previewUrl
            ? { dataUrl: previewUrl }
            : await renderAnnualReportPosterPage(annualPayload, pid, annualLayout);
        const filename = `men-note-annual-${annualReport.year}-p${i + 1}-${pid}.png`;
        const outcome = await shareOrDownloadPoster(res.dataUrl, annualPayload.title, filename);
        if (outcome === 'cancelled') {
          setStatusTip(`已取消逐页导出（已发起/保存 ${exported} 张），仍保留在当前预览`);
          return;
        }
        if (outcome === 'fallback') {
          setStatusTip('当前环境需逐张长按上方海报保存，可切换页签后依次存储');
          return;
        }
        exported += 1;
        await new Promise((r) => window.setTimeout(r, 180));
      }
      setStatusTip(`已完成全部 ${exported} 页年度海报的${ios ? '分享发起' : '本地下载'}`);
    } catch {
      setStatusTip('逐页导出中途遇到问题，请稍后重试或单页保存');
    } finally {
      setExportingAll(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[62] flex justify-center bg-[#3B2F2A]/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="报告分享工坊"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0]">
        {/* Header */}
        <header className="shrink-0 bg-[#FFFDF9]/95 border-b border-[#EAE0D2] px-4 py-3 safe-top flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles size={16} className="text-[#E47D55] shrink-0" />
            <h2 className="font-serif-jp text-[15.5px] font-bold text-[#3B2F2A] truncate">
              报告分享工坊
            </h2>
          </div>

          <div className="flex items-center gap-0.5 rounded-full bg-[#F2EAE0] p-0.5 border border-[#EAE0D2]">
            <button
              type="button"
              disabled={monthlyReport.totalBowls === 0}
              onClick={() => handleSwitchFormat('monthly')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-40 ${
                format === 'monthly' ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#7D6D63]'
              }`}
            >
              月度 3:4
            </button>
            <button
              type="button"
              disabled={annualReport.totalBowls === 0}
              onClick={() => handleSwitchFormat('annual')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-40 ${
                format === 'annual' ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#7D6D63]'
              }`}
            >
              年度 9:16
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭报告分享工坊"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53] shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
          {/* Privacy Assurance Banner */}
          <div className="rounded-2xl bg-[#EEF4EE]/85 border border-[#CBE0CD] px-3 py-2 flex items-start gap-2 text-[11px] text-[#3F6343] leading-relaxed">
            <ShieldCheck size={14} className="shrink-0 mt-0.5 text-[#4E7552]" />
            <span>
              默认仅展示标题、计数、偏爱风味与插画；店名、金额、照片需手动开启，地址、坐标、账号、同行人与原始日记永不写入海报。生成海报不会改变面友评价可见性。
            </span>
          </div>

          {/* Preview Stage */}
          <div className="flex flex-col items-center">
            <div className="relative w-full flex items-center justify-center min-h-[280px]">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt={format === 'monthly' ? '月度手账海报预览' : '年度回忆海报预览'}
                  className={`max-h-[44dvh] w-auto rounded-2xl shadow-[0_12px_32px_rgba(59,47,42,0.18)] border border-[#EAE0D2] transition-opacity ${
                    rendering ? 'opacity-55' : 'opacity-100'
                  }`}
                />
              ) : (
                <div className="w-56 h-72 rounded-2xl bg-[#F2EAE0] animate-pulse flex items-center justify-center text-xs text-[#8C7C72]">
                  正在本地绘制海报…
                </div>
              )}

              {format === 'annual' && annualPages.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={safeAnnualIdx === 0}
                    onClick={() => setAnnualPageIdx((i) => Math.max(0, i - 1))}
                    aria-label="上一页海报"
                    className="absolute left-0 w-9 h-9 rounded-full bg-[#FFFDF9]/92 border border-[#EAE0D2] shadow-xs flex items-center justify-center text-[#3B2F2A] disabled:opacity-30"
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button
                    type="button"
                    disabled={safeAnnualIdx >= annualPages.length - 1}
                    onClick={() => setAnnualPageIdx((i) => Math.min(annualPages.length - 1, i + 1))}
                    aria-label="下一页海报"
                    className="absolute right-0 w-9 h-9 rounded-full bg-[#FFFDF9]/92 border border-[#EAE0D2] shadow-xs flex items-center justify-center text-[#3B2F2A] disabled:opacity-30"
                  >
                    <ChevronRight size={17} />
                  </button>
                </>
              )}
            </div>

            {format === 'annual' && annualPages.length > 1 && (
              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap justify-center">
                {annualPages.map((pid, idx) => {
                  const active = idx === safeAnnualIdx;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => setAnnualPageIdx(idx)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold border ${
                        active
                          ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                          : 'bg-[#FFFDF9] text-[#6B5B53] border-[#EAE0D2]'
                      }`}
                    >
                      {idx + 1}. {ANNUAL_PAGE_META[pid].shortLabel}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="mt-1.5 text-[10.5px] text-[#8C7C72] text-center">
              {usedScale < 1
                ? `已自动调整输出比例（${Math.round(usedScale * 100)}%）以确保流畅导出 · 所见即所得`
                : '纯本地 Canvas 绘制 · 预览与导出完全一致'}
            </p>
          </div>

          {/* Missing / Offline Photo Explicit Prompt */}
          {missingPhotoCount > 0 && privacy.showPhotos && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3 space-y-2 text-xs text-[#8A5A12]">
              <div className="flex items-start gap-1.5 font-semibold">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#C07A1C]" />
                <span>有 {missingPhotoCount} 张照片离线或暂不可用，当前预览已临时以手绘替代。</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPhotoPickerOpen(true)}
                  className="rounded-full bg-[#FFFDF9] border border-[#E6C98F] px-3 py-1 text-[11px] font-bold text-[#7A5210]"
                >
                  替换照片
                </button>
                <button
                  type="button"
                  onClick={() => setPrivacy((p) => ({ ...p, showPhotos: false }))}
                  className="rounded-full bg-[#7A5210] px-3 py-1 text-[11px] font-bold text-[#FFFDF9]"
                >
                  改用插画
                </button>
              </div>
            </div>
          )}

          {statusTip && (
            <div className="rounded-2xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2 text-[11.5px] text-[#4E7552] flex items-center gap-1.5">
              <Check size={14} className="shrink-0" />
              <span>{statusTip}</span>
            </div>
          )}

          {/* Layout Switcher */}
          <div className="grid grid-cols-2 gap-2">
            {(format === 'monthly' ? MONTHLY_LAYOUTS : ANNUAL_LAYOUTS).map((tpl) => {
              const active =
                format === 'monthly' ? monthlyLayout === tpl.id : annualLayout === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    if (format === 'monthly') setMonthlyLayout(tpl.id as MonthlyPosterLayout);
                    else setAnnualLayout(tpl.id as AnnualPosterLayout);
                  }}
                  className={`rounded-2xl py-2 px-3 border text-left transition-all ${
                    active
                      ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
                      : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#5A4B43]'
                  }`}
                >
                  <div className="text-xs font-bold">{tpl.label}</div>
                  <div className="text-[10px] opacity-75">{tpl.desc}</div>
                </button>
              );
            })}
          </div>

          {/* Privacy Field Toggles */}
          <section className="paper-card rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#3B2F2A]">自选公开字段</span>
              <button
                type="button"
                disabled={!anyOptionalOn}
                onClick={handleHideAll}
                className="inline-flex items-center gap-1 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-2.5 py-1 text-[10.5px] font-bold text-[#6B5B53] disabled:opacity-40"
              >
                <EyeOff size={11} />
                全部隐藏
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <ToggleChip
                label={format === 'annual' ? '店名与城市' : '显示店名'}
                checked={privacy.showShops}
                onClick={() => setPrivacy((p) => ({ ...p, showShops: !p.showShops }))}
              />
              {hasSpending && (
                <ToggleChip
                  label="显示金额"
                  checked={privacy.showSpending}
                  onClick={() => setPrivacy((p) => ({ ...p, showSpending: !p.showSpending }))}
                />
              )}
              <ToggleChip
                label={hasAnyPhoto ? '显示照片' : '暂无照片'}
                checked={privacy.showPhotos}
                disabled={!hasAnyPhoto}
                onClick={() => setPrivacy((p) => ({ ...p, showPhotos: !p.showPhotos }))}
              />
              <ToggleChip
                label="手选附言"
                checked={privacy.showCustomNote}
                onClick={() => setPrivacy((p) => ({ ...p, showCustomNote: !p.showCustomNote }))}
              />
              <ToggleChip
                label="手账印记"
                checked={privacy.showWatermark}
                onClick={() => setPrivacy((p) => ({ ...p, showWatermark: !p.showWatermark }))}
              />
            </div>

            {privacy.showPhotos && hasAnyPhoto && (
              <button
                type="button"
                onClick={() => setPhotoPickerOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#C65B32]"
              >
                <ImageIcon size={12} />
                更换封面照片
              </button>
            )}

            {/* Custom Short Title */}
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="report-poster-title" className="font-semibold text-[#6B5B53]">
                  自定义标题（选填）
                </label>
                <span className={`font-mono-receipt ${titleTooLong ? 'text-[#C65B32] font-bold' : 'text-[#9A8B81]'}`}>
                  {Array.from(privacy.customTitle.trim()).length}/{MAX_POSTER_TITLE_CHARS}
                </span>
              </div>
              <input
                id="report-poster-title"
                type="text"
                value={privacy.customTitle}
                onChange={(e) => setPrivacy((p) => ({ ...p, customTitle: e.target.value }))}
                placeholder={defaultTitlePlaceholder}
                className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
              />
              {titleTooLong && (
                <p className="text-[10.5px] text-[#C65B32]">
                  标题超过 {MAX_POSTER_TITLE_CHARS} 字，已自动缩小排版，建议换个更短的标题。
                </p>
              )}
            </div>

            {/* Opt-in Custom Short Note (NEVER auto-filled from raw diary) */}
            {privacy.showCustomNote && (
              <div className="pt-1 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="report-poster-note" className="font-semibold text-[#6B5B53]">
                    附言文字（不会自动填入私人日记）
                  </label>
                  <span className="font-mono-receipt text-[#9A8B81]">
                    {privacy.customNote.length}/{MAX_POSTER_NOTE_CHARS}
                  </span>
                </div>
                <textarea
                  id="report-poster-note"
                  rows={2}
                  maxLength={MAX_POSTER_NOTE_CHARS}
                  value={privacy.customNote}
                  onChange={(e) => setPrivacy((p) => ({ ...p, customNote: e.target.value }))}
                  placeholder="写一句想分享给朋友或留给自己的短句…"
                  className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55] resize-none"
                />
                {format === 'annual' && annualPref?.nextYearWish && (
                  <button
                    type="button"
                    onClick={() =>
                      setPrivacy((p) => ({
                        ...p,
                        customNote: `来年想吃：${annualPref.nextYearWish}`.slice(0, MAX_POSTER_NOTE_CHARS),
                      }))
                    }
                    className="rounded-full bg-[#FDF0E9] border border-[#F4C8B3] px-2.5 py-1 text-[10.5px] font-semibold text-[#C65B32]"
                  >
                    + 填入「来年想吃的面」
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Bottom Export Bar */}
        <div className="shrink-0 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] px-4 pt-2.5 pb-3.5 safe-bottom space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!previewUrl || rendering || Boolean(exportingAll)}
              onClick={handleShareCurrent}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#E47D55] py-3 text-[13.5px] font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.3)] disabled:opacity-50 active:scale-[0.98]"
            >
              {ios ? <Share2 size={16} /> : <Download size={16} />}
              <span>
                {format === 'annual' && annualPages.length > 1
                  ? `${ios ? '分享' : '保存'}当前页 (${safeAnnualIdx + 1}/${annualPages.length})`
                  : ios
                    ? '保存 / 分享海报'
                    : '下载 PNG 海报'}
              </span>
            </button>

            {format === 'annual' && annualPages.length > 1 && (
              <button
                type="button"
                disabled={rendering || Boolean(exportingAll)}
                onClick={handleExportAllAnnualPages}
                className="shrink-0 inline-flex items-center justify-center gap-1 rounded-2xl bg-[#3B2F2A] px-3.5 py-3 text-xs font-bold text-[#FFFDF9] disabled:opacity-50 active:scale-95"
              >
                {exportingAll ? <Loader2 size={14} className="animate-spin" /> : <Layers size={14} />}
                <span>{exportingAll ?? `逐页导出 ${annualPages.length} 张`}</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Cover Photo Picker */}
        {photoPickerOpen && (
          <div className="absolute inset-0 z-[65] bg-[#3B2F2A]/45 backdrop-blur-[2px] flex items-end justify-center">
            <div className="w-full max-h-[68dvh] bg-[#FFFDF9] rounded-t-[24px] border-t border-[#EAE0D2] flex flex-col animate-sheet-up">
              <div className="px-4 py-3 border-b border-[#EAE0D2] flex items-center justify-between">
                <h3 className="font-serif-jp text-sm font-bold text-[#3B2F2A]">选择海报封面照片</h3>
                <button
                  type="button"
                  onClick={() => setPhotoPickerOpen(false)}
                  aria-label="关闭照片选择"
                  className="w-8 h-8 rounded-full bg-[#FAF6F0] flex items-center justify-center text-[#6B5B53]"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5 grid grid-cols-2 gap-2.5 safe-bottom">
                {activeReport.entriesWithPhotos.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={async () => {
                      await onSavePref(activeReport.periodKey, { coverEntryId: entry.id, coverPhotoIndex: 0 });
                      setPrivacy((p) => ({ ...p, showPhotos: true }));
                      setPhotoPickerOpen(false);
                    }}
                    className="rounded-2xl overflow-hidden border border-[#EAE0D2] text-left bg-[#FAF6F0]"
                  >
                    <div className="aspect-square bg-[#F2EAE0]">
                      <AuthImage
                        src={entry.photos[0]}
                        alt={entry.noodleName}
                        fallbackText="缺图"
                        className="w-full h-full object-cover !text-[9.5px]"
                      />
                    </div>
                    <div className="p-2">
                      <div className="text-xs font-bold text-[#3B2F2A] truncate">{entry.noodleName}</div>
                      <div className="text-[10px] text-[#8C7C72]">{entry.eatenAt}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ToggleChip: React.FC<{
  label: string;
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
}> = ({ label, checked, disabled, onClick }) => (
  <button
    type="button"
    disabled={disabled}
    aria-pressed={checked}
    onClick={onClick}
    className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold border transition-colors disabled:opacity-40 ${
      checked
        ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
        : 'bg-[#FAF6F0] text-[#7D6D63] border-[#EAE0D2]'
    }`}
  >
    {checked ? '✓ ' : ''}
    {label}
  </button>
);
