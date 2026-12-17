// 直播间弹幕点歌核心逻辑（移植自 LX-BLive MusicBot 的搜索/队列/候选切换/OBS推送部分）
// 主进程负责弹幕接入与权限/冷却/限额判定，判定通过后的点歌事件由这里处理
import { markRaw, watch } from '@common/utils/vueTools'
import { similar, sortInsert } from '@common/utils/common'
import { LIST_IDS } from '@common/constants'
import music from '@renderer/utils/musicSdk'
import { toNewMusicInfo } from '@renderer/utils'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { getListMusics, addListMusics, removeListMusics } from '@renderer/store/list/action'
import { playMusicInfo, playInfo, musicInfo as playerMusicInfo, isPlay } from '@renderer/store/player/state'
import { playProgress } from '@renderer/store/player/playProgress'
import {
  sendBliveBotAction,
  sendBliveObsAction,
  sendBliveMfAction,
  sendBliveObsBroadcast,
  onBliveBotStatus,
  onBliveBotEvent,
} from '@renderer/utils/ipc'
import { bliveState, requestMetas, addLog, type BliveMFPluginInfo, type BliveMFUserVariable } from './state'
import type { BlivePlatform } from './platform'
import { addSongRequestRecord, updateSongRequestRecordMusic } from './songRequestRecord'
import { parse as parseLyric } from './lyricParser'
// 🌟 任务5：各内置源的搜索联想词模块（模糊搜索点歌用）
import kwTipSearch from '@renderer/utils/musicSdk/kw/tipSearch'
import txTipSearch from '@renderer/utils/musicSdk/tx/tipSearch'
import wyTipSearch from '@renderer/utils/musicSdk/wy/tipSearch'
import kgTipSearch from '@renderer/utils/musicSdk/kg/tipSearch'
import mgTipSearch from '@renderer/utils/musicSdk/mg/tipSearch'

const parseJson = <T>(text: string, defaultValue: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return defaultValue
  }
}

// ==================== 工具 ====================

// LX 源歌曲时长多为 "mm:ss"，MF 源多为秒数或毫秒数
const getDurationSec = (v: unknown): number => {
  if (v == null) return 0
  if (typeof v == 'number') {
    if (v > 10000) return Math.round(v / 1000) // 毫秒
    return Math.round(v)
  }
  if (typeof v == 'string') {
    if (v.includes(':')) {
      return v.split(':').map(n => parseInt(n) || 0).reduce((acc, n) => acc * 60 + n, 0)
    }
    const n = parseInt(v)
    return isNaN(n) ? 0 : n
  }
  return 0
}

const getMusicDurationSec = (musicInfo: LX.Music.MusicInfo): number => {
  if (musicInfo.id.startsWith('blivemf__')) {
    const raw = (musicInfo.meta as any).mfSong
    return getDurationSec(raw?.duration ?? raw?.interval ?? musicInfo.interval)
  }
  return getDurationSec(musicInfo.interval)
}

