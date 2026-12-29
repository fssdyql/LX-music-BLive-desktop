import { sizeFormate, formatPlayTime } from '../../index'
import { createHttpFetch } from './utils'
import { formatSingerName } from '../utils'

const createGetMusicInfosTask = (ids) => {
  let list = ids
  let tasks = []
  while (list.length) {
    tasks.push(list.slice(0, 100))
    if (list.length < 100) break
    list = list.slice(100)
  }
  let url = 'https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceType=2'
  return Promise.all(tasks.map(task => createHttpFetch(url, {
    method: 'POST',
    form: {
      resourceId: task.join('|'),
    },
  }).then(data => data.resource)))
}

export const getFormatQualities = (formats, isSearch = false) => {
  const types = []
  const _types = {}
  for (const format of formats ?? []) {
    let type
    switch (format?.formatType) {
      case 'PQ': type = '128k'; break
      case 'HQ': type = '320k'; break
      case 'SQ': type = 'flac'; break
      case isSearch ? 'ZQ24' : 'ZQ': type = 'flac24bit'; break
      default: continue
    }
    // 搜索和详情的变体字段不同，精确大小与原显示值取自同一字段。
    const raw = isSearch ? format.asize || format.isize || format.size : format.size ?? format.androidSize
    const bytes = typeof raw == 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
    const size = isSearch ? (Number(raw) > 0 ? sizeFormate(Number(raw)) : null) : sizeFormate(raw)
    const info = Number.isSafeInteger(bytes) && bytes > 0 ? { size, sizeBytes: bytes } : { size }
    types.push({ type, ...info })
    _types[type] = info
  }
  return { types, _types }
}

export const filterMusicInfoList = (rawList) => {
  // console.log(rawList)
  let ids = new Set()
  const list = []
  rawList.forEach(item => {
    if (!item.songId || ids.has(item.songId)) return
    ids.add(item.songId)
    const { types, _types } = getFormatQualities(item.newRateFormats)

    const intervalTest = /(\d\d:\d\d)$/.test(item.length)

    list.push({
      singer: formatSingerName(item.artists, 'name'),
      artists: item.artists?.map?.(s => ({ name: s.name, id: s.id ?? s.singerId })),
      name: item.songName,
      albumName: item.album,
      albumId: item.albumId,
      songmid: item.songId,
      copyrightId: item.copyrightId,
      source: 'mg',
      interval: intervalTest ? RegExp.$1 : null,
      img: item.albumImgs?.length ? item.albumImgs[0].img : null,
      lrc: null,
      lrcUrl: item.lrcUrl,
      mrcUrl: item.mrcUrl,
      trcUrl: item.trcUrl,
      otherSource: null,
      types,
      _types,
      typeUrl: {},
    })
  })
  return list
}

export const filterMusicInfoListV5 = (rawList) => {
  // console.log(rawList)
  let ids = new Set()
  const list = []
  rawList.forEach(item => {
    if (!item.songId || ids.has(item.songId)) return
    ids.add(item.songId)
    const { types, _types } = getFormatQualities(item.audioFormats)

    list.push({
      singer: formatSingerName(item.singerList, 'name'),
      artists: item.singerList?.map?.(s => ({ name: s.name, id: s.id ?? s.singerId })),
      name: item.songName,
      albumName: item.album,
      albumId: item.albumId,
      songmid: item.songId,
      copyrightId: item.copyrightId,
      source: 'mg',
      interval: formatPlayTime(item.duration),
      img: item.img3 || item.img2 || item.img1 || null,
      lrc: null,
      lrcUrl: item.lrcUrl,
      mrcUrl: item.mrcUrl,
      trcUrl: item.trcUrl,
      otherSource: null,
      types,
      _types,
      typeUrl: {},
    })
  })
  return list
}

export const getMusicInfo = async(copyrightId) => {
  return getMusicInfos([copyrightId]).then(data => data[0])
}

export const getMusicInfos = async(copyrightIds) => {
  return filterMusicInfoList(await Promise.all(createGetMusicInfosTask(copyrightIds)).then(data => data.flat()))
}
