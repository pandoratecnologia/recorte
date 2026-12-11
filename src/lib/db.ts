// Armazenamento local (IndexedDB) com sincronização opcional no Supabase.
// Estratégia: cada entidade é uma linha em `items` (id, kind, data jsonb, updated_at, deleted).
// Gravações são otimistas: entram na memória e no IndexedDB, vão para a fila (outbox) e sobem quando há sessão.
// Conflitos: vence a versão com updated_at mais recente.

import { useSyncExternalStore } from 'react';
import { createStore, entries, get, set, del, delMany, setMany, clear } from 'idb-keyval';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import type { Clip, Folder, Tag, Kind, Entity } from './types';
import { getSupabase, ATTACHMENT_BUCKET } from './supabase';
import { deviceName, uid } from './platform';
import { getSettings, setSettings } from './settings';
import { inferTypeFromUrl } from '../../shared/contentTypes.mjs';

const itemsStore = createStore('recorte-items', 'items');
const metaStore = createStore('recorte-meta', 'meta');
const blobStore = createStore('recorte-blobs', 'blobs');

type OutboxEntry = { kind: Kind; deleted?: boolean };

export type SyncStatus = {
  mode: 'local' | 'cloud';
  email: string | null;
  userId: string | null;
  syncing: boolean;
  lastPush: string | null;
  lastPull: string | null;
  hasPulled: boolean;
  error: string | null;
  pending: number;
  bytes: number;
};

type Snapshot = {
  ready: boolean;
  clips: Clip[];
  folders: Folder[];
  tags: Tag[];
  clipById: Map<string, Clip>;
  folderById: Map<string, Folder>;
  tagById: Map<string, Tag>;
  sync: SyncStatus;
  version: number;
};

const clips = new Map<string, Clip>();
const folders = new Map<string, Folder>();
const tags = new Map<string, Tag>();
let outbox: Record<string, OutboxEntry> = {};
let ready = false;
let version = 0;
let sync: SyncStatus = {
  mode: 'local',
  email: null,
  userId: null,
  syncing: false,
  lastPush: null,
  lastPull: null,
  hasPulled: false,
  error: null,
  pending: 0,
  bytes: 0,
};
let snapshot: Snapshot = buildSnapshot();
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('recorte-db') : null;

const mapFor = (kind: Kind) => (kind === 'clip' ? clips : kind === 'folder' ? folders : tags) as Map<string, Entity>;
const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
const now = () => new Date().toISOString();
/** Carimbo de edição sempre depois da versão anterior, mesmo com o relógio do aparelho atrasado
 *  em relação ao do servidor (clipes do Atalho do iPhone nascem com a hora do Supabase). */
const bump = (prev?: string) => {
  const t = now();
  return prev && prev >= t ? new Date(Date.parse(prev) + 1).toISOString() : t;
};

const isWebUrl = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);
const asArray = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Garante o formato de um clipe que veio da nuvem (outro aparelho, extensão ou atalho). */
function sanitizeClip(raw: Clip): Clip {
  const c = { ...raw } as Clip;
  c.url = isWebUrl(c.url) ? c.url : null;
  // Capas escolhidas pelo usuário ficam como data URL de imagem; o resto precisa ser http(s).
  const isImage = (u: unknown) => isWebUrl(u) || (typeof u === 'string' && /^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(u));
  for (const k of ['image', 'snapshot', 'favicon'] as const) if (c[k] != null && !isImage(c[k])) c[k] = null;
  c.title = typeof c.title === 'string' ? c.title : String(c.title ?? '');
  c.description = typeof c.description === 'string' ? c.description : '';
  c.note = typeof c.note === 'string' ? c.note : '';
  c.type = typeof c.type === 'string' && c.type ? c.type : c.url ? 'website' : 'note';
  c.tagIds = asArray<string>(c.tagIds).filter((x) => typeof x === 'string');
  c.edited = asArray<string>(c.edited).filter((x) => typeof x === 'string');
  c.fields = asArray<Clip['fields'][number]>(c.fields).filter((f) => f && typeof f.label === 'string' && typeof f.value === 'string');
  for (const k of ['pinned', 'favorite', 'typeLocked', 'broken', 'blocked'] as const) c[k] = c[k] === true;
  if (c.attachment && typeof c.attachment !== 'object') c.attachment = null;
  return c;
}