const formatInterval = (sec: number): string => {
  const m = Math.floor(sec / 60).toString().padStart(2, '0')
  const s = Math.floor(sec % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

const broadcastAlert = (data: { type: string, user: string, song: string, reason?: string }) => {
  if (!bliveState.obsRunning) return
  sendBliveObsBroadcast('alert', data)
}

// ==================== 搜索（LX 模式 / MF 模式） ====================

// LX 模式各平台优先级（多平台合并结果时优先取音源质量更稳的平台）
const SOURCE_PRIORITY: Record<string, number> = { tx: 5, wy: 4, kg: 3, kw: 2, mg: 1 }

// 🌟 旧版排序逻辑（精确点歌用）：按 相似度 + 平台优先级 重排全部结果
const sortByRelevance = (list: LX.Music.MusicInfo[], keyword: string): LX.Music.MusicInfo[] => {
  const arr: Array<{ num: number, data: LX.Music.MusicInfo }> = []
  for (const info of list) {
    sortInsert(arr, {
      num: similar(keyword, `${info.name} ${info.singer}`) + (SOURCE_PRIORITY[info.source] ?? 0) * 0.01,
      data: info,
    })
  }
  return arr.map(i => i.data).reverse()
}

// LX 模式：并发搜索所有内置源
// - 普通点歌：完全保持各平台自身返回的搜索结果顺序（与软件内直接搜索一致），
//   多平台勾选时按结果名次交错合并（各平台第1名在前，同名次按平台优先级）
// - 精确点歌：使用旧版逻辑，按 相似度 + 平台优先级 重排
const searchLxMusic = async(keyword: string, exact = false): Promise<LX.Music.MusicInfo[]> => {
  // 🌟 点歌来源过滤：仅使用勾选的源（空数组 = 全部源）
  const allowedSources = parseJson<string[]>(appSetting['blive.songRequestSources'], [])
  const tasks: Array<{ id: string, promise: Promise<any[]> }> = []
  for (const source of music.sources) {
    if (allowedSources.length && !allowedSources.includes(source.id)) continue
    const sdk = music[source.id as LX.OnlineSource]
    if (!sdk?.musicSearch?.search) continue
    tasks.push({
      id: source.id,
      promise: sdk.musicSearch.search(keyword, 1, 10)
        .then((data: { list: any[] }) => data.list ?? [])
        .catch(() => []),
    })
  }
  const results = await Promise.all(tasks.map(async t => ({
    id: t.id,
    list: (await t.promise).map(item => markRaw(toNewMusicInfo(item)) as LX.Music.MusicInfo),
  })))

  if (exact) return sortByRelevance(results.flatMap(r => r.list), keyword)

  // 🌟 普通点歌：不做相关度重排。平台按优先级排序后，逐名次交错合并各平台结果
  results.sort((a, b) => (SOURCE_PRIORITY[b.id] ?? 0) - (SOURCE_PRIORITY[a.id] ?? 0))
  const merged: LX.Music.MusicInfo[] = []
  const maxLen = Math.max(0, ...results.map(r => r.list.length))
  for (let i = 0; i < maxLen; i++) {
    for (const r of results) {
      if (i < r.list.length) merged.push(r.list[i])
    }
  }
  return merged
}

// MF 模式：把插件搜索结果包装成伪 MusicInfo（source 按 local 处理，原始数据存于 meta.mfSong）
let mfIdCounter = 0
export const createMFMusicInfo = (item: any): LX.Music.MusicInfo => {
  const durationSec = getDurationSec(item.duration ?? item.interval)
  const rawId = String(item.id ?? item.songmid ?? item.hash ?? item.rid ?? `${Date.now().toString(36)}_${mfIdCounter++}`)
  return markRaw({
    id: `blivemf__${item._platform}__${rawId}`,
    name: String(item.title || item.name || '未知'),
    singer: String(item.artist || item.singer || ''),
    source: 'local',
    interval: durationSec ? formatInterval(durationSec) : null,
    meta: {
      songId: rawId,
      albumName: String(item.album || ''),
      picUrl: String(item.artwork || ''),
      filePath: '',
      ext: '',
      mfPlatform: String(item._platform || ''),
      mfSong: item,
      // 在线列表组件（搜索/排行榜）会读取音质标记，MF 插件无音质信息，置空防止渲染报错
      qualitys: [],
      _qualitys: {},
    },
  }) as unknown as LX.Music.MusicInfo
}

const searchMfMusic = async(keyword: string, exact = false): Promise<LX.Music.MusicInfo[]> => {
  // 🌟 点歌来源过滤：MF 模式下按插件平台过滤（配置项形如 mf__<platform>）
  const allowedSources = parseJson<string[]>(appSetting['blive.songRequestSources'], [])
    .filter(s => s.startsWith('mf__')).map(s => s.replace(/^mf__/, ''))
  let results = await sendBliveMfAction<any[]>({ action: 'search', data: keyword })
  if (allowedSources.length) results = results.filter(item => allowedSources.includes(String(item._platform)))
  const list = results.map(createMFMusicInfo)
  // 🌟 精确点歌使用旧版逻辑（按相关度重排）；普通点歌直接沿用插件返回的搜索结果顺序
  return exact ? sortByRelevance(list, keyword) : list
}

// 🌟 任务5：模糊搜索 —— 依次尝试各内置源的搜索联想词接口，取第一个联想词；全部失败时返回原词
// 各源的 tipSearch 模块独立存在（部分未在 musicSdk index.js 注册），这里直接静态导入使用
const tipSearchModules: Array<{ search: (str: string) => Promise<string[]> }> = [
  kwTipSearch,
  txTipSearch,
  wyTipSearch,
  kgTipSearch,
  mgTipSearch,
]
const getFuzzyKeyword = async(text: string): Promise<string> => {
  for (const tipSearch of tipSearchModules) {
    try {
      if (typeof tipSearch?.search != 'function') continue
      const list: unknown = await tipSearch.search(text)
      if (Array.isArray(list) && typeof list[0] == 'string' && list[0].trim()) return list[0].trim()
    } catch {}
  }
  return text
}

// 🌟 过滤搜索结果 —— 歌名过滤词命中 或 超过点歌时长限制的条目被剔除
const filterCandidates = (list: LX.Music.MusicInfo[], reqName: string): LX.Music.MusicInfo[] => {
  const maxDur = appSetting['blive.maxSongDuration']
  const req = reqName.toLowerCase()
  // 点歌关键词本身包含过滤词时（如用户就想点 "xxx live"），该过滤词对本次点歌失效
  const nameKws = parseJson<string[]>(appSetting['blive.songNameKeywords'], [])
    .map(s => String(s).toLowerCase().trim()).filter(Boolean)
    .filter(kw => !req.includes(kw))

  let removedByName = 0
  let removedByDur = 0
  const out = list.filter(item => {
    const name = item.name.toLowerCase()
    if (nameKws.some(kw => name.includes(kw))) {
      removedByName++
      return false
    }
    if (maxDur > 0) {
      const d = getMusicDurationSec(item)
      if (d > 0 && d > maxDur) {
        removedByDur++
        return false
      }
    }
    return true
  })
  if (removedByName > 0) addLog(`[过滤] 歌名过滤词剔除 ${removedByName} 个结果`)
  if (removedByDur > 0) addLog(`[过滤] 超过点歌时长限制(${maxDur}s) 剔除 ${removedByDur} 个结果`)
  return out
}

// ==================== 队列（点歌歌单） ====================

// 正在被取出播放的点歌曲目 id（从列表移除到播放切换之间存在时间差，防止 mirrorQueue 误删其请求元数据）
let pendingPlayId: string | null = null

// 🌟 被点歌打断的原播放记录（列表、歌曲与进度），点歌队列播完后自动恢复续播
let resumeInfo: {
  listId: string
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  time: number
  isTempPlay: boolean
} | null = null

// 镜像队列内各 uid 的歌曲数给主进程（用于点歌限额判定），并顺带清理失效的请求元数据
const mirrorQueue = async() => {
  const list = await getListMusics(LIST_IDS.BLIVE)
  const ids = new Set(list.map(m => m.id))
  const counts: Record<string, number> = {}
  for (const [id, meta] of requestMetas) {
    if (!ids.has(id)) {
      if (id != playMusicInfo.musicInfo?.id && id != pendingPlayId) requestMetas.delete(id)
      continue
    }
    counts[meta.uid] = (counts[meta.uid] ?? 0) + 1
  }
  void sendBliveBotAction({ action: 'queue_mirror', data: counts })
}

const broadcastQueue = async() => {
  if (!bliveState.obsRunning) return
  const list = await getListMusics(LIST_IDS.BLIVE)
  sendBliveObsBroadcast('queueUpdate', list.map(m => {
    const meta = requestMetas.get(m.id)
    return {
      id: m.id,
      name: m.name,
      singer: m.singer,
      user: meta?.uname ?? '',
      role: meta?.role ?? 'user',
    }
  }))
}

const broadcastNowPlaying = () => {
  if (!bliveState.obsRunning) return
  const m = playMusicInfo.musicInfo
  if (!m || 'progress' in m) {
    sendBliveObsBroadcast('nowPlaying', null)
    return
  }
  const meta = requestMetas.get(m.id)
  sendBliveObsBroadcast('nowPlaying', {
    id: m.id,
    name: meta?.reqName ?? m.name,
    matchedName: m.name,
    singer: m.singer,
    img: playerMusicInfo.pic ?? m.meta.picUrl ?? '',
    user: meta?.uname ?? '默认歌单',
    role: meta?.role ?? 'fallback',
    isFallback: !meta,
    durationSec: getMusicDurationSec(m),
  })
}

// 播放/暂停状态推送（OBS 播放器挂件依此停止/恢复 CD 旋转）
const broadcastPlayState = () => {
  if (!bliveState.obsRunning) return
  sendBliveObsBroadcast('playState', { playing: isPlay.value })
}

const broadcastLyric = () => {
  if (!bliveState.obsRunning) return
  if (!appSetting['blive.obsLyricEnable'] || !playMusicInfo.musicInfo) {
    sendBliveObsBroadcast('lyricData', null)
    return
  }
  const parsed = parseLyric({
    lyric: playerMusicInfo.lrc,
    tlyric: appSetting['blive.obsLyricTranslation'] ? playerMusicInfo.tlrc : null,
    rlyric: appSetting['blive.obsLyricRoma'] ? playerMusicInfo.rlrc : null,
    ylyric: appSetting['blive.obsLyricWordByWord'] ? playerMusicInfo.lxlrc : null,
  })
  sendBliveObsBroadcast('lyricData', parsed ? {
    lines: parsed.lines,
    hasWords: parsed.hasWords,
    hasTrans: parsed.hasTrans,
    hasRoma: parsed.hasRoma,
    settings: {
      enable: appSetting['blive.obsLyricEnable'],
      wordByWord: appSetting['blive.obsLyricWordByWord'],
      translation: appSetting['blive.obsLyricTranslation'],
      roma: appSetting['blive.obsLyricRoma'],
    },
  } : null)
}

const updatePlayingRequest = () => {
  const m = playMusicInfo.musicInfo
  if (!m || 'progress' in m) {
    bliveState.playingRequest = null
    return
  }
  const meta = requestMetas.get(m.id)
  bliveState.playingRequest = meta ? { uid: meta.uid, uname: meta.uname, name: m.name } : null
}

// ==================== 点歌 / 切歌 / 不是这首 ====================

const searchRequestMusic = async(songName: string, exact = false): Promise<LX.Music.MusicInfo[]> => {
  switch (appSetting['blive.mode']) {
    case 'mf': return searchMfMusic(songName, exact)
    case 'dual': {
      // 🌟 任务6：双框架下"点歌来源"设置项要生效——按所选来源决定搜索哪些框架
      const allowed = parseJson<string[]>(appSetting['blive.songRequestSources'], [])
      const hasMf = allowed.some(s => s.startsWith('mf__'))
      const hasLx = allowed.some(s => !s.startsWith('mf__'))
      // 未勾选任何来源 = 使用全部：MF 优先，无结果回退 LX 内置源
      if (!allowed.length) {
        const list = await searchMfMusic(songName, exact).catch(() => [])
        if (list.length) return list
        return searchLxMusic(songName, exact)
      }
      // 已勾选来源：仅搜索被选中的框架并合并结果（MF 在前，保持各自返回顺序）
      const tasks: Array<Promise<LX.Music.MusicInfo[]>> = []
      if (hasMf) tasks.push(searchMfMusic(songName, exact).catch(() => []))
      if (hasLx) tasks.push(searchLxMusic(songName, exact).catch(() => []))
      const results = await Promise.all(tasks)
      return results.flat()
    }
    default: return searchLxMusic(songName, exact)
  }
}

// ==================== 🌟 点歌审批 / 点歌提示 ====================

let approvalSeq = 0

// 点歌时在主屏幕弹出提示（显示点歌人与歌名，数秒后自动消失）
const showRequestToast = (platform: BlivePlatform, uname: string, songName: string) => {
  if (!appSetting['blive.requestToast']) return
  bliveState.requestToast = { id: `toast_${++approvalSeq}`, platform, uname, songName }
}

// 提交一条待审批的点歌申请（开启「点歌时向主播申请」时使用）
const pushApproval = (platform: BlivePlatform, uid: string, uname: string, role: string, songName: string, fuzzy: boolean, exact: boolean) => {
  bliveState.pendingRequests.push({
    id: `req_${++approvalSeq}`,
    platform,
    uid,
    uname,
    role,
    songName,
    fuzzy,
    exact,
    time: Date.now(),
  })
  addLog(`[点歌申请] ${uname} 申请点歌「${songName}」，等待主播审批`)
}

// 审批通过：按正常点歌流程处理
export const approveSongRequest = async(id: string) => {
  const index = bliveState.pendingRequests.findIndex(item => item.id == id)
  if (index < 0) return
  const [request] = bliveState.pendingRequests.splice(index, 1)
  addLog(`[点歌申请] 已同意 ${request.uname} 的点歌: ${request.songName}`)
  await handleSongRequest(request.uid, request.uname, request.role, request.songName, request.fuzzy, request.exact, true)
}

// 审批拒绝
export const rejectSongRequest = (id: string) => {
  const index = bliveState.pendingRequests.findIndex(item => item.id == id)
  if (index < 0) return
  const [request] = bliveState.pendingRequests.splice(index, 1)
  addLog(`[点歌申请] 已拒绝 ${request.uname} 的点歌: ${request.songName}`)
  broadcastAlert({ type: 'reject', user: request.uname, song: request.songName })
}

// 清空缺省平台标记（修改点歌来源等设置后，撤销上次记录的平台）
export const clearPendingRequests = () => {
  bliveState.pendingRequests.length = 0
}

export const handleSongRequest = async(uid: string, uname: string, role: string, songName: string, fuzzy = false, exact = false, approved = false, platform: BlivePlatform = 'bilibili') => {
  // 🌟 点歌时向主播申请：先入待审批队列，由主播在弹窗中同意后才真正入队
  if (appSetting['blive.requestApproval'] && !approved) {
    addLog(`[点歌申请][${role}] ${uname}: ${songName}`)
    pushApproval(platform, uid, uname, role, songName, fuzzy, exact)
    return
  }
  // 🌟 任务5：模糊搜索点歌 —— 先取搜索联想词，命中则用联想词作为搜索关键词
  if (fuzzy) {
    const suggested = await getFuzzyKeyword(songName)
    if (suggested != songName) {
      addLog(`[模糊搜索] "${songName}" → 联想词 "${suggested}"`)
      songName = suggested
    } else {
      addLog(`[模糊搜索] "${songName}" 未获取到联想词，按原词搜索`)
    }
  }
  addLog(`[弹幕点歌][${role}]${exact ? '[精确]' : ''} ${uname}: ${songName}`)
  broadcastAlert({ type: 'add', user: uname, song: songName })
  // 🌟 主屏幕点歌提示
  showRequestToast(platform, uname, songName)

  let candidates: LX.Music.MusicInfo[] = []
  try {
    candidates = await searchRequestMusic(songName, exact)
  } catch (err: any) {
    addLog(`[系统] 搜索失败: ${err.message as string}`)
  }
  if (!candidates.length) {
    addLog(`[系统] 未搜索到匹配的歌曲: ${songName}`)
    broadcastAlert({ type: 'fail', user: uname, song: songName })
    return
  }
  candidates = filterCandidates(candidates, songName)
  if (!candidates.length) {
    addLog(`[过滤] "${songName}" 的全部搜索结果均被过滤规则剔除`)
    broadcastAlert({ type: 'reject', user: uname, song: songName })
    return
  }

  // 🌟 建立搜索结果快照（首位 + maxSlots 次切换机会），供 "不是这首" 切换
  const maxSlots = Math.max(1, appSetting['blive.notThisMaxSlots'] || 5)
  candidates = candidates.slice(0, maxSlots + 1)

  // 歌单按歌曲 id 去重，同一歌曲已在队列中时取下一个候选
  const queue = await getListMusics(LIST_IDS.BLIVE)
  const queueIds = new Set(queue.map(m => m.id))
  const index = candidates.findIndex(m => !queueIds.has(m.id) && m.id != playMusicInfo.musicInfo?.id)
  if (index < 0) {
    addLog(`[系统] "${songName}" 匹配到的歌曲均已在队列中`)
    return
  }
  if (index > 0) candidates = candidates.slice(index)
  const musicInfo = candidates[0]

  requestMetas.set(musicInfo.id, { uid, uname, role, reqName: songName, candidates, candidateIndex: 0 })
  await addListMusics(LIST_IDS.BLIVE, [musicInfo], 'bottom')
  addLog(`[点歌成功] ${musicInfo.name} - ${musicInfo.singer}`)

  // 🌟 点歌记录（设置-其他 开启后生效）
  if (appSetting['blive.songRequestRecord']) addSongRequestRecord(uname, songName, musicInfo)

  // 🌟 空闲或正在播非点歌曲目时立刻切到点播歌曲；正在播点歌曲目时仅排队等待
  const current = playMusicInfo.musicInfo
  const isPlayingRequest = current != null && !window.lx.isPlayedStop &&
    (playMusicInfo.listId == LIST_IDS.BLIVE || requestMetas.has(current.id))
  if (!isPlayingRequest) {
    // 记录被打断的原播放（列表、歌曲与进度），点歌队列播完后自动续播
    if (current && !window.lx.isPlayedStop && playMusicInfo.listId && playMusicInfo.listId != LIST_IDS.BLIVE) {
      resumeInfo = {
        listId: playMusicInfo.listId,
        musicInfo: current,
        time: playProgress.nowPlayTime,
        isTempPlay: playMusicInfo.isTempPlay,
      }
    }
    const { playNext } = await import('@renderer/core/player')
    void playNext(true)
  }
}

export const handleSkip = async(uname: string) => {
  const m = playMusicInfo.musicInfo
  if (!m) {
    addLog(`[切歌] ${uname} 触发切歌，但当前无播放中的歌曲`)
    return
  }
  const name = 'progress' in m ? m.metadata.musicInfo.name : m.name
  addLog(`[切歌] ${uname} 触发切歌: ${name}`)
  broadcastAlert({ type: 'danmu-skip', user: uname, song: name })
  const { playNext } = await import('@renderer/core/player')
  void playNext(true)
}

// 🌟 "不是这首" —— 切换到当前播放歌曲搜索快照中的下一个结果
export const handleNotThis = async(uid: string, uname: string, privileged: boolean) => {
  const m = playMusicInfo.musicInfo
  if (!m || 'progress' in m) return
  const meta = requestMetas.get(m.id)
  if (!meta?.candidates.length) {
    addLog('[不是这首] 当前歌曲无搜索快照（非弹幕点歌曲目不支持切换）')
    return
  }
  if (!privileged && meta.uid != uid) return // 仅点歌人本人（或房管/主播/UI）可触发
  const maxSlots = Math.max(1, appSetting['blive.notThisMaxSlots'] || 5)
  if (meta.candidateIndex >= maxSlots || meta.candidateIndex + 1 >= meta.candidates.length) {
    addLog(`[不是这首] 已达切换上限（${maxSlots} 次）或无更多备选结果`)
    broadcastAlert({ type: 'notthis-limit', user: uname || meta.uname, song: m.name })
    return
  }
  meta.candidateIndex++
  const cand = meta.candidates[meta.candidateIndex]
  addLog(`[不是这首] ${uname || meta.uname} 切换到第 ${meta.candidateIndex + 1} 个结果: ${cand.name} (${meta.candidateIndex}/${maxSlots})`)
  broadcastAlert({ type: 'notthis', user: uname || meta.uname, song: cand.name })

  // 元数据转移到新歌曲后重新播放
  requestMetas.delete(m.id)
  requestMetas.set(cand.id, meta)
  if (appSetting['blive.songRequestRecord']) updateSongRequestRecordMusic(m.id, cand)
  const { playTempMusic } = await import('@renderer/core/player')
  playTempMusic(LIST_IDS.BLIVE, cand)
}

// 🌟 撤回 —— 撤回用户自己最近点的一首歌（可带歌名指定撤回哪首）
export const handleWithdraw = async(uid: string, uname: string, songName: string) => {
  const kw = songName.trim().toLowerCase()
  // 从队列尾部向前找该用户点的歌（尾部 = 最近点的）；带歌名时按 点歌词/歌名/歌手 模糊匹配
  const queue = await getListMusics(LIST_IDS.BLIVE)
  for (let i = queue.length - 1; i >= 0; i--) {
    const m = queue[i]
    const meta = requestMetas.get(m.id)
    if (!meta || meta.uid != uid) continue
    if (kw && !`${meta.reqName} ${m.name} ${m.singer}`.toLowerCase().includes(kw)) continue
    await removeListMusics({ listId: LIST_IDS.BLIVE, ids: [m.id] })
    requestMetas.delete(m.id)
    addLog(`[撤回] ${uname} 撤回了点歌: ${m.name} - ${m.singer}`)
    broadcastAlert({ type: 'withdraw', user: uname, song: m.name })
    if (appSetting['blive.withdrawResetCd']) void sendBliveBotAction({ action: 'reset_cd', data: uid })
    return
  }
  // 队列中没有 → 若正在播放的就是该用户点的歌（且匹配歌名），撤回即切歌
  const cur = playMusicInfo.musicInfo
  if (cur && !('progress' in cur)) {
    const meta = requestMetas.get(cur.id)
    if (meta && meta.uid == uid && (!kw || `${meta.reqName} ${cur.name} ${cur.singer}`.toLowerCase().includes(kw))) {
      addLog(`[撤回] ${uname} 撤回了正在播放的点歌: ${cur.name}，已切歌`)
      broadcastAlert({ type: 'withdraw', user: uname, song: cur.name })
      if (appSetting['blive.withdrawResetCd']) void sendBliveBotAction({ action: 'reset_cd', data: uid })
      const { playNext } = await import('@renderer/core/player')
      void playNext(true)
      return
    }
  }
  addLog(`[撤回] ${uname} 撤回失败：${kw ? `队列中没有你点的"${songName.trim()}"` : '队列中没有你点的歌'}`)
  broadcastAlert({ type: 'withdraw-fail', user: uname, song: songName.trim(), reason: kw ? '没有找到你点的这首歌' : '你没有等待中的点歌' })
}

// 手动点歌（直播间页）：主播自己操作，跳过审批
export const manualAddSong = async(songName: string, platform: BlivePlatform = 'bilibili') => {
  await handleSongRequest('manual', '手动添加', 'admin', songName, false, false, true, platform)
}

// ==================== 播放调度（由 core/player/action.ts playNext 调用） ====================

export interface BliveNextPlayInfo {
  listId: string
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isTempPlay: boolean
}

/**
 * 点歌模式的下一曲决策：
 * - 队列有歌 → 取出队首作为临时播放（不影响原播放列表进度）
 * - 队列为空且当前是点歌曲目 → 恢复被打断的原播放（含进度） / 按设置停止 / 播放默认歌单（继续原列表）
 */
export const getBliveNextPlayInfo = async(): Promise<BliveNextPlayInfo | 'stop' | null> => {
  const queue = await getListMusics(LIST_IDS.BLIVE)
  if (queue.length) {
    const musicInfo = queue[0]
    pendingPlayId = musicInfo.id
    await removeListMusics({ listId: LIST_IDS.BLIVE, ids: [musicInfo.id] })
    return { listId: LIST_IDS.BLIVE, musicInfo, isTempPlay: true }
  }

  // 队列已空：仅当当前播放的是点歌曲目时才需要接管后续行为
  const current = playMusicInfo.musicInfo
  if (!current || 'progress' in current) return null
  if (playMusicInfo.listId != LIST_IDS.BLIVE && !requestMetas.has(current.id)) return null

  // 🌟 恢复被点歌打断的原播放：回到原歌曲并还原进度
  if (resumeInfo) {
    const info = resumeInfo
    resumeInfo = null
    if (info.time > 1) {
      setTimeout(() => {
        if (playMusicInfo.musicInfo?.id == info.musicInfo.id) window.app_event.setProgress(info.time)
      }, 0)
    }
    return { listId: info.listId, musicInfo: info.musicInfo, isTempPlay: info.isTempPlay }
  }

  if (appSetting['blive.autoStop']) return 'stop'
  if (appSetting['blive.fallbackEnable']) {
    // 🌟 默认歌单：无人点歌时自动播放。点歌均为临时播放，原列表进度未被破坏，交回原逻辑续播
    if (playInfo.playerListId != null) return null
    const list = await getListMusics(LIST_IDS.DEFAULT)
    if (!list.length) return 'stop'
    return { listId: LIST_IDS.DEFAULT, musicInfo: list[0], isTempPlay: false }
  }
  return 'stop'
}

// ==================== MF 插件管理 ====================

export const loadMfPlugins = async() => {
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  // 🌟 多选：仅加载勾选启用的插件（未设置视为启用），主进程会先卸载再按列表重载
  const enabledPlugins = plugins.filter(p => p.enabled !== false)
  bliveState.mfPlugins = await sendBliveMfAction<BliveMFPluginInfo[]>({ action: 'load', data: enabledPlugins })
}

// 🌟 启动时扫描插件目录（userData/blive_mf_plugins），把配置中未登记的 .js 插件自动补录进
// blive.mfPlugins（每次进入软件执行一次）；同平台已有登记的插件跳过，避免重复条目
export const syncMfPluginDir = async() => {
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  const found = await sendBliveMfAction<BliveMFPluginInfo[]>({ action: 'scan', data: plugins.map(p => p.id) })
  if (!found?.length) return
  const platforms = new Set(plugins.map(p => p.platform))
  const fresh: BliveMFPluginInfo[] = []
  for (const plugin of found) {
    if (platforms.has(plugin.platform)) continue
    platforms.add(plugin.platform)
    fresh.push(plugin)
  }
  if (!fresh.length) return
  updateSetting({ 'blive.mfPlugins': JSON.stringify([...plugins, ...fresh]) })
  addLog(`[MF] 从插件目录发现 ${fresh.length} 个未登记的插件，已自动加入插件列表`)
}

// 🌟 多选：启用/停用某个 MF 插件并立即生效
export const setMfPluginEnabled = async(id: string, enabled: boolean) => {
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  const target = plugins.find(p => p.id == id)
  if (!target) return
  target.enabled = enabled
  updateSetting({ 'blive.mfPlugins': JSON.stringify(plugins) })
  await loadMfPlugins()
}

// 🌟 合并插件条目：同平台旧插件被新插件替换，保留其启用状态/更新弹窗设置等标记
const mergeMfPluginEntry = (info: BliveMFPluginInfo, extra?: Partial<BliveMFPluginInfo>): BliveMFPluginInfo[] => {
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  const old = plugins.find(p => p.platform == info.platform || p.id == info.id)
  const entry: BliveMFPluginInfo = {
    ...info,
    enabled: old?.enabled,
    allowShowUpdateAlert: old?.allowShowUpdateAlert,
    sourceUrl: old?.sourceUrl,
    name: old?.name,
    ...extra,
  }
  const list = plugins.filter(p => p.platform != info.platform && p.id != info.id)
  list.push(entry)
  return list
}

const applyMfPluginImport = async(info: BliveMFPluginInfo, extra?: Partial<BliveMFPluginInfo>) => {
  updateSetting({ 'blive.mfPlugins': JSON.stringify(mergeMfPluginEntry(info, extra)) })
  bliveState.mfPlugins = await sendBliveMfAction<BliveMFPluginInfo[]>({ action: 'list' })
}

export const importMfPlugin = async(): Promise<{ success: boolean, msg?: string }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, info?: BliveMFPluginInfo }>({ action: 'import' })
  if (!result.success || !result.info) {
    if (result.msg != 'canceled') addLog(`[MF] 插件导入失败: ${result.msg ?? ''}`)
    return result
  }
  await applyMfPluginImport(result.info)
  addLog(`[MF] 已导入插件: ${result.info.platform} ${result.info.version}`)
  return result
}

