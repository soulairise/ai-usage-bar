'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  refresh: () => ipcRenderer.invoke('refresh'),
  setEnabled: (id, on) => ipcRenderer.invoke('set-enabled', id, on),
  setLogin: (on) => ipcRenderer.invoke('set-login', on),
  quit: () => ipcRenderer.invoke('quit'),
  resize: (h) => ipcRenderer.send('resize', h),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
});
