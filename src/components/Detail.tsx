import { useEffect, useRef, useState } from 'react';
import type { Clip } from '../lib/types';
import {
  useDb, updateClip, togglePin, toggleFavorite, toggleLog, trashClips, restoreClips, deleteForever, getOrCreateTag, addTag, removeTag, moveToFolder,
  putAttachmentBlob, removeAttachment, getAttachmentBlob, markOpened,
} from '../lib/db';
import { describeFile, refreshPreview } from '../lib/capture';
import { hostOf } from '../lib/preview';
import { openUrl, isDesktop, haptic } from '../lib/platform';
import { useSettings } from '../lib/settings';
import { CONTENT_TYPES, TYPE_BY_ID, typeFromMime } from '../../shared/contentTypes.mjs';
import { Icon, TypeIcon, openMenu, formatBytes, formatDate, toast, confirmDialog } from './ui';
import { copyLink, shareClip, withUndo } from './clipActions';
import { Thumb, useAttachmentUrl, Stamp } from './ClipList';
import { RemoteImg } from './RemoteImg';
import { burst } from '../lib/motion';

function Editable({ value, onSave, placeholder, multiline, className, label }: { value: string; onSave: (v: string) => void; placeholder: string; multiline?: boolean; className?: string; label: string }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    }
  }, [v]);
  const commit = () => v !== value && onSave(v);
  return (
    <textarea
      ref={ref}
      className={`editable ${className || ''}`}
      value={v}
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !multiline && !e.shiftKey) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
        if (e.key === 'Escape') {
          setV(value);
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}

