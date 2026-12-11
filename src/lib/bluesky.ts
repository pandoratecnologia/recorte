import { useSyncExternalStore } from 'react';
import type { Clip, Field } from './types';
import { addClips, getDb, newClip, normalizeUrl, saveFolder } from './db';

// Salvos do Bluesky → clipes do Recorte.
// O login usa com.atproto.server.createSession no PDS da conta. A senha nunca é guardada:
// só ficam neste aparelho os tokens da sessão, renovados com o refreshJwt.
// Os salvos vêm de app.bsky.bookmark.getBookmarks (privado, exige login), do mais novo ao mais antigo.

export type BskySession = { did: string; handle: string; pds: string; accessJwt: string; refreshJwt: string };

export type BskyState = {
  session: BskySession | null;
  auto: boolean;
  useFolder: boolean;
  lastSync: string | null;
  imported: number;
  syncing: boolean;
  error: string | null;
};

type Stored = Omit<BskyState, 'syncing'> & { seen: string[] };

const KEY = 'recorte:bluesky';
const APPVIEW = 'did:web:api.bsky.app#bsky_appview';
const SEEN_MAX = 5000;
const PAGE = 100;
const RECENT_PAGE = 25;
const MAX_PAGES = 60;
const POLL_MS = 60_000;
const BACKGROUND_POLL_MS = 15 * POLL_MS;
const RETRY_GAP_MS = 15_000;

let seen = new Set<string>();
let state: BskyState = load();
const listeners = new Set<() => void>();

function load(): BskyState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Stored> | null;
    seen = new Set(raw?.seen || []);
    return {
      session: raw?.session || null,
      auto: raw?.auto ?? true,
      useFolder: raw?.useFolder ?? true,
      lastSync: raw?.lastSync || null,
      imported: raw?.imported || 0,
      syncing: false,
      error: raw?.error || null,
    };
  } catch {
    return { session: null, auto: true, useFolder: true, lastSync: null, imported: 0, syncing: false, error: null };
  }
}

function set(patch: Partial<BskyState>) {
  state = { ...state, ...patch };
  const { syncing: _s, ...rest } = state;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...rest, seen: [...seen].slice(-SEEN_MAX) } satisfies Stored));
  } catch {
    /* armazenamento indisponível */
  }
  listeners.forEach((l) => l());
}

// Outra aba ou janela renovou a sessão ou desconectou: usa o estado dela, não o antigo daqui.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  const syncing = state.syncing;
  state = { ...load(), syncing };
  listeners.forEach((l) => l());
});

/** Lê de novo do armazenamento antes de usar tokens: o refreshJwt muda a cada renovação. */
function fresh() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Stored> | null;
    if (raw && 'session' in raw) state = { ...state, session: raw.session || null };
  } catch {
    /* fica com o que está em memória */
  }
  return state.session;
}

let generation = 0;

export function useBluesky() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

export const getBluesky = () => state;
export const setBlueskyPrefs = (p: Partial<Pick<BskyState, 'auto' | 'useFolder'>>) => set(p);

// ---------- rede ----------

class XrpcError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function xrpc<T>(base: string, method: string, init: { params?: Record<string, string | undefined>; body?: unknown; post?: boolean; token?: string; proxy?: boolean } = {}): Promise<T> {
  const url = new URL(`/xrpc/${method}`, base);
  for (const [k, v] of Object.entries(init.params || {})) if (v != null) url.searchParams.set(k, v);
  const headers: Record<string, string> = {};
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.proxy) headers['atproto-proxy'] = APPVIEW;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      method: init.body !== undefined || init.post ? 'POST' : 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new XrpcError(res.status, data?.error || 'Error', data?.message || `Erro ${res.status} no Bluesky`);
    if (data === null) throw new XrpcError(res.status, 'InvalidResponse', 'O Bluesky retornou uma resposta inválida.');
    return data as T;
  } catch (err) {
    if (controller.signal.aborted) throw new XrpcError(0, 'Timeout', 'O Bluesky demorou a responder. Tente de novo.');
    if (err instanceof XrpcError) throw err;
    throw new XrpcError(0, 'Network', 'Sem conexão com o Bluesky. Tente de novo.');
  } finally {
    clearTimeout(timeout);
  }
}

