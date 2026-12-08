import type { Clip, Folder, Route, Tag } from './types';
import { CONTENT_TYPES } from '../../shared/contentTypes.mjs';
import { hostOf } from './preview';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export type ParsedQuery = { text: string[]; type: string[]; tag: string[]; domain: string[]; in: string[] };

/** Entende tokens: type:receita tag:viagem domain:youtube.com in:favoritos */
export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { text: [], type: [], tag: [], domain: [], in: [] };
  const re = /(\w+):("([^"]+)"|\S+)|"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(q))) {
    if (m[1]) {
      const key = m[1].toLowerCase();
      const val = fold(m[3] ?? m[2]);
      const k = key === 'tipo' ? 'type' : key === 'em' ? 'in' : key === 'site' || key === 'dominio' ? 'domain' : key;
      if (k === 'type' || k === 'tag' || k === 'domain' || k === 'in') out[k].push(val);
      else out.text.push(fold(m[0]));
    } else out.text.push(fold(m[4] ?? m[5]));
  }
  return out;
}

const IN_ALIASES: Record<string, (c: Clip) => boolean> = {
  pinned: (c) => c.pinned,
  fixados: (c) => c.pinned,
  favorites: (c) => c.favorite,
  favoritos: (c) => c.favorite,
  logbook: (c) => !!c.loggedAt,
  diario: (c) => !!c.loggedAt,
  trash: (c) => !!c.trashedAt,
  lixeira: (c) => !!c.trashedAt,
  unsorted: (c) => !c.folderId && !c.tagIds.length,
  soltos: (c) => !c.folderId && !c.tagIds.length,
  notepad: (c) => !c.url,
  notas: (c) => !c.url,
};

function haystack(c: Clip, tagById: Map<string, Tag>, folderById: Map<string, Folder>) {
  return fold(
    [
      c.title,
      c.description,
      c.note,
      c.author,
      c.url,
      c.site,
      c.device,
      c.attachment?.name,
      c.tagIds.map((t) => tagById.get(t)?.name).join(' '),
      c.folderId ? folderById.get(c.folderId)?.name : '',
      c.fields.map((f) => `${f.label} ${f.value}`).join(' '),
      Object.values(c.attachment?.exif || {}).join(' '),
    ]
      .filter(Boolean)
      .join(' \u0001 '),
  );
}

export function matchQuery(c: Clip, q: ParsedQuery, tagById: Map<string, Tag>, folderById: Map<string, Folder>) {
  if (q.type.length) {
    const ok = q.type.some((t) => {
      const ct = CONTENT_TYPES.find((x) => x.id === t || fold(x.label) === t || fold(x.plural) === t);
      return ct ? c.type === ct.id : fold(c.type).startsWith(t);
    });
    if (!ok) return false;
  }
  if (q.tag.length && !q.tag.every((t) => c.tagIds.some((id) => fold(tagById.get(id)?.name || '') === t))) return false;
  if (q.domain.length && !q.domain.some((d) => hostOf(c.url).includes(d))) return false;
  if (q.in.length) {
    for (const where of q.in) {
      const fn = IN_ALIASES[where];
      if (fn) {
        if (!fn(c)) return false;
      } else {
        const folder = c.folderId ? folderById.get(c.folderId) : null;
        if (!folder || !fold(folder.name).includes(where)) return false;
      }
    }
  }
  if (q.text.length) {
    const h = haystack(c, tagById, folderById);
    if (!q.text.every((t) => h.includes(t))) return false;
  }
  return true;
}

export function filterForRoute(all: Clip[], route: Route, searching: boolean): Clip[] {
  const live = (c: Clip) => !c.trashedAt;
  const library = (c: Clip) => live(c) && !c.loggedAt;
  if (searching) return all.filter((c) => (route.view === 'section' && route.section === 'trash' ? !!c.trashedAt : live(c)));
  switch (route.view) {
    case 'folder':
      return all.filter((c) => live(c) && c.folderId === route.id);
    case 'tag':
      return all.filter((c) => live(c) && c.tagIds.includes(route.id));
    case 'type':
      return all.filter((c) => library(c) && c.type === route.id);
    case 'day':
      return all.filter((c) => live(c) && localDay(c.createdAt) === route.date);
    case 'section':
      switch (route.section) {
        case 'all':
          return all.filter(library);
        case 'unsorted':
          return all.filter((c) => library(c) && !c.folderId && !c.tagIds.length);
        case 'notepad':
          return all.filter((c) => live(c) && !c.url && !c.attachment);
        case 'pinned':
          return all.filter((c) => live(c) && c.pinned);
        case 'favorites':
          return all.filter((c) => live(c) && c.favorite);
        case 'recents':
          return all
            .filter((c) => live(c) && c.openedAt)
            .sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''))
            .slice(0, 50);
        case 'logbook':
          return all.filter((c) => live(c) && c.loggedAt).sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || ''));
        case 'trash':
          return all.filter((c) => c.trashedAt).sort((a, b) => (b.trashedAt || '').localeCompare(a.trashedAt || ''));
        default:
          return all.filter(library);
      }
    default:
      return [];
  }
}

/** Fixados primeiro, mantendo a ordem do restante. */
export function pinnedFirst(list: Clip[], route: Route) {
  if (route.view === 'section' && ['recents', 'logbook', 'trash'].includes(route.section)) return list;
  return [...list.filter((c) => c.pinned), ...list.filter((c) => !c.pinned)];
}

export function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
