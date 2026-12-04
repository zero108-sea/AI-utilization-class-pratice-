import { useEffect, useState } from 'react';
import type { Profile, SavedRecipe } from '../../shared/types.ts';
import { RecipeView } from '../components/RecipeView.tsx';
import { ApiClientError, errorMessage } from '../lib/api.ts';
import { useServices } from '../lib/context.tsx';
import { href, navigate } from '../lib/router.ts';

interface Props {
  profile: Profile | null;
  recipeId: string;
  onDeleted: (recipeId: string, title: string) => void;
}

export function SavedDetailPage({ profile, recipeId, onDeleted }: Props) {
  const { api } = useServices();
  const [saved, setSaved] = useState<SavedRecipe | null>(null);
  const [missing, setMissing] = useState(false);
  const [memo, setMemo] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!profile) return;
    api
      .getSaved(profile.id, recipeId)
      .then((s) => {
        setSaved(s);
        setMemo(s.memo);
        setRating(s.rating);
      })
      .catch((err) => (err instanceof ApiClientError && err.code === 'NOT_FOUND' ? setMissing(true) : setError(errorMessage(err))));
  }, [api, profile, recipeId]);

  if (!profile || missing) {
    return (
      <section className="empty">
        <h1>저장한 레시피를 찾지 못했어요</h1>
        <a className="btn btn--primary" href={href({ name: 'saved' })}>
          내 레시피로
        </a>
      </section>
    );
  }
  if (!saved) return error ? <p className="notice notice--error" role="alert">{error}</p> : <p className="hint">불러오는 중…</p>;

  const dirty = memo !== saved.memo || rating !== saved.rating;

  async function saveNotes() {
    setError(null);
    try {
      const next = await api.updateSaved(profile!.id, recipeId, { memo, rating });
      setSaved(next);
      setStatus('메모를 저장했어요.');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove() {
    setError(null);
    try {
      await api.deleteSaved(profile!.id, recipeId);
      onDeleted(recipeId, saved!.recipe.title);
      navigate({ name: 'saved' });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <p className="back">
        <a href={href({ name: 'saved' })}>내 레시피로</a>
      </p>
      <RecipeView recipe={saved.recipe} />

      <section className="notes" aria-labelledby="notes-title">
        <h2 id="notes-title">내 메모</h2>
        <fieldset className="choice">
          <legend>별점</legend>
          <div className="choice__options">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={`chip${rating === n ? ' chip--on' : ''}`}>
                <input type="radio" name="rating" checked={rating === n} onChange={() => setRating(n)} />
                {n}점
              </label>
            ))}
            {rating !== null && (
              <button type="button" className="link" onClick={() => setRating(null)}>
                별점 지우기
              </button>
            )}
          </div>
        </fieldset>
        <label className="add__field">
          <span>메모 ({[...memo].length}/500)</span>
          <textarea rows={4} maxLength={500} value={memo} onChange={(e) => (setMemo(e.target.value), setStatus(null))}
            placeholder="예: 간장을 반만 넣으니 딱 좋았음" />
        </label>
        <div className="actions">
          <button type="button" className="btn btn--primary" disabled={!dirty} onClick={saveNotes}>
            메모 저장
          </button>
          {status && !dirty && (
            <p className="hint" role="status">
              {status}
            </p>
          )}
        </div>
      </section>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}

      <section className="danger">
        {confirming ? (
          <div className="notice notice--error">
            <p>이 레시피를 내 레시피에서 지울까요? 메모와 별점도 함께 지워져요.</p>
            <div className="actions">
              <button type="button" className="btn btn--danger" onClick={remove}>
                레시피 지우기
              </button>
              <button type="button" className="btn btn--quiet" onClick={() => setConfirming(false)}>
                취소
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn--quiet" onClick={() => setConfirming(true)}>
            내 레시피에서 지우기
          </button>
        )}
      </section>
    </>
  );
}
