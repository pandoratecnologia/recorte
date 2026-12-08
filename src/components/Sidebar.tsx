import { useMemo, useState } from 'react';
import { UpdateButton } from './UpdateButton';
import type { Folder, Route, Section, Tag } from '../lib/types';
import { useDb, moveToFolder, addTag, toggleLog, trashClips, deleteFolder, deleteTag, saveTag, reorderFolders, forceSync } from '../lib/db';
import { useClipboardHistory } from '../lib/clipboardHistory';
import { haptic } from '../lib/platform';
import { navigate, sameRoute } from '../lib/router';
import { useSettings, setSettings } from '../lib/settings';
import { filterForRoute } from '../lib/search';
import { CONTENT_TYPES } from '../../shared/contentTypes.mjs';
import { Icon, TypeIcon, openMenu, confirmDialog, promptDialog, type MenuItem } from './ui';
import { FolderEditor } from './FolderEditor';

export const SECTION_META: Record<Section, { label: string; icon: string; color: string }> = {
  all: { label: 'Todos os clipes', icon: 'Library', color: '#228be6' },
  clipboard: { label: 'Clipboard', icon: 'ClipboardList', color: '#0ca678' },
  calendar: { label: 'Calendário', icon: 'CalendarDays', color: '#e03131' },
  unsorted: { label: 'Sem organização', icon: 'Inbox', color: '#868e96' },
  notepad: { label: 'Bloco de notas', icon: 'NotebookPen', color: '#f59f00' },
  pinned: { label: 'Fixados', icon: 'Pin', color: '#f76707' },
  favorites: { label: 'Favoritos', icon: 'Heart', color: '#e64980' },
  recents: { label: 'Recentes', icon: 'History', color: '#7048e8' },
  logbook: { label: 'Diário', icon: 'Stamp', color: '#2f9e44' },
  trash: { label: 'Lixeira', icon: 'Trash2', color: '#868e96' },
};

const DRAG_MIME = 'application/x-recorte-clips';

