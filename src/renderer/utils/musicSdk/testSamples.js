import { arrShuffle as shuffle } from '@common/utils/common'
import { toNewMusicInfo } from '@common/utils/tools'
import { httpFetch } from '../request'
import kw from './kw/songList'
import kg from './kg/songList'
import tx from './tx/songList'
import wy from './wy/songList'
import mg from './mg/songList'
import wyDetail from './wy/musicDetail'
import { eapiRequest } from './wy/utils/index'
import { enrichQualityList as enrichKg } from './kg/quality_detail'
import { enrichQualityList as enrichTx } from './tx/quality_detail'
import { enrichQualityList as enrichWy } from './wy/quality_detail'

const playlists = { kw, kg, tx, wy, mg }
const SONG_LIMIT = 40
const LIST_LIMIT = 6
const PLATFORM_TIMEOUT = 45000
const REQUEST_TIMEOUT = 8000

// 每个 HTTP 子请求开始前检查停止和平台时限，包括 SDK 内部的重试、回退及补全。
const createRequests = signal => {
  const deadline = Date.now() + PLATFORM_TIMEOUT
  const stopped = () => signal?.aborted || Date.now() >= deadline
  const start = (fetch, ...args) => {
    if (stopped()) throw new Error('Sampling stopped')
    const task = fetch(...args)
    let timer
    let pending = true
    let cancelHttp
    const promise = new Promise((resolve, reject) => {
      cancelHttp = () => {
        if (!pending) return
        pending = false
        reject(new Error('Sampling cancelled or timed out'))
        task.cancelHttp?.()
      }
      timer = setTimeout(cancelHttp, Math.min(deadline - Date.now(), REQUEST_TIMEOUT))
      signal?.addEventListener('abort', cancelHttp, { once: true })
      task.promise.then(resolve, reject)
      if (stopped()) cancelHttp()
    }).finally(() => {
      pending = false
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancelHttp)
    })
    return { promise, cancelHttp }
  }
  return {
    stopped,
    request: (...args) => start(httpFetch, ...args),
    playlist: id => start(eapiRequest, '/api/v3/playlist/detail', { id, n: wy.limit_song, s: 8 }, 'MUSIC_U='),
  }
}

const getPlaylists = async(source, sdk, page) => {
  const sortId = sdk.sortList[0].id
  // KG 的 getList 还会请求标签和推荐，采样只需要公开歌单列表。
  const rows = source == 'kg' ? await sdk.getSongList(sortId, null, page) : (await sdk.getList(sortId, null, page)).list
  const pattern = source == 'kw' ? /^digest-(?:5|8)__\d+$/ : source == 'kg' ? /^id_\d+$/ : /^\d+$/
  return rows.map(row => String(row?.id)).filter(id => pattern.test(id))
}

const getSongs = async(source, sdk, id, requests, limit) => {
  switch (source) {
    case 'kg': {
      const specialId = id.slice(3)
      const globalId = await sdk.getGlobalSpecialId(specialId).catch(() => sdk.getGlobalSpecialId2(specialId))
      // 只读一页，避免前台的整单分页和全量音质补全。
      const rows = await sdk.getSongListDetailByGlobalSpecialId(globalId, 1)
      const hashes = shuffle(sdk.deDuplication(rows.filter(row => row?.hash))).slice(0, limit)
      if (!hashes.length) return []
      const [task] = sdk.createTask(hashes.map(({ hash }) => ({ hash })))
      return sdk.filterData2(await task)
    }
    case 'wy': {
      const { body, statusCode } = await requests.playlist(id).promise
      if (statusCode != 200 || body?.code != sdk.successCode) return []
      const { tracks, trackIds } = body.playlist
      if (tracks?.length && tracks.length == body.privileges?.length && tracks.length == trackIds?.length) return sdk.filterListDetail(body)
      // 未登录时可能只返回部分歌曲资料，先抽 ID，再批量请求基础资料。
      const ids = shuffle(trackIds.map(row => row.id).filter(id => /^\d+$/.test(id))).slice(0, limit)
      if (!ids.length) return []
      const detail = { ...wyDetail, request: requests.request, enrichQualityList: list => list }
      return (await detail.getList(ids)).list
    }
    case 'tx': return (await sdk.getListDetail(id)).list // 第二个参数是重试次数，不是页码
    case 'mg': return (await sdk.getListDetailList(id, 1)).list
    case 'kw': return (await sdk.getListDetail(id, 1)).list
  }
}

// 每个歌单内随机，歌单间轮流取，避免大歌单挤掉其他歌单。
const draw = (source, groups, songs, limit) => {
  const songIds = new Set([...songs.values()].map(song => String(song.songmid)))
  while (songs.size < limit && groups.some(group => group.length)) {
    for (const group of groups) {
      while (group.length) {
        const song = group.pop()
        if (song?.source !== source || !song.songmid || !song.name || !song._types || !Array.isArray(song.types)) continue
        const key = source == 'kg' ? song.hash?.toLowerCase?.() : source == 'mg' ? song.copyrightId : song.songmid
        if (!key || songs.has(String(key)) || songIds.has(String(song.songmid))) continue
        songIds.add(String(song.songmid))
        songs.set(String(key), song)
        break
      }
      if (songs.size === limit) return
    }
  }
}

/** 仅采样公开歌单；停止返回空数组，超时或接口失败时保留已取得的样本。 */
export const sampleSongs = async(source, signal, limit = SONG_LIMIT) => {
  if (signal?.aborted || !Object.hasOwn(playlists, source) || !Number.isInteger(limit) || limit < 1 || limit > SONG_LIMIT) return []
  const requests = createRequests(signal)
  const { request, stopped } = requests
  // 只在独立对象上写列表请求句柄；绕开前台的缓存、用户歌单和整单补全。
  const sdk = { ...playlists[source], request, _requestObj_list: null, enrichQualityList: list => list }
  const tried = new Set()
  const groups = []
  const selected = new Map()
  for (let page = 1; page <= 2 && !stopped() && tried.size < LIST_LIMIT; page++) {
    const ids = await getPlaylists(source, sdk, page).catch(() => [])
    for (const id of shuffle(ids)) {
      if (stopped() || tried.size >= LIST_LIMIT) break
      if (tried.has(id)) continue
      tried.add(id)
      const rows = await getSongs(source, sdk, id, requests, limit).catch(() => [])
      if (!rows?.length) continue
      groups.push(shuffle(rows))
      if (groups.length < Math.min(3, limit)) continue
      draw(source, groups, selected, limit)
      if (selected.size === limit) break
    }
    if (selected.size === limit) break
  }
  if (signal?.aborted) return []
  draw(source, groups, selected, limit)
  const songs = [...selected.values()]
  if (!stopped() && songs.length) {
    if (source == 'tx') await enrichTx(songs, request)
    if (source == 'kg') await enrichKg(songs, request)
    if (source == 'wy') {
      for (let i = 0; i < songs.length && !stopped(); i += 2) await enrichWy(songs.slice(i, i + 2), request)
    }
  }
  return signal?.aborted ? [] : songs.map(toNewMusicInfo)
}
