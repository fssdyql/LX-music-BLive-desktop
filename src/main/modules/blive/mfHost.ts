// MusicFree 插件宿主（移植自 LX-BLive 的 MF 模式）
// 插件文件保存于 userData/blive_mf_plugins/，由渲染进程管理插件列表（blive.mfPlugins 设置项）
import fs from 'node:fs'
import path from 'node:path'
import { app, dialog, safeStorage, session } from 'electron'
import { log } from '@common/utils'
import { createVariableStore, getVariableFields, type MFUserVariable } from './mfVariables'

// MF 插件运行时依赖包
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mfPackages: Record<string, any> = {
  cheerio: require('cheerio'),
  'crypto-js': require('crypto-js'),
  axios: require('axios'),
  dayjs: require('dayjs'),
  'big-integer': require('big-integer'),
  qs: require('qs'),
  he: require('he'),
  webdav: { ...require('webdav') },
}
const mfRequire = (name: string) => {
  const pkg = mfPackages[name]
  if (pkg) {
    pkg.default = pkg
    return pkg
  }
  return null
}

// 🌟 插件能力标记：没有对应功能的插件不在相应位置（搜索/排行榜/歌单导入/歌单广场等）显示
export interface MFPluginSupports {
  search: boolean
  mediaSource: boolean
  lyric: boolean
  importSheet: boolean
  topList: boolean
  songList: boolean
}

export interface MFPluginInfo {
  id: string
  platform: string
  version: string
  supports?: MFPluginSupports
  userVariables: MFUserVariable[]
  // 🌟 共存导入时的平台别名（加载时覆盖 instance.platform，保证多插件同名共存）
  alias?: string
}

interface MFPluginInstance {
  userVariables?: MFUserVariable[]
  platform: string
  version?: string
  search?: (keyword: string, page: number, type: string) => Promise<{ isEnd?: boolean, data?: any[] }>
  getMediaSource?: (songInfo: any, quality: string) => Promise<{ url?: string, headers?: Record<string, string> } | null>
  getLyric?: (songInfo: any) => Promise<{ rawLrc?: string, translation?: string } | null>
  getMusicInfo?: (songInfo: any) => Promise<any>
  getArtistWorks?: (artist: any, page: number, type: 'music' | 'album') => Promise<{ isEnd?: boolean, data?: any[] }>
  getAlbumInfo?: (album: any, page: number) => Promise<{ isEnd?: boolean, albumItem?: any, musicList?: any[] }>
  importMusicSheet?: (url: string) => Promise<any[]>
  getTopLists?: () => Promise<any[]>
  getTopListDetail?: (topListItem: any, page: number) => Promise<{ isEnd?: boolean, musicList?: any[], topListItem?: any }>
  // 🌟 歌单广场（歌单页）
  getRecommendSheetTags?: () => Promise<{ pinned?: any[], data?: Array<{ title?: string, data?: any[] }> }>
  getRecommendSheetsByTag?: (tag: any, page: number) => Promise<{ isEnd?: boolean, data?: any[] }>
  getMusicSheetInfo?: (sheetItem: any, page: number) => Promise<{ isEnd?: boolean, musicList?: any[], sheetItem?: any }>
}

const getSupports = (instance: MFPluginInstance): MFPluginSupports => ({
  search: typeof instance.search == 'function',
  mediaSource: typeof instance.getMediaSource == 'function',
  lyric: typeof instance.getLyric == 'function',
  importSheet: typeof instance.importMusicSheet == 'function',
  topList: typeof instance.getTopLists == 'function' && typeof instance.getTopListDetail == 'function',
  songList: typeof instance.getRecommendSheetsByTag == 'function' && typeof instance.getMusicSheetInfo == 'function',
})

const getPluginMeta = (instance: MFPluginInstance) => ({
  platform: instance.platform,
  version: instance.version ?? '',
  supports: getSupports(instance),
  userVariables: getVariableFields(instance.userVariables),
})

// platform(或别名) -> { instance, id, alias, originalPlatform }
const loadedPlugins = new Map<string, { instance: MFPluginInstance, id: string, alias?: string, originalPlatform: string }>()

