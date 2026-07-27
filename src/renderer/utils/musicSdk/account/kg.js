/**
 * 🌟 酷狗音乐 账号接口（Cookie 登录）
 *
 * Cookie 获取方式：浏览器登录 https://www.kugou.com 后复制
 *   关键字段：KugooID（用户ID）、t（token，64位）；或聚合字段 KuGoo（内含 KugooID/t/NickName）
 *
 * 能力：
 *   - 用户信息：从 Cookie 解析 KugooID / NickName / UserName（无需请求接口）
 *   - 用户歌单：gateway /v7/get_all_list（web 端签名，appid 1014，与网页登录 token 匹配）
 *   - 音频链接：wwwapi songinfo 接口（VIP 账号可解锁高音质）
 */
import crypto from 'crypto'
import { httpFetch } from '../../request'
import { getCookie, getCookieValue } from '../../cookieManager'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// 酷狗 web 端公开签名盐（appid=1014）
const WEB_SIGN_KEY = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt'

const md5 = (str) => crypto.createHash('md5').update(str).digest('hex')

/** web 签名：按 key 排序拼接 k=v（POST 时再拼接 body 字符串）后前后加盐，参照官方 infSign.min.js */
const signWebParams = (params, dataStr = '') => {
  const str = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('')
  return md5(`${WEB_SIGN_KEY}${str}${dataStr}${WEB_SIGN_KEY}`)
}

const buildHeaders = (cookie) => ({
  'User-Agent': UA,
  Referer: 'https://www.kugou.com/',
  cookie,
})

/**
 * 安全解码 Cookie 中的昵称/用户名：
 *   - 标准 %xx 编码 → decodeURIComponent
 *   - 老式 %uXXXX 编码 → unescape
 *   - 都失败则原样返回（绝不抛异常）
 */
const safeDecodeName = (val) => {
  if (!val) return ''
  if (/%u[0-9a-fA-F]{4}/.test(val)) {
    try {
      // eslint-disable-next-line n/no-deprecated-api, no-restricted-globals
      return unescape(val)
    } catch {}
  }
  try {
    return decodeURIComponent(val)
  } catch {}
  try {
    // eslint-disable-next-line n/no-deprecated-api, no-restricted-globals
    return unescape(val)
  } catch {}
  return val
}

/**
 * 从 KuGoo 聚合字段中解析子字段（web 登录时 userid/token 藏在 KuGoo 里）
 * KuGoo 格式（可能 URL 编码）：KugooID=123&KugooPwd=xxx&NickName=xxx&t=token&...
 */
const getKuGooValue = (cookie, name) => {
  const kugoo = getCookieValue(cookie, 'KuGoo')
  if (!kugoo) return null
  let decoded = kugoo
  if (!kugoo.includes('&')) {
    try {
      decoded = decodeURIComponent(kugoo)
    } catch {}
  }
  const m = new RegExp(`(?:^|&)${name}=([^&]+)`).exec(decoded)
  return m ? m[1] : null
}

/** userid：独立 userid / KugooID cookie 优先，其次 KuGoo.KugooID */
const getUserId = (cookie) => {
  return getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'KugooID') ?? getKuGooValue(cookie, 'KugooID')
}

/** token：独立 token / t cookie 优先，其次 KuGoo 内的 t / token */
const getToken = (cookie) => {
  return getCookieValue(cookie, 'token') ?? getCookieValue(cookie, 't') ?? getKuGooValue(cookie, 't') ?? getKuGooValue(cookie, 'token')
}

/** 昵称：KuGoo.NickName 优先，其次独立 UserName cookie（都做安全解码） */
const getNickname = (cookie) => {
  const nick = getKuGooValue(cookie, 'NickName') ?? getCookieValue(cookie, 'UserName') ?? getKuGooValue(cookie, 'UserName')
  return safeDecodeName(nick)
}

/** 音质映射：LX type → 歌曲 hash 字段选择 */
const pickHash = (songInfo, type) => {
  // 老格式 musicInfo 的 types: [{ type: '128k', hash }, ...]
  if (Array.isArray(songInfo.types)) {
    const match = songInfo.types.find(t => t.type == type)
    if (match?.hash) return match.hash
  }
  if (songInfo._types?.[type]?.hash) return songInfo._types[type].hash
  return songInfo.hash ?? songInfo.songmid
}

/**
 * 获取登录用户信息（直接从 Cookie 解析，不请求接口）
 */
