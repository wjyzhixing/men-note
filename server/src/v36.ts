export interface NodeVisionConfig {
  VISION_ENABLED?: string;
  VISION_BASE_URL?: string;
  VISION_API_KEY?: string;
  VISION_MODEL?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
}

export type NodeVisionCategory =
  | 'ramen'
  | 'chinese'
  | 'dry'
  | 'pasta'
  | 'udon'
  | 'riceNoodle'
  | 'instant'
  | 'other';

export type NodeVisionStatus = 'ok' | 'no_noodle' | 'multi_bowl' | 'partial';

export type NodeVisionErrorCode =
  | 'VISION_DISABLED'
  | 'UNSUPPORTED_FORMAT'
  | 'IMAGE_TOO_LARGE'
  | 'QUOTA_EXCEEDED'
  | 'CONCURRENT_LIMIT'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export interface NodeVisionResponse {
  requestId: string;
  status: NodeVisionStatus;
  suggestedNoodleName?: string;
  category?: NodeVisionCategory;
  noodleOrigin?: string;
  noodleStyle?: string;
  visibleToppings: string[];
  evidence: string;
  uncertainties: string[];
  provider: 'primary_vision' | 'workers_ai_vision' | 'fallback';
  modelName: string;
  notice: string;
}

export interface NodeNotePolishResult {
  original: string;
  polished: string;
  provider: 'primary' | 'workers_ai' | 'local';
  notice: string;
}

export const MAX_VISION_IMAGE_BYTES_NODE = Math.floor(2.5 * 1024 * 1024);
const VALID_CATEGORIES = new Set<NodeVisionCategory>([
  'ramen',
  'chinese',
  'dry',
  'pasta',
  'udon',
  'riceNoodle',
  'instant',
  'other',
]);
const SUBJECTIVE_TASTE_RE =
  /好吃|难吃|香|浓郁|鲜美|鲜甜|筋道|弹牙|软烂|入味|正宗|微辣|中辣|特辣|不辣|咸|淡|清淡|油腻|爽口|绝了|推荐|必点|回味|太棒|美味|口感|汤底好/;

const nodeVisionQuotaMap = new Map<string, { day: string; count: number }>();
const nodeVisionInFlight = new Set<string>();

export function resetNodeVisionLimitersForTest(): void {
  nodeVisionQuotaMap.clear();
  nodeVisionInFlight.clear();
}

export function isVisionEnabledNode(cfg: NodeVisionConfig): boolean {
  if (cfg.VISION_ENABLED === '0' || cfg.VISION_ENABLED === 'false') {
    return false;
  }
  return Boolean(
    (cfg.VISION_BASE_URL && (cfg.VISION_API_KEY || cfg.AI_API_KEY)) ||
      (cfg.AI_BASE_URL && cfg.AI_API_KEY)
  );
}

export function validateVisionDataUrlNode(
  dataUrl: unknown
):
  | { ok: true; mime: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: Buffer; dataUrl: string }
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
  const cleanB64 = m[2].replace(/\s+/g, '');
  if (Math.floor((cleanB64.length * 3) / 4) > MAX_VISION_IMAGE_BYTES_NODE + 4096) {
    return {
      ok: false,
      code: 'IMAGE_TOO_LARGE',
      status: 413,
      message: '单张识别图片不能超过 2.5MB，请压缩后重试',
    };
  }
  const bytes = Buffer.from(cleanB64, 'base64');
  if (bytes.byteLength < 12) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '图片内容不完整，请重新选择照片',
    };
  }
  if (bytes.byteLength > MAX_VISION_IMAGE_BYTES_NODE) {
    return {
      ok: false,
      code: 'IMAGE_TOO_LARGE',
      status: 413,
      message: '单张识别图片不能超过 2.5MB，请压缩后重试',
    };
  }

  let mime: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mime = 'image/jpeg';
  } else if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    mime = 'image/png';
  } else if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    mime = 'image/webp';
  }

  if (!mime) {
    return {
      ok: false,
      code: 'UNSUPPORTED_FORMAT',
      status: 400,
      message: '图片文件头校验未通过，仅支持真实 JPEG / PNG / WebP 照片',
    };
  }

  return { ok: true, mime, bytes, dataUrl: `data:${mime};base64,${cleanB64}` };
}

