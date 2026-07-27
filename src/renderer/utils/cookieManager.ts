/**
 * 🌟 平台账号 Cookie 管理工具（账号登录）
 *
 * Cookie 用途：
 *   1. 账号登录后直接向平台官方接口请求音频链接（优先于自定义源）
 *   2. 拉取登录账号的云端歌单（歌单同步）
 *
 * 支持的平台：
 *   - wy 网易云音乐  https://music.163.com （支持扫码登录）
 *   - tx QQ 音乐     https://y.qq.com
 *   - kg 酷狗音乐    https://www.kugou.com
 *   - kw 酷我音乐    https://www.kuwo.cn
 *   - mg 咪咕音乐    https://music.migu.cn
 */

import { appSetting, updateSetting } from '@renderer/store/setting'

/** 支持账号登录的平台标识 */
export type AccountSource = 'wy' | 'tx' | 'kg' | 'kw' | 'mg'

export const ACCOUNT_SOURCES: AccountSource[] = ['wy', 'tx', 'kg', 'kw', 'mg']

/** 平台对应的设置项 key */
const SOURCE_SETTING_KEY: Record<AccountSource, 'cookie.wy' | 'cookie.tx' | 'cookie.kg' | 'cookie.kw' | 'cookie.mg'> = {
  wy: 'cookie.wy',
  tx: 'cookie.tx',
  kg: 'cookie.kg',
  kw: 'cookie.kw',
  mg: 'cookie.mg',
}

/** 平台对应的官网域名（便于用户登录后取 Cookie） */
export const SOURCE_DOMAIN: Record<AccountSource, string> = {
  wy: 'music.163.com',
  tx: 'y.qq.com',
  kg: 'www.kugou.com',
  kw: 'www.kuwo.cn',
  mg: 'music.migu.cn',
}

/**
 * 获取指定平台的 Cookie 字符串（未设置返回空串）
 */
export const getCookie = (source: AccountSource): string => {
  return appSetting[SOURCE_SETTING_KEY[source]] ?? ''
}

/**
 * 保存指定平台的 Cookie
 */
export const setCookie = (source: AccountSource, cookie: string) => {
  updateSetting({ [SOURCE_SETTING_KEY[source]]: cookie.trim() })
}

/**
 * 判断指定平台是否已设置 Cookie
 */
export const hasCookie = (source: AccountSource): boolean => {
  return getCookie(source).trim().length > 0
}

/**
 * 从 Cookie 字符串中提取指定字段的值
 */
export const getCookieValue = (cookie: string, name: string): string | null => {
  if (!cookie) return null
  const match = new RegExp(`(?:^|[;\\s])${name}\\s*=\\s*([^;]+)`).exec(cookie)
  return match ? match[1].trim() : null
}

/**
 * 判断 Cookie 是否看起来有效（启发式，仅用于 UI 提示与登录判定）
 */
export const isCookieValid = (source: AccountSource, cookie?: string): boolean => {
  const c = cookie ?? getCookie(source)
  if (!c.trim()) return false
  switch (source) {
    case 'wy': return !!getCookieValue(c, 'MUSIC_U')
    case 'tx': return (!!getCookieValue(c, 'uin') || !!getCookieValue(c, 'wxuin')) && (!!getCookieValue(c, 'qqmusic_key') || !!getCookieValue(c, 'qm_keyst'))
    // kg/kw/mg 各登录方式产生的 Cookie 字段差异很大，采用宽松校验（至少一个 k=v 对），
    // 字段不全时由具体 API 调用抛出明确错误
    case 'kg': return !!getCookieValue(c, 'token') || !!getCookieValue(c, 'KuGoo') || !!getCookieValue(c, 'kg_mid') || /=\S/.test(c)
    case 'kw': return !!getCookieValue(c, 'kw_token') || c.includes('Hm_Iuvt_') || /=\S/.test(c)
    case 'mg': return !!getCookieValue(c, 'pacmtoken') || !!getCookieValue(c, 'migu_music_sid') || !!getCookieValue(c, 'USER_ID') || /=\S/.test(c)
    default: return false
  }
}

/**
 * 是否启用「登录账号播放优先」
 */
export const isPlayWithAccountEnabled = (): boolean => {
  return appSetting['cookie.playWithAccount'] !== false
}

/**
 * 已登录（Cookie 有效）的平台列表
 */
export const getLoggedInSources = (): AccountSource[] => {
  return ACCOUNT_SOURCES.filter(s => isCookieValid(s))
}
