// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecognizeResponse } from '../shared/types.ts';
import App from './App.tsx';
import { ApiClientError, type Api } from './lib/api.ts';
import { ServicesProvider } from './lib/context.tsx';
import { KEYS } from './lib/storage.ts';
import { makeFakeApi, recipe } from './test/fakeApi.ts';

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  window.scrollTo = vi.fn();
});

beforeEach(() => {
  window.location.hash = '';
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

const photo = () => new File(['x'], 'fridge.jpg', { type: 'image/jpeg' });

const RESULT: RecognizeResponse = {
  model: 'test/model',
  ingredients: [
    { name: '달걀', quantity: '6개', category: '달걀', confidence: 'high' },
    { name: '대파', quantity: null, category: '채소', confidence: 'medium' },
    { name: '케첩', quantity: null, category: '소스·양념', confidence: 'low' },
  ],
};

function renderApp(overrides: Partial<Api> = {}, { skipWelcome = true } = {}) {
  if (skipWelcome) localStorage.setItem(KEYS.profileSkipped, 'true');
  const fake = makeFakeApi({ recognize: vi.fn().mockResolvedValue(RESULT), ...overrides });
  const resize = vi.fn().mockResolvedValue('data:image/jpeg;base64,AAAA');
  render(
    <ServicesProvider value={{ api: fake.api, resize }}>
      <App />
    </ServicesProvider>,
  );
  return { ...fake, resize, user: userEvent.setup() };
}

async function uploadAndRecognize(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(await screen.findByLabelText(/냉장고 문을 열고/), photo());
  await user.click(screen.getByRole('button', { name: '재료 인식하기' }));
  await screen.findByRole('heading', { name: /찾은 재료/ });
}

describe('step 1: scan', () => {
  it('sends the resized photo and shows ingredients grouped by shelf', async () => {
    const { user, api, resize } = renderApp();
    await uploadAndRecognize(user);

    expect(resize).toHaveBeenCalledOnce();
    expect(api.recognize).toHaveBeenCalledWith('data:image/jpeg;base64,AAAA');
    expect(screen.getByRole('heading', { name: '찾은 재료 3개' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '채소' })).getByText('대파')).toBeInTheDocument();
    expect(screen.getByText('확인 필요')).toBeInTheDocument();
  });

  it('rejects unsupported files before upload', async () => {
    const { api } = renderApp();
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(await screen.findByLabelText(/냉장고 문을 열고/), new File(['x'], 'a.gif', { type: 'image/gif' }));

    expect(screen.getByRole('alert')).toHaveTextContent('JPEG, PNG, WEBP');
    expect(screen.queryByRole('button', { name: '재료 인식하기' })).not.toBeInTheDocument();
    expect(api.recognize).not.toHaveBeenCalled();
  });

  it('removes, renames and adds ingredients', async () => {
    const { user } = renderApp();
    await uploadAndRecognize(user);

    await user.click(screen.getByRole('button', { name: '달걀 빼기' }));
    expect(screen.queryByRole('region', { name: '달걀' })).not.toBeInTheDocument();

    await user.click(within(screen.getByRole('region', { name: '소스·양념' })).getByTitle('눌러서 이름 고치기'));
    const input = screen.getByLabelText('케첩 이름 고치기');
    await user.clear(input);
    await user.type(input, '토마토케첩{Enter}');
    expect(screen.getByText('토마토케첩')).toBeInTheDocument();
    expect(screen.queryByText('확인 필요')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('빠진 재료 넣기'), '두부');
    await user.selectOptions(screen.getByLabelText('분류'), '기타');
    await user.click(screen.getByRole('button', { name: '넣기' }));
    expect(within(screen.getByRole('region', { name: '기타' })).getByText('두부')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '찾은 재료 3개' })).toBeInTheDocument();
  });

  it('refuses to add a duplicate ingredient', async () => {
    const { user } = renderApp();
    await uploadAndRecognize(user);
    await user.type(screen.getByLabelText('빠진 재료 넣기'), '대파');
    await user.click(screen.getByRole('button', { name: '넣기' }));
    expect(screen.getByRole('alert')).toHaveTextContent('이미 목록에 있어요');
  });

  it('lets the user type ingredients without a photo', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: '재료를 직접 넣을 수도 있어요' }));
    expect(screen.getByRole('button', { name: '이 재료로 레시피 추천받기' })).toBeDisabled();
    await user.type(screen.getByLabelText('빠진 재료 넣기'), '두부');
    await user.click(screen.getByRole('button', { name: '넣기' }));
    expect(screen.getByRole('button', { name: '이 재료로 레시피 추천받기' })).toBeEnabled();
  });

  it('shows the server error message and lets the user retry', async () => {
    const recognize = vi.fn().mockRejectedValueOnce(new ApiClientError('RATE_LIMITED')).mockResolvedValueOnce(RESULT);
    const { user } = renderApp({ recognize });
    await user.upload(await screen.findByLabelText(/냉장고 문을 열고/), photo());
    await user.click(screen.getByRole('button', { name: '재료 인식하기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('요청이 많아요');
    await user.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '찾은 재료 3개' })).toBeInTheDocument());
  });

  it('blocks duplicate requests while loading', async () => {
    let resolve!: (r: RecognizeResponse) => void;
    const recognize = vi.fn(() => new Promise<RecognizeResponse>((r) => (resolve = r)));
    const { user } = renderApp({ recognize });
    await user.upload(await screen.findByLabelText(/냉장고 문을 열고/), photo());
    await user.click(screen.getByRole('button', { name: '재료 인식하기' }));

    expect(await screen.findByRole('button', { name: '재료 찾는 중…' })).toBeDisabled();
    await act(async () => resolve(RESULT));
    await screen.findByRole('heading', { name: /찾은 재료/ });
    expect(recognize).toHaveBeenCalledOnce();
  });

  it('explains the wait while recognizing, then moves focus to the found shelves', async () => {
    let resolve!: (r: RecognizeResponse) => void;
    const recognize = vi.fn(() => new Promise<RecognizeResponse>((r) => (resolve = r)));
    const { user } = renderApp({ recognize });
    await user.upload(await screen.findByLabelText(/냉장고 문을 열고/), photo());
    await user.click(screen.getByRole('button', { name: '재료 인식하기' }));

    expect(await screen.findByRole('status')).toHaveTextContent('사진 속 냉장고를 살펴보고 있어요.');
    expect(screen.getByText(/보통 5초 안팎이에요/)).toBeInTheDocument();
    await act(async () => resolve(RESULT));
    await waitFor(() => expect(screen.getByRole('heading', { name: '찾은 재료 3개' })).toHaveFocus());
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});