function buildSnapshot(): Snapshot {
  const c = [...clips.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const f = [...folders.values()].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const t = [...tags.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return {
    ready,
    clips: c,
    folders: f,
    tags: t,
    clipById: new Map(clips),
    folderById: new Map(folders),
    tagById: new Map(tags),
    sync: { ...sync, pending: Object.keys(outbox).length },
    version,
  };
}

function emit() {
  version++;
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

export function useDb() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
  );
}

export const getDb = () => snapshot;

// ---------- persistência ----------

async function persist(kind: Kind, ids: string[], deleted = false) {
  const map = mapFor(kind);
  if (deleted) await delMany(ids.map((id) => keyOf(kind, id)), itemsStore);
  else await setMany(ids.map((id) => [keyOf(kind, id), map.get(id)] as [string, Entity]), itemsStore);
  for (const id of ids) outbox[id] = { kind, deleted: deleted || undefined };
  await set('outbox', outbox, metaStore);
  channel?.postMessage({ type: 'changed' });
  emit();
  schedulePush();
}

async function loadAll() {
  clips.clear();
  folders.clear();
  tags.clear();
  for (const [key, value] of await entries<string, Entity>(itemsStore)) {
    const [kind] = String(key).split(':') as [Kind];
    mapFor(kind).set(value.id, value);
  }
  outbox = (await get('outbox', metaStore)) || {};
  const meta = (await get('sync', metaStore)) || {};
  sync = { ...sync, lastPush: meta.lastPush || null, lastPull: meta.lastPull || null };
}

channel?.addEventListener('message', async (e) => {
  if (e.data?.type === 'changed') {
    await loadAll();
    emit();
  }
});

// ---------- inicialização ----------

let realtime: RealtimeChannel | null = null;

export async function initDb() {
  await loadAll();
  ready = true;
  emit();
  runMaintenance();
  const sb = getSupabase();
  if (sb) {
    const { data } = await sb.auth.getSession();
    await onSession(data.session);
    listenAuth();
  }
  window.addEventListener('online', () => forceSync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && sync.mode === 'cloud') pull();
  });
}

async function onSession(session: Session | null) {
  realtime?.unsubscribe();
  realtime = null;
  if (!session) {
    sync = { ...sync, mode: 'local', email: null, userId: null, hasPulled: false };
    emit();
    return;
  }
  const owner = await get<string>('owner', metaStore);
  if (owner && owner !== session.user.id) {
    // Outra conta: limpa a cópia local da conta anterior.
    await clear(itemsStore);
    await clear(blobStore);
    await set('outbox', {}, metaStore);
    await set('sync', {}, metaStore);
    await loadAll();
  }
  if (!owner || owner !== session.user.id) {
    // Dados criados sem conta sobem para a conta nova.
    for (const [kind, map] of [['clip', clips], ['folder', folders], ['tag', tags]] as const) {
      for (const id of map.keys()) outbox[id] = { kind };
    }
    await set('outbox', outbox, metaStore);
  }
  await set('owner', session.user.id, metaStore);
  sync = {
    ...sync,
    mode: 'cloud',
    email: session.user.email || null,
    userId: session.user.id,
    hasPulled: sync.userId === session.user.id && sync.hasPulled,
    error: null,
  };
  emit();
  await forceSync();
  subscribeRealtime(session.user.id);
}

function subscribeRealtime(userId: string) {
  const sb = getSupabase();
  if (!sb) return;
  realtime = sb
    .channel('items-' + userId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `user_id=eq.${userId}` }, (payload) => {
      const row = payload.new as Row;
      if (row && row.id) applyRows([row]).then(() => emit());
    })
    .subscribe();
}

// ---------- sincronização ----------

type Row = { id: string; user_id: string; kind: Kind; data: Entity; updated_at: string; deleted: boolean; server_at: string };

async function applyRows(rows: Row[]) {
  const changed: Record<Kind, string[]> = { clip: [], folder: [], tag: [] };
  const removed: Record<Kind, string[]> = { clip: [], folder: [], tag: [] };
  for (const row of rows) {
    const map = mapFor(row.kind);
    const local = map.get(row.id);
    const pending = outbox[row.id];
    if (pending && local && local.updatedAt > row.updated_at) continue; // a versão local é mais nova
    if (row.deleted) {
      if (map.has(row.id)) {
        map.delete(row.id);
        removed[row.kind].push(row.id);
      }
      delete outbox[row.id];
      continue;
    }
    if (local && local.updatedAt >= row.updated_at && !pending) continue;
    map.set(row.id, row.kind === 'clip' ? sanitizeClip(row.data as Clip) : row.data);
    changed[row.kind].push(row.id);
    delete outbox[row.id];
  }
  for (const kind of ['clip', 'folder', 'tag'] as Kind[]) {
    if (changed[kind].length)
      await setMany(changed[kind].map((id) => [keyOf(kind, id), mapFor(kind).get(id)] as [string, Entity]), itemsStore);
    if (removed[kind].length) {
      await delMany(removed[kind].map((id) => keyOf(kind, id)), itemsStore);
      if (kind === 'clip') await delMany(removed[kind], blobStore);
    }
  }
  await set('outbox', outbox, metaStore);
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePush() {
  if (sync.mode !== 'cloud') return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => push(), 600);
}

