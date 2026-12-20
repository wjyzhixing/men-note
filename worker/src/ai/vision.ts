import type { WorkerBindings } from '../types';

export type VisionCategory =
  | 'ramen'
  | 'chinese'
  | 'dry'
  | 'pasta'
  | 'udon'
  | 'riceNoodle'
  | 'instant'
  | 'other';

export type VisionStatus = 'ok' | 'no_noodle' | 'multi_bowl' | 'partial';

export type VisionErrorCode =
  | 'VISION_DISABLED'
  | 'UNSUPPORTED_FORMAT'
  | 'IMAGE_TOO_LARGE'
  | 'QUOTA_EXCEEDED'
  | 'CONCURRENT_LIMIT'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export interface VisionRecognizePayload {
  imageDataUrl?: string;
  requestId?: string;
  locale?: string;
}

export interface VisionRecognizeResponse {
  requestId: string;
  status: VisionStatus;
  suggestedNoodleName?: string;
  category?: VisionCategory;
  noodleOrigin?: string;
  noodleStyle?: string;
  visibleToppings: string[];
  evidence: string;
  uncertainties: string[];
  provider: 'primary_vision' | 'workers_ai_vision' | 'fallback';
  modelName: string;
  notice: string;
}

export interface VisionErrorResponse {
  error: string;
  code: VisionErrorCode;
  requestId?: string;
}

export interface NotePolishPayload {
  text?: string;
  noodleName?: string;
  category?: string;
  tags?: string[];
  tone?: 'warm' | 'concise';
}

export interface NotePolishResult {
  original: string;
  polished: string;
  provider: 'primary' | 'workers_ai' | 'local';
  notice: string;
}

export const MAX_VISION_IMAGE_BYTES = Math.floor(2.5 * 1024 * 1024);
const DEFAULT_WORKERS_AI_VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const DEFAULT_WORKERS_AI_TEXT_MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';
const VISION_UPSTREAM_TIMEOUT_MS = 18_000;
const POLISH_UPSTREAM_TIMEOUT_MS = 10_000;

const VALID_CATEGORIES = new Set<VisionCategory>([
  'ramen',
  'chinese',
  'dry',
  'pasta',
  'udon',
  'riceNoodle',
  'instant',
  'other',
]);

// Subjective taste/texture/temperature words that must NOT leak into photo-visible toppings
const SUBJECTIVE_TASTE_RE =
  /好吃|难吃|香|浓郁|鲜美|鲜甜|筋道|弹牙|软烂|入味|正宗|微辣|中辣|特辣|不辣|咸|淡|清淡|油腻|爽口|绝了|推荐|必点|回味|太棒|美味|口感|汤底好/;

const visionDailyQuotaMap = new Map<string, { day: string; count: number }>();
const visionInFlightSet = new Set<string>();

export function resetVisionLimitersForTest(): void {
  visionDailyQuotaMap.clear();
  visionInFlightSet.clear();
}

export function isVisionServiceEnabled(env: Pick<WorkerBindings, 'VISION_ENABLED' | 'VISION_BASE_URL' | 'VISION_API_KEY' | 'AI_BASE_URL' | 'AI_API_KEY' | 'AI'>): boolean {
  if (env.VISION_ENABLED === '0' || env.VISION_ENABLED === 'false') {
    return false;
  }
  return Boolean(
    (env.VISION_BASE_URL && (env.VISION_API_KEY || env.AI_API_KEY)) ||
      (env.AI_BASE_URL && env.AI_API_KEY) ||
      env.AI
  );
}

export function isNotePolishEnabled(env: Pick<WorkerBindings, 'AI_BASE_URL' | 'AI_API_KEY' | 'AI'>): boolean {
  return Boolean((env.AI_BASE_URL && env.AI_API_KEY) || env.AI);
}

