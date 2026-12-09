import { memo, useEffect, useRef, useState } from 'react';
import type { Clip, Route } from '../lib/types';
import { useDb, getAttachmentUrl, togglePin, toggleFavorite, toggleLog, trashClips, forceSync, emptyTrash } from '../lib/db';
import { useSettings, setSettings, type SwipeAction, type ViewMode } from '../lib/settings';
import { hostOf } from '../lib/preview';
import { haptic } from '../lib/platform';
import { TYPE_BY_ID } from '../../shared/contentTypes.mjs';
import { Icon, TypeIcon, openMenu, Segmented, relativeTime, formatDate, confirmDialog, useTopInset } from './ui';
import { clipMenu, withUndo } from './clipActions';
import { DRAG_MIME } from './Sidebar';
import { RemoteImg } from './RemoteImg';

export function useAttachmentUrl(clip: Clip | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = !!clip?.attachment?.mime.startsWith('image/');
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (clip && clip.attachment) getAttachmentUrl(clip).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [clip?.id, clip?.attachment?.path, clip?.attachment?.size]);
  return { url, isImage };
}

export function Thumb({ clip, className = '' }: { clip: Clip; className?: string }) {
  const { url, isImage } = useAttachmentUrl(clip);
  const [failed, setFailed] = useState(false);
  const src = (isImage && url) || (!failed && (clip.image || clip.snapshot)) || null;
  const t = TYPE_BY_ID[clip.type] || TYPE_BY_ID.website;
  if (src)
    return (
      <div className={`thumb ${className}`} style={{ '--tc': t.color } as React.CSSProperties}>
        <RemoteImg src={src} loading="lazy" onFail={() => setFailed(true)} fallback={<Icon name={t.icon} size={28} className="thumb-wait" />} />
      </div>
    );
  return (
    <div className={`thumb thumb-empty ${className}`} style={{ '--tc': t.color } as React.CSSProperties}>
      {clip.url || clip.attachment ? <Icon name={t.icon} size={28} /> : <p className="thumb-note">{(clip.note || clip.description || clip.title).slice(0, 220)}</p>}
    </div>
  );
}

const SWIPE_META: Record<SwipeAction, { icon: string; color: string; run: (ids: string[]) => void; label: string }> = {
  pin: { icon: 'Pin', color: '#f76707', run: (ids) => withUndo(togglePin(ids)), label: 'Fixar' },
  favorite: { icon: 'Heart', color: '#e64980', run: (ids) => withUndo(toggleFavorite(ids)), label: 'Favoritar' },
  log: { icon: 'Stamp', color: '#2f9e44', run: (ids) => withUndo(toggleLog(ids)), label: 'Diário' },
  trash: { icon: 'Trash2', color: '#e03131', run: (ids) => withUndo(trashClips(ids)), label: 'Lixeira' },
};

type CardProps = {
  clip: Clip;
  mode: ViewMode;
  selected: boolean;
  focused: boolean;
  onSelect: (e: React.MouseEvent | React.KeyboardEvent | null) => void;
  onOpen: () => void;
  dragIds: () => string[];
  selectionMode: boolean;
};

