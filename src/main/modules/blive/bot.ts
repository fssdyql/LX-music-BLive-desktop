// 哔哩哔哩直播弹幕点歌机器人（移植自 LX-BLive MusicBot 的弹幕接入与权限部分）
// 弹幕解析、用户组/冷却/限额判定在主进程完成，判定通过后转发结构化事件给渲染进程处理（搜索、队列、播放）
import { KeepLiveWS } from 'tiny-bilibili-ws'
import { sendEvent } from '@main/modules/winMain'
import { BLIVE_EVENT_NAME } from '@common/ipcNames'
import { log } from '@common/utils'
import https from 'node:https'
import { broadcast as obsBroadcast } from './obsServer'
import { getPlatformSetting, getRoleConf, resolveRole, canSkip, getDanmakuKeywords } from './platformSetting'
import { BILI } from './platform'
import type { BotStatus } from './platform'

export interface BotEvent {
  type: 'songRequest' | 'skip' | 'notThis' | 'withdraw' | 'log'
  uid?: string
  uname?: string
  role?: string
  text?: string
  privileged?: boolean
  // 🌟 模糊搜索点歌：渲染进程先取搜索联想词，再用联想词搜索
  fuzzy?: boolean
  // 🌟 精确点歌：渲染进程使用相关度排序的旧版搜索逻辑
  exact?: boolean
}

let biliWS: KeepLiveWS | null = null
let status: BotStatus = 'disconnected'
let loginUname = ''
// 点歌冷却/计数记录 uid -> { count, lastTime }
const userRecords = new Map<string, { count: number, lastTime: number }>()
// 渲染进程镜像过来的当前队列内各 uid 的歌曲数
let queueUidCounts: Record<string, number> = {}

const getSetting = () => global.lx.appSetting

const emitStatus = (newStatus: BotStatus) => {
  status = newStatus
  sendEvent(BLIVE_EVENT_NAME.bot_status, { status, uname: loginUname, platform: BILI })
}

const emitEvent = (event: BotEvent) => {
  sendEvent(BLIVE_EVENT_NAME.bot_event, { ...event, platform: BILI })
}

const emitLog = (text: string) => {
  emitEvent({ type: 'log', text })
}

// 🌟 指令执行失败时向 OBS 通知挂件推送失败原因（挂件服务未运行时 broadcast 内部自动忽略）
const emitObsFail = (type: string, user: string, song: string, reason: string) => {
  try {
    obsBroadcast('alert', { type, user, song, reason })
  } catch {}
}

