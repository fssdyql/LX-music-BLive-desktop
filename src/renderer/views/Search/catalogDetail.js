import { toNewMusicInfo } from '@renderer/utils'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { createMFMusicInfo } from '@renderer/store/blive/action'
import music from '@renderer/utils/musicSdk'
import kgSinger from '@renderer/utils/musicSdk/kg/singer'
import { getMusicInfosByList } from '@renderer/utils/musicSdk/kg/musicInfo'
import kwAlbum from '@renderer/utils/musicSdk/kw/album'
import txSinger from '@renderer/utils/musicSdk/tx/singer'
import wySinger from '@renderer/utils/musicSdk/wy/singer'
import { eapiRequest } from '@renderer/utils/musicSdk/wy/utils'
import { catalogCards, get, searchCatalog } from './catalog'
import { artistsOf, matchesId, mergeCredits, recoverHint, sameArtist, sameName, sameTrack, songHint } from './catalogIdentity'

const singers = { kg: kgSinger, wy: wySinger, tx: txSinger }
const providers = ['kw', 'kg', 'tx', 'wy', 'mg']
const isMF = source => source.startsWith('mf__')
const usableId = (source, id) => {
  if (!id) return false
  if (isMF(source)) return true
  return source === 'tx' ? /^[a-z0-9]{14}$/i.test(id) : providers.includes(source) && /^\d+$/.test(id)
}

// Some plugins and aggregate searches only tell us whether a next page exists.
function pageResult(list, page, limit, total, more, artists) {
  if (!Array.isArray(list)) throw new Error('Invalid catalog page')
  const known = total != null && Number.isFinite(Number(total)) && Number(total) >= 0
  more = list.length > 0 && !!(more ?? (known ? page * limit < Number(total) : list.length >= limit))
  const shown = (page - 1) * limit + list.length
  const count = more ? Math.max(known ? Number(total) : 0, page * limit + 1) : Math.min(page * limit, shown)
  return { list, page, limit, total: count, more, artists }
}

export async function searchPage(source, type, text, page) {
  const sources = source === 'all' ? providers : [source]
  const results = await Promise.allSettled(sources.map(s => searchCatalog(s, type, text, page)))
  const pages = results.filter(result => result.status === 'fulfilled').map(result => result.value)
  if (!pages.length) throw results[0].reason
  if (source !== 'all') {
    const result = pages[0]
    return pageResult(result.list, page, result.limit, result.total, result.more)
  }
  return pageResult(pages.flatMap(result => result.list), page, 30, null, pages.some(result => result.more))
}

function albumCards(artist, rows) {
  const list = catalogCards(artist.source, 'album', rows)
  const credit = { id: artist.rawId, name: artist.name }
  for (const item of list) {
    item.artists = mergeCredits(item.artists, [credit])
    item.author = item.artist = item.artists.map(a => a.name).join('、')
    item.parentArtist = artist
  }
  return list
}

async function pluginPage(item, kind, page) {
  const platform = item.source.slice(4)
  const raw = item.pluginItem ?? { id: item.rawId, platform, name: item.name, title: item.name, artist: item.artist }
  const result = await sendBliveMfAction({ action: 'catalog_page', data: { platform, item: raw, kind, page } })
  if (!result) return null
  const rows = result.list
  if (kind === 'albums') {
    if (rows.some(row => row.songmid != null || row.songId != null || (row.duration != null && row.album != null))) return null
    return pageResult(albumCards(item, rows), page, 30, null, !result.isEnd)
  }
  const list = rows.map(row => createMFMusicInfo(kind === 'album'
    ? { ...row, album: row.album || item.name, albumId: row.albumId ?? raw.id }
    : row))
  return pageResult(list, page, 30, null, !result.isEnd, artistsOf(result.albumItem ?? {}))
}

async function kuwoPage(id, kind, page, limit) {
  if (kind === 'album') return kwAlbum.getAlbumListDetail(id, page)
  const albums = kind === 'albums'
  const body = await get('https://search.kuwo.cn/r.s?client=kt&encoding=utf8&rformat=json&stype=artist2' + (albums ? 'album' : 'music') + '&artistid=' + id + '&pn=' + (page - 1) + '&rn=' + limit)
  const rows = albums ? body.albumlist : body.musiclist
  if (!Array.isArray(rows)) return null
  return {
    list: albums ? rows : kwAlbum.filterListDetail(rows),
    total: body.total ?? body.TOTAL ?? (albums ? body.albumnum : body.songnum),
    limit,
  }
}

async function miguPage(id, kind, page) {
  const path = kind === 'album' ? 'queryAlbumSong?albumId=' : kind === 'artist' ? 'querySingerSong?singerId=' : 'querySingerAlbum?singerId='
  const body = await get('https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/' + path + id + '&pageNo=' + page + '&pageSize=20')
  const data = body.data ?? body
  const rows = kind === 'albums' ? data.albumList : data.songList
  if (!Array.isArray(rows)) return null
  return {
    list: kind === 'albums' ? rows : music.mg.musicSearch.filterData(rows.map(row => ({
      ...row,
      name: row.songName ?? row.name,
      singerList: row.singerList ?? row.artists ?? row.singers,
    }))),
    total: data.totalCount ?? data.total,
    more: data.hasMore,
    limit: Number(data.pageSize) || 20,
  }
}

