// 抖音直播间弹幕接入
//
// 抖音推送弹幕的 wss 端点要求 X-Bogus 签名（依赖字节跳动的 window.byted_acrawler 浏览器 SDK），
// 纯 Node 环境无法离线复现。但 /webcast/im/fetch/ 接口本身不校验签名，且每次请求都会返回
// 自上次 cursor 之后的增量消息（含弹幕），因此这里改用「长轮询 im/fetch」拉取弹幕，
// 行为上等价于长连接，且不需要逆向签名。
//
// 流程：直播间短号(web_rid) → 拉取 live.douyin.com/{rid} 页面解析出真实 roomId 与 user_unique_id
//      → 轮询 im/fetch 拿 cursor/internal_ext 与增量消息 → 极简 protobuf 解码出弹幕
import https from 'node:https'
import { sendEvent } from '@main/modules/winMain'
import { BLIVE_EVENT_NAME } from '@common/ipcNames'
import { log } from '@common/utils'
import type { BotStatus } from './platform'

// 抖音与哔哩哔哩共用同一套机器人事件（都由渲染进程消费），签名兼容 bot.ts 的 BotEvent
export interface DouyinBotEvent {
  type: 'songRequest' | 'skip' | 'notThis' | 'withdraw' | 'log'
  uid?: string
  uname?: string
  role?: string
  text?: string
  privileged?: boolean
  fuzzy?: boolean
  exact?: boolean
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'

// pace_f 负载：页面把 RSC 数据分片塞进 self.__pace_f.push([1,"..."])
const ENTRY_RE = /self\.__pace_f\.push\(\[1,"([\s\S]*?)"\]\)/g

let status: BotStatus = 'disconnected'
let polling = false
let loginUname = ''
let loginSecUid = ''
let currentRoomNum = ''
let currentRoomId = ''
let currentUniqueId = ''
let cursor = ''
let internalExt = ''
let cookies = ''
// 会话标识：重连后旧轮询的任务需要用它与当前值比对来决定是否退出
let sessionId = 0
// 冷却/计数记录 uid -> { count, lastTime }
const userRecords = new Map<string, { count: number, lastTime: number }>()
// 渲染进程镜像过来的当前队列内各 uid 的歌曲数
let queueUidCounts: Record<string, number> = {}
// 已处理过的消息 id，避免重复点歌
const seenMsgIds = new Set<string>()

const getSetting = () => global.lx.appSetting

// 抖音设置项独立存于 blive.dy.*，与哔哩哔哩互不影响
const setting = <T>(key: string, fallback: T): T => {
  const value = (getSetting() as unknown as Record<string, unknown>)[`blive.dy.${key}`]
  return value === undefined || value === '' ? fallback : value as T
}

const parseJson = <T>(text: string, defaultValue: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return defaultValue
  }
}

const emitStatus = (newStatus: BotStatus) => {
  status = newStatus
  sendEvent(BLIVE_EVENT_NAME.bot_status, { status, uname: loginUname, platform: 'douyin' })
}

const emitEvent = (event: DouyinBotEvent) => {
  sendEvent(BLIVE_EVENT_NAME.bot_event, { ...event, platform: 'douyin' })
}

const emitLog = (text: string) => {
  emitEvent({ type: 'log', text: `[抖音] ${text}` })
}

// ==================== HTTP ====================

const httpGet = async(url: string, headers: Record<string, string> = {}): Promise<{ status: number, headers: Record<string, any>, body: Buffer }> => {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, ...headers }, timeout: 20000 }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers as Record<string, any>,
          body: Buffer.concat(chunks),
        })
      })
    })
    req.on('error', reject)
    req.on('timeout', () => {
      req.destroy(new Error('请求超时'))
    })
  })
}

// ==================== 极简 protobuf 解码 ====================
// 只解出弹幕需要的字段，避免引入完整的 protobuf 运行时

interface BB { bytes: Buffer, offset: number, limit: number }

const mkBB = (buf: Buffer): BB => ({ bytes: buf, offset: 0, limit: buf.length })
const atEnd = (bb: BB) => bb.offset >= bb.limit