// 当前正在播放的 MF 音频自定义请求头，由 webRequest 底层注入以绕过防盗链
let currentAudioHeaders: Record<string, string> | null = null
let isWebRequestRegistered = false

const getPluginDir = () => {
  const dir = path.join(app.getPath('userData'), 'blive_mf_plugins')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

const variables = createVariableStore(getPluginDir, safeStorage)

// 底层拦截：为媒体资源自动注入自定义 HTTP 头，绕过平台的防盗链验证机制
export const registerWebRequest = () => {
  if (isWebRequestRegistered) return
  isWebRequestRegistered = true
  const ses = session.fromPartition('persist:win-main')
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.resourceType == 'media' && currentAudioHeaders) {
      const requestHeaders = { ...details.requestHeaders }
      for (const [key, val] of Object.entries(currentAudioHeaders)) {
        requestHeaders[key] = val
      }
      callback({ requestHeaders })
      return
    }
    callback({})
  })
}

export const setAudioHeaders = (headers: Record<string, string> | null) => {
  currentAudioHeaders = headers
}

// 在沙箱内执行插件代码并返回实例（不注册到已加载列表）
const evalPluginCode = (code: string, id?: string): MFPluginInstance => {
  const _module: { exports: any } = { exports: {} }
  const env = { getUserVariables: () => id ? variables.read(id) : {}, os: process.platform, appVersion: 'lx-music-blive', lang: 'zh-CN' }
  const _process = { platform: process.platform, version: process.versions.node, env }

  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  Function(`'use strict'; return function(require, __musicfree_require, module, exports, console, env, process) { ${code} }`)()(mfRequire, mfRequire, _module, _module.exports, console, env, _process)

  const instance: MFPluginInstance = _module.exports.default ? _module.exports.default : _module.exports
  if (!instance?.platform) throw new Error('无效插件：缺少 platform 字段')
  return instance
}

const loadPluginCode = (code: string, id: string, alias?: string): { success: boolean, msg?: string, info?: MFPluginInfo } => {
  try {
    const instance = evalPluginCode(code, id)
    const originalPlatform = instance.platform
    // 🌟 共存导入的插件用别名覆盖平台名（作为唯一标识注册）
    if (alias) instance.platform = alias
    const info = { id, ...getPluginMeta(instance), alias }
    loadedPlugins.set(instance.platform, { instance, id, alias, originalPlatform })
    return { success: true, info }
  } catch (err: any) {
    return { success: false, msg: err.message }
  }
}

// 🌟 只试运行插件代码返回信息，不注册、不落盘（导入前的同名冲突检查用）
export const probePluginCode = (code: string): { success: boolean, msg?: string, info?: Omit<MFPluginInfo, 'id'> } => {
  try {
    const instance = evalPluginCode(code)
    return { success: true, info: getPluginMeta(instance) }
  } catch (err: any) {
    return { success: false, msg: err.message }
  }
}

// 🌟 导入遇到同名插件时的询问弹窗：0=取消 1=替换 2=同时保留（共存）
export const askImportConflict = async(data: { platform: string, version?: string, oldVersion?: string }): Promise<number> => {
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'MusicFree 插件导入',
    message: `已存在同名插件「${data.platform}」${data.oldVersion ? `（当前 v${data.oldVersion}）` : ''}`,
    detail: `要导入的插件：${data.platform}${data.version ? ` v${data.version}` : ''}\n\n「替换」将覆盖现有插件；「同时保留」会以“${data.platform} (2)”这样的别名共存导入。`,
    buttons: ['取消', '替换', '同时保留'],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
  })
  return response
}

// 🌟 在线导入/订阅导入的文本下载（axios 已作为 MF 运行时依赖打包）
const downloadText = async(url: string): Promise<string> => {
  const resp = await mfPackages.axios.get(url, {
    timeout: 30000,
    responseType: 'text',
    maxContentLength: 10 * 1024 * 1024,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    transformResponse: [(data: any) => data],
  })
  if (typeof resp.data != 'string') return JSON.stringify(resp.data)
  return resp.data
}