type DidDoc = { service?: { id: string; type?: string; serviceEndpoint: string }[] };

function pdsFromDoc(doc: DidDoc | undefined): string | null {
  const svc = doc?.service?.find((s) => s.id === '#atproto_pds' || s.id.endsWith('#atproto_pds'));
  return typeof svc?.serviceEndpoint === 'string' ? svc.serviceEndpoint : null;
}

/** "fulano", "@fulano.bsky.social" ou um domínio próprio → identificador aceito pelo createSession. */
export function normalizeHandle(input: string) {
  const v = input.trim().replace(/^@/, '').toLowerCase();
  if (!v || v.includes('@') || v.startsWith('did:') || v.includes('.')) return v;
  return `${v}.bsky.social`;
}

async function resolvePds(identifier: string): Promise<string> {
  if (identifier.includes('@')) return 'https://bsky.social'; // e-mail: o entryway encontra a conta
  try {
    const did = identifier.startsWith('did:') ? identifier : (await xrpc<{ did: string }>('https://public.api.bsky.app', 'com.atproto.identity.resolveHandle', { params: { handle: identifier } })).did;
    const docUrl = did.startsWith('did:plc:') ? `https://plc.directory/${did}` : did.startsWith('did:web:') ? `https://${did.slice(8)}/.well-known/did.json` : null;
    if (!docUrl) return 'https://bsky.social';
    const doc = (await (await fetch(docUrl)).json()) as DidDoc;
    return pdsFromDoc(doc) || 'https://bsky.social';
  } catch {
    return 'https://bsky.social';
  }
}

type SessionRes = { did: string; handle: string; accessJwt: string; refreshJwt: string; didDoc?: DidDoc };

export async function connectBluesky(handleOrEmail: string, password: string) {
  const identifier = normalizeHandle(handleOrEmail);
  if (!identifier || !password) throw new Error('Informe o usuário e a senha do Bluesky.');
  const pds = await resolvePds(identifier);
  let res: SessionRes;
  try {
    res = await xrpc<SessionRes>(pds, 'com.atproto.server.createSession', { body: { identifier, password: password.trim() } });
  } catch (err) {
    const e = err as XrpcError;
    if (e.code === 'AuthFactorTokenRequired') throw new Error('Sua conta pede um código por e-mail para entrar. Use uma senha de app do Bluesky (Ajustes › Privacidade e segurança › Senhas de app).');
    if (e.status === 401 || e.code === 'AuthenticationRequired') throw new Error('Usuário ou senha incorretos.');
    if (e.status === 429) throw new Error('Muitas tentativas. Espere alguns minutos e tente de novo.');
    throw e;
  }
  generation++;
  const session: BskySession = { did: res.did, handle: res.handle, pds: pdsFromDoc(res.didDoc) || pds, accessJwt: res.accessJwt, refreshJwt: res.refreshJwt };
  set({ session, error: null });
  return session;
}

export function disconnectBluesky() {
  generation++;
  const s = state.session;
  if (s) void xrpc(s.pds, 'com.atproto.server.deleteSession', { token: s.refreshJwt, post: true }).catch(() => null);
  seen = new Set();
  set({ session: null, lastSync: null, imported: 0, error: null });
}

async function refresh(): Promise<BskySession> {
  const s = fresh();
  if (!s) throw new Error('Bluesky desconectado.');
  const gen = generation;
  try {
    const r = await xrpc<SessionRes>(s.pds, 'com.atproto.server.refreshSession', { token: s.refreshJwt, post: true });
    if (gen !== generation || !state.session) throw new Error('Bluesky desconectado.');
    const next = { ...s, handle: r.handle || s.handle, accessJwt: r.accessJwt, refreshJwt: r.refreshJwt };
    set({ session: next });
    return next;
  } catch (err) {
    const e = err as XrpcError;
    if (gen !== generation) throw err;
    if (e.status === 400 || e.status === 401) {
      set({ session: null, error: 'A sessão do Bluesky expirou. Entre de novo.' });
      throw new Error('A sessão do Bluesky expirou. Entre de novo.');
    }
    throw err;
  }
}

