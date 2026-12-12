import JSON5 from 'json5'
import { decodeName } from '@renderer/utils'
import { httpFetch } from '@renderer/utils/request'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { eapiRequest } from '@renderer/utils/musicSdk/wy/utils'
import tx from '@renderer/utils/musicSdk/tx/musicSearch'
import mg from '@renderer/utils/musicSdk/mg/musicSearch'

const get = async url => {
  const { body } = await httpFetch(url, { timeout: 6000 }).promise
  // 酷我桌面搜索可能返回使用单引号的对象文本。
  return typeof body === 'string' ? JSON5.parse(body) : body
}

export async function searchCatalog(source, type, text, page) {
  const limit = source === 'mg' ? 20 : 30
  const album = type === 'album'
  const key = album ? 'album' : 'singer'
  const query = encodeURIComponent(text)
  let rows, total, more
  if (source.startsWith('mf__')) {
    const result = await sendBliveMfAction({ action: 'search_platform', data: { platform: source.slice(4), keyword: text, page, type } })
    rows = result.list
    more = !result.isEnd
  } else if (source === 'wy') {
    const { body } = await eapiRequest('/api/cloudsearch/pc', { s: text, type: album ? 10 : 100, limit, offset: (page - 1) * limit, total: true }).promise
    rows = body.result?.[type + 's']
    total = body.result?.[type + 'Count']
  } else if (source === 'tx') {
    const result = await tx.musicSearch(text, page, limit, album ? 2 : 1)
    rows = result.body[key].list
    total = result.meta?.sum
  } else if (source === 'mg') {
    const result = (await mg.musicSearch(text, page, limit, key))[key + 'ResultData']
    rows = result?.result ?? result?.resultList
    total = result?.totalCount
  } else if (source === 'kg') {
    const result = await get('https://mobiles.kugou.com/api/v3/search/' + key + '?format=json&keyword=' + query + '&page=' + page + '&pagesize=' + limit)
    if (result.status != 1) throw new Error('KG catalog request failed')
    rows = Array.isArray(result.data) ? result.data : result.data?.info
    total = result.data?.total
  } else if (source === 'kw') {
    const result = await get('https://search.kuwo.cn/r.s?client=kt&encoding=utf8&rformat=json&all=' + query + '&ft=' + type + '&pn=' + (page - 1) + '&rn=' + limit)
    rows = result.albumlist ?? result.artistlist ?? result.abslist
    total = result.total ?? result.TOTAL
  }
  if (!Array.isArray(rows)) {
    if (Number(total) !== 0) throw new Error('Invalid catalog response: ' + source)
    rows = []
  }
  const list = rows.filter(Boolean).map(item => {
    const name = album ? item.albumName ?? item.albumname ?? item.album_name ?? item.ALBUM ?? item.album : item.singerName ?? item.singername ?? item.singer_name ?? item.ARTIST ?? item.artistName
    const artist = item.artist?.name ?? item.artist ?? item.singerName ?? item.singername ?? item.ARTIST ?? item.singer?.[0]?.name
    const mid = (album ? item.albumMID : item.singerMID) || item.mid
    const rawId = mid || (album ? item.albumid ?? item.albumId ?? item.ALBUMID : item.singerid ?? item.singerId ?? item.ARTISTID) || item.id
    const cover = item.hts_img || item.hts_PICPATH || item.imgItems?.[0]?.img || item.picUrl || item.imgurl || item.artwork || item.avatar || item.cover || item.img || item.pic || item.albumPicL || item.singerPicL || item.albumPic || item.singerPic || item.PICPATH || (source === 'tx' && mid ? 'https://y.gtimg.cn/music/photo_new/' + (album ? 'T002' : 'T001') + 'R300x300M000' + mid + '.jpg' : '')
    let img = typeof cover === 'string' ? cover.replace('{size}', '240') : ''
    if (source === 'kw' && img && !img.startsWith('http')) img = 'https://img1.kuwo.cn/star/' + (album ? 'albumcover' : 'starheads') + '/' + (/^\d+\//.test(img) ? img : '240/' + img)
    const title = name ?? item.name ?? item.title ?? item.NAME
    const author = artist ?? item.singer
    return {
      source,
      rawId,
      img,
      name: source === 'kw' && title ? decodeName(title) : title,
      artist: album && typeof author === 'string' ? author : '',
    }
  }).filter(item => typeof item.name === 'string' && item.name)
  if (rows.length && !list.length) throw new Error('Missing catalog names: ' + source)
  list.forEach((item, i) => {
    item.author = item.artist
    item.id = source + ':' + (item.rawId ?? i) + ':' + i
  })
  return { list, more: more ?? (total == null ? rows.length >= limit : page * limit < Number(total)) }
}