const ClipCard = memo(function ClipCard({ clip, mode, selected, focused, onSelect, onOpen, dragIds, selectionMode }: CardProps) {
  const db = useDb();
  const s = useSettings();
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; t: number; locked: boolean | null } | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = TYPE_BY_ID[clip.type] || TYPE_BY_ID.website;
  const host = hostOf(clip.url);
  const tagList = clip.tagIds.map((id) => db.tagById.get(id)).filter(Boolean);
  const folder = clip.folderId ? db.folderById.get(clip.folderId) : null;

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    start.current = { x: e.clientX, y: e.clientY, t: Date.now(), locked: null };
    longPress.current = setTimeout(() => {
      haptic(15);
      onSelect(null);
      start.current = null;
    }, 500);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const st = start.current;
    if (!st) return;
    const mx = e.clientX - st.x;
    const my = e.clientY - st.y;
    if (Math.abs(mx) > 8 || Math.abs(my) > 8) longPress.current && clearTimeout(longPress.current);
    if (st.locked === null && (Math.abs(mx) > 10 || Math.abs(my) > 10)) st.locked = Math.abs(mx) > Math.abs(my);
    if (st.locked && mode !== 'grid') setDx(Math.max(-260, Math.min(260, mx)));
  };
  const onPointerUp = () => {
    longPress.current && clearTimeout(longPress.current);
    const width = ref.current?.offsetWidth || 300;
    if (Math.abs(dx) > width * 0.55) {
      const action = dx > 0 ? s.fullSwipeRight : s.fullSwipeLeft;
      if (s.haptics) haptic(12);
      SWIPE_META[action].run([clip.id]);
      setDx(0);
    } else if (Math.abs(dx) > 70) setDx(dx > 0 ? 140 : -140);
    else setDx(0);
    start.current = null;
  };

  const leftActions: SwipeAction[] = s.fullSwipeRight === 'pin' ? ['pin', 'favorite'] : [s.fullSwipeRight, s.fullSwipeRight === 'favorite' ? 'pin' : 'favorite'];
  const rightActions: SwipeAction[] = [s.fullSwipeLeft === 'trash' ? 'log' : 'trash', s.fullSwipeLeft];

  const label = `${clip.title}. ${t.label}${host ? ` de ${host}` : ''}${clip.pinned ? ', fixado' : ''}${clip.favorite ? ', favorito' : ''}${clip.loggedAt ? ', no diário' : ''}`;

  return (
    <div className={`swipe-wrap mode-${mode}`}>
      {dx !== 0 && (
        <div className="swipe-actions" aria-hidden="true">
          <div className="swipe-left">
            {leftActions.map((a) => (
              <button key={a} style={{ background: SWIPE_META[a].color }} onClick={() => (SWIPE_META[a].run([clip.id]), setDx(0))}>
                <Icon name={SWIPE_META[a].icon} size={18} />
                <span>{SWIPE_META[a].label}</span>
              </button>
            ))}
          </div>
          <div className="swipe-right">
            {rightActions.map((a) => (
              <button key={a} style={{ background: SWIPE_META[a].color }} onClick={() => (SWIPE_META[a].run([clip.id]), setDx(0))}>
                <Icon name={SWIPE_META[a].icon} size={18} />
                <span>{SWIPE_META[a].label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        ref={ref}
        role="option"
        aria-selected={selected}
        aria-label={label}
        tabIndex={focused ? 0 : -1}
        className={`clip clip-${mode} ${selected ? 'selected' : ''} ${focused ? 'focused' : ''} ${clip.loggedAt ? 'logged' : ''} ${clip.trashedAt ? 'trashed' : ''}`}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        draggable
        onDragStart={(e) => {
          const ids = dragIds();
          e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids));
          if (clip.url) {
            e.dataTransfer.setData('text/uri-list', clip.url);
            e.dataTransfer.setData('text/plain', clip.url);
          } else e.dataTransfer.setData('text/plain', clip.note || clip.title);
          e.dataTransfer.effectAllowed = 'copyMove';
        }}
        onClick={(e) => {
          if (dx) return setDx(0);
          onSelect(e);
        }}
        onDoubleClick={onOpen}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!selected) onSelect(null);
          openMenu(e.clientX, e.clientY, clipMenu(dragIds(), { onOpen }));
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {selectionMode && (
          <span className={`check ${selected ? 'on' : ''}`} aria-hidden="true">
            {selected && <Icon name="Check" size={13} />}
          </span>
        )}
        {mode !== 'compact' && <Thumb clip={clip} />}
        {mode === 'compact' && (
          <span className="compact-icon">
            <TypeIcon type={clip.type} size={16} colorful={s.colorfulIcons} />
          </span>
        )}
        <div className="clip-body">
          <div className="clip-title">
            {clip.pinned && <Icon name="Pin" size={13} className="badge-pin" aria-label="Fixado" />}
            <span>{clip.title || 'Sem título'}</span>
          </div>
          {mode === 'list' && (clip.description || clip.note) && <p className="clip-desc">{clip.note || clip.description}</p>}
          <div className="clip-meta">
            {mode !== 'compact' && <TypeIcon type={clip.type} size={13} colorful={s.colorfulIcons} />}
            {clip.favicon && mode !== 'compact' && <img className="favicon" src={clip.favicon} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />}
            <span className="clip-host">{host || (clip.attachment ? clip.attachment.name : t.label)}</span>
            {folder && mode !== 'grid' && (
              <span className="chip-folder" style={{ color: folder.color }}>
                <Icon name={folder.icon} size={12} /> {folder.name}
              </span>
            )}
            <span className="clip-date">{relativeTime(clip.createdAt)}</span>
            {clip.favorite && <Icon name="Heart" size={13} className="badge-fav" aria-label="Favorito" />}
            {clip.broken && (
              <span title="Link quebrado" className="badge-broken">
                <Icon name="Unlink" size={13} />
              </span>
            )}
          </div>
          {tagList.length > 0 && mode !== 'compact' && (
            <div className="clip-tags">
              {tagList.slice(0, 4).map((tg) => (
                <span key={tg!.id} className="clip-tag" style={{ '--chip': tg!.color } as React.CSSProperties}>
                  #{tg!.name}
                </span>
              ))}
            </div>
          )}
        </div>
        {clip.loggedAt && s.whimsy && <Stamp date={clip.loggedAt} small={mode === 'compact'} />}
      </div>
    </div>
  );
});

export function Stamp({ date, small }: { date: string; small?: boolean }) {
  return (
    <span className={`stamp ${small ? 'small' : ''}`} aria-hidden="true">
      <span>VISTO</span>
      <b>{formatDate(date, { day: '2-digit', month: 'short' }).replace('.', '')}</b>
    </span>
  );
}

type Props = {
  title: string;
  icon: React.ReactNode;
  route: Route;
  clips: Clip[];
  selectedId: string | null;
  onSelectClip: (id: string | null) => void;
  onOpenClip: (c: Clip) => void;
  query: string;
  setQuery: (q: string) => void;
  searchRef: React.RefObject<HTMLInputElement>;
  multi: Set<string>;
  setMulti: (s: Set<string>) => void;
  onBack?: () => void;
  emptyHint: string;
};

export function ClipList({ title, icon, route, clips, selectedId, onSelectClip, onOpenClip, query, setQuery, searchRef, multi, setMulti, onBack, emptyHint }: Props) {
  const s = useSettings();
  const db = useDb();
  const [pull, setPull] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pullStart = useRef<number | null>(null);
  const anchor = useRef<string | null>(null);
  const selectionMode = multi.size > 0;
  const isTrash = route.view === 'section' && route.section === 'trash';

  const select = (c: Clip, e: React.MouseEvent | React.KeyboardEvent | null) => {
    if (e === null) {
      // toque longo / clique direito: entra no modo de seleção
      const next = new Set(multi);
      next.add(c.id);
      setMulti(next);
      return;
    }
    if (e.shiftKey && anchor.current) {
      const a = clips.findIndex((x) => x.id === anchor.current);
      const b = clips.findIndex((x) => x.id === c.id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setMulti(new Set(clips.slice(lo, hi + 1).map((x) => x.id)));
      return;
    }
    if (e.ctrlKey || e.metaKey || selectionMode) {
      const next = new Set(multi);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      if (selectedId && !selectionMode && selectedId !== c.id) next.add(selectedId);
      setMulti(next);
      anchor.current = c.id;
      return;
    }
    anchor.current = c.id;
    setMulti(new Set());
    onSelectClip(c.id);
  };

  const topRef = useTopInset<HTMLDivElement>();

  return (
    <section className="list-pane" aria-label={title}>
      <div className="list-top" ref={topRef}>
      <header className="list-head">
        {onBack && (
          <button className="icon-btn back" onClick={onBack} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <h1>
          <span className="list-head-icon">{icon}</span>
          {title}
          <small>{clips.length}</small>
        </h1>
        <div className="ml-auto list-tools">
          {isTrash && clips.length > 0 && (
            <button className="btn ghost sm danger" onClick={async () => (await confirmDialog({ title: 'Esvaziar a lixeira?', message: 'Os clipes da lixeira serão apagados e não dá para desfazer.', confirmLabel: 'Esvaziar', danger: true })) && emptyTrash()}>
              Esvaziar
            </button>
          )}
          <Segmented<ViewMode>
            label="Visualização"
            value={s.viewMode}
            onChange={(v) => setSettings({ viewMode: v })}
            options={[
              { value: 'grid', label: 'Grade', icon: 'LayoutGrid' },
              { value: 'list', label: 'Lista', icon: 'List' },
              { value: 'compact', label: 'Compacta', icon: 'AlignJustify' },
            ]}
          />
        </div>
      </header>
      <div className="search-box">
        <Icon name="Search" size={16} />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar  ·  type: tag: domain: in:"
          aria-label="Buscar clipes"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('');
              (e.target as HTMLInputElement).blur();
            }
            if (e.key === 'ArrowDown' && clips[0]) {
              e.preventDefault();
              onSelectClip(clips[0].id);
              (document.querySelector('.clip.focused') as HTMLElement | null)?.focus();
            }
          }}
        />
        {query && (
          <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Limpar busca">
            <Icon name="X" size={14} />
          </button>
        )}
      </div>
      {query && (
        <div className="token-hints">
          {['type:', 'tag:', 'domain:', 'in:favoritos', 'in:diario'].map((tk) => (
            <button key={tk} onClick={() => setQuery((query + ' ' + tk).trim())}>
              {tk}
            </button>
          ))}
        </div>
      )}
      {selectionMode && (
        <div className="bulk-bar" role="toolbar" aria-label="Ações em lote">
          <span>{multi.size} selecionados</span>
          <button className="icon-btn" onClick={() => setMulti(new Set(clips.map((c) => c.id)))} title="Selecionar todos" aria-label="Selecionar todos">
            <Icon name="CheckCheck" size={17} />
          </button>
          <button className="btn sm" onClick={(e) => openMenu(e.clientX, e.clientY, clipMenu([...multi]))}>
            Ações <Icon name="ChevronDown" size={14} />
          </button>
          <button className="icon-btn" onClick={() => setMulti(new Set())} aria-label="Cancelar seleção">
            <Icon name="X" size={17} />
          </button>
        </div>
      )}
      </div>
      <div
        ref={scroller}
        className={`list-scroll view-${s.viewMode}`}
        role="listbox"
        aria-multiselectable="true"
        aria-label={`${title}: ${clips.length} clipes`}
        onTouchStart={(e) => {
          if ((scroller.current?.scrollTop || 0) <= 0) pullStart.current = e.touches[0].clientY;
        }}
        onTouchMove={(e) => {
          if (pullStart.current == null) return;
          const d = e.touches[0].clientY - pullStart.current;
          setPull(d > 0 ? Math.min(90, d / 2) : 0);
        }}
        onTouchEnd={() => {
          if (pull > 60 && db.sync.mode === 'cloud') forceSync();
          pullStart.current = null;
          setPull(0);
        }}
      >
        {pull > 0 && (
          <div className="pull" style={{ height: pull }}>
            <Icon name="RefreshCw" size={18} style={{ transform: `rotate(${pull * 4}deg)` }} />
          </div>
        )}
        {clips.length === 0 && (
          <div className="empty">
            <Icon name={query ? 'SearchX' : 'Scissors'} size={36} />
            <p>{query ? 'Nada encontrado.' : emptyHint}</p>
          </div>
        )}
        {clips.map((c) => (
          <ClipCard
            key={c.id}
            clip={c}
            mode={s.viewMode}
            selected={multi.has(c.id) || (!selectionMode && c.id === selectedId)}
            focused={c.id === selectedId}
            selectionMode={selectionMode}
            onSelect={(e) => select(c, e)}
            onOpen={() => onOpenClip(c)}
            dragIds={() => (multi.has(c.id) ? [...multi] : [c.id])}
          />
        ))}
      </div>
    </section>
  );
}
