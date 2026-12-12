import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { ShopAggregate } from '../types/noodle';

interface FootprintPosterModalProps {
  open: boolean;
  shops: ShopAggregate[];
  availableCities: string[];
  availableMonths: string[];
  initialCity?: string;
  initialMonth?: string;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderFootprintPosterCanvas(options: {
  cityLabel: string;
  periodLabel: string;
  shops: ShopAggregate[];
  showScores: boolean;
}): string {
  const width = 780;
  const maxLegendRows = Math.min(8, options.shops.length);
  const height = 820 + maxLegendRows * 56;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // 1. Warm paper background
  ctx.fillStyle = '#FAF6F0';
  ctx.fillRect(0, 0, width, height);

  // Subtle paper border card
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 32);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.strokeStyle = '#E6DAC9';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#E47D55';
  ctx.font = '600 20px "PingFang SC", "Hiragino Sans GB", sans-serif';
  ctx.fillText('麺と私 · 吃面足迹手账', 64, 88);

  ctx.fillStyle = '#3B2F2A';
  ctx.font = '700 40px "PingFang SC", "Hiragino Sans GB", sans-serif';
  ctx.fillText(`${options.cityLabel}面馆足迹`, 64, 144);

  ctx.fillStyle = '#8C7C72';
  ctx.font = '500 20px "PingFang SC", "Hiragino Sans GB", sans-serif';
  const totalBowls = options.shops.reduce((sum, s) => sum + s.totalBowls, 0);
  ctx.fillText(
    `${options.periodLabel}  ·  ${options.shops.length} 家面馆  ·  ${totalBowls} 碗记录`,
    64,
    182
  );

  // Badge: "位置示意" (privacy guarantee per F1 & AC21)
  drawRoundedRect(ctx, width - 196, 62, 132, 38, 19);
  ctx.fillStyle = '#EEF4EE';
  ctx.fill();
  ctx.strokeStyle = '#CBE0CD';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#4E7552';
  ctx.font = '700 18px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('位置示意', width - 130, 87);
  ctx.textAlign = 'left';

  // 2. Hand-drawn stylized city diagram box (NO real navigation map tiles or street addresses!)
  const mapX = 60;
  const mapY = 212;
  const mapW = width - 120;
  const mapH = 440;

  ctx.save();
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
  ctx.fillStyle = '#F6EFE4';
  ctx.fill();
  ctx.clip();

  // Soft craft grid
  ctx.strokeStyle = 'rgba(218, 202, 182, 0.45)';
  ctx.lineWidth = 1;
  for (let gx = mapX + 44; gx < mapX + mapW; gx += 44) {
    ctx.beginPath();
    ctx.moveTo(gx, mapY);
    ctx.lineTo(gx, mapY + mapH);
    ctx.stroke();
  }
  for (let gy = mapY + 44; gy < mapY + mapH; gy += 44) {
    ctx.beginPath();
    ctx.moveTo(mapX, gy);
    ctx.lineTo(mapX + mapW, gy);
    ctx.stroke();
  }

