// Código comum da extensão: configuração, sessão do Supabase guardada em chrome.storage e gravação de clipes.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Clip, Folder, Tag, Preview } from '../src/lib/types';
import { fetchPreview } from '../shared/preview.mjs';
import { inferTypeFromUrl } from '../shared/contentTypes.mjs';

export type ExtConfig = { supabaseUrl: string; supabaseKey: string; appUrl: string };

const DEFAULTS: ExtConfig = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  appUrl: import.meta.env.VITE_APP_URL || 'https://recorte-iota.vercel.app',
};

export async function getConfig(): Promise<ExtConfig> {
  const { config } = await chrome.storage.local.get('config');
  return { ...DEFAULTS, ...(config || {}) };
}

export async function setConfig(patch: Partial<ExtConfig>) {
  const cur = await getConfig();
  await chrome.storage.local.set({ config: { ...cur, ...patch } });
  client = null;
}

const storage = {
  getItem: async (k: string): Promise<string | null> => ((await chrome.storage.local.get(k))[k] as string | undefined) ?? null,
  setItem: async (k: string, v: string) => chrome.storage.local.set({ [k]: v }),
  removeItem: async (k: string) => chrome.storage.local.remove(k),
};

let client: SupabaseClient | null = null;
let clientKey = '';

export async function getClient() {
  const cfg = await getConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) return null;
  const k = cfg.supabaseUrl + cfg.supabaseKey;
  if (client && clientKey === k) return client;
  client = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'recorte:auth' },
  });
  clientKey = k;
  return client;
}

export async function getUser() {
  const sb = await getClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user || null;
}

export async function loadLibrary() {
  const sb = await getClient();
  if (!sb) return { folders: [] as Folder[], tags: [] as Tag[], urls: new Set<string>() };
  const { data } = await sb.from('items').select('kind,data').in('kind', ['folder', 'tag']).eq('deleted', false);
  const folders = (data || []).filter((r) => r.kind === 'folder').map((r) => r.data as Folder).sort((a, b) => a.sort - b.sort);
  const tags = (data || []).filter((r) => r.kind === 'tag').map((r) => r.data as Tag).sort((a, b) => a.name.localeCompare(b.name));
  return { folders, tags, urls: new Set<string>() };
}

export async function findExisting(url: string) {
  const sb = await getClient();
  if (!sb) return null;
  const { data } = await sb.from('items').select('id,data').eq('kind', 'clip').eq('deleted', false).filter('data->>url', 'eq', url).limit(1);
  return (data?.[0]?.data as Clip | undefined) || null;
}

const TAG_COLORS = ['#e03131', '#f08c00', '#2f9e44', '#1971c2', '#9c36b5', '#0c8599', '#e64980', '#5c940d'];

export async function ensureTags(names: string[], existing: Tag[]) {
  const sb = await getClient();
  const user = await getUser();
  if (!sb || !user) return [];
  const ids: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/^#/, '');
    if (!name) continue;
    const found = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (found) {
      ids.push(found.id);
      continue;
    }
    const now = new Date().toISOString();
    const tag: Tag = { id: crypto.randomUUID(), name, color: TAG_COLORS[existing.length % TAG_COLORS.length], pinned: false, createdAt: now, updatedAt: now };
    await sb.from('items').upsert({ id: tag.id, user_id: user.id, kind: 'tag', data: tag, updated_at: now, deleted: false });
    existing.push(tag);
    ids.push(tag.id);
  }
  return ids;
}

