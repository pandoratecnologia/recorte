import type { Preview } from './types';
import { bridge } from './platform';
import { getSettings } from './settings';

function apiBase() {
  const s = getSettings();
  return (s.previewApi || (import.meta.env.VITE_PREVIEW_API as string | undefined) || './api/preview').replace(/\/$/, '');
}

export async function loadPreview(url: string): Promise<Preview> {
  if (bridge) return (await bridge.preview(url)) as Preview;
  const res = await fetch(`${apiBase()}?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Erro ${res.status}`);
  return res.json();
}

export async function checkLink(url: string): Promise<{ ok: boolean; status: number }> {
  if (bridge) return bridge.checkLink(url);
  const res = await fetch(`${apiBase()}?check=1&url=${encodeURIComponent(url)}`);
  if (!res.ok) return { ok: false, status: res.status };
  return res.json();
}

export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"'`]+/i);
  if (m) return m[0].replace(/[),.;!?]+$/, '');
  const bare = text.trim().match(/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?$/i);
  return bare ? `https://${bare[0]}` : null;
}

export function hostOf(url: string | null) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
