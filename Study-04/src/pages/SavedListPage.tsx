import { useEffect, useState } from 'react';
import type { Cuisine, Profile, SavedRecipeSummary } from '../../shared/types.ts';
import { errorMessage } from '../lib/api.ts';
import { useServices } from '../lib/context.tsx';
import { CUISINE_LABEL, DIFFICULTY_LABEL } from '../lib/labels.ts';
import { href } from '../lib/router.ts';

export function SavedListPage({ profile }: { profile: Profile | null }) {
  const { api } = useServices();
  const [q, setQ] = useState('');
  const [cuisine, setCuisine] = useState<Cuisine | ''>('');
  const [items, setItems] = useState<SavedRecipeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .listSaved(profile.id, { q: q.trim(), cuisine })
        .then((list) => !cancelled && (setItems(list), setError(null)))
        .catch((err) => !cancelled && setError(errorMessage(err)));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, profile, q, cuisine]);

  if (!profile) {
    return (
      <section className="empty">
        <h1>내 레시피</h1>
        <p>프로필을 만들면 마음에 드는 레시피를 저장해 두고 다시 볼 수 있어요.</p>
        <a className="btn btn--primary" href={href({ name: 'newProfile' })}>
          프로필 만들기
        </a>
      </section>
    );
  }

  const filtering = q.trim() !== '' || cuisine !== '';

  return (
    <>
      <header className="masthead">
        <h1>{profile.nickname} 님의 레시피</h1>
      </header>

      <div className="filters">
        <label className="add__field">
          <span>이름으로 찾기</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 김치" />
        </label>
        <label className="add__field add__field--narrow">
          <span>요리 종류</span>
          <select value={cuisine} onChange={(e) => setCuisine(e.target.value as Cuisine | '')}>
            <option value="">전체</option>
            {(Object.keys(CUISINE_LABEL) as Cuisine[]).map((c) => (
              <option key={c} value={c}>
                {CUISINE_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}

      {items === null && !error && <p className="hint">레시피를 꺼내는 중…</p>}

      {items && items.length === 0 &&
        (filtering ? (
          <p className="notice">조건에 맞는 레시피가 없어요. 검색어나 요리 종류를 바꿔 보세요.</p>
        ) : (
          <div className="notice">
            <p>아직 저장한 레시피가 없어요. 추천받은 레시피에서 '저장'을 누르면 여기에 붙여 둘게요.</p>
            <a href={href({ name: 'recipes' })}>레시피 추천받으러 가기</a>
          </div>
        ))}

      {items && items.length > 0 && (
        <ul className="cards">
          {items.map((r) => (
            <li key={r.id}>
              <a className="card" href={href({ name: 'savedRecipe', id: r.id })}>
                <h3>{r.title}</h3>
                {r.summary && <p>{r.summary}</p>}
                <p className="card__meta">
                  {CUISINE_LABEL[r.cuisine]} · {r.minutes}분 · {DIFFICULTY_LABEL[r.difficulty]}
                  {r.rating !== null && <> · 별점 {r.rating}</>}
                </p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
