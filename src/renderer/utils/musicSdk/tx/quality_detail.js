import { httpFetch } from '../../request'
import { sizeFormate } from '../../index'

// 🌟 参照 ikun-music-desktop：通过 CgiGetTrackInfo 批量接口获取歌曲完整音质信息。
// 歌单详情（fcg_ucc_getcdinfo）等老接口返回的 file 对象没有 size_new / size_hires 字段，
// 导致 Hires / 臻品音质 / 臻品母带 永远无法写入歌曲数据

// 音质从低到高的排序（types 数组按此顺序展示）
const TYPE_ORDER = ['128k', '320k', 'flac', 'flac24bit', 'atmos', 'atmos_plus', 'master']

// size_new: [0]=臻品母带 [1]=臻品音质 [2]=臻品音质2.0
const filterFileTypes = (file, hasSize) => {
  const _types = {}
  const add = (type, raw) => {
    const info = { size: sizeFormate(raw) }
    const bytes = typeof raw == 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
    if (Number.isSafeInteger(bytes) && bytes > 0) info.sizeBytes = bytes
    _types[type] = info
  }
  if (hasSize(file.size_128mp3, '128k')) add('128k', file.size_128mp3)
  if (hasSize(file.size_320mp3, '320k')) add('320k', file.size_320mp3)
  if (hasSize(file.size_flac, 'flac')) add('flac', file.size_flac)
  if (hasSize(file.size_hires, 'flac24bit')) add('flac24bit', file.size_hires)
  if (file.size_new?.[1]) add('atmos', file.size_new[1])
  if (file.size_new?.[2]) add('atmos_plus', file.size_new[2])
  if (file.size_new?.[0]) add('master', file.size_new[0])
  return _types
}

const toTypes = _types => TYPE_ORDER.filter(type => _types[type]).map(type => ({ type, ..._types[type] }))

// 各接口对缺失字段和字符串 "0" 的档位判断不同，沿用各自的规则。
export const getFileQualities = (file, hasSize = size => size !== 0) => {
  const _types = filterFileTypes(file, hasSize)
  return { _types, types: toTypes(_types) }
}

const getBatchMusicQualityInfoChunk = async(songIds, request) => {
  const requestObj = request('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'post',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; WOW64; Trident/5.0)',
    },
    body: {
      comm: {
        ct: '19',
        cv: '1859',
        uin: '0',
      },
      req: {
        module: 'music.trackInfo.UniformRuleCtrl',
        method: 'CgiGetTrackInfo',
        param: {
          types: Array(songIds.length).fill(1),
          ids: songIds,
          ctx: 0,
        },
      },
    },
  })
  const { statusCode, body } = await requestObj.promise
  if (statusCode != 200 || body.code != 0 || body.req.code != 0) throw new Error('获取音质信息失败')

  const qualityInfoMap = {}
  for (const track of body.req.data.tracks) {
    if (!track?.file) continue
    qualityInfoMap[track.id] = filterFileTypes(track.file, Boolean)
  }
  return qualityInfoMap
}

export const getBatchMusicQualityInfo = async(songIds, request = httpFetch) => {
  const ids = Array.from(new Set(songIds.filter(id => id != null)))
  const chunks = []
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100))
  const qualityInfoMap = {}
  await Promise.all(chunks.map(async chunk => {
    Object.assign(qualityInfoMap, await getBatchMusicQualityInfoChunk(chunk, request))
  }))
  return qualityInfoMap
}

/**
 * 为已格式化的 QQ 音乐歌曲列表补全真实音质信息（item.songId 为数字歌曲 id）
 * 接口失败的歌曲保留原有音质信息
 */
export const enrichQualityList = async(list, request) => {
  const idList = list.map(item => item.songId).filter(id => id != null)
  if (!idList.length) return list

  let qualityInfoMap = {}
  try {
    qualityInfoMap = await getBatchMusicQualityInfo(idList, request)
  } catch (err) {
    if (!request) console.error('获取 QQ 音乐音质信息失败:', err.message)
    return list
  }

  for (const item of list) {
    const apiTypes = item.songId != null ? qualityInfoMap[item.songId] : null
    if (!apiTypes || !Object.keys(apiTypes).length) continue
    item._types = apiTypes
    item.types = toTypes(apiTypes)
  }
  return list
}
