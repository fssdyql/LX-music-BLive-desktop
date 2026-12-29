import { httpFetch } from '../../request'
import { dnsLookup } from '../utils'
import { headers, timeout } from '../options'
import { sizeFormate } from '../../index'

// 🌟 参照 ikun-music-desktop：通过 get_res_privilege 批量接口获取歌曲真实音质信息（含 hires/臻品音质/臻品母带 及文件大小）

// 音质从低到高的排序（types 数组按此顺序展示）
const TYPE_ORDER = ['128k', '192k', '320k', 'flac', 'wav', 'ape', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master']

const QUALITY_MAP = {
  128: '128k',
  320: '320k',
  flac: 'flac',
  high: 'hires',
  viper_atmos: 'atmos',
  viper_clear: 'master',
}

const getQuality = (raw, hash, isAudioInfo = false) => {
  // audio_info 旧显示逻辑使用 parseInt，但精确字节只能来自未经截断的原值。
  const size = sizeFormate(isAudioInfo ? parseInt(raw) : raw)
  const bytes = typeof raw == 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
  return Number.isSafeInteger(bytes) && bytes > 0 ? { size, sizeBytes: bytes, hash } : { size, hash }
}

export const getFileQualities = (files, isAudioInfo = false) => {
  const types = []
  const _types = {}
  for (const [type, raw, hash] of files) {
    if (raw === (isAudioInfo ? '0' : 0)) continue
    const info = getQuality(raw, hash, isAudioInfo)
    _types[type] = info
    types.push({ type, ...info })
  }
  return { types, _types }
}

export const getAudioQualities = audio => getFileQualities([
  ['128k', audio.filesize, audio.hash],
  ['320k', audio.filesize_320, audio.hash_320],
  ['flac', audio.filesize_flac, audio.hash_flac],
  ['flac24bit', audio.filesize_high, audio.hash_high],
], true)

const getBatchMusicQualityInfoChunk = async(hashList, request) => {
  const requestObj = request(
    `https://gateway.kugou.com/goodsmstore/v1/get_res_privilege?appid=1005&clientver=20049&clienttime=${Date.now()}&mid=NeZha`,
    {
      method: 'post',
      timeout,
      headers,
      body: {
        behavior: 'play',
        clientver: '20049',
        resource: hashList.map(hash => ({ id: 0, type: 'audio', hash })),
        area_code: '1',
        quality: '128',
        qualities: ['128', '320', 'flac', 'high', 'dolby', 'viper_atmos', 'viper_tape', 'viper_clear'],
      },
      lookup: dnsLookup,
      family: 4,
    })
  const { statusCode, body } = await requestObj.promise
  if (statusCode != 200 || body.error_code != 0) throw new Error('获取音质信息失败')

  const qualityInfoMap = {}
  body.data.forEach((songData, index) => {
    const hash = hashList[index]
    if (!songData || !songData.relate_goods) return
    const _types = {}
    for (const qualityData of songData.relate_goods) {
      const type = QUALITY_MAP[qualityData.quality]
      if (!type || !qualityData.info || !qualityData.hash) continue
      _types[type] = getQuality(qualityData.info.filesize, qualityData.hash)
    }
    qualityInfoMap[hash] = _types
  })
  return qualityInfoMap
}

export const getBatchMusicQualityInfo = async(hashList, request = httpFetch) => {
  const chunks = []
  for (let i = 0; i < hashList.length; i += 100) chunks.push(hashList.slice(i, i + 100))
  const qualityInfoMap = {}
  await Promise.all(chunks.map(async chunk => {
    Object.assign(qualityInfoMap, await getBatchMusicQualityInfoChunk(chunk, request))
  }))
  return qualityInfoMap
}

/**
 * 为已格式化的酷狗歌曲列表补全真实音质信息（在原有音质基础上合并接口返回的音质与大小）
 * 接口失败时保留原有音质信息
 */
export const enrichQualityList = async(list, request) => {
  const hashList = Array.from(new Set(list.map(item => item.hash).filter(Boolean)))
  if (!hashList.length) return list

  let qualityInfoMap = {}
  try {
    qualityInfoMap = await getBatchMusicQualityInfo(hashList, request)
  } catch (err) {
    if (!request) console.error('获取酷狗音质信息失败:', err.message)
    return list
  }

  for (const item of list) {
    const apiTypes = item.hash && qualityInfoMap[item.hash]
    if (!apiTypes || !Object.keys(apiTypes).length) continue
    const _types = Object.assign({}, item._types, apiTypes)
    item._types = _types
    item.types = TYPE_ORDER.filter(type => _types[type])
      .map(type => ({ type, ..._types[type], size: _types[type].size ?? null }))
  }
  return list
}