let pushing = false;
async function push() {
  const sb = getSupabase();
  if (!sb || sync.mode !== 'cloud' || !sync.userId || pushing) return;
  pushing = true;
  try {
    await uploadPendingBlobs();
    const ids = Object.keys(outbox);
    for (let i = 0; i < ids.length; i += 200) {
      const batch = ids.slice(i, i + 200);
      const rows = batch.map((id) => {
        const entry = outbox[id];
        const entity = mapFor(entry.kind).get(id);
        return {
          id,
          user_id: sync.userId!,
          kind: entry.kind,
          data: entry.deleted || !entity ? {} : entity,
          updated_at: entity?.updatedAt || now(),
          deleted: !!entry.deleted || !entity,
        };
      });
      const { error } = await sb.from('items').upsert(rows, { onConflict: 'id' });
      if (error) throw error;
      for (const id of batch) delete outbox[id];
      await set('outbox', outbox, metaStore);
    }
    sync = { ...sync, lastPush: now(), error: null };
    await set('sync', { lastPush: sync.lastPush, lastPull: sync.lastPull }, metaStore);
  } catch (err) {
    sync = { ...sync, error: describeError(err) };
  } finally {
    pushing = false;
    emit();
  }
}

async function pull() {
  const sb = getSupabase();
  if (!sb || sync.mode !== 'cloud') return;
  try {
    let since = sync.lastPull || '1970-01-01T00:00:00Z';
    for (;;) {
      const { data, error } = await sb.from('items').select('*').gt('server_at', since).order('server_at', { ascending: true }).limit(1000);
      if (error) throw error;
      if (!data?.length) break;
      await applyRows(data as Row[]);
      since = (data[data.length - 1] as Row).server_at;
      if (data.length < 1000) break;
    }
    // lastPull guarda o relógio do servidor (server_at), nunca o do aparelho
    sync = { ...sync, lastPull: since === '1970-01-01T00:00:00Z' ? sync.lastPull : since, error: null };
    await set('sync', { lastPush: sync.lastPush, lastPull: sync.lastPull }, metaStore);
    sync = { ...sync, hasPulled: true };
  } catch (err) {
    sync = { ...sync, error: describeError(err) };
  }
  emit();
}

export async function forceSync() {
  if (sync.mode !== 'cloud') return;
  sync = { ...sync, syncing: true };
  emit();
  await push();
  await pull();
  await measureStorage();
  sync = { ...sync, syncing: false };
  emit();
}

export async function reuploadLibrary() {
  for (const [kind, map] of [['clip', clips], ['folder', folders], ['tag', tags]] as const) {
    for (const id of map.keys()) outbox[id] = { kind };
  }
  for (const c of [...clips.values()]) if (c.attachment?.path) clips.set(c.id, { ...c, attachment: { ...c.attachment, path: null } });
  await set('outbox', outbox, metaStore);
  await forceSync();
}

async function measureStorage() {
  let bytes = 0;
  for (const c of clips.values()) bytes += JSON.stringify(c).length + (c.attachment?.size || 0);
  sync = { ...sync, bytes };
}

function describeError(err: unknown) {
  const e = err as { message?: string; code?: string };
  if (e?.code === '42P01') return 'Tabela "items" não existe. Rode supabase/schema.sql no seu projeto.';
  return e?.message || String(err);
}

// ---------- autenticação ----------

export async function signIn(email: string, password: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('Configure o Supabase em Ajustes → Sincronização.');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUp(email: string, password: string) {
  const sb = getSupabase();
  if (!sb) throw new Error('Configure o Supabase em Ajustes → Sincronização.');
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) throw error;
  return !!data.session;
}

export async function signOut() {
  await getSupabase()?.auth.signOut();
}

