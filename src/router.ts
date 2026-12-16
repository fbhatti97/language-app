// Tiny hash router: "#/grammar/es-g01" -> ['grammar', 'es-g01'].
// Hash routing keeps deep links working on GitHub Pages (no server rewrites).
import { useEffect, useState } from 'react';

export function parseHash(hash: string): string[] {
  return hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
}

export function navigate(path: string) {
  const target = `#/${path.replace(/^[#/]+/, '')}`;
  if (window.location.hash !== target) window.location.hash = target;
}

export function href(path: string) {
  return `#/${path.replace(/^[#/]+/, '')}`;
}

export function useRoute(): string[] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseHash(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
