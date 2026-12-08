import { useSyncExternalStore } from 'react';
import type { ClipboardEntry, ClipboardKind, ClipboardState } from './types';
import { bridge, uid } from './platform';

const STORAGE_KEY = 'recorte:clipboard-history';
const WEB_LIMIT = 100;

let state: ClipboardState = { items: [], paused: false };
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function classifyText(text: string): ClipboardKind {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return 'link';
  if (/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]+\)|hsla?\([^)]+\))$/i.test(t)) return 'color';
  if (t.includes('\n') && /([{};]|=>|\b(function|const|let|var|import|export|SELECT|class|def|return)\b|<\/?[a-z]+>)/i.test(t)) return 'code';
  return 'text';
}

function sortAndPrune(items: ClipboardEntry[]): ClipboardEntry[] {
  const pinned = items.filter((x) => x.pinned);
  const rest = items.filter((x) => !x.pinned).slice(0, WEB_LIMIT);
  return [...pinned, ...rest].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

function loadWeb(): ClipboardState {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || !Array.isArray(raw.items)) return { items: [], paused: false };
    return { items: raw.items, paused: !!raw.paused };
  } catch {
    return { items: [], paused: false };
  }
}

function saveWeb(next: ClipboardState) {
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* sem armazenamento */
  }
  notify();
}

// Inicialização
if (bridge?.getClipboardHistory) {
  bridge.onClipboardHistory?.((next) => {
    state = next;
    notify();
  });
  bridge.getClipboardHistory().then((next) => {
    state = next;
    notify();
  }).catch(() => {});
} else {
  state = loadWeb();
}

export function useClipboardHistory(): ClipboardState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

/** No navegador/celular, registra textos colados ou copiados dentro do app. */
export function recordClipboardText(raw: string) {
  if (bridge?.getClipboardHistory) return; // no Windows o Electron já monitora o sistema todo
  const text = raw.trim();
  if (!text || state.paused) return;
  const now = new Date().toISOString();
  const idx = state.items.findIndex((x) => x.kind !== 'image' && x.text === raw);
  let items = [...state.items];
  if (idx >= 0) {
    items[idx] = { ...items[idx], updatedAt: now, count: (items[idx].count || 1) + 1 };
  } else {
    items.unshift({
      id: uid(),
      kind: classifyText(raw),
      text: raw.slice(0, 50000),
      image: null,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      count: 1,
    });
  }
  saveWeb({ ...state, items: sortAndPrune(items) });
}

export async function readClipboardNow(): Promise<boolean> {
  if (bridge?.getClipboardHistory) {
    const next = await bridge.getClipboardHistory();
    state = next;
    notify();
    return true;
  }
  try {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) return false;
    recordClipboardText(text);
    return true;
  } catch {
    return false;
  }
}

export async function copyHistoryItem(item: ClipboardEntry): Promise<boolean> {
  if (bridge?.copyClipboardItem) {
    return bridge.copyClipboardItem(item.id);
  }
  if (item.text) {
    await navigator.clipboard.writeText(item.text);
    recordClipboardText(item.text);
    return true;
  }
  return false;
}

export async function togglePinHistoryItem(id: string) {
  if (bridge?.pinClipboardItem) {
    state = await bridge.pinClipboardItem(id);
    notify();
    return;
  }
  const items = state.items.map((x) => (x.id === id ? { ...x, pinned: !x.pinned } : x));
  saveWeb({ ...state, items: sortAndPrune(items) });
}

export async function deleteHistoryItem(id: string) {
  if (bridge?.deleteClipboardItem) {
    state = await bridge.deleteClipboardItem(id);
    notify();
    return;
  }
  saveWeb({ ...state, items: state.items.filter((x) => x.id !== id) });
}

export async function clearHistory(includePinned = false) {
  if (bridge?.clearClipboardHistory) {
    state = await bridge.clearClipboardHistory(includePinned);
    notify();
    return;
  }
  saveWeb({ ...state, items: includePinned ? [] : state.items.filter((x) => x.pinned) });
}

export async function setClipboardPaused(paused: boolean) {
  if (bridge?.setClipboardPaused) {
    state = await bridge.setClipboardPaused(paused);
    notify();
    return;
  }
  saveWeb({ ...state, paused });
}
