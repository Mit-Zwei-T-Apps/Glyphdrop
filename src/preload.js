'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  state: () => ipcRenderer.invoke('state'),
  record: () => ipcRenderer.invoke('record'),
  save: (changes) => ipcRenderer.invoke('save', changes),
  onRecorded: (fn) => ipcRenderer.on('recorded', (_event, state) => fn(state)),
  onPreview: (fn) => ipcRenderer.on('preview', (_event, preview) => fn(preview))
});
