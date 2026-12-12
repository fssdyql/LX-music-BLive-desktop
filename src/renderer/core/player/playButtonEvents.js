import { getCurrentTime, getDuration } from '@renderer/plugins/player'
import { lyric } from '@renderer/store/player/lyric'
import { isMute } from '@renderer/store/player/volume'
import { toggleSystemMute } from '@renderer/utils/ipc'

const seek = (direction, byLine) => {
  const now = getCurrentTime()
  const duration = getDuration()
  if (!Number.isFinite(now) || !Number.isFinite(duration) || duration <= 0) return
  let target = now + direction * 5
  if (byLine) {
    // 暂停或刚拖动进度时高亮行可能尚未更新，按实际播放时间找相邻歌词。
    const offset = lyric.offset + lyric.tempOffset
    const current = Math.round(now * 1000) + offset
    let previous, active, next
    for (const line of lyric.lines) {
      if (!Number.isFinite(line.time) || !line.text?.trim() || line.time === active) continue
      if (line.time > current) {
        next = line.time
        break
      }
      previous = active
      active = line.time
    }
    const time = direction < 0 ? previous : next
    if (time == null) return
    target = (time - offset) / 1000
    if (target > duration) return
  }
  target = Math.max(0, Math.min(duration, target))
  if (Number.isFinite(target) && target !== now) window.app_event.setProgress(target)
}

const mouseEvents = (right, middle) => ({
  mousedown(event) {
    if (event.button === 1) event.preventDefault()
  },
  contextmenu(event) {
    event.preventDefault()
    event.stopPropagation()
    if (event.button === 2) right()
  },
  auxclick(event) {
    if (event.button !== 1) return
    event.preventDefault()
    event.stopPropagation()
    middle()
  },
})

export const playButtonEvents = {
  prev: mouseEvents(() => seek(-1, false), () => seek(-1, true)),
  next: mouseEvents(() => seek(1, false), () => seek(1, true)),
  play: mouseEvents(() => window.app_event.setVolumeIsMute(!isMute.value), toggleSystemMute),
}
