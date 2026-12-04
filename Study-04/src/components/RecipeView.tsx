import type { ReactNode } from 'react';
import type { Recipe } from '../../shared/types.ts';
import { CUISINE_LABEL, DIFFICULTY_LABEL } from '../lib/labels.ts';

/** Full recipe: what you have vs. what to buy, numbered steps, tip. */
export function RecipeView({ recipe, actions }: { recipe: Recipe; actions?: ReactNode }) {
  const have = recipe.ingredients.filter((i) => i.have);
  const buy = recipe.ingredients.filter((i) => !i.have);

  return (
    <article className="recipe">
      <header className="recipe__head">
        <h1>{recipe.title}</h1>
        {recipe.summary && <p className="recipe__summary">{recipe.summary}</p>}
        <dl className="facts">
          <div>
            <dt>조리 시간</dt>
            <dd>{recipe.minutes}분</dd>
          </div>
          <div>
            <dt>난이도</dt>
            <dd>{DIFFICULTY_LABEL[recipe.difficulty]}</dd>
          </div>
          <div>
            <dt>양</dt>
            <dd>{recipe.servings}인분</dd>
          </div>
          <div>
            <dt>종류</dt>
            <dd>{CUISINE_LABEL[recipe.cuisine]}</dd>
          </div>
        </dl>
        {actions && <div className="recipe__actions">{actions}</div>}
      </header>

      <section className="recipe__section" aria-labelledby="have-title">
        <h2 id="have-title">있는 재료</h2>
        <ul className="labels">
          {have.map((i) => (
            <li key={i.name} className="tape">
              <span className="tape__label tape__label--static">
                {i.name}
                {i.amount && <span className="tape__qty">{i.amount}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="recipe__section" aria-labelledby="buy-title">
        <h2 id="buy-title">사야 할 재료</h2>
        {buy.length === 0 ? (
          <p className="hint">없어요. 지금 있는 재료로 만들 수 있어요.</p>
        ) : (
          <ul className="labels">
            {buy.map((i) => (
              <li key={i.name} className="memo-label">
                {i.name}
                {i.amount && <span className="tape__qty">{i.amount}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="recipe__section" aria-labelledby="steps-title">
        <h2 id="steps-title">만드는 순서</h2>
        <ol className="steps">
          {recipe.steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
        {recipe.tips && <p className="tip">{recipe.tips}</p>}
      </section>

      <p className="disclaimer">AI가 만든 레시피예요. 재료 상태와 알레르기는 직접 한 번 더 확인하고 조리하세요.</p>
    </article>
  );
}
