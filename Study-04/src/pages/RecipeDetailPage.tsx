import { useState } from 'react';
import type { Recipe } from '../../shared/types.ts';
import { RecipeView } from '../components/RecipeView.tsx';
import { errorMessage } from '../lib/api.ts';
import { href } from '../lib/router.ts';

interface Props {
  recipe: Recipe | undefined;
  saved: boolean;
  /** Resolves true when the toggle happened here (false when it sent the user off to make a profile). */
  onToggleSave: (recipe: Recipe) => Promise<boolean>;
}

export function RecipeDetailPage({ recipe, saved, onToggleSave }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What the last save/unsave did, so the change is confirmed in words, not just the button label. */
  const [status, setStatus] = useState<'saved' | 'unsaved' | null>(null);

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
    setStatus(null);
    const wasSaved = saved;
    try {
      const done = await onToggleSave(recipe!);
      if (done) setStatus(wasSaved ? 'unsaved' : 'saved');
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
            <p className="hint" role="status">
              {status === 'saved' && saved ? (
                <>
                  내 레시피에 저장했어요. <a href={href({ name: 'saved' })}>내 레시피 보기</a>
                </>
              ) : status === 'unsaved' && !saved ? (
                '저장을 취소했어요.'
              ) : saved ? (
                '내 레시피에 있어요. 다시 누르면 저장을 취소해요.'
              ) : null}
            </p>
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
