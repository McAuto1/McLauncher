import { contextBridge, ipcRenderer } from 'electron'

const on = (channel: string) => (cb: (data: any) => void) => {
  ipcRenderer.on(channel, (_e, data) => cb(data))
}

const api = {
  minimize: () => ipcRenderer.invoke('win:minimize'),
  close: () => ipcRenderer.invoke('win:close'),
  config: () => ipcRenderer.invoke('config'),
  restore: () => ipcRenderer.invoke('account:restore'),
  login: () => ipcRenderer.invoke('account:login'),
  logout: () => ipcRenderer.invoke('account:logout'),
  status: () => ipcRenderer.invoke('server:status'),
  content: () => ipcRenderer.invoke('content'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s: unknown) => ipcRenderer.invoke('settings:set', s),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  launch: () => ipcRenderer.invoke('game:launch'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onStep: on('launch:step'),
  onProgress: on('launch:progress'),
  onStarted: on('launch:started'),
  onClosed: on('launch:closed'),
  onUpdate: on('update:ready')
}

contextBridge.exposeInMainWorld('ml', api)
export type Api = typeof api
