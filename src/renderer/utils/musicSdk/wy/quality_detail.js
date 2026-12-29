import { httpFetch } from '../../request'
import { dnsLookup } from '../utils'
import { headers, timeout } from '../options'
import { sizeFormate } from '../../index'

// 🌟 参照 ikun-music-desktop：通过 song/music/detail 接口获取歌曲真实音质信息（含 hires/臻品音质/臻品母带 及文件大小）

// 音质从低到高的排序（types 数组按此顺序展示）
const TYPE_ORDER = ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master']

// 接口字段 -> LX 音质
const QUALITY_MAP = [
  ['l', '128k'],
  ['m', '128k'],
  ['h', '320k'],
  ['sq', 'flac'],
  ['hr', 'hires'],
  ['je', 'atmos'],
  ['jm', 'master'],
]

const getQuality = (file, showSize = true) => {
  const size = file && showSize ? sizeFormate(file.size) : null
  const raw = file?.size
  const bytes = typeof raw == 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
  return Number.isSafeInteger(bytes) && bytes > 0 ? { size, sizeBytes: bytes } : { size }
}

// 权限只决定可用档位；没有对应文件大小时不写精确字节。
export const getSongQualities = (item, privilege, isPlaylist = false) => {
  const _types = {}
  const level = privilege?.maxBrLevel
  if (level == 'jymaster') _types.master = getQuality(item.jm, false)
  else if (level == 'jyeffect') _types.atmos = getQuality(item.je, false)
  if (level == 'hires' || _types.master || _types.atmos) _types.flac24bit = getQuality(item.hr)
  switch (privilege?.maxbr) {
    case 999000:
      _types.flac = getQuality(item.sq, !isPlaylist)
    case 320000:
      _types['320k'] = getQuality(item.h)
    case 192000:
    case 128000:
      _types['128k'] = getQuality(item.l)
  }
  return { _types, types: toTypes(_types) }
}

const toTypes = _types => TYPE_ORDER.filter(type => _types[type]).map(type => ({ type, ..._types[type], size: _types[type].size ?? null }))

export const getMusicQualityInfo = async(id, request = httpFetch) => {
  const requestObj = request(`https://music.163.com/api/song/music/detail/get?songId=${id}`, {
    method: 'get',
    timeout,
    headers,
    lookup: dnsLookup,
    family: 4,
  })
  const { statusCode, body } = await requestObj.promise
  if (statusCode != 200 && body.code != 200) throw new Error('获取音质信息失败')

  const data = body.data
  const _types = {}
  for (const [key, type] of QUALITY_MAP) {
    if (data[key] != null && data[key].size != null && !_types[type]) {
      _types[type] = getQuality(data[key])
    }
  }
  return _types
}

// 该接口只支持单曲查询，分批并发请求避免一次性发出过多请求
export const getBatchMusicQualityInfo = async(idList, concurrency = 20, request) => {
  const ids = Array.from(new Set(idList.filter(id => id != null)))
  const qualityInfoMap = {}
  for (let i = 0; i < ids.length; i += concurrency) {
    const chunk = ids.slice(i, i + concurrency)
    await Promise.all(chunk.map(async id => {
      qualityInfoMap[id] = await getMusicQualityInfo(id, request).catch(err => {
        if (!request) console.error(`获取歌曲 ${id} 音质信息失败:`, err.message)
        return null
      })
    }))
  }
  return qualityInfoMap
}

/**
 * 为已格式化的网易云歌曲列表补全真实音质信息（在原有音质基础上合并接口返回的音质与大小）
 * 接口失败的歌曲保留原有音质信息
 */
export const enrichQualityList = async(list, request) => {
  let qualityInfoMap = {}
  try {
    qualityInfoMap = await getBatchMusicQualityInfo(list.map(item => item.songmid), undefined, request)
  } catch (err) {
    if (!request) console.error('获取网易云音质信息失败:', err.message)
    return list
  }

  for (const item of list) {
    const apiTypes = qualityInfoMap[item.songmid]
    if (!apiTypes || !Object.keys(apiTypes).length) continue
    const _types = {}
    // 以接口结果为准（旧数据基于 privilege 推断，可能虚标），仅保留接口未覆盖的原有音质
    for (const [type, info] of Object.entries(item._types || {})) {
      if (!apiTypes[type]) _types[type] = info
    }
    Object.assign(_types, apiTypes)
    item._types = _types
    item.types = toTypes(_types)
  }
  return list
}
