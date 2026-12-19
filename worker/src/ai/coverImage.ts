import type { WorkerBindings } from '../types';
import { validateVisionDataUrl } from './vision';

export const DEFAULT_IMAGE_BASE_URL = 'https://xuseny.online/v1';
export const DEFAULT_IMAGE_MODEL = 'gpt-image-2';
export const DEFAULT_IMAGE_QUALITY = 'low';
export const DEFAULT_IMAGE_SIZE = '1024x1024';
export const COVER_UPSTREAM_TIMEOUT_MS = 90_000; // 90s per PRD §5.4
export const MAX_COVER_OUTPUT_BYTES = 8 * 1024 * 1024; // 8MB decoded output cap

/**
 * PRD v4.1 §3.7 & §5.4 fixed style prompt.
 * Derived directly from RAMEN_ART / PASTA_ART / MIDNIGHT_ART demo illustrations.
 * Photo decides WHAT to draw; demo illustrations decide HOW to draw it.
 */
export const DEFAULT_COVER_ART_PROMPT =
  '【最高优先级构图（必须严格遵守）】远景正上方 90° 垂直俯视：整只圆碗大幅缩小并绝对居中，像放在一张宽阔空餐桌正中央的精致小碗。圆碗外径严格只占 1024×1024 画幅的 54%～58%，碗沿上方必须留出超过 21% 的大片空白桌面，碗沿下方（含投影）也必须留出超过 21% 的大片空白桌面，确保中间 16:11 横幅裁切绝不切到任何一像素碗沿！' +
  '把输入照片里的这碗面，重绘成一张【日系二次元扁平 SVG 几何图标风】的可爱手账贴纸插画（参考 Figma/Illustrator 扁平矢量贴纸画风，绝不是写实插画或手绘水彩！）。' +
  '【食材忠实】保留照片里真实出现的面种、汤面或干拌、汤色、面条形态、主要配料种类与大致位置；照片里没有的配料绝不添加（严禁凭空加叉烧、溏心蛋、鸣门卷或海苔）。' +
  '【严格扁平 SVG 矢量造型】' +
  '1）器皿是绝对正圆的三层同心圆环（深棕粗外圈 + 奶油白内边 + 纯净径向渐变平涂汤圆盘），配极柔和的圆形投影；' +
  '2）汤面完全平滑干净，只点缀 4～6 个圆润浅色高光小圆点，严禁画任何油花噪点、水波纹理或照片细节；' +
  '3）面条只画 4～8 根粗细均匀、光滑饱满、圆头收尾（round cap）的扁平曲线色带；' +
  '4）肉块画成卡通圆润椭圆/圆角块（带 2px 深棕简洁勾线 + 一层浅色平涂内环，像扁平贴纸），青菜画成 2～3 片极简圆润叶形色块带 1 条浅叶茎，葱花画成 6～10 个可爱均匀的绿色空心小圆环/圆点（带浅白内点）；' +
  '5）整体使用温暖柔和的日系动漫低饱和配色，平涂为主、微弱径向渐变，严禁描摹照片微纹理、严禁油画/水彩/厚涂/3D 材质、严禁拟人五官。' +
  '【背景与极简道具】汤面使用极浅暖米色木桌（平滑径向渐变背景 + 仅 3～4 条极淡的横细线，不要木节与杂乱木纹），右侧留白处轻放一双简洁直线圆头木筷，右上角可放一只小圆蘸碟或保持纯空；深夜/辣锅面可用深紫灰桌面配柔和暖圆光晕。严禁画盆栽、桌布杂物、托盘、塑料勺、包装袋、人物、日期、文字或水印。' +
  '【再次确认】大幅拉远，小碗正居中占画幅约 55%，上下左右全是大片干净桌面留白，16:11 居中裁切时整只碗和碗底投影四周都留有宽裕白边。';

