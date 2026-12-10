const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadAvailableUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  installFromFile: () => ipcRenderer.invoke('updater:install-from-file'),
  signInWithSystemBrowser: (options) => ipcRenderer.invoke('auth:google-external', options),
  getFeedUrl: () => ipcRenderer.invoke('updater:get-feed-url'),
  setFeedUrl: (url) => ipcRenderer.invoke('updater:set-feed-url', url),
  onUpdateStatus: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  },
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  maximizeWindow: () => ipcRenderer.send('window:maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
});
