import { useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Route } from './lib/types';
import { useDb, findDuplicate, togglePin, toggleFavorite, toggleLog, trashClips, undo, markOpened } from './lib/db';
import { useLocation, navigate, selectClip } from './lib/router';
import { useSettings, setSettings } from './lib/settings';
import { applyTheme } from './lib/themes';
import { filterForRoute, matchQuery, parseQuery, pinnedFirst } from './lib/search';
import { handleDataTransfer, repairWeakPreviews, saveFile, saveFromText } from './lib/capture';
import { recordClipboardText } from './lib/clipboardHistory';
import { extractUrl } from './lib/preview';
import { bridge, haptic, openUrl } from './lib/platform';
import { TYPE_BY_ID } from '../shared/contentTypes.mjs';
import { Sidebar, SECTION_META, DRAG_MIME } from './components/Sidebar';
import { ClipList } from './components/ClipList';
import { Detail } from './components/Detail';
import { NewClipSheet, ClipForm, type NewClipSeed } from './components/NewClip';
import { CalendarView } from './components/Calendar';
import { ClipboardHistoryView } from './components/ClipboardHistory';
import { StatsView } from './components/Stats';
import { SettingsView } from './components/Settings';
import { ContextMenuHost, DialogHost, Icon, Toasts, TypeIcon, toast, Modal } from './components/ui';
import { copyLink, withUndo } from './components/clipActions';
import { Fab } from './components/Fab';
import { NoteComposer } from './components/NoteComposer';
import { startBlueskyAutoSync } from './lib/bluesky';

