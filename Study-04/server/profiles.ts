import { randomUUID } from 'node:crypto';
import {
  DIETS,
  SKILLS,
  type Diet,
  type Profile,
  type ProfileInput,
  type Recipe,
  type SavedRecipe,
  type SavedRecipeSummary,
  type Skill,
} from '../shared/types.ts';
import type { Db } from './db.ts';
import { ApiError, validationError } from './errors.ts';
import { stringList } from './parse.ts';

export const MAX_SAVED_RECIPES = 500;
export const MAX_MEMO = 500;

// ---------- validation ----------

/** Validate a full profile (create) or a partial one (update). */
export function validateProfileInput(body: unknown, partial: false): ProfileInput;
export function validateProfileInput(body: unknown, partial: true): Partial<ProfileInput>;
export function validateProfileInput(body: unknown, partial: boolean): Partial<ProfileInput> {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: Partial<ProfileInput> = {};
  const fields: Record<string, string> = {};

  if (b.nickname !== undefined || !partial) {
    const nickname = typeof b.nickname === 'string' ? b.nickname.trim() : '';
    if ([...nickname].length < 2 || [...nickname].length > 12) fields.nickname = '닉네임은 2~12자로 써 주세요.';
    else out.nickname = nickname;
  }
  for (const key of ['allergies', 'dislikes'] as const) {
    if (b[key] === undefined) {
      if (!partial) out[key] = [];
      continue;
    }
    const list = stringList(b[key], 20, 20);
    if (!list) fields[key] = '20자 이하 재료 이름을 20개까지 넣을 수 있어요.';
    else out[key] = list;
  }
  if (b.diet !== undefined || !partial) {
    const diet = b.diet ?? 'none';
    if (!DIETS.includes(diet as Diet)) fields.diet = '식단 선택이 올바르지 않아요.';
    else out.diet = diet as Diet;
  }
  if (b.skill !== undefined || !partial) {
    const skill = b.skill ?? 'beginner';
    if (!SKILLS.includes(skill as Skill)) fields.skill = '요리 실력 선택이 올바르지 않아요.';
    else out.skill = skill as Skill;
  }

  if (Object.keys(fields).length) throw validationError(fields);
  return out;
}

/** Minimal shape check before storing a recipe that came back from the client. */
export function validateRecipe(body: unknown): Recipe {
  const r = (body ?? {}) as Partial<Recipe>;
  const ok =
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    r.id.length <= 64 &&
    typeof r.title === 'string' &&
    r.title.trim().length > 0 &&
    Array.isArray(r.ingredients) &&
    r.ingredients.length > 0 &&
    Array.isArray(r.steps) &&
    r.steps.length > 0;
  if (!ok) throw validationError({ recipe: 'id, title, ingredients, steps가 필요해요.' });
  return r as Recipe;
}

export function validateSavedPatch(body: unknown): { memo?: string; rating?: number | null } {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: { memo?: string; rating?: number | null } = {};
  const fields: Record<string, string> = {};
  if (b.memo !== undefined) {
    if (typeof b.memo !== 'string' || [...b.memo].length > MAX_MEMO) fields.memo = `메모는 ${MAX_MEMO}자까지 쓸 수 있어요.`;
    else out.memo = b.memo;
  }
  if (b.rating !== undefined) {
    if (b.rating !== null && !(Number.isInteger(b.rating) && (b.rating as number) >= 1 && (b.rating as number) <= 5)) {
      fields.rating = '별점은 1~5 사이예요.';
    } else out.rating = b.rating as number | null;
  }
  if (Object.keys(fields).length) throw validationError(fields);
  return out;
}

// ---------- repository ----------

interface ProfileRow {
  id: string;
  nickname: string;
  allergies: string;
  diet: Diet;
  dislikes: string;
  skill: Skill;
  created_at: string;
  updated_at: string;
}

function toProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    nickname: row.nickname,
    allergies: JSON.parse(row.allergies),
    diet: row.diet,
    dislikes: JSON.parse(row.dislikes),
    skill: row.skill,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} not found`);

export function createProfile(db: Db, input: ProfileInput): Profile {
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO profiles (id, nickname, allergies, diet, dislikes, skill, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.nickname, JSON.stringify(input.allergies), input.diet, JSON.stringify(input.dislikes), input.skill, now, now);
  return getProfile(db, id);
}

export function findProfile(db: Db, id: string): Profile | null {
  const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as ProfileRow | undefined;
  return row ? toProfile(row) : null;
}

export function getProfile(db: Db, id: string): Profile {
  const profile = findProfile(db, id);
  if (!profile) throw notFound('Profile');
  return profile;
}

export function updateProfile(db: Db, id: string, patch: Partial<ProfileInput>): Profile {
  const next = { ...getProfile(db, id), ...patch };
  db.prepare(
    `UPDATE profiles SET nickname = ?, allergies = ?, diet = ?, dislikes = ?, skill = ?, updated_at = ? WHERE id = ?`,
  ).run(next.nickname, JSON.stringify(next.allergies), next.diet, JSON.stringify(next.dislikes), next.skill, new Date().toISOString(), id);
  return getProfile(db, id);
}

export function deleteProfile(db: Db, id: string): void {
  const { changes } = db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
  if (!changes) throw notFound('Profile');
}

interface SavedRow {
  recipe: string;
  memo: string;
  rating: number | null;
  saved_at: string;
}

function toSaved(row: SavedRow): SavedRecipe {
  return { recipe: JSON.parse(row.recipe), memo: row.memo, rating: row.rating, savedAt: row.saved_at };
}

export function listSaved(db: Db, profileId: string, query: { q?: string; cuisine?: string }): SavedRecipeSummary[] {
  getProfile(db, profileId);
  const rows = db
    .prepare('SELECT recipe, memo, rating, saved_at FROM saved_recipes WHERE profile_id = ? ORDER BY saved_at DESC')
    .all(profileId) as unknown as SavedRow[];
  const q = query.q?.trim().toLowerCase();
  return rows
    .map(toSaved)
    .filter(({ recipe }) => (!q || recipe.title.toLowerCase().includes(q)) && (!query.cuisine || recipe.cuisine === query.cuisine))
    .map(({ recipe, rating, savedAt }) => ({
      id: recipe.id,
      title: recipe.title,
      summary: recipe.summary,
      cuisine: recipe.cuisine,
      minutes: recipe.minutes,
      difficulty: recipe.difficulty,
      rating,
      savedAt,
    }));
}

export function getSaved(db: Db, profileId: string, recipeId: string): SavedRecipe {
  const row = db
    .prepare('SELECT recipe, memo, rating, saved_at FROM saved_recipes WHERE profile_id = ? AND id = ?')
    .get(profileId, recipeId) as SavedRow | undefined;
  if (!row) throw notFound('Saved recipe');
  return toSaved(row);
}

/** Save a recipe. Returns `created: false` with the existing entry if it was already saved. */
export function saveRecipe(db: Db, profileId: string, recipe: Recipe): { created: boolean; saved: SavedRecipe } {
  getProfile(db, profileId);
  const existing = db.prepare('SELECT 1 FROM saved_recipes WHERE profile_id = ? AND id = ?').get(profileId, recipe.id);
  if (existing) return { created: false, saved: getSaved(db, profileId, recipe.id) };

  const { n } = db.prepare('SELECT COUNT(*) AS n FROM saved_recipes WHERE profile_id = ?').get(profileId) as { n: number };
  if (n >= MAX_SAVED_RECIPES) {
    throw new ApiError(409, 'LIMIT_REACHED', `A profile can save up to ${MAX_SAVED_RECIPES} recipes`);
  }
  db.prepare('INSERT INTO saved_recipes (id, profile_id, recipe, title, saved_at) VALUES (?, ?, ?, ?, ?)').run(
    recipe.id,
    profileId,
    JSON.stringify(recipe),
    recipe.title,
    new Date().toISOString(),
  );
  return { created: true, saved: getSaved(db, profileId, recipe.id) };
}

export function updateSaved(db: Db, profileId: string, recipeId: string, patch: { memo?: string; rating?: number | null }): SavedRecipe {
  const current = getSaved(db, profileId, recipeId);
  db.prepare('UPDATE saved_recipes SET memo = ?, rating = ? WHERE profile_id = ? AND id = ?').run(
    patch.memo ?? current.memo,
    patch.rating === undefined ? current.rating : patch.rating,
    profileId,
    recipeId,
  );
  return getSaved(db, profileId, recipeId);
}

export function deleteSaved(db: Db, profileId: string, recipeId: string): void {
  const { changes } = db.prepare('DELETE FROM saved_recipes WHERE profile_id = ? AND id = ?').run(profileId, recipeId);
  if (!changes) throw notFound('Saved recipe');
}
