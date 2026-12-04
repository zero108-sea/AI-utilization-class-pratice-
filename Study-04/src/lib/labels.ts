import type { Cuisine, Diet, Difficulty, RecipeOptions, Skill } from '../../shared/types.ts';

export const CUISINE_LABEL: Record<Cuisine, string> = {
  korean: '한식',
  western: '양식',
  chinese: '중식',
  japanese: '일식',
  other: '기타',
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: '쉬움', medium: '보통' };

export const DIET_LABEL: Record<Diet, string> = {
  none: '제한 없음',
  vegetarian: '채식 (달걀·유제품 가능)',
  vegan: '비건',
  pescatarian: '페스코 (생선·해산물 가능)',
};

export const SKILL_LABEL: Record<Skill, string> = { beginner: '초보', intermediate: '어느 정도 해 봤어요' };

export const MINUTES_CHOICES: { value: RecipeOptions['maxMinutes']; label: string }[] = [
  { value: 15, label: '15분' },
  { value: 30, label: '30분' },
  { value: 60, label: '60분' },
  { value: null, label: '상관없음' },
];

export const MISSING_CHOICES: { value: RecipeOptions['maxMissing']; label: string }[] = [
  { value: 0, label: '가진 재료만' },
  { value: 2, label: '2개까지' },
  { value: null, label: '상관없음' },
];