// 🌟 从代码字符串导入插件（本地读取文件后调用）
export const importMfPluginCode = async(code: string): Promise<{ success: boolean, msg?: string }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, info?: BliveMFPluginInfo }>({ action: 'import_code', data: code })
  if (!result.success || !result.info) {
    // 🌟 任务3：同名冲突弹窗中选择"取消"不算失败
    if (result.msg != 'canceled') addLog(`[MF] 插件导入失败: ${result.msg ?? ''}`)
    return result
  }
  await applyMfPluginImport(result.info)
  addLog(`[MF] 已导入插件: ${result.info.platform} ${result.info.version}`)
  return result
}

// 🌟 在线导入插件：主进程下载 JS 后导入，记录来源地址用于更新检查
export const importMfPluginOnline = async(url: string): Promise<{ success: boolean, msg?: string }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, info?: BliveMFPluginInfo }>({ action: 'import_online', data: url })
  if (!result.success || !result.info) {
    // 🌟 任务3：同名冲突弹窗中选择"取消"不算失败
    if (result.msg != 'canceled') addLog(`[MF] 插件在线导入失败: ${result.msg ?? ''}`)
    return result
  }
  await applyMfPluginImport(result.info, { sourceUrl: url })
  addLog(`[MF] 已在线导入插件: ${result.info.platform} ${result.info.version}`)
  return result
}

