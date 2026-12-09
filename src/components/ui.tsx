import * as Lucide from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { TYPE_BY_ID } from '../../shared/contentTypes.mjs';
import { haptic } from '../lib/platform';

export function Icon({ name, ...props }: { name: string } & LucideProps) {
  const lib = Lucide as unknown as Record<string, React.ComponentType<LucideProps>>;
  const C = lib[name] || lib.Circle;
  return <C aria-hidden="true" strokeWidth={1.9} {...props} />;
}

export function TypeIcon({ type, size = 16, colorful = true }: { type: string; size?: number; colorful?: boolean }) {
  const t = TYPE_BY_ID[type] || TYPE_BY_ID.website;
  return <Icon name={t.icon} size={size} color={colorful ? t.color : 'currentColor'} />;
}

// ---------- toasts ----------

type Toast = { id: number; text: string; action?: { label: string; run: () => void }; tone?: 'info' | 'error' | 'level' };
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let seq = 0;

export function toast(text: string, opts: Omit<Toast, 'id' | 'text'> = {}) {
  const id = ++seq;
  toasts = [...toasts.slice(-2), { id, text, ...opts }];
  toastListeners.forEach((l) => l());
  setTimeout(() => dismiss(id), opts.action ? 6000 : 3200);
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  toastListeners.forEach((l) => l());
}