const readVarint32 = (bb: BB): number => {
  let shift = 0
  let value = 0
  let byte: number
  do {
    if (bb.offset >= bb.bytes.length) return 0
    byte = bb.bytes[bb.offset++]
    if (shift < 32) value |= (byte & 0x7f) << shift
    shift += 7
  } while (byte & 0x80)
  return value >>> 0
}

const readVarint64 = (bb: BB): string => {
  let result = 0n
  let shift = 0n
  let byte: number
  do {
    if (bb.offset >= bb.bytes.length) break
    byte = bb.bytes[bb.offset++]
    result |= BigInt(byte & 0x7f) << shift
    shift += 7n
  } while (byte & 0x80)
  return result.toString()
}

const readBytes = (bb: BB, count: number): Buffer => {
  const start = bb.offset
  bb.offset += count
  return bb.bytes.subarray(start, start + count)
}
const readString = (bb: BB, count: number): string => readBytes(bb, count).toString('utf8')

// 进入嵌套消息，返回上一层 limit 以便恢复
const pushLen = (bb: BB): number => {
  const len = readVarint32(bb)
  const old = bb.limit
  bb.limit = Math.min(bb.offset + len, bb.bytes.length)
  return old
}

// 跳过不关心的字段；遇到异常直接跳到本层末尾，避免死循环
const skipField = (bb: BB, type: number) => {
  const before = bb.offset
  try {
    switch (type) {
      case 0:
        while (bb.offset < bb.bytes.length && (bb.bytes[bb.offset++] & 0x80));
        break
      case 1: bb.offset += 8; break
      case 2: bb.offset += readVarint32(bb); break
      case 5: bb.offset += 4; break
      default: bb.offset = bb.limit
    }
  } catch {
    bb.offset = bb.limit
    return
  }
  if (bb.offset <= before) bb.offset = bb.limit
}

const decodeUserAttr = (bb: BB) => {
  const attr: { isMuted?: boolean, isAdmin?: boolean, isSuperAdmin?: boolean } = {}
  let guard = 0
  while (!atEnd(bb) && ++guard < 200) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) attr.isMuted = !!readVarint32(bb)
    else if (field === 2) attr.isAdmin = !!readVarint32(bb)
    else if (field === 3) attr.isSuperAdmin = !!readVarint32(bb)
    else skipField(bb, tag & 7)
  }
  return attr
}

const decodeUser = (bb: BB) => {
  const user: { id?: string, nickname?: string, attr?: ReturnType<typeof decodeUserAttr> } = {}
  let guard = 0
  while (!atEnd(bb) && ++guard < 5000) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) user.id = readVarint64(bb)
    else if (field === 3) user.nickname = readString(bb, readVarint32(bb))
    else if (field === 32) { const old = pushLen(bb); user.attr = decodeUserAttr(bb); bb.limit = old } else skipField(bb, tag & 7)
  }
  return user
}

const decodeCommon = (bb: BB) => {
  const common: { user?: ReturnType<typeof decodeUser> } = {}
  let guard = 0
  while (!atEnd(bb) && ++guard < 5000) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) { const old = pushLen(bb); common.user = decodeUser(bb); bb.limit = old } else skipField(bb, tag & 7)
  }
  return common
}

const decodeChatMessage = (buf: Buffer) => {
  const bb = mkBB(buf)
  const message: { common?: ReturnType<typeof decodeCommon>, user?: ReturnType<typeof decodeUser>, content?: string } = {}
  let guard = 0
  while (!atEnd(bb) && ++guard < 5000) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) { const old = pushLen(bb); message.common = decodeCommon(bb); bb.limit = old } else if (field === 2) { const old = pushLen(bb); message.user = decodeUser(bb); bb.limit = old } else if (field === 3) message.content = readString(bb, readVarint32(bb))
    else skipField(bb, tag & 7)
  }
  return message
}

interface DyMessage { method?: string, payload?: Buffer, msgId?: string }

const decodeMessage = (bb: BB): DyMessage => {
  const message: DyMessage = {}
  let guard = 0
  while (!atEnd(bb) && ++guard < 200000) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) message.method = readString(bb, readVarint32(bb))
    else if (field === 2) message.payload = Buffer.from(readBytes(bb, readVarint32(bb)))
    else if (field === 3) message.msgId = readVarint64(bb)
    else skipField(bb, tag & 7)
  }
  return message
}