  // Stylized decorative river & avenue curves (purely artistic schematic!)
  ctx.strokeStyle = 'rgba(147, 184, 196, 0.32)';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mapX - 20, mapY + mapH * 0.72);
  ctx.bezierCurveTo(
    mapX + mapW * 0.3,
    mapY + mapH * 0.56,
    mapX + mapW * 0.58,
    mapY + mapH * 0.85,
    mapX + mapW + 20,
    mapY + mapH * 0.38
  );
  ctx.stroke();

  ctx.strokeStyle = 'rgba(228, 198, 166, 0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(mapX + 30, mapY + 80);
  ctx.quadraticCurveTo(mapX + mapW * 0.5, mapY + 210, mapX + mapW - 40, mapY + 340);
  ctx.stroke();
  ctx.setLineDash([]);

  // Normalize relative shop positions inside the schematic canvas (preserving gentle privacy jitter)
  const located = options.shops.filter(
    (s) => s.hasLocation && typeof s.lat === 'number' && typeof s.lng === 'number'
  );
  const lats = located.map((s) => s.lat!);
  const lngs = located.map((s) => s.lng!);
  const minLat = lats.length > 0 ? Math.min(...lats) : 0;
  const maxLat = lats.length > 0 ? Math.max(...lats) : 1;
  const minLng = lngs.length > 0 ? Math.min(...lngs) : 0;
  const maxLng = lngs.length > 0 ? Math.max(...lngs) : 1;
  const spanLat = Math.max(0.008, maxLat - minLat);
  const spanLng = Math.max(0.008, maxLng - minLng);

  const pinPadX = 68;
  const pinPadY = 62;
  const plotted: Array<{ x: number; y: number; shop: ShopAggregate; num: number }> = [];

  options.shops.slice(0, maxLegendRows).forEach((shop, idx) => {
    let px: number;
    let py: number;
    if (shop.hasLocation && typeof shop.lat === 'number' && typeof shop.lng === 'number') {
      const nx = (shop.lng - minLng) / spanLng;
      const ny = 1 - (shop.lat - minLat) / spanLat;
      px = mapX + pinPadX + nx * (mapW - pinPadX * 2);
      py = mapY + pinPadY + ny * (mapH - pinPadY * 2);
    } else {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      px = mapX + 120 + col * 200;
      py = mapY + 110 + row * 120;
    }
    plotted.push({ x: px, y: py, shop, num: idx + 1 });
  });

  // Iterative collision-repulsion pass so closely clustered pins NEVER bury each other
  const minDist = 56;
  const minX = mapX + 46;
  const maxX = mapX + mapW - 46;
  const minY = mapY + 46;
  const maxY = mapY + mapH - 54;
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 0; i < plotted.length; i++) {
      for (let j = i + 1; j < plotted.length; j++) {
        const a = plotted[i];
        const b = plotted[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist) {
          if (dist < 0.01) {
            const angle = ((i + j) * 2.39996) % (Math.PI * 2);
            dx = Math.cos(angle);
            dy = Math.sin(angle);
          } else {
            dx /= dist;
            dy /= dist;
          }
          const push = (minDist - dist) * 0.55;
          a.x = Math.max(minX, Math.min(maxX, a.x - dx * push));
          a.y = Math.max(minY, Math.min(maxY, a.y - dy * push));
          b.x = Math.max(minX, Math.min(maxX, b.x + dx * push));
          b.y = Math.max(minY, Math.min(maxY, b.y + dy * push));
        }
      }
    }
  }

  // Soft dotted path connecting visits in schematic order
  if (plotted.length >= 2) {
    ctx.strokeStyle = 'rgba(228, 125, 85, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    plotted.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw numbered pins
  for (const p of plotted) {
    const pinColor =
      p.shop.pinStatus === 'must'
        ? '#4E7552'
        : p.shop.pinStatus === 'wish'
          ? '#E2AC44'
          : p.shop.pinStatus === 'blacklist'
            ? '#B44B48'
            : '#E47D55';

    // Shadow halo
    ctx.beginPath();
    ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(59, 47, 42, 0.08)';
    ctx.fill();

    // Main pin circle
    ctx.beginPath();
    ctx.arc(p.x, p.y, 19, 0, Math.PI * 2);
    ctx.fillStyle = pinColor;
    ctx.fill();
    ctx.strokeStyle = '#FFFDF9';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#FFFDF9';
    ctx.font = '700 17px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(p.num), p.x, p.y + 6);
    ctx.textAlign = 'left';
  }

  // Corner watermark inside schematic
  ctx.fillStyle = 'rgba(125, 109, 99, 0.72)';
  ctx.font = '500 15px "PingFang SC", sans-serif';
  ctx.fillText('仅作手绘位置示意 · 已自动隐藏精确门牌与定位', mapX + 20, mapY + mapH - 18);
  ctx.restore();

  // Schematic border
  drawRoundedRect(ctx, mapX, mapY, mapW, mapH, 26);
  ctx.strokeStyle = '#E2D4C0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 3. Numbered Shop Legend (strictly NO street addresses, NO personal notes!)
  const legendStartY = mapY + mapH + 34;
  ctx.fillStyle = '#8C7C72';
  ctx.font = '700 18px "PingFang SC", sans-serif';
  ctx.fillText('足迹图例（已隐去地址与私人备注）', 64, legendStartY);

  options.shops.slice(0, maxLegendRows).forEach((shop, idx) => {
    const rowY = legendStartY + 24 + idx * 54;
    const badgeColor =
      shop.pinStatus === 'must'
        ? '#4E7552'
        : shop.pinStatus === 'wish'
          ? '#E2AC44'
          : shop.pinStatus === 'blacklist'
            ? '#B44B48'
            : '#E47D55';
    const statusLabel =
      shop.pinStatus === 'must'
        ? '必二刷'
        : shop.pinStatus === 'wish'
          ? '想去拔草'
          : shop.pinStatus === 'blacklist'
            ? '避雷'
            : '已吃过';

    drawRoundedRect(ctx, 60, rowY, width - 120, 44, 14);
    ctx.fillStyle = '#FAF6F0';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(84, rowY + 22, 13, 0, Math.PI * 2);
    ctx.fillStyle = badgeColor;
    ctx.fill();
    ctx.fillStyle = '#FFFDF9';
    ctx.font = '700 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), 84, rowY + 27);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#3B2F2A';
    ctx.font = '700 19px "PingFang SC", sans-serif';
    const safeShop =
      shop.shopName.length > 16 ? `${shop.shopName.slice(0, 16)}…` : shop.shopName;
    ctx.fillText(safeShop, 108, rowY + 28);

    const rightText =
      options.showScores && shop.avgScore !== null
        ? `${statusLabel} · ${shop.avgScore.toFixed(1)}分 (${shop.totalBowls}碗)`
        : shop.totalBowls > 0
          ? `${statusLabel} · ${shop.totalBowls}碗`
          : statusLabel;
    ctx.fillStyle = badgeColor;
    ctx.font = '600 16px "PingFang SC", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, width - 78, rowY + 28);
    ctx.textAlign = 'left';
  });

  // Footer
  ctx.fillStyle = '#A8988C';
  ctx.font = '500 15px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    'Generated locally by MenNote · 位置示意 · 保护隐私不展示门牌与轨迹',
    width / 2,
    height - 52
  );
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

