const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  theme: dark => ipcRenderer.send('theme', dark),
  blend: (glb, name) => ipcRenderer.invoke('blend', glb, name),
  pickBlender: () => ipcRenderer.invoke('pickBlender'),
  update: () => ipcRenderer.invoke('update'),
  install: () => ipcRenderer.invoke('install'),
  link: () => ipcRenderer.invoke('link'),
  onIncoming: f => { ipcRenderer.on('incoming', (_, v) => f(v)); },
  onPhone: f => { ipcRenderer.on('phone', () => f()); },
});
