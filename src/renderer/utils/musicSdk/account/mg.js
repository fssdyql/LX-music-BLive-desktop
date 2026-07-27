/**
 * 🌟 咪咕音乐 账号接口（Cookie 登录）
 *
 * Cookie 获取方式：浏览器登录 https://music.migu.cn 后复制
 *   新版官网（2024+）关键字段：pacmtoken（登录凭证）
 *   旧版官网（v3，已下线）字段：migu_music_sid、USER_ID（保留兼容）
 *
 * 能力（参照 Domdkw/miguMusic-api-enhanced）：
 *   - 用户信息：app.c.nf.migu.cn queryUserInfo 接口（pacmtoken 鉴权）
 *   - 用户歌单：app.c.nf.migu.cn my-music-list 接口
 *   - 音频链接：strategy/pc/listen v2.0 接口（响应为字节流加密，需本地解密；会员账号可解锁高音质）
 */
import { httpFetch } from '../../request'
import { getCookie, getCookieValue } from '../../cookieManager'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

/** 音质映射：LX → 咪咕 toneFlag */
const QUALITYS = {
  '128k': 'PQ',
  '320k': 'HQ',
  flac: 'SQ',
  flac24bit: 'ZQ',
}

/** 新版官网登录凭证 */
const getPacmToken = (cookie) => getCookieValue(cookie, 'pacmtoken')

/** 新版接口通用请求头（pacmtoken 走 Cookie 传递） */
const buildAppHeaders = (cookie) => ({
  'User-Agent': UA,
  Referer: 'https://music.migu.cn/',
  channel: '014X031',
  cookie: `pacmtoken=${getPacmToken(cookie) ?? ''}`,
})

/** 旧版 v3 接口请求头（兼容保留） */
const buildV3Headers = (cookie) => ({
  'User-Agent': UA,
  Referer: 'https://music.migu.cn/v3',
  Origin: 'https://music.migu.cn',
  cookie,
})

/** 咪咕接口业务成功判定（不同接口分别用 code / returnCode / success 表示） */
const isBodyOk = (body) => {
  if (!body) return false
  if (body.code != null) return String(body.code) === '000000'
  if (body.returnCode != null) return String(body.returnCode) === '000000'
  return body.success === true
}

/**
 * 获取登录用户信息
 * 新版：queryUserInfo 接口取昵称/头像；旧版：从 Cookie 解析 USER_ID
 */
export const getUserInfo = async() => {
  const cookie = getCookie('mg')
  const pacmtoken = getPacmToken(cookie)
  if (pacmtoken) {
    const req = httpFetch('https://app.c.nf.migu.cn/pc/user/h5/queryUserInfo/v1.0', {
      headers: buildAppHeaders(cookie),
    })
    const { body } = await req.promise
    if (!isBodyOk(body)) throw new Error(`mg: 获取用户信息失败，pacmtoken 可能已失效（${body?.code ?? body?.returnCode ?? '无响应'}）`)
    const d = body.data ?? body.userInfo ?? {}
    const nickname = d.nickName ?? d.nickname ?? d.userName ?? d.mobile ?? ''
    return {
      uid: String(d.userId ?? d.uid ?? ''),
      nickname: nickname || '咪咕用户',
      avatar: d.avatar ?? d.icon ?? d.headPic ?? '',
    }
  }
  // 旧版 Cookie 兼容
  const uid = getCookieValue(cookie, 'USER_ID')
  const sid = getCookieValue(cookie, 'migu_music_sid')
  if (!uid && !sid) throw new Error('mg: Cookie 无效（新版官网需包含 pacmtoken 字段）')
  return { uid: uid ?? '', nickname: `咪咕用户 ${uid ?? ''}`, avatar: '' }
}

/**
 * 获取登录用户的歌单
 * 新版：my-music-list 接口（pacmtoken 鉴权）；旧版 v3 接口已下线
 */