// 版本号对比：按数字段比较，a > b 返回 1
const compareVer = (a: string, b: string): number => {
  const pa = String(a).split('.')
  const pb = String(b).split('.')
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = parseInt(pa[i] ?? '0') || 0
    const nb = parseInt(pb[i] ?? '0') || 0
    if (na != nb) return na > nb ? 1 : -1
  }
  return 0
}

let importIdCounter = 0
const createPluginId = () => `mf_${Date.now().toString(36)}${(importIdCounter++).toString(36)}`

// 启动/设置变更时按插件列表重新加载全部插件
export const loadPlugins = (plugins: MFPluginInfo[]): MFPluginInfo[] => {
  loadedPlugins.clear()
  variables.clearCache()
  const dir = getPluginDir()
  const loaded: MFPluginInfo[] = []
  for (const plugin of plugins) {
    const filePath = path.join(dir, `${plugin.id}.js`)
    if (!fs.existsSync(filePath)) continue
    const result = loadPluginCode(fs.readFileSync(filePath, 'utf-8'), plugin.id, plugin.alias)
    if (result.success && result.info) loaded.push(result.info)
    else log.error('[blive] load mf plugin failed:', plugin.platform, result.msg)
  }
  return loaded
}

// 🌟 扫描插件目录，返回配置中未登记的插件信息（试加载校验有效性，不注册到已加载列表）
export const scanPluginDir = (knownIds: string[]): MFPluginInfo[] => {
  const dir = getPluginDir()
  const known = new Set(knownIds)
  const found: MFPluginInfo[] = []
  let files: string[]
  try {
    files = fs.readdirSync(dir)
  } catch {
    return found
  }
  for (const file of files) {
    if (!file.endsWith('.js')) continue
    const id = file.slice(0, -3)
    if (known.has(id)) continue
    try {
      const instance = evalPluginCode(fs.readFileSync(path.join(dir, file), 'utf-8'))
      found.push({ id, ...getPluginMeta(instance) })
    } catch (err: any) {
      log.error('[blive] scan mf plugin failed:', file, err.message)
    }
  }
  return found
}

// 从代码字符串导入插件（本地/在线/订阅导入共用），成功后落盘；alias 用于同名共存导入
export const importPluginFromCode = (code: string, alias?: string, id = createPluginId()): { success: boolean, msg?: string, info?: MFPluginInfo } => {
  const result = loadPluginCode(code, id, alias)
  if (!result.success) return result
  fs.writeFileSync(path.join(getPluginDir(), `${id}.js`), code, 'utf-8')
  return result
}

// 🌟 任务3：带同名冲突检查的导入 —— 同名(platform)插件已存在时弹窗询问：取消 / 替换 / 同时保留（共存）
export const importPluginWithCheck = async(code: string): Promise<{ success: boolean, msg?: string, info?: MFPluginInfo }> => {
  const probe = probePluginCode(code)
  if (!probe.success || !probe.info) return { success: false, msg: probe.msg }
  const existing = loadedPlugins.get(probe.info.platform)
  if (!existing) return importPluginFromCode(code)

  const choice = await askImportConflict({
    platform: probe.info.platform,
    version: probe.info.version,
    oldVersion: existing.instance.version,
  })
  if (choice == 0) return { success: false, msg: 'canceled' }
  // 确认替换时沿用安装 ID，同时保留的副本则使用新 ID。
  if (choice == 1) return importPluginFromCode(code, existing.alias, existing.id)

  let alias = ''
  for (let i = 2; ; i++) {
    alias = `${probe.info.platform} (${i})`
    if (!loadedPlugins.has(alias)) break
  }
  return importPluginFromCode(code, alias)
}

// 🌟 下载纯文本（渲染进程在线导入插件时先下载再走冲突检查流程）
export const downloadPluginText = async(url: string): Promise<string> => {
  return downloadText(url)
}