const decodeResponse = (buf: Buffer): { messages: DyMessage[], cursor?: string, internalExt?: string, needAck?: boolean } => {
  const bb = mkBB(buf)
  const response: { messages: DyMessage[], cursor?: string, internalExt?: string, needAck?: boolean } = { messages: [] }
  let guard = 0
  while (!atEnd(bb) && ++guard < 500000) {
    const tag = readVarint32(bb)
    const field = tag >>> 3
    if (field === 0) break
    if (field === 1) { const old = pushLen(bb); response.messages.push(decodeMessage(bb)); bb.limit = old } else if (field === 2) response.cursor = readString(bb, readVarint32(bb))
    else if (field === 5) response.internalExt = readString(bb, readVarint32(bb))
    else if (field === 9) response.needAck = !!readVarint32(bb)
    else skipField(bb, tag & 7)
  }
  return response
}

// ==================== 直播间信息 ====================

interface DyRoomInfo {
  roomId: string
  webRid: string
  uniqueId: string
  status: string
  nickname: string
}

// 页面里的 RSC 数据被拆成多个 chunk，需要拼接后再提取字段
export const parseRoomHtml = (html: string): DyRoomInfo | null => {
  const parts: string[] = []
  let match: RegExpExecArray | null
  ENTRY_RE.lastIndex = 0
  while ((match = ENTRY_RE.exec(html))) parts.push(match[1])
  if (!parts.length) return null
  const json = parts.join('')
  const grab = (re: RegExp): string => {
    const result = re.exec(json)
    return result?.[1] ?? ''
  }
  return {
    // 真实房间号；$undefined 占位符不是数字，正则天然排除
    roomId: grab(/\\"roomId\\":\\"([0-9]{5,})/),
    webRid: grab(/\\"web_rid\\":\\"([0-9]+)/),
    uniqueId: grab(/\\"user_unique_id\\":\\"([0-9]+)/),
    status: grab(/\\"status\\":(\d)/),
    nickname: grab(/\\"nickname\\":\\"([^"\\]{1,40})/),
  }
}

// 拉取直播间页面，解析房间信息；缺少关键字段时重试一次
const fetchRoomInfo = async(roomNum: string): Promise<DyRoomInfo> => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await httpGet(`https://live.douyin.com/${roomNum}`, {
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    })
    const setCookie = res.headers['set-cookie']
    if (Array.isArray(setCookie)) cookies = setCookie.map((c: string) => c.split(';')[0]).join('; ')
    const info = parseRoomHtml(res.body.toString('utf8'))
    if (info?.roomId) return info
  }
  throw new Error('未能在直播间页面中解析出房间信息，请检查房间号是否正确')
}

// ==================== 弹幕轮询 ====================

const buildBaseParams = (roomId: string, uniqueId: string) => ({
  aid: '6383',
  app_name: 'douyin_web',
  browser_language: 'zh-CN',
  browser_name: 'Mozilla',
  browser_online: 'true',
  browser_platform: 'Win32',
  browser_version: UA,
  cookie_enabled: 'true',
  device_platform: 'web',
  did_rule: '3',
  endpoint: 'live_pc',
  identity: 'audience',
  live_id: '1',
  need_persist_msg_count: '15',
  screen_height: '1080',
  screen_width: '1920',
  support_wrds: '1',
  tz_name: 'Asia/Shanghai',
  version_code: '180800',
  room_id: roomId,
  user_unique_id: uniqueId,
})

const fetchMessages = async(roomNum: string, roomId: string, uniqueId: string) => {
  const params = new URLSearchParams({
    ...buildBaseParams(roomId, uniqueId),
    cursor,
    device_id: '',
    fetch_rule: '1',
    insert_task_id: '',
    internal_ext: internalExt,
    last_rtt: '0',
    live_reason: '',
    resp_content_type: 'protobuf',
    live_pc: roomId,
  })
  const res = await httpGet(`https://live.douyin.com/webcast/im/fetch/?${params.toString()}`, {
    Cookie: cookies,
    Referer: `https://live.douyin.com/${roomNum}`,
    Accept: '*/*',
  })
  if (!res.body.length) return null
  return decodeResponse(res.body)
}

// ==================== 权限 / 冷却（与哔哩哔哩共用同一套角色配置） ====================

