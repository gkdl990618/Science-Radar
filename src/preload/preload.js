'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['data', 'status', 'translations', 'settings', 'env', 'open-settings', 'bm-abstract'];

contextBridge.exposeInMainWorld('sr', {
  init: () => ipcRenderer.invoke('init'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  refresh: opts => ipcRenderer.invoke('refresh', opts || {}),
  translate: (ids, opts) => ipcRenderer.invoke('translate', ids, opts || {}),
  markSeen: ids => ipcRenderer.send('seen', ids),
  open: url => ipcRenderer.send('open', url),
  openDataFolder: () => ipcRenderer.send('open-data-folder'),
  hide: () => ipcRenderer.send('win:hide'),
  setSize: (w, h) => ipcRenderer.send('win:size', w, h),
  getBounds: () => ipcRenderer.invoke('win:bounds'),
  quit: () => ipcRenderer.send('quit'),
  bmSave: data => ipcRenderer.send('bm:save', data),
  peekShow: payload => ipcRenderer.send('peek:show', payload),
  peekHide: () => ipcRenderer.send('peek:hide'),
  peekPrefetch: item => ipcRenderer.send('peek:prefetch', item),
  on: (channel, fn) => {
    if (!EVENTS.includes(channel)) return;
    ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  },
});
