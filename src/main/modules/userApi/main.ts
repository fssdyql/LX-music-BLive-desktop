import { mainSend } from '@common/mainIpc'
import { BrowserWindow } from 'electron'
import fs from 'fs'
import path from 'node:path'
import { openDevTools as handleOpenDevTools } from '@main/utils'
import USER_API_RENDERER_EVENT_NAME from './rendererEvent/name'
import { getScript } from './utils'

// 🌟 多实例：每个已启用的自定义源脚本运行在各自独立的隐藏窗口中
const windows = new Map<string, Electron.BrowserWindow>()

let html: string | null = null
let dir: string | null = null

const denyEvents = [
  'will-navigate',
  'will-redirect',
  'will-attach-webview',
  'will-prevent-unload',
  'media-started-playing',
] as const


export const getProxy = () => {
  if (global.lx.appSetting['network.proxy.enable'] && global.lx.appSetting['network.proxy.host']) {
    return {
      host: global.lx.appSetting['network.proxy.host'],
      port: global.lx.appSetting['network.proxy.port'],
    }
  }
  const envProxy = envParams.cmdParams['proxy-server']
  if (envProxy) {
    if (envProxy && typeof envProxy == 'string') {
      const [host, port = ''] = envProxy.split(':')
      return {
        host,
        port,
      }
    }
  }
  return {
    host: '',
    port: '',
  }
}
const handleUpdateProxy = (keys: Array<keyof LX.AppSetting>) => {
  if (keys.includes('network.proxy.enable') || (global.lx.appSetting['network.proxy.enable'] && keys.some(k => k.startsWith('network.proxy.')))) {
    const proxy = getProxy()
    for (const id of windows.keys()) sendEvent(id, USER_API_RENDERER_EVENT_NAME.proxyUpdate, proxy)
  }
}

let proxyWatcherRegistered = false
const updateProxyWatcher = () => {
  if (windows.size > 0) {
    if (proxyWatcherRegistered) return
    proxyWatcherRegistered = true
    global.lx.event_app.on('updated_config', handleUpdateProxy)
  } else if (proxyWatcherRegistered) {
    proxyWatcherRegistered = false
    global.lx.event_app.off('updated_config', handleUpdateProxy)
  }
}

export const createWindow = async(userApi: LX.UserApi.UserApiInfo) => {
  await closeWindow(userApi.id)
  dir ??= process.env.NODE_ENV !== 'production' ? webpackUserApiPath : path.join(__dirname, 'userApi')

  if (!html) {
    // eslint-disable-next-line require-atomic-updates
    html = await fs.promises.readFile(path.join(dir, 'renderer/user-api.html'), 'utf8')
  }
  const preloadUrl = process.env.NODE_ENV !== 'production'
    ? `${path.join(__dirname, '../dist/user-api-preload.js')}`
    : `${path.join(__dirname, 'user-api-preload.js')}`

  /**
   * Initial window options
   */
  const browserWindow = new BrowserWindow({
    // enableRemoteModule: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    roundedCorners: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      // worldSafeExecuteJavaScript: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: false,

      // 🌟 多实例：各源脚本使用独立的内存 session，互不影响、可独立清理
      partition: `user-api-${userApi.id}`,

      spellcheck: false,
      autoplayPolicy: 'document-user-activation-required',
      enableWebSQL: false,
      disableDialogs: true,
      // nativeWindowOpen: false,
      webgl: false,
      images: false,

      preload: preloadUrl,
    },
  })

  for (const eventName of denyEvents) {
    // @ts-expect-error
    browserWindow.webContents.on(eventName, (event: Electron.Event) => {
      event.preventDefault()
    })
  }
  browserWindow.webContents.session.setPermissionRequestHandler((webContents, permission, resolve) => {
    if (webContents === browserWindow.webContents) {
      resolve(false)
      return
    }
    resolve(true)
  })
  browserWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' }
  })

  browserWindow.on('closed', () => {
    if (windows.get(userApi.id) === browserWindow) {
      windows.delete(userApi.id)
      updateProxyWatcher()
    }
  })

  windows.set(userApi.id, browserWindow)
  updateProxyWatcher()

  // console.log(html.replace('</body>', `<script>${userApi.script}</script></body>`))
  // const randomNum = Math.random().toString().substring(2, 10)
  await browserWindow.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html))
  // 隐藏窗口的 ready-to-show 可能早于 loadURL 完成；只把原脚本交给当前实例一次。
  const script = await getScript(userApi.id)
  if (windows.get(userApi.id) === browserWindow) sendEvent(userApi.id, USER_API_RENDERER_EVENT_NAME.initEnv, { ...userApi, script, proxy: getProxy() })
}

export const closeWindow = async(id: string) => {
  const browserWindow = windows.get(id)
  if (!browserWindow) return
  windows.delete(id)
  updateProxyWatcher()
  // 会话清理在部分环境下可能长时间不返回，超时后直接销毁窗口
  await Promise.race([
    Promise.all([
      browserWindow.webContents.session.clearAuthCache(),
      browserWindow.webContents.session.clearStorageData(),
      browserWindow.webContents.session.clearCache(),
    ]).catch(() => {}),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ])
  try {
    browserWindow.destroy()
  } catch (err) {
    console.error('destroy user api window failed:', err)
  }
}

export const closeAllWindows = async() => {
  await Promise.all([...windows.keys()].map(async id => closeWindow(id)))
}

// 🌟 通过事件来源的 webContents 定位是哪个源实例发来的消息
export const getApiIdFromWebContents = (webContents: Electron.WebContents): string | null => {
  for (const [id, win] of windows) {
    if (win.webContents === webContents) return id
  }
  return null
}

export const sendEvent = <T = any>(id: string, name: string, params?: T) => {
  const browserWindow = windows.get(id)
  if (!browserWindow) return
  mainSend(browserWindow, name, params)
}

export const openDevTools = (id?: string) => {
  const browserWindow = (id ? windows.get(id) : windows.values().next().value) ?? null
  if (!browserWindow) return
  handleOpenDevTools(browserWindow.webContents)
}
