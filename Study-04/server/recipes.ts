import { randomUUID } from 'node:crypto';
import { allergenInText, allergenMatch, findMatch, normalizeName } from '../shared/names.ts';
import {
  BASIC_SEASONINGS,
  CUISINES,
  DEFAULT_RECIPE_OPTIONS,
  type Cuisine,
  type Difficulty,
  type Profile,
  type Recipe,
  type RecipeIngredient,
  type RecipeOptions,
} from '../shared/types.ts';
import { ApiError, validationError } from './errors.ts';
import type { ChatMessage } from './openrouter.ts';
import { stringList } from './parse.ts';

export const MAX_INGREDIENTS = 50;
export const RECIPES_PER_REQUEST = 3;
/** Ask for a spare recipe so one can be dropped by the rules below. */
const RECIPES_TO_ASK = 4;

export interface RecipesInput {
  ingredients: string[];
  options: RecipeOptions;
  excludeTitles: string[];
  profileId: string | null;
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T | undefined {
  if (value === undefined) return fallback;
  return allowed.includes(value as T) ? (value as T) : undefined;
}

/** Validate the request body of POST /api/recipes, filling option defaults. */
export function validateRecipesInput(body: unknown): RecipesInput {
  const b = (body ?? {}) as Record<string, unknown>;

  const ingredients = stringList(b.ingredients, MAX_INGREDIENTS, 30);
  if (!ingredients || ingredients.length === 0) {
    throw new ApiError(400, 'INVALID_INGREDIENTS', `Send 1–${MAX_INGREDIENTS} ingredient names`);
  }

  const o = (b.options ?? {}) as Record<string, unknown>;
  const d = DEFAULT_RECIPE_OPTIONS;
  const fields: Record<string, string> = {};
  const servings = o.servings === undefined ? d.servings : o.servings;
  if (!Number.isInteger(servings) || (servings as number) < 1 || (servings as number) > 4) {
    fields.servings = '1~4 사이 정수';
  }
  const maxMinutes = oneOf(o.maxMinutes, [15, 30, 60, null] as const, d.maxMinutes);
  if (maxMinutes === undefined) fields.maxMinutes = '15, 30, 60, null 중 하나';
  const difficulty = oneOf(o.difficulty, ['easy', 'medium', 'any'] as const, d.difficulty);
  if (difficulty === undefined) fields.difficulty = 'easy, medium, any 중 하나';
  const cuisine = oneOf(o.cuisine, ['korean', 'western', 'chinese', 'japanese', 'any'] as const, d.cuisine);
  if (cuisine === undefined) fields.cuisine = 'korean, western, chinese, japanese, any 중 하나';
  const maxMissing = oneOf(o.maxMissing, [0, 2, null] as const, d.maxMissing);
  if (maxMissing === undefined) fields.maxMissing = '0, 2, null 중 하나';

  const excludeTitles = b.excludeTitles === undefined ? [] : stringList(b.excludeTitles, 30, 60);
  if (!excludeTitles) fields.excludeTitles = '문자열 배열 (최대 30개)';

  const profileId = b.profileId ?? null;
  if (profileId !== null && typeof profileId !== 'string') fields.profileId = '문자열';

  if (Object.keys(fields).length) throw validationError(fields);

  return {
    ingredients,
    options: {
      servings: servings as number,
      maxMinutes: maxMinutes!,
      difficulty: difficulty!,
      cuisine: cuisine!,
      maxMissing: maxMissing!,
    },
    excludeTitles: excludeTitles!,
    profileId: profileId as string | null,
  };
}

const CUISINE_KO: Record<RecipeOptions['cuisine'], string> = {
  korean: '한식',
  western: '양식',
  chinese: '중식',
  japanese: '일식',
  any: '상관없음',
};

const DIET_KO: Record<Profile['diet'], string> = {
  none: '',
  vegetarian: '채식 (고기·생선 없이, 달걀·유제품은 가능)',
  vegan: '비건 (고기·생선·달걀·유제품·꿀 없이)',
  pescatarian: '페스코 (고기 없이, 생선·해산물은 가능)',
};

const SYSTEM_PROMPT = `너는 한국 가정 요리사다. 사용자가 가진 재료로 만들 수 있는 레시피를 추천한다.
규칙:
- 가진 재료를 최대한 많이 쓴다.
- 조건(조리 시간, 난이도, 요리 종류, 없는 재료 개수)을 반드시 지킨다.
- 기본 양념(${BASIC_SEASONINGS.join(', ')})은 있다고 가정해도 된다.
- 조리 순서는 한 단계에 한 동작만 쓰고, 불 세기와 시간을 숫자로 쓴다 (예: "중불에서 3분 볶는다.").
- 모든 글은 한국어로만 쓴다. 한자나 다른 언어 글자를 섞지 않는다 (예: "달걀물"은 되고 "달걀液"은 안 된다).
- 다른 설명 없이 JSON만 출력한다.

출력 형식:
{"recipes":[{"title":"두부 김치 볶음","summary":"한 줄 소개","cuisine":"korean","minutes":15,"difficulty":"easy",
"ingredients":[{"name":"두부","amount":"1모"}],"steps":["두부는 물기를 빼고 한입 크기로 썬다."],"tips":"한 줄 팁"}]}
- cuisine: korean, western, chinese, japanese, other 중 하나
- difficulty: easy 또는 medium
- minutes: 전체 조리 시간(분), 정수`;

export function buildRecipeMessages(input: RecipesInput, profile: Profile | null): ChatMessage[] {
  const { options } = input;
  const lines = [
    `가진 재료: ${input.ingredients.join(', ')}`,
    `인분: ${options.servings}인분`,
    `최대 조리 시간: ${options.maxMinutes === null ? '상관없음' : `${options.maxMinutes}분 이내`}`,
    `난이도: ${options.difficulty === 'any' ? '상관없음' : options.difficulty === 'easy' ? '쉬움(easy)만' : '보통(medium)까지'}`,
    `요리 종류: ${CUISINE_KO[options.cuisine]}`,
    `가진 재료 외에 사야 할 재료: ${
      options.maxMissing === null ? '상관없음' : options.maxMissing === 0 ? '없어야 함 (가진 재료와 기본 양념만)' : `${options.maxMissing}개까지`
    }`,
  ];
  if (input.excludeTitles.length) lines.push(`이미 추천한 레시피 (제외): ${input.excludeTitles.join(', ')}`);
  if (profile) {
    if (profile.allergies.length) lines.push(`알레르기 (절대 사용 금지): ${profile.allergies.join(', ')}`);
    if (profile.diet !== 'none') lines.push(`식단: ${DIET_KO[profile.diet]}`);
    if (profile.dislikes.length) lines.push(`싫어하는 재료 (되도록 피함): ${profile.dislikes.join(', ')}`);
    if (profile.skill === 'beginner') lines.push('요리 실력: 초보 (어려운 기술 없이, 단계를 자세히)');
  }
  lines.push(`서로 다른 레시피 ${RECIPES_TO_ASK}개를 JSON으로 추천해 줘.`);

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n') },
  ];
}

