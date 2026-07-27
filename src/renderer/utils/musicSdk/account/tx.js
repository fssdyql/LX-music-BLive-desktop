/**
 * 🌟 QQ 音乐 账号接口（Cookie 登录）
 *
 * Cookie 获取方式：浏览器登录 https://y.qq.com 后从 DevTools 网络请求头复制完整 Cookie
 *   （需包含 uin 与 qqmusic_key/qm_keyst，建议带 p_skey 以便计算 g_tk）
 *
 * 能力：
 *   - 用户信息：从 Cookie 解析 uin，并尝试拉取昵称
 *   - 用户歌单：自建歌单（fcg_user_created_diss）+ 收藏歌单（fcg_get_profile_order_asset）
 *   - 音频链接：musicu.fcg vkey.GetVkeyServer/CgiGetVkey（绿钻账号可解锁高音质）
 */
import { httpFetch } from '../../request'
import { getCookie, getCookieValue } from '../../cookieManager'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const buildHeaders = (cookie) => ({
  'User-Agent': UA,
  origin: 'https://y.qq.com',
  Referer: 'https://y.qq.com/',
  cookie,
})

const getUin = (cookie) => {
  const uin = getCookieValue(cookie, 'uin') ?? getCookieValue(cookie, 'wxuin') ?? ''
  return uin.replace(/\D/g, '')
}

/** 腾讯通用 g_tk 计算（优先 p_skey，其次 skey / p_lskey / qqmusic_key） */
const getGtk = (cookie) => {
  const skey = getCookieValue(cookie, 'p_skey') ??
    getCookieValue(cookie, 'skey') ??
    getCookieValue(cookie, 'p_lskey') ??
    getCookieValue(cookie, 'qqmusic_key') ?? ''
  let hash = 5381
  for (let i = 0; i < skey.length; i++) {
    hash += (hash << 5) + skey.charCodeAt(i)
  }
  return hash & 0x7fffffff
}

/** 登录态密钥（authst）：qm_keyst 与 qqmusic_key 等价 */
const getAuthst = (cookie) => {
  return getCookieValue(cookie, 'qm_keyst') ?? getCookieValue(cookie, 'qqmusic_key') ?? ''
}

/** 登录类型：微信=1，QQ=2（cookie 中带 tmeLoginType 时以其为准） */
const getLoginType = (cookie) => {
  const t = getCookieValue(cookie, 'tmeLoginType')
  if (t) return Number(t)
  return getCookieValue(cookie, 'wxuin') ? 1 : 2
}

/** musicu.fcg 通用 comm 参数（照抄已验证可用的实现，缺字段会导致 purl 为空） */
const buildComm = (cookie) => {
  const uin = getUin(cookie)
  const gtk = getGtk(cookie)
  return {
    uin,
    qq: uin,
    format: 'json',
    inCharset: 'utf-8',
    outCharset: 'utf-8',
    notice: 0,
    platform: 'yqq.json',
    needNewCode: 0,
    ct: 24,
    cv: 4747474,
    authst: getAuthst(cookie),
    g_tk: gtk,
    g_tk_new_20200303: gtk,
    tmeLoginType: getLoginType(cookie),
  }
}

/** 音质映射：LX → 文件名前缀/后缀（RS01=Hi-Res，Q001=臻品音质，Q000=臻品音质2.0，AI00=臻品母带） */
const QUALITYS = {
  '128k': { prefix: 'M500', ext: 'mp3' },
  '320k': { prefix: 'M800', ext: 'mp3' },
  flac: { prefix: 'F000', ext: 'flac' },
  flac24bit: { prefix: 'RS01', ext: 'flac' },
  hires: { prefix: 'RS01', ext: 'flac' },
  atmos: { prefix: 'Q001', ext: 'flac' },
  atmos_plus: { prefix: 'Q000', ext: 'flac' },
  master: { prefix: 'AI00', ext: 'flac' },
}

const musicuRequest = async(reqData, cookie = getCookie('tx')) => {
  const req = httpFetch(`https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`, {
    method: 'post',
    headers: buildHeaders(cookie),
    body: JSON.stringify({
      comm: buildComm(cookie),
      ...reqData,
    }),
  })
  return req.promise
}

/**
 * 获取登录用户信息
 */
export const getUserInfo = async() => {
  const cookie = getCookie('tx')
  const uin = getUin(cookie)
  if (!uin) throw new Error('tx: Cookie 中未找到 uin')
  try {
    const { body } = await musicuRequest({
      req_1: {
        module: 'userInfo.BaseUserInfoServer',
        method: 'get_user_baseinfo_v2',
        param: { vec_uin: [uin] },
      },
    })
    const info = body?.req_1?.data?.map_userinfo?.[uin]
    return {
      uid: uin,
      nickname: info?.nick ?? `QQ ${uin}`,
      avatar: info?.headurl ?? '',
    }
  } catch {
    return { uid: uin, nickname: `QQ ${uin}`, avatar: '' }
  }
}

