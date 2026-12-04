import { describe, expect, it } from 'vitest';
import { namesMatch } from '../shared/names.ts';
import { DEFAULT_RECIPE_OPTIONS, type RecipeOptions } from '../shared/types.ts';
import { ApiError } from './errors.ts';
import { buildRecipeMessages, normalizeRecipes, validateRecipesInput, type RecipeRules } from './recipes.ts';

function codeOf(fn: () => unknown) {
  try {
    fn();
  } catch (err) {
    return err instanceof ApiError ? err.code : 'not ApiError';
  }
  return 'no error';
}

function recipe(over: Record<string, unknown> = {}) {
  return {
    title: '두부 김치 볶음',
    summary: '10분 반찬',
    cuisine: 'korean',
    minutes: 15,
    difficulty: 'easy',
    ingredients: [
      { name: '두부', amount: '1모', have: false },
      { name: '김치', amount: '1컵' },
      { name: '간장', amount: '1큰술' },
    ],
    steps: ['두부를 썬다.', '중불에서 3분 볶는다.'],
    tips: '',
    ...over,
  };
}

function rules(over: Partial<RecipeRules> = {}, options: Partial<RecipeOptions> = {}): RecipeRules {
  return {
    pantry: ['두부', '김치', '대파'],
    options: { ...DEFAULT_RECIPE_OPTIONS, ...options },
    excludeTitles: [],
    allergies: [],
    ...over,
  };
}

describe('namesMatch', () => {
  it.each([
    ['대파', '대파', true],
    ['돼지고기 앞다리살', '돼지고기', true],
    ['건새우', '새우', true],
    ['양파', '파', false],
    ['두부', '김치', false],
  ])('%s vs %s -> %s', (a, b, expected) => {
    expect(namesMatch(a, b)).toBe(expected);
  });
});

describe('validateRecipesInput', () => {
  it('fills option defaults', () => {
    const input = validateRecipesInput({ ingredients: [' 두부 ', '두부', '김치'] });
    expect(input).toEqual({
      ingredients: ['두부', '김치'],
      options: DEFAULT_RECIPE_OPTIONS,
      excludeTitles: [],
      profileId: null,
    });
  });

  it.each([[{}], [{ ingredients: [] }], [{ ingredients: 'x' }], [{ ingredients: Array(51).fill('a') }]])(
    'rejects bad ingredient list %#',
    (body) => {
      expect(codeOf(() => validateRecipesInput(body))).toBe('INVALID_INGREDIENTS');
    },
  );

  it('rejects bad options with field messages', () => {
    try {
      validateRecipesInput({ ingredients: ['두부'], options: { servings: 9, maxMinutes: 45, cuisine: 'thai' } });
      throw new Error('expected failure');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect(Object.keys((err as ApiError).fields!)).toEqual(['servings', 'maxMinutes', 'cuisine']);
    }
  });
});

describe('buildRecipeMessages', () => {
  it('includes conditions, exclusions and profile constraints', () => {
    const input = validateRecipesInput({ ingredients: ['두부'], excludeTitles: ['김치찌개'], options: { maxMissing: 0 } });
    const [, user] = buildRecipeMessages(input, {
      id: 'p',
      nickname: '지호',
      allergies: ['새우'],
      diet: 'vegetarian',
      dislikes: ['오이'],
      skill: 'beginner',
      createdAt: '',
      updatedAt: '',
    });
    const text = user.content as string;
    expect(text).toContain('가진 재료: 두부');
    expect(text).toContain('없어야 함');
    expect(text).toContain('김치찌개');
    expect(text).toContain('알레르기 (절대 사용 금지): 새우');
    expect(text).toContain('채식');
    expect(text).toContain('오이');
  });
});

