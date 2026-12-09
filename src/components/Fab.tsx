import { useEffect, useRef, useState } from 'react';
import { haptic, primeKeyboard } from '../lib/platform';
import { Icon } from './ui';

type Opt = { id: 'file' | 'link' | 'note'; label: string; hint: string; icon: string; color: string };

// De cima para baixo: a nota fica mais perto do polegar.
const OPTS: Opt[] = [
  { id: 'file', label: 'Foto ou arquivo', hint: 'Da galeria ou do aparelho', icon: 'ImagePlus', color: '#7048e8' },
  { id: 'link', label: 'Link', hint: 'Cole ou use o copiado', icon: 'Link', color: '#1c7ed6' },
  { id: 'note', label: 'Nota', hint: 'Só escrever', icon: 'StickyNote', color: '#f59f00' },
];

const HOLD_MS = 380;

/**
 * Botão +. Toque: novo clipe (ou nova nota no Bloco de notas).
 * Segurar, ou clique com o botão direito: abre as opções. Dá para segurar, arrastar até uma
 * opção e soltar, como no menu de toque firme do iPhone.
 */
export function Fab({
  position,
  color,
  defaultNote,
  onLink,
  onNote,
  onFile,
}: {
  position: 'right' | 'center' | 'left';
  color?: string;
  defaultNote?: boolean;
  onLink: () => void;
  onNote: () => void;
  onFile: (f: File) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<React.CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const hoverRef = useRef<number | null>(null);
  // o clique que o navegador dispara ao soltar o dedo depois de segurar não deve fechar o menu
  const ignoreClickUntil = useRef(0);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const bottom = innerHeight - r.top + 14;
    if (position === 'left') setAnchor({ left: r.left, bottom, transformOrigin: 'bottom left' });
    else if (position === 'center') setAnchor({ left: r.left + r.width / 2, bottom, transformOrigin: 'bottom center', translate: '-50% 0' });
    else setAnchor({ right: innerWidth - r.right, bottom, transformOrigin: 'bottom right' });
  };

  const show = () => {
    place();
    setOpen(true);
    setHover(null);
    hoverRef.current = null;
  };
  const hide = () => {
    setOpen(false);
    setHover(null);
    hoverRef.current = null;
  };

  const run = (id: Opt['id']) => {
    hide();
    if (id === 'note') {
      primeKeyboard();
      onNote();
    } else if (id === 'link') onLink();
    else fileRef.current?.click();
    haptic('light');
  };

  const cancelHold = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  // Enquanto o dedo continua na tela depois de segurar, a opção sob ele acende; soltar escolhe.
  useEffect(() => {
    if (!open) return;
    const pick = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-fab-opt]');
      const i = el ? Number(el.dataset.fabOpt) : null;
      if (i !== hoverRef.current) {
        hoverRef.current = i;
        setHover(i);
        if (i !== null) haptic('selection');
      }
    };
    const onMove = (e: PointerEvent) => held.current && pick(e.clientX, e.clientY);
    const onUp = () => {
      if (!held.current) return;
      held.current = false;
      ignoreClickUntil.current = Date.now() + 450;
      const i = hoverRef.current;
      if (i !== null) run(OPTS[i].id);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        hide();
        btn.current?.focus();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', hide);
    };
  }, [open]);

  useEffect(() => cancelHold, []);

  return (
    <>
      {open && <div className="fab-scrim" onClick={(e) => (e.preventDefault(), e.stopPropagation(), hide())} aria-hidden="true" />}
      {open && (
        <div className="fab-menu" role="menu" aria-label="Criar" style={anchor} data-side={position}>
          {OPTS.map((o, i) => (
            <button
              key={o.id}
              type="button"
              role="menuitem"
              data-fab-opt={i}
              className={`fab-opt ${hover === i ? 'hot' : ''}`}
              style={{ '--oc': o.color, '--i': OPTS.length - 1 - i } as React.CSSProperties}
              onClick={() => run(o.id)}
              autoFocus={i === OPTS.length - 1 && !held.current}
            >
              <span className="fab-opt-icon">
                <Icon name={o.icon} size={22} strokeWidth={2.1} />
              </span>
              <span className="fab-opt-text">
                <b>{o.label}</b>
                <small>{o.hint}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      <button
        ref={btn}
        className={`fab fab-${position} ${open ? 'open' : ''}`}
        style={color ? ({ '--fab': color } as React.CSSProperties) : undefined}
        aria-label={defaultNote ? 'Nova nota' : 'Novo clipe'}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${defaultNote ? 'Nova nota (Ctrl+Shift+N)' : 'Novo clipe (Ctrl+N)'} · segure para mais opções`}
        onPointerDown={(e) => {
          if (e.button !== 0 || open) return;
          held.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          cancelHold();
          timer.current = setTimeout(() => {
            timer.current = null;
            held.current = true;
            haptic('heavy');
            show();
          }, HOLD_MS);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s && timer.current && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancelHold();
        }}
        onPointerUp={cancelHold}
        onPointerLeave={() => !held.current && cancelHold()}
        onPointerCancel={cancelHold}
        onClick={() => {
          if (held.current || Date.now() < ignoreClickUntil.current) return; // o gesto de segurar já tratou
          if (open) return hide();
          if (defaultNote) {
            primeKeyboard();
            haptic('medium');
            onNote();
          } else {
            haptic('medium');
            onLink();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelHold();
          if (!open) {
            haptic('heavy');
            show();
          }
        }}
        onKeyDown={(e) => {
          if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && !open) {
            e.preventDefault();
            show();
          }
        }}
      >
        <Icon name="Plus" size={30} strokeWidth={2.4} />
      </button>
      <input
        ref={fileRef}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}
