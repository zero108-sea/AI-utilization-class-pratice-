import { ApiError } from './errors.ts';

/** Pull a JSON object out of model text that may be wrapped in code fences or prose. */
export function parseModelJson(text: string): unknown {
  const unfenced = text.replace(/```(?:json)?/gi, '');
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new ApiError(502, 'BAD_MODEL_OUTPUT', 'Model response contains no JSON object');
  }
  try {
    return JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    throw new ApiError(502, 'BAD_MODEL_OUTPUT', 'Model response is not valid JSON');
  }
}

/** Trimmed, de-duplicated list of non-empty strings, or null if `value` is not such a list. */
export function stringList(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (trimmed.length > maxLength) return null;
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}
