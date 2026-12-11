import type { WorkerBindings } from '../types';

export interface LlmToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LlmToolCallResult<T> {
  data: T;
  provider: 'primary' | 'workers_ai';
  modelName: string;
}

const DEFAULT_WORKERS_AI_MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';

function extractJsonObject<T>(rawText: string): T | null {
  if (!rawText) return null;
  // Strip Qwen3/DeepSeek <think>...</think> blocks if present
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Locate outermost balanced JSON object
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

async function withHardTimeout<T>(work: Promise<T>, timeoutMs: number, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // ignore
      }
      reject(new Error(`LLM_TIMEOUT_${timeoutMs}ms`));
    }, timeoutMs);
  });
  work.catch(() => undefined);
  try {
    return await Promise.race([work, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function callOpenAiCompatTool<T>(
  baseUrl: string,
  apiKey: string,
  model: string,
  opts: {
    systemPrompt: string;
    userPrompt: string;
    tool: LlmToolDefinition;
    maxTokens: number;
    timeoutMs: number;
  }
): Promise<T | null> {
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
        temperature: 0.45,
        max_tokens: opts.maxTokens,
        reasoning: { effort: 'low' },
        tools: [opts.tool],
        tool_choice: {
          type: 'function',
          function: { name: opts.tool.function.name },
        },
        messages: [
          { role: 'system', content: opts.systemPrompt },
          { role: 'user', content: opts.userPrompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`OpenAI-compat HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };

    const msg = payload.choices?.[0]?.message;
    const argsStr = msg?.tool_calls?.[0]?.function?.arguments;
    if (argsStr) {
      const parsed = extractJsonObject<T>(argsStr);
      if (parsed) return parsed;
    }
    if (msg?.content) {
      return extractJsonObject<T>(msg.content);
    }
    return null;
  })();

  try {
    return await withHardTimeout(work, opts.timeoutMs, () => controller.abort());
  } catch {
    return null;
  }
}

async function callWorkersAiJson<T>(
  ai: NonNullable<WorkerBindings['AI']>,
  opts: {
    systemPrompt: string;
    userPrompt: string;
    tool: LlmToolDefinition;
    maxTokens: number;
    timeoutMs: number;
  }
): Promise<T | null> {
  const schemaText = JSON.stringify(opts.tool.function.parameters);
  const augmentedSystem = `${opts.systemPrompt}\n\n请仅输出严格符合以下 JSON Schema 的纯 JSON 对象，不要输出任何额外解释文字或 Markdown 标记：\n${schemaText}`;

  const work = (async () => {
    const res = (await ai.run(DEFAULT_WORKERS_AI_MODEL, {
      messages: [
        { role: 'system', content: augmentedSystem },
        { role: 'user', content: opts.userPrompt },
      ],
      temperature: 0.4,
      max_tokens: opts.maxTokens,
    })) as {
      response?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };

    const text =
      (typeof res?.response === 'string' ? res.response : null) ??
      res?.choices?.[0]?.message?.content ??
      (typeof res === 'string' ? res : '');

    return extractJsonObject<T>(text);
  })();

  try {
    return await withHardTimeout(work, opts.timeoutMs);
  } catch {
    return null;
  }
}

/**
 * Invoke structured tool-calling LLM with automatic failover:
 * 1) Primary OpenAI-compatible DeepSeek endpoint (AI_BASE_URL + AI_API_KEY + AI_MODEL)
 * 2) Cloudflare Workers AI (@cf/qwen/qwen3-30b-a3b-fp8)
 * 3) Returns null -> workflow falls back gracefully to local deterministic engine
 */
export async function invokeStructuredLlmTool<T>(
  env: Pick<WorkerBindings, 'AI' | 'AI_BASE_URL' | 'AI_API_KEY' | 'AI_MODEL'>,
  opts: {
    systemPrompt: string;
    userPrompt: string;
    tool: LlmToolDefinition;
    maxTokens: number;
    primaryTimeoutMs?: number;
    fallbackTimeoutMs?: number;
  }
): Promise<LlmToolCallResult<T> | null> {
  const baseUrl = env.AI_BASE_URL?.trim();
  const apiKey = env.AI_API_KEY?.trim();
  const model = env.AI_MODEL?.trim() || 'deepseek-v4.1-flash';

  if (baseUrl && apiKey) {
    const primaryRes = await callOpenAiCompatTool<T>(baseUrl, apiKey, model, {
      systemPrompt: opts.systemPrompt,
      userPrompt: opts.userPrompt,
      tool: opts.tool,
      maxTokens: opts.maxTokens,
      timeoutMs: opts.primaryTimeoutMs ?? 12_000,
    });
    if (primaryRes) {
      return {
        data: primaryRes,
        provider: 'primary',
        modelName: model,
      };
    }
  }

  if (env.AI) {
    const cfRes = await callWorkersAiJson<T>(env.AI, {
      systemPrompt: opts.systemPrompt,
      userPrompt: opts.userPrompt,
      tool: opts.tool,
      maxTokens: opts.maxTokens,
      timeoutMs: opts.fallbackTimeoutMs ?? 10_000,
    });
    if (cfRes) {
      return {
        data: cfRes,
        provider: 'workers_ai',
        modelName: DEFAULT_WORKERS_AI_MODEL,
      };
    }
  }

  return null;
}
