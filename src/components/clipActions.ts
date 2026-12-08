import type { Clip } from '../lib/types';
import {
  getDb, togglePin, toggleFavorite, toggleLog, trashClips, restoreClips, deleteForever, moveToFolder, addTag, removeTag, getOrCreateTag, undo, canUndo, updateClips,
} from '../lib/db';
import { refreshPreview } from '../lib/capture';
import { recordClipboardText } from '../lib/clipboardHistory';
import { haptic, openUrl } from '../lib/platform';
import { CONTENT_TYPES } from '../../shared/contentTypes.mjs';
import { toast, confirmDialog, promptDialog, type MenuItem } from './ui';

export function withUndo(p: Promise<unknown>) {
  p.then(() => {
    const u = canUndo();
    if (u) toast(u.label, { action: { label: 'Desfazer', run: () => undo() } });
  });
}

export async function copyLink(c: Clip) {
  const text = c.url || c.note || c.title;
  await navigator.clipboard.writeText(text);
  recordClipboardText(text);
  haptic('light');
  toast(c.url ? 'Link copiado' : 'Texto copiado');
}

export async function shareClip(c: Clip) {
  const data = { title: c.title, text: c.note || c.description || undefined, url: c.url || undefined };
  if (navigator.share) {
    try {
      await navigator.share(data);
      return;
    } catch {
      return;
    }
  }
  await copyLink(c);
}

export function clipMenu(ids: string[], opts: { onOpen?: () => void; onEditTags?: () => void } = {}): MenuItem[] {
  const db = getDb();
  const list = ids.map((id) => db.clipById.get(id)).filter(Boolean) as Clip[];
  if (!list.length) return [];
  const one = list.length === 1 ? list[0] : null;
  const inTrash = list.every((c) => c.trashedAt);
  if (inTrash)
    return [
      { label: 'Restaurar', icon: 'Undo2', run: () => withUndo(restoreClips(ids)) },
      { separator: true },
      { label: 'Apagar para sempre', icon: 'Trash', danger: true, run: async () => (await confirmDialog({ title: 'Apagar para sempre?', message: `${list.length > 1 ? `${list.length} clipes serão apagados` : 'O clipe será apagado'} e não dá para desfazer.`, confirmLabel: 'Apagar', danger: true })) && deleteForever(ids) },
    ];
  const pinned = list.every((c) => c.pinned);
  const fav = list.every((c) => c.favorite);
  const logged = list.every((c) => c.loggedAt);
  const items: MenuItem[] = [];
  if (one) {
    if (one.url) items.push({ label: 'Abrir', icon: 'ExternalLink', shortcut: 'Enter', run: () => (opts.onOpen ? opts.onOpen() : openUrl(one.url!)) });
    items.push({ label: one.url ? 'Copiar link' : 'Copiar texto', icon: 'Copy', shortcut: 'Ctrl+C', run: () => copyLink(one) });
    items.push({ label: 'Compartilhar', icon: 'Share2', run: () => shareClip(one) });
    items.push({ separator: true });
  }
  items.push(
    { label: pinned ? 'Desafixar' : 'Fixar no topo', icon: pinned ? 'PinOff' : 'Pin', shortcut: 'P', run: () => withUndo(togglePin(ids)) },
    { label: fav ? 'Remover dos favoritos' : 'Favoritar', icon: fav ? 'HeartOff' : 'Heart', shortcut: 'F', run: () => withUndo(toggleFavorite(ids)) },
    {
      label: 'Tags',
      icon: 'Hash',
      submenu: [
        ...db.tags.map((t) => {
          const has = list.every((c) => c.tagIds.includes(t.id));
          return { label: `${has ? '✓ ' : ''}${t.name}`, icon: 'Hash', run: () => (has ? removeTag(ids, t.id) : withUndo(addTag(ids, t.id))) };
        }),
        ...(db.tags.length ? [{ separator: true as const }] : []),
        {
          label: 'Nova tag…',
          icon: 'Plus',
          run: async () => {
            if (opts.onEditTags) return opts.onEditTags();
            const n = await promptDialog({ title: 'Nova tag', confirmLabel: 'Criar', input: { placeholder: 'viagem, ler depois…' } });
            const t = n ? await getOrCreateTag(n) : null;
            if (t) withUndo(addTag(ids, t.id));
          },
        },
      ],
    },
    {
      label: 'Mover para pasta',
      icon: 'FolderInput',
      submenu: [
        { label: 'Sem pasta', icon: 'FolderX', run: () => withUndo(moveToFolder(ids, null)) },
        ...(db.folders.length ? [{ separator: true as const }] : []),
        ...db.folders.map((f) => ({ label: f.name, icon: f.icon, run: () => withUndo(moveToFolder(ids, f.id)) })),
      ],
    },
    {
      label: 'Mudar tipo',
      icon: 'Shapes',
      submenu: CONTENT_TYPES.map((t) => ({ label: t.label, icon: t.icon, run: () => updateClips(ids, () => ({ type: t.id, typeLocked: true }), 'Tipo alterado') })),
    },
  );
  if (one?.url) items.push({ label: 'Atualizar prévia', icon: 'RefreshCw', run: () => refreshPreview(one.id) });
  items.push(
    { separator: true },
    { label: logged ? 'Devolver à biblioteca' : 'Marcar como visto (Diário)', icon: 'Stamp', shortcut: 'L', run: () => withUndo(toggleLog(ids)) },
    { label: 'Mover para a lixeira', icon: 'Trash2', danger: true, shortcut: 'Del', run: () => withUndo(trashClips(ids)) },
  );
  return items;
}