export function buildClip(partial: Partial<Clip>, preview?: Preview | null): Clip {
  const now = new Date().toISOString();
  const p = preview;
  return {
    id: crypto.randomUUID(),
    url: null,
    title: '',
    description: p?.description || '',
    note: '',
    image: p?.image || null,
    snapshot: p?.snapshot || null,
    favicon: p?.favicon || null,
    site: p?.site || null,
    author: p?.author || null,
    publishedAt: p?.publishedAt || null,
    type: p?.type || (partial.url ? inferTypeFromUrl(partial.url) : 'note'),
    typeLocked: false,
    folderId: null,
    tagIds: [],
    pinned: false,
    favorite: false,
    loggedAt: null,
    trashedAt: null,
    device: 'Extensão Chrome',
    fields: p?.fields || [],
    attachment: null,
    edited: [],
    broken: false,
    blocked: !!p?.blocked,
    createdAt: now,
    updatedAt: now,
    openedAt: null,
    ...partial,
    ...(partial.title ? {} : { title: p?.title || partial.url || (partial.note || '').slice(0, 80) || 'Nota' }),
  };
}

export async function saveRemote(clip: Clip) {
  const sb = await getClient();
  const user = await getUser();
  if (!sb || !user) throw new Error('Entre na sua conta do Recorte.');
  const { error } = await sb.from('items').upsert({ id: clip.id, user_id: user.id, kind: 'clip', data: clip, updated_at: clip.updatedAt, deleted: false });
  if (error) throw error;
  return clip;
}

/** Sem conta configurada: abre o Recorte na web já com o clipe preenchido. */
export async function openInApp(params: { url?: string; title?: string; text?: string }) {
  const cfg = await getConfig();
  if (!cfg.appUrl) throw new Error('Configure a conta ou o endereço do Recorte na web.');
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  await chrome.tabs.create({ url: `${cfg.appUrl.replace(/\/$/, '')}/?${q}` });
}

/** Lê os metadados direto da página aberta (funciona até em páginas com login). */
export async function readTab(tabId: number): Promise<Partial<Preview> | null> {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const m = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content || null;
        const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]')?.href || `${location.origin}/favicon.ico`;
        return {
          title: m('meta[property="og:title"]') || document.title,
          description: m('meta[property="og:description"]') || m('meta[name="description"]'),
          image: m('meta[property="og:image"]') || m('meta[name="twitter:image"]'),
          site: m('meta[property="og:site_name"]') || location.hostname.replace(/^www\./, ''),
          author: m('meta[name="author"]'),
          favicon: icon,
          selection: String(getSelection() || '').trim().slice(0, 2000),
        };
      },
    });
    return res?.result || null;
  } catch {
    return null; // páginas internas do Chrome não permitem scripts
  }
}

async function serverPreview(url: string): Promise<Preview | null> {
  try {
    const cfg = await getConfig();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 17000);
    const res = await fetch(`${cfg.appUrl.replace(/\/$/, '')}/api/preview?url=${encodeURIComponent(url)}`, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
    return res.ok ? ((await res.json()) as Preview) : null;
  } catch {
    return null;
  }
}

/** Prévia completa: busca o HTML (JSON-LD etc.) e completa com o que a aba mostra. */
export async function previewFor(url: string, tabData?: Partial<Preview> | null): Promise<Preview | null> {
  let p: Preview | null = null;
  try {
    p = (await fetchPreview(url)) as Preview;
  } catch {
    p = null;
  }
  // O Chrome não deixa a extensão trocar o User-Agent; o servidor do Recorte consegue
  // ler sites que barram navegadores (NYT etc.). Só recorre a ele quando a busca local falha.
  if ((!p || p.blocked || !p.image) && !tabData?.image) {
    const remote = await serverPreview(url);
    if (remote && (!p || remote.image || (p.blocked && !remote.blocked))) p = remote;
  }
  if (!tabData) return p;
  const base: Preview = p || {
    url, finalUrl: url, title: null, description: null, image: null, snapshot: null, favicon: null, site: null, author: null, publishedAt: null,
    type: inferTypeFromUrl(url), fields: [], blocked: false, status: 200,
  };
  return {
    ...base,
    title: base.blocked || !base.title ? tabData.title || base.title : base.title,
    description: base.description || tabData.description || null,
    image: base.image || tabData.image || null,
    snapshot: base.image || tabData.image ? null : base.snapshot,
    site: base.site || tabData.site || null,
    favicon: base.favicon || tabData.favicon || null,
    author: base.author || tabData.author || null,
    blocked: false,
  };
}
