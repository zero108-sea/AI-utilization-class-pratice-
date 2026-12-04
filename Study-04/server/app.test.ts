import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { ErrorResponse, RecognizeResponse } from '../shared/types.ts';
import type { Config } from './config.ts';
import { openDb } from './db.ts';

const KEY = 'sk-or-v1-test-key-should-never-leak';
const IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

const baseConfig: Config = {
  apiKey: KEY,
  visionModel: 'primary/model:free',
  visionFallbackModel: null,
  textModel: 'text/model:free',
  textFallbackModel: null,
  port: 0,
  dbPath: ':memory:',
  timeoutMs: 1000,
};

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function modelReply(content: string, model = 'primary/model:free') {
  return jsonResponse(200, { model, choices: [{ message: { content } }] });
}

// Hono's app.request() types the body as unknown.
async function errorCode(res: Response) {
  return ((await res.json()) as ErrorResponse).error.code;
}

function setup(fetchImpl: typeof fetch, config: Partial<Config> = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const app = createApp({ config: { ...baseConfig, ...config }, db: openDb(':memory:'), fetchImpl });
  return (body: unknown) =>
    app.request('/api/recognize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

describe('POST /api/recognize', () => {
  it('returns normalized ingredients from the model', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      modelReply('```json\n{"ingredients":[{"name":"달걀","quantity":"6개","category":"달걀","confidence":"high"}]}\n```'),
    );
    const res = await setup(fetchImpl)({ image: IMAGE });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ingredients: [{ name: '달걀', quantity: '6개', category: '달걀', confidence: 'high' }],
      model: 'primary/model:free',
    });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const sent = JSON.parse(init?.body as string);
    expect(sent.model).toBe('primary/model:free');
    expect(sent.reasoning).toEqual({ enabled: false });
    expect(sent.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: IMAGE } });
  });

  it('rejects a bad image without calling the model', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const res = await setup(fetchImpl)({ image: 'not-an-image' });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('INVALID_IMAGE');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects a non-JSON body as INVALID_IMAGE', async () => {
    const res = await setup(vi.fn<typeof fetch>())('garbage');
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('INVALID_IMAGE');
  });

  it.each([
    [404, 503, 'MODEL_UNAVAILABLE'],
    [429, 429, 'RATE_LIMITED'],
    [500, 502, 'UPSTREAM_ERROR'],
  ])('maps OpenRouter %i to %i %s', async (upstream, status, code) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(upstream, { error: { message: 'nope' } }));
    const res = await setup(fetchImpl)({ image: IMAGE });
    expect(res.status).toBe(status);
    expect(await errorCode(res)).toBe(code);
  });

  it('maps an error inside a 200 response', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { error: { code: 429, message: 'busy' } }));
    const res = await setup(fetchImpl)({ image: IMAGE });
    expect(res.status).toBe(429);
  });

  it('maps a timeout to 504 TIMEOUT', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    const res = await setup(fetchImpl)({ image: IMAGE });
    expect(res.status).toBe(504);
    expect(await errorCode(res)).toBe('TIMEOUT');
  });

  it('returns 502 BAD_MODEL_OUTPUT when the model reply is not JSON', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(modelReply('냉장고가 비어 있네요!'));
    const res = await setup(fetchImpl)({ image: IMAGE });
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe('BAD_MODEL_OUTPUT');
  });

  it('retries once with the fallback model on 404', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(404, { error: { message: 'unavailable for free' } }))
      .mockResolvedValueOnce(modelReply('{"ingredients":[{"name":"우유"}]}', 'fallback/model:free'));
    const res = await setup(fetchImpl, { visionFallbackModel: 'fallback/model:free' })({ image: IMAGE });

    expect(res.status).toBe(200);
    expect(((await res.json()) as RecognizeResponse).model).toBe('fallback/model:free');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchImpl.mock.calls[1][1]?.body as string).model).toBe('fallback/model:free');
  });

  it('does not retry on errors other than 404/429', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(500, {}));
    await setup(fetchImpl, { visionFallbackModel: 'fallback/model:free' })({ image: IMAGE });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('returns 500 SERVER_MISCONFIGURED when the API key is missing', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const res = await setup(fetchImpl, { apiKey: undefined })({ image: IMAGE });
    expect(res.status).toBe(500);
    expect(await errorCode(res)).toBe('SERVER_MISCONFIGURED');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never puts the API key in an error response', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(401, { error: { message: 'bad key' } }));
    const res = await setup(fetchImpl)({ image: IMAGE });
    expect(await res.text()).not.toContain(KEY);
  });
});
