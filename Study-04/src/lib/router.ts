import { useEffect, useState } from 'react';

export type Route =
  | { name: 'scan' }
  | { name: 'recipes' }
  | { name: 'recipe'; id: string }
  | { name: 'saved' }
  | { name: 'savedRecipe'; id: string }
  | { name: 'profile' }
  | { name: 'newProfile' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [head, id] = parts;
  if (head === 'recipes') return id ? { name: 'recipe', id } : { name: 'recipes' };
  if (head === 'saved') return id ? { name: 'savedRecipe', id } : { name: 'saved' };
  if (head === 'profile') return id === 'new' ? { name: 'newProfile' } : { name: 'profile' };
  return { name: 'scan' };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'scan':
      return '#/';
    case 'recipes':
      return '#/recipes';
    case 'recipe':
      return `#/recipes/${encodeURIComponent(route.id)}`;
    case 'saved':
      return '#/saved';
    case 'savedRecipe':
      return `#/saved/${encodeURIComponent(route.id)}`;
    case 'profile':
      return '#/profile';
    case 'newProfile':
      return '#/profile/new';
  }
}

export function navigate(route: Route) {
  window.location.hash = href(route);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo?.(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
