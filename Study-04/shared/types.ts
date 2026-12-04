// Types shared by the API server and the browser app.

export const CATEGORIES = ['채소', '과일', '육류', '해산물', '유제품', '달걀', '소스·양념', '기타'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Confidence = 'high' | 'medium' | 'low';

export interface Ingredient {
  name: string;
  quantity: string | null;
  category: Category;
  confidence: Confidence;
}

export interface RecognizeResponse {
  ingredients: Ingredient[];
  model: string;
}

// ---- Step 2: recipes ----

/** Seasonings assumed to be in every kitchen; never counted as "to buy". */
export const BASIC_SEASONINGS = ['소금', '후추', '식용유', '설탕', '간장', '물'] as const;

export const CUISINES = ['korean', 'western', 'chinese', 'japanese', 'other'] as const;
export type Cuisine = (typeof CUISINES)[number];
export type Difficulty = 'easy' | 'medium';

export interface RecipeOptions {
  servings: number; // 1–4
  maxMinutes: 15 | 30 | 60 | null; // null = any
  difficulty: Difficulty | 'any';
  cuisine: Exclude<Cuisine, 'other'> | 'any';
  maxMissing: 0 | 2 | null; // null = any
}

export const DEFAULT_RECIPE_OPTIONS: RecipeOptions = {
  servings: 2,
  maxMinutes: 30,
  difficulty: 'any',
  cuisine: 'any',
  maxMissing: 2,
};

export interface RecipeIngredient {
  name: string;
  amount: string;
  have: boolean;
}

export interface Recipe {
  id: string;
  title: string;
  summary: string;
  cuisine: Cuisine;
  minutes: number;
  difficulty: Difficulty;
  servings: number;
  ingredients: RecipeIngredient[];
  steps: string[];
  tips: string;
}

export interface RecipesRequest {
  ingredients: string[];
  options: RecipeOptions;
  excludeTitles?: string[];
  profileId?: string | null;
}

export interface RecipesResponse {
  recipes: Recipe[];
  model: string;
}

// ---- Step 3: profiles and saved recipes ----

export const DIETS = ['none', 'vegetarian', 'vegan', 'pescatarian'] as const;
export type Diet = (typeof DIETS)[number];
export const SKILLS = ['beginner', 'intermediate'] as const;
export type Skill = (typeof SKILLS)[number];

export interface ProfileInput {
  nickname: string;
  allergies: string[];
  diet: Diet;
  dislikes: string[];
  skill: Skill;
}

export interface Profile extends ProfileInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedRecipeSummary {
  id: string;
  title: string;
  summary: string;
  cuisine: Cuisine;
  minutes: number;
  difficulty: Difficulty;
  rating: number | null;
  savedAt: string;
}

export interface SavedRecipe {
  recipe: Recipe;
  memo: string;
  rating: number | null;
  savedAt: string;
}

// ---- Errors ----

export type ErrorCode =
  | 'INVALID_IMAGE'
  | 'INVALID_INGREDIENTS'
  | 'NO_RECIPES'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'LIMIT_REACHED'
  | 'MODEL_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'BAD_MODEL_OUTPUT'
  | 'UPSTREAM_ERROR'
  | 'SERVER_MISCONFIGURED';

export interface ErrorResponse {
  error: { code: ErrorCode; message: string; fields?: Record<string, string> };
}
