import type {
  AnnualPosterLayout,
  AnnualPosterPageId,
  MonthlyPosterLayout,
} from '../types/noodle';
import {
  SEASON_META,
  type AnnualPosterPayload,
  type MonthlyPosterPayload,
} from './timeJournal';
import { fetchAuthorizedPhotoDataUrl, isProtectedUploadUrl } from './authMedia';
import { loadImage } from './image';
import { resolveApiUrl } from '../services/api';

const SERIF_FONT =
  "'HappyZcool-2016', 'Yuanti SC', 'Hiragino Maru Gothic ProN', 'YouYuan', 'PingFang SC', sans-serif";
const SANS_FONT =
  "'Hiragino Maru Gothic ProN', 'PingFang SC', 'Hiragino Sans GB', -apple-system, sans-serif";
const MONO_FONT = "ui-monospace, 'SF Mono', 'Menlo', 'Courier New', monospace";

export const ANNUAL_PAGE_META: Record<
  AnnualPosterPageId,
  { id: AnnualPosterPageId; shortLabel: string; title: string }
> = {
  cover: { id: 'cover', shortLabel: '封页', title: '年度封页' },
  rhythm: { id: 'rhythm', shortLabel: '脉络', title: '全年脉络' },
  places: { id: 'places', shortLabel: '探店', title: '探店与花费' },
  moments: { id: 'moments', shortLabel: '瞬间', title: '四季与瞬间' },
};