function extractJsonNode<T>(rawText: string): T | null {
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

function coerceCategoryNode(raw: unknown): NodeVisionCategory | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim();
  if (!t) return undefined;
  if (VALID_CATEGORIES.has(t as NodeVisionCategory)) return t as NodeVisionCategory;
  const lower = t.toLowerCase();
  if (/ramen|拉面|豚骨|味噌|酱油拉面|沾面/.test(lower)) return 'ramen';
  if (/udon|乌冬/.test(lower)) return 'udon';
  if (/pasta|意面|意大利面|通心粉/.test(lower)) return 'pasta';
  if (/ricenoodle|rice_noodle|米线|米粉|河粉|螺蛳粉|酸辣粉/.test(lower)) return 'riceNoodle';
  if (/dry|拌面|炸酱面|热干面|葱油拌面|油泼面|燃面|干拌|凉面/.test(lower)) return 'dry';
  if (/instant|泡面|方便面|速食|火鸡面/.test(lower)) return 'instant';
  if (/chinese|牛肉面|阳春面|刀削面|小面|汤面|苏式|兰州|浇头面|担担面/.test(lower)) return 'chinese';
  if (/other|其他|冷面|荞麦/.test(lower)) return 'other';
  return undefined;
}

export function normalizeVisionResultNode(
  raw: Record<string, unknown> | null,
  requestId: string,
  modelName: string
): NodeVisionResponse {
  const rawStatus = typeof raw?.status === 'string' ? raw.status.trim() : 'ok';
  const status: NodeVisionStatus =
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
    if (!t || seen.has(t) || SUBJECTIVE_TASTE_RE.test(t)) continue;
    seen.add(t);
    visibleToppings.push(t);
    if (visibleToppings.length >= 6) break;
  }
  const rawUnc = Array.isArray(raw?.uncertainties)
    ? raw.uncertainties.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 60))
    : [];
  const uncertainties =
    rawUnc.length > 0 ? rawUnc.slice(0, 3) : ['汤底咸淡、辣度与面条口感仅凭照片看不出来，留给你来写'];

  return {
    requestId,
    status,
    suggestedNoodleName:
      status === 'no_noodle' ? undefined : cleanText(raw?.suggestedNoodleName ?? raw?.noodleName, 30),
    category: status === 'no_noodle' ? undefined : coerceCategoryNode(raw?.category),
    noodleOrigin: status === 'no_noodle' ? undefined : cleanText(raw?.noodleOrigin, 20),
    noodleStyle: status === 'no_noodle' ? undefined : cleanText(raw?.noodleStyle, 20),
    visibleToppings,
    evidence:
      cleanText(raw?.evidence, 120) ||
      (status === 'no_noodle'
        ? '画面里暂时没有清晰看到面碗，建议换一张照片或直接手写。'
        : '根据照片里可见的面条与配料给出了参考建议。'),
    uncertainties,
    provider: 'primary_vision',
    modelName,
    notice: '仅处理本次上传的单张脱敏照片，不会保存原图；以下为视觉参考建议，勾选后才会填入表单。',
  };
}