describe('normalizeRecipes', () => {
  it('assigns ids, forces servings and recomputes have from the pantry', () => {
    const [r] = normalizeRecipes({ recipes: [recipe()] }, rules({}, { servings: 3 }));
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.servings).toBe(3);
    expect(r.ingredients).toEqual([
      { name: '두부', amount: '1모', have: true }, // model said false; pantry says true
      { name: '김치', amount: '1컵', have: true },
      { name: '간장', amount: '1큰술', have: true }, // basic seasoning
    ]);
  });

  it('drops recipes over the missing-ingredient limit', () => {
    const extra = recipe({
      title: '제육볶음',
      ingredients: [{ name: '돼지고기' }, { name: '고추장' }, { name: '양파' }],
    });
    expect(normalizeRecipes({ recipes: [extra] }, rules({}, { maxMissing: 2 }))).toEqual([]);
    expect(normalizeRecipes({ recipes: [extra] }, rules({}, { maxMissing: null }))).toHaveLength(1);
  });

  it('with maxMissing 0 keeps only pantry + basics recipes', () => {
    const ok = recipe();
    const needsEgg = recipe({ title: '두부 계란전', ingredients: [{ name: '두부' }, { name: '달걀' }] });
    const result = normalizeRecipes({ recipes: [ok, needsEgg] }, rules({}, { maxMissing: 0 }));
    expect(result.map((r) => r.title)).toEqual(['두부 김치 볶음']);
  });

  it('enforces time, difficulty and cuisine options', () => {
    const slow = recipe({ title: 'a', minutes: 50 });
    const hard = recipe({ title: 'b', difficulty: 'medium' });
    const western = recipe({ title: 'c', cuisine: 'western' });
    const opts = { maxMinutes: 30 as const, difficulty: 'easy' as const, cuisine: 'korean' as const };
    expect(normalizeRecipes({ recipes: [slow, hard, western] }, rules({}, opts))).toEqual([]);
  });

  it('drops recipes containing an allergen in title or ingredients', () => {
    const shrimpIng = recipe({ title: '볶음밥', ingredients: [{ name: '두부' }, { name: '건새우' }] });
    const shrimpTitle = recipe({ title: '새우 두부 조림' });
    const safe = recipe({ title: '두부 조림' });
    const result = normalizeRecipes({ recipes: [shrimpIng, shrimpTitle, safe] }, rules({ allergies: ['새우'] }));
    expect(result.map((r) => r.title)).toEqual(['두부 조림']);
  });

  it('drops recipes whose ingredients contain a 1-char allergen (FR-3-10)', () => {
    const crab = recipe({ title: '해물 볶음', ingredients: [{ name: '두부' }, { name: '꽃게' }] });
    const oyster = recipe({ title: '두부 볶음', ingredients: [{ name: '두부' }, { name: '굴소스' }] });
    const chicken = recipe({ title: '샐러드', ingredients: [{ name: '닭가슴살' }] });
    const safe = recipe({ title: '두부 조림' });
    const result = normalizeRecipes({ recipes: [crab, oyster, chicken, safe] }, rules({ allergies: ['게', '굴', '닭'] }));
    expect(result.map((r) => r.title)).toEqual(['두부 조림']);
  });

  it('drops recipes whose allergen appears only in steps or tips', () => {
    const inSteps = recipe({ title: '두부 볶음', steps: ['두부를 썬다.', '굴소스 1큰술을 넣고 볶는다.'] });
    const inTips = recipe({ title: '두부 찜', tips: '건새우를 올리면 더 맛있다.' });
    const safe = recipe({ title: '두부 조림', steps: ['두부를 부드럽게 졸인다.'] });
    const result = normalizeRecipes({ recipes: [inSteps, inTips, safe] }, rules({ allergies: ['굴', '새우', '게'] }));
    expect(result.map((r) => r.title)).toEqual(['두부 조림']);
  });

  it('keeps have strict: a 1-char pantry item does not own a longer ingredient', () => {
    const r = recipe({ ingredients: [{ name: '꽃게' }, { name: '두부' }] });
    const [result] = normalizeRecipes({ recipes: [r] }, rules({ pantry: ['게', '두부'] }));
    expect(result.ingredients.map((i) => i.have)).toEqual([false, true]);
  });

  it('drops excluded, duplicate and malformed recipes, and caps at 3', () => {
    const list = [
      recipe({ title: '김치찌개' }),
      recipe({ title: '두부조림' }),
      recipe({ title: '두부 조림' }),
      recipe({ title: '' }),
      recipe({ title: 'x', steps: [] }),
      recipe({ title: 'y', minutes: 'soon' }),
      recipe({ title: 'z', difficulty: 'hard' }),
      recipe({ title: 'r1' }),
      recipe({ title: 'r2' }),
      recipe({ title: 'r3' }),
    ];
    const result = normalizeRecipes({ recipes: list }, rules({ excludeTitles: ['김치 찌개'] }));
    expect(result.map((r) => r.title)).toEqual(['두부조림', 'r1', 'r2']);
  });

  it('maps unknown cuisine to other', () => {
    const [r] = normalizeRecipes({ recipes: [recipe({ cuisine: 'fusion' })] }, rules());
    expect(r.cuisine).toBe('other');
  });

  it('throws BAD_MODEL_OUTPUT without a recipes array', () => {
    expect(codeOf(() => normalizeRecipes({ items: [] }, rules()))).toBe('BAD_MODEL_OUTPUT');
  });
});