export interface RecipeRules {
  pantry: string[];
  options: RecipeOptions;
  excludeTitles: string[];
  allergies: string[];
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Turn model output into recipes we can trust: drop malformed ones, recompute
 * `have` from the user's pantry, and drop any that break the user's conditions
 * or contain an allergen. Never trusts the model's own claims.
 */
export function normalizeRecipes(parsed: unknown, rules: RecipeRules): Recipe[] {
  const list = (parsed as { recipes?: unknown } | null)?.recipes;
  if (!Array.isArray(list)) {
    throw new ApiError(502, 'BAD_MODEL_OUTPUT', 'Model response has no "recipes" array');
  }
  const { options } = rules;
  const excluded = new Set(rules.excludeTitles.map(normalizeName));
  const seen = new Set<string>();
  const out: Recipe[] = [];

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;

    const title = str(r.title);
    const minutes = Number(r.minutes);
    const steps = Array.isArray(r.steps) ? r.steps.map(str).filter(Boolean) : [];
    const rawIngredients = Array.isArray(r.ingredients) ? r.ingredients : [];
    if (!title || !Number.isFinite(minutes) || minutes <= 0 || steps.length === 0 || rawIngredients.length === 0) continue;

    const key = normalizeName(title);
    if (excluded.has(key) || seen.has(key)) continue;

    const difficulty: Difficulty | null = r.difficulty === 'easy' || r.difficulty === 'medium' ? r.difficulty : null;
    if (!difficulty) continue;
    if (options.difficulty !== 'any' && difficulty !== options.difficulty) continue;
    if (options.maxMinutes !== null && minutes > options.maxMinutes) continue;
    const cuisine: Cuisine = CUISINES.includes(r.cuisine as Cuisine) ? (r.cuisine as Cuisine) : 'other';
    if (options.cuisine !== 'any' && cuisine !== options.cuisine) continue;

    const ingredients: RecipeIngredient[] = [];
    for (const ing of rawIngredients) {
      const name = typeof ing === 'string' ? ing.trim() : str((ing as Record<string, unknown> | null)?.name);
      if (!name) continue;
      const amount = typeof ing === 'string' ? '' : str((ing as Record<string, unknown>).amount);
      const have = Boolean(findMatch(name, rules.pantry) || findMatch(name, BASIC_SEASONINGS));
      ingredients.push({ name, amount, have });
    }
    if (ingredients.length === 0) continue;

    const tips = str(r.tips);
    const texts = [title, ...steps, tips];
    const hasAllergen = rules.allergies.some(
      (a) => ingredients.some((i) => allergenMatch(a, i.name)) || texts.some((t) => allergenInText(a, t)),
    );
    if (hasAllergen) continue;

    const missing = ingredients.filter((i) => !i.have).length;
    if (options.maxMissing !== null && missing > options.maxMissing) continue;

    seen.add(key);
    out.push({
      id: randomUUID(),
      title,
      summary: str(r.summary),
      cuisine,
      minutes: Math.round(minutes),
      difficulty,
      servings: options.servings,
      ingredients,
      steps,
      tips,
    });
    if (out.length === RECIPES_PER_REQUEST) break;
  }
  return out;
}