// ==================== 🌟 订阅导入 ====================

export interface MfSubscribeImportResult {
  name: string
  url: string
  success: boolean
  msg?: string
  info?: BliveMFPluginInfo
}

// 按订阅条目（{ plugins: [{name, url, version}] }）逐个下载导入插件
const importMfSubscribeItems = async(items: Array<{ name?: string, url: string, version?: string }>): Promise<MfSubscribeImportResult[]> => {
  const results = await sendBliveMfAction<MfSubscribeImportResult[]>({ action: 'subscribe_import', data: items })
  let plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  for (const result of results) {
    if (!result.success || !result.info) continue
    const old = plugins.find(p => p.platform == result.info!.platform)
    plugins = plugins.filter(p => p.platform != result.info!.platform)
    plugins.push({
      ...result.info,
      enabled: old?.enabled,
      allowShowUpdateAlert: old?.allowShowUpdateAlert,
      sourceUrl: result.url,
      name: result.name || old?.name,
    })
  }
  updateSetting({ 'blive.mfPlugins': JSON.stringify(plugins) })
  bliveState.mfPlugins = await sendBliveMfAction<BliveMFPluginInfo[]>({ action: 'list' })
  const okCount = results.filter(r => r.success).length
  addLog(`[MF] 订阅导入完成: 成功 ${okCount} 个 / 失败 ${results.length - okCount} 个`)
  return results
}

