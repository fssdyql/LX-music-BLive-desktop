/**
 * 🌟 平台账号接口汇总（账号登录 / 歌单同步 / 账号取链）
 *
 * 每个平台模块导出：
 *   - getUserInfo(): Promise<{ uid, nickname, avatar }>
 *   - getUserPlaylists(): Promise<[{ id, name, count, img, author }]>
 *   - getMusicUrl(songInfo, type): { promise, cancelHttp }
 *   - （仅 wy）createLoginQr / checkLoginQr：扫码登录
 */
import * as wy from './wy'
import * as tx from './tx'
import * as kg from './kg'
import * as kw from './kw'
import * as mg from './mg'
import { isCookieValid, isPlayWithAccountEnabled } from '../../cookieManager'

const accountApi = {
  wy,
  tx,
  kg,
  kw,
  mg,
}

export default accountApi

/**
 * 判断指定平台是否可用账号取链（已登录 + 开关开启）
 */
export const canUseAccountPlay = (source) => {
  return Boolean(accountApi[source]) && isPlayWithAccountEnabled() && isCookieValid(source)
}

/**
 * 尝试用登录账号获取音频链接（失败时抛错，由调用方回退到自定义源）
 * @returns Promise<{ url, type }>
 */
export const getAccountMusicUrl = async(source, songInfo, type) => {
  if (!canUseAccountPlay(source)) throw new Error(`account: ${source} not logged in`)
  return accountApi[source].getMusicUrl(songInfo, type).promise
}