const httpGet = async(url: string, headers: Record<string, string>): Promise<any> => {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers, timeout: 5000 }, (res) => {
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

// ============ 用户组解析 ============
// 用户组、限额、切歌权限与防刷配置按平台读取（哔哩哔哩侧为 blive.bili.*），见 platformSetting.ts

// 用户组的限额配置（内置组优先，其次自定义组）
// ============ 弹幕处理 ============

// 🌟 精确点歌-长歌名拼接：uid -> 等待拼接中的点歌信息
const pendingAppends = new Map<string, {
  songName: string
  uname: string
  isAdmin: boolean
  guardLevel: number
  timer: NodeJS.Timeout
}>()

// 冷却与限额判定通过后发出点歌事件（普通/模糊/精确点歌共用）
const fireSongRequest = (uid: string, uname: string, isAdmin: boolean, guardLevel: number, songName: string, opts: { fuzzy?: boolean, exact?: boolean } = {}) => {
  if (!songName) return
  const role = resolveRole(BILI, uid, isAdmin, guardLevel)
  const conf = getRoleConf(BILI, role)
  const userRec = userRecords.get(uid) ?? { count: 0, lastTime: 0 }
  const cdLeft = (conf.cd || 0) * 1000 - (Date.now() - userRec.lastTime)
  if (cdLeft > 0) {
    emitLog(`[点歌] ${uname} 点歌失败：冷却中（剩余 ${Math.ceil(cdLeft / 1000)} 秒）`)
    emitObsFail('req-cd', uname, songName, `冷却中(剩余${Math.ceil(cdLeft / 1000)}秒)`)
    return
  }
  if ((queueUidCounts[uid] ?? 0) >= (conf.max || 0)) {
    emitLog(`[点歌] ${uname} 点歌失败：已达排队上限（${conf.max || 0} 首）`)
    emitObsFail('req-limit', uname, songName, `已达上限(${conf.max || 0}首)`)
    return
  }

  userRec.lastTime = Date.now()
  userRec.count += 1
  userRecords.set(uid, userRec)

  emitEvent({ type: 'songRequest', uid, uname, role, text: songName, fuzzy: opts.fuzzy, exact: opts.exact })
}

// 🌟 精确点歌-长歌名拼接：歌名以拼接后缀结尾时暂存，等待该用户的下一条弹幕拼接歌名
const startPendingAppend = (uid: string, uname: string, isAdmin: boolean, guardLevel: number, songName: string) => {
  const setting = getSetting()
  const waitSec = Math.max(1, parseInt(String(setting['blive.appendWaitTime'])) || 10)
  const old = pendingAppends.get(uid)
  if (old) clearTimeout(old.timer)
  const timer = setTimeout(() => {
    pendingAppends.delete(uid)
    // 超时未收到后续弹幕：直接用已拼接的歌名点歌
    emitLog(`[精确点歌] ${uname} 拼接等待超时，按当前歌名点歌: ${songName}`)
    fireSongRequest(uid, uname, isAdmin, guardLevel, songName, { exact: true })
  }, waitSec * 1000)
  pendingAppends.set(uid, { songName, uname, isAdmin, guardLevel, timer })
  emitLog(`[精确点歌] ${uname} 触发长歌名拼接，等待下一条弹幕（${waitSec} 秒）...`)
}

const handleDanmaku = (msg: string, uid: string, uname: string, isAdmin: boolean, guardLevel: number) => {
  const setting = getSetting()

  // 🌟 精确点歌-长歌名拼接：该用户处于拼接等待中 —— 任意弹幕内容拼接到歌名末尾
  const pending = pendingAppends.get(uid)
  if (pending) {
    clearTimeout(pending.timer)
    pendingAppends.delete(uid)
    const apSuffix = (setting['blive.appendSuffix'] ?? '@').trim() || '@'
    const part = msg.trim()
    if (part.endsWith(apSuffix)) {
      // 这条弹幕结尾还有拼接后缀 → 拼接后继续等待下一条弹幕
      pending.songName += part.slice(0, part.length - apSuffix.length).trim()
      startPendingAppend(uid, pending.uname, pending.isAdmin, pending.guardLevel, pending.songName)
    } else {
      const songName = pending.songName + part
      emitLog(`[精确点歌] ${uname} 拼接完成: ${songName}`)
      fireSongRequest(uid, pending.uname, pending.isAdmin, pending.guardLevel, songName, { exact: true })
    }
    return
  }

  // 🌟 弹幕关键词过滤 —— 命中任一关键词的弹幕直接忽略
  const dkws = getDanmakuKeywords(BILI)
  if (dkws.some(kw => msg.includes(kw))) return

  // 🌟 "不是这首" —— 点歌人(或房管/主播)切换到搜索快照的下一个结果
  const ntKw = setting['blive.notThisKeyword'] || '不是这首'
  if (msg == ntKw || msg.startsWith(ntKw)) {
    if (setting['blive.notThisEnabled']) {
      const privileged = isAdmin || uid == String(getPlatformSetting(BILI, 'anchorUid', ''))
      emitEvent({ type: 'notThis', uid, uname, privileged })
    }
    return
  }

  // 🌟 弹幕切歌 —— 命中切歌前缀词且用户组有权限（主播始终可切）
  const skKw = (setting['blive.skipPrefix'] || '切歌').trim()
  if (skKw && (msg == skKw || msg.startsWith(skKw))) {
    if (!canSkip(BILI, uid, isAdmin, guardLevel)) {
      emitLog(`[切歌] ${uname} 所在用户组无切歌权限，已忽略`)
      emitObsFail('skip-denied', uname, '', '权限不足')
      return
    }
    emitEvent({ type: 'skip', uid, uname })
    return
  }

  // 🌟 撤回 —— 撤回用户自己最近点的一首歌（支持"撤回 歌名"，留空前缀则禁用）
  const wdKw = (setting['blive.withdrawPrefix'] || '').trim()
  if (wdKw && (msg == wdKw || msg.startsWith(wdKw))) {
    emitEvent({ type: 'withdraw', uid, uname, text: msg.substring(wdKw.length).trim() })
    return
  }

  // 🌟 精确点歌（默认"精确点歌"）/ 模糊搜索点歌（默认"搜歌"）/ 普通点歌 —— 按指令前缀匹配（更长的前缀优先）
  const exKw = (setting['blive.exactPrefix'] ?? '').trim()
  const fzKw = (setting['blive.fuzzySearchPrefix'] ?? '').trim()
  const prefix = setting['blive.commandPrefix'] || '点歌'
  let fuzzy = false
  let exact = false
  let songName = ''
  if (exKw && msg.startsWith(exKw) && (!msg.startsWith(prefix) || exKw.length > prefix.length) && (!fzKw || !msg.startsWith(fzKw) || exKw.length > fzKw.length)) {
    exact = true
    songName = msg.substring(exKw.length).trim()
  } else if (fzKw && msg.startsWith(fzKw) && (!msg.startsWith(prefix) || fzKw.length > prefix.length)) {
    fuzzy = true
    songName = msg.substring(fzKw.length).trim()
  } else if (msg.startsWith(prefix)) {
    songName = msg.substring(prefix.length).trim()
  } else {
    return
  }
  if (!songName) return

  // 🌟 精确点歌-长歌名拼接：歌名以拼接后缀结尾 → 暂不点歌，等待该用户的下一条弹幕拼接
  if (exact) {
    const apSuffix = (setting['blive.appendSuffix'] ?? '@').trim() || '@'
    if (songName.endsWith(apSuffix)) {
      startPendingAppend(uid, uname, isAdmin, guardLevel, songName.slice(0, songName.length - apSuffix.length).trim())
      return
    }
  }

  fireSongRequest(uid, uname, isAdmin, guardLevel, songName, { fuzzy, exact })
}

// ============ 连接管理 ============

export const connect = async() => {
  disconnect()
  const roomId = parseInt(getPlatformSetting(BILI, 'roomId', ''))
  if (!roomId) {
    emitLog('[错误] 未配置直播间房间号')
    emitStatus('error')
    return
  }

  emitStatus('connecting')

  const options: { headers?: Record<string, string>, uid?: number } = {}
  let rawCookie = getPlatformSetting(BILI, 'cookie', '')
  let cookieStr = ''
  let loginUid = 0

  if (rawCookie.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(rawCookie) as Array<{ name: string, value: string }>
      const needed = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid', 'buvid3', 'buvid4']
      const extracted: Record<string, string> = {}
      for (const c of parsed) {
        if (c.name && needed.includes(c.name)) extracted[c.name] = c.value
      }
      cookieStr = Object.entries(extracted).map(([k, v]) => `${k}=${v}`).join('; ')
      if (extracted.DedeUserID) loginUid = parseInt(extracted.DedeUserID)
    } catch {
      emitLog('[错误] Cookie JSON 解析失败，将尝试作为普通字符串读取')
      cookieStr = rawCookie.trim()
    }
  } else {
    cookieStr = rawCookie.trim()
    const match = /DedeUserID=(\d+)/.exec(cookieStr)
    if (match) loginUid = parseInt(match[1])
  }

  cookieStr = cookieStr.replace(/\r?\n|\r/g, '').replace(/[^\x20-\x7E]/g, '')

  loginUname = ''
  if (cookieStr) {
    options.headers = { Cookie: cookieStr }
    if (loginUid > 0) options.uid = loginUid
    try {
      const res = await httpGet('https://api.bilibili.com/x/web-interface/nav', { Cookie: cookieStr, 'User-Agent': 'Mozilla/5.0' })
      if (res.code === 0 && res.data.isLogin) {
        loginUname = res.data.uname
        emitLog(`[系统] Cookie验证成功！登录账号: ${res.data.uname}`)
      }
    } catch {}
  }

  const ws = new KeepLiveWS(roomId, options)
  biliWS = ws
  ws.on('live', () => {
    if (biliWS != ws) return
    emitStatus('connected')
    emitLog(`[系统] 成功连接直播间: ${roomId}`)
  })
  ws.on('error', (err: any) => {
    if (biliWS != ws) return
    log.error('[blive] ws error', err)
    emitStatus('error')
  })
  ws.on('DANMU_MSG', (data: any) => {
    if (biliWS != ws) return
    try {
      const info = data.data.info
      const msg = (info[1] as string).trim()
      const uid = String(info[2][0])
      const uname = info[2][1] as string
      const isAdmin = info[2][2] === 1
      const guardLevel = info[7] as number
      handleDanmaku(msg, uid, uname, isAdmin, guardLevel)
    } catch (err) {
      log.error('[blive] danmaku parse error', err)
    }
  })
}

export const disconnect = () => {
  if (!biliWS) return
  try {
    biliWS.close()
  } catch {}
  biliWS = null
  userRecords.clear()
  // 🌟 清理精确点歌的拼接等待定时器
  for (const pending of pendingAppends.values()) clearTimeout(pending.timer)
  pendingAppends.clear()
  emitStatus('disconnected')
}

export const getStatus = () => ({ status, uname: loginUname, platform: BILI })

// 渲染进程同步当前点歌队列中各 uid 的歌曲数量（用于限额判定）
export const setQueueUidCounts = (counts: Record<string, number>) => {
  queueUidCounts = counts
}

// 🌟 重置指定用户的点歌冷却（撤回成功且开启"撤回时重置冷却"时由渲染进程调用）
export const resetUserCd = (uid: string) => {
  const rec = userRecords.get(uid)
  if (rec) rec.lastTime = 0
}
