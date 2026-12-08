import { useSyncExternalStore } from 'react';
import type { Section } from './types';

export type ViewMode = 'grid' | 'list' | 'compact';
export type SwipeAction = 'pin' | 'favorite' | 'log' | 'trash';

export type Settings = {
  appearance: 'system' | 'light' | 'dark';
  theme: string;
  colorPack: string;
  colorfulIcons: boolean;
  whimsy: boolean;
  textSize: 'S' | 'M' | 'L' | 'XL';
  rowHeight: 'compact' | 'regular' | 'roomy';
  sidebarIconSize: 'S' | 'M' | 'L';
  showCounts: boolean;
  viewMode: ViewMode;
  fabPosition: 'right' | 'center' | 'left';
  fabColor: string;
  haptics: boolean;
  sections: Record<Section, boolean>;
  pinnedTypes: string[];
  collapsed: Record<string, boolean>;
  autoEmptyTrash: boolean;
  autoClean: 0 | 30 | 60 | 90;
  fullSwipeLeft: SwipeAction;
  fullSwipeRight: SwipeAction;
  statsSince: string | null;
  statsSinceBackup: string | null;
  deletedCount: number;
  openAtLogin: boolean;
  supabaseUrl: string;
  supabaseKey: string;
  previewApi: string;
  appUrl: string;
};

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  theme: 'mesa',
  colorPack: 'padrao',
  colorfulIcons: true,
  whimsy: true,
  textSize: 'M',
  rowHeight: 'regular',
  sidebarIconSize: 'M',
  showCounts: true,
  viewMode: 'grid',
  fabPosition: 'right',
  fabColor: '',
  haptics: true,
  sections: {
    all: true,
    clipboard: true,
    calendar: true,
    unsorted: true,
    notepad: true,
    pinned: true,
    favorites: true,
    recents: true,
    logbook: true,
    trash: true,
  },
  pinnedTypes: [],
  collapsed: {},
  autoEmptyTrash: true,
  autoClean: 0,
  fullSwipeLeft: 'trash',
  fullSwipeRight: 'log',
  statsSince: null,
  statsSinceBackup: null,
  deletedCount: 0,
  openAtLogin: false,
  supabaseUrl: '',
  supabaseKey: '',
  previewApi: '',
  appUrl: '',
};

const KEY = 'recorte:settings';
let state: Settings = load();
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed, sections: { ...DEFAULT_SETTINGS.sections, ...(parsed.sections || {}) } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function getSettings() {
  return state;
}

export function setSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* armazenamento indisponível */
  }
  listeners.forEach((l) => l());
}

window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    state = load();
    listeners.forEach((l) => l());
  }
});

export function useSettings() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}