// 在线导入订阅（主进程下载并解析订阅 JSON）
export const importMfSubscribeOnline = async(url: string): Promise<MfSubscribeImportResult[]> => {
  const items = await sendBliveMfAction<Array<{ name?: string, url: string, version?: string }>>({ action: 'subscribe_fetch', data: url })
  return importMfSubscribeItems(items)
}

// 本地导入订阅（渲染进程已读取文件内容，主进程解析）
export const importMfSubscribeText = async(text: string): Promise<MfSubscribeImportResult[]> => {
  const items = await sendBliveMfAction<Array<{ name?: string, url: string, version?: string }>>({ action: 'subscribe_parse', data: text })
  return importMfSubscribeItems(items)
}

// 🌟 设置某插件是否允许显示更新弹窗
export const setMfPluginAllowUpdateAlert = (id: string, enabled: boolean) => {
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
  const target = plugins.find(p => p.id == id)
  if (!target) return
  target.allowShowUpdateAlert = enabled
  updateSetting({ 'blive.mfPlugins': JSON.stringify(plugins) })
}

// 🌟 从来源地址在线更新插件
export const updateMfPluginOnline = async(id: string, url: string): Promise<{ success: boolean, msg?: string }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, info?: BliveMFPluginInfo }>({ action: 'update_online', data: { id, url } })
  if (!result.success || !result.info) {
    addLog(`[MF] 插件在线更新失败: ${result.msg ?? ''}`)
    return result
  }
  await applyMfPluginImport(result.info, { sourceUrl: url })
  addLog(`[MF] 插件已更新: ${result.info.platform} ${result.info.version}（旧版已备份）`)
  return result
}

