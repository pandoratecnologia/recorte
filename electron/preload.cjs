const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recorte', {
  platform: 'windows',
  preview: (url) => ipcRenderer.invoke('preview', url),
  checkLink: (url) => ipcRenderer.invoke('check-link', url),
  readClipboard: () => ipcRenderer.invoke('read-clipboard'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  showItemInFolder: (p) => ipcRenderer.send('show-item', p),
  getOpenAtLogin: () => ipcRenderer.invoke('get-open-at-login'),
  setOpenAtLogin: (v) => ipcRenderer.invoke('set-open-at-login', v),
  closeQuick: () => ipcRenderer.send('close-quick'),
  openMain: (hash) => ipcRenderer.send('open-main', hash),
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  getClipboardHistory: () => ipcRenderer.invoke('clipboard:list'),
  copyClipboardItem: (id) => ipcRenderer.invoke('clipboard:copy', id),
  pinClipboardItem: (id) => ipcRenderer.invoke('clipboard:pin', id),
  deleteClipboardItem: (id) => ipcRenderer.invoke('clipboard:delete', id),
  clearClipboardHistory: (includePinned) => ipcRenderer.invoke('clipboard:clear', !!includePinned),
  setClipboardPaused: (paused) => ipcRenderer.invoke('clipboard:pause', !!paused),
  onClipboardHistory: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('clipboard-history', fn);
    return () => ipcRenderer.removeListener('clipboard-history', fn);
  },
  onQuickSave: (cb) => {
    const handled = new Set();
    const run = (p) => {
      if (!p || handled.has(p.id)) return;
      handled.add(p.id);
      ipcRenderer.invoke('quick-save:ack', p.id).catch(() => {});
      cb({ text: p.text, image: p.image });
    };
    const fn = (_e, payload) => run(payload);
    ipcRenderer.on('quick-save-clipboard', fn);
    // pedido feito enquanto a janela ainda carregava
    ipcRenderer.invoke('quick-save:pending').then(run).catch(() => {});
    return () => ipcRenderer.removeListener('quick-save-clipboard', fn);
  },
  getUpdateState: () => ipcRenderer.invoke('update:get'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onUpdateState: (cb) => {
    const fn = (_e, state) => cb(state);
    ipcRenderer.on('update-state', fn);
    return () => ipcRenderer.removeListener('update-state', fn);
  },
  onNavigate: (cb) => {
    const fn = (_e, hash) => cb(hash);
    ipcRenderer.on('navigate', fn);
    return () => ipcRenderer.removeListener('navigate', fn);
  },
});
