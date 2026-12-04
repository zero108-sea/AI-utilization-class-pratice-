import { useEffect, useRef, useState } from 'react';
import type { Ingredient, Profile, Recipe, RecipeOptions } from '../../shared/types.ts';
import { LoadingStatus, RECIPE_STAGES } from '../components/LoadingStatus.tsx';
import { errorMessage } from '../lib/api.ts';
import { useServices } from '../lib/context.tsx';
import { CUISINE_LABEL, DIFFICULTY_LABEL, MINUTES_CHOICES, MISSING_CHOICES } from '../lib/labels.ts';
import { href } from '../lib/router.ts';

interface Props {
  ingredients: Ingredient[] | null;
  options: RecipeOptions;
  onOptionsChange: (next: RecipeOptions) => void;
  recipes: Recipe[];
  seenTitles: string[];
  onRecipes: (recipes: Recipe[], seenTitles: string[]) => void;
  profile: Profile | null;
}

export function RecipesPage({ ingredients, options, onOptionsChange, recipes, seenTitles, onRecipes, profile }: Props) {
  const { api } = useServices();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardsTitle = useRef<HTMLHeadingElement>(null);
  // Set after new recipes arrive so focus (and the viewport) jumps past the long conditions form.
  const [focusCards, setFocusCards] = useState(false);

  useEffect(() => {
    if (!focusCards) return;
    cardsTitle.current?.focus();
    setFocusCards(false);
  }, [focusCards]);

  if (!ingredients || ingredients.length === 0) {
    return (
      <section className="empty">
        <h1>재료부터 알려 주세요</h1>
        <p>냉장고 사진을 올리거나 재료를 직접 넣으면 레시피를 추천해 드려요.</p>
        <a className="btn btn--primary" href={href({ name: 'scan' })}>
          재료 찾으러 가기
        </a>
      </section>
    );
  }

  async function generate(more: boolean) {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const excludeTitles = more ? seenTitles : [];
      const { recipes: next } = await api.generateRecipes({
        ingredients: ingredients!.map((i) => i.name),
        options,
        excludeTitles,
        profileId: profile?.id ?? null,
      });
      onRecipes(next, [...excludeTitles, ...next.map((r) => r.title)]);
      setFocusCards(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  const set = <K extends keyof RecipeOptions>(key: K, value: RecipeOptions[K]) => onOptionsChange({ ...options, [key]: value });

  return (
    <>
      <header className="masthead">
        <h1>이 재료로 뭘 만들까?</h1>
        <ul className="labels labels--small" aria-label="가진 재료">
          {ingredients.map((i) => (
            <li key={i.name} className="tape">
              <span className="tape__label tape__label--static">{i.name}</span>
            </li>
          ))}
        </ul>
        <p className="hint">
          <a href={href({ name: 'scan' })}>재료 수정하기</a>
          {profile && (profile.allergies.length > 0 || profile.diet !== 'none') && (
            <> · {profile.nickname} 님의 알레르기·식단을 반영해요</>
          )}
        </p>
      </header>

      <form
        className="conditions"
        onSubmit={(e) => {
          e.preventDefault();
          generate(false);
        }}
      >
        <Choice legend="인분" value={options.servings} onChange={(v) => set('servings', v)}
          choices={[1, 2, 3, 4].map((n) => ({ value: n, label: `${n}인분` }))} />
        <Choice legend="최대 조리 시간" value={options.maxMinutes} onChange={(v) => set('maxMinutes', v)} choices={MINUTES_CHOICES} />
        <Choice legend="난이도" value={options.difficulty} onChange={(v) => set('difficulty', v)}
          choices={[{ value: 'easy', label: DIFFICULTY_LABEL.easy }, { value: 'medium', label: DIFFICULTY_LABEL.medium }, { value: 'any', label: '상관없음' }] as const} />
        <Choice legend="요리 종류" value={options.cuisine} onChange={(v) => set('cuisine', v)}
          choices={[...(['korean', 'western', 'chinese', 'japanese'] as const).map((c) => ({ value: c, label: CUISINE_LABEL[c] })), { value: 'any' as const, label: '상관없음' }]} />
        <Choice legend="없는 재료" value={options.maxMissing} onChange={(v) => set('maxMissing', v)} choices={MISSING_CHOICES} />

        <div className="actions">
          <button type="submit" className="btn btn--primary" disabled={loading}>
            {loading ? '레시피 만드는 중…' : '레시피 추천받기'}
          </button>
        </div>
        <LoadingStatus active={loading} stages={RECIPE_STAGES} expect="보통 15초쯤 걸려요" />
      </form>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}

      {recipes.length > 0 && (
        <section className={`result${loading ? ' result--stale' : ''}`} aria-labelledby="cards-title" aria-busy={loading}>
          <h2 id="cards-title" className="result__title" ref={cardsTitle} tabIndex={-1}>
            추천 레시피 {recipes.length}개
          </h2>
          <ul className="cards">
            {recipes.map((r) => {
              const missing = r.ingredients.filter((i) => !i.have).length;
              return (
                <li key={r.id}>
                  <a className="card" href={href({ name: 'recipe', id: r.id })}>
                    <h3>{r.title}</h3>
                    {r.summary && <p>{r.summary}</p>}
                    <p className="card__meta">
                      {r.minutes}분 · {DIFFICULTY_LABEL[r.difficulty]} · {missing === 0 ? '장보기 없이 가능' : `사야 할 재료 ${missing}개`}
                    </p>
                  </a>
                </li>
              );
            })}
          </ul>
          <div className="actions">
            <button type="button" className="btn btn--quiet" disabled={loading} onClick={() => generate(true)}>
              {loading ? '다른 레시피 찾는 중…' : '다른 레시피 추천받기'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}

function Choice<T extends string | number | null>({
  legend,
  value,
  choices,
  onChange,
}: {
  legend: string;
  value: T;
  choices: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{legend}</legend>
      <div className="choice__options">
        {choices.map((c) => (
          <label key={String(c.value)} className={`chip${c.value === value ? ' chip--on' : ''}`}>
            <input type="radio" name={legend} checked={c.value === value} onChange={() => onChange(c.value)} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
