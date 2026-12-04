import { CATEGORIES, type Category, type Confidence, type Ingredient } from '../shared/types.ts';
import { ApiError } from './errors.ts';
import type { ChatMessage } from './openrouter.ts';

export { parseModelJson } from './parse.ts';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

/** Accept only base64 data URLs of JPEG/PNG/WEBP up to 10MB decoded. */
export function validateImageDataUrl(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_IMAGE', 'Field "image" must be a data URL string');
  }
  const match = DATA_URL_RE.exec(value);
  if (!match) {
    throw new ApiError(400, 'INVALID_IMAGE', 'Image must be a base64 JPEG, PNG or WEBP data URL');
  }
  const b64 = match[2];
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (bytes === 0) throw new ApiError(400, 'INVALID_IMAGE', 'Image is empty');
  if (bytes > MAX_IMAGE_BYTES) throw new ApiError(400, 'INVALID_IMAGE', 'Image is larger than 10MB');
  return value;
}

const SYSTEM_PROMPT = `너는 냉장고 사진에서 식재료를 찾아내는 도우미다.
규칙:
- 사진에 보이는 먹을 수 있는 식재료만 적는다.
- 용기나 포장만 보이고 내용물을 알 수 없으면 적지 않는다.
- 재료 이름은 한국어로 짧게 쓴다 (예: "달걀", "대파", "우유").
- quantity는 사진으로 짐작한 양을 짧게 쓴다 (예: "6개", "1단", "반 병"). 모르면 null.
- category는 다음 중 하나만 쓴다: ${CATEGORIES.join(', ')}
- confidence는 high, medium, low 중 하나다. 확실히 보이면 high, 그럴듯하면 medium, 추측이면 low.
- 모든 글은 한국어로만 쓴다. 한자나 다른 언어 글자를 섞지 않는다 (예: "달걀물"은 되고 "달걀液"은 안 된다).
- 다른 설명 없이 JSON만 출력한다.

출력 형식:
{"ingredients":[{"name":"달걀","quantity":"6개","category":"달걀","confidence":"high"}]}`;

export function buildRecognizeMessages(imageDataUrl: string): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: '이 냉장고 사진에 있는 식재료를 JSON으로 알려 줘.' },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ],
    },
  ];
}

const CONFIDENCE_RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

function toCategory(value: unknown): Category {
  return CATEGORIES.includes(value as Category) ? (value as Category) : '기타';
}

function toConfidence(value: unknown): Confidence {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'medium';
}

/** Validate and clean the model's ingredient list: drop junk, fix categories, merge duplicates. */
export function normalizeIngredients(parsed: unknown): Ingredient[] {
  const list = (parsed as { ingredients?: unknown } | null)?.ingredients;
  if (!Array.isArray(list)) {
    throw new ApiError(502, 'BAD_MODEL_OUTPUT', 'Model response has no "ingredients" array');
  }

  const byName = new Map<string, Ingredient>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) continue;

    const quantity = typeof r.quantity === 'string' && r.quantity.trim() ? r.quantity.trim() : null;
    const item: Ingredient = {
      name,
      quantity,
      category: toCategory(r.category),
      confidence: toConfidence(r.confidence),
    };

    const existing = byName.get(name);
    if (!existing) {
      byName.set(name, item);
    } else if (CONFIDENCE_RANK[item.confidence] > CONFIDENCE_RANK[existing.confidence]) {
      byName.set(name, { ...item, quantity: item.quantity ?? existing.quantity });
    }
  }
  return [...byName.values()];
}
