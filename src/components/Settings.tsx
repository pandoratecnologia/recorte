import { useEffect, useState } from 'react';
import { useDb, signIn, signUp, signOut, forceSync, reuploadLibrary, reconnect, exportLibrary, importLibrary, updateClip } from '../lib/db';
import { useSettings, setSettings, type SwipeAction } from '../lib/settings';
import { THEMES, COLOR_PACKS } from '../lib/themes';
import { supabaseConfig } from '../lib/supabase';
import { checkLink } from '../lib/preview';
import { bridge, isDesktop } from '../lib/platform';
import type { Section } from '../lib/types';
import { SECTION_META } from './Sidebar';
import { Icon, Segmented, Toggle, toast, formatBytes, relativeTime, confirmDialog } from './ui';

function Card({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <section className="set-card">
      <h2>
        <Icon name={icon} size={17} /> {title}
      </h2>
      {children}
    </section>
  );
}

function Account() {
  const db = useDb();
  const cfg = supabaseConfig();
  const [url, setUrl] = useState(cfg.url);
  const [key, setKey] = useState(cfg.key);
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast((err as Error).message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const validateLinks = async () => {
    const list = db.clips.filter((c) => c.url && !c.trashedAt);
    setChecking({ done: 0, total: list.length });
    let broken = 0;
    for (let i = 0; i < list.length; i += 4) {
      await Promise.all(
        list.slice(i, i + 4).map(async (c) => {
          const r = await checkLink(c.url!).catch(() => ({ ok: true, status: 0 }));
          if (!r.ok) broken++;
          if (c.broken !== !r.ok) await updateClip(c.id, { broken: !r.ok });
        }),
      );
      setChecking({ done: Math.min(i + 4, list.length), total: list.length });
    }
    setChecking(null);
    toast(broken ? `${broken} link(s) quebrado(s) marcados na lista` : 'Todos os links responderam');
  };

  return (
    <Card title="Conta e sincronização" icon="Cloud">
      {db.sync.mode === 'cloud' ? (
        <>
          <div className="sync-card">
            <div className="sync-row">
              <Icon name={db.sync.error ? 'CloudAlert' : 'CloudCheck'} size={22} />
              <div>
                <b>{db.sync.email}</b>
                <small>{db.sync.error ? db.sync.error : db.sync.syncing ? 'Sincronizando…' : 'Sincronizado com o Supabase'}</small>
              </div>
            </div>
            <dl>
              <div>
                <dt>Último envio</dt>
                <dd>{relativeTime(db.sync.lastPush) || 'Nunca'}</dd>
              </div>
              <div>
                <dt>Último recebimento</dt>
                <dd>{relativeTime(db.sync.lastPull) || 'Nunca'}</dd>
              </div>
              <div>
                <dt>Pendentes</dt>
                <dd>{db.sync.pending}</dd>
              </div>
              <div>
                <dt>Biblioteca</dt>
                <dd>{formatBytes(db.sync.bytes)}</dd>
              </div>
            </dl>
          </div>
          <div className="row-gap wrap">
            <button className="btn" disabled={busy} onClick={() => run(forceSync)}>
              <Icon name="RefreshCw" size={15} /> Sincronizar agora
            </button>
            <button className="btn ghost" disabled={busy} onClick={async () => (await confirmDialog({ title: 'Reenviar a biblioteca?', message: 'Todos os clipes e anexos deste aparelho serão enviados de novo para a nuvem.', confirmLabel: 'Reenviar' })) && run(reuploadLibrary)}>
              <Icon name="CloudUpload" size={15} /> Reenviar biblioteca
            </button>
            <button className="btn ghost" onClick={() => run(signOut)}>
              <Icon name="LogOut" size={15} /> Sair
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            Sem conta, os clipes ficam só neste aparelho. Entre para ver a mesma biblioteca no Windows, no celular, no navegador e na extensão do Chrome.
          </p>
          {cfg.url && cfg.key ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => signIn(email, pass));
              }}
            >
              <input type="email" required autoComplete="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail" />
              <input type="password" required minLength={6} autoComplete="current-password" placeholder="Senha" value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Senha" />
              <div className="row-gap">
                <button className="btn primary" disabled={busy}>
                  Entrar
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy || !email || pass.length < 6}
                  onClick={() =>
                    run(async () => {
                      const logged = await signUp(email, pass);
                      toast(logged ? 'Conta criada' : 'Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre.');
                    })
                  }
                >
                  Criar conta
                </button>
              </div>
            </form>
          ) : (
            <p className="muted small">Configure o Supabase abaixo para ativar a sincronização.</p>
          )}
        </>
      )}
      <details className="adv">
        <summary>Servidor Supabase</summary>
        <div className="stack">
          <input placeholder="https://xxxx.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="URL do Supabase" />
          <input placeholder="Chave anon (pública)" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Chave anon do Supabase" />
          <button
            className="btn"
            onClick={() =>
              run(async () => {
                setSettings({ supabaseUrl: url.trim(), supabaseKey: key.trim() });
                await reconnect();
                toast('Servidor salvo');
              })
            }
          >
            Salvar servidor
          </button>
        </div>
      </details>
      <div className="row-gap wrap">
        <button className="btn ghost" disabled={!!checking} onClick={validateLinks}>
          <Icon name="Link2" size={15} /> {checking ? `Verificando ${checking.done}/${checking.total}…` : 'Verificar links'}
        </button>
      </div>
    </Card>
  );
}

