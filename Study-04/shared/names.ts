// Loose ingredient-name matching shared by server rules and client warnings.

export function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

/**
 * True when two ingredient names refer to the same thing, loosely:
 * "돼지고기 앞다리살" matches "돼지고기", "대파" matches "대파". Names shorter
 * than 2 characters only match exactly, so "파" does not match "양파".
 */
export function namesMatch(a: string, b: string): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 2 && long.includes(short);
}

/** Returns the first entry of `list` that matches `name`, if any. */
export function findMatch(name: string, list: readonly string[]): string | undefined {
  return list.find((entry) => namesMatch(name, entry));
}

/**
 * Allergy check for an ingredient name. Deliberately looser than `namesMatch`
 * (over-filtering is the safe direction): normalized substring containment in
 * either direction with no minimum length, so "게" hits "꽃게", "굴" hits
 * "굴소스", "닭" hits "닭가슴살".
 */
export function allergenMatch(allergen: string, name: string): boolean {
  const a = normalizeName(allergen);
  const n = normalizeName(name);
  if (!a || !n) return false;
  return n.includes(a) || a.includes(n);
}

/** Returns the first allergy in `allergies` that matches ingredient `name`, if any. */
export function findAllergen(name: string, allergies: readonly string[]): string | undefined {
  return allergies.find((a) => allergenMatch(a, name));
}

/**
 * Allergy check for free text (recipe title, steps, tips). Allergens of 2+
 * characters match as a substring anywhere. A 1-character allergen only
 * matches a word that starts with it ("게살", "굴소스를", "닭을"); plain
 * substring would hit common endings like "부드럽게" and drop every recipe.
 * Compounds such as "꽃게" are still caught via the ingredient list.
 */
export function allergenInText(allergen: string, text: string): boolean {
  const a = normalizeName(allergen);
  if (!a) return false;
  if (a.length >= 2) return normalizeName(text).includes(a);
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => word.startsWith(a));
}
