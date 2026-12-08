// Recorte para Windows: janela principal, ícone na bandeja com captura rápida,
// atalho global, links recorte:// e prévias buscadas direto pelo app (sem CORS).

const { app, BrowserWindow, Tray, Menu, Notification, globalShortcut, ipcMain, clipboard, shell, protocol, net, nativeImage, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const DEV = process.argv.includes('--dev');
const DEV_URL = process.env.RECORTE_DEV_URL || 'http://localhost:5173';
const DIST = path.join(__dirname, '..', 'dist');
const QUICK_SHORTCUT = 'CommandOrControl+Shift+Space';
const DIRECT_SAVE_SHORTCUT = 'Alt+Shift+D';
const CLIPBOARD_SHORTCUT = 'Alt+Shift+V';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let main = null;
let quick = null;
let tray = null;
let quitting = false;
let previewMod = null;

const loadPreview = async () => (previewMod ||= await import(pathToFileURL(path.join(__dirname, '..', 'shared', 'preview.mjs')).href));
const appUrl = (hash = '') => (DEV ? `${DEV_URL}/${hash}` : `app://recorte/index.html${hash}`);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const link = argv.find((a) => a.startsWith('recorte://'));
    showMain(link ? hashFromLink(link) : undefined);
  });
}

// Só o app instalado registra recorte:// (o instalador também registra).
if (app.isPackaged) app.setAsDefaultProtocolClient('recorte');

function hashFromLink(link) {
  // recorte://clip/<id>  recorte://new?url=...  recorte://search?q=...
  const rest = link.replace(/^recorte:\/\/\/?/, '');
  return '#/' + rest;
}

function createMain() {
  main = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 380,
    minHeight: 520,
    title: 'Recorte',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#eef1ec',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: true },
  });
  main.loadURL(appUrl());
  main.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) main.show();
  });
  main.on('close', (e) => {
    // Fechar a janela deixa o app na bandeja, como um app de barra de menus.
    if (!quitting) {
      e.preventDefault();
      main.hide();
    }
  });
  main.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // "Verificar acesso ao site": abre dentro do app, sem a ponte do Recorte,
    // para os cookies da verificação ficarem na mesma sessão usada nas prévias.
    if (frameName === 'recorte-verify' && /^https?:/.test(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { preload: undefined, sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      };
    }
    // Anexos (imagens, PDFs) abertos a partir do armazenamento local.
    if (url.startsWith('blob:app://')) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: undefined, sandbox: true } } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  main.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://') && !url.startsWith(DEV_URL)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
}