/** c.y.qq.com 传统 fcg 接口 GET 请求（自带 g_tk 与公共参数） */
const fcgGet = async(url, params, cookie = getCookie('tx')) => {
  const uin = getUin(cookie)
  const gtk = getGtk(cookie)
  const fullParams = {
    g_tk: gtk,
    g_tk_new_20200303: gtk,
    loginUin: uin,
    hostUin: 0,
    format: 'json',
    inCharset: 'utf8',
    outCharset: 'utf-8',
    notice: 0,
    platform: 'yqq.json',
    needNewCode: 0,
    ...params,
  }
  const query = Object.keys(fullParams).map(k => `${k}=${encodeURIComponent(fullParams[k])}`).join('&')
  const req = httpFetch(`${url}?${query}`, {
    headers: buildHeaders(cookie),
  })
  const { body } = await req.promise
  return typeof body == 'string' ? JSON.parse(body.replace(/^\w+\(|\)$/g, '')) : body
}

/**
 * 获取登录用户的所有歌单（自建 + 收藏）
 */
export const getUserPlaylists = async() => {
  const cookie = getCookie('tx')
  const uin = getUin(cookie)
  if (!uin) throw new Error('tx: Cookie 中未找到 uin')
  const lists = []
  let hasSuccess = false

  // 自建歌单
  try {
    const body = await fcgGet('https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss', {
      hostuin: uin,
      hostUin: uin,
      sin: 0,
      size: 200,
    }, cookie)
    const dissList = body?.data?.disslist ?? []
    hasSuccess = body?.code === 0
    for (const item of dissList) {
      if (!item.tid) continue // 跳过"我喜欢"占位空项
      lists.push({
        id: String(item.tid),
        name: item.diss_name ?? item.title,
        count: item.song_cnt ?? item.songnum ?? 0,
        img: item.diss_cover ?? item.picurl ?? '',
        author: '',
      })
    }
  } catch {}

  // 收藏歌单
  try {
    const body = await fcgGet('https://c.y.qq.com/fav/fcgi-bin/fcg_get_profile_order_asset.fcg', {
      ct: 20,
      cid: 205360956,
      userid: uin,
      reqtype: 3,
      sin: 0,
      ein: 99,
    }, cookie)
    const cdlist = body?.data?.cdlist ?? []
    if (body?.code === 0) hasSuccess = true
    for (const item of cdlist) {
      const id = item.dissid ?? item.tid
      if (!id) continue
      lists.push({
        id: String(id),
        name: item.dissname ?? item.title,
        count: item.songnum ?? 0,
        img: item.logo ?? item.picurl ?? '',
        author: item.nickname ?? '',
      })
    }
  } catch {}

  if (!lists.length && !hasSuccess) throw new Error('tx: 获取歌单失败，Cookie 可能已失效')
  return lists
}

/**
 * 用账号 Cookie 获取音频链接
 * 注意：filename 中 mid 需出现两次（{prefix}{mid}{mid}.{ext}），模块名为 vkey.GetVkeyServer
 */
export const getMusicUrl = (songInfo, type) => {
  const cookie = getCookie('tx')
  const uin = getUin(cookie)
  // 🌟 未映射的音质直接失败（由调用方回退到自定义源取链），
  // 原实现 ?? QUALITYS['128k'] 会静默请求 128k 文件却谎报为所选音质
  const quality = QUALITYS[type]
  if (!quality) {
    return {
      cancelHttp: () => {},
      promise: Promise.reject(new Error(`tx account: 不支持的音质 ${type}`)),
    }
  }
  const mediaMid = songInfo.strMediaMid || songInfo.songmid
  const fileName = `${quality.prefix}${mediaMid}${mediaMid}.${quality.ext}`
  const guid = String(Math.floor(Math.random() * 8999999999) + 1000000000)
  const requestObj = httpFetch(`https://u.y.qq.com/cgi-bin/musicu.fcg?_=${Date.now()}`, {
    method: 'post',
    headers: buildHeaders(cookie),
    body: JSON.stringify({
      comm: buildComm(cookie),
      req_1: {
        module: 'vkey.GetVkeyServer',
        method: 'CgiGetVkey',
        param: {
          guid,
          songmid: [songInfo.songmid],
          songtype: [0],
          filename: [fileName],
          uin,
          loginflag: 1,
          platform: '20',
        },
      },
    }),
  })
  return {
    cancelHttp: () => { requestObj.cancelHttp() },
    promise: requestObj.promise.then(({ body }) => {
      const data = body?.req_1?.data
      const purl = data?.midurlinfo?.[0]?.purl
      if (!purl) return Promise.reject(new Error('tx account: 获取播放链接失败（可能无权限或 Cookie 失效）'))
      const host = data.sip?.find(s => s.startsWith('https')) ?? data.sip?.[0] ?? 'https://ws.stream.qqmusic.qq.com/'
      return { url: host + purl, type }
    }),
  }
}