// 弹出文件选择框导入插件，返回插件信息（由渲染进程写入设置）
export const importPlugin = async(): Promise<{ success: boolean, msg?: string, info?: MFPluginInfo }> => {
  const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Javascript', extensions: ['js'] }] })
  if (canceled || !filePaths.length) return { success: false, msg: 'canceled' }
  const code = fs.readFileSync(filePaths[0], 'utf-8')
  return importPluginWithCheck(code)
}

// 🌟 在线导入插件：下载 JS 后导入
export const importPluginOnline = async(url: string): Promise<{ success: boolean, msg?: string, info?: MFPluginInfo }> => {
  let code: string
  try {
    code = await downloadText(url)
  } catch (err: any) {
    return { success: false, msg: `下载失败: ${err.message as string}` }
  }
  return importPluginWithCheck(code)
}

// ==================== 🌟 订阅导入 ====================

export interface MFSubscribeItem {
  name?: string
  url: string
  version?: string
}

export interface MFSubscribeImportResult {
  name: string
  url: string
  success: boolean
  msg?: string
  info?: MFPluginInfo
}

// 下载并解析订阅文件（{ plugins: [{ name, url, version }] }）
export const fetchSubscribe = async(url: string): Promise<MFSubscribeItem[]> => {
  const text = await downloadText(url)
  return parseSubscribe(text)
}

