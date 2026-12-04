import { describe, expect, it, vi } from 'vitest';
import type { ErrorResponse, Profile, Recipe, RecipesResponse, SavedRecipe, SavedRecipeSummary } from '../shared/types.ts';
import { createApp } from './app.ts';
import type { Config } from './config.ts';
import { openDb } from './db.ts';

const config: Config = {
  apiKey: 'sk-or-v1-test',
  visionModel: 'vision/model',
  visionFallbackModel: null,
  textModel: 'text/model',
  textFallbackModel: null,
  port: 0,
  timeoutMs: 1000,
  dbPath: ':memory:',
};

const modelReply = (recipes: unknown[]) =>
  new Response(JSON.stringify({ model: 'text/model', choices: [{ message: { content: JSON.stringify({ recipes }) } }] }), {
    status: 200,
  });

const rawRecipe = (title: string, ingredients = [{ name: '두부', amount: '1모' }]) => ({
  title,
  summary: 's',
  cuisine: 'korean',
  minutes: 10,
  difficulty: 'easy',
  ingredients,
  steps: ['한다.'],
  tips: '',
});

function setup(fetchImpl: typeof fetch = vi.fn<typeof fetch>()) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const app = createApp({ config, db: openDb(':memory:'), fetchImpl });
  const call = async <T = unknown>(method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
  return { call, fetchImpl };
}

async function makeProfile(call: ReturnType<typeof setup>['call'], over: Record<string, unknown> = {}) {
  const res = await call<{ profile: Profile }>('POST', '/api/profiles', { nickname: '지호', ...over });
  expect(res.status).toBe(201);
  return res.body.profile;
}

