import type { PassportPosterPayload } from './passport';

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

function drawPassportPosterAtScale(
  payload: PassportPosterPayload,
  scale: number
): string {
  const W = Math.round(900 * scale);
  const H = Math.round(1200 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');

  try {
    ctx.scale(scale, scale);

    // 1. Warm handmade paper background
    ctx.fillStyle = '#F7F1E7';
    ctx.fillRect(0, 0, 900, 1200);

    // Soft paper grain dots
    ctx.fillStyle = 'rgba(130, 102, 74, 0.05)';
    for (let y = 24; y < 1200; y += 32) {
      for (let x = 24; x < 900; x += 32) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Inner passport page card
    drawRoundedRect(ctx, 48, 48, 804, 1104, 34);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.strokeStyle = '#DFD0BC';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner double passport border
    drawRoundedRect(ctx, 68, 68, 764, 1064, 24);
    ctx.strokeStyle = '#ECE0CF';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top Passport Emblem Header
    ctx.fillStyle = '#C65B32';
    ctx.font = 'bold 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MEN-NOTE  ·  NOODLE PASSPORT', 450, 128);

    ctx.fillStyle = '#3B2F2A';
    ctx.font = 'bold 42px "Noto Serif SC", Georgia, serif';
    ctx.fillText(payload.title, 450, 188);

    ctx.fillStyle = '#7A6B60';
    ctx.font = '21px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(payload.subtitle, 450, 228);

    // Divider line
    ctx.strokeStyle = '#EAE0D2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(110, 260);
    ctx.lineTo(790, 260);
    ctx.stroke();

    // Selected Cities Strip (strictly city names only, zero addresses or routes!)
    let cursorY = 304;
    if (payload.selectedCities.length > 0) {
      ctx.fillStyle = '#8C7C72';
      ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('点亮城市足迹', 110, cursorY);
      cursorY += 20;

      let chipX = 110;
      let chipY = cursorY;
      ctx.font = 'bold 19px "Noto Serif SC", Georgia, serif';
      for (const city of payload.selectedCities) {
        const label = `📍 ${city}`;
        const tw = ctx.measureText(label).width;
        const cw = tw + 34;
        if (chipX + cw > 790) {
          chipX = 110;
          chipY += 48;
        }
        drawRoundedRect(ctx, chipX, chipY, cw, 38, 19);
        ctx.fillStyle = '#FDF0E9';
        ctx.fill();
        ctx.strokeStyle = '#F2C6B0';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#B84F28';
        ctx.textAlign = 'left';
        ctx.fillText(label, chipX + 16, chipY + 25);
        chipX += cw + 12;
      }
      cursorY = chipY + 72;
    }

    // Selected Rubber Stamps Grid (3 columns x up to 3 rows)
    ctx.fillStyle = '#8C7C72';
    ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('精选吃面印章', 110, cursorY);
    cursorY += 26;

    const cols = 3;
    const cellW = 216;
    const cellH = 190;
    const gapX = 16;
    const gapY = 18;
    const startX = 110;

    payload.selectedStamps.slice(0, 9).forEach((stamp, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = startX + col * (cellW + gapX) + cellW / 2;
      const cy = cursorY + row * (cellH + gapY) + cellH / 2;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((stamp.rotate * Math.PI) / 180);

      // Hand-drawn circular rubber stamp look
      ctx.beginPath();
      ctx.arc(0, 0, 76, 0, Math.PI * 2);
      ctx.fillStyle = `${stamp.color}12`;
      ctx.fill();
      ctx.strokeStyle = stamp.color;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 66, 0, Math.PI * 2);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = stamp.color;
      ctx.textAlign = 'center';
      ctx.font = 'bold 21px "Noto Serif SC", Georgia, serif';
      const displayTitle = stamp.title.length > 6 ? `${stamp.title.slice(0, 6)}…` : stamp.title;
      ctx.fillText(displayTitle, 0, -4);

      ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
      const displaySub = stamp.subtitle.length > 10 ? `${stamp.subtitle.slice(0, 10)}…` : stamp.subtitle;
      ctx.fillText(displaySub, 0, 22);

      if (stamp.firstAchievedDate) {
        ctx.font = '12px "JetBrains Mono", monospace';
        ctx.fillText(stamp.firstAchievedDate, 0, 44);
      }

      ctx.restore();
    });

    // Footer (privacy-safe)
    ctx.strokeStyle = '#EAE0D2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(110, 1056);
    ctx.lineTo(790, 1056);
    ctx.stroke();

    ctx.fillStyle = '#9C8D82';
    ctx.font = '16px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`ISSUED ${payload.generatedDate} · 仅含所选城市与印章`, 110, 1094);

    ctx.fillStyle = '#C65B32';
    ctx.font = 'bold 18px "Noto Serif SC", Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText('麺と私 · MenNote', 790, 1094);

    return canvas.toDataURL('image/png');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function renderPassportPosterDataUrl(payload: PassportPosterPayload): string {
  const scales = [1, 0.75, 0.5];
  let lastError: unknown;
  for (const scale of scales) {
    try {
      return drawPassportPosterAtScale(payload, scale);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('护照海报生成失败');
}