async function authed<T>(method: string, params: Record<string, string | undefined>): Promise<T> {
  let s = fresh();
  if (!s) throw new Error('Bluesky desconectado.');
  try {
    return await xrpc<T>(s.pds, method, { params, token: s.accessJwt, proxy: true });
  } catch (err) {
    const e = err as XrpcError;
    if (e.code !== 'ExpiredToken' && e.code !== 'InvalidToken' && e.status !== 401) throw err;
    s = await refresh();
    return xrpc<T>(s.pds, method, { params, token: s.accessJwt, proxy: true });
  }
}

// ---------- salvos → clipes ----------

type Author = { did: string; handle: string; displayName?: string; avatar?: string };
type PostView = {
  uri: string;
  author: Author;
  record: { text?: string; createdAt?: string };
  embed?: Record<string, unknown> & { $type?: string };
  likeCount?: number;
  repostCount?: number;
  replyCount?: number;
  quoteCount?: number;
};
type Bookmark = { createdAt?: string; subject?: { uri: string }; item?: Partial<PostView> & { $type?: string } };

const isPost = (x: Bookmark['item']): x is PostView => !!x && typeof x.uri === 'string' && !!x.author && !!x.record;

export function postUrl(p: Pick<PostView, 'uri' | 'author'>) {
  const rkey = p.uri.split('/').pop();
  const who = p.author.handle && p.author.handle !== 'handle.invalid' ? p.author.handle : p.author.did;
  return `https://bsky.app/profile/${who}/post/${rkey}`;
}

/** Primeira imagem útil do post: foto, miniatura de link, de vídeo ou da mídia de uma citação. */
function imageOf(embed: PostView['embed']): string | null {
  if (!embed) return null;
  const e = embed as {
    images?: { fullsize?: string; thumb?: string }[];
    external?: { thumb?: string };
    thumbnail?: string;
    media?: PostView['embed'];
    record?: { embeds?: PostView['embed'][]; record?: { embeds?: PostView['embed'][] } };
  };
  return (
    e.images?.[0]?.fullsize ||
    e.images?.[0]?.thumb ||
    e.external?.thumb ||
    e.thumbnail ||
    imageOf(e.media) ||
    imageOf(e.record?.embeds?.[0]) ||
    imageOf(e.record?.record?.embeds?.[0]) ||
    null
  );
}

export function clipFromPost(p: PostView): Partial<Clip> {
  const text = (p.record.text || '').trim();
  const name = p.author.displayName?.trim() || p.author.handle;
  const first = text.split('\n').find((l) => l.trim()) || '';
  const title = first ? (first.length > 110 ? `${first.slice(0, 107).trimEnd()}…` : first) : `${name} no Bluesky`;
  const fields: Field[] = [
    { label: 'Curtidas', value: String(p.likeCount ?? 0), icon: 'Heart' },
    { label: 'Reposts', value: String(p.repostCount ?? 0), icon: 'Repeat2' },
    { label: 'Respostas', value: String(p.replyCount ?? 0), icon: 'MessageSquare' },
  ];
  return {
    url: postUrl(p),
    title,
    description: text.slice(0, 3000),
    image: imageOf(p.embed) || p.author.avatar || null,
    favicon: 'https://bsky.app/static/favicon-32x32.png',
    site: 'Bluesky',
    author: name === p.author.handle ? `@${p.author.handle}` : `${name} (@${p.author.handle})`,
    publishedAt: p.record.createdAt || null,
    type: 'social',
    fields,
  };
}

async function bskyFolderId(): Promise<string | null> {
  if (!state.useFolder) return null;
  const found = getDb().folders.find((f) => f.name.trim().toLowerCase() === 'bluesky');
  if (found) return found.id;
  return (await saveFolder({ name: 'Bluesky', color: '#1185fe', icon: 'Bookmark' })).id;
}

let running: Promise<number> | null = null;
let lastAttempt = -Infinity;

/**
 * Busca os salvos e cria um clipe para cada post novo. Para na primeira página já vista por inteiro
 * (a lista vem do mais novo para o mais antigo), então as rodadas seguintes são baratas.
 * Um post já salvo como link, ou já importado e apagado neste aparelho, não volta.
 */
