import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSettings } from './settings';

let client: SupabaseClient | null = null;
let clientKey = '';

export function supabaseConfig() {
  const s = getSettings();
  const url = s.supabaseUrl || (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
  const key = s.supabaseKey || (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
  return { url: url.trim(), key: key.trim() };
}

export function getSupabase(): SupabaseClient | null {
  const { url, key } = supabaseConfig();
  if (!url || !key) return null;
  const k = `${url}|${key}`;
  if (client && clientKey === k) return client;
  client = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'recorte:auth' },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  clientKey = k;
  return client;
}

export const ATTACHMENT_BUCKET = 'attachments';