function showMain(hash) {
  if (!main) createMain();
  if (hash) main.webContents.send('navigate', hash);
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

function createQuick() {
  quick = new BrowserWindow({
    width: 400,
    height: 540,
    show: false,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#f6f7f4',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  quick.loadURL(appUrl('#/quick'));
  quick.on('blur', () => quick && !quick.webContents.isDevToolsOpened() && quick.hide());
  quick.on('closed', () => (quick = null));
}

function toggleQuick() {
  if (!quick) createQuick();
  if (quick.isVisible()) return quick.hide();
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { x, y, width, height } = display.workArea;
  const [w, h] = quick.getSize();
  // Perto da bandeja (canto inferior direito) quando aberto pelo ícone; senão, no centro da tela.
  const fromTray = tray && Math.abs(cursor.y - (y + height)) < 80;
  const px = fromTray ? Math.min(cursor.x - w / 2, x + width - w - 8) : x + (width - w) / 2;
  const py = fromTray ? y + height - h - 8 : y + Math.round(height * 0.18);
  quick.setPosition(Math.round(px), Math.round(py));
  quick.reload();
  quick.show();
  quick.focus();
}

function trayMenu() {
  const update =
    updateState.status === 'ready'
      ? { label: `Reiniciar e atualizar para a versão ${updateState.version}`, click: installUpdate }
      : updateState.status === 'downloading'
        ? { label: `Baixando atualização… ${updateState.progress}%`, enabled: false }
        : { label: 'Procurar atualizações', enabled: updateState.status !== 'unsupported' && updateState.status !== 'checking', click: () => checkForUpdates() };
  return Menu.buildFromTemplate([
    { label: 'Captura rápida', accelerator: QUICK_SHORTCUT, click: toggleQuick },
    { label: 'Salvar da área de transferência', accelerator: DIRECT_SAVE_SHORTCUT, click: triggerDirectSave },
    { label: 'Histórico do clipboard', accelerator: CLIPBOARD_SHORTCUT, click: () => showMain('#/clipboard') },
    { type: 'separator' },
    { label: 'Abrir o Recorte', click: () => showMain() },
    { label: 'Novo clipe', click: () => showMain('#/new') },
    { label: 'Buscar', click: () => showMain('#/search') },
    { type: 'separator' },
    {
      label: 'Abrir ao iniciar o Windows',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
    },
    {
      label: clipPaused ? 'Retomar histórico do clipboard' : 'Pausar histórico do clipboard',
      click: () => setClipboardPaused(!clipPaused),
    },
    update,
    { type: 'separator' },
    { label: `Recorte ${app.getVersion()}`, enabled: false },
    { label: 'Sair', click: () => ((quitting = true), app.quit()) },
  ]);
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
  tray.setToolTip('Recorte: clique para capturar');
  tray.on('click', toggleQuick);
  tray.setContextMenu(trayMenu());
}

// ---------- atualizações ----------
// O app procura versões novas na página de releases do GitHub, baixa em segundo
// plano e avisa a interface. A instalação só acontece quando a pessoa pede
// (ou ao sair do app, se a atualização já estiver baixada).

const UPDATE_EVERY_MS = 4 * 60 * 60 * 1000;
let updater = null;
let updateState = { status: 'idle', current: app.getVersion(), version: null, progress: 0, error: null, checkedAt: null };

function logUpdate(line) {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'atualizacoes.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* sem log */
  }
}

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('update-state', updateState);
  if (tray) tray.setContextMenu(trayMenu());
}

function friendlyUpdateError(err) {
  const msg = String(err?.message || err || '');
  logUpdate(`erro: ${msg.split('\n')[0]}`);
  if (/ENOTFOUND|ETIMEDOUT|ECONNRE|EAI_AGAIN|net::ERR_(INTERNET|NAME|CONNECTION|NETWORK|TIMED)/i.test(msg)) return 'Sem conexão com a internet.';
  if (/404|latest\.yml/i.test(msg)) return 'Nenhuma versão publicada para atualização automática.';
  return 'Não consegui procurar atualizações agora.';
}

function initUpdater() {
  if (!app.isPackaged) return setUpdateState({ status: 'unsupported' });
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (err) {
    logUpdate(`electron-updater indisponível: ${err}`);
    return setUpdateState({ status: 'unsupported' });
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = { info: (m) => logUpdate(String(m)), warn: (m) => logUpdate(`aviso: ${m}`), error: (m) => logUpdate(`erro: ${m}`), debug: () => {} };
  updater.on('checking-for-update', () => setUpdateState({ status: 'checking', error: null }));
  updater.on('update-not-available', () => setUpdateState({ status: 'latest', checkedAt: Date.now() }));
  updater.on('update-available', (info) => setUpdateState({ status: 'downloading', version: info.version, progress: 0, checkedAt: Date.now() }));
  updater.on('download-progress', (p) => setUpdateState({ status: 'downloading', progress: Math.max(0, Math.min(99, Math.round(p.percent || 0))) }));
  updater.on('update-downloaded', (info) => {
    setUpdateState({ status: 'ready', version: info.version, progress: 100 });
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Atualização do Recorte pronta', body: `A versão ${info.version} foi baixada. Clique em Atualizar no app para reiniciar.` });
      n.on('click', () => showMain());
      n.show();
    }
  });
  updater.on('error', (err) => setUpdateState({ status: 'error', error: friendlyUpdateError(err) }));
  setTimeout(() => checkForUpdates(), 8000);
  setInterval(() => checkForUpdates(), UPDATE_EVERY_MS);
}

async function checkForUpdates() {
  if (!updater || ['checking', 'downloading', 'ready'].includes(updateState.status)) return updateState;
  try {
    await updater.checkForUpdates();
  } catch (err) {
    setUpdateState({ status: 'error', error: friendlyUpdateError(err) });
  }
  return updateState;
}

function installUpdate() {
  if (!updater || updateState.status !== 'ready') return;
  quitting = true;
  // Instala sem perguntas e abre o Recorte de novo no fim.
  setImmediate(() => updater.quitAndInstall(true, true));
}

// ---------- histórico do clipboard ----------
// Monitora o que é copiado no Windows em segundo plano, deduplica, persiste em disco
// e notifica a janela principal em tempo real.

const CLIP_LIMIT = 150;
const CLIP_IMAGE_LIMIT = 30; // imagens viram data URL; limita para o arquivo não crescer demais
let clipItems = [];
let clipPaused = false;
let lastClipSig = '';
let clipSaveTimer = null;

function clipFile() {
  return path.join(app.getPath('userData'), 'clipboard-history.json');
}

function classifyClipboardText(text) {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return 'link';
  if (/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]+\)|hsla?\([^)]+\))$/i.test(t)) return 'color';
  if (t.includes('\n') && /([{};]|=>|\b(function|const|let|var|import|export|SELECT|class|def|return)\b|<\/?[a-z]+>)/i.test(t)) return 'code';
  return 'text';
}

