import {
  CATEGORY_MAP,
  COMPANION_OPTIONS,
  getScoreComment,
  getSubScoreLabels,
  REVISIT_META,
  STAMP_MAP,
  WEATHER_OPTIONS,
  type NoodleEntry,
  type PosterOptions,
} from '../types/noodle';
import { loadImage } from './image';
import { fetchAuthorizedPhotoDataUrl } from './authMedia';
import { resolveApiUrl } from '../services/api';

const SERIF_FONT = "'HappyZcool-2016', 'Yuanti SC', 'Hiragino Maru Gothic ProN', 'YouYuan', 'PingFang SC', sans-serif";
const SANS_FONT = "'Hiragino Maru Gothic ProN', 'PingFang SC', 'Hiragino Sans GB', -apple-system, sans-serif";
const MONO_FONT = "ui-monospace, 'SF Mono', 'Menlo', 'Courier New', monospace";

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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];

  const NO_START_PUNCT = new Set(['。', '，', '！', '？', '、', '；', '：', '」', '』', '）', '.', ',', '!', '?']);

  for (const para of paragraphs) {
    if (!para.trim()) continue;
    let current = '';
    for (const ch of Array.from(para)) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current.length > 0 && !NO_START_PUNCT.has(ch)) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length < maxLines && current) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }

  // Ellipsis if truncated
  if (lines.length === maxLines) {
    const joined = lines.join('');
    const plain = text.replace(/\s+/g, '');
    if (joined.replace(/\s+/g, '').length < plain.length) {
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
  let offsetX = x;
  let offsetY = y;

  if (imgRatio > boxRatio) {
    drawH = h;
    drawW = h * imgRatio;
    offsetX = x - (drawW - w) / 2;
  } else {
    drawW = w;
    drawH = w / imgRatio;
    offsetY = y - (drawH - h) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

  if (useFilmFilter) {
    ctx.fillStyle = 'rgba(247, 212, 168, 0.11)';
    ctx.fillRect(x, y, w, h);
    const vignette = ctx.createRadialGradient(
      x + w / 2,
      y + h / 2,
      Math.min(w, h) * 0.25,
      x + w / 2,
      y + h / 2,
      Math.max(w, h) * 0.72
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(59, 47, 42, 0.12)');
    ctx.fillStyle = vignette;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawFallbackBowlBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  label: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = '#F7EFE3';
  ctx.fill();
  ctx.strokeStyle = '#E5D8C7';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cx = x + w / 2;
  const cy = y + h / 2 + 12;

  // Cute minimal drawn bowl
  ctx.strokeStyle = '#E47D55';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const dx of [-32, 0, 32]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, cy - 52);
    ctx.quadraticCurveTo(cx + dx - 8, cy - 72, cx + dx, cy - 90);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(cx - 86, cy - 26);
  ctx.lineTo(cx + 86, cy - 26);
  ctx.bezierCurveTo(cx + 80, cy + 44, cx + 44, cy + 68, cx, cy + 68);
  ctx.bezierCurveTo(cx - 44, cy + 68, cx - 80, cy + 44, cx - 86, cy - 26);
  ctx.closePath();
  ctx.fillStyle = '#E47D55';
  ctx.fill();
  ctx.strokeStyle = '#3B2F2A';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#8C7C72';
  ctx.font = `600 22px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, y + h - 38);
  ctx.restore();
}

function drawWashiTape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angleDeg: number,
  tint = 'rgba(242, 193, 102, 0.44)'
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

function drawCanvasStamp(
  ctx: CanvasRenderingContext2D,
  stampId: NonNullable<NoodleEntry['stamp']>,
  cx: number,
  cy: number,
  scale = 1
) {
  const meta = STAMP_MAP[stampId];
  if (!meta) return;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((meta.rotate * Math.PI) / 180);
  ctx.scale(scale, scale);

  const w = 158;
  const h = 68;
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 14);
  ctx.fillStyle = `${meta.color}18`;
  ctx.fill();
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = meta.color;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = meta.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 22px ${SANS_FONT}`;
  ctx.fillText(meta.label, 0, -8);

  ctx.font = `600 11px ${MONO_FONT}`;
  ctx.globalAlpha = 0.8;
  ctx.fillText(meta.subLabel, 0, 17);
  ctx.restore();
}

function drawJournalTemplate(
  ctx: CanvasRenderingContext2D,
  entry: NoodleEntry,
  options: PosterOptions,
  img: HTMLImageElement | null
) {
  const W = 900;
  const H = 1200;
  const cat = CATEGORY_MAP[entry.category];
  const revisit = REVISIT_META[entry.revisit];
  const weatherLabel = WEATHER_OPTIONS.find((w) => w.id === entry.weather)?.label;
  const companionLabel = COMPANION_OPTIONS.find((c) => c.id === entry.companion)?.label;

  // Outer warm paper background
  ctx.fillStyle = '#F5EDE1';
  ctx.fillRect(0, 0, W, H);

  // Inner notebook page card
  ctx.save();
  ctx.shadowColor = 'rgba(59, 47, 42, 0.1)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  drawRoundedRect(ctx, 42, 46, W - 84, H - 92, 34);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, 42, 46, W - 84, H - 92, 34);
  ctx.strokeStyle = '#EAE0D2';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top Header Row
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 28px ${SERIF_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('麺と私', 84, 108);

  ctx.fillStyle = '#E47D55';
  ctx.font = `600 15px ${SANS_FONT}`;
  ctx.fillText('NOODLE JOURNAL', 184, 106);

  const metaRight = [entry.eatenAt.replace(/-/g, '.'), weatherLabel, companionLabel]
    .filter(Boolean)
    .join(' · ');
  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 18px ${MONO_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(metaRight, W - 84, 106);

  // Photo container
  const photoX = 84;
  const photoY = 144;
  const photoW = W - 168;
  const photoH = 472;

  if (img) {
    drawCoverImage(ctx, img, photoX, photoY, photoW, photoH, 24, entry.useFilmFilter);
  } else {
    drawFallbackBowlBox(ctx, photoX, photoY, photoW, photoH, 24, cat.label);
  }

  // Washi tape on top of photo
  drawWashiTape(ctx, W / 2, photoY + 4, 168, 34, -2.5);

  // Floating score pill bottom-right of photo
  ctx.save();
  ctx.shadowColor = 'rgba(59, 47, 42, 0.16)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  drawRoundedRect(ctx, photoX + photoW - 184, photoY + photoH - 76, 162, 56, 28);
  ctx.fillStyle = 'rgba(255, 253, 249, 0.96)';
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#E47D55';
  ctx.font = `700 34px ${SANS_FONT}`;
  ctx.fillText(entry.overallScore.toFixed(1), photoX + photoW - 124, photoY + photoH - 37);
  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 18px ${SANS_FONT}`;
  ctx.fillText('/ 5.0', photoX + photoW - 60, photoY + photoH - 40);

  // Category & Revisit pills
  let pillX = 84;
  const pillY = 648;
  ctx.font = `600 18px ${SANS_FONT}`;
  const catTextW = ctx.measureText(cat.label).width;
  drawRoundedRect(ctx, pillX, pillY, catTextW + 34, 38, 19);
  ctx.fillStyle = cat.bg;
  ctx.fill();
  ctx.strokeStyle = cat.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = cat.text;
  ctx.textAlign = 'left';
  ctx.fillText(cat.label, pillX + 17, pillY + 25);
  pillX += catTextW + 46;

  const revTextW = ctx.measureText(revisit.label).width;
  drawRoundedRect(ctx, pillX, pillY, revTextW + 32, 38, 19);
  ctx.fillStyle = revisit.badgeBg;
  ctx.fill();
  ctx.strokeStyle = revisit.border;
  ctx.stroke();
  ctx.fillStyle = revisit.badgeText;
  ctx.fillText(revisit.label, pillX + 16, pillY + 25);

  // Title & Shop
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 38px ${SERIF_FONT}`;
  ctx.textAlign = 'left';
  const titleMaxW = entry.stamp ? W - 340 : W - 168;
  const titleLines = wrapLines(ctx, entry.noodleName, titleMaxW, 1);
  ctx.fillText(titleLines[0] ?? entry.noodleName, 84, 742);

  const shopBits: string[] = [];
  if (options.showShop) shopBits.push(`@ ${entry.shopName}`);
  if (options.showPrice && typeof entry.price === 'number' && entry.price > 0) {
    shopBits.push(`¥${entry.price}`);
  }
  shopBits.push(getScoreComment(entry.overallScore));

  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 20px ${SANS_FONT}`;
  ctx.fillText(shopBits.join('  ·  '), 84, 782);

  // Sub-score bars (2x2 grid)
  let nextY = 816;
  if (entry.subScores) {
    const labels = getSubScoreLabels(entry.category);
    const items = [
      { label: labels.noodle, val: entry.subScores.noodle },
      { label: labels.soupOrSauce, val: entry.subScores.soupOrSauce },
      { label: labels.toppings, val: entry.subScores.toppings },
      { label: labels.vibe, val: entry.subScores.vibe },
    ];

    drawRoundedRect(ctx, 84, nextY, W - 168, 124, 20);
    ctx.fillStyle = '#FAF6F0';
    ctx.fill();
    ctx.strokeStyle = '#EAE0D2';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    items.forEach((item, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = 112 + col * 345;
      const by = nextY + 38 + row * 52;

      ctx.fillStyle = '#6B5B53';
      ctx.font = `600 18px ${SANS_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(item.label, bx, by);

      const trackX = bx + 92;
      const trackW = 165;
      drawRoundedRect(ctx, trackX, by - 12, trackW, 12, 6);
      ctx.fillStyle = '#EAE0D2';
      ctx.fill();

      drawRoundedRect(ctx, trackX, by - 12, (trackW * item.val) / 5, 12, 6);
      ctx.fillStyle = '#E47D55';
      ctx.fill();

      ctx.fillStyle = '#E47D55';
      ctx.font = `700 20px ${SANS_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(String(item.val), bx + 292, by + 1);
    });

    nextY += 150;
  }

  // Dashed divider
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = '#DFD2C0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, nextY);
  ctx.lineTo(W - 84, nextY);
  ctx.stroke();
  ctx.restore();

  // Note lines
  ctx.fillStyle = '#53453E';
  ctx.font = `400 22px ${SANS_FONT}`;
  ctx.textAlign = 'left';
  const noteContent = entry.note.trim() || '热腾腾的一碗面，认真吃完了！';
  const noteLines = wrapLines(ctx, noteContent, W - 172, 3);
  noteLines.forEach((line, i) => {
    ctx.fillText(line, 84, nextY + 42 + i * 35);
  });

  // Stamp on right side
  if (entry.stamp) {
    drawCanvasStamp(ctx, entry.stamp, W - 165, 720, 0.94);
  }

  // Footer
  if (options.showWatermark) {
    ctx.fillStyle = '#84746A';
    ctx.font = `600 17px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('麺と私 · 吃面手账   |   把每一口热气腾腾写进生活里', W / 2, H - 72);
  }
}

function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawCanvasStars(
  ctx: CanvasRenderingContext2D,
  startX: number,
  centerY: number,
  score: number
) {
  const outerR = 11.5;
  const innerR = 5.2;
  const gap = 28;

  for (let i = 1; i <= 5; i += 1) {
    const cx = startX + (i - 1) * gap + outerR;
    const fill: 'full' | 'half' | 'empty' =
      score >= i ? 'full' : score >= i - 0.5 ? 'half' : 'empty';

    ctx.save();
    drawStarPath(ctx, cx, centerY, outerR, innerR);
    ctx.fillStyle = fill === 'full' ? '#E5A83B' : '#EFE6D8';
    ctx.fill();

    if (fill === 'half') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - outerR - 1, centerY - outerR - 1, outerR + 1, outerR * 2 + 2);
      ctx.clip();
      drawStarPath(ctx, cx, centerY, outerR, innerR);
      ctx.fillStyle = '#E5A83B';
      ctx.fill();
      ctx.restore();
    }

    drawStarPath(ctx, cx, centerY, outerR, innerR);
    ctx.strokeStyle = fill === 'empty' ? '#D4C5B3' : '#D59227';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
}

function getNumericReceiptNo(entry: NoodleEntry): string {
  const md = entry.eatenAt.replace(/-/g, '').slice(4, 8) || '0101';
  let hash = 0;
  for (let i = 0; i < entry.id.length; i += 1) {
    hash = (hash * 31 + entry.id.charCodeAt(i)) % 100;
  }
  return `${md}-${String(hash).padStart(2, '0')}`;
}

function drawReceiptTemplate(
  ctx: CanvasRenderingContext2D,
  entry: NoodleEntry,
  options: PosterOptions,
  img: HTMLImageElement | null
) {
  const W = 840;
  const H = 1320;
  const cat = CATEGORY_MAP[entry.category];
  const revisit = REVISIT_META[entry.revisit];

  // Warm tabletop background
  ctx.fillStyle = '#EAE0D2';
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative warm circle glow
  const grad = ctx.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, 680);
  grad.addColorStop(0, 'rgba(255, 253, 249, 0.5)');
  grad.addColorStop(1, 'rgba(218, 200, 178, 0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Paper slip with serrated zigzag top & bottom
  const rx = 86;
  const ry = 66;
  const rw = W - 172;
  const rh = H - 132;
  const teeth = 26;
  const toothW = rw / teeth;
  const toothH = 14;

  ctx.save();
  ctx.shadowColor = 'rgba(59, 47, 42, 0.16)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;

  ctx.beginPath();
  ctx.moveTo(rx, ry + toothH);
  for (let i = 0; i < teeth; i += 1) {
    ctx.lineTo(rx + (i + 0.5) * toothW, ry);
    ctx.lineTo(rx + (i + 1) * toothW, ry + toothH);
  }
  ctx.lineTo(rx + rw, ry + rh - toothH);
  for (let i = teeth; i > 0; i -= 1) {
    ctx.lineTo(rx + (i - 0.5) * toothW, ry + rh);
    ctx.lineTo(rx + (i - 1) * toothW, ry + rh - toothH);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFFDF8';
  ctx.fill();
  ctx.restore();

  // Receipt header
  ctx.fillStyle = '#3B2F2A';
  ctx.textAlign = 'center';
  ctx.font = `700 30px ${SERIF_FONT}`;
  ctx.fillText('麺と私 · 味覚領収書', W / 2, ry + 78);

  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 17px ${MONO_FONT}`;
  ctx.fillText(`DATE: ${entry.eatenAt}   NO. ${getNumericReceiptNo(entry)}`, W / 2, ry + 112);

  const drawDashLine = (yPos: number) => {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = '#CFC1AF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx + 42, yPos);
    ctx.lineTo(rx + rw - 42, yPos);
    ctx.stroke();
    ctx.restore();
  };

  drawDashLine(ry + 136);

  // Photo box inside receipt
  const px = rx + 54;
  const py = ry + 162;
  const pw = rw - 108;
  const ph = 356;
  if (img) {
    drawCoverImage(ctx, img, px, py, pw, ph, 14, entry.useFilmFilter);
  } else {
    drawFallbackBowlBox(ctx, px, py, pw, ph, 14, cat.label);
  }

  // Item line
  let curY = py + ph + 54;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 32px ${SERIF_FONT}`;
  const nameLine = wrapLines(ctx, entry.noodleName, rw - 108, 1)[0] ?? entry.noodleName;
  ctx.fillText(nameLine, rx + 54, curY);

  curY += 34;
  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 19px ${SANS_FONT}`;
  const subInfo = [
    options.showShop ? entry.shopName : null,
    cat.label,
    options.showPrice && typeof entry.price === 'number' && entry.price > 0 ? `¥${entry.price}` : null,
  ]
    .filter(Boolean)
    .join('  /  ');
  ctx.fillText(subInfo, rx + 54, curY);

  curY += 26;
  drawDashLine(curY);
  curY += 44;

  // Score highlight row
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL SCORE', rx + 54, curY);

  ctx.fillStyle = '#E47D55';
  ctx.font = `700 28px ${MONO_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${entry.overallScore.toFixed(1)} / 5.0`, rx + rw - 54, curY);

  curY += 32;
  drawCanvasStars(ctx, rx + 54, curY - 7, entry.overallScore);

  ctx.fillStyle = '#6B5B53';
  ctx.font = `600 18px ${SANS_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(revisit.label, rx + rw - 54, curY);

  // Sub-scores receipt lines
  if (entry.subScores) {
    const labels = getSubScoreLabels(entry.category);
    const rows = [
      [labels.noodle, entry.subScores.noodle],
      [labels.soupOrSauce, entry.subScores.soupOrSauce],
      [labels.toppings, entry.subScores.toppings],
      [labels.vibe, entry.subScores.vibe],
    ] as [string, number][];

    curY += 22;
    drawDashLine(curY);
    curY += 38;

    rows.forEach(([label, val]) => {
      ctx.fillStyle = '#5B4C44';
      ctx.font = `500 19px ${SANS_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(label, rx + 54, curY);

      const dots = '●'.repeat(val) + '○'.repeat(5 - val);
      ctx.fillStyle = '#E47D55';
      ctx.font = `600 19px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(`${dots}  ${val}.0`, rx + rw - 54, curY);
      curY += 34;
    });
  } else {
    curY += 24;
  }

  drawDashLine(curY);
  curY += 38;

  // Memo block (reserves clean right-side space when a rubber stamp is present)
  ctx.fillStyle = '#8C7C72';
  ctx.font = `700 16px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('MEMO:', rx + 54, curY);

  ctx.fillStyle = '#4B3E37';
  ctx.font = `400 20px ${SANS_FONT}`;
  const memoMaxW = entry.stamp ? rw - 278 : rw - 112;
  const memoLines = wrapLines(
    ctx,
    entry.note.trim() || getScoreComment(entry.overallScore),
    memoMaxW,
    3
  );
  memoLines.forEach((line, idx) => {
    ctx.fillText(line, rx + 54, curY + 34 + idx * 30);
  });

  if (entry.stamp) {
    drawCanvasStamp(ctx, entry.stamp, rx + rw - 130, curY + 52, 0.86);
  }

  // Cute decorative barcode at bottom
  const barY = ry + rh - 118;
  const barXStart = rx + 110;
  const barWidth = rw - 220;
  let bx = barXStart;
  let seed = entry.noodleName.length + Math.round(entry.overallScore * 10);
  ctx.fillStyle = '#3B2F2A';
  while (bx < barXStart + barWidth) {
    seed = (seed * 37 + 13) % 97;
    const bw = (seed % 4) + 2;
    const gap = ((seed >> 2) % 4) + 3;
    if (bx + bw <= barXStart + barWidth) {
      ctx.fillRect(bx, barY, bw, 42);
    }
    bx += bw + gap;
  }

  if (options.showWatermark) {
    ctx.fillStyle = '#8C7C72';
    ctx.font = `500 15px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('THANK YOU · 记得摘下纸围裙哦 · 麺と私', W / 2, ry + rh - 44);
  }
}

function drawPolaroidTemplate(
  ctx: CanvasRenderingContext2D,
  entry: NoodleEntry,
  options: PosterOptions,
  img: HTMLImageElement | null
) {
  const W = 900;
  const H = 1600;
  const cat = CATEGORY_MAP[entry.category];

  // Soft warm gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#FAF4EB');
  bg.addColorStop(0.55, '#F4E9DA');
  bg.addColorStop(1, '#EEDEC9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative dots
  ctx.fillStyle = 'rgba(228, 125, 85, 0.14)';
  ctx.beginPath();
  ctx.arc(130, 150, 18, 0, Math.PI * 2);
  ctx.arc(780, 210, 11, 0, Math.PI * 2);
  ctx.arc(140, 1440, 14, 0, Math.PI * 2);
  ctx.fill();

  // Top subtle date header
  ctx.fillStyle = '#8C7C72';
  ctx.font = `600 22px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(entry.eatenAt.replace(/-/g, ' . '), W / 2, 138);

  // Center Polaroid card
  const cardX = 82;
  const cardY = 200;
  const cardW = W - 164;
  const cardH = 1140;

  ctx.save();
  ctx.shadowColor = 'rgba(59, 47, 42, 0.14)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 20;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = '#FFFDF9';
  ctx.fill();
  ctx.restore();

  // Striped washi tape holding Polaroid top
  drawWashiTape(ctx, W / 2, cardY + 2, 210, 42, -3, 'rgba(217, 136, 146, 0.4)');

  // Large 4:4.3 photo inside Polaroid
  const px = cardX + 38;
  const py = cardY + 52;
  const pw = cardW - 76;
  const ph = 700;

  if (img) {
    drawCoverImage(ctx, img, px, py, pw, ph, 14, entry.useFilmFilter);
  } else {
    drawFallbackBowlBox(ctx, px, py, pw, ph, 14, cat.label);
  }

  // Polaroid bottom chin copy
  const chinY = py + ph + 66;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3B2F2A';
  ctx.font = `700 42px ${SERIF_FONT}`;
  const titleLine = wrapLines(ctx, entry.noodleName, pw - 160, 1)[0] ?? entry.noodleName;
  ctx.fillText(titleLine, px + 6, chinY);

  // Score right-aligned
  ctx.textAlign = 'right';
  ctx.fillStyle = '#E47D55';
  ctx.font = `700 46px ${SANS_FONT}`;
  ctx.fillText(entry.overallScore.toFixed(1), px + pw - 6, chinY + 2);
  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 18px ${SANS_FONT}`;
  ctx.fillText('/ 5.0', px + pw - 6, chinY + 34);

  // Shop + Price + Category
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8C7C72';
  ctx.font = `500 22px ${SANS_FONT}`;
  const metaParts = [
    cat.label,
    options.showShop ? entry.shopName : null,
    options.showPrice && typeof entry.price === 'number' && entry.price > 0 ? `¥${entry.price}` : null,
  ].filter(Boolean);
  ctx.fillText(metaParts.join(' · '), px + 6, chinY + 46);

  // Heartfelt short note
  ctx.fillStyle = '#5A4B43';
  ctx.font = `400 24px ${SANS_FONT}`;
  const polaroidNote = entry.note.trim() || getScoreComment(entry.overallScore);
  const lines = wrapLines(ctx, polaroidNote, pw - 160, 3);
  lines.forEach((line, i) => {
    ctx.fillText(line, px + 6, chinY + 114 + i * 38);
  });

  if (entry.stamp) {
    drawCanvasStamp(ctx, entry.stamp, px + pw - 86, cardY + cardH - 98, 0.96);
  }

  // Bottom watermark
  if (options.showWatermark) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8C7C72';
    ctx.font = `600 22px ${SERIF_FONT}`;
    ctx.fillText('麺と私 · 吃面手账', W / 2, H - 122);
    ctx.font = `400 16px ${SANS_FONT}`;
    ctx.fillStyle = '#A69589';
    ctx.fillText('A warm bowl of noodles, remembered gently.', W / 2, H - 86);
  }
}

export async function renderPosterDataUrl(
  entry: NoodleEntry,
  options: PosterOptions
): Promise<string> {
  const dimensions: Record<PosterOptions['template'], { w: number; h: number }> = {
    journal: { w: 900, h: 1200 },
    receipt: { w: 840, h: 1320 },
    polaroid: { w: 900, h: 1600 },
  };
  const { w, h } = dimensions[options.template];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化海报画布');

  let loadedImg: HTMLImageElement | null = null;
  if (entry.photos[0]) {
    try {
      const authorizedDataUrl = await fetchAuthorizedPhotoDataUrl(entry.photos[0]);
      loadedImg = await loadImage(authorizedDataUrl || resolveApiUrl(entry.photos[0]));
    } catch {
      loadedImg = null;
    }
  }

  if (options.template === 'journal') {
    drawJournalTemplate(ctx, entry, options, loadedImg);
  } else if (options.template === 'receipt') {
    drawReceiptTemplate(ctx, entry, options, loadedImg);
  } else {
    drawPolaroidTemplate(ctx, entry, options, loadedImg);
  }

  return canvas.toDataURL('image/png');
}
