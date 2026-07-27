/**
 * 🌟 平台账号一键登录：应用内打开平台登录页，登录成功后自动抓取 Cookie 返回渲染进程
 *
 * 流程：
 *   1. 渲染进程传入 { source, url, domain, checkNames }
 *   2. 用独立 session 分区（account-login-<source>，应用运行期内复用）打开登录窗口
 *   3. 每 1.5s 轮询该分区的 Cookie，checkNames 任一命中（支持 * 前缀通配）即视为登录成功，
 *      自动关闭窗口并返回 Cookie 字符串
 *   4. 用户手动关闭窗口时，返回当前已有的 Cookie（可能未登录，由渲染进程校验）
 */
import { BrowserWindow, session } from 'electron'
import { mainHandle } from '@common/mainIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME } from '@common/ipcNames'

interface OpenLoginParams {
  source: string
  url: string
  /** 抓取 Cookie 的根域名（如 kugou.com） */
  domain: string
  /** 登录成功标志 Cookie 名，任一存在即视为已登录；以 * 结尾表示前缀匹配（如 Hm_Iuvt_*） */
  checkNames: string[]
  /**
   * 可选：扫码确认后需要页面重定向一次才会种下最终 Cookie 的平台（如 QQ 音乐），
   * 命中这些基础登录 Cookie（且 checkNames 尚未命中）时自动重载登录页一次以完成兑换
   */
  reloadCheckNames?: string[]
  /** 可选：页面加载完成后自动点击的登录入口 CSS 选择器（自动弹出登录框） */
  clickSelector?: string
}

interface LoginResult {
  success: boolean
  cookie: string
}

// 登录页用桌面版 Chrome UA，避免 Electron 默认 UA 被平台风控拦截
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const openedWindows = new Map<string, Electron.BrowserWindow>()

const matchName = (name: string, pattern: string): boolean => {
  return pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name == pattern
}

/** 读取分区内属于目标域名的全部 Cookie，拼为请求头格式字符串 */
const getDomainCookies = async(ses: Electron.Session, domain: string) => {
  const rootDomain = domain.replace(/^\./, '')
  const cookies = await ses.cookies.get({})
  const matched = cookies.filter(c => {
    const d = (c.domain ?? '').replace(/^\./, '')
    return d == rootDomain || d.endsWith(`.${rootDomain}`)
  })
  // 同名 Cookie（不同子域）只保留第一个
  const seen = new Set<string>()
  const parts: string[] = []
  for (const c of matched) {
    if (seen.has(c.name)) continue
    seen.add(c.name)
    parts.push(`${c.name}=${c.value}`)
  }
  return { cookie: parts.join('; '), names: [...seen] }
}

const openLoginWindow = async(params: OpenLoginParams): Promise<LoginResult> => {
  // 同平台重复点击时关掉旧窗口重新打开
  openedWindows.get(params.source)?.close()

  const ses = session.fromPartition(`account-login-${params.source}`)
  const win = new BrowserWindow({
    width: 1000,
    height: 700,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })
  openedWindows.set(params.source, win)
  // 登录过程中的弹窗（如第三方 OAuth）允许打开，并共享登录会话
  win.webContents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: {
      autoHideMenuBar: true,
      width: 540,
      height: 640,
      webPreferences: { session: ses, nodeIntegration: false, contextIsolation: true, sandbox: true },
    },
  }))
  win.webContents.setUserAgent(CHROME_UA)

  // 🌟 自动弹出登录框：首次页面加载完成后轮询等待登录入口出现并点击（SPA 渲染有延迟）
  if (params.clickSelector) {
    let clicked = false
    win.webContents.on('did-finish-load', () => {
      if (clicked) return
      clicked = true
      void win.webContents.executeJavaScript(`(() => {
        let count = 0
        const timer = setInterval(() => {
          const el = document.querySelector(${JSON.stringify(params.clickSelector)})
          if (el) {
            clearInterval(timer)
            el.click()
          } else if (++count > 20) clearInterval(timer)
        }, 500)
      })()`).catch(() => {})
    })
  }

  return new Promise<LoginResult>(resolve => {
    let resolved = false
    let reloaded = false
    let timer: NodeJS.Timeout | null = null
    const finish = (result: LoginResult) => {
      if (resolved) return
      resolved = true
      if (timer) clearInterval(timer)
      openedWindows.delete(params.source)
      resolve(result)
    }

    timer = setInterval(() => {
      void getDomainCookies(ses, params.domain).then(({ cookie, names }) => {
        if (resolved) return
        if (params.checkNames.some(p => names.some(n => matchName(n, p)))) {
          finish({ success: true, cookie })
          if (!win.isDestroyed()) win.close()
          return
        }
        // 🌟 扫码确认后卡在登录界面的平台（如 QQ 音乐）：检测到基础登录 Cookie 后
        //    自动重载登录页一次，触发页面兑换最终 Cookie（qqmusic_key 等）
        if (!reloaded && params.reloadCheckNames?.some(p => names.some(n => matchName(n, p)))) {
          reloaded = true
          if (!win.isDestroyed()) void win.loadURL(params.url).catch(() => {})
        }
      }).catch(() => {})
    }, 1500)

    win.on('closed', () => {
      // 手动关闭：把已有 Cookie 交回渲染进程校验（可能已登录但标志字段未覆盖到）
      void getDomainCookies(ses, params.domain)
        .then(({ cookie }) => { finish({ success: false, cookie }) })
        .catch(() => { finish({ success: false, cookie: '' }) })
    })

    win.loadURL(params.url).catch(() => {
      if (!win.isDestroyed()) win.close()
    })
  })
}

export default () => {
  mainHandle<OpenLoginParams, LoginResult>(WIN_MAIN_RENDERER_EVENT_NAME.account_login_open, async({ params }) => {
    return openLoginWindow(params)
  })
}