export const getUserPlaylists = async() => {
  const cookie = getCookie('mg')
  const pacmtoken = getPacmToken(cookie)
  if (!pacmtoken) throw new Error('mg: Cookie 中未找到 pacmtoken，请重新登录 music.migu.cn 后完整复制 Cookie')
  const req = httpFetch('https://app.c.nf.migu.cn/user/h5/my-music-list/v1.0?queryType=0&pageNo=1&pageSize=100', {
    headers: buildAppHeaders(cookie),
  })
  const { body } = await req.promise
  if (!isBodyOk(body)) throw new Error(`mg: 获取歌单失败，pacmtoken 可能已失效（${body?.code ?? body?.returnCode ?? '无响应'}${body?.info ? ': ' + body.info : ''}）`)
  const d = body.data ?? {}
  const list = d.list ?? d.items ?? d.playLists ?? d.myMusicList ?? []
  return list.map(p => ({
    id: String(p.playListId ?? p.musicListId ?? p.playlistId ?? p.id ?? ''),
    name: p.playListName ?? p.musicListName ?? p.listName ?? p.name ?? '',
    count: p.contentCount ?? p.musicNum ?? p.songNum ?? p.total ?? 0,
    img: p.image ?? p.imgUrl ?? p.picUrl ?? p.smallPic ?? '',
    author: '',
  })).filter(p => p.id)
}

// ==================== 音频链接（listen v2.0，响应加密） ====================

/** listen 接口响应解密密钥（还原自新版官网前端） */
const LISTEN_SECRET = 'Jk8qzuePiJ1qE3mDYhLQ3T73DtDoAhLP'

/**
 * 解密 listen 接口的字节流响应
 * 格式：[0xAB, 0xCD, 0x01, 偏移量r, ...密文]，明文字节 = 密文字节 + r - 密钥字节（循环）
 */
const decryptListenData = (body) => {
  // 未加密的 JSON 响应直接返回
  if (body && typeof body === 'object' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) return body
  let bytes = null
  if (Buffer.isBuffer(body) || body instanceof Uint8Array) bytes = new Uint8Array(body)
  else if (typeof body === 'string') {
    try {
      return JSON.parse(body)
    } catch {
      bytes = new Uint8Array(Buffer.from(body, 'binary'))
    }
  }
  if (!bytes || bytes.length < 4) return null
  if (bytes[0] !== 171 || bytes[1] !== 205 || bytes[2] !== 1) return null
  const r = bytes[3]
  const out = new Uint8Array(bytes.length - 4)
  for (let c = 4, s = 0; c < bytes.length; c++, s++) {
    out[s] = bytes[c] + r - LISTEN_SECRET.charCodeAt(s % LISTEN_SECRET.length)
  }
  try {
    return JSON.parse(Buffer.from(out).toString('utf8'))
  } catch {
    return null
  }
}

/**
 * 用账号 Cookie 获取音频链接（新版 strategy/pc/listen 接口，pacmtoken 走请求头）
 */
export const getMusicUrl = (songInfo, type) => {
  const cookie = getCookie('mg')
  const toneFlag = QUALITYS[type] ?? 'PQ'
  const contentId = songInfo.songId ?? songInfo.songmid
  const copyrightId = songInfo.copyrightId ?? songInfo.songmid
  const requestObj = httpFetch(`https://app.c.nf.migu.cn/strategy/pc/listen/v2.0?contentId=${contentId}&copyrightId=${copyrightId}&scene=&netType=01&resourceType=2&toneFlag=${toneFlag}`, {
    headers: {
      'User-Agent': UA,
      Referer: 'https://music.migu.cn/',
      channel: '014X031',
      subchannel: '014X031',
      appId: 'h5',
      platform: 'H5',
      ua: 'Android_migu',
      version: '6.8.8',
      logId: 'cfrom=&appId=h5',
      timestamp: String(Date.now()),
      pacmtoken: getPacmToken(cookie) ?? '',
    },
  })
  const fallbackV3 = async() => {
    // 旧版 v3 接口回退（部分环境可能仍可用）
    const req = httpFetch(`https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?dataType=2&copyrightId=${copyrightId}&auditionsFlag=0&toneFlag=${toneFlag}&_=${Date.now()}`, {
      headers: buildV3Headers(cookie),
    })
    const { body } = await req.promise
    let url = body?.data?.playUrl ?? body?.playUrl
    if (!url) throw new Error('mg account: 获取播放链接失败（可能无权限或 Cookie 失效）')
    if (url.startsWith('//')) url = `https:${url}`
    return { url, type }
  }
  return {
    cancelHttp: () => { requestObj.cancelHttp() },
    promise: requestObj.promise.then(({ body }) => {
      const data = decryptListenData(body)
      const info = data?.data ?? {}
      let url = info.url ?? info.playUrl ?? info.listenUrl
      if (!isBodyOk(data) || !url) return fallbackV3()
      if (url.startsWith('//')) url = `https:${url}`
      return { url, type }
    }).catch(fallbackV3),
  }
}