function decodeBase64Bytes(base64: string): Uint8Array | null {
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

export function detectImageMagicMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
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
  // WebP: RIFF....WEBP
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

export function validateVisionDataUrl(
  dataUrl: unknown
):
  | { ok: true; mime: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: Uint8Array; dataUrl: string }
  | { ok: false; code: 'UNSUPPORTED_FORMAT' | 'IMAGE_TOO_LARGE'; status: number; message: string } {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '请上传一张有效的 JPEG / PNG / WebP 面条照片',
    };
  }
  const m = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '仅支持 JPEG / PNG / WebP 图片格式，请换一张照片重试',
    };
  }
  const base64Clean = m[2].replace(/\s+/g, '');
  // Fast pre-check before decoding huge payloads
  const approxBytes = Math.floor((base64Clean.length * 3) / 4);
  if (approxBytes > MAX_VISION_IMAGE_BYTES + 4096) {
    return {
      ok: false,
      code: 'IMAGE_TOO_LARGE',
      status: 413,
      message: '单张识别图片不能超过 2.5MB，请压缩后重试',
    };
  }
  const bytes = decodeBase64Bytes(base64Clean);
  if (!bytes) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '图片编码无法解析，请重新选择照片',
    };
  }
  if (bytes.byteLength > MAX_VISION_IMAGE_BYTES) {
    return {
      ok: false,
      code: 'IMAGE_TOO_LARGE',
      status: 413,
      message: '单张识别图片不能超过 2.5MB，请压缩后重试',
    };
  }
  const detectedMime = detectImageMagicMime(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '图片文件头校验未通过，仅支持真实 JPEG / PNG / WebP 照片',
    };
  }
  return {
    ok: true,
    mime: detectedMime,
    bytes,
    dataUrl: `data:${detectedMime};base64,${base64Clean}`,
  };
}

export function coerceVisionCategory(raw: unknown): VisionCategory | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (VALID_CATEGORIES.has(trimmed as VisionCategory)) {
    return trimmed as VisionCategory;
  }
  const lower = trimmed.toLowerCase();
  if (/ramen|拉面|豚骨|味噌|酱油拉面|沾面/.test(lower)) return 'ramen';
  if (/udon|乌冬/.test(lower)) return 'udon';
  if (/pasta|意面|意大利面|通心粉|培根蛋面/.test(lower)) return 'pasta';
  if (/ricenoodle|rice_noodle|米线|米粉|河粉|桂林|螺蛳粉|河粉|酸辣粉/.test(lower)) return 'riceNoodle';
  if (/dry|拌面|炸酱面|热干面|葱油拌面|油泼面|燃面|干拌|凉面/.test(lower)) return 'dry';
  if (/instant|泡面|方便面|速食|火鸡面/.test(lower)) return 'instant';
  if (/chinese|牛肉面|阳春面|刀削面|小面|汤面|苏式|兰州|浇头面|担担面|红烧牛肉/.test(lower)) return 'chinese';
  if (/other|其他|饺子|馄饨|冷面|荞麦/.test(lower)) return 'other';
  return undefined;
}

export function extractJsonObject<T>(rawText: string): T | null {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function normalizeVisionResult(
  raw: Record<string, unknown> | null,
  requestId: string,
  provider: VisionRecognizeResponse['provider'],
  modelName: string
): VisionRecognizeResponse {
  const rawStatus = typeof raw?.status === 'string' ? raw.status.trim() : 'ok';
  const status: VisionStatus =
    rawStatus === 'no_noodle' || rawStatus === 'multi_bowl' || rawStatus === 'partial'
      ? rawStatus
      : 'ok';

  const cleanText = (v: unknown, maxLen: number): string | undefined => {
    if (typeof v !== 'string') return undefined;
    const t = v.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
    return t || undefined;
  };

  const rawToppings = Array.isArray(raw?.visibleToppings)
    ? raw.visibleToppings
    : Array.isArray(raw?.toppings)
      ? raw.toppings
      : [];

  const visibleToppings: string[] = [];
  const seen = new Set<string>();
  for (const item of rawToppings) {
    if (typeof item !== 'string') continue;
    const t = item.replace(/[#\s]+/g, '').trim().slice(0, 12);
    if (!t || t.length < 1 || seen.has(t)) continue;
    if (SUBJECTIVE_TASTE_RE.test(t)) continue;
    seen.add(t);
    visibleToppings.push(t);
    if (visibleToppings.length >= 6) break;
  }

  const rawUncertainties = Array.isArray(raw?.uncertainties)
    ? raw.uncertainties.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 60))
    : [];

  const defaultUncertainty = '汤底咸淡、辣度与面条口感仅凭照片看不出来，留给你来写';
  const uncertainties =
    rawUncertainties.length > 0 ? rawUncertainties.slice(0, 3) : [defaultUncertainty];

  const category = status === 'no_noodle' ? undefined : coerceVisionCategory(raw?.category);
  const suggestedNoodleName =
    status === 'no_noodle' ? undefined : cleanText(raw?.suggestedNoodleName ?? raw?.noodleName, 30);
  const noodleOrigin =
    status === 'no_noodle' ? undefined : cleanText(raw?.noodleOrigin, 20);
  const noodleStyle =
    status === 'no_noodle' ? undefined : cleanText(raw?.noodleStyle, 20);

  const evidence =
    cleanText(raw?.evidence, 120) ||
    (status === 'no_noodle'
      ? '画面里暂时没有清晰看到面碗，建议换一张俯拍或近景面照，或直接手写。'
      : status === 'multi_bowl'
        ? '画面里似乎有不止一碗面，建议裁剪聚焦你要记的那一碗再识别，或直接手写。'
        : '根据画面里的面条形态与表面可见配料给出了参考建议。');

  return {
    requestId,
    status,
    suggestedNoodleName,
    category,
    noodleOrigin,
    noodleStyle,
    visibleToppings,
    evidence,
    uncertainties,
    provider,
    modelName,
    notice: '仅处理本次上传的单张脱敏照片，不会保存原图；以下为视觉参考建议，勾选后才会填入表单。',
  };
}

function checkVisionDailyQuota(key: string, maxPerDay: number): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const existing = visionDailyQuotaMap.get(key);
  if (!existing || existing.day !== day) {
    visionDailyQuotaMap.set(key, { day, count: 1 });
    return true;
  }
  if (existing.count >= maxPerDay) {
    return false;
  }
  existing.count += 1;
  return true;
}