export const getUserInfo = async() => {
  const cookie = getCookie('kg')
  const userid = getUserId(cookie)
  if (!userid) throw new Error('kg: Cookie 中未找到用户ID（需包含 KugooID 或 KuGoo 字段）')
  const nickname = getNickname(cookie)
  const pic = getKuGooValue(cookie, 'Pic')
  let avatar = ''
  if (pic) {
    try {
      avatar = decodeURIComponent(pic)
    } catch {}
  }
  return { uid: userid, nickname: nickname || `酷狗用户 ${userid}`, avatar }
}

/**
 * 获取登录用户的云端歌单（含创建与收藏）
 * 接口：gateway /v7/get_all_list（x-router: cloudlist.service.kugou.com，web 签名）
 * 注意：网页登录（www.kugou.com）签发的 token 绑定 appid 1014，
 *   用 Android 参数（appid 1005）请求会被判 token 校验失败（错误码 20017），
 *   因此这里必须走 appid 1014 + web 签名（签名需包含 JSON body）
 */
export const getUserPlaylists = async() => {
  const cookie = getCookie('kg')
  const userid = getUserId(cookie)
  const token = getToken(cookie)
  if (!userid || !token) throw new Error('kg: Cookie 需包含 KugooID 与 t（或完整 KuGoo 字段）')

  const clienttime = Date.now()
  const dfid = getCookieValue(cookie, 'dfid') ?? getCookieValue(cookie, 'kg_dfid') ?? '-'
  const mid = getCookieValue(cookie, 'kg_mid') ?? getCookieValue(cookie, 'mid') ?? md5(String(clienttime))
  const data = {
    userid: Number(userid),
    token,
    total_ver: 979,
    type: 2,
    page: 1,
    pagesize: 100,
  }
  const dataStr = JSON.stringify(data)
  const params = {
    srcappid: 2919,
    clientver: 20000,
    clienttime,
    mid,
    uuid: mid,
    dfid,
    appid: 1014,
    token,
    userid: Number(userid),
  }
  params.signature = signWebParams(params, dataStr)
  const query = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join('&')
  const req = httpFetch(`https://gateway.kugou.com/v7/get_all_list?${query}`, {
    method: 'post',
    headers: {
      'User-Agent': UA,
      Referer: 'https://www.kugou.com/',
      'Content-Type': 'application/json',
      'x-router': 'cloudlist.service.kugou.com',
    },
    body: dataStr,
  })
  const { body } = await req.promise
  if (body?.status !== 1) throw new Error(`kg: 获取歌单失败，Cookie 可能已失效（错误码 ${body?.error_code ?? body?.errcode ?? '未知'}${body?.error_msg ? ': ' + body.error_msg : ''}）`)
  const list = body.data?.info ?? []
  return list
    .filter(p => p.name != '默认收藏' || p.count > 0)
    .map(p => ({
      id: p.global_collection_id || String(p.listid ?? p.id ?? ''),
      name: p.name,
      count: p.count ?? 0,
      img: (p.pic ?? '').replace('{size}', '150'),
      author: p.list_create_username ?? '',
    }))
}

/**
 * 用账号 Cookie 获取音频链接
 */
export const getMusicUrl = (songInfo, type) => {
  const cookie = getCookie('kg')
  const hash = pickHash(songInfo, type)
  const clienttime = Date.now()
  const mid = getCookieValue(cookie, 'kg_mid') ?? getCookieValue(cookie, 'mid') ?? md5(String(clienttime))
  const params = {
    srcappid: 2919,
    clientver: 20000,
    clienttime,
    mid,
    uuid: mid,
    dfid: getCookieValue(cookie, 'dfid') ?? getCookieValue(cookie, 'kg_dfid') ?? '-',
    appid: 1014,
    platid: 4,
    album_id: songInfo.albumId ?? '',
    album_audio_id: songInfo.audioId ?? '',
    hash,
    userid: getUserId(cookie) ?? 0,
    token: getToken(cookie) ?? '',
  }
  params.signature = signWebParams(params)
  const query = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join('&')
  const requestObj = httpFetch(`https://wwwapi.kugou.com/play/songinfo?${query}`, {
    headers: buildHeaders(cookie),
  })
  return {
    cancelHttp: () => { requestObj.cancelHttp() },
    promise: requestObj.promise.then(({ body }) => {
      const url = body?.data?.play_url ?? body?.data?.play_backup_url
      if (body?.status !== 1 || !url) return Promise.reject(new Error('kg account: 获取播放链接失败（可能无权限或 Cookie 失效）'))
      return { url, type }
    }),
  }
}