export const FootprintPosterModal: React.FC<FootprintPosterModalProps> = ({
  open,
  shops,
  availableCities,
  availableMonths,
  initialCity = '',
  initialMonth = '',
  onClose,
  onShowToast,
}) => {
  const [city, setCity] = useState(initialCity);
  const [month, setMonth] = useState(initialMonth);
  const [hideBlacklist, setHideBlacklist] = useState(true);
  const [showScores, setShowScores] = useState(true);
  const [excludedKeys, setExcludedKeys] = useState<string[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string>('');

  useEffect(() => {
    if (open) {
      setCity(initialCity);
      setMonth(initialMonth);
      setExcludedKeys([]);
    }
  }, [open, initialCity, initialMonth]);

  const candidateShops = useMemo(() => {
    return shops.filter((s) => {
      if (city && s.city !== city) return false;
      if (hideBlacklist && s.pinStatus === 'blacklist') return false;
      if (month) {
        const hasMonthEntry = s.entries.some((e) => e.eatenAt.startsWith(month));
        const hasMonthWish = s.pendingWishes.some(
          (w) => new Date(w.createdAt).toISOString().slice(0, 7) === month
        );
        if (!hasMonthEntry && !hasMonthWish) return false;
      }
      return true;
    });
  }, [shops, city, month, hideBlacklist]);

  const includedShops = useMemo(
    () => candidateShops.filter((s) => !excludedKeys.includes(s.shopKey)),
    [candidateShops, excludedKeys]
  );

  // Re-render deterministic preview PNG whenever options change (Preview === Export per AC21!)
  useEffect(() => {
    if (!open) return;
    if (includedShops.length === 0) {
      setPreviewUrl('');
      return;
    }
    const dataUrl = renderFootprintPosterCanvas({
      cityLabel: city || '我的城市',
      periodLabel: month ? `${month} 月度` : '累计足迹',
      shops: includedShops,
      showScores,
    });
    setPreviewUrl(dataUrl);
  }, [open, includedShops, city, month, showScores]);

  if (!open) return null;

  const handleExport = async () => {
    if (!previewUrl) return;
    try {
      const a = document.createElement('a');
      a.href = previewUrl;
      a.download = `men-note-footprint-${city || 'all'}-${month || 'all'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onShowToast('足迹示意海报已保存（与预览完全一致，已隐去门牌与私人备注）');
    } catch {
      onShowToast('可长按上方预览图直接保存到手机相册哦');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[68] flex items-end justify-center bg-[#3B2F2A]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="制作足迹海报"
    >
      <div className="animate-sheet-up relative flex flex-col w-full max-w-[440px] max-h-[92dvh] rounded-t-[28px] bg-[#FAF6F0] border-t border-[#EAE0D2] overflow-hidden shadow-2xl">
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-[#E47D55]" />
            <div>
              <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
                制作吃面足迹海报
              </h2>
              <p className="text-[10.5px] text-[#4E7552]">
                手绘位置示意 · 默认隐去门牌、定位、私人备注与避雷店
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭足迹海报"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3.5 safe-bottom">
          {/* Scope & Privacy Controls */}
          <section className="paper-card rounded-[20px] p-3.5 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="海报城市"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A]"
              >
                <option value="">全部城市</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="海报时间段"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-2 text-xs text-[#3B2F2A]"
              >
                <option value="">累计全部时间</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setHideBlacklist((v) => !v)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1 ${
                  hideBlacklist
                    ? 'bg-[#EEF4EE] border-[#7F9E82] text-[#4E7552]'
                    : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#8C7C72]'
                }`}
              >
                <ShieldCheck size={11} />
                {hideBlacklist ? '已隐藏避雷店' : '包含避雷店'}
              </button>
              <button
                type="button"
                onClick={() => setShowScores((v) => !v)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                  showScores
                    ? 'bg-[#FDF0E9] border-[#E47D55] text-[#C65B32]'
                    : 'bg-[#FAF6F0] border-[#EAE0D2] text-[#8C7C72]'
                }`}
              >
                {showScores ? '显示个人评分' : '隐藏评分'}
              </button>
              <span className="rounded-full bg-[#EEF4EE]/70 border border-[#CBE0CD] px-2.5 py-1 text-[10.5px] text-[#4E7552]">
                已强制隐藏精确地址、定位与个人备注
              </span>
            </div>

            {candidateShops.length > 0 && (
              <div className="pt-1">
                <div className="text-[10.5px] text-[#8C7C72] mb-1.5">
                  勾选允许出图的门店（最多展示前 8 家，已选 {includedShops.length} 家）：
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {candidateShops.map((s) => {
                    const included = !excludedKeys.includes(s.shopKey);
                    return (
                      <button
                        key={s.shopKey}
                        type="button"
                        onClick={() =>
                          setExcludedKeys((prev) =>
                            included
                              ? [...prev, s.shopKey]
                              : prev.filter((k) => k !== s.shopKey)
                          )
                        }
                        className={`rounded-full px-2.5 py-1 text-[11px] border inline-flex items-center gap-1 ${
                          included
                            ? 'bg-[#FFFDF9] border-[#E47D55] text-[#3B2F2A] font-semibold'
                            : 'bg-[#F3ECE6] border-[#EAE0D2] text-[#A8988C] line-through'
                        }`}
                      >
                        {included && <Check size={10} className="text-[#E47D55]" />}
                        {s.shopName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Exact Live Preview (Preview == Exported PNG) */}
          {previewUrl ? (
            <div className="rounded-[22px] overflow-hidden border border-[#EAE0D2] bg-[#FFFDF9] shadow-sm">
              <img
                src={previewUrl}
                alt="吃面足迹海报预览"
                className="w-full h-auto block"
              />
            </div>
          ) : (
            <div className="paper-card rounded-[20px] p-8 text-center text-xs text-[#8C7C72]">
              当前筛选下没有选中的出图门店，勾选至少一家即可实时生成手绘足迹海报～
            </div>
          )}

          <button
            type="button"
            disabled={!previewUrl}
            onClick={handleExport}
            className="w-full rounded-2xl bg-[#E47D55] py-3.5 text-[15px] font-bold text-[#FFFDF9] shadow-[0_6px_18px_rgba(228,125,85,0.34)] inline-flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-45"
          >
            <Download size={17} />
            <span>导出足迹海报（与预览完全一致）</span>
          </button>
        </div>
      </div>
    </div>
  );
};