function refundVisionDailyQuota(key: string): void {
  const existing = visionDailyQuotaMap.get(key);
  if (existing && existing.count > 0) {
    existing.count -= 1;
  }
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('\n');
  }
  return '';
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // ignore
      }
      reject(new Error('VISION_TIMEOUT'));
    }, timeoutMs);
  });
  work.catch(() => undefined);
  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const VISION_SYSTEM_PROMPT = `你是《麺と私》吃面手账的视觉辅助识面助手。你只看用户主动发来的这一张脱敏照片，帮助提取客观可见的面食信息。
严格规则：
1. 绝不编造照片中看不出的内容（绝不猜测店名、价格、汤底咸淡、辣度体感、面条筋道/软烂等主观口感）。
2. visibleToppings 只能写照片表面肉眼清晰可见的配料（如：溏心蛋、叉烧、葱花、海苔、青菜、牛肉片、笋干、芝麻、番茄、炸酱），最多 6 个，禁止写“好吃/很香/弹牙/微辣/浓郁”等主观词。
3. category 必须严格从以下 8 个枚举值中选择其一：ramen, chinese, dry, pasta, udon, riceNoodle, instant, other。
4. 如果照片里没有面条或完全模糊看不清，设 status="no_noodle"；如果画面里有多碗不同主食面难以确定记哪碗，设 status="multi_bowl"；如果只能大致判断品类，设 status="partial"；正常清晰单碗面设 status="ok"。
5. 只输出纯 JSON 对象，不要输出 Markdown 代码块或多余文字：
{"status":"ok|no_noodle|multi_bowl|partial","suggestedNoodleName":"简短面名(<=20字)","category":"8选1枚举","noodleOrigin":"如日式拉面系/苏式江南面/西北面食/川渝小面/意式意面/广式米线粉","noodleStyle":"如浓汤豚骨/清汤鲜香/红油麻辣/葱油干拌/浓郁浇头/番茄奶油","visibleToppings":["可见配料1","可见配料2"],"evidence":"一句话客观描述画面依据(<=60字)","uncertainties":["看不出来的方面1"]}`;

