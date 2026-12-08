import type { Clip, Folder, Tag } from './types';
import { localDay } from './search';
import { hostOf } from './preview';

export const LEVELS = [
  { min: 1, name: 'Rabisco' },
  { min: 10, name: 'Recortador' },
  { min: 25, name: 'Colecionador' },
  { min: 50, name: 'Garimpeiro' },
  { min: 100, name: 'Arquivista' },
  { min: 250, name: 'Curador' },
  { min: 500, name: 'Bibliotecário' },
  { min: 1000, name: 'Cronista' },
  { min: 2500, name: 'Enciclopédia' },
  { min: 5000, name: 'Memória Infinita' },
];

export function levelFor(count: number) {
  let idx = -1;
  LEVELS.forEach((l, i) => {
    if (count >= l.min) idx = i;
  });
  const cur = idx >= 0 ? LEVELS[idx] : null;
  const next = LEVELS[idx + 1] || null;
  const floor = cur?.min || 0;
  const progress = next ? (count - floor) / (next.min - floor) : 1;
  return { level: idx + 1, name: cur?.name || 'Página em branco', next, progress: Math.max(0, Math.min(1, progress)) };
}

function streaks(days: Set<string>) {
  if (!days.size) return { current: 0, longest: 0 };
  const sorted = [...days].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T12:00:00');
    const cur = new Date(sorted[i] + 'T12:00:00');
    const diff = Math.round((cur.getTime() - prev.getTime()) / 86_400_000);
    run = diff === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  let current = 0;
  const d = new Date();
  if (!days.has(localDay(d.toISOString()))) d.setDate(d.getDate() - 1); // ainda vale se ontem teve clipe
  while (days.has(localDay(d.toISOString()))) {
    current++;
    d.setDate(d.getDate() - 1);
  }
  return { current, longest };
}

const countBy = <T,>(items: T[], key: (t: T) => string | string[] | null | undefined) => {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    const keys = Array.isArray(k) ? k : k ? [k] : [];
    for (const x of keys) m.set(x, (m.get(x) || 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

export function computeStats(all: Clip[], tags: Tag[], folders: Folder[], since: string | null, deletedCount: number) {
  const clips = all.filter((c) => !since || c.createdAt >= since);
  const live = clips.filter((c) => !c.trashedAt);
  const days = new Set(clips.map((c) => localDay(c.createdAt)));
  const sorted = [...clips].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  return {
    total: clips.length,
    live: live.length,
    logged: clips.filter((c) => c.loggedAt).length,
    favorites: clips.filter((c) => c.favorite).length,
    trashed: clips.filter((c) => c.trashedAt).length,
    deleted: deletedCount,
    streak: streaks(days),
    first: sorted[0]?.createdAt || null,
    last: sorted[sorted.length - 1]?.createdAt || null,
    byType: countBy(clips, (c) => c.type),
    bySource: countBy(clips, (c) => hostOf(c.url) || null).slice(0, 10),
    byTag: countBy(clips, (c) => c.tagIds).map(([id, n]) => [tagName.get(id) || 'Tag removida', n] as [string, number]).slice(0, 10),
    byFolder: countBy(clips, (c) => c.folderId).map(([id, n]) => [folderName.get(id) || 'Pasta removida', n] as [string, number]).slice(0, 10),
    byDevice: countBy(clips, (c) => c.device),
  };
}