async function nativePage(item, kind, page) {
  const { source, rawId: id } = item
  const limit = kind === 'albums' ? 30 : 50
  if (!usableId(source, id)) return null
  if (source === 'kw') return kuwoPage(id, kind, page, limit)
  if (source === 'mg') return miguPage(id, kind, page)
  if (kind === 'albums') {
    const result = await singers[source].getAlbumList(id, page, limit)
    return { ...result, list: result.list.map(row => ({ ...row.info, id: row.id, mid: row.mid, artist: row.info.author })) }
  }
  if (source === 'tx') {
    const result = await music.tx.musicSearch.getCatalogPage(kind, id, (page - 1) * limit)
    return { list: music.tx.musicSearch.handleResult(result.rows), limit, total: result.total }
  }
  if (kind === 'artist') return singers[source].getSongList(id, page, limit)
  if (source === 'wy') {
    const { body } = await eapiRequest('/api/v1/album/' + id, {}).promise
    if (!Array.isArray(body?.songs)) throw new Error('Invalid album response')
    return { list: wySinger.filterSongList(body.songs), artists: artistsOf(body.album ?? {}), limit: body.songs.length || limit, more: false }
  }
  // An audio hash can occur on multiple releases. Keep the ordered album's ID.
  const body = await get('https://mobiles.kugou.com/api/v3/album/song?format=json&version=9108&plat=0&albumid=' + id + '&page=' + page + '&pagesize=' + limit)
  if (!Array.isArray(body.data?.info)) throw new Error('Invalid album response')
  const rows = body.data.info
  return { list: rows.length ? await getMusicInfosByList(rows) : [], limit, total: body.data.total }
}

export async function entityPage(item, kind, page) {
  if (isMF(item.source)) return pluginPage(item, kind, page)
  const result = await nativePage(item, kind, page)
  if (!result) return null
  if (kind === 'albums') return pageResult(albumCards(item, result.list), page, result.limit, result.total, result.more)
  const list = result.list.map(row => {
    if (kind === 'album') {
      row.albumName = item.name
      row.albumId = item.rawId
    } else {
      row.artists = mergeCredits(artistsOf(row), [{ name: item.name, id: item.rawId }])
    }
    return toNewMusicInfo(row)
  })
  const artists = result.artists ?? artistsOf(result.info ?? {}, result.info?.author)
  return pageResult(list, page, result.limit, result.total, result.more, artists)
}

// Avoid changing the visible song search or its pagination when resolving old lists.
async function recoverFromTrack(hint) {
  if (!hint.name || !hint.songId || hint.source === 'all') return hint
  try {
    if (isMF(hint.source)) {
      const result = await sendBliveMfAction({ action: 'search_platform', data: { platform: hint.source.slice(4), keyword: hint.name, page: 1, type: 'music' } })
      return recoverHint(hint, result.list.map(createMFMusicInfo))
    }
    const result = await music[hint.source].musicSearch.search(hint.name, 1, 20)
    return recoverHint(hint, result.list.map(row => toNewMusicInfo(row)))
  } catch { return hint }
}

function directItem(type, hint, id, text) {
  const [item] = catalogCards(hint.source, type, [{ id, name: text, mid: hint.source === 'tx' ? id : undefined }])
  if (isMF(hint.source)) item.pluginItem = undefined
  return item
}

// The first namesake is never a default. Only auto-open a unique ID or a
// verified song/album. Ambiguous or incomplete evidence leaves the cards visible.
export async function resolveLookup(type, hint, text, page, current) {
  const artist = type === 'artist'
  const source = hint.source
  if (artist && hint.artists.length > 1) {
    const choices = hint.artists.map((credit, index) => ({
      ...directItem(type, hint, credit.id, credit.name),
      id: 'credit:' + index,
      author: credit.id,
      credit: { ...hint, artists: [credit] },
    }))
    return pageResult(choices, 1, choices.length, choices.length, false)
  }
  const targetId = data => artist ? data.artists[0]?.id : data.albumId
  const resolved = page === 1 && !targetId(hint) ? await recoverFromTrack(hint) : hint
  if (!current()) return
  const id = targetId(resolved)
  const direct = usableId(source, id) ? directItem(type, resolved, id, text) : null
  if (page === 1 && direct && !isMF(source)) return { selected: direct }
  const result = await searchPage(source, type, text, page).catch(error => {
    if (direct && page === 1) return { list: [] }
    throw error
  })
  if (page !== 1 || !current()) return result
  const exact = result.list.filter(item => item.source === source && matchesId(item, id))
  if (exact.length === 1) return { selected: exact[0] }
  if (!exact.length && direct) return { selected: direct }
  if (id || source === 'all') return result
  const candidates = result.list.filter(item => artist ? sameArtist(item.name, text) : sameName(item.name, text))
  if (!candidates.length || candidates.length > 4 || (!resolved.albumId && !resolved.songId)) return result
  const probes = await Promise.allSettled(candidates.map(item => entityPage(item, type, 1)))
  const matches = []
  for (const [index, probe] of probes.entries()) {
    if (probe.status !== 'fulfilled' || !probe.value) return result
    const rows = probe.value.list.map(songHint)
    const matched = rows.some(track => sameTrack(resolved, track) || (artist && !resolved.songId && resolved.albumId && resolved.albumId === track.albumId && track.artists.some(a => sameArtist(a.name, text))))
    if (matched) matches.push({ selected: candidates[index], first: probe.value })
  }
  return matches.length === 1 ? matches[0] : result
}