// 🌟 启动时检查插件更新（仅检查有来源地址且允许弹窗的插件），发现新版本时弹窗询问
let mfUpdateChecked = false
export const checkMfPluginUpdates = async() => {
  if (mfUpdateChecked) return
  mfUpdateChecked = true
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
    .filter(p => p.sourceUrl && p.allowShowUpdateAlert !== false)
  if (!plugins.length) return
  const updates = await sendBliveMfAction<Array<{ id: string, platform: string, version: string, newVersion: string }>>({
    action: 'check_update',
    data: plugins.map(p => ({ id: p.id, platform: p.platform, version: p.version, sourceUrl: p.sourceUrl })),
  }).catch(() => [])
  if (!updates.length) return
  const { dialog } = await import('@renderer/plugins/Dialog')
  for (const update of updates) {
    const plugin = plugins.find(p => p.id == update.id)
    if (!plugin?.sourceUrl) continue
    const confirmed = await dialog.confirm({
      message: `MusicFree 插件「${plugin.name ?? update.platform}」发现新版本 v${update.newVersion}（当前 v${update.version}），是否立即更新？`,
      cancelButtonText: '取消',
      confirmButtonText: '更新',
    })
    if (!confirmed) continue
    await updateMfPluginOnline(update.id, plugin.sourceUrl)
  }
}

