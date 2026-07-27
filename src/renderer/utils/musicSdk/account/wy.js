/**
 * 🌟 网易云音乐 账号接口（Cookie / 扫码登录）
 *
 * 能力：
 *   - 扫码登录：生成二维码 → 轮询扫码状态 → 成功后取回 Cookie（MUSIC_U）
 *   - 用户信息：昵称 / 头像 / uid
 *   - 用户歌单：登录账号创建与收藏的所有歌单
 *   - 音频链接：用账号 Cookie 直接请求官方 player/url 接口（VIP 账号可解锁高音质）
 */
import { httpFetch } from '../../request'
import { weapi } from '../wy/utils/crypto'
import { getCookie } from '../../cookieManager'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const buildHeaders = (cookie) => ({
  'User-Agent': UA,
  origin: 'https://music.163.com',
  Referer: 'https://music.163.com',
  cookie,
})

const wPost = async(url, data, cookie = getCookie('wy')) => {
  const req = httpFetch(url, {
    method: 'post',
    headers: buildHeaders(cookie),
    form: weapi(data),
  })
  return req.promise
}

/** 音质映射：LX → 网易 level（jyeffect=臻品音效，jymaster=臻品母带，与歌单元数据的 atmos/master 命名对应） */
const QUALITY_LEVEL = {
  '128k': 'standard',
  '192k': 'higher',
  '320k': 'exhigh',
  flac: 'lossless',
  flac24bit: 'hires',
  hires: 'hires',
  atmos: 'jyeffect',
  master: 'jymaster',
}

/**
 * 获取登录用户信息
 * @param {string} [cookieOverride] 可选：显式传入 Cookie（扫码登录成功后设置尚未落盘时使用）
 * @returns {{ uid, nickname, avatar }}
 */
export const getUserInfo = async(cookieOverride) => {
  const { body } = await wPost('https://music.163.com/weapi/w/nuser/account/get', {}, cookieOverride ?? getCookie('wy'))
  if (body?.code !== 200 || !body.profile) throw new Error('wy: 获取用户信息失败，Cookie 可能已失效')
  return {
    uid: String(body.account?.id ?? body.profile.userId),
    nickname: body.profile.nickname ?? '',
    avatar: body.profile.avatarUrl ?? '',
  }
}

/**
 * 获取登录用户的所有歌单（创建 + 收藏）
 * @returns [{ id, name, count, img, author }]
 */
export const getUserPlaylists = async() => {
  const user = await getUserInfo()
  const { body } = await wPost('https://music.163.com/weapi/user/playlist', {
    uid: user.uid,
    limit: 200,
    offset: 0,
    includeVideo: true,
  })
  if (body?.code !== 200) throw new Error('wy: 获取歌单列表失败')
  return (body.playlist ?? []).map(p => ({
    id: String(p.id),
    name: p.name,
    count: p.trackCount,
    img: p.coverImgUrl,
    author: p.creator?.nickname ?? '',
  }))
}

/**
 * 用账号 Cookie 获取音频链接
 * @returns {{ promise, cancelHttp }} promise → { url, type }
 */
export const getMusicUrl = (songInfo, type) => {
  const cookie = getCookie('wy')
  // 🌟 未映射的音质直接失败（由调用方回退到自定义源取链），
  // 原实现 ?? 'standard' 会静默请求标准音质却谎报为所选音质
  const level = QUALITY_LEVEL[type]
  if (!level) {
    return {
      cancelHttp: () => {},
      promise: Promise.reject(new Error(`wy account: 不支持的音质 ${type}`)),
    }
  }
  const requestObj = httpFetch('https://music.163.com/weapi/song/enhance/player/url/v1', {
    method: 'post',
    headers: buildHeaders(cookie),
    form: weapi({
      ids: `[${songInfo.songmid}]`,
      level,
      encodeType: 'flac',
    }),
  })
  return {
    cancelHttp: () => { requestObj.cancelHttp() },
    promise: requestObj.promise.then(({ body }) => {
      const data = body?.data?.[0]
      if (body?.code !== 200 || !data?.url) return Promise.reject(new Error('wy account: 获取播放链接失败'))
      // 🌟 账号无对应权限时该接口会静默返回低音质链接（data.level 为实际音质），
      // 此时按失败处理让调用方回退到自定义源，避免下载到谎报音质的文件
      if (data.level && data.level !== level) return Promise.reject(new Error(`wy account: 账号无 ${type} 权限（实际返回 ${data.level}）`))
      return { url: data.url, type }
    }),
  }
}

// ==================== 扫码登录 ====================

/**
 * 创建登录二维码
 * @returns {{ key, qrContent }} qrContent 为二维码内容（供前端渲染）
 */
// 未登录状态下的基础 Cookie（缺少 os 字段时部分环境 803 响应不下发 MUSIC_U）
const QR_BASE_COOKIE = 'os=pc; appver=2.9.7'

export const createLoginQr = async() => {
  const { body } = await wPost('https://music.163.com/weapi/login/qrcode/unikey', { type: 1 }, QR_BASE_COOKIE)
  if (body?.code !== 200 || !body.unikey) throw new Error('wy: 创建二维码失败')
  return {
    key: body.unikey,
    qrContent: `https://music.163.com/login?codekey=${body.unikey}`,
  }
}

/**
 * 查询扫码状态
 * @returns {{ status: 'waiting'|'scanned'|'success'|'expired', cookie? }}
 */
export const checkLoginQr = async(key) => {
  const resp = await wPost('https://music.163.com/weapi/login/qrcode/client/login', { key, type: 1 }, QR_BASE_COOKIE)
  const { body } = resp
  switch (body?.code) {
    case 800: return { status: 'expired' }
    case 801: return { status: 'waiting' }
    case 802: return { status: 'scanned' }
    case 803: {
      // 登录成功，从响应头提取 Cookie（保留全部字段，MUSIC_U 为必需）
      const setCookies = resp.headers?.['set-cookie'] ?? []
      const cookie = (Array.isArray(setCookies) ? setCookies : [setCookies])
        .map(c => String(c).split(';')[0].trim())
        .filter(c => /^[\w.-]+=/.test(c) && !/^[\w.-]+=$/.test(c))
        .join('; ')
      console.log('[wy qr] 登录成功，提取到 Cookie 字段:', cookie.split('; ').map(c => c.split('=')[0]).join(','))
      if (!/MUSIC_U=/.test(cookie)) throw new Error('wy: 登录成功但未获取到 MUSIC_U（set-cookie 缺失）')
      return { status: 'success', cookie }
    }
    default: return { status: 'waiting' }
  }
}