export type CoverImageErrorCode =
  | 'IMAGE_DISABLED'
  | 'UNSUPPORTED_FORMAT'
  | 'IMAGE_TOO_LARGE'
  | 'INVALID_REQUEST'
  | 'QUOTA_EXCEEDED'
  | 'CONCURRENT_LIMIT'
  | 'DUPLICATE_REQUEST'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'INVALID_OUTPUT';

export interface CoverImageRequestPayload {
  requestId?: string;
  imageDataUrl?: string;
}

export interface CoverImageSuccessBody {
  requestId: string;
  imageDataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  model: string;
  host: string;
  durationMs: number;
  notice: string;
}

export interface CoverImageErrorBody {
  error: string;
  code: CoverImageErrorCode;
  requestId?: string;
}

export type CoverImageConfig = Pick<
  WorkerBindings,
  'IMAGE_ENABLED' | 'IMAGE_BASE_URL' | 'IMAGE_API_KEY' | 'IMAGE_MODEL' | 'IMAGE_QUALITY'
>;

const coverDailyQuotaMap = new Map<string, { day: string; count: number }>();
const coverInFlightCallers = new Set<string>();
const coverInFlightReqIds = new Set<string>();

export function resetCoverImageLimitersForTest(): void {
  coverDailyQuotaMap.clear();
  coverInFlightCallers.clear();
  coverInFlightReqIds.clear();
}

export function isCoverImageServiceEnabled(env: CoverImageConfig): boolean {
  const flag = (env.IMAGE_ENABLED ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') {
    return false;
  }
  return Boolean((env.IMAGE_API_KEY ?? '').trim());
}