export const getMfPluginVariables = async(id: string) => {
  return sendBliveMfAction<Array<BliveMFUserVariable & { value: string }>>({ action: 'get_variables', data: id })
}

export const setMfPluginVariables = async(id: string, values: Record<string, string>) => {
  await sendBliveMfAction({ action: 'set_variables', data: { id, values } })
}

export const removeMfPlugin = async(id: string) => {
  await sendBliveMfAction({ action: 'remove', data: id })
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], []).filter(p => p.id != id)
  updateSetting({ 'blive.mfPlugins': JSON.stringify(plugins) })
  bliveState.mfPlugins = bliveState.mfPlugins.filter(p => p.id != id)
}

// 🌟 一键更新插件（旧版自动备份为 .bak，由主进程处理）
export const updateMfPlugin = async(id: string): Promise<{ success: boolean, msg?: string }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, info?: BliveMFPluginInfo }>({ action: 'update', data: id })
  if (!result.success || !result.info) {
    if (result.msg != 'canceled') addLog(`[MF] 插件更新失败: ${result.msg ?? ''}`)
    return result
  }
  const plugins = parseJson<BliveMFPluginInfo[]>(appSetting['blive.mfPlugins'], [])
    .filter(p => p.id != id && p.platform != result.info!.platform)
  plugins.push(result.info)
  updateSetting({ 'blive.mfPlugins': JSON.stringify(plugins) })
  bliveState.mfPlugins = await sendBliveMfAction<BliveMFPluginInfo[]>({ action: 'list' })
  addLog(`[MF] 插件已更新: ${result.info.platform} ${result.info.version}（旧版已备份）`)
  return result
}

// 🌟 MF 歌单链接导入 → 写入默认歌单（作为无人点歌时的自动播放歌单）
export const importMfSheet = async(url: string): Promise<{ success: boolean, msg?: string, count?: number }> => {
  const result = await sendBliveMfAction<{ success: boolean, msg?: string, platform?: string, songs?: any[] }>({ action: 'import_sheet', data: url })
  if (!result.success || !result.songs?.length) {
    addLog(`[MF] 歌单导入失败: ${result.msg ?? ''}`)
    return { success: false, msg: result.msg }
  }
  const musicInfos = result.songs.map(createMFMusicInfo)
  await addListMusics(LIST_IDS.DEFAULT, musicInfos, 'bottom')
  addLog(`[MF] 歌单导入成功(${result.platform ?? ''})：${musicInfos.length} 首已加入默认歌单`)
  return { success: true, count: musicInfos.length }
}