/** Reaplica a configuração do Supabase depois que o usuário edita URL/chave. */
export async function reconnect() {
  const sb = getSupabase();
  if (!sb) {
    await onSession(null);
    return;
  }
  const { data } = await sb.auth.getSession();
  await onSession(data.session);
  listenAuth();
}

let authSub: { unsubscribe: () => void } | null = null;
function listenAuth() {
  const sb = getSupabase();
  authSub?.unsubscribe();
  authSub = null;
  if (!sb) return;
  authSub = sb.auth.onAuthStateChange((_e, session) => {
    if ((session?.user.id || null) !== sync.userId) onSession(session);
  }).data.subscription;
}

// ---------- anexos ----------

const objectUrls = new Map<string, string>();

export async function putAttachmentBlob(clipId: string, blob: Blob) {
  await set(clipId, blob, blobStore);
  objectUrls.delete(clipId);
}

async function uploadPendingBlobs() {
  const sb = getSupabase();
  if (!sb || !sync.userId) return;
  for (const c of clips.values()) {
    if (!c.attachment || c.attachment.path) continue;
    const blob = await get<Blob>(c.id, blobStore);
    if (!blob) continue;
    const safe = c.attachment.name.replace(/[^\w.\-]+/g, '_').slice(-80) || 'arquivo';
    const path = `${sync.userId}/${c.id}/${safe}`;
    const { error } = await sb.storage.from(ATTACHMENT_BUCKET).upload(path, blob, { upsert: true, contentType: c.attachment.mime || undefined });
    if (error) throw error;
    const updated = { ...c, attachment: { ...c.attachment, path }, updatedAt: bump(c.updatedAt) };
    clips.set(c.id, updated);
    await set(keyOf('clip', c.id), updated, itemsStore);
    outbox[c.id] = { kind: 'clip' };
  }
}

export async function getAttachmentBlob(clip: Clip): Promise<Blob | null> {
  const local = await get<Blob>(clip.id, blobStore);
  if (local) return local;
  const sb = getSupabase();
  if (!sb || !clip.attachment?.path) return null;
  const { data, error } = await sb.storage.from(ATTACHMENT_BUCKET).download(clip.attachment.path);
  if (error || !data) return null;
  await set(clip.id, data, blobStore);
  return data;
}

export async function getAttachmentUrl(clip: Clip): Promise<string | null> {
  const cached = objectUrls.get(clip.id);
  if (cached) return cached;
  const blob = await getAttachmentBlob(clip);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  objectUrls.set(clip.id, url);
  return url;
}

async function removeAttachmentRemote(clip: Clip) {
  const sb = getSupabase();
  if (sb && clip.attachment?.path) await sb.storage.from(ATTACHMENT_BUCKET).remove([clip.attachment.path]).catch(() => null);
}

// ---------- desfazer ----------

type UndoEntry = { label: string; before: Clip[]; created?: string[] };
let lastUndo: UndoEntry | null = null;

export function canUndo() {
  return lastUndo;
}

export async function undo() {
  const u = lastUndo;
  if (!u) return;
  lastUndo = null;
  for (const c of u.before) clips.set(c.id, { ...c, updatedAt: bump(clips.get(c.id)?.updatedAt) });
  await persist('clip', u.before.map((c) => c.id));
}

// ---------- clipes ----------

export function newClip(partial: Partial<Clip>): Clip {
  const t = now();
  return {
    id: uid(),
    url: null,
    title: '',
    description: '',
    note: '',
    image: null,
    snapshot: null,
    favicon: null,
    site: null,
    author: null,
    publishedAt: null,
    type: partial.url ? inferTypeFromUrl(partial.url) : 'note',
    typeLocked: false,
    folderId: null,
    tagIds: [],
    pinned: false,
    favorite: false,
    loggedAt: null,
    trashedAt: null,
    device: deviceName(),
    fields: [],
    attachment: null,
    edited: [],
    broken: false,
    blocked: false,
    createdAt: t,
    updatedAt: t,
    openedAt: null,
    ...partial,
  };
}

export async function addClip(clip: Clip) {
  clips.set(clip.id, clip);
  await persist('clip', [clip.id]);
  return clip;
}

/** Vários clipes numa gravação só (importações grandes). */
export async function addClips(list: Clip[]) {
  if (!list.length) return list;
  for (const c of list) clips.set(c.id, c);
  await persist('clip', list.map((c) => c.id));
  return list;
}

export async function updateClip(id: string, patch: Partial<Clip> | ((c: Clip) => Partial<Clip>)) {
  const c = clips.get(id);
  if (!c) return;
  const p = typeof patch === 'function' ? patch(c) : patch;
  clips.set(id, { ...c, ...p, updatedAt: bump(c.updatedAt) });
  await persist('clip', [id]);
}

