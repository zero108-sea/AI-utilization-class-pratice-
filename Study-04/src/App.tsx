import { useEffect, useState } from 'react';
import { DEFAULT_RECIPE_OPTIONS, type Ingredient, type ProfileInput, type Recipe, type RecipeOptions } from '../shared/types.ts';
import { TopBar } from './components/TopBar.tsx';
import { useServices } from './lib/context.tsx';
import { navigate, useRoute, type Route } from './lib/router.ts';
import { KEYS, useStoredState } from './lib/storage.ts';
import { useProfiles } from './lib/useProfiles.ts';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { RecipeDetailPage } from './pages/RecipeDetailPage.tsx';
import { RecipesPage } from './pages/RecipesPage.tsx';
import { SavedDetailPage } from './pages/SavedDetailPage.tsx';
import { SavedListPage } from './pages/SavedListPage.tsx';
import { ScanPage } from './pages/ScanPage.tsx';

/** A one-off confirmation shown at the top of the page an action lands on. */
interface Flash {
  text: string;
  on: Route['name'];
}

const sameNames = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export default function App() {
  const { api } = useServices();
  const route = useRoute();
  const profiles = useProfiles();
  const active = profiles.active;

  // Step 1 → 2 hand-off and step 2 results live in sessionStorage (survive reload, not a new tab).
  const [ingredients, setIngredients] = useStoredState<Ingredient[] | null>(sessionStorage, KEYS.ingredients, null);
  const [options, setOptions] = useStoredState<RecipeOptions>(sessionStorage, KEYS.options, DEFAULT_RECIPE_OPTIONS);
  const [recipes, setRecipes] = useStoredState<Recipe[]>(sessionStorage, KEYS.recipes, []);
  const [recipesFor, setRecipesFor] = useStoredState<string[]>(sessionStorage, KEYS.recipesFor, []);
  const [seenTitles, setSeenTitles] = useStoredState<string[]>(sessionStorage, KEYS.seenTitles, []);

  // Which recipes the active profile has saved, for the save/unsave toggle.
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [savedVersion, setSavedVersion] = useState(0);
  // A recipe the user tried to save before having a profile; saved right after creating one.
  const [pendingSave, setPendingSave] = useState<Recipe | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);

  // A flash belongs to the page it was meant for; leaving that page drops it.
  useEffect(() => {
    setFlash((f) => (f && f.on === route.name ? f : null));
  }, [route]);

  useEffect(() => {
    if (!active) {
      setSavedIds(new Set());
      return;
    }
    let cancelled = false;
    api
      .listSaved(active.id)
      .then((list) => !cancelled && setSavedIds(new Set(list.map((r) => r.id))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, active, savedVersion]);

  // The browser remembered a profile the server no longer has: send the user to make a new one.
  useEffect(() => {
    if (profiles.ready && profiles.lostNotice && !active) navigate({ name: 'newProfile' });
  }, [profiles.ready, profiles.lostNotice, active]);

  const names = ingredients?.map((i) => i.name) ?? [];

  function goToRecipes() {
    // Recipes made for a different ingredient list are stale.
    if (!sameNames(names, recipesFor)) {
      setRecipes([]);
      setSeenTitles([]);
    }
    navigate({ name: 'recipes' });
  }

  function markSaved(id: string, saved: boolean) {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function toggleSave(recipe: Recipe): Promise<boolean> {
    if (!active) {
      setPendingSave(recipe);
      navigate({ name: 'newProfile' });
      return false;
    }
    if (savedIds.has(recipe.id)) {
      await api.deleteSaved(active.id, recipe.id);
      markSaved(recipe.id, false);
    } else {
      await api.saveRecipe(active.id, recipe);
      markSaved(recipe.id, true);
    }
    return true;
  }

  async function createProfile(input: ProfileInput) {
    const profile = await profiles.create(input);
    if (pendingSave) {
      await api.saveRecipe(profile.id, pendingSave);
      markSaved(pendingSave.id, true);
      setSavedVersion((v) => v + 1);
      setFlash({ text: `${profile.nickname} 님 프로필을 만들고 '${pendingSave.title}' 레시피를 저장했어요.`, on: 'recipe' });
      navigate({ name: 'recipe', id: pendingSave.id });
      setPendingSave(null);
    } else {
      setFlash({ text: `${profile.nickname} 님, 반가워요! 이제 마음에 드는 레시피를 저장할 수 있어요.`, on: 'scan' });
      navigate({ name: 'scan' });
    }
  }

  const showWelcome =
    profiles.ready && profiles.profiles.length === 0 && !profiles.skipped && route.name === 'scan' && ingredients === null;

  function page() {
    if (showWelcome) {
      return <ProfilePage profile={null} welcome onSubmit={createProfile} onSkip={profiles.skip} />;
    }
    switch (route.name) {
      case 'scan':
        return (
          <ScanPage
            ingredients={ingredients}
            onIngredientsChange={setIngredients}
            allergies={active?.allergies ?? []}
            onNext={goToRecipes}
          />
        );
      case 'recipes':
        return (
          <RecipesPage
            ingredients={ingredients}
            options={options}
            onOptionsChange={setOptions}
            recipes={recipes}
            seenTitles={seenTitles}
            onRecipes={(next, seen) => {
              setRecipes(next);
              setSeenTitles(seen);
              setRecipesFor(names);
            }}
            profile={active}
          />
        );
      case 'recipe': {
        const recipe = recipes.find((r) => r.id === route.id);
        return <RecipeDetailPage key={route.id} recipe={recipe} saved={savedIds.has(route.id)} onToggleSave={toggleSave} />;
      }
      case 'saved':
        return <SavedListPage profile={active} />;
      case 'savedRecipe':
        return (
          <SavedDetailPage key={`${active?.id}-${route.id}`} profile={active} recipeId={route.id} onDeleted={(id, title) => {
            markSaved(id, false);
            setFlash({ text: `'${title}' 레시피를 내 레시피에서 지웠어요.`, on: 'saved' });
          }} />
        );
      case 'profile':
      case 'newProfile': {
        const editing = route.name === 'profile' ? active : null;
        if (!profiles.ready) return <p className="hint">불러오는 중…</p>;
        const reason = pendingSave
          ? `프로필을 만들면 '${pendingSave.title}' 레시피를 바로 저장해요.`
          : profiles.lostNotice
            ? '저장된 프로필을 찾지 못했어요. 새로 만들어 주세요.'
            : undefined;
        return (
          <ProfilePage
            key={editing?.id ?? 'new'}
            profile={editing}
            reason={reason}
            onSubmit={editing ? async (input) => void (await profiles.update(editing.id, input)) : createProfile}
            onDelete={
              editing
                ? async () => {
                    await profiles.remove(editing.id);
                    setFlash({ text: `${editing.nickname} 프로필과 저장한 레시피를 지웠어요.`, on: 'scan' });
                    navigate({ name: 'scan' });
                  }
                : undefined
            }
          />
        );
      }
    }
  }

  return (
    <>
      <TopBar route={route} profiles={profiles} />
      <main className="page">
        {flash && flash.on === route.name && (
          <div className="flash" role="status">
            <p>{flash.text}</p>
            <button type="button" className="flash__close" aria-label="알림 닫기" onClick={() => setFlash(null)}>
              ×
            </button>
          </div>
        )}
        {page()}
      </main>
    </>
  );
}
