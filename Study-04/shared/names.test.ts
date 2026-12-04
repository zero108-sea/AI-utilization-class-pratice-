import { describe, expect, it } from 'vitest';
import { allergenInText, allergenMatch, findAllergen, findMatch, namesMatch } from './names.ts';

describe('allergenMatch (ingredient names, no minimum length)', () => {
  it.each([
    ['게', '꽃게', true],
    ['굴', '굴소스', true],
    ['닭', '닭가슴살', true],
    ['새우', '건새우', true],
    ['달걀', '달 걀', true],
    ['새우젓', '새우', true],
    ['게', '두부', false],
    ['', '두부', false],
  ])('%s in %s -> %s', (allergen, name, expected) => {
    expect(allergenMatch(allergen, name)).toBe(expected);
  });

  it('findAllergen returns the matching allergy', () => {
    expect(findAllergen('꽃게', ['우유', '게'])).toBe('게');
    expect(findAllergen('굴소스', ['굴'])).toBe('굴');
    expect(findAllergen('두부', ['게', '굴'])).toBeUndefined();
  });
});

describe('allergenInText (titles, steps, tips)', () => {
  it.each([
    ['게', '게살을 넣고 볶는다', true],
    ['굴', '굴소스 1큰술을 넣는다', true],
    ['닭', '닭가슴살을 찢는다', true],
    ['새우', '마지막에 건새우를 뿌린다', true],
    // 1-char allergens must not hit common Korean endings like "-게".
    ['게', '부드럽게 볶는다', false],
    ['게', '두부를 노릇하게 굽는다', false],
  ])('%s in "%s" -> %s', (allergen, text, expected) => {
    expect(allergenInText(allergen, text)).toBe(expected);
  });
});

describe('namesMatch / findMatch (ownership) unchanged', () => {
  it('still requires 2+ chars for partial matches', () => {
    expect(namesMatch('파', '양파')).toBe(false);
    expect(findMatch('게', ['꽃게'])).toBeUndefined();
    expect(findMatch('돼지고기 앞다리살', ['돼지고기'])).toBe('돼지고기');
  });
});
