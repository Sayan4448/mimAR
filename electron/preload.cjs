const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  link: () => ipcRenderer.invoke('link'),
  onIncoming: f => { ipcRenderer.on('incoming', (_, v) => f(v)); },
  onPhone: f => { ipcRenderer.on('phone', () => f()); },
});
