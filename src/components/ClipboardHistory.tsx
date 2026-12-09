import { useMemo, useRef, useState } from 'react';
import type { ClipboardEntry, ClipboardKind } from '../lib/types';
import {
  clearHistory,
  copyHistoryItem,
  deleteHistoryItem,
  readClipboardNow,
  setClipboardPaused,
  togglePinHistoryItem,
  useClipboardHistory,
} from '../lib/clipboardHistory';
import { saveFile, saveFromText } from '../lib/capture';
import { findDuplicate } from '../lib/db';
import { hostOf } from '../lib/preview';
import { haptic, isDesktop, openUrl } from '../lib/platform';
import { Icon, confirmDialog, relativeTime, toast, useTopInset } from './ui';

type Filter = 'all' | 'pinned' | ClipboardKind;

const FILTERS: { id: Filter; label: string; icon: string }[] = [
  { id: 'all', label: 'Tudo', icon: 'Layers' },
  { id: 'link', label: 'Links', icon: 'Link2' },
  { id: 'text', label: 'Texto', icon: 'AlignLeft' },
  { id: 'image', label: 'Imagens', icon: 'Image' },
  { id: 'code', label: 'Código', icon: 'Code2' },
  { id: 'pinned', label: 'Fixados', icon: 'Pin' },
];

const KIND_META: Record<ClipboardKind, { label: string; icon: string; color: string }> = {
  link: { label: 'Link', icon: 'Link2', color: '#228be6' },
  text: { label: 'Texto', icon: 'AlignLeft', color: '#59625d' },
  image: { label: 'Imagem', icon: 'Image', color: '#e64980' },
  color: { label: 'Cor', icon: 'Palette', color: '#f08c00' },
  code: { label: 'Código', icon: 'Code2', color: '#7048e8' },
};

