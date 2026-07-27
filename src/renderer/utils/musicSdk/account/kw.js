/**
 * 🌟 酷我音乐 账号接口（Cookie 登录）
 *
 * Cookie 获取方式：浏览器登录 https://www.kuwo.cn 后复制
 *   关键字段：userid（用户ID）、username / uname3（昵称）、Hm_Iuvt_*（反爬指纹，用于计算 Secret 请求头）
 *
 * 能力：
 *   - 用户信息：从 Cookie 解析 userid / uname3 / username
 *   - 用户歌单：nplserver pl.svc getlistbyuid 接口（客户端歌单同步服务，按 uid 查询）
 *   - 音频链接：web playUrl 接口（VIP 账号可解锁高音质）
 */
import { httpFetch } from '../../request'
import { getCookie, getCookieValue } from '../../cookieManager'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

/** 从 Cookie 中找到 Hm_Iuvt_xxx 字段（酷我反爬指纹，Secret 请求头由它计算得出） */
const getHmIuvt = (cookie) => {
  const m = /(?:^|[;\s])(Hm_Iuvt_[^=\s;]+)=([^;]+)/.exec(cookie || '')
  return m ? { name: m[1], value: m[2].trim() } : null
}

/**
 * 计算 Secret 请求头（酷我 web 端 2023+ 接口的反爬校验，缺失会返回失败/空数据）
 * 算法还原自 kuwo.cn 前端 webpack 模块：以 cookie 名为密钥对 cookie 值做流式异或加密
 * @param {string} t Hm_Iuvt cookie 的值
 * @param {string} e Hm_Iuvt cookie 的完整名称（作为密钥）
 * @returns {string|null} 72 位十六进制字符串
 */
const generateSecret = (t, e) => {
  if (e == null || e.length <= 0) return null
  let n = ''
  for (let i = 0; i < e.length; i++) n += e.charCodeAt(i).toString()
  const o = Math.floor(n.length / 5)
  const r = parseInt(n.charAt(o) + n.charAt(2 * o) + n.charAt(3 * o) + n.charAt(4 * o) + n.charAt(5 * o))
  const c = Math.ceil(e.length / 2)
  const l = Math.pow(2, 31) - 1
  if (r < 2) return null
  let d = Math.round(1e9 * Math.random()) % 1e8
  n += d
  while (n.length > 10) n = (parseInt(n.substring(0, 10)) + parseInt(n.substring(10, n.length))).toString()
  n = (r * n + c) % l
  let h = ''
  let f = ''
  for (let i = 0; i < t.length; i++) {
    h = parseInt(t.charCodeAt(i) ^ Math.floor(n / l * 255))
    f += h < 16 ? '0' + h.toString(16) : h.toString(16)
    n = (r * n + c) % l
  }
  d = d.toString(16)
  while (d.length < 8) d = '0' + d
  return f + d
}

/** 生成 32 位随机 reqId（接口要求的请求标识） */
const createReqId = () => {
  let str = ''
  for (let i = 0; i < 32; i++) str += Math.floor(Math.random() * 16).toString(16)
  return str
}

const buildHeaders = (cookie) => {
  const headers = {
    'User-Agent': UA,
    Referer: 'https://www.kuwo.cn/',
    cookie,
  }
  // 🌟 新版接口必需的 Secret 反爬头（由 Hm_Iuvt_* cookie 计算）
  const hm = getHmIuvt(cookie)
  if (hm) {
    const secret = generateSecret(hm.value, hm.name)
    if (secret) headers.Secret = secret
  }
  // 老版接口的 csrf 头（kw_token），保留兼容
  const token = getCookieValue(cookie, 'kw_token')
  if (token) headers.csrf = token
  return headers
}

/** 音质映射：LX → 酷我 br 参数 */
const QUALITYS = {
  '128k': '128kmp3',
  '320k': '320kmp3',
  flac: '2000kflac',
  flac24bit: '4000kflac',
}

/**
 * 解码昵称：uname3 为双重 URL 编码，username 为单层，逐层尝试解码。
 * 酷我历史接口用老式 escape() 编码中文（%uXXXX 形式），decodeURIComponent 不认识，
 * 需先把 %uXXXX 按 UTF-16 码元还原，再处理常规 %XX 编码
 */
