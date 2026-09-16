import { computed, reactive } from '@common/utils/vueTools'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { playMusicInfo, isPlay } from '@renderer/store/player/state'

export interface PlayHistoryRecord {
  recordId: string
  musicId: string
  name: string
  singer: string
  source: string
  startedAt: number
  endedAt: number
  durationMs: number
}

const parseRecords = (): PlayHistoryRecord[] => {
  try {
    const records = JSON.parse(appSetting['playHistory.records'])
    return Array.isArray(records) ? records : []
  } catch {
    return []
  }
}

export const playHistoryRecords = reactive<PlayHistoryRecord[]>([])
export const totalPlayDurationMs = computed(() => playHistoryRecords.reduce((total, item) => total + item.durationMs, 0))

let active: PlayHistoryRecord | null = null
let lastTick = 0
let timer: ReturnType<typeof setInterval> | null = null
let dirty = false

const save = () => {
  if (!dirty) return
  dirty = false
  updateSetting({ 'playHistory.records': JSON.stringify(playHistoryRecords) })
}

const finishActive = () => {
  if (active && active.durationMs < 500) {
    const index = playHistoryRecords.findIndex(item => item.recordId == active!.recordId)
    if (index >= 0) playHistoryRecords.splice(index, 1)
  }
  active = null
  lastTick = 0
  save()
}

const tick = () => {
  const now = performance.now()
  if (!active || !isPlay.value) {
    lastTick = now
    return
  }
  const music = playMusicInfo.musicInfo
  const raw = music && 'progress' in music ? music.metadata.musicInfo : music
  if (!raw || raw.id != active.musicId) {
    finishActive()
    return
  }
  const delta = lastTick ? Math.min(1000, Math.max(0, now - lastTick)) : 0
  lastTick = now
  if (!delta) return
  active.durationMs += Math.round(delta)
  active.endedAt = Date.now()
  dirty = true
  if (active.durationMs >= 500 && !playHistoryRecords.some(item => item.recordId == active!.recordId)) {
    playHistoryRecords.unshift(active)
  }
}

const startActive = () => {
  if (!appSetting['playHistory.enable']) return
  const music = playMusicInfo.musicInfo
  const raw = music && 'progress' in music ? music.metadata.musicInfo : music
  if (!raw) return
  if (active?.musicId == raw.id) {
    lastTick = performance.now()
    return
  }
  finishActive()
  const now = Date.now()
  active = {
    recordId: `${raw.id}__${now}__${Math.random().toString(36).slice(2, 7)}`,
    musicId: raw.id,
    name: raw.name,
    singer: raw.singer,
    source: raw.source,
    startedAt: now,
    endedAt: now,
    durationMs: 0,
  }
  lastTick = performance.now()
}

export const initPlayHistory = () => {
  playHistoryRecords.splice(0, playHistoryRecords.length, ...parseRecords())
  window.app_event.on('playerPlaying', startActive)
  window.app_event.on('musicToggled', finishActive)
  window.app_event.on('stop', finishActive)
  timer = setInterval(tick, 250)
}

export const clearPlayHistory = () => {
  finishActive()
  playHistoryRecords.length = 0
  dirty = true
  save()
}

export const importPlayHistory = (records: PlayHistoryRecord[], mode: 'merge' | 'replace') => {
  const valid = records.filter(item => item && typeof item.recordId == 'string' && typeof item.musicId == 'string' && typeof item.durationMs == 'number')
  if (mode == 'replace') {
    playHistoryRecords.splice(0, playHistoryRecords.length, ...valid)
  } else {
    const ids = new Set(playHistoryRecords.map(item => item.recordId))
    playHistoryRecords.push(...valid.filter(item => !ids.has(item.recordId)))
    playHistoryRecords.sort((a, b) => b.startedAt - a.startedAt)
  }
  dirty = true
  save()
}

export const disposePlayHistory = () => {
  finishActive()
  if (timer) clearInterval(timer)
  timer = null
  window.app_event.off('playerPlaying', startActive)
  window.app_event.off('musicToggled', finishActive)
  window.app_event.off('stop', finishActive)
}
