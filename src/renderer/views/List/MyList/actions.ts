import { addListMusics, getListMusics, setFetchingListStatus, updateListMusics } from '@renderer/store/list/action'
import { setMusicInfo } from '@renderer/store/player/action'
import { playMusicInfo } from '@renderer/store/player/state'
import { showSelectDialog } from '@renderer/utils/ipc'


const handleAddMusics = async(listId: string, filePaths: string[]) => {
  const list = await getListMusics(listId)
  const existing = new Map(list.map(music => [music.id, music]))
  for (let index = 0; index < filePaths.length; index += 200) {
    const musicInfos = await window.lx.worker.main.createLocalMusicInfos(filePaths.slice(index, index + 200))
    const added: LX.Music.MusicInfoLocal[] = []
    const updated: LX.List.ListActionMusicUpdate = []
    for (const music of musicInfos) {
      const previous = existing.get(music.id)
      if (!previous) {
        added.push(music)
        existing.set(music.id, music)
      } else if (previous.source == 'local' && !previous.singer && music.singer) {
        // 重新添加同一文件时只补齐旧条目的艺术家，保留原位置和其他信息。
        const musicInfo = { ...previous, singer: music.singer }
        updated.push({ id: listId, musicInfo })
        existing.set(music.id, musicInfo)
      }
    }
    if (added.length) await addListMusics(listId, added)
    if (!updated.length) continue
    await updateListMusics(updated)
    const current = playMusicInfo.musicInfo
    if (playMusicInfo.listId != listId || !current || !('source' in current) || current.source != 'local' || current.singer) continue
    const match = updated.find(item => item.musicInfo.id == current.id)
    if (match) {
      current.singer = match.musicInfo.singer
      setMusicInfo({ singer: current.singer })
    }
  }
}
export const addLocalFile = async(listInfo: LX.List.MyListInfo) => {
  const { canceled, filePaths } = await showSelectDialog({
    title: window.i18n.t('lists__add_local_file_desc'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      // https://support.google.com/chromebook/answer/183093
      // 3gp, .avi, .mov, .m4v, .m4a, .mp3, .mkv, .ogm, .ogg, .oga, .webm, .wav
      { name: 'Media File', extensions: ['mp3', 'flac', 'ogg', 'oga', 'wav', 'm4a'] },
      // { name: 'All Files', extensions: ['*'] },
    ],
  })
  if (canceled || !filePaths.length) return

  setFetchingListStatus(listInfo.id, true)
  try {
    await handleAddMusics(listInfo.id, filePaths)
  } finally {
    setFetchingListStatus(listInfo.id, false)
  }
}
