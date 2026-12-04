import { useEffect, useState } from 'react';

export const KEYS = {
  ingredients: 'fridge.ingredients',
  options: 'fridge.options',
  recipes: 'fridge.recipes',
  recipesFor: 'fridge.recipesFor',
  seenTitles: 'fridge.seenTitles',
  profileIds: 'fridge.profileIds',
  activeProfile: 'fridge.activeProfileId',
  profileSkipped: 'fridge.profileSkipped',
} as const;

export function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** useState that mirrors its value into Web Storage, so a reload keeps it. */
export function useStoredState<T>(storage: Storage, key: string, initial: T) {
  const [value, setValue] = useState<T>(() => readJson(storage, key, initial));
  useEffect(() => {
    if (value === null || value === undefined) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  }, [storage, key, value]);
  return [value, setValue] as const;
}
