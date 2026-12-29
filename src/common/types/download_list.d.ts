import { type Message } from '@root/lang'

// interface DownloadList {

// }


declare global {
  namespace LX {
    namespace Download {
      type DownloadTaskStatus = 'run'
      | 'waiting'
      | 'pause'
      | 'error'
      | 'completed'

      type FileExt = 'mp3' | 'flac' | 'wav' | 'ape' | 'm4a' | 'aac' | 'ogg'

      // 🌟 MusicFree 插件标准音质等级（MF 歌曲下载任务的 quality 使用此命名）
      type MFQuality = 'super' | 'high' | 'standard' | 'low'

      interface ProgressInfo {
        progress: number
        speed: string
        downloaded: number
        total: number
        writeQueue: number
      }

      interface DownloadTaskActionBase <A> {
        action: A
      }
      interface DownloadTaskActionData<A, D> extends DownloadTaskActionBase<A> {
        data: D
      }
      type DownloadTaskAction<A, D = undefined> = D extends undefined ? DownloadTaskActionBase<A> : DownloadTaskActionData<A, D>

      type DownloadTaskActions = DownloadTaskAction<'start'>
      | (DownloadTaskAction<'complete'> & { unverified?: boolean })
      | DownloadTaskAction<'refreshUrl'>
      | DownloadTaskAction<'statusText', string>
      | DownloadTaskAction<'progress', ProgressInfo>
      | DownloadTaskAction<'error', {
        error?: keyof Message
        message?: string
      }>

      interface ListItem {
        id: string
        isComplate: boolean
        status: DownloadTaskStatus
        statusText: string
        downloaded: number
        total: number
        progress: number
        speed: string
        writeQueue: number
        metadata: {
          musicInfo: LX.Music.MusicInfoOnline
          url: string | null
          // 当前实际取链曲目（可能是用户指定的替代曲目）的原始文件校验依据。
          audioCheck?: { id: string, quality: LX.Quality, sizes: LX.Music._MusicQualityType }
          // 🌟 MF 插件歌曲的下载任务使用 MF 音质命名（super/high/standard/low）
          quality: LX.Quality | MFQuality
          ext: FileExt
          fileName: string
          filePath: string
          listId?: string
          // 🌟 MF 插件返回的防盗链请求头，下载器请求时携带
          headers?: Record<string, string>
        }
      }

      interface saveDownloadMusicInfo {
        list: ListItem[]
        addMusicLocationType: LX.AddMusicLocationType
      }
    }
  }
}
