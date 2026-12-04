import type { Route } from '../lib/router.ts';
import { href, navigate } from '../lib/router.ts';
import type { ProfilesState } from '../lib/useProfiles.ts';

const NAV: { route: Route; label: string; match: Route['name'][] }[] = [
  { route: { name: 'scan' }, label: '재료 찾기', match: ['scan'] },
  { route: { name: 'recipes' }, label: '레시피 추천', match: ['recipes', 'recipe'] },
  { route: { name: 'saved' }, label: '내 레시피', match: ['saved', 'savedRecipe'] },
];

const NEW = '__new__';

export function TopBar({ route, profiles }: { route: Route; profiles: ProfilesState }) {
  return (
    <nav className="topbar" aria-label="주 메뉴">
      <ul className="topbar__nav">
        {NAV.map((item) => (
          <li key={item.label}>
            <a href={href(item.route)} aria-current={item.match.includes(route.name) ? 'page' : undefined}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
      <div className="topbar__profile">
        {profiles.profiles.length > 0 ? (
          <>
            <label className="visually-hidden" htmlFor="profile-switch">
              프로필 바꾸기
            </label>
            <select
              id="profile-switch"
              value={profiles.active?.id ?? ''}
              onChange={(e) => {
                if (e.target.value === NEW) navigate({ name: 'newProfile' });
                else profiles.select(e.target.value);
              }}
            >
              {!profiles.active && <option value="">프로필 선택</option>}
              {profiles.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nickname}
                </option>
              ))}
              <option value={NEW}>새 프로필 만들기</option>
            </select>
            {profiles.active && <a href={href({ name: 'profile' })}>프로필 고치기</a>}
          </>
        ) : (
          <a href={href({ name: 'newProfile' })}>프로필 만들기</a>
        )}
      </div>
    </nav>
  );
}
