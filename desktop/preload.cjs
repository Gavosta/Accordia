const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('accordiaDesktop', {
  isDesktop: true,
  platform: process.platform,
  openExternal: (url) => ipcRenderer.invoke('accordia:openExternal', url)
});
