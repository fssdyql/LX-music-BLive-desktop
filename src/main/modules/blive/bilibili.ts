// 哔哩哔哩网页登录辅助：从内嵌网页会话读取 Cookie、查询登录状态、按主播 UID 定位直播间
import { app, session } from 'electron'
import https from 'node:https'

export const BILIBILI_PARTITION = 'persist:bilibili'
export const DOUYIN_PARTITION = 'persist:douyin'

// ============ 直播间页导航锁 ============
// undefined = 跟随设置（已配置直播间号即锁定），null = 显式解锁（重新登录时用）
let lockedRoomId: string | null | undefined

const getLockedRoomId = (): string | null => {
  if (lockedRoomId !== undefined) return lockedRoomId
  return global.lx.appSetting['blive.roomId'] || null
}

// 锁定/解锁直播间页的页面跳转（定位到直播间后无法再跳转到其他网页）
export const setRoomLock = (roomId: string | null) => {
  lockedRoomId = roomId
}

let isGuardRegistered = false
// 内嵌哔哩哔哩网页的导航守卫：禁止弹出新窗口；已定位直播间后禁止跳转到直播间以外的页面
export const registerWebviewGuard = () => {
  if (isGuardRegistered) return
  isGuardRegistered = true
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() != 'webview') return
    const partition = contents.session == session.fromPartition(BILIBILI_PARTITION)
      ? BILIBILI_PARTITION
      : contents.session == session.fromPartition(DOUYIN_PARTITION) ? DOUYIN_PARTITION : null
    if (!partition) return
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    if (partition != BILIBILI_PARTITION) return
    contents.on('will-navigate', (event, url) => {
      const roomId = getLockedRoomId()
      if (!roomId) return
      // 登录页（含扫码登录后的跳转）始终放行，否则"重新登录"按钮会失效
      if (/^https:\/\/(?:[\w-]+\.)*bilibili\.com\/(?:login|passport)/.test(url)) return
      // 用路径段精确匹配房间号，避免 123 匹配到 123456
      if (!new RegExp(`^https://live\\.bilibili\\.com/${roomId}(?:[/?#]|$)`).test(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url) => {
      // 服务端重定向放宽到直播间域内（短房间号会被重定向到真实房间号）
      if (getLockedRoomId() && !/^https:\/\/live\.bilibili\.com\/(?:blanc\/)?\d+/.test(url)) event.preventDefault()
    })
  })
}

const httpGet = async(url: string, headers: Record<string, string>): Promise<any> => {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', ...headers }, timeout: 10000 }, (res) => {
      let data = ''
      res.on('data', (chunk) => { data += chunk })
      res.on('end', () => {
        try {
          resolve(JSON.parse(data))
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)))
        }
      })
    })
    req.on('error', reject)
    req.on('timeout', () => {
      req.destroy(new Error('timeout'))
    })
  })
}

// 读取内嵌哔哩哔哩网页的登录 Cookie（JSON 数组格式，与 LX-BLive 的 cookie 格式兼容）
// 注意：不能给 cookies.get 传裸域名过滤 —— 站点的 Cookie 多以 `.bilibili.com` 落库，
// 传 'bilibili.com' 会全部匹配不到（同 winMain/rendererEvent/accountLogin.ts 的做法）。
export const getWebCookies = async(): Promise<Array<{ name: string, value: string }>> => {
  const ses = session.fromPartition(BILIBILI_PARTITION)
  // account 子域名（passport/account/message 等）也要一并取回，否则登录态不完整
  const domains = ['bilibili.com', 'passport.bilibili.com', 'account.bilibili.com', 'message.bilibili.com', 'api.bilibili.com', 'live.bilibili.com']
  const tasks = [ses.cookies.get({})]
  for (const domain of domains) tasks.push(ses.cookies.get({ domain }).catch(() => [] as Electron.Cookie[]))
  const lists = await Promise.all(tasks)
  const map = new Map<string, { name: string, value: string }>()
  for (const list of lists) {
    for (const c of list ?? []) {
      const d = (c.domain ?? '').replace(/^\./, '')
      if (d != 'bilibili.com' && !d.endsWith('.bilibili.com')) continue
      // 同名 Cookie 以先出现的（更精确域）为准
      if (!map.has(c.name)) map.set(c.name, { name: c.name, value: c.value })
    }
  }
  // 排序保证同一份 Cookie 集合每次序列化结果一致（渲染层据此判断是否需要回写）
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// 🌟 清除内嵌哔哩哔哩网页会话缓存的 Cookie（配合设置页的"清除 Cookie"按钮，防止清除后被自动同步回填）
export const clearWebCookies = async(): Promise<void> => {
  const ses = session.fromPartition(BILIBILI_PARTITION)
  await ses.clearStorageData({ storages: ['cookies'] })
}

const cookiesToString = (cookies: Array<{ name: string, value: string }>): string => {
  return cookies.map(c => `${c.name}=${c.value}`).join('; ')
}

// 查询当前网页会话的登录状态
export const getLoginStatus = async(): Promise<{ isLogin: boolean, uname: string, mid: string, cookies: Array<{ name: string, value: string }> }> => {
  const cookies = await getWebCookies()
  if (!cookies.some(c => c.name == 'SESSDATA')) return { isLogin: false, uname: '', mid: '', cookies: [] }
  const res = await httpGet('https://api.bilibili.com/x/web-interface/nav', { Cookie: cookiesToString(cookies) })
  if (res.code !== 0 || !res.data?.isLogin) return { isLogin: false, uname: '', mid: '', cookies: [] }
  return { isLogin: true, uname: res.data.uname as string, mid: String(res.data.mid), cookies }
}

// 按主播 UID 查询直播间号
export const getRoomIdByUid = async(uid: string): Promise<string> => {
  const cookies = await getWebCookies()
  const res = await httpGet(`https://api.live.bilibili.com/room/v1/Room/getRoomInfoOld?mid=${encodeURIComponent(uid)}`, cookies.length ? { Cookie: cookiesToString(cookies) } : {})
  if (res.code !== 0 || !res.data?.roomid) throw new Error(res.message || '未找到该主播的直播间')
  return String(res.data.roomid)
}
