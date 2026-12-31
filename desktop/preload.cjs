const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('accordiaDesktop', {
  isDesktop: true,
  platform: process.platform,
  openExternal: (url) => ipcRenderer.invoke('accordia:openExternal', url),
  getDesktopInfo: () => ipcRenderer.invoke('accordia:getDesktopInfo'),
  installWebBundle: (options) => ipcRenderer.invoke('accordia:installWebBundle', options),
  resetToBuiltInBundle: () => ipcRenderer.invoke('accordia:resetOtaBundle'),
  reloadApp: () => ipcRenderer.invoke('accordia:reloadApp'),
  toggleMaximize: () => ipcRenderer.invoke('accordia:toggleMaximize'),
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('accordia:updateProgress', listener);
    return () => ipcRenderer.removeListener('accordia:updateProgress', listener);
  }
});
