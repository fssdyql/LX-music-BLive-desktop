// 🌟 点歌记录：开启「设置-其他-点歌记录」后自动记录点歌成功的歌曲，支持收藏到歌单
import { reactive, markRaw } from '@common/utils/vueTools'

export interface SongRequestRecord {
  /** 记录唯一 id（歌曲 id + 时间戳） */
  id: string
  /** 记录时间（毫秒时间戳） */
  time: number
  /** 点歌人昵称 */
  user: string
  /** 点歌弹幕中的原始歌名 */
  reqName: string
  /** 匹配到的歌曲信息（可直接添加到歌单） */
  musicInfo: LX.Music.MusicInfo
}

const STORAGE_KEY = 'blive_song_request_records'
const MAX_RECORDS = 500

const load = (): SongRequestRecord[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as SongRequestRecord[]
    if (!Array.isArray(list)) return []
    return list.map(r => ({ ...r, musicInfo: markRaw(r.musicInfo) }))
  } catch {
    return []
  }
}

const save = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(songRequestRecords))
  } catch {}
}

export const songRequestRecords = reactive<SongRequestRecord[]>(load())

export const addSongRequestRecord = (user: string, reqName: string, musicInfo: LX.Music.MusicInfo) => {
  songRequestRecords.unshift({
    id: `${musicInfo.id}__${Date.now()}`,
    time: Date.now(),
    user,
    reqName,
    musicInfo: markRaw(musicInfo),
  })
  if (songRequestRecords.length > MAX_RECORDS) songRequestRecords.length = MAX_RECORDS
  save()
}

// 「不是这首」切换歌曲后，把最近一条对应记录替换为实际播放的歌曲
export const updateSongRequestRecordMusic = (oldMusicId: string, musicInfo: LX.Music.MusicInfo) => {
  const record = songRequestRecords.find(r => r.musicInfo.id == oldMusicId)
  if (!record) return
  record.musicInfo = markRaw(musicInfo)
  save()
}

export const removeSongRequestRecord = (id: string) => {
  const index = songRequestRecords.findIndex(r => r.id == id)
  if (index < 0) return
  songRequestRecords.splice(index, 1)
  save()
}

export const clearSongRequestRecords = () => {
  songRequestRecords.length = 0
  save()
}