export const parseSubscribe = (text: string): MFSubscribeItem[] => {
  let data: any
  try {
    data = typeof text == 'string' ? JSON.parse(text) : text
  } catch {
    throw new Error('订阅文件不是有效的 JSON')
  }
  const plugins = data?.plugins
  if (!Array.isArray(plugins)) throw new Error('订阅文件缺少 plugins 数组')
  const items: MFSubscribeItem[] = []
  for (const item of plugins) {
    if (typeof item?.url != 'string' || !/^https?:\/\//.test(item.url)) continue
    items.push({ name: typeof item.name == 'string' ? item.name : '', url: item.url, version: typeof item.version == 'string' ? item.version : '' })
  }
  if (!items.length) throw new Error('订阅文件中没有有效的插件条目')
  return items
}

// 按订阅条目逐个下载并导入插件
export const importSubscribe = async(items: MFSubscribeItem[]): Promise<MFSubscribeImportResult[]> => {
  const results: MFSubscribeImportResult[] = []
  for (const item of items) {
    const name = item.name ?? ''
    try {
      const code = await downloadText(item.url)
      const result = importPluginFromCode(code)
      if (result.success && result.info) {
        results.push({ name: name || result.info.platform, url: item.url, success: true, info: result.info })
      } else {
        results.push({ name, url: item.url, success: false, msg: result.msg })
      }
    } catch (err: any) {
      results.push({ name, url: item.url, success: false, msg: err.message })
    }
  }
  return results
}

// ==================== 🌟 在线更新检查 ====================

export interface MFPluginUpdateInfo {
  id: string
  platform: string
  version: string
  newVersion: string
}

// 重新下载插件源码对比版本号，返回有新版本的插件列表
export const checkPluginUpdates = async(plugins: Array<{ id: string, platform: string, version: string, sourceUrl: string }>): Promise<MFPluginUpdateInfo[]> => {
  const updates: MFPluginUpdateInfo[] = []
  await Promise.allSettled(plugins.map(async(plugin) => {
    if (!plugin.sourceUrl) return
    const code = await downloadText(plugin.sourceUrl)
    const instance = evalPluginCode(code)
    const newVersion = instance.version ?? ''
    if (!newVersion || !plugin.version) return
    if (compareVer(newVersion, plugin.version) > 0) {
      updates.push({ id: plugin.id, platform: plugin.platform, version: plugin.version, newVersion })
    }
  }))
  return updates
}

// 按插件 id 查找已加载条目（用于更新时保留共存别名）
const findLoadedById = (id: string) => {
  for (const plugin of loadedPlugins.values()) {
    if (plugin.id == id) return plugin
  }
  return null
}

const getInstalledFile = (id: string) => {
  const file = path.join(getPluginDir(), id + '.js')
  if (!id || path.basename(id) != id || !fs.existsSync(file)) throw new Error('Plugin not found')
  return file
}

export const getPluginVariables = (id: string) => {
  const file = getInstalledFile(id)
  // 旧版设置可能没有字段声明，按需读取未加载的插件，不将其加入启用列表。
  const instance = findLoadedById(id)?.instance ?? evalPluginCode(fs.readFileSync(file, 'utf-8'))
  const fields = getVariableFields(instance.userVariables)
  const values = variables.read(id)
  return fields.map(field => ({ ...field, value: Object.hasOwn(values, field.key) ? values[field.key] : '' }))
}

export const setPluginVariables = (id: string, values: Record<string, string>) => {
  getInstalledFile(id)
  variables.save(id, values)
}

// 🌟 从来源地址在线更新插件：旧版自动备份
export const updatePluginOnline = async(id: string, url: string): Promise<{ success: boolean, msg?: string, info?: MFPluginInfo }> => {
  const oldPath = path.join(getPluginDir(), `${id}.js`)
  if (!fs.existsSync(oldPath)) return { success: false, msg: '原插件文件不存在' }
  let code: string
  try {
    code = await downloadText(url)
  } catch (err: any) {
    return { success: false, msg: `下载失败: ${err.message as string}` }
  }
  const oldAlias = findLoadedById(id)?.alias
  const result = loadPluginCode(code, id, oldAlias)
  if (!result.success || !result.info) {
    // 加载失败时恢复旧插件
    loadPluginCode(fs.readFileSync(oldPath, 'utf-8'), id, oldAlias)
    return { success: false, msg: result.msg ?? '插件加载失败' }
  }
  try {
    fs.copyFileSync(oldPath, path.join(getPluginDir(), `${id}.${Date.now().toString(36)}.bak`))
  } catch (err: any) {
    log.error('[blive] backup mf plugin failed:', err.message)
  }
  fs.writeFileSync(oldPath, code, 'utf-8')
  return result
}

export const removePlugin = (id: string) => {
  variables.remove(id)
  for (const [platform, plugin] of loadedPlugins) {
    if (plugin.id == id) loadedPlugins.delete(platform)
  }
  const filePath = path.join(getPluginDir(), `${id}.js`)
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch {}
  return { success: true }
}

// 🌟 一键更新插件：选择新插件文件，platform 相同则替换，旧版本自动备份为 .bak
export const updatePlugin = async(id: string): Promise<{ success: boolean, msg?: string, info?: MFPluginInfo }> => {
  const oldPath = path.join(getPluginDir(), `${id}.js`)
  if (!fs.existsSync(oldPath)) return { success: false, msg: '原插件文件不存在' }
  const { canceled, filePaths } = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Javascript', extensions: ['js'] }] })
  if (canceled || !filePaths.length) return { success: false, msg: 'canceled' }
  const code = fs.readFileSync(filePaths[0], 'utf-8')

  // 先在不落盘的情况下试加载，校验 platform 一致（共存别名插件按原始平台名校验并保留别名）
  const oldEntry = findLoadedById(id)
  const oldAlias = oldEntry?.alias
  const oldPlatform = oldEntry?.originalPlatform ?? ''
  const probe = probePluginCode(code)
  if (!probe.success || !probe.info) return { success: false, msg: probe.msg ?? '插件加载失败' }
  if (oldPlatform && probe.info.platform != oldPlatform) {
    return { success: false, msg: `插件平台不匹配：原为 "${oldPlatform}"，新文件为 "${probe.info.platform}"` }
  }
  const result = loadPluginCode(code, id, oldAlias)
  if (!result.success || !result.info) {
    // 加载失败时恢复旧插件
    loadPluginCode(fs.readFileSync(oldPath, 'utf-8'), id, oldAlias)
    return { success: false, msg: result.msg ?? '插件加载失败' }
  }

  // 旧版自动备份（带时间戳，多次更新不覆盖）
  try {
    fs.copyFileSync(oldPath, path.join(getPluginDir(), `${id}.${Date.now().toString(36)}.bak`))
  } catch (err: any) {
    log.error('[blive] backup mf plugin failed:', err.message)
  }
  fs.writeFileSync(oldPath, code, 'utf-8')
  return result
}

// 所有插件并发搜索，结果打上 _platform 标记
// 🌟 结果按插件加载顺序拼接、各插件内部保持其返回顺序（点歌不再按相关度重排）
export const searchAll = async(keyword: string): Promise<any[]> => {
  const platforms = [...loadedPlugins.keys()]
  const results = await Promise.all(platforms.map(async(platform) => {
    const plugin = loadedPlugins.get(platform)!.instance
    if (!plugin.search) return []
    try {
      const res = await plugin.search(keyword, 1, 'music')
      const list = res?.data ?? []
      for (const item of list) item._platform = platform
      return list
    } catch {
      return []
    }
  }))
  return results.flat()
}

// 🌟 单插件分页搜索（MF 深度整合：搜索页按插件平台分标签）
export const searchPlatform = async(platform: string, keyword: string, page: number, type: 'music' | 'artist' | 'album' = 'music'): Promise<{ list: any[], isEnd: boolean }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.search) throw new Error(`无 "${platform}" 平台插件或插件不支持搜索`)
  const res = await plugin.search(keyword, page, type)
  const list = res?.data ?? []
  for (const item of list) item._platform = platform
  return { list, isEnd: res?.isEnd !== false }
}

