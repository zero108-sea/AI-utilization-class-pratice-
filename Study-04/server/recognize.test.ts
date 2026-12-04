import { describe, expect, it } from 'vitest';
import { ApiError } from './errors.ts';
import { normalizeIngredients, parseModelJson, validateImageDataUrl } from './recognize.ts';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

function codeOf(fn: () => unknown) {
  try {
    fn();
  } catch (err) {
    return err instanceof ApiError ? err.code : 'not ApiError';
  }
  return 'no error';
}

describe('validateImageDataUrl', () => {
  it('accepts a PNG data URL', () => {
    expect(validateImageDataUrl(TINY_PNG)).toBe(TINY_PNG);
  });

  it.each([
    ['missing', undefined],
    ['not a string', 42],
    ['plain URL', 'https://example.com/a.jpg'],
    ['gif', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='],
    ['empty payload', 'data:image/jpeg;base64,'],
  ])('rejects %s', (_label, value) => {
    expect(codeOf(() => validateImageDataUrl(value))).toBe('INVALID_IMAGE');
  });

  it('rejects images over 10MB', () => {
    const big = 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((10 * 1024 * 1024 * 4) / 3) + 8);
    expect(codeOf(() => validateImageDataUrl(big))).toBe('INVALID_IMAGE');
  });
});

describe('parseModelJson', () => {
  it('parses plain JSON', () => {
    expect(parseModelJson('{"ingredients":[]}')).toEqual({ ingredients: [] });
  });

  it('strips code fences and surrounding prose', () => {
    const text = '다음은 결과입니다.\n```json\n{"ingredients":[{"name":"우유"}]}\n```\n끝.';
    expect(parseModelJson(text)).toEqual({ ingredients: [{ name: '우유' }] });
  });

  it('throws BAD_MODEL_OUTPUT when there is no JSON', () => {
    expect(codeOf(() => parseModelJson('재료를 찾을 수 없습니다.'))).toBe('BAD_MODEL_OUTPUT');
  });

  it('throws BAD_MODEL_OUTPUT on broken JSON', () => {
    expect(codeOf(() => parseModelJson('{"ingredients": [ {"name": }'))).toBe('BAD_MODEL_OUTPUT');
  });
});

describe('normalizeIngredients', () => {
  it('keeps valid items and fills defaults', () => {
    expect(
      normalizeIngredients({
        ingredients: [{ name: ' 달걀 ', quantity: '6개', category: '달걀', confidence: 'high' }, { name: '대파' }],
      }),
    ).toEqual([
      { name: '달걀', quantity: '6개', category: '달걀', confidence: 'high' },
      { name: '대파', quantity: null, category: '기타', confidence: 'medium' },
    ]);
  });

  it('maps unknown categories to 기타 and drops nameless items', () => {
    const result = normalizeIngredients({
      ingredients: [{ name: '두부', category: '콩류' }, { name: '' }, { quantity: '1개' }, null, 'x'],
    });
    expect(result).toEqual([{ name: '두부', quantity: null, category: '기타', confidence: 'medium' }]);
  });

  it('merges duplicates, keeping the higher confidence', () => {
    const result = normalizeIngredients({
      ingredients: [
        { name: '우유', quantity: '1병', category: '유제품', confidence: 'low' },
        { name: '우유', category: '유제품', confidence: 'high' },
      ],
    });
    expect(result).toEqual([{ name: '우유', quantity: '1병', category: '유제품', confidence: 'high' }]);
  });

  it('throws BAD_MODEL_OUTPUT when ingredients is not an array', () => {
    expect(codeOf(() => normalizeIngredients({ items: [] }))).toBe('BAD_MODEL_OUTPUT');
  });
});