export function Toasts() {
  const list = useSyncExternalStore(
    (cb) => {
      toastListeners.add(cb);
      return () => toastListeners.delete(cb);
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone || 'info'}`}>
          {t.tone === 'level' && <Icon name="Trophy" size={16} />}
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- menu de contexto ----------

export type MenuItem =
  | { label: string; icon?: string; color?: string; run: () => void; danger?: boolean; shortcut?: string; disabled?: boolean }
  | { separator: true }
  | { label: string; icon?: string; color?: string; submenu: MenuItem[] };

type MenuState = { x: number; y: number; items: MenuItem[] } | null;
let menuState: MenuState = null;
const menuListeners = new Set<() => void>();

export function openMenu(x: number, y: number, items: MenuItem[]) {
  menuState = { x, y, items };
  menuListeners.forEach((l) => l());
}
export function closeMenu() {
  menuState = null;
  menuListeners.forEach((l) => l());
}

export function ContextMenuHost() {
  const state = useSyncExternalStore(
    (cb) => {
      menuListeners.add(cb);
      return () => menuListeners.delete(cb);
    },
    () => menuState,
  );
  if (!state) return null;
  return (
    <div className="menu-backdrop" onMouseDown={closeMenu} onContextMenu={(e) => (e.preventDefault(), closeMenu())}>
      <MenuPanel x={state.x} y={state.y} items={state.items} focusFirst />
    </div>
  );
}

function MenuPanel({ x, y, items, focusFirst, onLeave }: { x: number; y: number; items: MenuItem[]; focusFirst?: boolean; onLeave?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [sub, setSub] = useState<{ i: number; x: number; y: number; focus: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // submenu sem espaço à direita abre para a esquerda
    const left = x + r.width > innerWidth - 8 && onLeave ? x - r.width - 220 : x;
    setPos({ x: Math.max(8, Math.min(left, innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    if (focusFirst) el.querySelector<HTMLButtonElement>('.menu-item:not(:disabled)')?.focus();
  }, [x, y]);
  const openSub = (i: number, btn: HTMLElement, focus: boolean) => {
    const r = btn.getBoundingClientRect();
    setSub({ i, x: r.right - 4, y: r.top - 5, focus });
  };
  return (
    <>
      <div
        ref={ref}
        className="menu"
        role="menu"
        style={{ left: pos.x, top: pos.y }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>(':scope > .menu-item:not(:disabled)') || [])];
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          if (e.key === 'ArrowDown') btns[(i + 1) % btns.length]?.focus();
          else if (e.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length]?.focus();
          else if (e.key === 'ArrowLeft' && onLeave) onLeave();
          else if (e.key === 'Escape') closeMenu();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {items.map((it, i) => {
          if ('separator' in it) return <div key={i} className="menu-sep" role="separator" />;
          if ('submenu' in it)
            return (
              <button
                key={i}
                role="menuitem"
                className={`menu-item ${sub?.i === i ? 'open' : ''}`}
                aria-haspopup="menu"
                aria-expanded={sub?.i === i}
                onMouseEnter={(e) => openSub(i, e.currentTarget, false)}
                onClick={(e) => (sub?.i === i ? setSub(null) : openSub(i, e.currentTarget, true))}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    openSub(i, e.currentTarget, true);
                  }
                }}
              >
                {it.icon && <Icon name={it.icon} size={15} color={it.color} />}
                <span>{it.label}</span>
                <Icon name="ChevronRight" size={14} className="menu-chev" />
              </button>
            );
          return (
            <button
              key={i}
              role="menuitem"
              className={`menu-item ${it.danger ? 'danger' : ''}`}
              disabled={it.disabled}
              onMouseEnter={() => setSub(null)}
              onClick={() => {
                closeMenu();
                it.run();
              }}
            >
              {it.icon && <Icon name={it.icon} size={15} color={it.color} />}
              <span>{it.label}</span>
              {it.shortcut && <kbd>{it.shortcut}</kbd>}
            </button>
          );
        })}
      </div>
      {sub && 'submenu' in items[sub.i] && (
        <MenuPanel
          key={sub.i}
          x={sub.x}
          y={sub.y}
          items={(items[sub.i] as { submenu: MenuItem[] }).submenu}
          focusFirst={sub.focus}
          onLeave={() => {
            const i = sub.i;
            setSub(null);
            ref.current?.querySelectorAll<HTMLButtonElement>(':scope > .menu-item')[items.slice(0, i).filter((x) => !('separator' in x)).length]?.focus();
          }}
        />
      )}
    </>
  );
}

// ---------- diálogo (substitui prompt/confirm, que não funcionam bem no app de Windows) ----------

type AskOptions = { title: string; message?: string; confirmLabel?: string; danger?: boolean; input?: { initial?: string; placeholder?: string } };
type AskState = (AskOptions & { resolve: (v: string | boolean | null) => void }) | null;
let askState: AskState = null;
const askListeners = new Set<() => void>();
const setAsk = (s: AskState) => {
  askState = s;
  askListeners.forEach((l) => l());
};

/** Pergunta sim/não. */
export function confirmDialog(opts: Omit<AskOptions, 'input'>): Promise<boolean> {
  return new Promise((resolve) => setAsk({ ...opts, resolve: (v) => resolve(v === true) }));
}

/** Pede um texto. Retorna null se cancelar. */
export function promptDialog(opts: AskOptions & { input: { initial?: string; placeholder?: string } }): Promise<string | null> {
  return new Promise((resolve) => setAsk({ ...opts, resolve: (v) => resolve(typeof v === 'string' ? v : null) }));
}

export function DialogHost() {
  const st = useSyncExternalStore(
    (cb) => {
      askListeners.add(cb);
      return () => askListeners.delete(cb);
    },
    () => askState,
  );
  const [text, setText] = useState('');
  useEffect(() => setText(st?.input?.initial || ''), [st]);
  if (!st) return null;
  const done = (v: string | boolean | null) => {
    setAsk(null);
    st.resolve(v);
  };
  return (
    <Modal title={st.title} onClose={() => done(null)} className="dialog">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (st.input) text.trim() && done(text.trim());
          else done(true);
        }}
      >
        {st.message && <p className="dialog-msg">{st.message}</p>}
        {st.input && <input value={text} onChange={(e) => setText(e.target.value)} placeholder={st.input.placeholder} aria-label={st.title} />}
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={() => done(null)}>
            Cancelar
          </button>
          <button className={`btn primary ${st.danger ? 'danger' : ''}`} disabled={!!st.input && !text.trim()}>
            {st.confirmLabel || 'OK'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- modal ----------

export function Modal({ title, onClose, children, wide, className = '', actions }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('.modal-body input, .modal-body textarea, .modal-body select, .modal-body .btn.primary, .modal-body button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`modal ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          {actions && <div className="modal-actions">{actions}</div>}
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <Icon name="X" size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="toggle-row">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => value !== o.value && (haptic('selection'), onChange(o.value))} title={o.label}>
          {o.icon && <Icon name={o.icon} size={15} />}
          {(!o.icon || options.length <= 4) && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Mede a barra de vidro do topo e publica a altura em --top-h no elemento pai,
 * para a lista rolar por baixo do vidro sem esconder o primeiro item.
 */
export function useTopInset<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const set = () => host.style.setProperty('--top-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}

export function formatBytes(n: number) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0).replace('.', ',')} ${u[i]}`;
}

export function formatDate(iso: string | null, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', opts);
}

export function relativeTime(iso: string | null) {
  if (!iso) return '';
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `há ${Math.floor(diff / 86400)} d`;
  return formatDate(iso, { day: '2-digit', month: 'short' });
}
