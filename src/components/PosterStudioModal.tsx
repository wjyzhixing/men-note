import React, { useEffect, useState } from 'react';
import { Check, Download, Share2, Sparkles, X } from 'lucide-react';
import type { NoodleEntry, PosterOptions, PosterTemplateId } from '../types/noodle';
import { renderPosterDataUrl } from '../utils/posterRenderer';
import { isIosDevice, shareOrDownloadPoster } from '../utils/ios';

interface PosterStudioModalProps {
  entry: NoodleEntry | null;
  onClose: () => void;
}

const TEMPLATES: { id: PosterTemplateId; name: string; ratio: string }[] = [
  { id: 'journal', name: '花束手账', ratio: '3:4 小红书' },
  { id: 'receipt', name: '面馆小票', ratio: '复古清单' },
  { id: 'polaroid', name: '极简拍立得', ratio: '9:16 朋友圈' },
];

export const PosterStudioModal: React.FC<PosterStudioModalProps> = ({ entry, onClose }) => {
  const [options, setOptions] = useState<PosterOptions>({
    template: 'journal',
    showPrice: true,
    showShop: true,
    showWatermark: true,
  });
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [statusTip, setStatusTip] = useState<string | null>(null);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    setRendering(true);
    setStatusTip(null);

    renderPosterDataUrl(entry, options)
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setStatusTip('海报生成遇到了一点小问题，请重试');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [entry, options]);

  if (!entry) return null;

  const ios = isIosDevice();

  const handleSaveOrShare = async () => {
    if (!dataUrl) return;
    const filename = `men-note-${entry.eatenAt}-${options.template}.png`;
    const result = await shareOrDownloadPoster(dataUrl, entry.noodleName, filename);
    if (result === 'shared') {
      setStatusTip('已唤起系统分享面板，可直接存相册或发小红书！');
    } else if (result === 'downloaded') {
      setStatusTip('高清打卡海报已保存到本地～');
    } else if (result === 'fallback') {
      setStatusTip('长按上方海报图片即可直接「存储到“照片”」哦');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-center bg-[#3B2F2A]/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="生成打卡海报"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] h-[100dvh] bg-[#FAF6F0]">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between px-4 py-3 bg-[#FFFDF9]/95 border-b border-[#EAE0D2] safe-top">
          <div className="flex items-center gap-1.5">
            <Sparkles size={16} className="text-[#E47D55]" />
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">打卡海报工坊</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭海报工坊"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        {/* Poster Preview Area */}
        <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col items-center">
          <div className="w-full flex items-center justify-center min-h-[340px]">
            {dataUrl ? (
              <img
                src={dataUrl}
                alt={`${entry.noodleName} 打卡海报`}
                className={`max-h-[54dvh] w-auto rounded-2xl shadow-[0_12px_34px_rgba(59,47,42,0.18)] border border-[#EAE0D2] transition-opacity ${
                  rendering ? 'opacity-60' : 'opacity-100'
                }`}
              />
            ) : (
              <div className="w-64 h-80 rounded-2xl bg-[#F2EAE0] animate-pulse flex items-center justify-center text-xs text-[#8C7C72]">
                正在手绘海报中…
              </div>
            )}
          </div>

          <p className="mt-2.5 text-[11px] text-[#8C7C72]">
            {ios ? '提示：点击下方按钮分享，或直接长按海报存储到相册' : '2x 高清 PNG · 纯本地绘制不上传云端'}
          </p>

          {statusTip && (
            <div className="mt-2 rounded-full bg-[#EEF4EE] border border-[#CBE0CD] px-3.5 py-1 text-[11.5px] text-[#4E7552] inline-flex items-center gap-1">
              <Check size={13} />
              {statusTip}
            </div>
          )}

          {/* Template Selector */}
          <div className="w-full mt-4 grid grid-cols-3 gap-2">
            {TEMPLATES.map((tpl) => {
              const active = options.template === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setOptions((prev) => ({ ...prev, template: tpl.id }))}
                  className={`rounded-2xl py-2.5 px-2 text-center border transition-all active:scale-95 ${
                    active
                      ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32] shadow-xs'
                      : 'bg-[#FFFDF9] border-[#EAE0D2] text-[#6B5B53]'
                  }`}
                >
                  <div className="text-xs font-bold">{tpl.name}</div>
                  <div className="text-[10px] opacity-75 mt-0.5">{tpl.ratio}</div>
                </button>
              );
            })}
          </div>

          {/* Toggle switches */}
          <div className="w-full mt-3 flex items-center justify-center flex-wrap gap-2">
            {(
              [
                ['showShop', '显示店名'],
                ['showPrice', '显示价格'],
                ['showWatermark', '显示手账印记'],
              ] as [keyof Omit<PosterOptions, 'template'>, string][]
            ).map(([key, label]) => {
              const checked = options[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOptions((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className={`rounded-full px-3 py-1.5 text-xs border transition-colors ${
                    checked
                      ? 'bg-[#3B2F2A] text-[#FFFDF9] border-[#3B2F2A]'
                      : 'bg-[#FFFDF9] text-[#8C7C72] border-[#EAE0D2]'
                  }`}
                >
                  {checked ? '✓ ' : ''}
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="shrink-0 px-4 pt-2.5 pb-4 bg-[#FFFDF9]/95 border-t border-[#EAE0D2] safe-bottom">
          <button
            type="button"
            onClick={handleSaveOrShare}
            disabled={!dataUrl || rendering}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {ios ? <Share2 size={18} /> : <Download size={18} />}
            <span>{ios ? '保存 / 分享到小红书或朋友圈' : '下载高清打卡海报'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
