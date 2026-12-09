import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDb, getOrCreateTag } from '../lib/db';
import { saveClip } from '../lib/capture';
import { haptic } from '../lib/platform';
import { selectClip } from '../lib/router';
import { Icon, openMenu, toast } from './ui';

type Draft = { title: string; body: string; folderId: string; tags: string[] };
const DRAFT_KEY = 'recorte:note-draft';
const EMPTY: Draft = { title: '', body: '', folderId: '', tags: [] };

function readDraft(): Draft {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') || {}) };
  } catch {
    return EMPTY;
  }
}
function writeDraft(d: Draft | null) {
  try {
    if (!d || (!d.title.trim() && !d.body.trim())) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* armazenamento indisponível */
  }
}

/** Primeira linha vira título quando o título fica vazio, como no app Notas. */
function splitTitle(title: string, body: string) {
  const t = title.trim();
  const b = body.replace(/\s+$/, '');
  if (t) return { title: t, note: b.trim() };
  const lines = b.trim().split('\n');
  const first = lines[0].trim();
  if (first.length <= 80) return { title: first, note: lines.slice(1).join('\n').trim() };
  return { title: `${first.slice(0, 77).trimEnd()}…`, note: b.trim() };
}

const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/**
 * Editor de nota limpo: título grande, texto corrido e só pasta e tags embaixo.
 * O rascunho fica guardado a cada tecla; fechar sem salvar não perde nada.
 */