async function callOpenAiCompatVision(
  baseUrl: string,
  apiKey: string,
  model: string,
  dataUrl: string
): Promise<Record<string, unknown> | null> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const controller = new AbortController();
  const work = (async () => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 900,
        reasoning: { effort: 'low' },
        messages: [
          { role: 'system', content: VISION_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: '请识别这张照片里的面食信息，严格按 JSON 返回。' },
              { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`UPSTREAM_HTTP_${res.status}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = extractMessageText(json.choices?.[0]?.message?.content);
    return content ? extractJsonObject<Record<string, unknown>>(content) : null;
  })();

  return withTimeout(work, VISION_UPSTREAM_TIMEOUT_MS, () => controller.abort());
}

async function callWorkersAiVision(
  ai: NonNullable<WorkerBindings['AI']>,
  dataUrl: string
): Promise<Record<string, unknown> | null> {
  const work = (async () => {
    const res = (await ai.run(DEFAULT_WORKERS_AI_VISION_MODEL, {
      messages: [
        { role: 'system', content: VISION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: '请识别这张照片里的面食信息，严格输出纯 JSON。' },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
      temperature: 0.2,
      max_tokens: 600,
    })) as {
      response?: unknown;
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    if (res?.response && typeof res.response === 'object' && !Array.isArray(res.response)) {
      return res.response as Record<string, unknown>;
    }
    const text =
      (typeof res?.response === 'string' ? res.response : null) ??
      extractMessageText(res?.choices?.[0]?.message?.content) ??
      (typeof res === 'string' ? res : '');
    return text ? extractJsonObject<Record<string, unknown>>(text) : null;
  })();

  return withTimeout(work, VISION_UPSTREAM_TIMEOUT_MS);
}

export async function handleVisionRecognize(
  env: WorkerBindings,
  callerKey: string,
  isAuthed: boolean,
  body: VisionRecognizePayload | null,
  opts?: { dailyLimitOverride?: number }
): Promise<{ status: number; body: VisionRecognizeResponse | VisionErrorResponse }> {
  const requestId =
    typeof body?.requestId === 'string' && body.requestId.trim()
      ? body.requestId.trim().slice(0, 64)
      : `vis-${Date.now()}`;

  if (!isVisionServiceEnabled(env)) {
    return {
      status: 503,
      body: {
        error: '识图服务当前未开启，已保留你的照片，直接手写记录即可～',
        code: 'VISION_DISABLED',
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

  if (visionInFlightSet.has(callerKey)) {
    return {
      status: 429,
      body: {
        error: '上一张照片还在识别中，请稍候或先取消当前识图再试',
        code: 'CONCURRENT_LIMIT',
        requestId,
      },
    };
  }

  const dailyLimit = opts?.dailyLimitOverride ?? (isAuthed ? 30 : 10);
  if (!checkVisionDailyQuota(callerKey, dailyLimit)) {
    return {
      status: 429,
      body: {
        error: '今天的 AI 识面额度已经用完啦，照片已保留，直接手写一样很快哦～',
        code: 'QUOTA_EXCEEDED',
        requestId,
      },
    };
  }

  visionInFlightSet.add(callerKey);
  let sawTimeout = false;

  try {
    const primaryBase = env.VISION_BASE_URL || env.AI_BASE_URL;
    const primaryKey = env.VISION_API_KEY || env.AI_API_KEY;
    const primaryModel = env.VISION_MODEL || env.AI_MODEL || 'gpt-4o-mini';

    if (primaryBase && primaryKey) {
      try {
        const parsed = await callOpenAiCompatVision(
          primaryBase,
          primaryKey,
          primaryModel,
          validated.dataUrl
        );
        if (parsed) {
          return {
            status: 200,
            body: normalizeVisionResult(parsed, requestId, 'primary_vision', primaryModel),
          };
        }
        console.warn('[vision]', JSON.stringify({ requestId, stage: 'primary_parse_empty', model: primaryModel }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown';
        console.warn('[vision]', JSON.stringify({ requestId, stage: 'primary_error', model: primaryModel, msg: msg.slice(0, 80) }));
        if (msg === 'VISION_TIMEOUT') {
          sawTimeout = true;
        }
      }
    }

    if (env.AI) {
      try {
        const parsed = await callWorkersAiVision(env.AI, validated.dataUrl);
        if (parsed) {
          return {
            status: 200,
            body: normalizeVisionResult(
              parsed,
              requestId,
              'workers_ai_vision',
              DEFAULT_WORKERS_AI_VISION_MODEL
            ),
          };
        }
        console.warn('[vision]', JSON.stringify({ requestId, stage: 'workers_ai_parse_empty' }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown';
        console.warn('[vision]', JSON.stringify({ requestId, stage: 'workers_ai_error', msg: msg.slice(0, 80) }));
        if (msg === 'VISION_TIMEOUT') {
          sawTimeout = true;
        }
      }
    }

    refundVisionDailyQuota(callerKey);
    return {
      status: sawTimeout ? 504 : 502,
      body: {
        error: sawTimeout
          ? '识图响应超时了，照片已完整保留，你可以重试或直接手写记录～'
          : '识图服务暂时不可用，照片已完整保留，你可以直接手写记录或稍后再试～',
        code: sawTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR',
        requestId,
      },
    };
  } finally {
    visionInFlightSet.delete(callerKey);
  }
}

export function polishNoteLocally(original: string): string {
  const cleaned = original
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';
  const sentences = cleaned
    .split(/[，,。；;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 1) {
    const base = sentences[0] || cleaned;
    return /[。！？!?～~]$/.test(base) ? base : `${base}。`;
  }
  const joined = sentences.join('，');
  return /[。！？!?～~]$/.test(joined) ? joined : `${joined}。`;
}

const NOTE_POLISH_SYSTEM_PROMPT = `你是《麺と私》吃面手账的私人文字润色小助手。
严格原则：
1. 只能润色、顺畅化用户自己写下的原句或零散关键词，使读起来更自然有手账感。
2. 绝对不能新增用户未提及的事实（禁止捏造配料、汤头味道、排队时长、店铺环境、价格或评分）。
3. 保持简洁（通常 1~3 句，不超过原文的 1.6 倍字数），保留第一人称私人手账语感。
4. 只返回纯 JSON：{"polished":"润色后的文字"}`;

export async function handleNotePolish(
  env: WorkerBindings,
  body: NotePolishPayload | null
): Promise<{ status: number; body: NotePolishResult | { error: string } }> {
  const original = typeof body?.text === 'string' ? body.text.trim().slice(0, 500) : '';
  if (original.length < 2) {
    return {
      status: 400,
      body: { error: '请先写下至少两个字或几个零散关键词，再让小助手帮你润色哦～' },
    };
  }

  const contextHint = [
    body?.noodleName ? `面名参考：${String(body.noodleName).trim().slice(0, 30)}` : '',
    Array.isArray(body?.tags) && body.tags.length > 0
      ? `用户已选标签：${body.tags.slice(0, 6).map((t) => String(t).slice(0, 12)).join('、')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = `${contextHint ? `${contextHint}\n` : ''}用户原句："""${original}"""\n请在不编造任何新事实的前提下轻微润色（语气：${body?.tone === 'concise' ? '简洁利落' : '温柔手账感'}）。`;

  const notice = '仅基于你输入的原句整理，未新增未提及的口感或事实；可随时对比采用或撤销。';

  if (env.AI_BASE_URL && env.AI_API_KEY) {
    try {
      const controller = new AbortController();
      const work = (async () => {
        const res = await fetch(`${env.AI_BASE_URL!.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.AI_API_KEY}`,
          },
          body: JSON.stringify({
            model: env.AI_MODEL || 'deepseek-v4.1-flash',
            temperature: 0.4,
            max_tokens: 260,
            reasoning: { effort: 'low' },
            messages: [
              { role: 'system', content: NOTE_POLISH_SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const raw = data.choices?.[0]?.message?.content || '';
        const parsed = extractJsonObject<{ polished?: string }>(raw);
        return parsed?.polished?.trim() || null;
      })();
      const polished = await withTimeout(work, POLISH_UPSTREAM_TIMEOUT_MS, () => controller.abort());
      if (polished && polished.length >= 2) {
        return {
          status: 200,
          body: { original, polished: polished.slice(0, 600), provider: 'primary', notice },
        };
      }
    } catch {
      // fall through to Workers AI / local polish
    }
  }

  if (env.AI) {
    try {
      const work = (async () => {
        const res = (await env.AI!.run(DEFAULT_WORKERS_AI_TEXT_MODEL, {
          messages: [
            { role: 'system', content: NOTE_POLISH_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.35,
          max_tokens: 260,
        })) as { response?: string; choices?: Array<{ message?: { content?: string } }> };
        const raw =
          (typeof res?.response === 'string' ? res.response : null) ??
          res?.choices?.[0]?.message?.content ??
          '';
        const parsed = extractJsonObject<{ polished?: string }>(raw);
        return parsed?.polished?.trim() || null;
      })();
      const polished = await withTimeout(work, POLISH_UPSTREAM_TIMEOUT_MS);
      if (polished && polished.length >= 2) {
        return {
          status: 200,
          body: { original, polished: polished.slice(0, 600), provider: 'workers_ai', notice },
        };
      }
    } catch {
      // fall through to local polish
    }
  }

  return {
    status: 200,
    body: {
      original,
      polished: polishNoteLocally(original),
      provider: 'local',
      notice: '当前使用本地轻量排版润色，仅整理了你输入的原句，未上传任何图片或编造内容。',
    },
  };
}