export function syncBluesky(opts: { full?: boolean } = {}): Promise<number> {
  if (running) return running;
  if (!fresh()) return Promise.resolve(0);
  const gen = generation;
  lastAttempt = Date.now();
  const checkingRecent = !opts.full && !!state.lastSync;
  running = (async () => {
    set({ syncing: true, error: null });
    try {
      const found = new Map<string, PostView>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const limit = checkingRecent && page === 0 ? RECENT_PAGE : PAGE;
        const res = await authed<{ bookmarks: Bookmark[]; cursor?: string }>('app.bsky.bookmark.getBookmarks', { limit: String(limit), cursor });
        if (gen !== generation) return 0;
        if (!Array.isArray(res.bookmarks)) throw new Error('O Bluesky retornou uma lista de salvos inválida.');
        let allKnown = res.bookmarks.length > 0;
        for (const b of res.bookmarks) {
          const uri = b.subject?.uri || b.item?.uri;
          if (!uri) continue;
          if (!isPost(b.item) || seen.has(uri)) continue;
          allKnown = false;
          if (!found.has(uri)) found.set(uri, b.item);
        }
        if ((!opts.full && allKnown) || !res.cursor || res.cursor === cursor) break;
        cursor = res.cursor;
      }
      if (gen !== generation) return 0; // desconectou no meio
      // Links já na biblioteca (inclusive na lixeira), comparados uma vez só.
      const have = new Set(getDb().clips.map((c) => (c.url ? normalizeUrl(c.url) : null)).filter(Boolean));
      const toAdd: Clip[] = [];
      let folderId: string | null | undefined;
      // Do mais antigo para o mais novo: a ordem de "Adicionados" fica igual à dos salvos.
      // A data do clipe é a de agora (não a do salvo), para a limpeza automática não levar
      // salvos antigos direto para a lixeira.
      const t0 = Date.now();
      const importedUris: string[] = [];
      for (const [uri, item] of [...found].reverse()) {
        if (seen.has(uri)) continue; // já veio antes (mesmo que tenha sido apagado depois)
        importedUris.push(uri);
        const partial = clipFromPost(item);
        const didUrl = `https://bsky.app/profile/${item.author.did}/post/${uri.split('/').pop()}`;
        const keys = [normalizeUrl(partial.url!), normalizeUrl(didUrl)];
        if (keys.some((k) => k && have.has(k))) continue;
        keys.forEach((k) => k && have.add(k));
        if (folderId === undefined) folderId = await bskyFolderId();
        const at = new Date(t0 + toAdd.length).toISOString();
        toAdd.push(newClip({ ...partial, folderId, createdAt: at, updatedAt: at }));
      }
      if (gen !== generation) return 0;
      await addClips(toAdd);
      if (gen !== generation) return 0;
      for (const uri of importedUris) seen.add(uri);
      set({ lastSync: new Date().toISOString(), imported: state.imported + toAdd.length });
      return toAdd.length;
    } catch (err) {
      if (gen !== generation) return 0;
      const msg = (err as Error).message || 'Não consegui buscar os salvos do Bluesky.';
      set({ error: msg });
      throw err;
    }
  })().finally(() => {
    running = null;
    set({ syncing: false });
  });
  return running;
}

/** Busca a cada minuto em uso e mantém a cadência de 15 minutos em segundo plano. */
export function startBlueskyAutoSync(onAdded?: (n: number) => void) {
  const tick = () => {
    if (!state.session || !state.auto || state.syncing) return;
    if (navigator.onLine === false) return;
    const minAge = document.visibilityState === 'visible' ? RETRY_GAP_MS : BACKGROUND_POLL_MS;
    const lastSuccess = state.lastSync ? Date.parse(state.lastSync) : -Infinity;
    if (Date.now() - Math.max(lastAttempt, lastSuccess) < minAge) return;
    syncBluesky()
      .then((n) => n > 0 && onAdded?.(n))
      .catch(() => null);
  };
  const first = setTimeout(tick, 2500);
  const every = setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('focus', tick);
  window.addEventListener('pageshow', tick);
  window.addEventListener('online', tick);
  return () => {
    clearTimeout(first);
    clearInterval(every);
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('focus', tick);
    window.removeEventListener('pageshow', tick);
    window.removeEventListener('online', tick);
  };
}