export async function updateClips(ids: string[], patch: (c: Clip) => Partial<Clip>, undoLabel?: string) {
  const before: Clip[] = [];
  const t = now();
  for (const id of ids) {
    const c = clips.get(id);
    if (!c) continue;
    before.push(c);
    clips.set(id, { ...c, ...patch(c), updatedAt: t > c.updatedAt ? t : bump(c.updatedAt) });
  }
  if (undoLabel) lastUndo = { label: undoLabel, before };
  await persist('clip', before.map((c) => c.id));
  cleanupTags();
}

export const togglePin = (ids: string[]) => {
  const on = !ids.every((id) => clips.get(id)?.pinned);
  return updateClips(ids, () => ({ pinned: on }), on ? 'Fixado' : 'Desafixado');
};
export const toggleFavorite = (ids: string[]) => {
  const on = !ids.every((id) => clips.get(id)?.favorite);
  return updateClips(ids, () => ({ favorite: on }), on ? 'Favoritado' : 'Removido dos favoritos');
};
export const toggleLog = (ids: string[]) => {
  const on = !ids.every((id) => clips.get(id)?.loggedAt);
  const t = now();
  return updateClips(ids, () => ({ loggedAt: on ? t : null }), on ? 'Movido para o Diário' : 'Devolvido à biblioteca');
};
export const trashClips = (ids: string[]) => {
  const t = now();
  return updateClips(ids, () => ({ trashedAt: t, pinned: false }), ids.length > 1 ? `${ids.length} clipes na lixeira` : 'Movido para a lixeira');
};
export const restoreClips = (ids: string[]) => updateClips(ids, () => ({ trashedAt: null }), 'Restaurado');
export const moveToFolder = (ids: string[], folderId: string | null) => updateClips(ids, () => ({ folderId }), 'Movido');
export const addTag = (ids: string[], tagId: string) =>
  updateClips(ids, (c) => ({ tagIds: c.tagIds.includes(tagId) ? c.tagIds : [...c.tagIds, tagId] }), 'Tag adicionada');
export const removeTag = (ids: string[], tagId: string) => updateClips(ids, (c) => ({ tagIds: c.tagIds.filter((t) => t !== tagId) }));

export async function deleteForever(ids: string[]) {
  const removed: Clip[] = [];
  for (const id of ids) {
    const c = clips.get(id);
    if (!c) continue;
    removed.push(c);
    clips.delete(id);
  }
  await delMany(ids, blobStore);
  for (const c of removed) removeAttachmentRemote(c);
  setSettings((s) => ({ deletedCount: s.deletedCount + removed.length }));
  await persist('clip', removed.map((c) => c.id), true);
  cleanupTags();
}

export const emptyTrash = () => deleteForever([...clips.values()].filter((c) => c.trashedAt).map((c) => c.id));

export function findDuplicate(url: string, exceptId?: string) {
  const norm = normalizeUrl(url);
  if (!norm) return null;
  for (const c of clips.values()) if (c.id !== exceptId && c.url && normalizeUrl(c.url) === norm && !c.trashedAt) return c;
  return null;
}

export function normalizeUrl(u: string) {
  try {
    const x = new URL(u.trim());
    x.hash = '';
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|igshid|si$|ref$|ref_src)/.test(k)) x.searchParams.delete(k);
    return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + (x.search || '')).toLowerCase();
  } catch {
    return null;
  }
}

// ---------- pastas ----------

export async function saveFolder(folder: Partial<Folder> & { name: string }) {
  const t = now();
  const existing = folder.id ? folders.get(folder.id) : undefined;
  const f: Folder = existing
    ? { ...existing, ...folder, updatedAt: bump(existing.updatedAt) }
    : { id: uid(), color: '#228be6', icon: 'Folder', sort: folders.size, createdAt: t, updatedAt: t, ...folder };
  folders.set(f.id, f);
  await persist('folder', [f.id]);
  return f;
}

export async function deleteFolder(id: string) {
  folders.delete(id);
  const affected = [...clips.values()].filter((c) => c.folderId === id).map((c) => c.id);
  if (affected.length) await updateClips(affected, () => ({ folderId: null }));
  await persist('folder', [id], true);
}

export async function reorderFolders(orderedIds: string[]) {
  const t = now();
  orderedIds.forEach((id, i) => {
    const f = folders.get(id);
    if (f) folders.set(id, { ...f, sort: i, updatedAt: t > f.updatedAt ? t : bump(f.updatedAt) });
  });
  await persist('folder', orderedIds);
}