function useIsMobile() {
  const [m, setM] = useState(() => matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const mq = matchMedia('(max-width: 760px)');
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};

export function App() {
  const db = useDb();
  const s = useSettings();
  const loc = useLocation();
  const mobile = useIsMobile();
  const [query, setQuery] = useState(loc.query);
  const [sheet, setSheet] = useState<NewClipSeed | null>(null);
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const [mobilePane, setMobilePane] = useState<'sidebar' | 'list'>('list');
  const [dropping, setDropping] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const route = loc.route;

  // conserta, em segundo plano, clipes antigos que ficaram sem título ou imagem
  useEffect(() => {
    if (!db.ready) return;
    const t = setTimeout(() => void repairWeakPreviews(), 4000);
    return () => clearTimeout(t);
  }, [db.ready]);

  // salvos do Bluesky chegam sozinhos quando a conta está conectada (Ajustes › Bluesky)
  // Com conta na nuvem, espera a primeira sincronização: assim os posts que outro aparelho já
  // trouxe são reconhecidos e não viram clipes repetidos.
  const cloudReady = db.sync.mode !== 'cloud' || db.sync.hasPulled || !!db.sync.lastPull;
  const isQuickWindow = route.view === 'quick';
  useEffect(() => {
    if (!db.ready || !cloudReady || isQuickWindow) return;
    return startBlueskyAutoSync((n) => toast(`${n} ${n === 1 ? 'post salvo chegou' : 'posts salvos chegaram'} do Bluesky`));
  }, [db.ready, cloudReady, isQuickWindow]);

  // tema e tamanho do texto
  useEffect(() => {
    applyTheme(s.theme, s.appearance);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme(s.theme, s.appearance);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [s.theme, s.appearance]);
  useEffect(() => {
    document.documentElement.dataset.text = s.textSize;
  }, [s.textSize]);

  // links diretos: #/clip/<id>, #/new, #/search
  useEffect(() => {
    const raw = location.hash;
    if (/^#\/note(?:$|\?)/.test(raw)) {
      setNoteOpen(true);
      navigate({ view: 'section', section: 'notepad' });
    } else if (/^#\/new/.test(raw)) {
      setSheet(loc.newClip || {});
      navigate({ view: 'section', section: 'all' });
    } else if (/^#\/clip\//.test(raw) && loc.clipId) {
      navigate({ view: 'section', section: 'all' }, loc.clipId);
    } else if (/^#\/search/.test(raw)) {
      setQuery(loc.query);
      navigate({ view: 'section', section: 'all' });
      setTimeout(() => searchRef.current?.focus(), 50);
    }
  }, [loc]);

  // Compartilhado pelo celular (Web Share Target) ou aberto com ?url=
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const url = p.get('url') || undefined;
    const text = p.get('text') || undefined;
    const title = p.get('title') || undefined;
    if (url || text) {
      setSheet({ url: url || undefined, text, title });
      history.replaceState(null, '', location.pathname + location.hash);
    }
    const unsubNav = bridge?.onNavigate((hash) => {
      location.hash = hash;
    });
    const unsubQuick = bridge?.onQuickSave?.(async ({ text, image }) => {
      try {
        if (text) {
          const u = extractUrl(text);
          const dup = u ? findDuplicate(u) : null;
          if (dup) {
            bridge?.notify?.('Já estava no Recorte', dup.title);
            toast(`Já estava no Recorte: ${dup.title}`, { action: { label: 'Ver', run: () => selectClip(dup.id) } });
            return;
          }
          const c = await saveFromText(text);
          bridge?.notify?.('Salvo no Recorte', c.title);
          toast(`Salvo: ${c.title}`, { action: { label: 'Ver', run: () => selectClip(c.id) } });
        } else if (image) {
          const blob = await (await fetch(image)).blob();
          const f = new File([blob], `Captura ${new Date().toLocaleString('pt-BR').replace(/[/:]/g, '-')}.png`, { type: blob.type || 'image/png' });
          const c = await saveFile(f, f.name);
          bridge?.notify?.('Imagem salva no Recorte', c.title);
          toast('Imagem salva no Recorte', { action: { label: 'Ver', run: () => selectClip(c.id) } });
        }
      } catch (err) {
        bridge?.notify?.('Erro ao salvar no Recorte', (err as Error).message || 'Tente de novo.');
      }
    });
    return () => {
      unsubNav?.();
      unsubQuick?.();
    };
  }, []);

  useEffect(() => setMulti(new Set()), [route]);

  const parsed = useMemo(() => parseQuery(query), [query]);
  const searching = query.trim().length > 0;
  const clips = useMemo(() => {
    let list = filterForRoute(db.clips, route, searching);
    if (searching) list = list.filter((c) => matchQuery(c, parsed, db.tagById, db.folderById));
    return pinnedFirst(list, route);
  }, [db.clips, db.tagById, db.folderById, route, parsed, searching]);

  const selected = loc.clipId ? db.clipById.get(loc.clipId) || null : null;

  // Clipe aberto foi para a lixeira (fora da própria Lixeira) ou apagado de vez: não deixa o painel
  // preso nele. No computador passa para o vizinho da lista; no celular fecha o painel.
  const lastIdx = useRef(-1);
  const selIdx = selected ? clips.findIndex((c) => c.id === selected.id) : -1;
  if (selIdx >= 0) lastIdx.current = selIdx;
  const inTrashView = route.view === 'section' && route.section === 'trash';
  // "Sumiu" só vale para um clipe que já esteve aberto (um link direto pode chegar antes da sincronização).
  const seenId = useRef<string | null>(null);
  if (selected) seenId.current = selected.id;
  const goneId = loc.clipId && (selected ? !!selected.trashedAt && !inTrashView : seenId.current === loc.clipId) ? loc.clipId : null;
  useEffect(() => {
    if (!goneId || !db.ready) return;
    const next = !mobile && lastIdx.current >= 0 ? clips[Math.min(lastIdx.current, clips.length - 1)] : null;
    selectClip(next && next.id !== goneId ? next.id : null);
  }, [goneId, db.ready]);

  // No celular o botão + se recolhe ao rolar para baixo e volta ao rolar para cima (como no X).
  useEffect(() => {
    const root = document.documentElement;
    if (!mobile) return;
    const last = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || !t.matches('.list-scroll, .cb-list, .page-scroll, .cal-grid')) return;
      const y = t.scrollTop;
      const prev = last.get(t) ?? y;
      if (Math.abs(y - prev) < 8) return;
      last.set(t, y);
      root.dataset.scrollDir = y > prev && y > 120 ? 'down' : 'up';
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      delete root.dataset.scrollDir;
    };
  }, [mobile]);
  useEffect(() => {
    delete document.documentElement.dataset.scrollDir;
  }, [loc.route, loc.clipId]);

  const title = useMemo(() => {
    if (searching) return { text: 'Busca', icon: <Icon name="Search" size={20} /> };
    switch (route.view) {
      case 'section':
        return { text: SECTION_META[route.section].label, icon: <Icon name={SECTION_META[route.section].icon} size={20} color={SECTION_META[route.section].color} /> };
      case 'folder': {
        const f = db.folderById.get(route.id);
        return { text: f?.name || 'Pasta', icon: <Icon name={f?.icon || 'Folder'} size={20} color={f?.color} /> };
      }
      case 'tag': {
        const t = db.tagById.get(route.id);
        return { text: `#${t?.name || 'tag'}`, icon: <Icon name="Hash" size={20} color={t?.color} /> };
      }
      case 'type':
        return { text: TYPE_BY_ID[route.id]?.plural || route.id, icon: <TypeIcon type={route.id} size={20} /> };
      case 'day':
        return { text: new Date(route.date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }), icon: <Icon name="CalendarDays" size={20} color="#e03131" /> };
      default:
        return { text: '', icon: null };
    }
  }, [route, db.folderById, db.tagById, searching]);

  const emptyHint =
    route.view === 'section'
      ? {
          all: 'Nada salvo ainda. Cole um link com Ctrl+V, arraste algo para cá ou toque em +.',
          clipboard: '',
          unsorted: 'Tudo organizado por aqui.',
          notepad: 'Notas sem link aparecem aqui.',
          pinned: 'Fixe clipes para eles ficarem no topo.',
          favorites: 'Seus favoritos aparecem aqui.',
          recents: 'Os clipes que você abrir aparecem aqui.',
          logbook: 'Marque como visto o que você já leu ou assistiu.',
          trash: 'A lixeira está vazia.',
          calendar: '',
        }[route.section]
      : 'Nenhum clipe aqui ainda.';

  const openClip = (c: Clip) => {
    markOpened(c.id);
    if (c.url) openUrl(c.url);
  };

  // atalhos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (document.querySelector('.modal, .note-sheet')) return; // já tem um editor aberto
        if (e.shiftKey) setNoteOpen(true);
        else setSheet({});
        return;
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickOpen(true);
        return;
      }
      if ((mod && e.key.toLowerCase() === 'f') || (!isTyping(e.target) && e.key === '/')) {
        e.preventDefault();
        if (mobile) setMobilePane('list');
        searchRef.current?.focus();
        return;
      }
      if (mod && e.key === ',') {
        e.preventDefault();
        navigate({ view: 'settings' });
        return;
      }
      if (mod && ['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        setSettings({ viewMode: (['grid', 'list', 'compact'] as const)[Number(e.key) - 1] });
        return;
      }
      if (isTyping(e.target) || document.querySelector('.modal, .quicklook, .menu, .note-sheet, .fab-menu')) return;
      // Atalhos de lista só valem quando a lista de clipes está na tela (não no Clipboard, Estatísticas ou Ajustes).
      const listHidden = (route.view === 'section' && (route.section === 'clipboard' || route.section === 'calendar') && !searching) || route.view === 'stats' || route.view === 'settings';
      if (listHidden) return;
      const ids = multi.size ? [...multi] : selected ? [selected.id] : [];
      const idx = selected ? clips.findIndex((c) => c.id === selected.id) : -1;
      const step = s.viewMode === 'grid' && !mobile ? gridColumns() : 1;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setMulti(new Set(clips.map((c) => c.id)));
      } else if (mod && e.key.toLowerCase() === 'c' && selected && !getSelection()?.toString()) {
        e.preventDefault();
        copyLink(selected);
      } else if (e.key === 'ArrowDown' || e.key === 'j' || (e.key === 'ArrowRight' && step > 1)) {
        e.preventDefault();
        const next = clips[Math.min(clips.length - 1, idx + (e.key === 'ArrowRight' ? 1 : step))];
        if (next) selectClip(next.id);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || (e.key === 'ArrowLeft' && step > 1)) {
        e.preventDefault();
        const prev = clips[Math.max(0, idx - (e.key === 'ArrowLeft' ? 1 : step))];
        if (prev) selectClip(prev.id);
      } else if (e.key === 'Enter' && selected) {
        openClip(selected);
      } else if (e.key === ' ' && selected) {
        e.preventDefault();
        (document.querySelector('.detail-pane .hero') as HTMLButtonElement | null)?.click();
      } else if (e.key === 'Escape') {
        if (multi.size) setMulti(new Set());
        else if (selected) selectClip(null);
        else if (query) setQuery('');
      } else if (ids.length && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        withUndo(trashClips(ids));
      } else if (ids.length && e.key.toLowerCase() === 'p') withUndo(togglePin(ids));
      else if (ids.length && e.key.toLowerCase() === 'f') withUndo(toggleFavorite(ids));
      else if (ids.length && e.key.toLowerCase() === 'l') withUndo(toggleLog(ids));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clips, selected, multi, query, mobile, s.viewMode, route, searching]);

  // colar e soltar em qualquer lugar
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.modal') || route.view === 'quick') return;
      const dt = e.clipboardData;
      if (!dt) return;
      if (dt.files.length) {
        e.preventDefault();
        for (const f of [...dt.files]) await saveFile(f, f.name || `Imagem colada ${new Date().toLocaleString('pt-BR')}.png`);
        toast('Colado como clipe');
        return;
      }
      const text = dt.getData('text/plain');
      if (text.trim()) {
        e.preventDefault();
        recordClipboardText(text);
        const c = await saveFromText(text);
        haptic('success');
        toast('Clipe salvo', { action: { label: 'Ver', run: () => selectClip(c.id) } });
      }
    };
    const external = (e: DragEvent) => !!e.dataTransfer && !e.dataTransfer.types.includes(DRAG_MIME) && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list') || e.dataTransfer.types.includes('text/plain'));
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!external(e)) return;
      depth++;
      setDropping(true);
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const onOver = (e: DragEvent) => {
      if (external(e) && !(e.target as HTMLElement)?.closest?.('.clip-form')) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (!external(e) || (e.target as HTMLElement)?.closest?.('.clip-form')) return;
      e.preventDefault();
      if (e.dataTransfer) await handleDataTransfer(e.dataTransfer);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [route]);

  if (route.view === 'quick') {
    return (
      <div className="quick-capture">
        <header>
          <Icon name="Scissors" size={16} /> Captura rápida
          <button className="icon-btn sm ml-auto" onClick={() => bridge?.openMain()} title="Abrir o Recorte" aria-label="Abrir o Recorte">
            <Icon name="AppWindow" size={15} />
          </button>
          <button className="icon-btn sm" onClick={() => bridge?.closeQuick()} aria-label="Fechar">
            <Icon name="X" size={15} />
          </button>
        </header>
        <QuickKey>
          <ClipForm seed={{}} compact onDone={() => setTimeout(() => bridge?.closeQuick(), 500)} onOpenExisting={(id) => bridge?.openMain(`#/clip/${id}`)} />
        </QuickKey>
        <Toasts />
        <ContextMenuHost />
        <DialogHost />
      </div>
    );
  }

  if (!db.ready) return <div className="boot" aria-busy="true" />;

  const content = (() => {
    if (route.view === 'stats') return <StatsView onBack={mobile ? () => setMobilePane('sidebar') : undefined} />;
    if (route.view === 'settings') return <SettingsView onBack={mobile ? () => setMobilePane('sidebar') : undefined} />;
    if (route.view === 'section' && route.section === 'clipboard' && !searching) {
      return (
        <ClipboardHistoryView
          onBack={mobile ? () => setMobilePane('sidebar') : undefined}
          onOpenClip={(id) => {
            if (mobile) setMobilePane('list');
            navigate({ view: 'section', section: 'all' }, id);
          }}
        />
      );
    }
    if (route.view === 'section' && route.section === 'calendar' && !searching) return <CalendarView onBack={mobile ? () => setMobilePane('sidebar') : undefined} />;
    const list = (
      <ClipList
        title={title.text}
        icon={title.icon}
        route={route}
        clips={clips}
        selectedId={selected?.id || null}
        onSelectClip={(id) => selectClip(id)}
        onOpenClip={openClip}
        query={query}
        setQuery={setQuery}
        searchRef={searchRef}
        multi={multi}
        setMulti={setMulti}
        onBack={mobile ? () => (route.view === 'day' ? navigate({ view: 'section', section: 'calendar' }) : setMobilePane('sidebar')) : route.view === 'day' ? () => navigate({ view: 'section', section: 'calendar' }) : undefined}
        emptyHint={emptyHint}
      />
    );
    if (mobile) return selected ? <Detail clip={selected} onBack={() => selectClip(null)} /> : list;
    return (
      <div className={`work ${selected ? 'with-detail' : ''}`}>
        {list}
        {selected ? (
          <Detail key={selected.id} clip={selected} onClose={() => selectClip(null)} />
        ) : (
          <div className="detail-empty" aria-hidden="true">
            <Icon name="Scissors" size={42} />
            <p>Selecione um clipe</p>
            <small>Ctrl+V cola um link, imagem ou arquivo · arraste qualquer coisa para cá</small>
          </div>
        )}
      </div>
    );
  })();

  const showSidebar = !mobile || mobilePane === 'sidebar';
  // no celular, um clipe aberto por link direto aparece mesmo se a barra lateral estava visível
  const showContent = !mobile || mobilePane === 'list' || !!selected;
  const showSidebarFinal = showSidebar && !(mobile && selected);

  return (
    <div className={`app ${mobile ? 'is-mobile' : ''}`}>
      {showSidebarFinal && <Sidebar route={route} onNavigate={() => mobile && setMobilePane('list')} />}
      {showContent && <main className="main">{content}</main>}
      {!(mobile && selected) && route.view !== 'settings' && (
        <Fab
          position={s.fabPosition}
          color={s.fabColor || undefined}
          defaultNote={route.view === 'section' && route.section === 'notepad' && !searching}
          onLink={() => setSheet({})}
          onNote={() => setNoteOpen(true)}
          onFile={(f) => setSheet({ file: f })}
        />
      )}
      {noteOpen && <NoteComposer folderId={route.view === 'folder' ? route.id : null} onClose={() => setNoteOpen(false)} />}
      {sheet && <NewClipSheet seed={sheet} onClose={() => setSheet(null)} onOpenExisting={(id) => selectClip(id)} />}
      {quickOpen && <QuickOpen onClose={() => setQuickOpen(false)} onPick={(c) => (setQuickOpen(false), mobile && setMobilePane('list'), navigate(c.trashedAt ? { view: 'section', section: 'trash' } : c.loggedAt ? { view: 'section', section: 'logbook' } : { view: 'section', section: 'all' }, c.id))} />}
      {dropping && (
        <div className="drop-overlay" aria-hidden="true">
          <Icon name="ArrowDownToLine" size={40} />
          <p>Solte para salvar</p>
        </div>
      )}
      <Toasts />
      <ContextMenuHost />
      <DialogHost />
    </div>
  );
}