export function getCoverImageBaseUrl(env: CoverImageConfig): string {
  const raw = (env.IMAGE_BASE_URL ?? '').trim() || DEFAULT_IMAGE_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export function getCoverImageHost(env: CoverImageConfig): string {
  try {
    return new URL(getCoverImageBaseUrl(env)).host || 'xuseny.online';
  } catch {
    return 'xuseny.online';
  }
}

function getTodayKey(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

function checkCoverDailyQuota(callerKey: string, limit: number): boolean {
  const day = getTodayKey();
  const prev = coverDailyQuotaMap.get(callerKey);
  if (!prev || prev.day !== day) {
    coverDailyQuotaMap.set(callerKey, { day, count: 1 });
    return true;
  }
  if (prev.count >= limit) return false;
  prev.count += 1;
  return true;
}

function refundCoverDailyQuota(callerKey: string): void {
  const prev = coverDailyQuotaMap.get(callerKey);
  if (prev && prev.count > 0) prev.count -= 1;
}

function decodeBase64Strict(base64: string): Uint8Array | null {
  try {
    const clean = base64.replace(/\s+/g, '');
    if (!clean || clean.length % 4 === 1) return null;
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function detectOutputMagicMime(
  bytes: Uint8Array
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length < 16) return null;
  // PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Pure binary image header dimension parser (zero DOM dependency, works on Workers & Node).
 */
export function inspectImageDimensions(
  bytes: Uint8Array,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (mime === 'image/png') {
    if (bytes.length < 24) return null;
    // IHDR chunk starts at offset 8 (4 len + 4 'IHDR' + 4 width + 4 height)
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
    return null;
  }

  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = view.getUint16(i + 5, false);
        const width = view.getUint16(i + 7, false);
        if (width > 0 && height > 0) return { width, height };
        return null;
      }
      const segLen = view.getUint16(i + 2, false);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
    return null;
  }

  if (mime === 'image/webp') {
    if (bytes.length < 30) return null;
    const tag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (tag === 'VP8X' && bytes.length >= 30) {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (tag === 'VP8 ' && bytes.length >= 30) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
    if (tag === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { width, height };
    }
  }

  return null;
}

function logCoverEvent(entry: { requestId: string; status: number | string; durationMs: number }): void {
  // PRD §5.4: Log ONLY requestId, durationMs, and status — NEVER image bytes or API keys!
  console.log('[cover-image]', JSON.stringify(entry));
}

function mimeToExt(mime: 'image/jpeg' | 'image/png' | 'image/webp'): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

/**
 * Shared image-to-image handler for BOTH Cloudflare Worker & Node 22 backends (PRD v4.1 §3.7 & §5.4).
 * - Strictly calls POST ${IMAGE_BASE_URL}/images/edits (multipart/form-data)
 * - NEVER falls back to /images/generations
 * - NEVER auto-retries
 * - Validates both input and output bytes/magic/dimensions
 */
export async function handleCoverImageGenerate(
  env: CoverImageConfig,
  callerKey: string,
  isAuthed: boolean,
  body: CoverImageRequestPayload | null,
  fetchImpl: typeof fetch = fetch
): Promise<
  | { status: 200; body: CoverImageSuccessBody }
  | { status: number; body: CoverImageErrorBody }
> {
  const startedAt = Date.now();
  const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : '';

  if (!isCoverImageServiceEnabled(env)) {
    return {
      status: 503,
      body: {
        error: '插画封面生成服务暂未开启，可先保留实拍照片保存手账哦～',
        code: 'IMAGE_DISABLED',
        requestId: requestId || undefined,
      },
    };
  }

  if (!requestId || requestId.length > 128 || !/^[a-zA-Z0-9._-]+$/.test(requestId)) {
    return {
      status: 400,
      body: {
        error: '缺少有效的请求编号（requestId），请刷新后重试',
        code: 'INVALID_REQUEST',
      },
    };
  }

  if (coverInFlightReqIds.has(requestId)) {
    return {
      status: 409,
      body: {
        error: '这张封面已经在绘制中啦，请稍候片刻',
        code: 'DUPLICATE_REQUEST',
        requestId,
      },
    };
  }

  if (coverInFlightCallers.has(callerKey)) {
    return {
      status: 409,
      body: {
        error: '你有一张封面正在绘制中，完成后再画下一张哦',
        code: 'CONCURRENT_LIMIT',
        requestId,
      },
    };
  }

  const validated = validateVisionDataUrl(body?.imageDataUrl);
  if (!validated.ok) {
    return {
      status: validated.status,
      body: {
        error: validated.message,
        code: validated.code,
        requestId,
      },
    };
  }

  const dailyLimit = isAuthed ? 12 : 4;
  if (!checkCoverDailyQuota(callerKey, dailyLimit)) {
    return {
      status: 429,
      body: {
        error: `今日插画封面生成次数已达上限（${dailyLimit} 次），明天再来画新封面吧～`,
        code: 'QUOTA_EXCEEDED',
        requestId,
      },
    };
  }

  const baseUrl = getCoverImageBaseUrl(env);
  const host = getCoverImageHost(env);
  const model = (env.IMAGE_MODEL ?? '').trim() || DEFAULT_IMAGE_MODEL;
  const quality = (env.IMAGE_QUALITY ?? '').trim() || DEFAULT_IMAGE_QUALITY;
  const apiKey = (env.IMAGE_API_KEY ?? '').trim();

  coverInFlightCallers.add(callerKey);
  coverInFlightReqIds.add(requestId);

  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, COVER_UPSTREAM_TIMEOUT_MS);

  try {
    const form = new FormData();
    form.append('model', model);
    form.append('size', DEFAULT_IMAGE_SIZE);
    form.append('quality', quality);
    form.append('n', '1');
    form.append('prompt', DEFAULT_COVER_ART_PROMPT);

    const ext = mimeToExt(validated.mime);
    const bytesCopy = new Uint8Array(validated.bytes.byteLength);
    bytesCopy.set(validated.bytes);
    const imageBlob = new Blob([bytesCopy], { type: validated.mime });
    form.append('image', imageBlob, `noodle-cover-input.${ext}`);

    const upstreamRes = await fetchImpl(`${baseUrl}/images/edits`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });

    if (upstreamRes.status === 429) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: 429, durationMs: Date.now() - startedAt });
      return {
        status: 429,
        body: {
          error: '绘图服务当前访问较忙（限流），请稍后再试；原照片已安全保留',
          code: 'QUOTA_EXCEEDED',
          requestId,
        },
      };
    }

    if (!upstreamRes.ok) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: upstreamRes.status, durationMs: Date.now() - startedAt });
      return {
        status: 502,
        body: {
          error: `插画生成服务暂不可用（HTTP ${upstreamRes.status}），请稍后重试或保留实拍封面`,
          code: 'UPSTREAM_ERROR',
          requestId,
        },
      };
    }

    const json = (await upstreamRes.json().catch(() => null)) as {
      data?: Array<{ b64_json?: string }>;
    } | null;
    const rawB64 = json?.data?.[0]?.b64_json;
    if (typeof rawB64 !== 'string' || !rawB64.trim()) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: 'empty_output', durationMs: Date.now() - startedAt });
      return {
        status: 502,
        body: {
          error: '生图服务未返回有效图片数据，请稍后重试',
          code: 'INVALID_OUTPUT',
          requestId,
        },
      };
    }

    const cleanB64 = rawB64.replace(/\s+/g, '');
    const decoded = decodeBase64Strict(cleanB64);
    if (!decoded || decoded.byteLength === 0 || decoded.byteLength > MAX_COVER_OUTPUT_BYTES) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: 'bad_size', durationMs: Date.now() - startedAt });
      return {
        status: 502,
        body: {
          error: '生成的图片数据异常或超出大小上限，已为你保留原实拍封面',
          code: 'INVALID_OUTPUT',
          requestId,
        },
      };
    }

    const outMime = detectOutputMagicMime(decoded);
    if (!outMime) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: 'bad_mime', durationMs: Date.now() - startedAt });
      return {
        status: 502,
        body: {
          error: '生成的图片格式校验未通过，已为你保留原实拍封面',
          code: 'INVALID_OUTPUT',
          requestId,
        },
      };
    }

    const dims = inspectImageDimensions(decoded, outMime);
    if (!dims || dims.width < 256 || dims.height < 256 || dims.width > 4096 || dims.height > 4096) {
      refundCoverDailyQuota(callerKey);
      logCoverEvent({ requestId, status: 'bad_dims', durationMs: Date.now() - startedAt });
      return {
        status: 502,
        body: {
          error: '生成的图片尺寸异常，已为你保留原实拍封面',
          code: 'INVALID_OUTPUT',
          requestId,
        },
      };
    }

    const durationMs = Date.now() - startedAt;
    logCoverEvent({ requestId, status: 200, durationMs });

    return {
      status: 200,
      body: {
        requestId,
        imageDataUrl: `data:${outMime};base64,${cleanB64}`,
        mimeType: outMime,
        width: dims.width,
        height: dims.height,
        model,
        host,
        durationMs,
        notice: '已按示例手账画风生成插画封面；采用并保存后仅替换首页展示图，原实拍完整保留。',
      },
    };
  } catch (err) {
    refundCoverDailyQuota(callerKey);
    const isAbort = (err as Error)?.name === 'AbortError';
    logCoverEvent({
      requestId,
      status: isAbort ? 'timeout' : 'fetch_error',
      durationMs: Date.now() - startedAt,
    });
    if (isAbort) {
      return {
        status: 504,
        body: {
          error: '画这碗面等待超过 90 秒已超时，请稍后再试；原实拍不受影响',
          code: 'TIMEOUT',
          requestId,
        },
      };
    }
    return {
      status: 502,
      body: {
        error: '连接插画生成服务失败，请检查网络或稍后再试',
        code: 'UPSTREAM_ERROR',
        requestId,
      },
    };
  } finally {
    clearTimeout(timer);
    coverInFlightCallers.delete(callerKey);
    coverInFlightReqIds.delete(requestId);
  }
}