const resolveRole = (uid: string, isAdmin: boolean, guardLevel: number): string => {
  const streamerId = setting('anchorUid', '')
  if (streamerId && uid == String(streamerId)) return 'admin'
  const customUsers = parseJson<Array<{ uid: string, name?: string, group: string }>>(setting('customUsers', '[]'), [])
  const bound = customUsers.find(u => String(u.uid) == uid)
  if (bound?.group) return bound.group
  if (isAdmin) return 'admin'
  if (guardLevel > 0) return 'guard'
  return 'user'
}

const getRoleConf = (role: string): { max: number, cd: number } => {
  switch (role) {
    case 'admin': return { max: setting('roleAdminMax', 10), cd: setting('roleAdminCd', 0) }
    case 'guard': return { max: setting('roleGuardMax', 5), cd: setting('roleGuardCd', 30) }
    case 'user': return { max: setting('roleUserMax', 2), cd: setting('roleUserCd', 120) }
  }
  const customGroups = parseJson<Record<string, { max: number, cd: number }>>(setting('customGroups', '{}'), {})
  const group = customGroups[role]
  if (group) return { max: parseInt(String(group.max)) || 0, cd: parseInt(String(group.cd)) || 0 }
  return { max: setting('roleUserMax', 2), cd: setting('roleUserCd', 120) }
}

const canSkip = (uid: string, isAdmin: boolean, guardLevel: number): boolean => {
  const streamerId = setting('anchorUid', '')
  if (streamerId && uid == String(streamerId)) return true
  const role = resolveRole(uid, isAdmin, guardLevel)
  return parseJson<string[]>(setting('skipGroups', '["admin"]'), ['admin']).includes(role)
}

const fireSongRequest = (uid: string, uname: string, isAdmin: boolean, guardLevel: number, songName: string, opts: { fuzzy?: boolean, exact?: boolean } = {}) => {
  if (!songName) return
  const role = resolveRole(uid, isAdmin, guardLevel)
  const conf = getRoleConf(role)
  const record = userRecords.get(uid) ?? { count: 0, lastTime: 0 }
  const cdLeft = (conf.cd || 0) * 1000 - (Date.now() - record.lastTime)
  if (cdLeft > 0) {
    emitLog(`[点歌] ${uname} 点歌失败：冷却中（剩余 ${Math.ceil(cdLeft / 1000)} 秒）`)
    return
  }
  if ((queueUidCounts[uid] ?? 0) >= (conf.max || 0)) {
    emitLog(`[点歌] ${uname} 点歌失败：已达排队上限（${conf.max || 0} 首）`)
    return
  }
  record.lastTime = Date.now()
  record.count += 1
  userRecords.set(uid, record)
  emitEvent({ type: 'songRequest', uid, uname, role, text: songName, fuzzy: opts.fuzzy, exact: opts.exact })
}

// 与哔哩哔哩一致的精确点歌长歌名拼接
const pendingAppends = new Map<string, {
  songName: string
  uname: string
  isAdmin: boolean
  guardLevel: number
  timer: NodeJS.Timeout
}>()

const startPendingAppend = (uid: string, uname: string, isAdmin: boolean, guardLevel: number, songName: string) => {
  const waitSec = Math.max(1, parseInt(String(setting('appendWaitTime', 10))) || 10)
  const old = pendingAppends.get(uid)
  if (old) clearTimeout(old.timer)
  const timer = setTimeout(() => {
    pendingAppends.delete(uid)
    emitLog(`[精确点歌] ${uname} 拼接等待超时，按当前歌名点歌: ${songName}`)
    fireSongRequest(uid, uname, isAdmin, guardLevel, songName, { exact: true })
  }, waitSec * 1000)
  pendingAppends.set(uid, { songName, uname, isAdmin, guardLevel, timer })
  emitLog(`[精确点歌] ${uname} 触发长歌名拼接，等待下一条弹幕（${waitSec} 秒）...`)
}