export function Sidebar({ route, onNavigate }: { route: Route; onNavigate?: () => void }) {
  const db = useDb();
  const cb = useClipboardHistory();
  const s = useSettings();
  const [editing, setEditing] = useState<Folder | 'new' | null>(null);
  const [dragFolder, setDragFolder] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const sec of Object.keys(SECTION_META) as Section[]) {
      c[sec] = sec === 'calendar' ? 0 : sec === 'clipboard' ? cb.items.length : filterForRoute(db.clips, { view: 'section', section: sec }, false).length;
    }
    for (const clip of db.clips) {
      if (clip.trashedAt) continue;
      if (clip.folderId) c['f:' + clip.folderId] = (c['f:' + clip.folderId] || 0) + 1;
      for (const t of clip.tagIds) c['t:' + t] = (c['t:' + t] || 0) + 1;
      if (!clip.loggedAt) c['y:' + clip.type] = (c['y:' + clip.type] || 0) + 1;
    }
    return c;
  }, [db.clips, cb.items.length]);

  const go = (r: Route) => {
    haptic('selection');
    navigate(r);
    onNavigate?.();
  };

  const dropProps = (key: string, apply: (ids: string[]) => void) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(DRAG_MIME)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropTarget(key);
      }
    },
    onDragLeave: () => setDropTarget((d) => (d === key ? null : d)),
    onDrop: (e: React.DragEvent) => {
      const raw = e.dataTransfer.getData(DRAG_MIME);
      setDropTarget(null);
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      apply(JSON.parse(raw));
    },
  });

  const iconSize = s.sidebarIconSize === 'S' ? 15 : s.sidebarIconSize === 'L' ? 21 : 18;
  const collapsed = (k: string) => !!s.collapsed[k];
  const toggleGroup = (k: string) => setSettings((st) => ({ collapsed: { ...st.collapsed, [k]: !st.collapsed[k] } }));

  const ctx: RowCtx = { route, dropTarget, colorful: s.colorfulIcons, showCounts: s.showCounts, go, dropProps };

  const typeList = CONTENT_TYPES.filter((t) => counts['y:' + t.id] || s.pinnedTypes.includes(t.id));

  return (
    <nav className={`sidebar rows-${s.rowHeight}`} aria-label="Bibliotecas">
      <div className="side-brand">
        <Logo />
        <span>Recorte</span>
        {db.sync.syncing && <Icon name="LoaderCircle" size={14} className="spin" aria-label="Sincronizando" />}
        <span className="ml-auto" />
        <UpdateButton />
        <button className="icon-btn" onClick={() => go({ view: 'settings' })} aria-label="Ajustes" title="Ajustes (Ctrl+,)">
          <Icon name="Settings2" size={17} />
        </button>
      </div>

      <div className="side-group">
        {(Object.keys(SECTION_META) as Section[])
          .filter((k) => s.sections[k])
          .map((k) => {
            const m = SECTION_META[k];
            const drop =
              k === 'logbook' ? (ids: string[]) => toggleLog(ids) : k === 'trash' ? (ids: string[]) => trashClips(ids) : k === 'favorites' ? undefined : undefined;
            return (
              <SideRow ctx={ctx}
                key={k}
                r={{ view: 'section', section: k }}
                icon={<Icon name={m.icon} size={iconSize} />}
                color={m.color}
                label={m.label}
                count={k === 'calendar' ? undefined : counts[k]}
                dropKey={drop ? 's:' + k : undefined}
                onDrop={drop}
              />
            );
          })}
      </div>

      <GroupHeader label="Categorias" open={!collapsed('types')} onToggle={() => toggleGroup('types')} />
      {!collapsed('types') && (
        <div className="side-group">
          {typeList.length === 0 && <p className="side-empty">As categorias aparecem quando você salvar clipes.</p>}
          {typeList.map((t) => (
            <SideRow ctx={ctx}
              key={t.id}
              r={{ view: 'type', id: t.id }}
              icon={<TypeIcon type={t.id} size={iconSize} colorful={s.colorfulIcons} />}
              label={t.plural}
              count={counts['y:' + t.id] || 0}
              menu={(e) => {
                e.preventDefault();
                const pinned = s.pinnedTypes.includes(t.id);
                openMenu(e.clientX, e.clientY, [
                  {
                    label: pinned ? 'Desafixar categoria' : 'Fixar categoria (mostrar mesmo vazia)',
                    icon: pinned ? 'PinOff' : 'Pin',
                    run: () => setSettings((st) => ({ pinnedTypes: pinned ? st.pinnedTypes.filter((x) => x !== t.id) : [...st.pinnedTypes, t.id] })),
                  },
                ]);
              }}
            />
          ))}
        </div>
      )}

      <GroupHeader label="Pastas" open={!collapsed('folders')} onToggle={() => toggleGroup('folders')} onAdd={() => setEditing('new')} addLabel="Nova pasta" />
      {!collapsed('folders') && (
        <div className="side-group">
          {db.folders.length === 0 && (
            <button className="side-empty-btn" onClick={() => setEditing('new')}>
              <Icon name="FolderPlus" size={15} /> Criar uma pasta
            </button>
          )}
          {db.folders.map((f) => (
            <div
              key={f.id}
              draggable
              onDragStart={(e) => {
                setDragFolder(f.id);
                e.dataTransfer.setData('application/x-recorte-folder', f.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => setDragFolder(null)}
              onDragOver={(e) => {
                if (dragFolder && dragFolder !== f.id) e.preventDefault();
              }}
              onDrop={(e) => {
                const from = e.dataTransfer.getData('application/x-recorte-folder');
                if (!from || from === f.id) return;
                e.preventDefault();
                const order = db.folders.map((x) => x.id).filter((id) => id !== from);
                order.splice(order.indexOf(f.id), 0, from);
                reorderFolders(order);
              }}
            >
              <SideRow ctx={ctx}
                r={{ view: 'folder', id: f.id }}
                icon={<Icon name={f.icon} size={iconSize} />}
                color={f.color}
                label={f.name}
                count={counts['f:' + f.id] || 0}
                dropKey={'f:' + f.id}
                onDrop={(ids) => moveToFolder(ids, f.id)}
                menu={(e) => {
                  e.preventDefault();
                  openMenu(e.clientX, e.clientY, [
                    { label: 'Editar pasta', icon: 'Pencil', run: () => setEditing(f) },
                    { separator: true },
                    { label: 'Apagar pasta', icon: 'Trash2', danger: true, run: async () => (await confirmDialog({ title: `Apagar a pasta "${f.name}"?`, message: 'Os clipes continuam na biblioteca, só saem da pasta.', confirmLabel: 'Apagar pasta', danger: true })) && deleteFolder(f.id) },
                  ]);
                }}
              />
            </div>
          ))}
        </div>
      )}

      <GroupHeader label="Tags" open={!collapsed('tags')} onToggle={() => toggleGroup('tags')} />
      {!collapsed('tags') && (
        <div className="side-group">
          {db.tags.length === 0 && <p className="side-empty">Adicione tags pelos clipes.</p>}
          {db.tags.map((t) => (
            <SideRow ctx={ctx}
              key={t.id}
              r={{ view: 'tag', id: t.id }}
              icon={<Icon name="Hash" size={iconSize} />}
              color={t.color}
              label={t.name}
              count={counts['t:' + t.id] || 0}
              dropKey={'t:' + t.id}
              onDrop={(ids) => addTag(ids, t.id)}
              menu={(e) => {
                e.preventDefault();
                openMenu(e.clientX, e.clientY, tagMenu(t))}
              }
            >
              {t.pinned && <Icon name="Pin" size={12} className="side-pin" />}
            </SideRow>
          ))}
        </div>
      )}

      <div className="side-footer">
        <button className={`side-row ${route.view === 'stats' ? 'active' : ''}`} onClick={() => go({ view: 'stats' })}>
          <span className="side-icon" style={s.colorfulIcons ? { color: '#f59f00' } : undefined}>
            <Icon name="Trophy" size={iconSize} />
          </span>
          <span className="side-label">Estatísticas e níveis</span>
        </button>
        <button className="sync-pill" onClick={() => forceSync()} title={db.sync.mode === 'cloud' ? `Sincronizado como ${db.sync.email}` : 'Só neste aparelho'}>
          <Icon name={db.sync.mode === 'cloud' ? (db.sync.error ? 'CloudAlert' : 'Cloud') : 'HardDrive'} size={14} />
          <span>{db.sync.mode === 'cloud' ? (db.sync.error ? 'Erro de sincronização' : db.sync.pending ? `${db.sync.pending} pendentes` : 'Sincronizado') : 'Só neste aparelho'}</span>
        </button>
      </div>

      {editing && <FolderEditor folder={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </nav>
  );
}

type RowCtx = {
  route: Route;
  dropTarget: string | null;
  colorful: boolean;
  showCounts: boolean;
  go: (r: Route) => void;
  dropProps: (key: string, apply: (ids: string[]) => void) => Record<string, unknown>;
};

function SideRow({ ctx, r, icon, color, label, count, dropKey, onDrop, menu, children }: {
  ctx: RowCtx; r: Route; icon: React.ReactNode; color?: string; label: string; count?: number; dropKey?: string; onDrop?: (ids: string[]) => void; menu?: (e: React.MouseEvent) => void; children?: React.ReactNode;
}) {
  const active = sameRoute(r, ctx.route);
  return (
    <button
      className={`side-row ${active ? 'active' : ''} ${dropKey && ctx.dropTarget === dropKey ? 'drop' : ''}`}
      onClick={() => ctx.go(r)}
      onContextMenu={menu}
      aria-current={active ? 'page' : undefined}
      aria-label={`${label}${count != null ? `, ${count} clipes` : ''}`}
      {...(dropKey && onDrop ? ctx.dropProps(dropKey, onDrop) : {})}
    >
      <span className="side-icon" style={ctx.colorful && color ? { color } : undefined}>
        {icon}
      </span>
      <span className="side-label">{label}</span>
      {children}
      {ctx.showCounts && count != null && count > 0 && <span className="side-count">{count}</span>}
    </button>
  );
}

const TAG_SWATCHES: [string, string][] = [
  ['Vermelho', '#e03131'], ['Laranja', '#f08c00'], ['Amarelo', '#e8b200'], ['Verde', '#2f9e44'], ['Petróleo', '#0c8599'],
  ['Azul', '#1971c2'], ['Roxo', '#7048e8'], ['Rosa', '#e64980'], ['Cinza', '#868e96'],
];

function tagMenu(t: Tag): MenuItem[] {
  return [
    { label: t.pinned ? 'Desafixar tag' : 'Fixar tag (não some quando vazia)', icon: t.pinned ? 'PinOff' : 'Pin', run: () => saveTag({ ...t, pinned: !t.pinned }) },
    {
      label: 'Renomear',
      icon: 'Pencil',
      run: async () => {
        const n = await promptDialog({ title: 'Renomear tag', confirmLabel: 'Renomear', input: { initial: t.name } });
        if (n) saveTag({ ...t, name: n });
      },
    },
    {
      label: 'Cor',
      icon: 'Palette',
      submenu: TAG_SWATCHES.map(([name, c]) => ({
        label: c === t.color ? `${name} (atual)` : name,
        icon: 'Circle',
        color: c,
        run: () => saveTag({ ...t, color: c }),
      })),
    },
    { separator: true },
    { label: 'Apagar tag', icon: 'Trash2', danger: true, run: () => deleteTag(t.id) },
  ];
}

function GroupHeader({ label, open, onToggle, onAdd, addLabel }: { label: string; open: boolean; onToggle: () => void; onAdd?: () => void; addLabel?: string }) {
  return (
    <div className="side-head">
      <button onClick={onToggle} aria-expanded={open}>
        <Icon name="ChevronRight" size={13} className={open ? 'rot90' : ''} />
        {label}
      </button>
      {onAdd && (
        <button className="icon-btn sm" onClick={onAdd} aria-label={addLabel} title={addLabel}>
          <Icon name="Plus" size={15} />
        </button>
      )}
    </div>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="6" y="6" width="52" height="52" rx="14" fill="var(--side-ink)" />
      <path d="M20 18h17a9 9 0 0 1 0 18h-5l10 12" fill="none" stroke="var(--sidebar)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 18v30" stroke="var(--sidebar)" strokeWidth="6" strokeLinecap="round" strokeDasharray="5 6" />
    </svg>
  );
}

export { DRAG_MIME };
