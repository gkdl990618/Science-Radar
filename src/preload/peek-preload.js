'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('peek', {
  on: (channel, fn) => {
    if (channel !== 'data') return;
    ipcRenderer.on('peek:data', (_e, d) => fn(d));
  },
  size: (token, h) => ipcRenderer.send('peek:size', token, h),
});
