// 预加载脚本：把受控的本地能力暴露给页面
// - window.qwenAgent：干活模式（工作区读写 + PowerShell + 紧急停止）
// - window.qwenHistory：历史对话文件夹读写（D:\豆包产物\本地千问\历史对话）
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qwenAgent', {
  workspace: () => ipcRenderer.invoke('agent:workspace'),
  list: (dir) => ipcRenderer.invoke('agent:list', dir),
  read: (p) => ipcRenderer.invoke('agent:read', p),
  write: (p, content) => ipcRenderer.invoke('agent:write', p, content),
  run: (command) => ipcRenderer.invoke('agent:run', command),
  kill: () => ipcRenderer.invoke('agent:kill')
});

contextBridge.exposeInMainWorld('qwenHistory', {
  load: () => ipcRenderer.invoke('history:load'),
  save: (payload) => ipcRenderer.invoke('history:save', payload),
  openDir: () => ipcRenderer.invoke('history:openDir')
});