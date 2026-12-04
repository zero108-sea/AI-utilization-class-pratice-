import { ApiError } from './errors.ts';

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface ChatOptions {
  apiKey: string;
  messages: ChatMessage[];
  timeoutMs: number;
  temperature?: number;
  fetchImpl?: typeof fetch;
}

export interface ChatResult {
  content: string;
  model: string;
}

/** Map an OpenRouter HTTP status to our own error. Never includes the API key. */
function toApiError(status: number, upstreamMessage: string | undefined): ApiError {
  const detail = upstreamMessage ? ` (${upstreamMessage})` : '';
  if (status === 404) return new ApiError(503, 'MODEL_UNAVAILABLE', `Model unavailable${detail}`);
  if (status === 429) return new ApiError(429, 'RATE_LIMITED', `Rate limited${detail}`);
  if (status === 401 || status === 403)
    return new ApiError(500, 'SERVER_MISCONFIGURED', `OpenRouter rejected the API key${detail}`);
  return new ApiError(502, 'UPSTREAM_ERROR', `OpenRouter error ${status}${detail}`);
}

export async function chat(model: string, opts: ChatOptions): Promise<ChatResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: opts.messages,
        ...(opts.temperature !== undefined && { temperature: opts.temperature }),
        // Our prompts want short JSON, not chain of thought. Reasoning models
        // (e.g. nemotron) otherwise spend ~5k tokens thinking and blow the timeout.
        // Models without reasoning ignore this field.
        reasoning: { enabled: false },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ApiError(504, 'TIMEOUT', `No response from ${model} within ${opts.timeoutMs}ms`);
    }
    throw new ApiError(502, 'UPSTREAM_ERROR', 'Could not reach OpenRouter');
  }

  const data = (await res.json().catch(() => null)) as {
    model?: string;
    error?: { code?: number; message?: string };
    choices?: { message?: { content?: string | null } }[];
  } | null;

  if (!res.ok) throw toApiError(res.status, data?.error?.message);
  // OpenRouter can report a provider failure inside a 200 response.
  if (data?.error) throw toApiError(data.error.code ?? 502, data.error.message);

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.trim() === '') {
    throw new ApiError(502, 'BAD_MODEL_OUTPUT', 'Model returned an empty response');
  }
  return { content, model: data?.model ?? model };
}

const RETRYABLE = new Set(['MODEL_UNAVAILABLE', 'RATE_LIMITED']);

/** Try the primary model; on 404/429 try the fallback model once, if configured. */
export async function chatWithFallback(
  primary: string,
  fallback: string | null,
  opts: ChatOptions,
): Promise<ChatResult> {
  try {
    return await chat(primary, opts);
  } catch (err) {
    if (fallback && fallback !== primary && err instanceof ApiError && RETRYABLE.has(err.code)) {
      console.warn(`[openrouter] ${primary} failed with ${err.code}; retrying with ${fallback}`);
      return chat(fallback, opts);
    }
    throw err;
  }
}