function sha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

let imageTick = 0;
let lastFormats = '';

/** Assinatura da imagem inteira (poucos ms mesmo em telas grandes; roda no máximo a cada ~1,6 s). */
function imageSignature(img) {
  return sha1(img.toBitmap());
}

function loadClipboardHistory() {
  try {
    const raw = JSON.parse(fs.readFileSync(clipFile(), 'utf8'));
    if (Array.isArray(raw?.items)) clipItems = raw.items.slice(0, CLIP_LIMIT + 50);
    clipPaused = !!raw?.paused;
  } catch {
    clipItems = [];
  }
}

function saveClipboardHistory() {
  if (clipSaveTimer) clearTimeout(clipSaveTimer);
  clipSaveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(clipFile(), JSON.stringify({ paused: clipPaused, items: clipItems }), 'utf8');
    } catch {
      /* sem permissão ou disco cheio */
    }
  }, 400);
}

function broadcastClipboard() {
  const payload = { items: clipItems, paused: clipPaused };
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('clipboard-history', payload);
  if (tray) tray.setContextMenu(trayMenu());
}

function setClipboardPaused(paused) {
  // Ao retomar, marca o conteúdo atual como já visto: o que foi copiado durante a pausa
  // (uma senha, por exemplo) não entra no histórico.
  if (clipPaused && !paused) captureCurrentClipboard(true);
  clipPaused = !!paused;
  saveClipboardHistory();
  broadcastClipboard();
  return { items: clipItems, paused: clipPaused };
}

/**
 * Gerenciadores de senha (1Password, Bitwarden, KeePass...) marcam o que copiam para ficar
 * fora de históricos. Respeita as mesmas marcas que o histórico do Windows (Win+V) respeita.
 */
function isSensitiveClipboard() {
  if (process.platform !== 'win32') return false;
  try {
    const formats = clipboard.availableFormats();
    const has = (f) => formats.includes(f) || clipboard.has(f);
    if (has('ExcludeClipboardContentFromMonitorProcessing') || has('Clipboard Viewer Ignore')) return true;
    for (const f of ['CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']) {
      if (!has(f)) continue;
      const buf = clipboard.readBuffer(f);
      if (buf.length >= 4 && buf.readUInt32LE(0) === 0) return true;
    }
  } catch {
    /* sem como verificar: segue normalmente */
  }
  return false;
}