describe('POST /api/recipes', () => {
  it('returns recipes with server-computed fields', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(modelReply([rawRecipe('두부부침')]));
    const { call } = setup(fetchImpl);
    const res = await call<RecipesResponse>('POST', '/api/recipes', { ingredients: ['두부'] });
    expect(res.status).toBe(200);
    expect(res.body.recipes[0]).toMatchObject({ title: '두부부침', servings: 2, ingredients: [{ name: '두부', have: true }] });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1]?.body as string);
    expect(sent).toMatchObject({ model: 'text/model', temperature: 0.7 });
  });

  it('asks again once when nothing passes the rules, then gives 422', async () => {
    const bad = rawRecipe('제육', [{ name: '돼지고기', amount: '' }, { name: '고추장', amount: '' }, { name: '양파', amount: '' }]);
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => modelReply([bad]));
    const { call } = setup(fetchImpl);
    const res = await call<ErrorResponse>('POST', '/api/recipes', { ingredients: ['두부'] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_RECIPES');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('succeeds on the second attempt', async () => {
    const bad = rawRecipe('x', [{ name: 'a1', amount: '' }, { name: 'b2', amount: '' }, { name: 'c3', amount: '' }]);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(modelReply([bad]))
      .mockResolvedValueOnce(modelReply([rawRecipe('두부국')]));
    const { call } = setup(fetchImpl);
    const res = await call<RecipesResponse>('POST', '/api/recipes', { ingredients: ['두부'] });
    expect(res.status).toBe(200);
    expect(res.body.recipes.map((r) => r.title)).toEqual(['두부국']);
  });

  it('applies the profile: allergen recipes are filtered and the prompt mentions them', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        modelReply([rawRecipe('새우 두부볶음', [{ name: '두부', amount: '' }, { name: '새우', amount: '' }]), rawRecipe('두부조림')]),
      );
    const { call } = setup(fetchImpl);
    const profile = await makeProfile(call, { allergies: ['새우'] });
    const res = await call<RecipesResponse>('POST', '/api/recipes', { ingredients: ['두부'], profileId: profile.id });

    expect(res.body.recipes.map((r) => r.title)).toEqual(['두부조림']);
    const prompt = JSON.parse(fetchImpl.mock.calls[0][1]?.body as string).messages[1].content;
    expect(prompt).toContain('알레르기 (절대 사용 금지): 새우');
  });

  it('404s on an unknown profileId without calling the model', async () => {
    const { call, fetchImpl } = setup();
    const res = await call<ErrorResponse>('POST', '/api/recipes', { ingredients: ['두부'], profileId: 'nope' });
    expect(res.status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('400s on an empty ingredient list', async () => {
    const { call } = setup();
    const res = await call<ErrorResponse>('POST', '/api/recipes', { ingredients: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INGREDIENTS');
  });
});

describe('profiles API', () => {
  it('creates, reads, updates and deletes a profile', async () => {
    const { call } = setup();
    const p = await makeProfile(call, { allergies: ['땅콩', '땅콩', ' '], diet: 'vegan' });
    expect(p).toMatchObject({ nickname: '지호', allergies: ['땅콩'], diet: 'vegan', dislikes: [], skill: 'beginner' });

    expect((await call<{ profile: Profile }>('GET', `/api/profiles/${p.id}`)).body.profile.id).toBe(p.id);

    const updated = await call<{ profile: Profile }>('PATCH', `/api/profiles/${p.id}`, { skill: 'intermediate' });
    expect(updated.body.profile).toMatchObject({ nickname: '지호', skill: 'intermediate', diet: 'vegan' });

    expect((await call('DELETE', `/api/profiles/${p.id}`)).status).toBe(204);
    expect((await call('GET', `/api/profiles/${p.id}`)).status).toBe(404);
  });

  it('validates nickname and enums', async () => {
    const { call } = setup();
    const res = await call<ErrorResponse>('POST', '/api/profiles', { nickname: '지', diet: 'keto', allergies: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.error.fields!).sort()).toEqual(['allergies', 'diet', 'nickname']);
  });
});

describe('saved recipes API', () => {
  const recipe: Recipe = {
    id: 'r-1',
    title: '두부조림',
    summary: '',
    cuisine: 'korean',
    minutes: 15,
    difficulty: 'easy',
    servings: 2,
    ingredients: [{ name: '두부', amount: '1모', have: true }],
    steps: ['조린다.'],
    tips: '',
  };

  it('saves once, lists, filters, updates memo/rating and deletes', async () => {
    const { call } = setup();
    const p = await makeProfile(call);
    const base = `/api/profiles/${p.id}/recipes`;

    expect((await call('POST', base, recipe)).status).toBe(201);
    expect((await call('POST', base, recipe)).status).toBe(200); // duplicate → existing
    await call('POST', base, { ...recipe, id: 'r-2', title: '파스타', cuisine: 'western' });

    const all = await call<{ recipes: SavedRecipeSummary[] }>('GET', base);
    expect(all.body.recipes.map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
    expect((await call<{ recipes: SavedRecipeSummary[] }>('GET', `${base}?q=두부`)).body.recipes.map((r) => r.id)).toEqual(['r-1']);
    expect((await call<{ recipes: SavedRecipeSummary[] }>('GET', `${base}?cuisine=western`)).body.recipes.map((r) => r.id)).toEqual([
      'r-2',
    ]);

    const patched = await call<{ saved: SavedRecipe }>('PATCH', `${base}/r-1`, { memo: '맛있음', rating: 5 });
    expect(patched.body.saved).toMatchObject({ memo: '맛있음', rating: 5, recipe: { title: '두부조림' } });
    expect((await call<ErrorResponse>('PATCH', `${base}/r-1`, { rating: 6 })).body.error.fields).toHaveProperty('rating');
    expect((await call<ErrorResponse>('PATCH', `${base}/r-1`, { memo: 'a'.repeat(501) })).status).toBe(400);

    expect((await call('DELETE', `${base}/r-1`)).status).toBe(204);
    expect((await call('GET', `${base}/r-1`)).status).toBe(404);
  });

  it('keeps saved recipes per profile and deletes them with the profile', async () => {
    const { call } = setup();
    const a = await makeProfile(call, { nickname: '가가' });
    const b = await makeProfile(call, { nickname: '나나' });
    await call('POST', `/api/profiles/${a.id}/recipes`, recipe);

    expect((await call<{ recipes: unknown[] }>('GET', `/api/profiles/${b.id}/recipes`)).body.recipes).toEqual([]);
    await call('DELETE', `/api/profiles/${a.id}`);
    expect((await call('GET', `/api/profiles/${a.id}/recipes`)).status).toBe(404);
  });

  it('rejects a malformed recipe and unknown profiles', async () => {
    const { call } = setup();
    const p = await makeProfile(call);
    expect((await call('POST', `/api/profiles/${p.id}/recipes`, { title: 'x' })).status).toBe(400);
    expect((await call('POST', '/api/profiles/nope/recipes', recipe)).status).toBe(404);
  });
});