// ==================== 服务控制 ====================

export const connectBot = async(platform?: BlivePlatform) => {
  await sendBliveBotAction({ action: 'connect', platform })
}

export const disconnectBot = async(platform?: BlivePlatform) => {
  await sendBliveBotAction({ action: 'disconnect', platform })
}

export const startObs = async() => {
  try {
    const address = await sendBliveObsAction<string>({ action: 'start', data: { port: appSetting['blive.obsPort'] } })
    bliveState.obsRunning = true
    bliveState.obsAddress = address
    bliveState.obsMessage = ''
    addLog(`[OBS] 挂件服务已启动: ${address}`)
    // 服务启动后立即推送当前状态
    broadcastNowPlaying()
    broadcastPlayState()
    broadcastLyric()
    void broadcastQueue()
  } catch (err: any) {
    bliveState.obsRunning = false
    bliveState.obsAddress = ''
    bliveState.obsMessage = err.message
    addLog(`[OBS] 挂件服务启动失败: ${err.message as string}`)
  }
}

export const stopObs = async() => {
  await sendBliveObsAction({ action: 'stop' }).catch(() => {})
  bliveState.obsRunning = false
  bliveState.obsAddress = ''
}

export const startBlive = async() => {
  await getListMusics(LIST_IDS.BLIVE) // 预载点歌歌单
  await loadMfPlugins().catch(() => {})
  // 🌟 按当前平台模式连接：双平台模式下两个平台各自连接
  if (appSetting['blive.enable']) void connectBot()
  if (appSetting['blive.obsEnable']) void startObs()
  void mirrorQueue()
}

export const stopBlive = async() => {
  bliveState.pendingRequests.length = 0
  void disconnectBot()
  if (bliveState.obsRunning) void stopObs()
}

// ==================== 初始化（事件与播放状态监听，仅注册一次） ====================

let initialized = false
export const initBlive = () => {
  if (initialized) return
  initialized = true

  onBliveBotStatus(({ params }) => {
    const platform: BlivePlatform = params.platform == 'douyin' ? 'douyin' : 'bilibili'
    bliveState.botStatuses[platform] = params.status as typeof bliveState.botStatus
    bliveState.botUnames[platform] = params.uname
    // 旧字段保持指向哔哩哔哩，兼容既有界面
    if (platform == 'bilibili') {
      bliveState.botStatus = params.status as typeof bliveState.botStatus
      bliveState.botUname = params.uname
    }
  })

  onBliveBotEvent(({ params }) => {
    if (!appSetting['blive.enable']) return
    const platform: BlivePlatform = params.platform == 'douyin' ? 'douyin' : 'bilibili'
    switch (params.type) {
      case 'songRequest':
        void handleSongRequest(params.uid ?? '', params.uname ?? '', params.role ?? '', params.text ?? '', !!params.fuzzy, !!params.exact, false, platform)
        break
      case 'skip':
        void handleSkip(params.uname ?? '')
        break
      case 'notThis':
        void handleNotThis(params.uid ?? '', params.uname ?? '', !!params.privileged)
        break
      case 'withdraw':
        void handleWithdraw(params.uid ?? '', params.uname ?? '', params.text ?? '')
        break
      case 'log':
        addLog(params.text ?? '')
        break
    }
  })

  // 点歌歌单变化（含用户在列表页手动增删）→ 同步限额镜像与 OBS 队列
  window.app_event.on('myListUpdate', (ids: string[]) => {
    if (!appSetting['blive.enable'] || !ids.includes(LIST_IDS.BLIVE)) return
    void mirrorQueue()
    void broadcastQueue()
  })

  // 🌟 单曲最大播放时长（对点歌模式下的所有播放生效）
  let cutting = false
  watch(() => playMusicInfo.musicInfo, () => {
    cutting = false
    const m = playMusicInfo.musicInfo
    if (m && pendingPlayId == m.id) pendingPlayId = null
    // 用户主动播放了其他非点歌曲目 → 打断前的恢复记录失效
    if (resumeInfo && m && m.id != resumeInfo.musicInfo.id &&
      playMusicInfo.listId != LIST_IDS.BLIVE && !requestMetas.has(m.id)) resumeInfo = null
    updatePlayingRequest()
    broadcastNowPlaying()
    void mirrorQueue() // 播放切换后清理已播完歌曲的请求元数据
  })
  window.app_event.on('picUpdated', () => {
    if (appSetting['blive.enable']) broadcastNowPlaying()
  })
  watch(isPlay, () => {
    if (appSetting['blive.enable']) broadcastPlayState()
  })
  window.app_event.on('lyricUpdated', () => {
    if (appSetting['blive.enable']) broadcastLyric()
  })

  let lastProgressSec = -1
  watch(() => playProgress.nowPlayTime, (time) => {
    if (!appSetting['blive.enable']) return
    const sec = Math.floor(time)
    if (sec != lastProgressSec) {
      lastProgressSec = sec
      if (bliveState.obsRunning) sendBliveObsBroadcast('progress', { progress: time, duration: playProgress.maxPlayTime })
    }
    const maxP = appSetting['blive.maxPlayDuration']
    if (maxP > 0 && isPlay.value && playMusicInfo.musicInfo && time >= maxP && !cutting) {
      cutting = true
      const name = 'progress' in playMusicInfo.musicInfo ? playMusicInfo.musicInfo.metadata.musicInfo.name : playMusicInfo.musicInfo.name
      addLog(`[限时切歌] 已播放 ${Math.round(time)}s，超过单曲最大时长 ${maxP}s，自动切歌`)
      broadcastAlert({ type: 'skip', user: '系统', song: name })
      void import('@renderer/core/player').then(({ playNext }) => playNext(true))
    }
  })
}
