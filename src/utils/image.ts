export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export async function compressImageFile(
  file: File,
  maxDimension = 1200,
  quality = 0.82
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    let { naturalWidth: width, naturalHeight: height } = img;

    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法初始化图片画布');
    }

    // Warm cream background in case of PNG transparency
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export interface SanitizedVisionCopy {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/jpeg';
}

export const MAX_VISION_IMAGE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per PRD §6.3

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Produces a single sanitized, orientation-normalized, EXIF/GPS-stripped JPEG copy
 * (<= 1200px longest side, <= 2.5MB) for opt-in AI vision recognition (PRD §6.2 & AC18).
 */
export async function prepareSanitizedVisionCopy(
  src: string,
  crop?: NormalizedCropRect | null,
  maxDimension = 1200
): Promise<SanitizedVisionCopy> {
  const img = await loadImage(src);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error('无法读取该照片尺寸，请换一张图片重试');
  }

  const sx = crop ? Math.max(0, Math.min(natW - 1, Math.round(crop.x * natW))) : 0;
  const sy = crop ? Math.max(0, Math.min(natH - 1, Math.round(crop.y * natH))) : 0;
  const sw = crop
    ? Math.max(32, Math.min(natW - sx, Math.round(crop.width * natW)))
    : natW;
  const sh = crop
    ? Math.max(32, Math.min(natH - sy, Math.round(crop.height * natH)))
    : natH;

  let outW = sw;
  let outH = sh;
  if (outW > maxDimension || outH > maxDimension) {
    if (outW >= outH) {
      outH = Math.max(1, Math.round((outH * maxDimension) / outW));
      outW = maxDimension;
    } else {
      outW = Math.max(1, Math.round((outW * maxDimension) / outH));
      outH = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化图像处理画布');
  }

  ctx.fillStyle = '#FAF6F0';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  // Canvas JPEG encoding automatically strips ALL EXIF/GPS/camera metadata
  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let byteSize = estimateDataUrlBytes(dataUrl);

  while (byteSize > MAX_VISION_IMAGE_BYTES && quality > 0.5) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    byteSize = estimateDataUrlBytes(dataUrl);
  }

  if (byteSize > MAX_VISION_IMAGE_BYTES) {
    throw new Error('处理后的图片仍超过 2.5MB 上限，请裁剪或换一张照片试试');
  }

  return {
    dataUrl,
    width: outW,
    height: outH,
    byteSize,
    mimeType: 'image/jpeg',
  };
}

/**
 * Optimizes a generated 1024x1024 illustration cover for fast IndexedDB / D1 storage
 * while keeping crisp pastel SVG-like edges (JPEG q=0.90 if PNG exceeds ~480KB).
 */
export async function optimizeCoverArtForStorage(dataUrl: string): Promise<string> {
  const bytes = estimateDataUrlBytes(dataUrl);
  if (bytes > 0 && bytes <= 480 * 1024 && !dataUrl.startsWith('data:image/png')) {
    return dataUrl;
  }
  if (bytes > 0 && bytes <= 350 * 1024) {
    return dataUrl;
  }
  const img = await loadImage(dataUrl);
  const maxDim = 1024;
  let outW = img.naturalWidth || maxDim;
  let outH = img.naturalHeight || maxDim;
  if (outW > maxDim || outH > maxDim) {
    if (outW >= outH) {
      outH = Math.max(1, Math.round((outH * maxDim) / outW));
      outW = maxDim;
    } else {
      outW = Math.max(1, Math.round((outW * maxDim) / outH));
      outH = maxDim;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.fillStyle = '#FAF6F0';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, 0, 0, outW, outH);
  return canvas.toDataURL('image/jpeg', 0.9);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, content] = dataUrl.split(',');
  const mimeMatch = meta.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(content);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
