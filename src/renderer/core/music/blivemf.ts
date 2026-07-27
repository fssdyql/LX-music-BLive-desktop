// 直播间 MF 模式（MusicFree 插件）歌曲的播放解析
// 此类歌曲 id 以 blivemf__ 开头，原始插件数据保存在 meta.mfSong，由主进程调用插件解析
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { appSetting } from '@renderer/store/setting'

export const isBliveMFMusic = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  return !('progress' in musicInfo) && musicInfo.id.startsWith('blivemf__')
}

const getMFInfo = (musicInfo: LX.Music.MusicInfo): { platform: string, songInfo: any } => {
  const meta = musicInfo.meta as any
  return { platform: String(meta.mfPlatform ?? ''), songInfo: meta.mfSong }
}

export const getMusicUrl = async({ musicInfo }: { musicInfo: LX.Music.MusicInfo }): Promise<string> => {
  const { platform, songInfo } = getMFInfo(musicInfo)
  // 主进程会同时登记插件返回的自定义请求头，由 webRequest 底层注入以绕过防盗链
  // 🌟 携带 MF 音质喜好（优先高音质 / 优先低音质）
  const result = await sendBliveMfAction<{ url: string }>({ action: 'media_source', data: { platform, songInfo, qualityPreference: appSetting['blive.mfQualityPreference'] } })
  if (!result?.url) throw new Error('mf url not found')
  return result.url
}

// 🌟 下载用：按指定 MF 音质获取音源（从该音质起逐级降级），返回链接与防盗链请求头
export const getMusicUrlInfo = async({ musicInfo, quality }: { musicInfo: LX.Music.MusicInfo, quality?: LX.Download.MFQuality }): Promise<{ url: string, headers: Record<string, string> | null, quality: LX.Download.MFQuality }> => {
  const { platform, songInfo } = getMFInfo(musicInfo)
  const result = await sendBliveMfAction<{ url: string, headers: Record<string, string> | null, quality: LX.Download.MFQuality }>({ action: 'media_source', data: { platform, songInfo, qualityPreference: appSetting['blive.mfQualityPreference'], quality } })
  if (!result?.url) throw new Error('mf url not found')
  return result
}

export const getPicUrl = async({ musicInfo }: { musicInfo: LX.Music.MusicInfo }): Promise<string> => {
  const meta = musicInfo.meta as any
  if (meta.picUrl) return meta.picUrl as string
  const { platform, songInfo } = getMFInfo(musicInfo)
  const info = await sendBliveMfAction<any>({ action: 'music_info', data: { platform, songInfo } }).catch(() => null)
  const pic = info?.artwork || info?.pic
  if (pic) return String(pic)
  throw new Error('pic not found')
}

export const getLyricInfo = async({ musicInfo }: { musicInfo: LX.Music.MusicInfo }): Promise<LX.Player.LyricInfo> => {
  const { platform, songInfo } = getMFInfo(musicInfo)
  const result = await sendBliveMfAction<{ rawLrc: string, translation: string }>({ action: 'lyric', data: { platform, songInfo } })
  if (!result?.rawLrc) throw new Error('lyric not found')
  const lyricInfo = {
    lyric: result.rawLrc,
    tlyric: result.translation || '',
    rlyric: '',
    lxlyric: '',
  }
  return {
    ...lyricInfo,
    rawlrcInfo: lyricInfo,
  }
}