export function NoteComposer({ onClose, folderId: initialFolder }: { onClose: () => void; folderId?: string | null }) {
  const db = useDb();
  const [d, setD] = useState<Draft>(() => {
    const saved = readDraft();
    return saved.title || saved.body ? saved : { ...EMPTY, folderId: initialFolder || '' };
  });
  const restored = useRef(!!(d.title || d.body));
  const [tagText, setTagText] = useState('');
  const [tagOpen, setTagOpen] = useState(d.tags.length > 0);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const canSave = !!(d.title.trim() || d.body.trim());
  const folder = d.folderId ? db.folderById.get(d.folderId) : null;
  const when = new Date().toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const patch = (p: Partial<Draft>) =>
    setD((cur) => {
      const next = { ...cur, ...p };
      writeDraft(next);
      return next;
    });

  // texto cresce com o conteúdo; a folha rola, não o campo
  useLayoutEffect(() => {
    for (const el of [titleRef.current, bodyRef.current]) {
      if (!el) continue;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [d.title, d.body]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
    if (restored.current) toast('Rascunho recuperado', { action: { label: 'Descartar', run: () => (writeDraft(null), setD({ ...EMPTY, folderId: initialFolder || '' })) } });
  }, []);

  // No celular a folha acompanha a área visível: a barra de pasta e tags fica logo acima do teclado.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = sheetRef.current;
    if (!vv || !el || !matchMedia('(max-width: 760px)').matches) return;
    const fit = () => {
      el.style.setProperty('--vvh', `${vv.height}px`);
      el.style.setProperty('--vvt', `${vv.offsetTop}px`);
      el.toggleAttribute('data-kb', vv.height < innerHeight - 120);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, []);

  const close = () => {
    if (closing) return;
    setClosing(true);
    if (canSave) toast('Rascunho guardado. Toque e segure o + para continuar.');
    setTimeout(onClose, 220);
  };

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const tagIds: string[] = [];
      for (const n of [...d.tags, ...(tagText.trim() ? [tagText.trim().replace(/^#/, '')] : [])]) {
        const t = await getOrCreateTag(n);
        if (t && !tagIds.includes(t.id)) tagIds.push(t.id);
      }
      const { title, note } = splitTitle(d.title, d.body);
      const clip = await saveClip({ title, note, type: 'note', folderId: d.folderId || null, tagIds, edited: d.title.trim() ? ['title'] : [] });
      writeDraft(null);
      haptic('success');
      toast('Nota salva', { action: { label: 'Ver', run: () => selectClip(clip.id) } });
      setClosing(true);
      setTimeout(onClose, 200);
    } catch (err) {
      toast((err as Error).message || 'Não consegui salvar a nota.', { tone: 'error' });
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.menu')) return; // Esc fecha o menu de pastas primeiro
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const addTag = () => {
    const t = tagText.trim().replace(/^#/, '');
    if (t) patch({ tags: [...new Set([...d.tags, t])] });
    setTagText('');
  };

  return (
    <div className={`note-backdrop ${closing ? 'out' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={sheetRef} className="note-sheet" role="dialog" aria-modal="true" aria-label="Nova nota">
        <header className="note-bar">
          <button type="button" className="note-cancel" onClick={close}>
            Cancelar
          </button>
          <span className="note-when">{when}</span>
          <button type="button" className="btn primary note-save" disabled={!canSave || saving} onClick={save}>
            {saving ? <Icon name="LoaderCircle" size={17} className="spin" /> : <Icon name="Check" size={17} strokeWidth={2.4} />} Salvar
          </button>
        </header>

        <div className="note-scroll" onMouseDown={(e) => e.target === e.currentTarget && bodyRef.current?.focus()}>
          <textarea
            ref={titleRef}
            className="note-title"
            rows={1}
            value={d.title}
            onChange={(e) => patch({ title: e.target.value.replace(/\n/g, ' ') })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                bodyRef.current?.focus();
              }
            }}
            placeholder="Título"
            aria-label="Título da nota"
            enterKeyHint="next"
          />
          <textarea
            ref={bodyRef}
            className="note-body"
            value={d.body}
            onChange={(e) => patch({ body: e.target.value })}
            placeholder="Comece a escrever…"
            aria-label="Texto da nota"
            rows={6}
          />
        </div>

        <footer className="note-tools">
          <button
            type="button"
            className="note-chip"
            style={folder ? ({ '--chip': folder.color } as React.CSSProperties) : undefined}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              openMenu(r.left, r.top - 8 - Math.min(320, 48 * (db.folders.length + 1)), [
                { label: 'Sem pasta', icon: 'Inbox', run: () => patch({ folderId: '' }) },
                ...(db.folders.length ? [{ separator: true as const }] : []),
                ...db.folders.map((f) => ({ label: f.name, icon: f.icon || 'Folder', color: f.color, run: () => patch({ folderId: f.id }) })),
              ]);
            }}
          >
            <Icon name={folder?.icon || 'Folder'} size={17} color={folder?.color} />
            <span>{folder?.name || 'Pasta'}</span>
          </button>

          {d.tags.map((t) => (
            <button type="button" key={t} className="note-chip tag on" onClick={() => patch({ tags: d.tags.filter((x) => x !== t) })} aria-label={`Remover a tag ${t}`}>
              #{t}
              <Icon name="X" size={13} />
            </button>
          ))}
          {tagOpen ? (
            <input
              className="note-tag-input"
              autoFocus={!d.tags.length}
              value={tagText}
              list="recorte-note-tags"
              onChange={(e) => setTagText(e.target.value)}
              onBlur={() => (addTag(), !d.tags.length && !tagText.trim() && setTagOpen(false))}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ',' || e.key === ' ') && tagText.trim()) {
                  e.preventDefault();
                  addTag();
                }
              }}
              placeholder="tag"
              aria-label="Nova tag"
              enterKeyHint="done"
            />
          ) : (
            <button type="button" className="note-chip" onClick={() => setTagOpen(true)}>
              <Icon name="Hash" size={17} />
              <span>Tag</span>
            </button>
          )}
          <datalist id="recorte-note-tags">
            {db.tags.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>

          <span className="note-count" aria-live="polite">
            {words(d.title + ' ' + d.body)} {words(d.title + ' ' + d.body) === 1 ? 'palavra' : 'palavras'}
          </span>
        </footer>
      </div>
    </div>
  );
}
