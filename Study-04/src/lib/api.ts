import type {
  ErrorCode,
  ErrorResponse,
  Profile,
  ProfileInput,
  Recipe,
  RecipesRequest,
  RecipesResponse,
  RecognizeResponse,
  SavedRecipe,
  SavedRecipeSummary,
} from '../../shared/types.ts';

type ClientErrorCode = ErrorCode | 'NETWORK';

const MESSAGES: Record<ClientErrorCode, string> = {
  INVALID_IMAGE: '사진을 다시 선택해 주세요.',
  INVALID_INGREDIENTS: '재료를 1개 이상 넣어 주세요.',
  NO_RECIPES: '조건에 맞는 레시피를 찾지 못했어요. 조건을 조금 넓혀 보세요.',
  VALIDATION_ERROR: '입력한 내용을 확인해 주세요.',
  NOT_FOUND: '찾는 항목이 없어요.',
  LIMIT_REACHED: '레시피는 500개까지 저장할 수 있어요. 안 쓰는 레시피를 지워 주세요.',
  MODEL_UNAVAILABLE: 'AI 모델을 쓸 수 없어요. 잠시 후 다시 시도해 주세요.',
  RATE_LIMITED: '요청이 많아요. 잠시 후 다시 시도해 주세요.',
  TIMEOUT: '응답이 늦어요. 다시 시도해 주세요.',
  BAD_MODEL_OUTPUT: 'AI 응답을 읽지 못했어요. 다시 시도해 주세요.',
  UPSTREAM_ERROR: '서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
  SERVER_MISCONFIGURED: '서버 설정에 문제가 있어요. API 키 설정을 확인해 주세요.',
  NETWORK: '서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.',
};

export class ApiClientError extends Error {
  readonly code: ClientErrorCode;
  readonly fields: Record<string, string>;

  constructor(code: ClientErrorCode, fields: Record<string, string> = {}) {
    super(MESSAGES[code] ?? MESSAGES.UPSTREAM_ERROR);
    this.name = 'ApiClientError';
    this.code = code;
    this.fields = fields;
  }
}

/** User-facing text for any thrown value. */
export function errorMessage(err: unknown, fallback = MESSAGES.UPSTREAM_ERROR): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

export async function request<T>(path: string, init: { method?: string; body?: unknown } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method: init.method ?? 'GET',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiClientError('NETWORK');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as T | ErrorResponse | null;
  if (!res.ok || data === null || (typeof data === 'object' && 'error' in data)) {
    const err = data && typeof data === 'object' && 'error' in data ? data.error : null;
    const code = err && err.code in MESSAGES ? err.code : 'UPSTREAM_ERROR';
    throw new ApiClientError(code, err?.fields);
  }
  return data as T;
}

const enc = encodeURIComponent;

export function createApi(fetchImpl: typeof fetch = (...args) => fetch(...args)) {
  const call = <T>(path: string, init?: { method?: string; body?: unknown }) => request<T>(path, init, fetchImpl);
  const saved = (pid: string, rid?: string) => `/api/profiles/${enc(pid)}/recipes${rid ? `/${enc(rid)}` : ''}`;

  return {
    recognize: (image: string) => call<RecognizeResponse>('/api/recognize', { method: 'POST', body: { image } }),
    generateRecipes: (req: RecipesRequest) => call<RecipesResponse>('/api/recipes', { method: 'POST', body: req }),

    createProfile: async (input: ProfileInput) =>
      (await call<{ profile: Profile }>('/api/profiles', { method: 'POST', body: input })).profile,
    getProfile: async (id: string) => (await call<{ profile: Profile }>(`/api/profiles/${enc(id)}`)).profile,
    updateProfile: async (id: string, patch: Partial<ProfileInput>) =>
      (await call<{ profile: Profile }>(`/api/profiles/${enc(id)}`, { method: 'PATCH', body: patch })).profile,
    deleteProfile: (id: string) => call<void>(`/api/profiles/${enc(id)}`, { method: 'DELETE' }),

    listSaved: async (pid: string, filter: { q?: string; cuisine?: string } = {}) => {
      const params = new URLSearchParams();
      if (filter.q) params.set('q', filter.q);
      if (filter.cuisine) params.set('cuisine', filter.cuisine);
      const qs = params.toString();
      return (await call<{ recipes: SavedRecipeSummary[] }>(saved(pid) + (qs ? `?${qs}` : ''))).recipes;
    },
    getSaved: async (pid: string, rid: string) => (await call<{ saved: SavedRecipe }>(saved(pid, rid))).saved,
    saveRecipe: async (pid: string, recipe: Recipe) =>
      (await call<{ saved: SavedRecipe }>(saved(pid), { method: 'POST', body: recipe })).saved,
    updateSaved: async (pid: string, rid: string, patch: { memo?: string; rating?: number | null }) =>
      (await call<{ saved: SavedRecipe }>(saved(pid, rid), { method: 'PATCH', body: patch })).saved,
    deleteSaved: (pid: string, rid: string) => call<void>(saved(pid, rid), { method: 'DELETE' }),
  };
}

export type Api = ReturnType<typeof createApi>;
