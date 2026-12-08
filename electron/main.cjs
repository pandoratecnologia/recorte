// Recorte para Windows: janela principal, ícone na bandeja com captura rápida,
// atalho global, links recorte:// e prévias buscadas direto pelo app (sem CORS).

const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, clipboard, shell, protocol, net, nativeImage, screen } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEV = process.argv.includes('--dev');
const DEV_URL = process.env.RECORTE_DEV_URL || 'http://localhost:5173';
const DIST = path.join(__dirname, '..', 'dist');
const QUICK_SHORTCUT = 'CommandOrControl+Shift+Space';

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
    backgroundColor: '#f6f1e7',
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
    backgroundColor: '#fbf8f1',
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

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
  tray.setToolTip('Recorte: clique para capturar');
  tray.on('click', toggleQuick);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Captura rápida', accelerator: QUICK_SHORTCUT, click: toggleQuick },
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
      { type: 'separator' },
      { label: 'Sair', click: () => ((quitting = true), app.quit()) },
    ]),
  );
}

// ---------- IPC ----------

ipcMain.handle('preview', async (_e, url) => (await loadPreview()).fetchPreview(String(url)));
ipcMain.handle('check-link', async (_e, url) => (await loadPreview()).checkLink(String(url)));
ipcMain.handle('read-clipboard', () => {
  const image = clipboard.readImage();
  return { text: clipboard.readText(), image: image.isEmpty() ? null : image.toDataURL(), files: [] };
});
ipcMain.on('open-external', (_e, url) => /^(https?|mailto):/.test(String(url)) && shell.openExternal(String(url)));
ipcMain.on('show-item', (_e, p) => shell.showItemInFolder(String(p)));
ipcMain.handle('get-open-at-login', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('set-open-at-login', (_e, v) => {
  app.setLoginItemSettings({ openAtLogin: !!v, args: ['--hidden'] });
  return app.getLoginItemSettings().openAtLogin;
});
ipcMain.on('close-quick', () => quick?.hide());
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
  globalShortcut.register(QUICK_SHORTCUT, toggleQuick);

  const link = process.argv.find((a) => a.startsWith('recorte://'));
  if (link) main.webContents.once('did-finish-load', () => main.webContents.send('navigate', hashFromLink(link)));
});

app.on('before-quit', () => (quitting = true));
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());
