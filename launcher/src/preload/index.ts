import { contextBridge, ipcRenderer } from 'electron'

const on = (channel: string) => (cb: (data: any) => void) => {
  ipcRenderer.on(channel, (_e, data) => cb(data))
}

const api = {
  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  config: () => ipcRenderer.invoke('config'),
  restore: () => ipcRenderer.invoke('account:restore'),
  login: () => ipcRenderer.invoke('account:login'),
  logout: () => ipcRenderer.invoke('account:logout'),
  status: () => ipcRenderer.invoke('server:status'),
  content: () => ipcRenderer.invoke('content'),
  modpack: () => ipcRenderer.invoke('modpack:list'),
  verifyModpack: () => ipcRenderer.invoke('modpack:verify'),
  catalog: () => ipcRenderer.invoke('cosmetics:catalog'),
  apiPing: () => ipcRenderer.invoke('api:ping'),
  me: () => ipcRenderer.invoke('api:me'),
  players: () => ipcRenderer.invoke('api:players'),
  openCase: (req: { door: string } | { bonus: string }) => ipcRenderer.invoke('api:open', req),
  equip: (slot: string, item: string | null) => ipcRenderer.invoke('api:equip', slot, item),
  claimSecret: (id: string) => ipcRenderer.invoke('api:secret', id),
  grant: (player: string, caseId: string, count: number) => ipcRenderer.invoke('api:grant', player, caseId, count),
  give: (player: string, item: string) => ipcRenderer.invoke('api:give', player, item),
  pausedList: () => ipcRenderer.invoke('api:paused'),
  unpause: (player: string) => ipcRenderer.invoke('api:unpause', player),
  chatSignIn: () => ipcRenderer.invoke('chat:signIn'),
  copy: (text: string) => ipcRenderer.invoke('clipboard:write', text),
  music: () => ipcRenderer.invoke('music:list'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s: unknown) => ipcRenderer.invoke('settings:set', s),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  openLogs: () => ipcRenderer.invoke('folder:logs'),
  getLog: () => ipcRenderer.invoke('log:get'),
  launch: () => ipcRenderer.invoke('game:launch'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  updateState: () => ipcRenderer.invoke('update:state'),
  onStep: on('launch:step'),
  onProgress: on('launch:progress'),
  onStarted: on('launch:started'),
  onClosed: on('launch:closed'),
  onLog: on('game:log'),
  onUpdateState: on('update:state'),
  onMaximized: on('win:maximized'),
  onTampered: on('guard:tampered')
}

contextBridge.exposeInMainWorld('ml', api)
export type Api = typeof api
