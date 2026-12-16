import JSON5 from 'json5'
import { artistsOf, stableId } from './catalogIdentity'
import { decodeName } from '@renderer/utils'
import { httpFetch } from '@renderer/utils/request'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { eapiRequest } from '@renderer/utils/musicSdk/wy/utils'
import tx from '@renderer/utils/musicSdk/tx/musicSearch'
import mg from '@renderer/utils/musicSdk/mg/musicSearch'

export const get = async url => {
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
    // Some music-only plugins ignore the requested search type.
    rows = result.list.filter(row => row && row.songmid == null && row.songId == null && !(row.duration != null && (row.album != null || !album)))
    if (result.list.length && !rows.length) throw Object.assign(new Error('Unsupported catalog search'), { code: 'CATALOG_UNAVAILABLE' })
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
  const list = catalogCards(source, type, rows.flat())
  if (rows.length && !list.length) throw new Error('Missing catalog names: ' + source)
  return { list, limit, total: Number(total), more: more ?? (total == null ? rows.length >= limit : page * limit < Number(total)) }
}

export function catalogCards(source, type, rows) {
  const album = type === 'album'
  const mf = source.startsWith('mf__')
  return rows.filter(Boolean).map((item, index) => {
    const name = album ? item.albumName ?? item.albumname ?? item.album_name ?? item.ALBUM ?? item.album : item.singerName ?? item.singername ?? item.singer_name ?? item.ARTIST ?? item.artistName ?? item.artistname
    const mid = (album ? item.albumMID || item.albumMid : item.singerMID || item.singerMid) || item.mid
    const altId = stableId(album ? item.albumid ?? item.albumId ?? item.albumID ?? item.ALBUMID : item.artistid ?? item.singerid ?? item.singerId ?? item.singerID ?? item.artistId ?? item.ARTISTID)
    const rawId = mf ? stableId(item.id) || altId : stableId(mid) || altId || stableId(item.id)
    const cover = item.hts_img || item.hts_PICPATH || item.imgItems?.[0]?.img || item.albumImgs?.[0]?.img || item.picUrl || item.imgurl || item.artwork || item.avatar || item.cover || item.img || item.pic || item.albumPicL || item.singerPicL || item.albumPic || item.singerPic || item.PICPATH || (source === 'tx' && mid ? 'https://y.gtimg.cn/music/photo_new/' + (album ? 'T002' : 'T001') + 'R300x300M000' + mid + '.jpg' : '')
    let img = typeof cover === 'string' ? cover.replace('{size}', '240') : ''
    if (source === 'kw' && img && !img.startsWith('http')) img = 'https://img1.kuwo.cn/star/' + (album ? 'albumcover' : 'starheads') + '/' + (/^\d+\//.test(img) ? img : '240/' + img)
    const title = mf ? item.title || item.name || name : name || item.name || item.title || item.NAME
    const artists = album ? artistsOf(item) : []
    if (source === 'kw') artists.forEach(artist => { artist.name = decodeName(artist.name) })
    const artist = artists.map(a => a.name).join('、')
    return {
      source,
      type,
      id: source + ':' + type + ':' + (rawId || index) + ':' + index,
      rawId,
      altId: mf ? '' : altId || stableId(item.id),
      img,
      name: source === 'kw' && title ? decodeName(title) : title,
      artist,
      author: artist,
      artists,
      pluginItem: mf ? item : undefined,
    }
  }).filter(item => typeof item.name === 'string' && item.name)
}