// ---------- tags ----------

const TAG_COLORS = ['#e03131', '#f08c00', '#2f9e44', '#1971c2', '#9c36b5', '#0c8599', '#e64980', '#5c940d', '#7048e8', '#d9480f'];

export async function getOrCreateTag(name: string) {
  const n = name.trim().replace(/^#/, '');
  if (!n) return null;
  const found = [...tags.values()].find((t) => t.name.toLowerCase() === n.toLowerCase());
  if (found) return found;
  const t = now();
  const tag: Tag = { id: uid(), name: n, color: TAG_COLORS[tags.size % TAG_COLORS.length], pinned: false, createdAt: t, updatedAt: t };
  tags.set(tag.id, tag);
  await persist('tag', [tag.id]);
  return tag;
}

export async function saveTag(tag: Tag) {
  tags.set(tag.id, { ...tag, updatedAt: bump(tags.get(tag.id)?.updatedAt) });
  await persist('tag', [tag.id]);
}

export async function deleteTag(id: string) {
  tags.delete(id);
  const affected = [...clips.values()].filter((c) => c.tagIds.includes(id)).map((c) => c.id);
  if (affected.length) await updateClips(affected, (c) => ({ tagIds: c.tagIds.filter((t) => t !== id) }));
  await persist('tag', [id], true);
}

let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
/** Tags sem uso e não fixadas somem sozinhas. */
function cleanupTags() {
  if (cleanupTimer) clearTimeout(cleanupTimer);
  cleanupTimer = setTimeout(async () => {
    const used = new Set<string>();
    for (const c of clips.values()) c.tagIds.forEach((t) => used.add(t));
    const orphans = [...tags.values()].filter((t) => !t.pinned && !used.has(t.id) && Date.now() - Date.parse(t.createdAt) > 60_000);
    if (!orphans.length) return;
    orphans.forEach((t) => tags.delete(t.id));
    await persist('tag', orphans.map((t) => t.id), true);
  }, 1500);
}

// ---------- manutenção ----------

function runMaintenance() {
  const s = getSettings();
  const DAY = 86_400_000;
  const nowMs = Date.now();
  const expired = s.autoEmptyTrash ? [...clips.values()].filter((c) => c.trashedAt && nowMs - Date.parse(c.trashedAt) > 30 * DAY).map((c) => c.id) : [];
  if (expired.length) deleteForever(expired);
  if (s.autoClean) {
    const stale = [...clips.values()]
      .filter((c) => !c.trashedAt && !c.folderId && !c.tagIds.length && !c.pinned && !c.favorite && !c.loggedAt && nowMs - Date.parse(c.createdAt) > s.autoClean * DAY)
      .map((c) => c.id);
    if (stale.length) trashClips(stale);
  }
  cleanupTags();
}

export async function markOpened(id: string) {
  const c = clips.get(id);
  if (!c) return;
  clips.set(id, { ...c, openedAt: now() });
  await set(keyOf('clip', id), clips.get(id), itemsStore);
  emit();
}

export async function removeAttachment(id: string) {
  const c = clips.get(id);
  if (!c) return;
  await del(id, blobStore);
  objectUrls.delete(id);
  removeAttachmentRemote(c);
  await updateClip(id, { attachment: null });
}

export async function exportLibrary() {
  return JSON.stringify(
    { app: 'Recorte', version: 1, exportedAt: now(), clips: [...clips.values()], folders: [...folders.values()], tags: [...tags.values()] },
    null,
    2,
  );
}

export async function importLibrary(json: string) {
  const data = JSON.parse(json);
  const add = <T extends Entity>(kind: Kind, list: T[] | undefined) => {
    if (!Array.isArray(list)) return [] as string[];
    const map = mapFor(kind);
    const ids: string[] = [];
    for (const e of list) {
      if (!e?.id) continue;
      const cur = map.get(e.id);
      if (!cur || cur.updatedAt < e.updatedAt) {
        map.set(e.id, kind === 'clip' ? sanitizeClip(e as unknown as Clip) : e);
        ids.push(e.id);
      }
    }
    return ids;
  };
  const f = add('folder', data.folders);
  const t = add('tag', data.tags);
  const c = add('clip', data.clips);
  if (f.length) await persist('folder', f);
  if (t.length) await persist('tag', t);
  if (c.length) await persist('clip', c);
  return c.length;
}