const decodeName = (val) => {
  if (!val) return ''
  let s = val
  for (let i = 0; i < 3; i++) {
    if (/%u[0-9a-fA-F]{4}/.test(s)) {
      // 老式 escape() 编码（%uXXXX），等价于 unescape()
      s = s.replace(/%u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    } else if (/%[0-9a-fA-F]{2}/.test(s)) {
      try {
        s = decodeURIComponent(s)
      } catch {
        break
      }
    } else break
  }
  return s
}

/**
 * 获取登录用户信息（直接从 Cookie 解析，不请求接口）
 */
export const getUserInfo = async() => {
  const cookie = getCookie('kw')
  const uid = getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'uid')
  const name = getCookieValue(cookie, 'uname3') ?? getCookieValue(cookie, 'username') ?? getCookieValue(cookie, 'nickName')
  if (!uid && !getCookieValue(cookie, 'kw_token') && !getHmIuvt(cookie)) throw new Error('kw: Cookie 无效')
  const nickname = decodeName(name)
  let avatar = ''
  const pic = getCookieValue(cookie, 'pic3') ?? getCookieValue(cookie, 'pic')
  if (pic) {
    try {
      avatar = decodeURIComponent(pic)
    } catch {}
  }
  return {
    uid: uid ?? '',
    nickname: nickname || `酷我用户 ${uid ?? ''}`,
    avatar,
  }
}

/**
 * 获取登录用户的歌单
 * 接口：nplserver.kuwo.cn/pl.svc?op=getlistbyuid（酷我客户端歌单同步服务，按 uid 查询）
 * 注意：旧版 www.kuwo.cn/api/www/userpage/songlist/list 已被官方下线（返回 Spring 404
 *   "No message available"），此接口是现存可用的用户歌单列表来源，无需 Secret 反爬头
 */
export const getUserPlaylists = async() => {
  const cookie = getCookie('kw')
  const uid = getCookieValue(cookie, 'userid') ?? getCookieValue(cookie, 'uid')
  if (!uid) throw new Error('kw: Cookie 中未找到 userid，无法获取歌单')
  const req = httpFetch(`http://nplserver.kuwo.cn/pl.svc?op=getlistbyuid&bigid=1&uid=${uid}&encode=utf8&pn=0&rn=200`, {
    headers: {
      'User-Agent': UA,
      Referer: 'https://www.kuwo.cn/',
    },
  })
  const { body } = await req.promise
  if (body?.result !== 'ok') throw new Error(`kw: 获取歌单失败（${typeof body == 'string' ? body.slice(0, 50) : (body?.result ?? '无响应')}）`)
  const list = body.plist ?? []
  return list.map(p => ({
    id: String(p.id),
    name: p.title ?? '',
    count: p.musicnum ?? 0,
    img: p.pic ?? '',
    author: '',
  }))
}

/**
 * 用账号 Cookie 获取音频链接
 * 主接口：kuwo.cn/url（convert_url3，VIP Cookie 可取高音质）
 * 回退：api/v1/www/music/playUrl（需 Secret 头）
 */
export const getMusicUrl = (songInfo, type) => {
  const cookie = getCookie('kw')
  const br = QUALITYS[type] ?? QUALITYS['128k']
  const format = br.includes('flac') ? 'flac' : 'mp3'
  const rid = String(songInfo.songmid).replace(/^MUSIC_/, '')
  const requestObj = httpFetch(`https://www.kuwo.cn/url?rid=${rid}&type=convert_url3&br=${br}&format=${format}&response=url&from=web&t=${Date.now()}&httpsStatus=1&plat=web_www`, {
    headers: buildHeaders(cookie),
  })
  const fallback = async() => {
    const req = httpFetch(`https://www.kuwo.cn/api/v1/www/music/playUrl?mid=${rid}&type=music&httpsStatus=1&br=${br}&reqId=${createReqId()}&plat=web_www`, {
      headers: buildHeaders(cookie),
    })
    const { body } = await req.promise
    const url = body?.data?.url
    if (body?.code !== 200 || !url) throw new Error('kw account: 获取播放链接失败（可能无权限或 Cookie 失效）')
    return { url, type }
  }
  return {
    cancelHttp: () => { requestObj.cancelHttp() },
    promise: requestObj.promise.then(({ body }) => {
      // convert_url3 返回 { code: 200, url } 或 { data: { url } }
      const url = body?.url ?? body?.data?.url
      if (!url) return fallback()
      return { url, type }
    }).catch(fallback),
  }
}