const handleDanmaku = (msg: string, uid: string, uname: string, isAdmin: boolean, guardLevel: number) => {
  const pending = pendingAppends.get(uid)
  if (pending) {
    clearTimeout(pending.timer)
    pendingAppends.delete(uid)
    const apSuffix = (setting('appendSuffix', '@') ?? '@').trim() || '@'
    const part = msg.trim()
    if (part.endsWith(apSuffix)) {
      pending.songName += part.slice(0, part.length - apSuffix.length).trim()
      startPendingAppend(uid, pending.uname, pending.isAdmin, pending.guardLevel, pending.songName)
    } else {
      const songName = pending.songName + part
      emitLog(`[精确点歌] ${uname} 拼接完成: ${songName}`)
      fireSongRequest(uid, pending.uname, pending.isAdmin, pending.guardLevel, songName, { exact: true })
    }
    return
  }

  const danmakuKeywords = parseJson<string[]>(setting('danmakuKeywords', '[]'), []).filter(Boolean)
  if (danmakuKeywords.some(kw => msg.includes(kw))) return

  const notThisKeyword = setting('notThisKeyword', '不是这首')
  if (msg == notThisKeyword || msg.startsWith(notThisKeyword)) {
    if (setting('notThisEnabled', true)) {
      const privileged = isAdmin || uid == String(setting('anchorUid', ''))
      emitEvent({ type: 'notThis', uid, uname, privileged })
    }
    return
  }

  const skipKeyword = (setting('skipPrefix', '切歌') || '切歌').trim()
  if (skipKeyword && (msg == skipKeyword || msg.startsWith(skipKeyword))) {
    if (!canSkip(uid, isAdmin, guardLevel)) {
      emitLog(`[切歌] ${uname} 所在用户组无切歌权限，已忽略`)
      return
    }
    emitEvent({ type: 'skip', uid, uname })
    return
  }

  const withdrawKeyword = (setting('withdrawPrefix', '') || '').trim()
  if (withdrawKeyword && (msg == withdrawKeyword || msg.startsWith(withdrawKeyword))) {
    emitEvent({ type: 'withdraw', uid, uname, text: msg.substring(withdrawKeyword.length).trim() })
    return
  }

  const exactKeyword = (setting('exactPrefix', '') ?? '').trim()
  const fuzzyKeyword = (setting('fuzzySearchPrefix', '') ?? '').trim()
  const prefix = setting('commandPrefix', '点歌') || '点歌'
  let fuzzy = false
  let exact = false
  let songName = ''
  if (exactKeyword && msg.startsWith(exactKeyword) && (!msg.startsWith(prefix) || exactKeyword.length > prefix.length) && (!fuzzyKeyword || !msg.startsWith(fuzzyKeyword) || exactKeyword.length > fuzzyKeyword.length)) {
    exact = true
    songName = msg.substring(exactKeyword.length).trim()
  } else if (fuzzyKeyword && msg.startsWith(fuzzyKeyword) && (!msg.startsWith(prefix) || fuzzyKeyword.length > prefix.length)) {
    fuzzy = true
    songName = msg.substring(fuzzyKeyword.length).trim()
  } else if (msg.startsWith(prefix)) {
    songName = msg.substring(prefix.length).trim()
  } else {
    return
  }
  if (!songName) return

  if (exact) {
    const apSuffix = (setting('appendSuffix', '@') ?? '@').trim() || '@'
    if (songName.endsWith(apSuffix)) {
      startPendingAppend(uid, uname, isAdmin, guardLevel, songName.slice(0, songName.length - apSuffix.length).trim())
      return
    }
  }

  fireSongRequest(uid, uname, isAdmin, guardLevel, songName, { fuzzy, exact })
}

// 处理一批消息，返回是否还有后续
const processResponse = (response: { messages: DyMessage[], cursor?: string, internalExt?: string }) => {
  if (response.cursor) cursor = response.cursor
  if (response.internalExt) internalExt = response.internalExt
  for (const message of response.messages) {
    const id = message.msgId
    if (id && seenMsgIds.has(id)) continue
    if (id) {
      seenMsgIds.add(id)
      // 防止长时间运行内存无限增长
      if (seenMsgIds.size > 5000) {
        const first = seenMsgIds.values().next().value
        if (first != null) seenMsgIds.delete(first)
      }
    }
    if (message.method !== 'WebcastChatMessage' || !message.payload) continue
    try {
      const chat = decodeChatMessage(message.payload)
      const user = chat.user ?? chat.common?.user
      const content = (chat.content ?? '').trim()
      if (!content || !user?.id) continue
      // 抖音昵称常被脱敏为「有***」，与哔哩哔哩保持一致直接透出
      handleDanmaku(content, String(user.id), user.nickname ?? String(user.id), !!user.attr?.isAdmin, 0)
    } catch (err) {
      log.error('[blive] douyin chat decode error', err)
    }
  }
}