function pruneClipboard() {
  const pinned = clipItems.filter((x) => x.pinned);
  let images = 0;
  const rest = clipItems
    .filter((x) => !x.pinned)
    .filter((x) => x.kind !== 'image' || ++images <= CLIP_IMAGE_LIMIT)
    .slice(0, CLIP_LIMIT);
  clipItems = [...pinned, ...rest].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

function captureCurrentClipboard(seedOnly = false) {
  if (clipPaused && !seedOnly) return;
  try {
    if (isSensitiveClipboard()) {
      lastClipSig = 'sensitive';
      return;
    }
    const rawText = clipboard.readText() || '';
    const trimmed = rawText.trim();
    if (trimmed) {
      lastFormats = '';
      const text = rawText.slice(0, 50000);
      const sig = 't:' + sha1(text);
      if (sig === lastClipSig) return;
      lastClipSig = sig;
      if (seedOnly) return;
      const now = new Date().toISOString();
      const idx = clipItems.findIndex((x) => x.kind !== 'image' && x.text === text);
      if (idx >= 0) {
        clipItems[idx] = { ...clipItems[idx], updatedAt: now, count: (clipItems[idx].count || 1) + 1 };
      } else {
        clipItems.unshift({
          id: crypto.randomUUID(),
          kind: classifyClipboardText(text),
          text,
          image: null,
          pinned: false,
          createdAt: now,
          updatedAt: now,
          count: 1,
        });
      }
      pruneClipboard();
      saveClipboardHistory();
      broadcastClipboard();
      return;
    }

    // Imagens custam caro para ler (dezenas de MB por leitura). Só olha quando a lista de formatos
    // mudou ou a cada ~1,6 s, em vez de a cada 800 ms.
    const formats = clipboard.availableFormats().join('|');
    imageTick = (imageTick + 1) % 2;
    if (!/image|bitmap|png|dib/i.test(formats)) {
      lastFormats = formats;
      return;
    }
    if (!seedOnly && formats === lastFormats && imageTick !== 0) return;
    lastFormats = formats;
    const img = clipboard.readImage();
    if (!img.isEmpty()) {
      const size = img.getSize();
      const sig = 'i:' + size.width + 'x' + size.height + ':' + imageSignature(img);
      if (sig === lastClipSig) return;
      lastClipSig = sig;
      if (seedOnly) return;
      const resized = size.width > 960 ? img.resize({ width: 960 }) : img;
      const dataUrl = `data:image/jpeg;base64,${resized.toJPEG(82).toString('base64')}`;
      const now = new Date().toISOString();
      const idx = clipItems.findIndex((x) => x.kind === 'image' && x.image === dataUrl);
      if (idx >= 0) {
        clipItems[idx] = { ...clipItems[idx], updatedAt: now, count: (clipItems[idx].count || 1) + 1 };
      } else {
        clipItems.unshift({
          id: crypto.randomUUID(),
          kind: 'image',
          text: '',
          image: dataUrl,
          width: size.width,
          height: size.height,
          pinned: false,
          createdAt: now,
          updatedAt: now,
          count: 1,
        });
      }
      pruneClipboard();
      saveClipboardHistory();
      broadcastClipboard();
    }
  } catch {
    /* clipboard ocupado por outro app no Windows */
  }
}

function startClipboardWatcher() {
  loadClipboardHistory();
  // Captura o conteúdo atual já na partida sem duplicar se já estiver no histórico.
  captureCurrentClipboard(false);
  setInterval(() => captureCurrentClipboard(false), 800);
}

let pendingQuickSave = null;

function triggerDirectSave() {
  if (isSensitiveClipboard()) {
    if (Notification.isSupported()) new Notification({ title: 'Recorte', body: 'O conteúdo copiado veio de um gerenciador de senhas e não foi salvo.' }).show();
    return;
  }
  if (!main) createMain();
  const text = (clipboard.readText() || '').trim();
  const img = clipboard.readImage();
  const image = !text && !img.isEmpty() ? img.toDataURL() : null;
  if (!text && !image) {
    if (Notification.isSupported()) new Notification({ title: 'Recorte', body: 'Nada copiado na área de transferência para salvar.' }).show();
    return;
  }
  // Guarda o pedido até o app confirmar o recebimento: se a janela ainda está abrindo,
  // o app busca o pedido pendente quando se inscreve.
  pendingQuickSave = { id: crypto.randomUUID(), text, image };
  main.webContents.send('quick-save-clipboard', pendingQuickSave);
}

// ---------- IPC ----------

ipcMain.handle('preview', async (_e, url) => (await loadPreview()).fetchPreview(String(url)));
ipcMain.handle('check-link', async (_e, url) => (await loadPreview()).checkLink(String(url)));
ipcMain.handle('read-clipboard', () => {
  const image = clipboard.readImage();
  return { text: clipboard.readText(), image: image.isEmpty() ? null : image.toDataURL(), files: [] };
});
ipcMain.handle('quick-save:pending', () => pendingQuickSave);
ipcMain.handle('quick-save:ack', (_e, id) => {
  if (pendingQuickSave?.id === id) pendingQuickSave = null;
});
ipcMain.handle('clipboard:list', () => ({ items: clipItems, paused: clipPaused }));
ipcMain.handle('clipboard:copy', (_e, id) => {
  const item = clipItems.find((x) => x.id === id);
  if (!item) return false;
  if (item.kind === 'image' && item.image) {
    const img = nativeImage.createFromDataURL(item.image);
    clipboard.writeImage(img);
  } else {
    clipboard.writeText(item.text);
  }
  // Lê de volta o que foi escrito para não registrar a própria cópia como item novo.
  captureCurrentClipboard(true);
  item.updatedAt = new Date().toISOString();
  item.count = (item.count || 1) + 1;
  pruneClipboard();
  saveClipboardHistory();
  broadcastClipboard();
  return true;
});
ipcMain.handle('clipboard:pin', (_e, id) => {
  const item = clipItems.find((x) => x.id === id);
  if (item) {
    item.pinned = !item.pinned;
    pruneClipboard();
    saveClipboardHistory();
    broadcastClipboard();
  }
  return { items: clipItems, paused: clipPaused };
});
ipcMain.handle('clipboard:delete', (_e, id) => {
  clipItems = clipItems.filter((x) => x.id !== id);
  saveClipboardHistory();
  broadcastClipboard();
  return { items: clipItems, paused: clipPaused };
});
ipcMain.handle('clipboard:clear', (_e, includePinned) => {
  clipItems = includePinned ? [] : clipItems.filter((x) => x.pinned);
  saveClipboardHistory();
  broadcastClipboard();
  return { items: clipItems, paused: clipPaused };
});
ipcMain.handle('clipboard:pause', (_e, paused) => setClipboardPaused(paused));
ipcMain.on('notify', (_e, title, body) => {
  if (Notification.isSupported()) {
    const n = new Notification({ title: String(title || 'Recorte'), body: String(body || '') });
    n.on('click', () => showMain());
    n.show();
  }
});
ipcMain.on('open-external', (_e, url) => /^(https?|mailto):/.test(String(url)) && shell.openExternal(String(url)));
ipcMain.on('show-item', (_e, p) => shell.showItemInFolder(String(p)));
ipcMain.handle('get-open-at-login', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('set-open-at-login', (_e, v) => {
  app.setLoginItemSettings({ openAtLogin: !!v, args: ['--hidden'] });
  return app.getLoginItemSettings().openAtLogin;
});
ipcMain.on('close-quick', () => quick?.hide());
ipcMain.handle('update:get', () => updateState);
ipcMain.handle('update:check', () => checkForUpdates());
ipcMain.on('update:install', () => installUpdate());
ipcMain.on('open-main', (_e, hash) => {
  quick?.hide();
  showMain(typeof hash === 'string' ? hash : undefined);
});

// ---------- ciclo de vida ----------

app.whenReady().then(() => {
  // As prévias usam a rede do Electron (mesma sessão e cookies da janela de verificação).
  globalThis.fetch = (input, init) => net.fetch(input, init);

  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (!file.startsWith(DIST)) return new Response('Proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).href);
  });

  Menu.setApplicationMenu(null);
  createMain();
  createTray();
  // Outro app pode já usar a mesma combinação; avisa em vez de falhar em silêncio.
  const failed = [
    [QUICK_SHORTCUT, toggleQuick],
    [DIRECT_SAVE_SHORTCUT, triggerDirectSave],
    [CLIPBOARD_SHORTCUT, () => showMain('#/clipboard')],
  ]
    .filter(([accel, fn]) => {
      try {
        return !globalShortcut.register(accel, fn);
      } catch {
        return true;
      }
    })
    .map(([accel]) => accel);
  if (failed.length && Notification.isSupported()) {
    new Notification({ title: 'Recorte', body: `Atalho em uso por outro programa: ${failed.join(', ')}. Feche o outro app ou reinicie o Recorte.` }).show();
  }
  startClipboardWatcher();
  initUpdater();

  const link = process.argv.find((a) => a.startsWith('recorte://'));
  if (link) main.webContents.once('did-finish-load', () => main.webContents.send('navigate', hashFromLink(link)));
});

app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());
