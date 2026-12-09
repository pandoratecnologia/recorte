import { useSyncExternalStore } from 'react';
import type { Route, Section } from './types';

// Links diretos: #/all  #/folder/<id>  #/tag/<id>  #/type/recipe  #/day/2026-12-08  #/calendar
//                #/clip/<id>  #/new?url=...  #/note  #/search?q=...  #/settings  #/stats  #/quick

export type Location = { route: Route; clipId: string | null; newClip: { url?: string; text?: string; title?: string } | null; query: string };

const SECTIONS: Section[] = ['all', 'clipboard', 'calendar', 'unsorted', 'notepad', 'pinned', 'favorites', 'recents', 'logbook', 'trash'];

export function parseHash(hash: string): Location {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  const params = new URLSearchParams(qs);
  const parts = path.split('/').filter(Boolean);
  const loc: Location = { route: { view: 'section', section: 'all' }, clipId: params.get('clip'), newClip: null, query: params.get('q') || '' };
  const [a, b] = parts;
  if (!a) return loc;
  if ((SECTIONS as string[]).includes(a)) loc.route = { view: 'section', section: a as Section };
  else if (a === 'folder' && b) loc.route = { view: 'folder', id: b };
  else if (a === 'tag' && b) loc.route = { view: 'tag', id: b };
  else if (a === 'type' && b) loc.route = { view: 'type', id: b };
  else if (a === 'day' && b) loc.route = { view: 'day', date: b };
  else if (a === 'stats') loc.route = { view: 'stats' };
  else if (a === 'settings') loc.route = { view: 'settings' };
  else if (a === 'quick') loc.route = { view: 'quick' };
  else if (a === 'clip' && b) loc.clipId = b;
  else if (a === 'search') loc.query = params.get('q') || '';
  else if (a === 'new') loc.newClip = { url: params.get('url') || undefined, text: params.get('text') || undefined, title: params.get('title') || undefined };
  return loc;
}

export function routeToHash(route: Route, clipId?: string | null) {
  let h = '#/';
  switch (route.view) {
    case 'section':
      h += route.section;
      break;
    case 'folder':
    case 'tag':
    case 'type':
      h += `${route.view}/${route.id}`;
      break;
    case 'day':
      h += `day/${route.date}`;
      break;
    default:
      h += route.view;
  }
  return clipId ? `${h}?clip=${clipId}` : h;
}

let current = parseHash(location.hash);
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parseHash(location.hash);
  listeners.forEach((l) => l());
});

export function useLocation() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export function navigate(route: Route, clipId?: string | null) {
  const h = routeToHash(route, clipId);
  if (location.hash !== h) location.hash = h;
}

export function selectClip(clipId: string | null) {
  navigate(current.route, clipId);
}

export function sameRoute(a: Route, b: Route) {
  return routeToHash(a) === routeToHash(b);
}