export async function handleVisionRecognizeNode(
  cfg: NodeVisionConfig,
  callerKey: string,
  isAuthed: boolean,
  body: { imageDataUrl?: string; requestId?: string } | null
): Promise<{ status: number; body: NodeVisionResponse | { error: string; code: NodeVisionErrorCode; requestId: string } }> {
  const requestId =
    typeof body?.requestId === 'string' && body.requestId.trim()
      ? body.requestId.trim().slice(0, 64)
      : `vis-${Date.now()}`;

  if (!isVisionEnabledNode(cfg)) {
    return {
      status: 503,
      body: {
        error: '识图服务当前未开启，已保留你的照片，直接手写记录即可～',
        code: 'VISION_DISABLED',
        requestId,
      },
    };
  }

  const validated = validateVisionDataUrlNode(body?.imageDataUrl);
  if (!validated.ok) {
    return {
      status: validated.status,
      body: { error: validated.message, code: validated.code, requestId },
    };
  }

  if (nodeVisionInFlight.has(callerKey)) {
    return {
      status: 429,
      body: {
        error: '上一张照片还在识别中，请稍候或先取消当前识图再试',
        code: 'CONCURRENT_LIMIT',
        requestId,
      },
    };
  }

  const day = new Date().toISOString().slice(0, 10);
  const limit = isAuthed ? 30 : 10;
  const prev = nodeVisionQuotaMap.get(callerKey);
  if (prev && prev.day === day && prev.count >= limit) {
    return {
      status: 429,
      body: {
        error: '今天的 AI 识面额度已经用完啦，照片已保留，直接手写一样很快哦～',
        code: 'QUOTA_EXCEEDED',
        requestId,
      },
    };
  }
  nodeVisionQuotaMap.set(callerKey, { day, count: prev && prev.day === day ? prev.count + 1 : 1 });
  const refundNodeQuota = () => {
    const cur = nodeVisionQuotaMap.get(callerKey);
    if (cur && cur.count > 0) cur.count -= 1;
  };

  nodeVisionInFlight.add(callerKey);
  try {
    const baseUrl = (cfg.VISION_BASE_URL || cfg.AI_BASE_URL || '').replace(/\/$/, '');
    const apiKey = cfg.VISION_API_KEY || cfg.AI_API_KEY || '';
    const model = cfg.VISION_MODEL || cfg.AI_MODEL || 'gpt-4o-mini';

    const res = await fetch(`${baseUrl}/chat/completions`, {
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
          {
            role: 'system',
            content:
              '你是《麺と私》视觉辅助识面助手，仅提取客观可见的面名、category(ramen/chinese/dry/pasta/udon/riceNoodle/instant/other)、noodleOrigin、noodleStyle、visibleToppings(纯可见配料)、evidence、uncertainties，严禁猜测主观口感与店名，只返回纯 JSON。',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: '请识别这张照片里的面食信息，严格按 JSON 返回。' },
              { type: 'image_url', image_url: { url: validated.dataUrl, detail: 'low' } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(18_000),
    });

    if (!res.ok) {
      refundNodeQuota();
      return {
        status: 502,
        body: {
          error: '识图服务暂时不可用，照片已完整保留，你可以直接手写记录或稍后再试～',
          code: 'UPSTREAM_ERROR',
          requestId,
        },
      };
    }

    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const rawContent = data.choices?.[0]?.message?.content;
    const contentText =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map((p) =>
                typeof p === 'string'
                  ? p
                  : p && typeof p === 'object' && 'text' in p && typeof (p as { text?: unknown }).text === 'string'
                    ? (p as { text: string }).text
                    : ''
              )
              .join('\n')
          : '';
    const parsed = extractJsonNode<Record<string, unknown>>(contentText);
    if (!parsed) {
      refundNodeQuota();
      return {
        status: 502,
        body: {
          error: '识图结果格式异常，照片已完整保留，请直接手写或稍后重试～',
          code: 'UPSTREAM_ERROR',
          requestId,
        },
      };
    }

    return {
      status: 200,
      body: normalizeVisionResultNode(parsed, requestId, model),
    };
  } catch (err) {
    refundNodeQuota();
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      status: isTimeout ? 504 : 502,
      body: {
        error: isTimeout
          ? '识图响应超时了，照片已完整保留，你可以重试或直接手写记录～'
          : '识图服务暂时不可用，照片已完整保留，你可以直接手写记录或稍后再试～',
        code: isTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR',
        requestId,
      },
    };
  } finally {
    nodeVisionInFlight.delete(callerKey);
  }
}

export function polishNoteLocallyNode(original: string): string {
  const cleaned = original
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';
  const parts = cleaned
    .split(/[，,。；;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    const base = parts[0] || cleaned;
    return /[。！？!?～~]$/.test(base) ? base : `${base}。`;
  }
  const joined = parts.join('，');
  return /[。！？!?～~]$/.test(joined) ? joined : `${joined}。`;
}

export async function handleNotePolishNode(
  cfg: NodeVisionConfig,
  body: { text?: string; noodleName?: string; tags?: string[]; tone?: 'warm' | 'concise' } | null
): Promise<{ status: number; body: NodeNotePolishResult | { error: string } }> {
  const original = typeof body?.text === 'string' ? body.text.trim().slice(0, 500) : '';
  if (original.length < 2) {
    return {
      status: 400,
      body: { error: '请先写下至少两个字或几个零散关键词，再让小助手帮你润色哦～' },
    };
  }

  const notice = '仅基于你输入的原句整理，未新增未提及的口感或事实；可随时对比采用或撤销。';
  if (cfg.AI_BASE_URL && cfg.AI_API_KEY) {
    try {
      const res = await fetch(`${cfg.AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.AI_API_KEY}`,
        },
        body: JSON.stringify({
          model: cfg.AI_MODEL || 'deepseek-v4.1-flash',
          temperature: 0.4,
          max_tokens: 260,
          messages: [
            {
              role: 'system',
              content:
                '你是《麺と私》吃面手账私人文字润色助手。只可顺畅化用户原句，严禁编造任何未提及的配料、口味、价格或事实。只返回纯 JSON：{"polished":"润色后文字"}',
            },
            {
              role: 'user',
              content: `用户原句："""${original}"""\n请轻微润色（语气：${body?.tone === 'concise' ? '简洁利落' : '温柔手账感'}）。`,
            },
          ],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
        const parsed = extractJsonNode<{ polished?: string }>(data.choices?.[0]?.message?.content || '');
        if (parsed?.polished?.trim()) {
          return {
            status: 200,
            body: {
              original,
              polished: parsed.polished.trim().slice(0, 600),
              provider: 'primary',
              notice,
            },
          };
        }
      }
    } catch {
      // fall through to local polish
    }
  }

  return {
    status: 200,
    body: {
      original,
      polished: polishNoteLocallyNode(original),
      provider: 'local',
      notice: '当前使用本地轻量排版润色，仅整理了你输入的原句，未上传任何图片或编造内容。',
    },
  };
}
