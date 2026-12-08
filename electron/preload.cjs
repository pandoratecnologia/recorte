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
  onNavigate: (cb) => {
    const fn = (_e, hash) => cb(hash);
    ipcRenderer.on('navigate', fn);
    return () => ipcRenderer.removeListener('navigate', fn);
  },
});