export interface RenderedPosterResult {
  dataUrl: string;
  missingPhotoCount: number;
  usedScale: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: string,
  family: string
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];
  const noStart = new Set(['。', '，', '！', '？', '、', '；', '：', '」', '』', '）', '.', ',', '!', '?']);

  for (const para of paragraphs) {
    if (!para.trim()) continue;
    let current = '';
    for (const ch of Array.from(para)) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current.length > 0 && !noStart.has(ch)) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length < maxLines && current) lines.push(current);
    if (lines.length >= maxLines) break;
  }

  if (lines.length === maxLines) {
    const joined = lines.join('').replace(/\s+/g, '');
    const plain = text.replace(/\s+/g, '');
    if (joined.length < plain.length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  useFilmFilter: boolean
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  let ox = x;
  let oy = y;
  if (imgRatio > boxRatio) {
    drawW = h * imgRatio;
    ox = x - (drawW - w) / 2;
  } else {
    drawH = w / imgRatio;
    oy = y - (drawH - h) / 2;
  }
  ctx.drawImage(img, ox, oy, drawW, drawH);

  if (useFilmFilter) {
    ctx.fillStyle = 'rgba(247, 212, 168, 0.11)';
    ctx.fillRect(x, y, w, h);
    const vig = ctx.createRadialGradient(
      x + w / 2,
      y + h / 2,
      Math.min(w, h) * 0.25,
      x + w / 2,
      y + h / 2,
      Math.max(w, h) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(59, 47, 42, 0.13)');
    ctx.fillStyle = vig;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawWashiTape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angleDeg: number,
  tint = 'rgba(242, 193, 102, 0.45)'
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.beginPath();
  ctx.rect(-w / 2, -h / 2, w, h);
  ctx.clip();
  ctx.fillStyle = tint;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(255, 253, 249, 0.62)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let x = -w / 2 - h; x < w / 2 + h; x += 18) {
    ctx.moveTo(x, -h / 2);
    ctx.lineTo(x + h, h / 2);
  }
  ctx.stroke();
  ctx.restore();
}

function drawPaperGrid(ctx: CanvasRenderingContext2D, w: number, h: number, step = 48, alpha = 0.28) {
  ctx.save();
  ctx.strokeStyle = `rgba(218, 202, 182, ${alpha})`;
  ctx.lineWidth = 1;
  for (let x = step; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = step; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWarmBowlIllustration(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  accent: string,
  caption: string,
  subCaption?: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#FDF1E8');
  grad.addColorStop(0.55, '#FAF4EA');
  grad.addColorStop(1, '#F8EFDC');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#E6D9C7';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cx = x + w / 2;
  const cy = y + h / 2 + 12;
  const scale = Math.min(w, h) / 420;

  // Soft halo behind bowl
  ctx.beginPath();
  ctx.arc(cx, cy - 12 * scale, 118 * scale, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 253, 249, 0.72)';
  ctx.fill();

  // Rising steam wisps
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(3, 5 * scale);
  ctx.lineCap = 'round';
  for (const dx of [-38, 0, 38]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * scale, cy - 68 * scale);
    ctx.quadraticCurveTo(
      cx + (dx - 10) * scale,
      cy - 92 * scale,
      cx + dx * scale,
      cy - 114 * scale
    );
    ctx.stroke();
  }

  // Chopsticks resting diagonally
  ctx.strokeStyle = '#9C7B5C';
  ctx.lineWidth = Math.max(3, 6 * scale);
  ctx.beginPath();
  ctx.moveTo(cx - 104 * scale, cy - 42 * scale);
  ctx.lineTo(cx + 108 * scale, cy - 64 * scale);
  ctx.moveTo(cx - 100 * scale, cy - 28 * scale);
  ctx.lineTo(cx + 112 * scale, cy - 46 * scale);
  ctx.stroke();

  // Broth rim
  ctx.beginPath();
  ctx.ellipse(cx, cy - 28 * scale, 96 * scale, 22 * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F2C166';
  ctx.fill();
  ctx.strokeStyle = '#3B2F2A';
  ctx.lineWidth = Math.max(2.5, 4.5 * scale);
  ctx.stroke();

  // Soft-boiled egg & narutomaki garnish
  ctx.beginPath();
  ctx.ellipse(cx - 28 * scale, cy - 30 * scale, 18 * scale, 12 * scale, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 26 * scale, cy - 30 * scale, 7 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#E47D55';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx + 26 * scale, cy - 30 * scale, 11 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.strokeStyle = '#D98892';
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.stroke();

  // Bowl body
  ctx.beginPath();
  ctx.moveTo(cx - 96 * scale, cy - 28 * scale);
  ctx.bezierCurveTo(
    cx - 92 * scale,
    cy + 56 * scale,
    cx - 48 * scale,
    cy + 84 * scale,
    cx,
    cy + 84 * scale
  );
  ctx.bezierCurveTo(
    cx + 48 * scale,
    cy + 84 * scale,
    cx + 92 * scale,
    cy + 56 * scale,
    cx + 96 * scale,
    cy - 28 * scale
  );
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = '#3B2F2A';
  ctx.lineWidth = Math.max(2.5, 4.5 * scale);
  ctx.stroke();

  // Bowl foot
  drawRoundedRect(ctx, cx - 34 * scale, cy + 82 * scale, 68 * scale, 12 * scale, 4);
  ctx.fillStyle = '#3B2F2A';
  ctx.fill();

  // Decorative cream stripe
  ctx.strokeStyle = 'rgba(255, 253, 249, 0.78)';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.beginPath();
  ctx.moveTo(cx - 64 * scale, cy + 16 * scale);
  ctx.quadraticCurveTo(cx, cy + 32 * scale, cx + 64 * scale, cy + 16 * scale);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#6B5B53';
  ctx.font = `600 ${Math.max(15, Math.round(22 * scale))}px ${SANS_FONT}`;
  ctx.fillText(caption, cx, y + h - (subCaption ? 54 : 30));
  if (subCaption) {
    ctx.fillStyle = '#9A8B81';
    ctx.font = `500 ${Math.max(12, Math.round(16 * scale))}px ${SANS_FONT}`;
    ctx.fillText(subCaption, cx, y + h - 26);
  }
  ctx.restore();
}

function drawFooterWatermark(
  ctx: CanvasRenderingContext2D,
  w: number,
  y: number,
  showWatermark: boolean,
  pageNote?: string
) {
  ctx.save();
  ctx.textAlign = 'center';
  if (showWatermark) {
    ctx.fillStyle = '#7D6D63';
    ctx.font = `700 19px ${SERIF_FONT}`;
    ctx.fillText(
      pageNote ? `麺と私 · 吃面手账  |  ${pageNote}` : '麺と私 · 吃面手账',
      w / 2,
      y
    );
    ctx.fillStyle = '#928378';
    ctx.font = `500 15px ${SANS_FONT}`;
    ctx.fillText('纯本地生成 · 已自动隐藏地址、坐标、同行人与原始日记', w / 2, y + 25);
  } else if (pageNote) {
    ctx.fillStyle = '#ACA095';
    ctx.font = `600 14px ${MONO_FONT}`;
    ctx.fillText(pageNote, w / 2, y + 10);
  }
  ctx.restore();
}

async function loadOptionalAuthorizedImage(
  src: string | null
): Promise<{ img: HTMLImageElement | null; missing: boolean }> {
  if (!src) return { img: null, missing: false };
  try {
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      const img = await loadImage(src);
      return { img, missing: false };
    }
    const dataUrl = await fetchAuthorizedPhotoDataUrl(src);
    if (dataUrl) {
      const img = await loadImage(dataUrl);
      return { img, missing: false };
    }
    // Never bypass auth for private uploads!
    if (isProtectedUploadUrl(src)) {
      return { img: null, missing: true };
    }
    const img = await loadImage(resolveApiUrl(src));
    return { img, missing: false };
  } catch {
    return { img: null, missing: true };
  }
}

function renderWithScaleFallback(
  baseW: number,
  baseH: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): { dataUrl: string; usedScale: number } {
  const scales = [1, 0.75, 0.5];
  let lastError: unknown;
  for (const scale of scales) {
    const canvas = document.createElement('canvas');
    try {
      canvas.width = Math.round(baseW * scale);
      canvas.height = Math.round(baseH * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法初始化海报画布');
      ctx.save();
      ctx.scale(scale, scale);
      draw(ctx);
      ctx.restore();
      const dataUrl = canvas.toDataURL('image/png');
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        throw new Error('导出图片为空');
      }
      return { dataUrl, usedScale: scale };
    } catch (err) {
      lastError = err;
    } finally {
      // Promptly release backing bitmap to avoid iOS Safari memory pressure on repeated exports
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('海报渲染失败，请重试');
}

function drawMonthlyPoster(
  ctx: CanvasRenderingContext2D,
  payload: MonthlyPosterPayload,
  layout: MonthlyPosterLayout,
  coverImg: HTMLImageElement | null,
  coverMissing: boolean
) {
  const W = 900;
  const H = 1200;

  if (layout === 'postage') {
    ctx.fillStyle = '#EFE7DA';
    ctx.fillRect(0, 0, W, H);
    drawPaperGrid(ctx, W, H, 44, 0.25);

    // Outer scalloped postage card
    const cx = 48;
    const cy = 48;
    const cw = W - 96;
    const ch = H - 96;
    drawRoundedRect(ctx, cx, cy, cw, ch, 18);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#DFD1BD';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Inner dashed frame
    drawRoundedRect(ctx, cx + 16, cy + 16, cw - 32, ch - 32, 14);
    ctx.setLineDash([8, 7]);
    ctx.strokeStyle = '#D8C7B1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Perforation notches along edges
    ctx.fillStyle = '#EFE7DA';
    for (let px = cx + 36; px <= cx + cw - 36; px += 38) {
      ctx.beginPath();
      ctx.arc(px, cy, 8, 0, Math.PI * 2);
      ctx.arc(px, cy + ch, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let py = cy + 36; py <= cy + ch - 36; py += 38) {
      ctx.beginPath();
      ctx.arc(cx, py, 8, 0, Math.PI * 2);
      ctx.arc(cx + cw, py, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, W, H);
    drawPaperGrid(ctx, W, H, 50, 0.22);

    drawRoundedRect(ctx, 36, 44, W - 72, H - 88, 36);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#E6DAC9';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    drawWashiTape(ctx, W / 2, 46, 200, 36, -2.2, 'rgba(242, 193, 102, 0.48)');
  }

  // Header
  ctx.textAlign = 'left';
  ctx.fillStyle = '#E47D55';
  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.fillText(`MONTHLY ISSUE · ${payload.periodKey}`, 96, 128);

  // Status tag pill
  drawRoundedRect(ctx, W - 226, 98, 130, 40, 20);
  ctx.fillStyle = '#EEF4EE';
  ctx.fill();
  ctx.strokeStyle = '#CBE0CD';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#4E7552';
  ctx.font = `700 18px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(payload.statusTag, W - 161, 124);
  ctx.textAlign = 'left';

  // Auto-shrinking title
  const titleSize = fitFontSize(ctx, payload.title, W - 196, 48, 28, '700', SERIF_FONT);
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 ${titleSize}px ${SERIF_FONT}`;
  const titleLines = wrapLines(ctx, payload.title, W - 196, 2);
  titleLines.forEach((line, i) => {
    ctx.fillText(line, 96, 190 + i * (titleSize + 10));
  });

  // Hero visual box
  const heroY = titleLines.length > 1 ? 264 : 222;
  const heroW = W - 192;
  const heroH = 404;
  if (coverImg) {
    drawCoverImage(ctx, coverImg, 96, heroY, heroW, heroH, 28, payload.coverUseFilmFilter);
    drawRoundedRect(ctx, 96, heroY, heroW, heroH, 28);
    ctx.strokeStyle = '#E6DAC9';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    drawWarmBowlIllustration(
      ctx,
      96,
      heroY,
      heroW,
      heroH,
      28,
      payload.topCategoryAccent,
      coverMissing ? '封面照片暂不可用，已用手绘替代' : `${payload.periodLabel} · 一碗热气`,
      payload.isSingleBowl ? '单碗回忆' : 'MENNOTE TIME JOURNAL'
    );
  }

  // Metric counters strip
  const statsY = heroY + heroH + 24;
  const tileGap = 18;
  const tileW = (heroW - tileGap * 2) / 3;
  const tiles = [
    { label: '记录碗数', value: String(payload.totalBowls), unit: '碗', bg: '#FDF0E9', color: '#E47D55' },
    { label: '吃面天数', value: String(payload.eatingDays), unit: '天', bg: '#EEF4EE', color: '#4E7552' },
    { label: '首次探店', value: String(payload.newShopCount), unit: '家', bg: '#FDF6E3', color: '#B17D1E' },
  ];
  tiles.forEach((t, idx) => {
    const tx = 96 + idx * (tileW + tileGap);
    drawRoundedRect(ctx, tx, statsY, tileW, 120, 22);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7D6D63';
    ctx.font = `600 18px ${SANS_FONT}`;
    ctx.fillText(t.label, tx + tileW / 2, statsY + 38);
    ctx.fillStyle = t.color;
    ctx.font = `700 44px ${SANS_FONT}`;
    const valW = ctx.measureText(t.value).width;
    ctx.font = `600 18px ${SANS_FONT}`;
    const unitW = ctx.measureText(t.unit).width;
    const totalW = valW + 8 + unitW;
    const startX = tx + tileW / 2 - totalW / 2;
    ctx.textAlign = 'left';
    ctx.font = `700 44px ${SANS_FONT}`;
    ctx.fillText(t.value, startX, statsY + 94);
    ctx.font = `600 18px ${SANS_FONT}`;
    ctx.fillText(t.unit, startX + valW + 8, statsY + 90);
  });

  // Optional curated lines (strictly privacy-gated!)
  let curY = statsY + 146;
  ctx.textAlign = 'left';
  const rows: Array<{ tag: string; text: string; bg: string; color: string }> = [];

  if (payload.isSingleBowl && payload.singleBowlDish) {
    rows.push({
      tag: '单碗回忆',
      text: `${payload.singleBowlDate ?? ''} · ${payload.singleBowlDish}${
        payload.singleBowlScore !== null ? ` · ${payload.singleBowlScore.toFixed(1)}分` : ''
      }`,
      bg: '#FAF6F0',
      color: '#5A4B43',
    });
  } else if (payload.topCategoryLabel) {
    const scorePart = payload.avgScore !== null ? ` · 均分 ${payload.avgScore.toFixed(1)}` : '';
    rows.push({
      tag: '偏爱风味',
      text: `${payload.topCategoryLabel}${scorePart}`,
      bg: '#FAF6F0',
      color: '#5A4B43',
    });
  }

  if (payload.topShopLabel) {
    rows.push({
      tag: '常去面馆',
      text: payload.topShopLabel,
      bg: '#EEF4EE',
      color: '#4E7552',
    });
  }

  if (payload.spendingLine) {
    rows.push({
      tag: '本月花费',
      text: payload.spendingLine,
      bg: '#FDF6E3',
      color: '#8B641E',
    });
  }

  if (payload.customNote) {
    rows.push({
      tag: '手选附言',
      text: `「${payload.customNote}」`,
      bg: '#FDF0E9',
      color: '#9B4628',
    });
  }

  rows.slice(0, 4).forEach((row) => {
    drawRoundedRect(ctx, 96, curY, heroW, 52, 16);
    ctx.fillStyle = row.bg;
    ctx.fill();

    ctx.fillStyle = row.color;
    ctx.font = `700 17px ${SANS_FONT}`;
    ctx.fillText(row.tag, 118, curY + 32);

    ctx.fillStyle = '#3B2F2A';
    const textMaxW = heroW - 144;
    const fz = fitFontSize(ctx, row.text, textMaxW, 19, 14, '600', SANS_FONT);
    ctx.font = `600 ${fz}px ${SANS_FONT}`;
    const line = wrapLines(ctx, row.text, textMaxW, 1)[0] ?? row.text;
    ctx.fillText(line, 214, curY + 32);
    curY += 60;
  });

  if (rows.length <= 1) {
    // Cozy minimal tagline to balance open vertical space when optional fields are hidden
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = '#E2D4C0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(160, curY + 56);
    ctx.lineTo(W - 160, curY + 56);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9A8B81';
    ctx.font = `500 19px ${SANS_FONT}`;
    ctx.fillText('A warm bowl of noodles, remembered gently.', W / 2, curY + 104);
    ctx.restore();
  }

  drawFooterWatermark(ctx, W, H - 122, payload.showWatermark);
}

function drawAnnualShell(
  ctx: CanvasRenderingContext2D,
  layout: AnnualPosterLayout,
  year: number,
  pageIndex: number,
  totalPages: number,
  statusTag: string
) {
  const W = 900;
  const H = 1600;
  if (layout === 'minimal') {
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(0, 0, W, H);
    drawRoundedRect(ctx, 40, 44, W - 80, H - 88, 28);
    ctx.strokeStyle = '#E6DAC9';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, W, H);
    drawPaperGrid(ctx, W, H, 52, 0.2);
    drawRoundedRect(ctx, 36, 48, W - 72, H - 96, 38);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#E6DAC9';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    drawWashiTape(ctx, W / 2, 50, 210, 36, 1.8, 'rgba(217, 136, 146, 0.42)');
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#E47D55';
  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.fillText(`ANNUAL RECAP · ${year}`, 92, 128);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#8C7C72';
  ctx.font = `700 18px ${MONO_FONT}`;
  ctx.fillText(`${statusTag}  ${pageIndex + 1}/${totalPages}`, W - 92, 128);
  ctx.textAlign = 'left';
}

function drawAnnualPage(
  ctx: CanvasRenderingContext2D,
  payload: AnnualPosterPayload,
  pageId: AnnualPosterPageId,
  layout: AnnualPosterLayout,
  coverImg: HTMLImageElement | null,
  coverMissing: boolean,
  seasonImgs: Record<string, HTMLImageElement | null>
) {
  const W = 900;
  const H = 1600;
  const pageIdx = Math.max(0, payload.pages.indexOf(pageId));
  drawAnnualShell(ctx, layout, payload.year, pageIdx, payload.pages.length, payload.statusTag);

  const innerW = W - 184;

  if (pageId === 'cover') {
    const titleSize = fitFontSize(ctx, payload.title, innerW, 56, 32, '700', SERIF_FONT);
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 ${titleSize}px ${SERIF_FONT}`;
    const lines = wrapLines(ctx, payload.title, innerW, 2);
    lines.forEach((l, i) => ctx.fillText(l, 92, 212 + i * (titleSize + 12)));

    const heroY = lines.length > 1 ? 320 : 270;
    const heroH = 680;
    if (coverImg) {
      drawCoverImage(ctx, coverImg, 92, heroY, innerW, heroH, 32, payload.coverUseFilmFilter);
      drawRoundedRect(ctx, 92, heroY, innerW, heroH, 32);
      ctx.strokeStyle = '#E6DAC9';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      drawWarmBowlIllustration(
        ctx,
        92,
        heroY,
        innerW,
        heroH,
        32,
        payload.topCategoryAccent,
        coverMissing ? '封面照片暂不可用，已用手绘替代' : `${payload.year} 年的温暖留念`,
        payload.isSingleBowl ? '年度单碗回忆' : 'A YEAR OF WARM NOODLES'
      );
    }

    // Big 2x2 counters
    const gridY = heroY + heroH + 40;
    const cw = (innerW - 22) / 2;
    const ch = 136;
    const items = [
      { label: '全年吃面', val: `${payload.totalBowls}`, unit: '碗', bg: '#FDF0E9', color: '#E47D55' },
      { label: '吃面天数', val: `${payload.eatingDays}`, unit: '天', bg: '#EEF4EE', color: '#4E7552' },
      { label: '有面月份', val: `${payload.activeMonthCount}`, unit: '个月', bg: '#FDF6E3', color: '#B17D1E' },
      { label: '首次探店', val: `${payload.newShopCount}`, unit: '家', bg: '#FAEEF0', color: '#B45664' },
    ];
    items.forEach((it, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 92 + col * (cw + 22);
      const y = gridY + row * (ch + 20);
      drawRoundedRect(ctx, x, y, cw, ch, 24);
      ctx.fillStyle = layout === 'minimal' ? '#FAF6F0' : it.bg;
      ctx.fill();
      ctx.fillStyle = '#7D6D63';
      ctx.font = `600 20px ${SANS_FONT}`;
      ctx.fillText(it.label, x + 28, y + 44);
      ctx.fillStyle = it.color;
      ctx.font = `700 50px ${SANS_FONT}`;
      ctx.fillText(it.val, x + 28, y + 108);
      const wVal = ctx.measureText(it.val).width;
      ctx.font = `600 20px ${SANS_FONT}`;
      ctx.fillText(it.unit, x + 38 + wVal, y + 104);
    });

    if (payload.customNote) {
      const ny = gridY + 318;
      drawRoundedRect(ctx, 92, ny, innerW, 108, 22);
      ctx.fillStyle = '#FAF6F0';
      ctx.fill();
      ctx.fillStyle = '#6B5B53';
      ctx.font = `600 22px ${SANS_FONT}`;
      const nLines = wrapLines(ctx, `「${payload.customNote}」`, innerW - 56, 2);
      nLines.forEach((l, i) => ctx.fillText(l, 120, ny + 46 + i * 34));
    }
  } else if (pageId === 'rhythm') {
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 44px ${SERIF_FONT}`;
    ctx.fillText('全年吃面脉络', 92, 206);
    ctx.fillStyle = '#8C7C72';
    ctx.font = `500 22px ${SANS_FONT}`;
    ctx.fillText(
      payload.busiestLabel ?? `${payload.year} 年共在 ${payload.activeMonthCount} 个月留下手账`,
      92,
      248
    );

    // 12-month bar chart
    const chartY = 296;
    const chartH = 380;
    drawRoundedRect(ctx, 92, chartY, innerW, chartH, 28);
    ctx.fillStyle = '#FAF6F0';
    ctx.fill();
    const maxB = Math.max(1, ...payload.monthlyBowls.map((m) => m.bowls));
    const slotW = (innerW - 56) / 12;
    payload.monthlyBowls.forEach((m, i) => {
      const bx = 120 + i * slotW;
      const barW = slotW - 14;
      const maxBarH = 246;
      const bh = m.bowls > 0 ? Math.max(20, (m.bowls / maxB) * maxBarH) : 8;
      const by = chartY + chartH - 64 - bh;
      drawRoundedRect(ctx, bx, by, barW, bh, 8);
      ctx.fillStyle = m.bowls === 0 ? '#E6DAC9' : m.isBusiest ? '#E47D55' : '#D9A78B';
      ctx.fill();

      ctx.textAlign = 'center';
      if (m.bowls > 0) {
        ctx.fillStyle = m.isBusiest ? '#C65B32' : '#7D6D63';
        ctx.font = `700 17px ${MONO_FONT}`;
        ctx.fillText(String(m.bowls), bx + barW / 2, by - 10);
      }
      ctx.fillStyle = '#8C7C72';
      ctx.font = `600 17px ${MONO_FONT}`;
      ctx.fillText(m.shortLabel, bx + barW / 2, chartY + chartH - 28);
    });
    ctx.textAlign = 'left';

    // Categories with explicit denominators
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 28px ${SERIF_FONT}`;
    ctx.fillText(
      payload.categories.length >= 5 ? '品类分布与评分（TOP 5）' : '品类分布与评分',
      92,
      732
    );
    let cy = 766;
    payload.categories.forEach((cat) => {
      drawRoundedRect(ctx, 92, cy, innerW, 68, 18);
      ctx.fillStyle = '#FAF6F0';
      ctx.fill();

      ctx.fillStyle = '#3B2F2A';
      ctx.font = `700 21px ${SANS_FONT}`;
      ctx.fillText(cat.label, 120, cy + 41);

      const barX = 286;
      const barW = 240;
      drawRoundedRect(ctx, barX, cy + 25, barW, 18, 9);
      ctx.fillStyle = '#EAE0D2';
      ctx.fill();
      drawRoundedRect(ctx, barX, cy + 25, Math.max(20, (barW * cat.percent) / 100), 18, 9);
      ctx.fillStyle = cat.accent;
      ctx.fill();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#6B5B53';
      ctx.font = `600 18px ${MONO_FONT}`;
      ctx.fillText(
        `${cat.count}碗 · ${cat.avgScore !== null ? cat.avgScore.toFixed(1) : '—'}分`,
        W - 118,
        cy + 41
      );
      ctx.textAlign = 'left';
      cy += 82;
    });

    // Top repeated dishes
    if (payload.topDishNames.length > 0) {
      const dy = Math.max(cy + 18, 1196);
      ctx.fillStyle = '#3B2F2A';
      ctx.font = `700 26px ${SERIF_FONT}`;
      ctx.fillText('高频年度面单', 92, dy);
      let rowY = dy + 22;
      payload.topDishNames.slice(0, 3).forEach((d, idx) => {
        drawRoundedRect(ctx, 92, rowY, innerW, 50, 15);
        ctx.fillStyle = '#FDF0E9';
        ctx.fill();
        ctx.fillStyle = '#C65B32';
        ctx.font = `700 19px ${MONO_FONT}`;
        ctx.fillText(`0${idx + 1}`, 118, rowY + 32);
        ctx.fillStyle = '#3B2F2A';
        ctx.font = `700 20px ${SANS_FONT}`;
        const nameLine = wrapLines(ctx, d.name, innerW - 220, 1)[0] ?? d.name;
        ctx.fillText(nameLine, 166, rowY + 32);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#7D6D63';
        ctx.font = `600 18px ${SANS_FONT}`;
        ctx.fillText(`${d.count} 次`, W - 120, rowY + 32);
        ctx.textAlign = 'left';
        rowY += 60;
      });
    }
  } else if (pageId === 'places') {
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 44px ${SERIF_FONT}`;
    ctx.fillText('探店与花费', 92, 206);
    ctx.fillStyle = '#8C7C72';
    ctx.font = `500 21px ${SANS_FONT}`;
    ctx.fillText('仅展示你主动开启的字段 · 不含精确地址与坐标', 92, 246);

    const tileW = (innerW - 36) / 3;
    const stats = [
      { label: '去过城市', value: `${payload.cityCount} 座`, bg: '#FDF6E3', color: '#B17D1E' },
      { label: '首次探店', value: `${payload.newShopCount} 家`, bg: '#FDF0E9', color: '#E47D55' },
      { label: '到访面馆', value: `${payload.visitedShopCount} 家`, bg: '#EEF4EE', color: '#4E7552' },
    ];
    stats.forEach((s, i) => {
      const tx = 92 + i * (tileW + 18);
      drawRoundedRect(ctx, tx, 290, tileW, 134, 24);
      ctx.fillStyle = layout === 'minimal' ? '#FAF6F0' : s.bg;
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7D6D63';
      ctx.font = `600 19px ${SANS_FONT}`;
      ctx.fillText(s.label, tx + tileW / 2, 336);
      ctx.fillStyle = s.color;
      ctx.font = `700 40px ${SANS_FONT}`;
      ctx.fillText(s.value, tx + tileW / 2, 394);
    });
    ctx.textAlign = 'left';

    let y = 472;
    if (payload.cityLabels.length > 0) {
      ctx.fillStyle = '#6B5B53';
      ctx.font = `700 22px ${SANS_FONT}`;
      ctx.fillText(`城市足迹：${payload.cityLabels.join(' · ')}`, 92, y);
      y += 62;
    }

    // Top shops (only if showShops is ON)
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 30px ${SERIF_FONT}`;
    ctx.fillText('常去面馆', 92, y);
    y += 28;
    if (payload.topShops.length === 0) {
      drawRoundedRect(ctx, 92, y, innerW, 148, 24);
      ctx.fillStyle = '#FAF6F0';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8C7C72';
      ctx.font = `600 22px ${SANS_FONT}`;
      ctx.fillText(
        payload.visitedShopCount > 0 ? '店名与城市已隐藏（可在分享工坊开启）' : '今年主要在家自己煮面',
        W / 2,
        y + 82
      );
      ctx.textAlign = 'left';
      y += 186;
    } else {
      payload.topShops.slice(0, 5).forEach((shop) => {
        drawRoundedRect(ctx, 92, y, innerW, 86, 20);
        ctx.fillStyle = '#FAF6F0';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(138, y + 43, 22, 0, Math.PI * 2);
        ctx.fillStyle = shop.rank === 1 ? '#E47D55' : shop.rank === 2 ? '#7F9E82' : '#E2AC44';
        ctx.fill();
        ctx.fillStyle = '#FFFDF9';
        ctx.font = `700 20px ${SANS_FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(shop.rank), 138, y + 50);
        ctx.textAlign = 'left';

        ctx.fillStyle = '#3B2F2A';
        const fz = fitFontSize(ctx, shop.shopName, innerW - 280, 24, 16, '700', SERIF_FONT);
        ctx.font = `700 ${fz}px ${SERIF_FONT}`;
        const label = wrapLines(ctx, shop.shopName, innerW - 280, 1)[0] ?? shop.shopName;
        ctx.fillText(label, 180, y + 50);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#7D6D63';
        ctx.font = `600 18px ${MONO_FONT}`;
        ctx.fillText(`${shop.visitDays}天 · ${shop.bowls}碗`, W - 118, y + 50);
        ctx.textAlign = 'left';
        y += 100;
      });
      y += 16;
    }

    // Spending block (only if showSpending is ON)
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 30px ${SERIF_FONT}`;
    ctx.fillText('年度花费', 92, y + 18);
    const sy = y + 44;
    drawRoundedRect(ctx, 92, sy, innerW, 210, 26);
    ctx.fillStyle = payload.spending ? '#FDF6E3' : '#FAF6F0';
    ctx.fill();
    if (payload.spending) {
      ctx.fillStyle = '#8B641E';
      ctx.font = `600 20px ${SANS_FONT}`;
      ctx.fillText(`已记录总额（${payload.spending.coverageText}）`, 128, sy + 52);
      ctx.fillStyle = '#3B2F2A';
      ctx.font = `700 58px ${SANS_FONT}`;
      ctx.fillText(payload.spending.totalText, 128, sy + 124);
      const subParts = [payload.spending.avgText, payload.spending.highestMonthText].filter(Boolean);
      if (subParts.length > 0) {
        ctx.fillStyle = '#6B5B53';
        ctx.font = `600 20px ${SANS_FONT}`;
        ctx.fillText(subParts.join('  ·  '), 128, sy + 174);
      }
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8C7C72';
      ctx.font = `600 22px ${SANS_FONT}`;
      ctx.fillText('花费金额已隐藏（默认不公开开销）', W / 2, sy + 114);
      ctx.textAlign = 'left';
    }
  } else {
    // moments page
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 44px ${SERIF_FONT}`;
    ctx.fillText('四季与年度瞬间', 92, 206);
    ctx.fillStyle = '#8C7C72';
    ctx.font = `500 21px ${SANS_FONT}`;
    ctx.fillText('把春夏秋冬里最难忘的热气留下来', 92, 246);

    // 2x2 season grid
    const sw = (innerW - 22) / 2;
    const sh = 266;
    const sy0 = 290;
    payload.seasons.forEach((s, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 92 + col * (sw + 22);
      const y = sy0 + row * (sh + 22);
      const meta = SEASON_META[s.id];
      const img = seasonImgs[s.id];
      if (img) {
        drawCoverImage(ctx, img, x, y, sw, sh, 24, s.useFilmFilter);
        drawRoundedRect(ctx, x, y, sw, sh, 24);
        ctx.strokeStyle = '#E6DAC9';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        drawRoundedRect(ctx, x, y, sw, sh, 24);
        ctx.fillStyle = meta.bg;
        ctx.fill();
        ctx.strokeStyle = '#E6DAC9';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = meta.accent;
        ctx.globalAlpha = 0.32;
        ctx.font = `700 96px ${SERIF_FONT}`;
        ctx.fillText(s.shortLabel, x + sw / 2, y + sh / 2 + 28);
        ctx.globalAlpha = 1;
      }

      drawRoundedRect(ctx, x + 18, y + 18, 134, 40, 20);
      ctx.fillStyle = s.id === 'summer' ? '#C48A22' : meta.accent;
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFDF9';
      ctx.font = `700 18px ${SANS_FONT}`;
      ctx.fillText(`${s.shortLabel} · ${s.bowls} 碗`, x + 85, y + 44);
      ctx.textAlign = 'left';
    });

    // 3 annual moments
    let my = sy0 + sh * 2 + 78;
    ctx.fillStyle = '#3B2F2A';
    ctx.font = `700 30px ${SERIF_FONT}`;
    ctx.fillText('年度难忘瞬间', 92, my);
    my += 28;
    if (payload.moments.length === 0) {
      drawRoundedRect(ctx, 92, my, innerW, 130, 22);
      ctx.fillStyle = '#FAF6F0';
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8C7C72';
      ctx.font = `600 20px ${SANS_FONT}`;
      ctx.fillText('可在年报第 06 节挑选最多 3 个年度瞬间', W / 2, my + 72);
      ctx.textAlign = 'left';
      my += 160;
    } else {
      payload.moments.slice(0, 3).forEach((m, idx) => {
        drawRoundedRect(ctx, 92, my, innerW, 92, 20);
        ctx.fillStyle = '#FAF6F0';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(136, my + 46, 20, 0, Math.PI * 2);
        ctx.fillStyle = '#E47D55';
        ctx.fill();
        ctx.fillStyle = '#FFFDF9';
        ctx.font = `700 18px ${SANS_FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(idx + 1), 136, my + 52);
        ctx.textAlign = 'left';

        ctx.fillStyle = '#3B2F2A';
        ctx.font = `700 24px ${SERIF_FONT}`;
        const dishLine = wrapLines(ctx, m.noodleName, innerW - 140, 1)[0] ?? m.noodleName;
        ctx.fillText(dishLine, 174, my + 40);

        ctx.fillStyle = '#8C7C72';
        ctx.font = `600 18px ${SANS_FONT}`;
        const sub = [m.date, m.shopName, m.score !== null ? `${m.score.toFixed(1)}分` : null]
          .filter(Boolean)
          .join(' · ');
        ctx.fillText(sub, 174, my + 72);
        my += 108;
      });
    }

    if (payload.customNote) {
      drawRoundedRect(ctx, 92, my + 12, innerW, 118, 24);
      ctx.fillStyle = '#FDF0E9';
      ctx.fill();
      ctx.fillStyle = '#C65B32';
      ctx.font = `700 18px ${SANS_FONT}`;
      ctx.fillText('来年心愿 / 附言', 124, my + 48);
      ctx.fillStyle = '#3B2F2A';
      ctx.font = `600 22px ${SANS_FONT}`;
      const nLines = wrapLines(ctx, payload.customNote, innerW - 64, 2);
      nLines.forEach((l, i) => ctx.fillText(l, 124, my + 84 + i * 30));
    }
  }

  drawFooterWatermark(
    ctx,
    W,
    H - 120,
    payload.showWatermark,
    `${ANNUAL_PAGE_META[pageId].title} (${pageIdx + 1}/${payload.pages.length})`
  );
}

export async function renderMonthlyReportPoster(
  payload: MonthlyPosterPayload,
  layout: MonthlyPosterLayout
): Promise<RenderedPosterResult> {
  const { img, missing } = await loadOptionalAuthorizedImage(payload.coverPhotoSrc);
  const { dataUrl, usedScale } = renderWithScaleFallback(900, 1200, (ctx) => {
    drawMonthlyPoster(ctx, payload, layout, img, missing);
  });
  return { dataUrl, missingPhotoCount: missing ? 1 : 0, usedScale };
}

export async function renderAnnualReportPosterPage(
  payload: AnnualPosterPayload,
  pageId: AnnualPosterPageId,
  layout: AnnualPosterLayout
): Promise<RenderedPosterResult> {
  let missingPhotoCount = 0;
  let coverImg: HTMLImageElement | null = null;
  let coverMissing = false;
  const seasonImgs: Record<string, HTMLImageElement | null> = {};

  if (pageId === 'cover' && payload.coverPhotoSrc) {
    const res = await loadOptionalAuthorizedImage(payload.coverPhotoSrc);
    coverImg = res.img;
    coverMissing = res.missing;
    if (res.missing) missingPhotoCount += 1;
  }

  if (pageId === 'moments') {
    const loaded = await Promise.all(
      payload.seasons.map(async (s) => {
        if (!s.photoSrc) return { id: s.id, img: null, missing: false };
        const res = await loadOptionalAuthorizedImage(s.photoSrc);
        return { id: s.id, ...res };
      })
    );
    for (const item of loaded) {
      seasonImgs[item.id] = item.img;
      if (item.missing) missingPhotoCount += 1;
    }
  }

  const { dataUrl, usedScale } = renderWithScaleFallback(900, 1600, (ctx) => {
    drawAnnualPage(ctx, payload, pageId, layout, coverImg, coverMissing, seasonImgs);
  });
  return { dataUrl, missingPhotoCount, usedScale };
}
