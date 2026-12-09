import { useEffect, useRef, useState } from 'react';
import type { Preview } from '../lib/types';
import { useDb, findDuplicate, getOrCreateTag } from '../lib/db';
import { extractUrl, loadPreview, hostOf } from '../lib/preview';
import { saveClip, saveFile, describeFile } from '../lib/capture';
import { bridge, haptic } from '../lib/platform';
import { useSettings } from '../lib/settings';
import { CONTENT_TYPES, TYPE_BY_ID, inferTypeFromUrl, typeFromMime } from '../../shared/contentTypes.mjs';
import { RemoteImg } from './RemoteImg';
import { isShortener } from '../../shared/links.mjs';
import { Icon, Modal, TypeIcon, toast, openMenu } from './ui';

export type NewClipSeed = { url?: string; text?: string; title?: string; file?: File | null };

async function readClipboardUrl(): Promise<string | null> {
  try {
    if (bridge) {
      const c = await bridge.readClipboard();
      return extractUrl(c.text || '');
    }
    const text = await navigator.clipboard.readText();
    return extractUrl(text);
  } catch {
    return null;
  }
}

export type ClipFormState = { canSave: boolean; saving: boolean };

export function ClipForm({
  seed,
  onDone,
  onOpenExisting,
  compact,
  id,
  onState,
}: {
  seed: NewClipSeed;
  onDone: () => void;
  onOpenExisting?: (id: string) => void;
  compact?: boolean;
  id?: string;
  onState?: (s: ClipFormState) => void;
}) {
  const db = useDb();
  const s = useSettings();
  const [input, setInput] = useState(seed.url || seed.text || '');
  const [title, setTitle] = useState(seed.title || '');
  const [note, setNote] = useState(seed.url && seed.text && seed.text !== seed.url ? seed.text : '');
  const [tagText, setTagText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [folderId, setFolderId] = useState<string>('');
  const [type, setType] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [file, setFile] = useState<File | null>(seed.file || null);
  const [saving, setSaving] = useState(false);
  const [fromClipboard, setFromClipboard] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const url = extractUrl(input);
  const dup = url ? findDuplicate(url) || (preview?.finalUrl && isShortener(url) ? findDuplicate(preview.finalUrl) : null) : null;

  useEffect(() => {
    if (seed.url || seed.text || seed.file) return;
    readClipboardUrl().then((u) => {
      if (u && !findDuplicate(u)) {
        setInput((cur) => cur || u);
        setFromClipboard(true);
      }
    });
  }, []);

  useEffect(() => {
    setPreview(null);
    if (!url) return;
    setLoading(true);
    let alive = true;
    const timer = setTimeout(() => {
      loadPreview(url)
        .then((p) => alive && setPreview(p))
        .catch(() => alive && setPreview(null))
        .finally(() => alive && setLoading(false));
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url]);

  const inferred = file ? typeFromMime(file.type, file.name) : url ? preview?.type || inferTypeFromUrl(url) : /^["“«].+["”»]$/s.test(input.trim()) ? 'quote' : 'note';
  const effType = type || inferred;
  const tInfo = TYPE_BY_ID[effType] || TYPE_BY_ID.website;
  const canSave = !!(url || input.trim() || file || title.trim());
  useEffect(() => onState?.({ canSave, saving }), [canSave, saving]);

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const tagIds: string[] = [];
      for (const n of [...tags, ...(tagText.trim() ? [tagText] : [])]) {
        const t = await getOrCreateTag(n);
        if (t) tagIds.push(t.id);
      }
      const base = { folderId: folderId || null, tagIds, ...(type ? { type, typeLocked: true } : {}) };
      if (file && !url) {
        await saveFile(file, file.name, { ...base, ...(title ? { title } : {}), note: input.trim() ? input : note });
      } else if (url) {
        const extra = input.replace(url, '').trim();
        const clip = await saveClip({ url, title, note: [note, extra].filter(Boolean).join('\n'), ...base, edited: title ? ['title'] : [] }, { preview });
        if (file) {
          const { putAttachmentBlob, updateClip } = await import('../lib/db');
          await putAttachmentBlob(clip.id, file);
          await updateClip(clip.id, { attachment: await describeFile(file, file.name) });
        }
      } else {
        await saveClip({ note: input, title, ...base, type: effType });
      }
      if (s.haptics) haptic(10);
      toast('Clipe salvo');
      onDone();
    } finally {
      setSaving(false);
    }
  };

  const img = preview?.image || preview?.snapshot;

  return (
    <form
      id={id}
      className={`clip-form ${compact ? 'compact' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        }
      }}
      onPaste={(e) => {
        const f = e.clipboardData.files[0];
        if (f) {
          e.preventDefault();
          setFile(f);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0];
        if (f) {
          e.preventDefault();
          setFile(f);
        }
      }}
    >
      <div className={`cf-input ${fromClipboard ? 'has-hint' : ''}`}>
        <textarea
          autoFocus
          value={input}
          spellCheck={!url}
          rows={compact ? 2 : 3}
          onChange={(e) => {
            setInput(e.target.value);
            setFromClipboard(false);
          }}
          placeholder="Cole um link ou escreva uma nota…"
          aria-label="Link ou nota"
        />
        {fromClipboard && (
          <span className="cf-hint">
            <Icon name="ClipboardCheck" size={13} /> Link da área de transferência
          </span>
        )}
      </div>

      {dup && (
        <div className="cf-dup" role="alert">
          <Icon name="CopyCheck" size={16} />
          <span>Esse link já está na biblioteca.</span>
          {onOpenExisting && (
            <button type="button" className="btn sm" onClick={() => onOpenExisting(dup.id)}>
              Ver clipe
            </button>
          )}
        </div>
      )}

      {(url || file) && (
        <div className="cf-preview" aria-live="polite">
          <div className="cf-thumb" style={{ '--tc': tInfo.color } as React.CSSProperties}>
            {file && file.type.startsWith('image/') ? (
              <FileThumb file={file} />
            ) : img ? (
              <RemoteImg src={img} fallback={<Icon name={tInfo.icon} size={26} />} />
            ) : (
              <Icon name={loading ? 'LoaderCircle' : tInfo.icon} size={26} className={loading ? 'spin' : ''} />
            )}
          </div>
          <div className="cf-preview-body">
            <b>{title || preview?.title || file?.name || (loading ? 'Buscando prévia…' : hostOf(url))}</b>
            <small>{preview?.description || (url ? hostOf(url) : file ? `${Math.round(file.size / 1024)} KB` : '')}</small>
          </div>
        </div>
      )}

      <div className="cf-grid">
        <label>
          <span>Título</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={preview?.title || 'Automático'} />
        </label>
        <label>
          <span>Tipo</span>
          <button
            type="button"
            className="select-like"
            onClick={(e) =>
              openMenu(e.clientX, e.clientY, [
                { label: `Automático (${TYPE_BY_ID[inferred]?.label})`, icon: 'Wand2', run: () => setType(null) },
                { separator: true },
                ...CONTENT_TYPES.map((ct) => ({ label: ct.label, icon: ct.icon, run: () => setType(ct.id) })),
              ])
            }
          >
            <TypeIcon type={effType} size={15} /> {tInfo.label}
            <Icon name="ChevronDown" size={13} className="ml-auto" />
          </button>
        </label>
        {!compact && (
          <label className="span2">
            <span>Nota</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Opcional" />
          </label>
        )}
        <label>
          <span>Pasta</span>
          <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">Sem pasta</option>
            {db.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Tags</span>
          <div className="tag-field">
            {tags.map((t) => (
              <span key={t} className="chip">
                #{t}
                <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} aria-label={`Remover ${t}`}>
                  <Icon name="X" size={10} />
                </button>
              </span>
            ))}
            <input
              value={tagText}
              list="recorte-tags"
              onChange={(e) => setTagText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ',') && tagText.trim()) {
                  e.preventDefault();
                  setTags([...new Set([...tags, tagText.trim().replace(/^#/, '')])]);
                  setTagText('');
                }
              }}
              placeholder={tags.length ? '' : 'viagem, ler…'}
            />
            <datalist id="recorte-tags">
              {db.tags.map((t) => (
                <option key={t.id} value={t.name} />
              ))}
            </datalist>
          </div>
        </label>
      </div>

      <div className="cf-foot">
        <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Anexar arquivo ou imagem" title="Anexar arquivo ou imagem">
          <Icon name="Paperclip" size={18} />
        </button>
        {file && (
          <span className="chip file-chip">
            {file.name}
            <button type="button" onClick={() => setFile(null)} aria-label="Remover anexo">
              <Icon name="X" size={10} />
            </button>
          </span>
        )}
        <span className="cf-kbd">Ctrl+Enter</span>
        <button className="btn primary ml-auto cf-save" disabled={!canSave || saving}>
          {saving ? <Icon name="LoaderCircle" size={16} className="spin" /> : <Icon name="Check" size={16} />} Salvar
        </button>
      </div>
      <input ref={fileRef} type="file" hidden onChange={(e) => (setFile(e.target.files?.[0] || null), (e.target.value = ''))} />
    </form>
  );
}

function FileThumb({ file }: { file: File }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => {
    const x = URL.createObjectURL(file);
    setU(x);
    return () => URL.revokeObjectURL(x);
  }, [file]);
  return u ? <img src={u} alt="" /> : null;
}

export function NewClipSheet({ seed, onClose, onOpenExisting }: { seed: NewClipSeed; onClose: () => void; onOpenExisting: (id: string) => void }) {
  const [st, setSt] = useState<ClipFormState>({ canSave: false, saving: false });
  // No celular o Salvar fica no topo da folha, sempre à vista (e acima do teclado), como no iOS.
  const save = (
    <button type="submit" form="new-clip-form" className="btn primary sheet-save" disabled={!st.canSave || st.saving}>
      {st.saving ? <Icon name="LoaderCircle" size={17} className="spin" /> : <Icon name="Check" size={17} strokeWidth={2.4} />} Salvar
    </button>
  );
  return (
    <Modal title="Novo clipe" onClose={onClose} className="sheet" actions={save}>
      <ClipForm id="new-clip-form" seed={seed} onState={setSt} onDone={onClose} onOpenExisting={(id) => (onClose(), onOpenExisting(id))} />
    </Modal>
  );
}
