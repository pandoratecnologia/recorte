import { useState } from 'react';
import { canUpdate, checkForUpdates, installUpdate, useUpdateState } from '../lib/updates';
import type { UpdateState } from '../lib/platform';
import { Icon, confirmDialog, toast } from './ui';

async function askInstall(s: UpdateState) {
  const ok = await confirmDialog({
    title: `Atualizar para a versão ${s.version}?`,
    message: 'O Recorte fecha, instala a versão nova e abre de novo em alguns segundos. Seus clipes não são afetados.',
    confirmLabel: 'Reiniciar e atualizar',
  });
  if (ok) installUpdate();
}

async function manualCheck() {
  const s = await checkForUpdates();
  if (!s) return;
  if (s.status === 'latest') toast(`Você já tem a versão mais nova (${s.current})`);
  else if (s.status === 'downloading') toast(`Baixando a versão ${s.version}…`);
  else if (s.status === 'error') toast(s.error || 'Não consegui procurar atualizações agora.', { tone: 'error' });
}

/** Ícone na barra lateral: procurar, baixando, ou "Atualizar" quando a versão nova está pronta. */
export function UpdateButton() {
  const s = useUpdateState();
  if (!canUpdate || !s || s.status === 'unsupported') return null;

  if (s.status === 'ready') {
    return (
      <button className="update-pill" onClick={() => askInstall(s)} title={`Versão ${s.version} pronta para instalar`}>
        <Icon name="CircleFadingArrowUp" size={15} /> Atualizar
      </button>
    );
  }
  const busy = s.status === 'checking' || s.status === 'downloading';
  const label =
    s.status === 'downloading'
      ? `Baixando a versão ${s.version}: ${s.progress}%`
      : s.status === 'checking'
        ? 'Procurando atualizações…'
        : `Procurar atualizações (versão ${s.current})`;
  return (
    <button className="icon-btn" onClick={busy ? undefined : manualCheck} aria-label={label} title={label} aria-busy={busy}>
      <Icon name={busy ? 'LoaderCircle' : 'CircleFadingArrowUp'} size={17} className={busy ? 'spin' : undefined} />
    </button>
  );
}

/** Linha de versão e atualização no cartão Windows dos Ajustes. */
export function UpdateSettings() {
  const s = useUpdateState();
  const [busy, setBusy] = useState(false);
  if (!canUpdate) {
    return <p className="muted small">Esta versão do app não se atualiza sozinha. Baixe a mais nova na página do Recorte no GitHub.</p>;
  }
  if (!s) return null;
  const text: Record<UpdateState['status'], string> = {
    idle: 'Ainda não procurou atualizações.',
    unsupported: 'Atualização automática só funciona no app instalado.',
    checking: 'Procurando atualizações…',
    latest: 'Você está na versão mais nova.',
    downloading: `Baixando a versão ${s.version}: ${s.progress}%`,
    ready: `A versão ${s.version} está pronta para instalar.`,
    error: s.error || 'Não consegui procurar atualizações agora.',
  };
  return (
    <div className="update-row">
      <div>
        <b>Versão {s.current}</b>
        <small className={s.status === 'error' ? 'update-error' : 'muted'}>{text[s.status]}</small>
      </div>
      {s.status === 'ready' ? (
        <button className="btn primary" onClick={() => askInstall(s)}>
          <Icon name="CircleFadingArrowUp" size={15} /> Reiniciar e atualizar
        </button>
      ) : (
        <button
          className="btn"
          disabled={busy || s.status === 'unsupported' || s.status === 'checking' || s.status === 'downloading'}
          onClick={async () => {
            setBusy(true);
            await manualCheck().finally(() => setBusy(false));
          }}
        >
          <Icon name="RotateCw" size={15} className={s.status === 'checking' ? 'spin' : undefined} /> Procurar atualizações
        </button>
      )}
    </div>
  );
}