// 🌟 排行榜列表（返回 MF 原始榜单树，渲染进程负责扁平化与缓存原始对象）
// Keep the plugin's original entity fields: some platforms need more than an ID.
export const getCatalogPage = async(platform: string, item: any, page: number, kind: 'artist' | 'album' | 'albums') => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin || !item || !Number.isSafeInteger(page) || page < 1) return null
  let rows: any[] | undefined
  let isEnd: boolean | undefined
  let albumItem: any
  if (kind == 'album') {
    if (plugin.getAlbumInfo) {
      const result = await plugin.getAlbumInfo(item, page)
      rows = result?.musicList ?? result?.albumItem?.musicList
      albumItem = result?.albumItem
      isEnd = result?.isEnd
    }
    if (!rows && page == 1) rows = item.musicList
  } else {
    if (!plugin.getArtistWorks || (kind != 'artist' && kind != 'albums')) return null
    const result = await plugin.getArtistWorks(item, page, kind == 'albums' ? 'album' : 'music')
    rows = result?.data
    isEnd = result?.isEnd
  }
  if (!Array.isArray(rows)) return null
  const list = rows.filter(Boolean).map(row => ({ ...row, _platform: platform }))
  return { list, albumItem, isEnd: isEnd !== false || !list.length }
}

export const getTopLists = async(platform: string): Promise<any[]> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getTopLists) throw new Error(`无 "${platform}" 平台插件或插件不支持排行榜`)
  return (await plugin.getTopLists()) ?? []
}

// 🌟 排行榜详情，兼容插件返回 musicList 或 topListItem.musicList 两种形态
export const getTopListDetail = async(platform: string, topListItem: any, page: number): Promise<{ list: any[], isEnd: boolean }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getTopListDetail) throw new Error(`无 "${platform}" 平台插件或插件不支持排行榜`)
  const res = await plugin.getTopListDetail(topListItem, page)
  const list = res?.musicList ?? res?.topListItem?.musicList ?? []
  for (const item of list) item._platform = platform
  return { list, isEnd: res?.isEnd !== false }
}

// ==================== 🌟 歌单广场（歌单页 MF 集成） ====================

// 歌单分类标签（可能包含 pinned 置顶标签与分组标签）
export const getRecommendSheetTags = async(platform: string): Promise<{ pinned?: any[], data?: any[] }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getRecommendSheetTags) return {}
  return (await plugin.getRecommendSheetTags()) ?? {}
}

// 按标签获取推荐歌单列表
export const getRecommendSheetsByTag = async(platform: string, tag: any, page: number): Promise<{ list: any[], isEnd: boolean }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getRecommendSheetsByTag) throw new Error(`无 "${platform}" 平台插件或插件不支持歌单广场`)
  const res = await plugin.getRecommendSheetsByTag(tag ?? {}, page)
  return { list: res?.data ?? [], isEnd: res?.isEnd !== false }
}