describe('step 2: recipes', () => {
  const r1 = recipe();
  const r2 = recipe({ id: 'r2', title: '대파 달걀국', ingredients: [{ name: '대파', amount: '', have: true }] });

  it('generates recipes from the edited list with chosen options, then shows details', async () => {
    const generateRecipes = vi.fn().mockResolvedValue({ model: 'm', recipes: [r1, r2] });
    const { user } = renderApp({ generateRecipes });
    await uploadAndRecognize(user);
    await user.click(screen.getByRole('button', { name: '달걀 빼기' }));
    await user.click(screen.getByRole('button', { name: '이 재료로 레시피 추천받기' }));

    await screen.findByRole('heading', { name: '이 재료로 뭘 만들까?' });
    await user.click(screen.getByLabelText('가진 재료만'));
    await user.click(screen.getByLabelText('3인분'));
    await user.click(screen.getByRole('button', { name: '레시피 추천받기' }));

    expect(generateRecipes).toHaveBeenCalledWith({
      ingredients: ['대파', '케첩'],
      options: { servings: 3, maxMinutes: 30, difficulty: 'any', cuisine: 'any', maxMissing: 0 },
      excludeTitles: [],
      profileId: null,
    });
    expect(await screen.findByText('15분 · 쉬움 · 사야 할 재료 1개')).toBeInTheDocument();
    expect(screen.getByText(/장보기 없이 가능/)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /두부 김치 볶음/ }));
    await screen.findByRole('heading', { level: 1, name: '두부 김치 볶음' });
    expect(within(screen.getByRole('region', { name: '있는 재료' })).getByText('두부')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '사야 할 재료' })).getByText('돼지고기')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '만드는 순서' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/AI가 만든 레시피예요/)).toBeInTheDocument();
  });

  it('asks for different recipes, excluding titles already shown', async () => {
    const generateRecipes = vi
      .fn()
      .mockResolvedValueOnce({ model: 'm', recipes: [r1] })
      .mockResolvedValueOnce({ model: 'm', recipes: [r2] });
    sessionStorage.setItem(KEYS.ingredients, JSON.stringify(RESULT.ingredients));
    window.location.hash = '#/recipes';
    const { user } = renderApp({ generateRecipes });

    await user.click(await screen.findByRole('button', { name: '레시피 추천받기' }));
    await user.click(await screen.findByRole('button', { name: '다른 레시피 추천받기' }));
    await screen.findByText('대파 달걀국');
    expect(generateRecipes.mock.calls[1][0].excludeTitles).toEqual(['두부 김치 볶음']);
  });

  it('shows staged progress while recipes are written, then focuses the results', async () => {
    let resolve!: (r: { model: string; recipes: (typeof r1)[] }) => void;
    const generateRecipes = vi.fn(() => new Promise<{ model: string; recipes: (typeof r1)[] }>((r) => (resolve = r)));
    sessionStorage.setItem(KEYS.ingredients, JSON.stringify(RESULT.ingredients));
    window.location.hash = '#/recipes';
    const { user } = renderApp({ generateRecipes });

    await user.click(await screen.findByRole('button', { name: '레시피 추천받기' }));
    expect(screen.getByRole('button', { name: '레시피 만드는 중…' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('재료 조합을 살펴보고 있어요.');
    expect(screen.getByText(/보통 15초쯤 걸려요/)).toBeInTheDocument();

    await act(async () => resolve({ model: 'm', recipes: [r1, r2] }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '추천 레시피 2개' })).toHaveFocus());
  });

  it('shows NO_RECIPES guidance', async () => {
    const generateRecipes = vi.fn().mockRejectedValue(new ApiClientError('NO_RECIPES'));
    sessionStorage.setItem(KEYS.ingredients, JSON.stringify(RESULT.ingredients));
    window.location.hash = '#/recipes';
    const { user } = renderApp({ generateRecipes });
    await user.click(await screen.findByRole('button', { name: '레시피 추천받기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('조건을 조금 넓혀 보세요');
  });

  it('sends people without ingredients back to step 1', async () => {
    window.location.hash = '#/recipes';
    renderApp();
    expect(await screen.findByRole('link', { name: '재료 찾으러 가기' })).toHaveAttribute('href', '#/');
  });
});

describe('step 3: profiles and saved recipes', () => {
  it('welcomes first-time users and can be skipped', async () => {
    const { user } = renderApp({}, { skipWelcome: false });
    expect(await screen.findByRole('heading', { name: '처음 오셨네요' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '나중에 하기' }));
    expect(await screen.findByRole('heading', { name: '오늘 냉장고에 뭐가 있지?' })).toBeInTheDocument();
  });

  it('creates a profile, then its allergies warn on step 1 and reach step 2', async () => {
    const generateRecipes = vi.fn().mockResolvedValue({ model: 'm', recipes: [recipe()] });
    const { user, api } = renderApp({ generateRecipes }, { skipWelcome: false });

    await user.type(await screen.findByLabelText('닉네임 (2~12자)'), '지호');
    await user.type(screen.getByLabelText('알레르기 재료 (쉼표로 구분)'), '달걀, 새우');
    await user.click(screen.getByLabelText('비건'));
    await user.click(screen.getByRole('button', { name: '프로필 만들기' }));

    expect(api.createProfile).toHaveBeenCalledWith({
      nickname: '지호',
      allergies: ['달걀', '새우'],
      dislikes: [],
      diet: 'vegan',
      skill: 'beginner',
    });
    await uploadAndRecognize(user);
    expect(screen.getByText('알레르기: 달걀')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '이 재료로 레시피 추천받기' }));
    await user.click(await screen.findByRole('button', { name: '레시피 추천받기' }));
    expect(generateRecipes.mock.calls[0][0].profileId).toBe('p1');
  });

  it('validates the nickname before sending', async () => {
    const { user, api } = renderApp({}, { skipWelcome: false });
    await user.type(await screen.findByLabelText('닉네임 (2~12자)'), '지');
    await user.click(screen.getByRole('button', { name: '프로필 만들기' }));
    expect(screen.getByText('닉네임은 2~12자로 써 주세요.')).toBeInTheDocument();
    expect(api.createProfile).not.toHaveBeenCalled();
  });

  it('saving without a profile creates one first, then saves the recipe', async () => {
    const r = recipe();
    sessionStorage.setItem(KEYS.recipes, JSON.stringify([r]));
    window.location.hash = '#/recipes/r1';
    const { user, api } = renderApp();

    await user.click(await screen.findByRole('button', { name: '저장' }));
    expect(await screen.findByText(/'두부 김치 볶음' 레시피를 바로 저장해요/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('닉네임 (2~12자)'), '지호');
    await user.click(screen.getByRole('button', { name: '프로필 만들기' }));

    await waitFor(() => expect(api.saveRecipe).toHaveBeenCalledWith('p1', r));
    expect(await screen.findByRole('button', { name: '저장됨' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText("지호 님 프로필을 만들고 '두부 김치 볶음' 레시피를 저장했어요.")).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '저장됨' }));
    expect(await screen.findByRole('button', { name: '저장' })).toBeInTheDocument();
    expect(api.deleteSaved).toHaveBeenCalledWith('p1', 'r1');
    expect(screen.getByText('저장을 취소했어요.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('내 레시피에 저장했어요.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '내 레시피 보기' })).toHaveAttribute('href', '#/saved');
  });

  it('greets a newly created profile on the scan page, and the note can be dismissed', async () => {
    const { user } = renderApp({}, { skipWelcome: false });
    await user.type(await screen.findByLabelText('닉네임 (2~12자)'), '지호');
    await user.click(screen.getByRole('button', { name: '프로필 만들기' }));

    const flash = await screen.findByText(/지호 님, 반가워요!/);
    expect(flash.closest('[role="status"]')).toHaveClass('flash');
    await user.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(screen.queryByText(/지호 님, 반가워요!/)).not.toBeInTheDocument();
  });

  it('lists saved recipes, edits memo and rating, and deletes after confirming', async () => {
    const { user, api } = renderApp();
    const p = await api.createProfile({ nickname: '지호', allergies: [], dislikes: [], diet: 'none', skill: 'beginner' });
    await api.saveRecipe(p.id, recipe());
    await api.saveRecipe(p.id, recipe({ id: 'r2', title: '토마토 파스타', cuisine: 'western' }));
    cleanup();
    localStorage.setItem(KEYS.profileIds, JSON.stringify([p.id]));
    localStorage.setItem(KEYS.activeProfile, JSON.stringify(p.id));
    window.location.hash = '#/saved';
    render(
      <ServicesProvider value={{ api }}>
        <App />
      </ServicesProvider>,
    );

    expect(await screen.findByRole('heading', { name: '지호 님의 레시피' })).toBeInTheDocument();
    expect(await screen.findByText('토마토 파스타')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('요리 종류'), 'western');
    await waitFor(() => expect(screen.queryByText('두부 김치 볶음')).not.toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('요리 종류'), '');

    await user.click(await screen.findByRole('link', { name: /두부 김치 볶음/ }));
    await user.click(await screen.findByLabelText('4점'));
    await user.type(screen.getByLabelText(/^메모 \(/), '간장 반만');
    await user.click(screen.getByRole('button', { name: '메모 저장' }));
    expect(await screen.findByRole('status')).toHaveTextContent('메모를 저장했어요.');
    expect(api.updateSaved).toHaveBeenCalledWith('p1', 'r1', { memo: '간장 반만', rating: 4 });

    await user.click(screen.getByRole('button', { name: '내 레시피에서 지우기' }));
    await user.click(screen.getByRole('button', { name: '레시피 지우기' }));
    await screen.findByRole('heading', { name: '지호 님의 레시피' });
    expect(api.deleteSaved).toHaveBeenCalledWith('p1', 'r1');
    expect(screen.getByRole('status')).toHaveTextContent("'두부 김치 볶음' 레시피를 내 레시피에서 지웠어요.");
    await waitFor(() => expect(screen.queryByRole('link', { name: /두부 김치 볶음/ })).not.toBeInTheDocument());
  });

  it('switches between profiles from the top bar', async () => {
    const { user, api } = renderApp();
    const a = await api.createProfile({ nickname: '가가', allergies: [], dislikes: [], diet: 'none', skill: 'beginner' });
    const b = await api.createProfile({ nickname: '나나', allergies: [], dislikes: [], diet: 'none', skill: 'beginner' });
    await api.saveRecipe(a.id, recipe());
    cleanup();
    localStorage.setItem(KEYS.profileIds, JSON.stringify([a.id, b.id]));
    localStorage.setItem(KEYS.activeProfile, JSON.stringify(a.id));
    window.location.hash = '#/saved';
    render(
      <ServicesProvider value={{ api }}>
        <App />
      </ServicesProvider>,
    );

    expect(await screen.findByText('두부 김치 볶음')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('프로필 바꾸기'), b.id);
    expect(await screen.findByRole('heading', { name: '나나 님의 레시피' })).toBeInTheDocument();
    expect(await screen.findByText(/아직 저장한 레시피가 없어요/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '레시피 추천받으러 가기' })).toHaveAttribute('href', '#/recipes');
  });

  it('edits and deletes the active profile', async () => {
    const { user, api } = renderApp();
    const p = await api.createProfile({ nickname: '지호', allergies: [], dislikes: [], diet: 'none', skill: 'beginner' });
    cleanup();
    localStorage.setItem(KEYS.profileIds, JSON.stringify([p.id]));
    localStorage.setItem(KEYS.activeProfile, JSON.stringify(p.id));
    window.location.hash = '#/profile';
    render(
      <ServicesProvider value={{ api }}>
        <App />
      </ServicesProvider>,
    );

    await user.click(await screen.findByLabelText('어느 정도 해 봤어요'));
    await user.click(screen.getByRole('button', { name: '프로필 저장' }));
    expect(await screen.findByRole('status')).toHaveTextContent('프로필을 저장했어요.');
    expect(api.updateProfile).toHaveBeenCalledWith('p1', expect.objectContaining({ skill: 'intermediate' }));

    await user.click(screen.getByRole('button', { name: '프로필 지우기' }));
    expect(screen.getByText(/되돌릴 수 없어요/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: '프로필 지우기' })[0]);
    await waitFor(() => expect(api.deleteProfile).toHaveBeenCalledWith('p1'));
    expect(await screen.findByRole('link', { name: '프로필 만들기' })).toBeInTheDocument();
    expect(screen.getByText('지호 프로필과 저장한 레시피를 지웠어요.')).toBeInTheDocument();
  });

  it('drops a remembered profile the server no longer has and asks for a new one', async () => {
    localStorage.setItem(KEYS.profileIds, JSON.stringify(['gone']));
    localStorage.setItem(KEYS.activeProfile, JSON.stringify('gone'));
    renderApp();
    expect(await screen.findByText('저장된 프로필을 찾지 못했어요. 새로 만들어 주세요.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(KEYS.profileIds)!)).toEqual([]);
  });
});