async function dataUrlToFile(dataUrl: string, name: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

export function ClipboardHistoryView({ onBack, onOpenClip }: { onBack?: () => void; onOpenClip: (id: string) => void }) {
  const { items, paused } = useClipboardHistory();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === 'pinned' && !it.pinned) return false;
      if (filter !== 'all' && filter !== 'pinned' && it.kind !== filter) return false;
      if (!q) return true;
      return it.text.toLowerCase().includes(q) || KIND_META[it.kind].label.toLowerCase().includes(q);
    });
  }, [items, query, filter]);

  const copyItem = async (it: ClipboardEntry) => {
    const ok = await copyHistoryItem(it);
    if (!ok) return toast('Não consegui copiar este item', { tone: 'error' });
    haptic('light');
    setCopiedId(it.id);
    setTimeout(() => setCopiedId((cur) => (cur === it.id ? null : cur)), 1400);
    toast(it.kind === 'image' ? 'Imagem copiada' : 'Copiado para a área de transferência');
  };

  const saveAsClip = async (it: ClipboardEntry) => {
    if (savingId) return;
    setSavingId(it.id);
    try {
      if (it.kind === 'image' && it.image) {
        const file = await dataUrlToFile(it.image, `clipboard-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`);
        const c = await saveFile(file, file.name);
        haptic('success');
        toast('Imagem salva como clipe', { action: { label: 'Ver', run: () => onOpenClip(c.id) } });
      } else if (it.text.trim()) {
        const dup = it.kind === 'link' ? findDuplicate(it.text.trim()) : null;
        if (dup) {
          haptic('selection');
          toast('Esse link já está na biblioteca', { action: { label: 'Ver', run: () => onOpenClip(dup.id) } });
        } else {
          const c = await saveFromText(it.text);
          haptic('success');
          toast('Salvo na biblioteca', { action: { label: 'Ver', run: () => onOpenClip(c.id) } });
        }
      }
    } catch {
      haptic('error');
      toast('Não foi possível salvar como clipe', { tone: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const captureNow = async () => {
    const ok = await readClipboardNow();
    if (ok) {
      haptic('light');
      toast('Área de transferência capturada');
    } else {
      toast('Nada de texto na área de transferência ou acesso bloqueado pelo navegador');
    }
  };

  const clearAll = async () => {
    const unpinnedCount = items.filter((x) => !x.pinned).length;
    if (!unpinnedCount) return toast('Só há itens fixados no histórico');
    const ok = await confirmDialog({
      title: 'Limpar histórico do clipboard?',
      message: `${unpinnedCount} ${unpinnedCount === 1 ? 'item será removido' : 'itens serão removidos'}. Os itens fixados continuam salvos.`,
      confirmLabel: 'Limpar',
      danger: true,
    });
    if (ok) {
      haptic('warning');
      await clearHistory(false);
      toast('Histórico limpo');
    }
  };

  const topRef = useTopInset<HTMLDivElement>();

  return (
    <section className="page clipboard-page" aria-label="Histórico do clipboard">
      <div className="list-top" ref={topRef}>
      <header className="list-head">
        {onBack && (
          <button className="icon-btn back" onClick={() => (haptic('selection'), onBack())} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <h1>
          <span className="list-head-icon">
            <Icon name="ClipboardList" size={20} color="#0ca678" />
          </span>
          Clipboard
          <small>{filtered.length}</small>
        </h1>
        <div className="ml-auto list-tools">
          {!isDesktop && (
            <button className="btn sm" onClick={captureNow} title="Ler texto copiado agora">
              <Icon name="ClipboardPaste" size={15} /> <span>Capturar agora</span>
            </button>
          )}
          <button
            className={`btn sm ${paused ? 'primary' : 'ghost'}`}
            onClick={() => (haptic('selection'), setClipboardPaused(!paused))}
            title={paused ? 'Retomar captura do clipboard' : 'Pausar captura (útil ao copiar senhas)'}
          >
            <Icon name={paused ? 'Play' : 'Pause'} size={14} /> <span>{paused ? 'Pausado' : 'Pausar'}</span>
          </button>
          {items.length > 0 && (
            <button className="btn sm ghost danger" onClick={clearAll} title="Limpar itens não fixados">
              <Icon name="Trash2" size={14} /> <span>Limpar</span>
            </button>
          )}
        </div>
      </header>

      <div className="search-box">
        <Icon name="Search" size={16} />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar no que você copiou…"
          aria-label="Buscar no histórico do clipboard"
        />
        {query && (
          <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Limpar busca">
            <Icon name="X" size={14} />
          </button>
        )}
      </div>

      <div className="cb-filters" role="tablist" aria-label="Filtrar histórico">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            className={`cb-filter ${filter === f.id ? 'on' : ''}`}
            onClick={() => (haptic('selection'), setFilter(f.id))}
          >
            <Icon name={f.icon} size={14} /> {f.label}
          </button>
        ))}
      </div>

      </div>

      <div className="cb-list">
        <div className="cb-banner">
          <Icon name={paused ? 'ShieldAlert' : isDesktop ? 'Sparkles' : 'Info'} size={14} />
          <span>
            {paused
              ? 'Captura pausada: o que você copiar agora não entra no histórico.'
              : isDesktop
                ? 'Tudo que você copiar no Windows (Ctrl+C ou print) aparece aqui automaticamente. Atalho global: Alt+Shift+V · Salvar direto: Alt+Shift+D.'
                : 'No navegador e no celular, o histórico guarda o que você cola, copia no Recorte ou captura pelo botão acima.'}
          </span>
        </div>
        {filtered.length === 0 && (
          <div className="empty">
            <Icon name={query ? 'SearchX' : 'ClipboardList'} size={36} />
            <p>
              {query
                ? 'Nada encontrado no histórico.'
                : isDesktop
                  ? 'Copie qualquer texto, link ou print no Windows e ele aparece aqui na hora.'
                  : 'Toque em "Capturar agora" ou cole algo no Recorte para começar o histórico.'}
            </p>
          </div>
        )}

        {filtered.map((it) => {
          const meta = KIND_META[it.kind];
          const copied = copiedId === it.id;
          const saving = savingId === it.id;
          const host = it.kind === 'link' ? hostOf(it.text.trim()) : '';
          return (
            <article key={it.id} className={`cb-card ${it.pinned ? 'pinned' : ''} ${copied ? 'copied' : ''}`}>
              <button className="cb-main" onClick={() => copyItem(it)} title="Clique para copiar de volta">
                <div className="cb-top">
                  <span className="cb-badge" style={{ '--tc': meta.color } as React.CSSProperties}>
                    {it.kind === 'color' ? (
                      <i className="cb-swatch" style={{ background: it.text.trim() }} />
                    ) : (
                      <Icon name={meta.icon} size={13} />
                    )}
                    {meta.label}
                  </span>
                  {host && <span className="cb-host">{host}</span>}
                  {it.width && it.height && (
                    <span className="cb-host">
                      {it.width}×{it.height}
                    </span>
                  )}
                  {it.count > 1 && <span className="cb-count">×{it.count}</span>}
                  <span className="cb-time">{relativeTime(it.updatedAt)}</span>
                </div>

                {it.kind === 'image' && it.image ? (
                  <div className="cb-img-wrap">
                    <img src={it.image} alt="Imagem copiada" loading="lazy" />
                  </div>
                ) : (
                  <p className={`cb-text ${it.kind === 'code' || it.kind === 'color' ? 'mono' : ''}`}>
                    {it.text.slice(0, 420)}
                  </p>
                )}

                {copied && (
                  <span className="cb-copied-pill">
                    <Icon name="Check" size={13} /> Copiado
                  </span>
                )}
              </button>

              <div className="cb-actions">
                <button className="icon-btn sm" onClick={() => copyItem(it)} title="Copiar" aria-label="Copiar">
                  <Icon name={copied ? 'Check' : 'Copy'} size={15} />
                </button>
                <button
                  className="icon-btn sm"
                  onClick={() => saveAsClip(it)}
                  disabled={saving}
                  title="Salvar na biblioteca como clipe"
                  aria-label="Salvar como clipe"
                >
                  <Icon name={saving ? 'LoaderCircle' : 'BookmarkPlus'} size={15} className={saving ? 'spin' : undefined} />
                </button>
                {it.kind === 'link' && (
                  <button
                    className="icon-btn sm"
                    onClick={() => (haptic('light'), openUrl(it.text.trim()))}
                    title="Abrir link"
                    aria-label="Abrir link"
                  >
                    <Icon name="ExternalLink" size={15} />
                  </button>
                )}
                <button
                  className={`icon-btn sm ${it.pinned ? 'on-orange' : ''}`}
                  onClick={() => (haptic('medium'), togglePinHistoryItem(it.id))}
                  title={it.pinned ? 'Desafixar' : 'Fixar no histórico'}
                  aria-label={it.pinned ? 'Desafixar' : 'Fixar'}
                >
                  <Icon name="Pin" size={15} />
                </button>
                <button
                  className="icon-btn sm"
                  onClick={() => (haptic('warning'), deleteHistoryItem(it.id))}
                  title="Remover do histórico"
                  aria-label="Remover"
                >
                  <Icon name="Trash2" size={15} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