// 歌单详情（歌曲列表），兼容返回 musicList 或 sheetItem.musicList 两种形态
export const getMusicSheetInfo = async(platform: string, sheetItem: any, page: number): Promise<{ list: any[], isEnd: boolean, sheetItem: any }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getMusicSheetInfo) throw new Error(`无 "${platform}" 平台插件或插件不支持获取歌单`)
  const res = await plugin.getMusicSheetInfo(sheetItem ?? {}, page)
  const list = res?.musicList ?? res?.sheetItem?.musicList ?? []
  for (const item of list) item._platform = platform
  return { list, isEnd: res?.isEnd !== false, sheetItem: res?.sheetItem ?? sheetItem }
}

// 🌟 MF 插件标准音质等级；根据音质喜好决定尝试顺序，逐级降级直到拿到有效链接
// 指定 quality（下载选音质）时从该音质起逐级降级，忽略音质喜好
const MF_QUALITY_ORDER_HIGH = ['super', 'high', 'standard', 'low'] as const
const MF_QUALITY_ORDER_LOW = ['low', 'standard', 'high', 'super'] as const
export const getMediaSource = async(platform: string, songInfo: any, qualityPreference: 'high' | 'low' = 'high', quality?: string): Promise<{ url: string, headers: Record<string, string> | null, quality: string }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getMediaSource) throw new Error(`无 "${platform}" 平台插件或插件不支持获取音源`)
  let order: readonly string[] = qualityPreference == 'low' ? MF_QUALITY_ORDER_LOW : MF_QUALITY_ORDER_HIGH
  if (quality) {
    const idx = MF_QUALITY_ORDER_HIGH.indexOf(quality as typeof MF_QUALITY_ORDER_HIGH[number])
    if (idx > -1) order = MF_QUALITY_ORDER_HIGH.slice(idx)
  }
  let lastErr: Error | null = null
  for (const quality of order) {
    try {
      const result = await plugin.getMediaSource(songInfo, quality)
      if (result?.url) return { url: result.url, headers: result.headers ?? null, quality }
    } catch (err: any) {
      lastErr = err
    }
  }
  throw lastErr ?? new Error('插件未返回有效链接')
}

export const getLyric = async(platform: string, songInfo: any): Promise<{ rawLrc: string, translation: string }> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getLyric) throw new Error('插件不支持获取歌词')
  const result = await plugin.getLyric(songInfo)
  return { rawLrc: result?.rawLrc ?? '', translation: result?.translation ?? '' }
}

export const getMusicInfo = async(platform: string, songInfo: any): Promise<any> => {
  const plugin = loadedPlugins.get(platform)?.instance
  if (!plugin?.getMusicInfo) throw new Error('插件不支持获取歌曲信息')
  return plugin.getMusicInfo(songInfo)
}

// 🌟 MF 插件歌单导入：依次尝试各插件的 importMusicSheet(url)，首个返回非空列表者胜出
export const importMusicSheet = async(url: string): Promise<{ success: boolean, msg?: string, platform?: string, songs?: any[] }> => {
  if (!loadedPlugins.size) return { success: false, msg: '未导入任何 MF 插件' }
  const errors: string[] = []
  for (const [platform, { instance }] of loadedPlugins) {
    if (typeof instance.importMusicSheet != 'function') continue
    try {
      const list = await instance.importMusicSheet(url)
      if (Array.isArray(list) && list.length) {
        for (const it of list) it._platform = it.platform || platform
        return { success: true, platform, songs: list }
      }
    } catch (err: any) {
      errors.push(`${platform}: ${err.message ?? err}`)
    }
  }
  return { success: false, msg: errors[0] ?? '所有 MF 插件均无法解析该链接（插件需支持 importMusicSheet）' }
}

export const getLoadedPlugins = (): MFPluginInfo[] => {
  return [...loadedPlugins.values()].map(({ instance, id, alias }) => ({ id, ...getPluginMeta(instance), alias }))
}
