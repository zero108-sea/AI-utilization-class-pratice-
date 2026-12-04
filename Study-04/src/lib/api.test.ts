import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, createApi } from './api.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('api client', () => {
  it('returns the server result', async () => {
    const body = { ingredients: [], model: 'm' };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(200, body));
    await expect(createApi(fetchImpl).recognize('data:x')).resolves.toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith('/api/recognize', expect.objectContaining({ method: 'POST' }));
  });

  it('turns a server error code into a user message and keeps field errors', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json(400, { error: { code: 'VALIDATION_ERROR', message: 'x', fields: { nickname: '짧음' } } }));
    await expect(createApi(fetchImpl).createProfile({} as never)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { nickname: '짧음' },
    });
  });

  it('reports a network failure', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    await expect(createApi(fetchImpl).recognize('data:x')).rejects.toBeInstanceOf(ApiClientError);
    await expect(createApi(fetchImpl).recognize('data:x')).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('treats an unreadable error body as UPSTREAM_ERROR', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>', { status: 502 }));
    await expect(createApi(fetchImpl).recognize('data:x')).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('handles 204 and encodes path segments and query', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, { recipes: [] }));
    const api = createApi(fetchImpl);
    await expect(api.deleteSaved('p/1', 'r 1')).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/profiles/p%2F1/recipes/r%201');
    await api.listSaved('p', { q: '두부', cuisine: 'korean' });
    expect(fetchImpl.mock.calls[1][0]).toBe('/api/profiles/p/recipes?q=%EB%91%90%EB%B6%80&cuisine=korean');
  });
});
