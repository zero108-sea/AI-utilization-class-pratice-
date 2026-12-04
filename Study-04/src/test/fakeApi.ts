import { vi } from 'vitest';
import type { Profile, Recipe, SavedRecipe } from '../../shared/types.ts';
import { ApiClientError, type Api } from '../lib/api.ts';

/** In-memory stand-in for the server, with every method a vi.fn spy. */
export function makeFakeApi(overrides: Partial<Api> = {}) {
  const profiles = new Map<string, Profile>();
  const saved = new Map<string, Map<string, SavedRecipe>>();
  let seq = 0;
  const notFound = () => new ApiClientError('NOT_FOUND');
  const getProfile = (id: string) => {
    const p = profiles.get(id);
    if (!p) throw notFound();
    return p;
  };
  const box = (pid: string) => {
    getProfile(pid);
    if (!saved.has(pid)) saved.set(pid, new Map());
    return saved.get(pid)!;
  };

  const api: Api = {
    recognize: vi.fn(async () => ({ model: 'm', ingredients: [] })),
    generateRecipes: vi.fn(async () => ({ model: 'm', recipes: [] })),
    createProfile: vi.fn(async (input) => {
      const now = new Date().toISOString();
      const p: Profile = { ...input, id: `p${++seq}`, createdAt: now, updatedAt: now };
      profiles.set(p.id, p);
      return p;
    }),
    getProfile: vi.fn(async (id) => getProfile(id)),
    updateProfile: vi.fn(async (id, patch) => {
      const p = { ...getProfile(id), ...patch };
      profiles.set(id, p);
      return p;
    }),
    deleteProfile: vi.fn(async (id) => {
      getProfile(id);
      profiles.delete(id);
      saved.delete(id);
    }),
    listSaved: vi.fn(async (pid, filter = {}) =>
      [...box(pid).values()]
        .filter((s) => !filter.q || s.recipe.title.includes(filter.q))
        .filter((s) => !filter.cuisine || s.recipe.cuisine === filter.cuisine)
        .map((s) => ({ ...s.recipe, rating: s.rating, savedAt: s.savedAt })),
    ),
    getSaved: vi.fn(async (pid, rid) => {
      const s = box(pid).get(rid);
      if (!s) throw notFound();
      return s;
    }),
    saveRecipe: vi.fn(async (pid, recipe: Recipe) => {
      const b = box(pid);
      if (!b.has(recipe.id)) b.set(recipe.id, { recipe, memo: '', rating: null, savedAt: new Date().toISOString() });
      return b.get(recipe.id)!;
    }),
    updateSaved: vi.fn(async (pid, rid, patch) => {
      const s = box(pid).get(rid);
      if (!s) throw notFound();
      const next = { ...s, ...patch } as SavedRecipe;
      box(pid).set(rid, next);
      return next;
    }),
    deleteSaved: vi.fn(async (pid, rid) => {
      if (!box(pid).delete(rid)) throw notFound();
    }),
    ...overrides,
  };
  return { api, profiles, saved };
}

export function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 'r1',
    title: '두부 김치 볶음',
    summary: '10분 반찬',
    cuisine: 'korean',
    minutes: 15,
    difficulty: 'easy',
    servings: 2,
    ingredients: [
      { name: '두부', amount: '1모', have: true },
      { name: '돼지고기', amount: '150g', have: false },
    ],
    steps: ['두부를 썬다.', '중불에서 3분 볶는다.'],
    tips: '김치가 덜 익었으면 설탕을 조금.',
    ...over,
  };
}