function gridColumns() {
  const grid = document.querySelector('.list-scroll.view-grid');
  if (!grid) return 1;
  return getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1;
}

function QuickKey({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && bridge?.closeQuick();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return <>{children}</>;
}

function QuickOpen({ onClose, onPick }: { onClose: () => void; onPick: (c: Clip) => void }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const results = useMemo(() => {
    const p = parseQuery(q);
    return db.clips.filter((c) => matchQuery(c, p, db.tagById, db.folderById)).slice(0, 12);
  }, [q, db.clips]);
  return (
    <Modal title="Abrir rápido" onClose={onClose} className="quick-open">
      <input
        className="qo-input"
        value={q}
        autoFocus
        placeholder="Digite para buscar clipes…"
        onChange={(e) => (setQ(e.target.value), setI(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setI(Math.min(results.length - 1, i + 1)));
          if (e.key === 'ArrowUp') (e.preventDefault(), setI(Math.max(0, i - 1)));
          if (e.key === 'Enter' && results[i]) onPick(results[i]);
        }}
        aria-label="Buscar"
      />
      <ul className="qo-list" role="listbox">
        {results.map((c, n) => (
          <li key={c.id} role="option" aria-selected={n === i} className={n === i ? 'on' : ''} onMouseEnter={() => setI(n)} onClick={() => onPick(c)}>
            <TypeIcon type={c.type} size={15} />
            <span>{c.title}</span>
            <small>{c.site}</small>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export type { Route };
