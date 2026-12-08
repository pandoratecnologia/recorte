import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Folder, Preview, Tag } from '../src/lib/types';
import { CONTENT_TYPES, TYPE_BY_ID } from '../shared/contentTypes.mjs';
import { buildClip, ensureTags, findExisting, getClient, getConfig, getUser, loadLibrary, openInApp, previewFor, readTab, saveRemote, setConfig, type ExtConfig } from './lib';
import './popup.css';

type Tab = { id?: number; url?: string; title?: string };

function Popup() {
  const [view, setView] = useState<'save' | 'account'>('save');
  const [tab, setTab] = useState<Tab | null>(null);
  const [user, setUser] = useState<{ email?: string } | null | undefined>(undefined);
  const [cfg, setCfg] = useState<ExtConfig | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState('');
  const [folderId, setFolderId] = useState('');
  const [type, setType] = useState('');
  const [lib, setLib] = useState<{ folders: Folder[]; tags: Tag[] }>({ folders: [], tags: [] });
  const [dup, setDup] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const c = await getConfig();
      setCfg(c);
      const u = await getUser().catch(() => null);
      setUser(u);
      if (!c.supabaseUrl) setView('account');
      const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
      setTab(t);
      if (!t?.url || !/^https?:/.test(t.url)) {
        setLoading(false);
        return;
      }
      const tabData = t.id ? await readTab(t.id) : null;
      if (tabData && 'selection' in tabData && (tabData as { selection?: string }).selection) setNote(`“${(tabData as { selection: string }).selection}”`);
      setTitle(tabData?.title || t.title || '');
      if (u) {
        loadLibrary().then(setLib).catch(() => null);
        findExisting(t.url).then((e) => setDup(!!e)).catch(() => null);
      }
      const p = await previewFor(t.url, tabData);
      setPreview(p);
      setLoading(false);
    })();
  }, []);

  const save = async () => {
    if (!tab?.url) return;
    setStatus('saving');
    try {
      if (!user) {
        await openInApp({ url: tab.url, title, text: note });
        window.close();
        return;
      }
      const tagIds = await ensureTags(tags.split(','), lib.tags);
      const clip = buildClip(
        {
          url: tab.url,
          title: title || undefined,
          note,
          folderId: folderId || null,
          tagIds,
          edited: title && title !== preview?.title ? ['title'] : [],
          ...(type ? { type, typeLocked: true } : {}),
        },
        preview,
      );
      await saveRemote(clip);
      setStatus('saved');
      setTimeout(() => window.close(), 900);
    } catch (err) {
      setError((err as Error).message);
      setStatus('error');
    }
  };

  if (view === 'account' || !cfg) return <Account cfg={cfg} user={user} onDone={async () => (setUser(await getUser()), setCfg(await getConfig()), setView('save'))} />;

  const effType = type || preview?.type || 'website';
  const t = TYPE_BY_ID[effType] || TYPE_BY_ID.website;
  const img = preview?.image || preview?.snapshot;
  const canSave = !!tab?.url && /^https?:/.test(tab.url);

  return (
    <div className="pop">
      <header>
        <img src="icons/icon-32.png" alt="" width={20} height={20} />
        <b>Recorte</b>
        <button className="link" onClick={() => setView('account')}>
          {user ? user.email : 'Entrar'}
        </button>
      </header>
      {!canSave ? (
        <p className="muted pad">Esta página não pode ser salva. Use o botão direito em um link ou imagem.</p>
      ) : status === 'saved' ? (
        <div className="saved">
          <span>✓</span>
          <p>Salvo no Recorte</p>
        </div>
      ) : (
        <div className="body">
          <div className="card">
            <div className="thumb" style={{ background: t.color + '22', color: t.color }}>
              {img ? <img src={img} alt="" referrerPolicy="no-referrer" /> : <span>{loading ? '…' : t.label[0]}</span>}
            </div>
            <div className="meta">
              <small style={{ color: t.color }}>{t.label}{preview?.site ? ` · ${preview.site}` : ''}</small>
              <p>{preview?.description || (loading ? 'Buscando prévia…' : tab?.url)}</p>
            </div>
          </div>
          {dup && <p className="warn">Esse link já está na sua biblioteca.</p>}
          <label>
            Título
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Nota
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional" />
          </label>
          <div className="two">
            <label>
              Pasta
              <select value={folderId} onChange={(e) => setFolderId(e.target.value)} disabled={!user}>
                <option value="">Sem pasta</option>
                {lib.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tipo
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">Auto ({TYPE_BY_ID[preview?.type || 'website']?.label})</option>
                {CONTENT_TYPES.map((ct) => (
                  <option key={ct.id} value={ct.id}>
                    {ct.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Tags
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="separe por vírgula" list="tags" disabled={!user} />
            <datalist id="tags">
              {lib.tags.map((tg) => (
                <option key={tg.id} value={tg.name} />
              ))}
            </datalist>
          </label>
          {status === 'error' && <p className="err">{error}</p>}
          <button className="primary" onClick={save} disabled={status === 'saving'}>
            {status === 'saving' ? 'Salvando…' : user ? 'Salvar no Recorte' : 'Abrir no Recorte'}
          </button>
          <p className="hint">Alt+Shift+S salva direto · botão direito salva links, imagens e trechos</p>
        </div>
      )}
    </div>
  );
}

function Account({ cfg, user, onDone }: { cfg: ExtConfig | null; user: { email?: string } | null | undefined; onDone: () => void }) {
  const [url, setUrl] = useState(cfg?.supabaseUrl || '');
  const [key, setKey] = useState(cfg?.supabaseKey || '');
  const [app, setApp] = useState(cfg?.appUrl || '');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');

  const saveCfg = async () => {
    await setConfig({ supabaseUrl: url.trim(), supabaseKey: key.trim(), appUrl: app.trim() });
    setMsg('Configuração salva.');
  };
  const login = async () => {
    await saveCfg();
    const sb = await getClient();
    if (!sb) return setMsg('Preencha o servidor Supabase.');
    const { error } = await sb.auth.signInWithPassword({ email, password: pass });
    if (error) return setMsg(error.message);
    onDone();
  };
  const logout = async () => {
    await (await getClient())?.auth.signOut();
    onDone();
  };

  return (
    <div className="pop">
      <header>
        <img src="icons/icon-32.png" alt="" width={20} height={20} />
        <b>Conta</b>
        <button className="link" onClick={onDone}>
          Voltar
        </button>
      </header>
      <div className="body">
        {user ? (
          <>
            <p>
              Conectado como <b>{user.email}</b>
            </p>
            <button onClick={logout}>Sair</button>
          </>
        ) : (
          <>
            <p className="muted">Use a mesma conta do app de Windows e do site.</p>
            <label>
              E-mail
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Senha
              <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} />
            </label>
            <button className="primary" onClick={login}>
              Entrar
            </button>
          </>
        )}
        <details open={!cfg?.supabaseUrl}>
          <summary>Servidor</summary>
          <label>
            URL do Supabase
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" />
          </label>
          <label>
            Chave anon
            <input value={key} onChange={(e) => setKey(e.target.value)} />
          </label>
          <label>
            Endereço do Recorte na web
            <input value={app} onChange={(e) => setApp(e.target.value)} placeholder="https://recorte-iota.vercel.app" />
          </label>
          <button onClick={saveCfg}>Salvar servidor</button>
        </details>
        {msg && <p className="hint">{msg}</p>}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