function TagEditor({ clip }: { clip: Clip }) {
  const db = useDb();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const suggestions = db.tags.filter((t) => !clip.tagIds.includes(t.id) && t.name.toLowerCase().includes(text.toLowerCase().replace(/^#/, ''))).slice(0, 6);
  const add = async (name: string) => {
    const t = await getOrCreateTag(name);
    if (t) await addTag([clip.id], t.id);
    setText('');
  };
  return (
    <div className="tag-editor">
      {clip.tagIds.map((id) => {
        const t = db.tagById.get(id);
        if (!t) return null;
        return (
          <span key={id} className="chip" style={{ '--chip': t.color } as React.CSSProperties}>
            #{t.name}
            <button onClick={() => removeTag([clip.id], id)} aria-label={`Remover tag ${t.name}`}>
              <Icon name="X" size={11} />
            </button>
          </span>
        );
      })}
      <div className="tag-input">
        <input
          value={text}
          placeholder="+ tag"
          aria-label="Adicionar tag"
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',') && text.trim()) {
              e.preventDefault();
              add(text);
            }
            if (e.key === 'Backspace' && !text && clip.tagIds.length) removeTag([clip.id], clip.tagIds[clip.tagIds.length - 1]);
          }}
        />
        {open && (suggestions.length > 0 || text) && (
          <div className="suggest">
            {suggestions.map((t) => (
              <button key={t.id} onMouseDown={(e) => (e.preventDefault(), add(t.name))}>
                <Icon name="Hash" size={13} color={t.color} /> {t.name}
              </button>
            ))}
            {text && !db.tags.some((t) => t.name.toLowerCase() === text.toLowerCase().replace(/^#/, '')) && (
              <button onMouseDown={(e) => (e.preventDefault(), add(text))}>
                <Icon name="Plus" size={13} /> Criar “{text.replace(/^#/, '')}”
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function QuickLook({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const { url, isImage } = useAttachmentUrl(clip);
  const src = isImage ? url : clip.image || clip.snapshot;
  const isPdf = clip.attachment?.mime === 'application/pdf';
  useEffect(() => {
    const k = (e: KeyboardEvent) => (e.key === 'Escape' || e.key === ' ') && (e.preventDefault(), onClose());
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className="quicklook" onClick={onClose} role="dialog" aria-label="Visualização rápida">
      {isPdf && url ? <iframe src={url} title={clip.title} onClick={(e) => e.stopPropagation()} /> : src ? <RemoteImg src={src} alt={clip.title} /> : null}
      <button className="icon-btn ql-close" aria-label="Fechar">
        <Icon name="X" size={20} />
      </button>
    </div>
  );
}

export function Detail({ clip, onBack, onClose }: { clip: Clip; onBack?: () => void; onClose?: () => void }) {
  const db = useDb();
  const s = useSettings();
  const [ql, setQl] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileMode, setFileMode] = useState<'image' | 'file'>('image');
  const t = TYPE_BY_ID[clip.type] || TYPE_BY_ID.website;
  const { url: attUrl } = useAttachmentUrl(clip);

  const set = (patch: Partial<Clip>, editedKey?: string) =>
    updateClip(clip.id, (c) => ({ ...patch, edited: editedKey && !c.edited.includes(editedKey) ? [...c.edited, editedKey] : c.edited }));

  const open = () => {
    markOpened(clip.id);
    if (clip.url) openUrl(clip.url);
    else if (attUrl) window.open(attUrl, '_blank');
  };

  const pickFile = (mode: 'image' | 'file') => {
    setFileMode(mode);
    fileInput.current?.click();
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (fileMode === 'image' && f.type.startsWith('image/') && clip.url) {
      // imagem de capa: guarda como data URL pequena
      const dataUrl = await downscale(f, 1200);
      set({ image: dataUrl }, 'image');
      return;
    }
    const att = await describeFile(f, f.name);
    await putAttachmentBlob(clip.id, f);
    await updateClip(clip.id, (c) => ({ attachment: att, type: c.url || c.typeLocked ? c.type : typeFromMime(att.mime, f.name) }));
  };

  const exportAttachment = async () => {
    const blob = await getAttachmentBlob(clip);
    if (!blob || !clip.attachment) return toast('Arquivo indisponível neste aparelho', { tone: 'error' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = clip.attachment.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const verifyAccess = () => {
    if (!clip.url || !/^https?:\/\//i.test(clip.url)) return;
    const w = window.open(clip.url, 'recorte-verify', 'width=900,height=760');
    toast('Passe pela verificação do site e feche a janela. Depois eu busco a prévia de novo.');
    const timer = setInterval(() => {
      if (!w || w.closed) {
        clearInterval(timer);
        refreshPreview(clip.id);
      }
    }, 800);
  };

  const meta: { icon: string; label: string; value: string }[] = [
    ...clip.fields.map((f) => ({ icon: f.icon || 'Info', label: f.label, value: f.value })),
    ...(clip.author ? [{ icon: 'PenLine', label: 'Autor', value: clip.author }] : []),
    ...(clip.publishedAt ? [{ icon: 'CalendarDays', label: 'Publicado', value: formatDate(clip.publishedAt) }] : []),
    ...(clip.attachment?.width ? [{ icon: 'Ratio', label: 'Dimensões', value: `${clip.attachment.width} × ${clip.attachment.height}` }] : []),
    ...(clip.attachment?.pages ? [{ icon: 'Files', label: 'Páginas', value: String(clip.attachment.pages) }] : []),
    ...(clip.attachment?.duration ? [{ icon: 'Clock', label: 'Duração', value: `${Math.floor(clip.attachment.duration / 60)}:${String(clip.attachment.duration % 60).padStart(2, '0')}` }] : []),
    ...Object.entries(clip.attachment?.exif || {}).map(([k, v]) => ({ icon: 'Camera', label: k, value: v })),
  ];

  return (
    <article className="detail-pane" aria-label={`Clipe: ${clip.title}`}>
      <header className="detail-bar">
        {onBack && (
          <button className="icon-btn back" onClick={onBack} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <div className="detail-actions">
          {clip.trashedAt ? (
            <>
              <button className="btn sm" onClick={() => withUndo(restoreClips([clip.id]))}>
                <Icon name="Undo2" size={15} /> Restaurar
              </button>
              <button className="btn sm danger" onClick={async () => (await confirmDialog({ title: 'Apagar para sempre?', message: 'O clipe será apagado e não dá para desfazer.', confirmLabel: 'Apagar', danger: true })) && (deleteForever([clip.id]), onClose?.())}>
                <Icon name="Trash" size={15} /> Apagar para sempre
              </button>
            </>
          ) : (
            <>
              <button className={`icon-btn ${clip.pinned ? 'on-orange' : ''}`} onClick={(e) => (clip.pinned ? haptic('light') : burst(e.currentTarget, '#f76707', '#ffa94d'), withUndo(togglePin([clip.id])))} aria-pressed={clip.pinned} aria-label="Fixar" title="Fixar (P)">
                <Icon name="Pin" size={18} />
              </button>
              <button className={`icon-btn ${clip.favorite ? 'on-pink' : ''}`} onClick={(e) => (clip.favorite ? haptic('light') : burst(e.currentTarget, '#f91880', '#ffa8d8'), withUndo(toggleFavorite([clip.id])))} aria-pressed={clip.favorite} aria-label="Favoritar" title="Favoritar (F)">
                <Icon name="Heart" size={18} fill={clip.favorite ? 'currentColor' : 'none'} />
              </button>
              <button className={`icon-btn ${clip.loggedAt ? 'on-green' : ''}`} onClick={(e) => (clip.loggedAt ? haptic('light') : burst(e.currentTarget, '#2f9e44', '#8ce99a', 'success'), withUndo(toggleLog([clip.id])))} aria-pressed={!!clip.loggedAt} aria-label="Marcar como visto" title="Diário (L)">
                <Icon name="Stamp" size={18} />
              </button>
              <button className="icon-btn" onClick={() => shareClip(clip)} aria-label="Compartilhar" title="Compartilhar">
                <Icon name="Share2" size={18} />
              </button>
              <button className="icon-btn" onClick={() => withUndo(trashClips([clip.id]))} aria-label="Mover para a lixeira" title="Lixeira (Del)">
                <Icon name="Trash2" size={18} />
              </button>
              <button
                className="icon-btn"
                aria-label="Mais ações"
                onClick={(e) =>
                  openMenu(e.clientX, e.clientY, [
                    ...(clip.url
                      ? [
                          { label: 'Copiar link', icon: 'Copy', run: () => copyLink(clip) },
                          { label: 'Atualizar prévia', icon: 'RefreshCw', run: () => refreshPreview(clip.id) },
                          { label: 'Verificar acesso ao site', icon: 'ShieldCheck', run: verifyAccess },
                        ]
                      : []),
                    { label: clip.image || clip.attachment ? 'Trocar imagem' : 'Adicionar imagem', icon: 'ImagePlus', run: () => pickFile('image') },
                    { label: clip.attachment ? 'Substituir arquivo' : 'Anexar arquivo', icon: 'Paperclip', run: () => pickFile('file') },
                    ...(clip.image && clip.edited.includes('image') ? [{ label: 'Remover imagem', icon: 'ImageOff', run: () => updateClip(clip.id, (c) => ({ image: null, edited: c.edited.filter((x) => x !== 'image') })) }] : []),
                  ])
                }
              >
                <Icon name="Ellipsis" size={18} />
              </button>
            </>
          )}
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Fechar detalhes" title="Fechar (Esc)">
              <Icon name="PanelRightClose" size={18} />
            </button>
          )}
        </div>
      </header>

      <div className="detail-scroll">
        <button className="hero" onClick={() => setQl(true)} aria-label="Visualização rápida">
          <Thumb clip={clip} className="hero-thumb" />
          {clip.loggedAt && s.whimsy && <Stamp date={clip.loggedAt} />}
        </button>

        <div className="detail-main">
          <Editable className="detail-title" value={clip.title} label="Título" placeholder="Título" onSave={(v) => set({ title: v }, 'title')} />
          {clip.url && (
            <button className="detail-url" onClick={open} title={clip.url}>
              {clip.favicon && <img src={clip.favicon} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />}
              {hostOf(clip.url)}
              <span>{clip.url.replace(/^https?:\/\/(www\.)?[^/]+/, '').slice(0, 60)}</span>
              <Icon name="ArrowUpRight" size={14} />
            </button>
          )}
          <div className="detail-meta">
            <button
              className="type-pill"
              style={{ '--tc': t.color } as React.CSSProperties}
              onClick={(e) =>
                openMenu(
                  e.clientX,
                  e.clientY,
                  CONTENT_TYPES.map((ct) => ({ label: ct.label, icon: ct.icon, run: () => updateClip(clip.id, { type: ct.id, typeLocked: true }) })),
                )
              }
              title="Mudar tipo"
            >
              <TypeIcon type={clip.type} size={14} /> {t.label} <Icon name="ChevronDown" size={12} />
            </button>
            {clip.site && <span className="kicker-site">{clip.site}</span>}
            {clip.blocked && (
              <button className="kicker-warn" onClick={verifyAccess}>
                <Icon name="ShieldAlert" size={13} /> O site bloqueou a prévia. Verificar acesso
              </button>
            )}
            {clip.broken && (
              <span className="kicker-warn">
                <Icon name="Unlink" size={13} /> Link quebrado
              </span>
            )}
          </div>

          <Editable className="detail-desc" value={clip.description} label="Descrição" placeholder="Descrição" multiline onSave={(v) => set({ description: v }, 'description')} />

          {meta.length > 0 && (
            <div className="tiles">
              {meta.map((m, i) => (
                <div className="tile" key={i}>
                  <Icon name={m.icon} size={15} />
                  <small>{m.label}</small>
                  <b>{m.label === 'Avaliação' ? <Stars value={m.value} /> : m.value}</b>
                </div>
              ))}
            </div>
          )}

          <section className="detail-section">
            <h3>
              <Icon name="NotebookPen" size={15} /> Notas
            </h3>
            <Editable className="detail-note" value={clip.note} label="Notas" placeholder="Escreva algo sobre este clipe…" multiline onSave={(v) => set({ note: v })} />
          </section>

          <section className="detail-section">
            <h3>
              <Icon name="Hash" size={15} /> Tags
            </h3>
            <TagEditor clip={clip} />
          </section>

          <section className="detail-section">
            <h3>
              <Icon name="Folder" size={15} /> Pasta
            </h3>
            <select className="select" value={clip.folderId || ''} onChange={(e) => moveToFolder([clip.id], e.target.value || null)} aria-label="Pasta">
              <option value="">Sem pasta</option>
              {db.folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </section>

          {clip.attachment && (
            <section className="detail-section attachment">
              <h3>
                <Icon name="Paperclip" size={15} /> Anexo
              </h3>
              <div className="att-row">
                <TypeIcon type={typeFromMime(clip.attachment.mime, clip.attachment.name)} size={22} />
                <div>
                  <b>{clip.attachment.name}</b>
                  <small>
                    {formatBytes(clip.attachment.size)} · {clip.attachment.mime}
                    {clip.attachment.path ? ' · na nuvem' : db.sync.mode === 'cloud' ? ' · enviando…' : ' · neste aparelho'}
                  </small>
                  {clip.attachment.size > 50 * 1024 * 1024 && <small className="warn">Acima de 50 MB: não sincroniza.</small>}
                </div>
              </div>
              <div className="row-gap">
                <button className="btn sm" onClick={() => attUrl && window.open(attUrl, '_blank')} disabled={!attUrl}>
                  <Icon name="Eye" size={14} /> Abrir
                </button>
                <button className="btn sm" onClick={exportAttachment}>
                  <Icon name="Download" size={14} /> Exportar
                </button>
                <button className="btn sm ghost danger" onClick={async () => (await confirmDialog({ title: 'Remover o anexo?', confirmLabel: 'Remover', danger: true })) && removeAttachment(clip.id)}>
                  <Icon name="X" size={14} /> Remover
                </button>
              </div>
            </section>
          )}

          <footer className="detail-foot">
            <span>
              <Icon name="CalendarPlus" size={13} /> Salvo em {formatDate(clip.createdAt, { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </span>
            <span>
              <Icon name={/Celular/.test(clip.device) ? 'Smartphone' : /Extens/.test(clip.device) ? 'Puzzle' : 'Monitor'} size={13} /> {clip.device}
            </span>
            {clip.loggedAt && (
              <span>
                <Icon name="Stamp" size={13} /> No diário desde {formatDate(clip.loggedAt)}
              </span>
            )}
          </footer>
        </div>
      </div>

      {clip.url && !clip.trashedAt && (
        <div className="detail-cta">
          <button className="btn primary block" onClick={open}>
            <Icon name="ExternalLink" size={16} /> Abrir {isDesktop ? 'no navegador' : 'link'}
          </button>
        </div>
      )}
      <input ref={fileInput} type="file" hidden accept={fileMode === 'image' ? 'image/*' : undefined} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
      {ql && <QuickLook clip={clip} onClose={() => setQl(false)} />}
    </article>
  );
}

function Stars({ value }: { value: string }) {
  const m = value.match(/([\d.]+)\/(\d+)/);
  if (!m) return <>{value}</>;
  const n = (Number(m[1]) / Number(m[2])) * 5;
  return (
    <span className="stars" aria-label={value}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Icon key={i} name={n >= i + 0.75 ? 'Star' : n >= i + 0.25 ? 'StarHalf' : 'Star'} size={13} fill={n >= i + 0.25 ? 'currentColor' : 'none'} />
      ))}
      <em>{value}</em>
    </span>
  );
}

async function downscale(file: File, max: number) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}
