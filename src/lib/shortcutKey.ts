import { getSupabase } from './supabase';

// Chave do Atalho do iPhone. O Supabase guarda só o hash SHA-256; a chave em si
// fica neste aparelho (por usuário) para poder ser copiada de novo.
const LOCAL = 'recorte:shortcut-key';
const MISSING_SQL = 'Falta rodar a parte "Atalho do iPhone" do schema.sql no Supabase.';

export const SAVE_ENDPOINT = `${(import.meta.env.VITE_APP_URL as string | undefined)?.replace(/\/$/, '') || 'https://recorte-iota.vercel.app'}/api/save`;

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `rc_${b64}`;
}

function readLocal(userId: string): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL) || 'null') as { userId?: string; key?: string } | null;
    return v?.userId === userId && typeof v.key === 'string' ? v.key : null;
  } catch {
    return null;
  }
}

function writeLocal(value: { userId: string; key: string } | null) {
  try {
    if (value) localStorage.setItem(LOCAL, JSON.stringify(value));
    else localStorage.removeItem(LOCAL);
  } catch {
    /* sem armazenamento local: a chave aparece só agora */
  }
}

function friendly(message: string) {
  return /capture_keys|schema cache|does not exist/i.test(message) ? MISSING_SQL : message;
}

async function currentUser() {
  const sb = getSupabase();
  if (!sb) throw new Error('Entre na sua conta primeiro.');
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new Error('Entre na sua conta primeiro.');
  return { sb, user: data.user };
}

export type ShortcutState = { active: boolean; key: string | null };

/**
 * Estado da chave na conta. `key` só vem preenchida quando a chave guardada neste
 * aparelho é do usuário atual e ainda é a ativa (não foi trocada em outro aparelho).
 */
export async function shortcutState(): Promise<ShortcutState> {
  const { sb, user } = await currentUser();
  const { data, error } = await sb.from('capture_keys').select('key_hash').eq('user_id', user.id).maybeSingle();
  if (error) throw new Error(friendly(error.message));
  if (!data) {
    writeLocal(null);
    return { active: false, key: null };
  }
  const local = readLocal(user.id);
  if (local && (await sha256Hex(local)) === data.key_hash) return { active: true, key: local };
  if (local) writeLocal(null);
  return { active: true, key: null };
}

/** Gera uma chave nova. A anterior deixa de funcionar. */
export async function createShortcutKey(): Promise<string> {
  const { sb, user } = await currentUser();
  const key = randomKey();
  const { error } = await sb
    .from('capture_keys')
    .upsert({ user_id: user.id, key_hash: await sha256Hex(key), created_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw new Error(friendly(error.message));
  writeLocal({ userId: user.id, key });
  return key;
}

/** Desliga o atalho em todos os aparelhos. */
export async function revokeShortcutKey() {
  const { sb, user } = await currentUser();
  const { data, error } = await sb.from('capture_keys').delete().eq('user_id', user.id).select('user_id');
  if (error) throw new Error(friendly(error.message));
  if (!data?.length) throw new Error('Não encontrei a chave na sua conta. Atualize a página e tente de novo.');
  writeLocal(null);
}
