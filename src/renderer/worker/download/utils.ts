import { DOWNLOAD_STATUS, QUALITYS } from '@common/constants'
import { filterFileName } from '@common/utils/common'
import { buildLyrics } from './lrcTool'
import fs from 'fs'
import { clipFileNameLength, clipNameLength, formatMusicName } from '@common/utils/tools'

/**
 * 保存歌词文件
 */
export const saveLrc = async(lrcData: LX.Music.LyricInfo, info: {
  filePath: string
  format: LX.LyricFormat
  downloadLxlrc: boolean
  downloadTlrc: boolean
  downloadRlrc: boolean
}) => {
  const iconv = (await import('iconv-lite')).default
  const lrc = buildLyrics(lrcData, info.downloadLxlrc, info.downloadTlrc, info.downloadRlrc)
  switch (info.format) {
    case 'gbk':
      fs.writeFile(info.filePath, iconv.encode(lrc, 'gbk', { addBOM: true }), err => {
        if (err) console.log(err)
      })
      break
    case 'utf8':
    default:
      fs.writeFile(info.filePath, iconv.encode(lrc, 'utf8', { addBOM: true }), err => {
        if (err) console.log(err)
      })
      break
  }
}

export const getExt = (type: string): LX.Download.FileExt => {
  switch (type) {
    case 'ape':
      return 'ape'
    case 'flac':
    case 'flac24bit':
    case 'hires':
    case 'atmos':
    case 'atmos_plus':
    case 'master':
      return 'flac'
    case 'wav':
      return 'wav'
    case '128k':
    case '192k':
    case '320k':
    default:
      return 'mp3'
  }
}

/**
 * 获取音乐音质
 * @param musicInfo
 * @param type
 * @param qualityList
 */
export const getMusicType = (musicInfo: LX.Music.MusicInfoOnline, type: LX.Quality, qualityList: LX.QualityList): LX.Quality => {
  // 🌟 优先按歌曲实际拥有的音质（meta._qualitys）从所选音质起向下取，
  // 不再用源插件声明的音质列表预先钳制——插件未声明臻品/母带等音质时
  // 任务在创建阶段就会被降级，而账号取链并不依赖插件声明；
  // 歌曲无音质元数据时才回退到按插件声明列表降级
  const songQualitys = musicInfo.meta._qualitys
  if (songQualitys && Object.keys(songQualitys).length) {
    for (const q of QUALITYS.slice(QUALITYS.indexOf(type))) {
      if (songQualitys[q]) return q
    }
    return '128k'
  }
  const list = qualityList[musicInfo.source]
  if (!list) return '128k'
  if (list.includes(type)) return type
  return QUALITYS.slice(QUALITYS.indexOf(type)).find(q => list.includes(q)) ?? list[list.length - 1]
}

// const checkExistList = (list: LX.Download.ListItem[], musicInfo: LX.Music.MusicInfo, type: LX.Quality, ext: string): boolean => {
//   return list.some(s => s.id === musicInfo.id && (s.metadata.type === type || s.metadata.ext === ext))
// }

// 🌟 MF 插件歌曲：LX 音质命名映射为 MF 标准音质（批量下载弹窗传入 LX 命名）
const MF_QUALITYS: LX.Download.MFQuality[] = ['super', 'high', 'standard', 'low']
const toMFQuality = (type: LX.Quality | LX.Download.MFQuality): LX.Download.MFQuality => {
  if (MF_QUALITYS.includes(type as LX.Download.MFQuality)) return type as LX.Download.MFQuality
  switch (type) {
    case '128k': return 'low'
    case '192k': return 'standard'
    case '320k': return 'high'
    default: return 'super'
  }
}

export const createDownloadInfo = (musicInfo: LX.Music.MusicInfoOnline, type: LX.Quality | LX.Download.MFQuality, fileName: string, qualityList: LX.QualityList, listId?: string) => {
  // 🌟 MF 插件歌曲无 LX 音质元数据，音质由插件端降级决定；
  // 实际文件格式在拿到下载链接后由链接推断修正，这里先默认 mp3
  const isMF = musicInfo.id.startsWith('blivemf__')
  let ext: LX.Download.FileExt
  if (isMF) {
    type = toMFQuality(type)
    ext = 'mp3'
  } else {
    type = getMusicType(musicInfo, type as LX.Quality, qualityList)
    ext = getExt(type)
  }
  const key = `${musicInfo.id}_${type}_${ext}`
  // if (checkExistList(list, musicInfo, type, ext)) return null
  const downloadInfo: LX.Download.ListItem = {
    id: key,
    isComplate: false,
    status: DOWNLOAD_STATUS.WAITING,
    statusText: '待下载',
    downloaded: 0,
    total: 0,
    progress: 0,
    speed: '',
    writeQueue: 0,
    metadata: {
      musicInfo,
      url: null,
      quality: type,
      ext,
      filePath: '',
      listId,
      fileName: filterFileName(`${clipFileNameLength(formatMusicName(fileName, musicInfo.name, clipNameLength(musicInfo.singer)))}.${ext}`),
    },
  }
  // downloadInfo.metadata.filePath = joinPath(savePath, downloadInfo.metadata.fileName)
  // commit('addTask', downloadInfo)

  // 删除同路径下的同名文件
  // TODO
  // void removeFile(downloadInfo.metadata.filePath)
  // .catch(err => {
  //   if (err.code !== 'ENOENT') {
  //     return commit('setStatusText', { downloadInfo, text: '文件删除失败' })
  //   }
  // })

  return downloadInfo
}
