import { useState, type FormEvent } from 'react';
import { findAllergen } from '../../shared/names.ts';
import { CATEGORIES, type Category, type Ingredient } from '../../shared/types.ts';

interface Props {
  ingredients: Ingredient[];
  onChange: (next: Ingredient[]) => void;
  /** Active profile's allergies; matching labels get a warning. */
  allergies?: string[];
}

/** Ingredients grouped by category, each category drawn as a fridge shelf. */
export function IngredientShelves({ ingredients, onChange, allergies = [] }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');

  const shelves = CATEGORIES.map((category) => ({
    category,
    items: ingredients.map((item, index) => ({ item, index })).filter(({ item }) => item.category === category),
  })).filter((s) => s.items.length > 0);

  function remove(index: number) {
    onChange(ingredients.filter((_, i) => i !== index));
  }

  function startEdit(index: number) {
    setEditing(index);
    setDraft(ingredients[index].name);
  }

  function commitEdit(e?: FormEvent) {
    e?.preventDefault();
    if (editing === null) return;
    const name = draft.trim();
    if (name) {
      // An edited name was confirmed by the user, so it is no longer a guess.
      onChange(ingredients.map((it, i) => (i === editing ? { ...it, name, confidence: 'high' } : it)));
    }
    setEditing(null);
  }

  return (
    <div className="shelves">
      {shelves.map(({ category, items }) => (
        <section key={category} className="shelf" aria-label={category}>
          <h3 className="shelf__name">{category}</h3>
          <ul className="shelf__items">
            {items.map(({ item, index }) => {
              const allergen = findAllergen(item.name, allergies);
              return (
              <li
                key={`${item.name}-${index}`}
                className={`tape${item.confidence === 'low' ? ' tape--unsure' : ''}${allergen ? ' tape--allergen' : ''}`}
              >
                {editing === index ? (
                  <form onSubmit={commitEdit} className="tape__form">
                    <input
                      aria-label={`${item.name} 이름 고치기`}
                      value={draft}
                      autoFocus
                      maxLength={30}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEdit()}
                      onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                    />
                  </form>
                ) : (
                  <button type="button" className="tape__label" onClick={() => startEdit(index)} title="눌러서 이름 고치기">
                    {item.name}
                    {item.quantity && <span className="tape__qty">{item.quantity}</span>}
                    {item.confidence === 'low' && <span className="tape__flag">확인 필요</span>}
                    {allergen && <span className="tape__flag">알레르기: {allergen}</span>}
                  </button>
                )}
                <button type="button" className="tape__remove" aria-label={`${item.name} 빼기`} onClick={() => remove(index)}>
                  ×
                </button>
              </li>
              );
            })}
          </ul>
        </section>
      ))}
      <AddIngredient onAdd={(item) => onChange([...ingredients, item])} existing={ingredients} />
    </div>
  );
}

function AddIngredient({ onAdd, existing }: { onAdd: (item: Ingredient) => void; existing: Ingredient[] }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>('채소');
  const [problem, setProblem] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (existing.some((it) => it.name === trimmed)) {
      setProblem(`${trimmed}은(는) 이미 목록에 있어요.`);
      return;
    }
    onAdd({ name: trimmed, quantity: null, category, confidence: 'high' });
    setName('');
    setProblem(null);
  }

  return (
    <form className="add" onSubmit={submit}>
      <label className="add__field">
        <span>빠진 재료 넣기</span>
        <input value={name} maxLength={30} placeholder="예: 두부" onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="add__field add__field--narrow">
        <span>분류</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn btn--quiet" disabled={!name.trim()}>
        넣기
      </button>
      {problem && (
        <p className="notice notice--error add__problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
