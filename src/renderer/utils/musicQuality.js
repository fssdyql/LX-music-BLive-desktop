import { toOldMusicInfo } from '@common/utils/tools'
import { enrichQualityList as enrichTxQualityList } from './musicSdk/tx/quality_detail'
import { enrichQualityList as enrichKgQualityList } from './musicSdk/kg/quality_detail'
import { enrichQualityList as enrichWyQualityList } from './musicSdk/wy/quality_detail'

// 🌟 实时刷新歌曲音质信息：列表中的存量歌曲数据缺少 Hires/臻品等音质
// （早期版本添加时未获取，或旧歌单接口不返回这些字段），
// 下载弹窗打开/创建下载任务前刷新，才能选择并下载真实存在的高音质

const enrichers = {
  tx: enrichTxQualityList,
  kg: enrichKgQualityList,
  wy: enrichWyQualityList,
}

const applyTypes = (musicInfo, oldInfo) => {
  if (!oldInfo?.types?.length) return null
  return {
    ...musicInfo,
    meta: { ...musicInfo.meta, qualitys: oldInfo.types, _qualitys: oldInfo._types },
  }
}

/**
 * 刷新单曲音质信息
 * @returns 刷新后的新 musicInfo，源不支持或无结果时返回 null
 */
export const refreshMusicInfoQuality = async(musicInfo) => {
  const enrich = enrichers[musicInfo.source]
  if (!enrich) return null
  const oldInfo = toOldMusicInfo(musicInfo)
  await enrich([oldInfo])
  return applyTypes(musicInfo, oldInfo)
}

// 批量刷新只处理有批量接口的源（wy 为单曲接口，大列表逐首请求开销过大）
const BATCH_SOURCES = ['tx', 'kg']

/**
 * 批量刷新音质信息（tx/kg），返回与传入列表等长的新列表；
 * 未刷新的歌曲保持原对象（可通过对象引用判断是否有更新）
 */
export const refreshMusicInfoListQuality = async(list) => {
  const pairs = list.map(musicInfo => ({
    musicInfo,
    oldInfo: BATCH_SOURCES.includes(musicInfo.source) ? toOldMusicInfo(musicInfo) : null,
  }))
  await Promise.all(BATCH_SOURCES.map(async source => {
    const group = pairs.filter(p => p.oldInfo && p.musicInfo.source == source)
    if (!group.length) return
    await enrichers[source](group.map(p => p.oldInfo)).catch(err => {
      console.error(`刷新 ${source} 音质信息失败:`, err.message)
    })
  }))
  return pairs.map(({ musicInfo, oldInfo }) => (oldInfo && applyTypes(musicInfo, oldInfo)) ?? musicInfo)
}
