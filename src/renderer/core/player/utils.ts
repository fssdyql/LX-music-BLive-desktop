import { toRaw, markRawList } from '@common/utils/vueTools'
// import { qualityList } from '@renderer/store'
import { clearPlayedList } from '@renderer/store/player/action'
import { appSetting } from '@renderer/store/setting'
import { dislikeInfo } from '@renderer/store/dislikeList'
import { setPowerSaveBlocker as setPowerSaveBlockerRemote } from '@renderer/utils/ipc'

// export const getPlayType = (highQuality: boolean, musicInfo: LX.Music.MusicInfo | LX.Download.ListItem): LX.Quality | null => {
//   if ('progress' in musicInfo || musicInfo.source == 'local') return null
//   let type: LX.Quality = '128k'
//   let list = qualityList.value[musicInfo.source]
//   if (highQuality && musicInfo.meta._qualitys['320k'] && list?.includes('320k')) type = '320k'
//   return type
// }

/**
 * 过滤列表中已播放的歌曲
 */
export const filterList = async({ playedList, listId, list, playerMusicInfo, isNext }: {
  playedList: LX.Player.PlayMusicInfo[]
  listId: string
  list: Array<LX.Music.MusicInfo | LX.Download.ListItem>
  playerMusicInfo?: LX.Music.MusicInfo | LX.Download.ListItem
  isNext: boolean
}) => {
  // if (this.list.listName === null) return
  // console.log(isCheckFile)
  let result
  let timer: NodeJS.Timeout | undefined
  try {
    result = await Promise.race([
      window.lx.worker.main.filterMusicList({
        listId,
        list: list.map(m => toRaw(m)),
        playedList: toRaw(playedList),
        // savePath: appSetting['download.savePath'],
        playerMusicInfo: toRaw(playerMusicInfo),
        dislikeInfo: { names: toRaw(dislikeInfo.names), musicNames: toRaw(dislikeInfo.musicNames), singerNames: toRaw(dislikeInfo.singerNames) },
        isNext,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Error('filterMusicList worker timeout')) }, 5000)
      }),
    ])
  } catch (err) {
    // worker 异常/无响应时降级为不过滤（跳过屏蔽列表过滤），保证切歌功能可用
    console.error('[player] filterMusicList failed, fallback to unfiltered list:', err)
    const curId = playerMusicInfo?.id
    return {
      filteredList: markRawList([...list]),
      playerIndex: curId == null ? -1 : list.findIndex(m => m.id == curId),
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
  const { filteredList, canPlayList, playerIndex } = result

  if (!filteredList.length && playedList.length) {
    clearPlayedList()
    return { filteredList: markRawList(canPlayList), playerIndex }
  }
  return { filteredList: markRawList(filteredList), playerIndex }
}

let timeout: NodeJS.Timeout | null = null
const clearTimer = () => {
  if (!timeout) return
  clearTimeout(timeout)
  timeout = null
}
export const setPowerSaveBlocker = (enabled: boolean, force = false) => {
  if (enabled) {
    clearTimer()
    if (!force && !appSetting['player.powerSaveBlocker']) return
    setPowerSaveBlockerRemote(true)
  } else if (force) {
    clearTimer()
    setPowerSaveBlockerRemote(false)
  } else {
    if (timeout) return
    timeout = setTimeout(() => {
      setPowerSaveBlockerRemote(false)
    }, 60_000 * 1.5)
  }
}
