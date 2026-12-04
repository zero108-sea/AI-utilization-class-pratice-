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