// 轮询间隔：抖音服务端在无消息时会挂起连接（长轮询），间隔过短会平白增加请求量
const POLL_INTERVAL = 1000

// 本次轮询会话是否仍然有效（断开或重连后失效）
const isSessionAlive = (mySession: number) => polling && mySession == sessionId

const pollLoop = async(mySession: number) => {
  while (isSessionAlive(mySession)) {
    const started = Date.now()
    try {
      const response = await fetchMessages(currentRoomNum, currentRoomId, currentUniqueId)
      if (mySession != sessionId) return
      if (response) {
        if (status != 'connected') {
          emitStatus('connected')
          emitLog(`成功连接直播间: ${currentRoomNum}`)
        }
        processResponse(response)
      }
    } catch (err: any) {
      if (mySession != sessionId) return
      log.error('[blive] douyin poll error', err)
      emitLog(`拉取弹幕失败: ${err?.message ?? err}`)
      // 出错后退避，避免网络异常时高频重试
      await new Promise(resolve => setTimeout(resolve, 3000))
      continue
    }
    const elapsed = Date.now() - started
    const wait = Math.max(200, POLL_INTERVAL - elapsed)
    await new Promise(resolve => setTimeout(resolve, wait))
  }
}

// ==================== 连接管理 ====================

// 查询当前登录的抖音账号（用于界面展示；未登录也可正常点歌）
const fetchLoginInfo = async() => {
  try {
    const res = await httpGet(`https://live.douyin.com/webcast/user/me/?${new URLSearchParams({
      aid: '6383',
      app_name: 'douyin_web',
      device_platform: 'web',
      browser_language: 'zh-CN',
      browser_platform: 'Win32',
      version_code: '180800',
    }).toString()}`, { Cookie: cookies, Referer: 'https://live.douyin.com/' })
    const data = JSON.parse(res.body.toString('utf8'))
    if (data?.data?.nickname) {
      loginUname = String(data.data.nickname)
      loginSecUid = String(data.data.sec_uid ?? '')
      emitLog(`抖音账号: ${loginUname}`)
    }
  } catch {}
}

export const connect = async() => {
  disconnect()
  const roomNum = String(setting('roomId', '')).trim()
  if (!roomNum) {
    emitLog('[错误] 未配置抖音直播间号')
    emitStatus('error')
    return
  }

  emitStatus('connecting')
  const mySession = ++sessionId
  try {
    const info = await fetchRoomInfo(roomNum)
    if (mySession != sessionId) return
    currentRoomNum = roomNum
    currentRoomId = info.roomId
    currentUniqueId = info.uniqueId
    cursor = ''
    internalExt = ''
    seenMsgIds.clear()

    if (info.status && info.status != '2') {
      emitLog('主播当前未开播，将在开播后自动开始接收弹幕')
    }

    await fetchLoginInfo()
    if (mySession != sessionId) return

    polling = true
    emitLog(`已连接抖音直播间: ${roomNum}`)
    void pollLoop(mySession)
  } catch (err: any) {
    if (mySession != sessionId) return
    emitLog(`[错误] ${err?.message ?? err}`)
    emitStatus('error')
  }
}

export const disconnect = () => {
  polling = false
  sessionId++
  for (const pending of pendingAppends.values()) clearTimeout(pending.timer)
  pendingAppends.clear()
  userRecords.clear()
  seenMsgIds.clear()
  currentRoomNum = ''
  currentRoomId = ''
  currentUniqueId = ''
  cursor = ''
  internalExt = ''
  emitStatus('disconnected')
}

export const getStatus = () => ({ status, uname: loginUname, secUid: loginSecUid, platform: 'douyin' as const })

export const setQueueUidCounts = (counts: Record<string, number>) => {
  queueUidCounts = counts
}

export const resetUserCd = (uid: string) => {
  const record = userRecords.get(uid)
  if (record) record.lastTime = 0
}
