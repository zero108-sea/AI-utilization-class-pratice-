import { useState } from 'react';
import type { Recipe } from '../../shared/types.ts';
import { RecipeView } from '../components/RecipeView.tsx';
import { errorMessage } from '../lib/api.ts';
import { href } from '../lib/router.ts';

interface Props {
  recipe: Recipe | undefined;
  saved: boolean;
  onToggleSave: (recipe: Recipe) => Promise<void>;
}

export function RecipeDetailPage({ recipe, saved, onToggleSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!recipe) {
    return (
      <section className="empty">
        <h1>이 레시피는 더 이상 없어요</h1>
        <p>새로 추천받은 레시피만 볼 수 있어요. 저장한 레시피는 내 레시피에 있어요.</p>
        <a className="btn btn--primary" href={href({ name: 'recipes' })}>
          추천 목록으로
        </a>
      </section>
    );
  }

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await onToggleSave(recipe!);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="back">
        <a href={href({ name: 'recipes' })}>추천 목록으로</a>
      </p>
      <RecipeView
        recipe={recipe}
        actions={
          <>
            <button type="button" className={`btn ${saved ? 'btn--quiet' : 'btn--primary'}`} aria-pressed={saved} disabled={busy} onClick={toggle}>
              {saved ? '저장됨' : '저장'}
            </button>
            {saved && <span className="hint">다시 누르면 저장을 취소해요.</span>}
            {error && (
              <p className="notice notice--error" role="alert">
                {error}
              </p>
            )}
          </>
        }
      />
    </>
  );
}