export function SettingsView({ onBack }: { onBack?: () => void }) {
  const s = useSettings();
  const [openAtLogin, setOpenAtLogin] = useState(false);
  useEffect(() => {
    bridge?.getOpenAtLogin().then(setOpenAtLogin);
  }, []);

  const collections = [...new Set(THEMES.map((t) => t.collection))];
  const swipeOpts: { value: SwipeAction; label: string }[] = [
    { value: 'pin', label: 'Fixar' },
    { value: 'favorite', label: 'Favoritar' },
    { value: 'log', label: 'Diário' },
    { value: 'trash', label: 'Lixeira' },
  ];

  return (
    <section className="page" aria-label="Ajustes">
      <header className="list-head">
        {onBack && (
          <button className="icon-btn back" onClick={onBack} aria-label="Voltar">
            <Icon name="ChevronLeft" size={22} />
          </button>
        )}
        <h1>
          <span className="list-head-icon">
            <Icon name="Settings2" size={20} />
          </span>
          Ajustes
        </h1>
      </header>
      <div className="page-scroll settings">
        <Account />

        <Card title="Aparência" icon="Palette">
          <Segmented
            label="Modo"
            value={s.appearance}
            onChange={(v) => setSettings({ appearance: v })}
            options={[
              { value: 'system', label: 'Sistema', icon: 'SunMoon' },
              { value: 'light', label: 'Claro', icon: 'Sun' },
              { value: 'dark', label: 'Escuro', icon: 'Moon' },
            ]}
          />
          {collections.map((col) => (
            <div key={col}>
              <h4 className="set-sub">{col}</h4>
              <div className="theme-grid">
                {THEMES.filter((t) => t.collection === col).map((t) => (
                  <button key={t.id} className={`theme-chip ${s.theme === t.id ? 'on' : ''}`} onClick={() => setSettings({ theme: t.id })} aria-pressed={s.theme === t.id}>
                    <span className="theme-sw">
                      <i style={{ background: t.light.bg }} />
                      <i style={{ background: t.dark.bg }} />
                      <i style={{ background: t.light.accent }} />
                    </span>
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <h4 className="set-sub">Cores de pastas e tags</h4>
          <div className="theme-grid">
            {Object.entries(COLOR_PACKS).map(([id, p]) => (
              <button key={id} className={`theme-chip ${s.colorPack === id ? 'on' : ''}`} onClick={() => setSettings({ colorPack: id })}>
                <span className="theme-sw">
                  {p.colors.slice(0, 5).map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {p.name}
              </button>
            ))}
          </div>
          <Toggle label="Ícones coloridos" checked={s.colorfulIcons} onChange={(v) => setSettings({ colorfulIcons: v })} />
          <Toggle label="Toques divertidos" hint="Carimbos do diário, fotos no calendário e avisos de nível" checked={s.whimsy} onChange={(v) => setSettings({ whimsy: v })} />
          <label className="field-row">
            <span>Tamanho do texto</span>
            <Segmented label="Tamanho do texto" value={s.textSize} onChange={(v) => setSettings({ textSize: v })} options={(['S', 'M', 'L', 'XL'] as const).map((x) => ({ value: x, label: x }))} />
          </label>
        </Card>

        <Card title="Barra lateral" icon="PanelLeft">
          <div className="check-grid">
            {(Object.keys(SECTION_META) as Section[]).map((k) => (
              <label key={k} className="check-item">
                <input type="checkbox" checked={s.sections[k]} onChange={(e) => setSettings((x) => ({ sections: { ...x.sections, [k]: e.target.checked } }))} />
                <Icon name={SECTION_META[k].icon} size={15} color={SECTION_META[k].color} /> {SECTION_META[k].label}
              </label>
            ))}
          </div>
          <label className="field-row">
            <span>Altura das linhas</span>
            <Segmented
              label="Altura das linhas"
              value={s.rowHeight}
              onChange={(v) => setSettings({ rowHeight: v })}
              options={[
                { value: 'compact', label: 'Justa' },
                { value: 'regular', label: 'Normal' },
                { value: 'roomy', label: 'Folgada' },
              ]}
            />
          </label>
          <label className="field-row">
            <span>Tamanho dos ícones</span>
            <Segmented label="Tamanho dos ícones" value={s.sidebarIconSize} onChange={(v) => setSettings({ sidebarIconSize: v })} options={(['S', 'M', 'L'] as const).map((x) => ({ value: x, label: x }))} />
          </label>
          <Toggle label="Mostrar contagens" checked={s.showCounts} onChange={(v) => setSettings({ showCounts: v })} />
        </Card>

        <Card title="Botão de novo clipe" icon="CirclePlus">
          <label className="field-row">
            <span>Posição</span>
            <Segmented
              label="Posição"
              value={s.fabPosition}
              onChange={(v) => setSettings({ fabPosition: v })}
              options={[
                { value: 'left', label: 'Esquerda' },
                { value: 'center', label: 'Centro' },
                { value: 'right', label: 'Direita' },
              ]}
            />
          </label>
          <label className="field-row">
            <span>Cor</span>
            <span className="row-gap">
              <input type="color" value={s.fabColor || '#17805f'} onChange={(e) => setSettings({ fabColor: e.target.value })} aria-label="Cor do botão" />
              {s.fabColor && (
                <button className="btn sm ghost" onClick={() => setSettings({ fabColor: '' })}>
                  Usar cor do tema
                </button>
              )}
            </span>
          </label>
        </Card>

        <Card title="Organização" icon="Sparkles">
          <Toggle label="Esvaziar a lixeira automaticamente" hint="Itens com mais de 30 dias" checked={s.autoEmptyTrash} onChange={(v) => setSettings({ autoEmptyTrash: v })} />
          <label className="field-row">
            <span>
              Limpar clipes sem organização
              <small>Vão para a lixeira se não tiverem pasta, tag, favorito nem fixação</small>
            </span>
            <select className="select" value={s.autoClean} onChange={(e) => setSettings({ autoClean: Number(e.target.value) as 0 | 30 | 60 | 90 })}>
              <option value={0}>Nunca</option>
              <option value={30}>Após 30 dias</option>
              <option value={60}>Após 60 dias</option>
              <option value={90}>Após 90 dias</option>
            </select>
          </label>
          <label className="field-row">
            <span>Deslizar tudo para a direita</span>
            <select className="select" value={s.fullSwipeRight} onChange={(e) => setSettings({ fullSwipeRight: e.target.value as SwipeAction })}>
              {swipeOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field-row">
            <span>Deslizar tudo para a esquerda</span>
            <select className="select" value={s.fullSwipeLeft} onChange={(e) => setSettings({ fullSwipeLeft: e.target.value as SwipeAction })}>
              {swipeOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <Toggle label="Vibração" hint="No celular" checked={s.haptics} onChange={(v) => setSettings({ haptics: v })} />
        </Card>

        {isDesktop && (
          <Card title="Windows" icon="Monitor">
            <Toggle
              label="Abrir ao iniciar o Windows"
              hint="Fica na bandeja do sistema, pronto para capturar"
              checked={openAtLogin}
              onChange={async (v) => setOpenAtLogin(await bridge!.setOpenAtLogin(v))}
            />
            <p className="muted small">Captura rápida: Ctrl+Shift+Espaço em qualquer lugar, ou clique no ícone da bandeja.</p>
          </Card>
        )}

        <Card title="Dados" icon="Database">
          <div className="row-gap wrap">
            <button
              className="btn ghost"
              onClick={async () => {
                const blob = new Blob([await exportLibrary()], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `recorte-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
              }}
            >
              <Icon name="Download" size={15} /> Exportar biblioteca (JSON)
            </button>
            <label className="btn ghost">
              <Icon name="Upload" size={15} /> Importar
              <input
                type="file"
                accept="application/json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const n = await importLibrary(await f.text());
                    toast(`${n} clipes importados`);
                  } catch {
                    toast('Arquivo inválido', { tone: 'error' });
                  }
                }}
              />
            </label>
          </div>
          <details className="adv">
            <summary>Serviço de prévias</summary>
            <input
              placeholder="https://seu-app.vercel.app/api/preview"
              defaultValue={s.previewApi}
              onBlur={(e) => setSettings({ previewApi: e.target.value.trim() })}
              aria-label="Endereço do serviço de prévias"
            />
            <small className="muted">Deixe em branco para usar o do próprio site. No app de Windows as prévias são buscadas direto pelo app.</small>
          </details>
        </Card>

        <Card title="Atalhos de teclado" icon="Keyboard">
          <dl className="shortcuts">
            {[
              ['Ctrl+N', 'Novo clipe'],
              ['Ctrl+F ou /', 'Buscar'],
              ['Ctrl+K', 'Abrir rápido'],
              ['Ctrl+V', 'Colar link, imagem ou arquivo como clipe'],
              ['↑ ↓', 'Navegar pelos clipes'],
              ['Enter', 'Abrir link'],
              ['Espaço', 'Visualização rápida'],
              ['P / F / L', 'Fixar / Favoritar / Diário'],
              ['Delete', 'Mover para a lixeira'],
              ['Ctrl+Z', 'Desfazer'],
              ['Ctrl+1 / 2 / 3', 'Grade / Lista / Compacta'],
              ['Ctrl+A', 'Selecionar todos'],
              ['Ctrl+,', 'Ajustes'],
              ['Esc', 'Fechar / limpar busca'],
              ...(isDesktop ? [['Ctrl+Shift+Espaço', 'Captura rápida (global)']] : []),
            ].map(([k, v]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <p className="muted small center">Recorte 1.0 · sem anúncios, sem rastreamento · seus dados ficam no seu Supabase</p>
      </div>
    </section>
  );
}
