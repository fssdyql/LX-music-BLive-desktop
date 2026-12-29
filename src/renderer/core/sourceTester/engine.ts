import { randomUUID } from 'node:crypto'
import { normalizeGrade, rankOf } from '@common/utils/audioSize'
import { toOldMusicInfo } from '@common/utils/tools'
import { userApi } from '@renderer/store'
import { getRequestAgent } from '@renderer/utils/request'
import { advanced, deduplicate, fullCheck, groupFor, listenEnabled, platforms, routes, serial, supports } from './policy'
import { addRecord, flushRecords, tester } from './records'
import { TestQueue } from './queue'
import { evidence, invalidAudio, validateUrl } from './check'
import { probe } from './probe'

type Song = LX.Music.MusicInfoOnline
type Row = LX.UserApi.TestRecord
interface Candidate {
  id: string
  ids: string[]
  quality: LX.Quality
}
interface Answer {
  url: string
  latency: number
  failure?: LX.UserApi.TestReason
}
const queue = new TestQueue(serial)
let session = new AbortController()
let quick: AbortController | null = null

const supportsGrade = (id: string, song: Song, quality: LX.Quality) => userApi.instances[id]?.qualitys[song.source]
  ?.some(q => normalizeGrade(q) == normalizeGrade(quality))
const highestGrade = (id: string, song: Song) => (Object.keys(song.meta._qualitys ?? {}) as LX.Quality[])
  .filter(q => rankOf(q) >= 0 && supportsGrade(id, song, q)).sort((a, b) => rankOf(a) - rankOf(b))[0]

// 共享范围仅限本曲、本档、本平台，且仅选实际参与本次请求的实例为执行者。
const candidates = (song: Song, ids: string[], quality?: LX.Quality, test = false) => {
  const groups = new Map<string, Candidate>()
  for (const id of ids) {
    const grade = quality && supportsGrade(id, song, quality) ? quality : test ? highestGrade(id, song) : undefined
    if (!grade) continue
    const group = deduplicate() && groupFor(id, song.source)
    const key = `${group || id}:${normalizeGrade(grade)}`
    const item = groups.get(key)
    if (item) item.ids.push(id)
    else groups.set(key, { id, ids: [id], quality: grade })
  }
  return [...groups.values()]
}
const issueRequest = async(song: Song, item: Candidate, signal: AbortSignal): Promise<Answer> => {
  signal.throwIfAborted()
  const start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  const task = userApi.instances[item.id]?.apis[song.source]?.getMusicUrl(toOldMusicInfo(song), item.quality)
  if (!task) throw new Error('source changed')
  const cancel = () => task.canceleFn?.()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const reply = await task.promise
    return { url: reply.url, latency: elapsed() }
  } catch (err: any) {
    signal.throwIfAborted()
    const message = String(err?.message)
    const failure = /timeout|timed out/i.test(message) ? 'timeout' : /\b429\b|too many requests/i.test(message) ? 'rate' : 'noLink'
    return { url: '', latency: elapsed(), failure }
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}
// 在途合并不缓存 URL；快测、预加载和前台独立取消，最后一个使用者离开才取消脚本等待。
interface Flight { controller: AbortController, result: Promise<Answer>, consumers: number }
const flights = new Map<string, Flight>()
const request = async(song: Song, item: Candidate, signal: AbortSignal): Promise<Answer> => {
  signal.throwIfAborted()
  if (!deduplicate()) return issueRequest(song, item, signal)
  const key = JSON.stringify([song.source, song.id, normalizeGrade(item.quality), item.id])
  let flight = flights.get(key)
  if (!flight) {
    const controller = new AbortController()
    const result = issueRequest(song, item, controller.signal).finally(() => {
      if (flights.get(key)?.controller == controller) flights.delete(key)
    })
    flight = { controller, result, consumers: 0 }
    flights.set(key, flight)
  }
  const active = flight
  active.consumers++
  return new Promise<Answer>((resolve, reject) => {
    const abort = () => {
      reject(signal.reason)
      active.consumers--
      if (!active.consumers) {
        if (flights.get(key) === active) flights.delete(key)
        active.controller.abort()
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    void active.result.then(resolve, reject).finally(() => { signal.removeEventListener('abort', abort) })
  })
}
const inspect = async(song: Song, item: Candidate, answer: Answer, signal: AbortSignal, mode: Row['mode'], full: boolean): Promise<Row[]> => {
  const { url, latency, failure } = answer
  const info = url ? await probe(url, {
    full,
    signal,
    agent: getRequestAgent,
    onBytes: mode == 'quick' ? size => { if (!signal.aborted) tester.bytes += size } : undefined,
  }) : null
  signal.throwIfAborted()
  const result = info ? evidence(song.meta._qualitys, item.quality, info) : {
    status: 'red' as const, reasons: [failure ?? 'noLink'] as LX.UserApi.TestReason[], depth: 'none' as const,
  }
  return item.ids.map(apiId => ({
    ...result,
    recordId: randomUUID(),
    at: Date.now(),
    songId: String(song.meta.songId),
    source: song.source,
    mode,
    quality: item.quality,
    apiId,
    latency,
    linked: !!url,
    ...(apiId == item.id ? {} : { sharedBy: item.id }),
  }))
}

// 仅同平台有健康对照或明确出现限流提示时，才暂停该组。红色原始记录保持不变。
const streaks = new Map<string, { successes: number, failures: number, last: string }>()
const save = (row: Row) => {
  addRecord(row)
  const key = `${row.apiId}:${row.source}`
  const state = streaks.get(key) ?? { successes: 0, failures: 0, last: '' }
  streaks.set(key, state)
  if (row.status != 'red') {
    state.successes++
    state.failures = 0
    state.last = row.songId
    return
  }
  state.failures++
  if (state.failures < 5 || state.successes < 3) return
  const healthy = [...streaks].some(([other, value]) => other != key && other.endsWith(`:${row.source}`) && !value.failures && value.last)
  if ((healthy || row.reasons.includes('rate')) && !tester.limited.includes(key)) tester.limited.push(key)
}

interface Listen {
  id: string
  controller: AbortController
  accepted: boolean
  checks: AbortController
  waiting: Row[]
  requests?: Map<Candidate, Promise<Answer>>
}
let listening: Listen | undefined
export const cancelListen = () => {
  listening?.controller.abort()
  listening?.checks.abort()
  listening = undefined
}
export const beginListen = (music: LX.Music.MusicInfo | LX.Download.ListItem) => {
  cancelListen()
  if ('progress' in music || music.source == 'local' || !listenEnabled() || tester.running) return
  const current: Listen = {
    id: (music.meta.toggleMusicInfo ?? music).id,
    controller: new AbortController(),
    checks: new AbortController(),
    accepted: false,
    waiting: [],
  }
  listening = current
  let missing = 0
  // 复用本次播放的资料获取结果，迟到的上一首资料不能影响下一首。
  return (available: boolean) => {
    if (current != listening || current.accepted) return
    if (available) {
      current.accepted = true
      current.waiting.splice(0).forEach(save)
    } else if (++missing == 2) {
      // 只停止后台检查，不能撤销普通播放仍需使用的取链请求。
      current.checks.abort()
      current.waiting = []
    }
  }
}

// 登录账号仍可先返回；旁路检测和正常播放共用同一批脚本取链，不等完整流读完才播放。
export const listenRequests = (song: Song, quality: LX.Quality) => {
  const current = listening
  if (!current || current.id != song.id || !listenEnabled() || tester.running || !/^[\w.-]{1,128}$/.test(String(song.meta.songId))) return
  if (current.requests) return current.requests
  const signal = current.controller.signal
  const ids = routes(song.source).filter(id => !tester.limited.includes(`${id}:${song.source}`))
  const requests = current.requests = new Map<Candidate, Promise<Answer>>()
  const full = fullCheck()
  for (const item of candidates(song, ids, quality, true)) {
    const result = queue.add(item.id, signal, async() => request(song, item, signal))
    requests.set(item, result)
    const checks = current.checks.signal
    void result.then(async answer => queue.add(item.id, checks, async() => inspect(song, item, answer, checks, 'listen', full), full))
      .then(rows => {
        if (checks.aborted) return
        if (current.accepted) rows.forEach(save)
        else current.waiting.push(...rows)
      }).catch(() => {})
  }
  return requests
}

export const resolveAdvanced = async(song: Song, quality: LX.Quality, playback = false, refresh = false) => {
  const { signal } = session
  const tracked = playback && !refresh ? listenRequests(song, quality) : undefined
  const list = tracked ? [...tracked.keys()].filter(item => normalizeGrade(item.quality) == normalizeGrade(quality))
    : candidates(song, routes(song.source).filter(id => !listenEnabled() || !tester.limited.includes(`${id}:${song.source}`)), quality)
  if (!list.length) throw new Error(window.i18n.t('tester__no_source'))
  const attempt = async(item: Candidate) => {
    const answer = await (tracked?.get(item) ?? request(song, item, signal))
    if (!answer.url) throw invalidAudio()
    const unverified = await validateUrl(answer.url, song.meta._qualitys ?? {}, quality, signal)
    signal.throwIfAborted()
    return { type: quality, url: answer.url, unverified }
  }
  if (serial()) {
    // 一次只提交当前任务的一个候选；第二个槽位属于其他播放或下载任务。
    for (const item of list) {
      try {
        return await queue.add(item.id, signal, async() => attempt(item), false, true)
      } catch {
        signal.throwIfAborted()
      }
    }
    throw invalidAudio()
  }
  try {
    return await Promise.any(list.map(async item => tracked ? attempt(item) : queue.add(item.id, signal, async() => attempt(item), false, true)))
  } catch {
    signal.throwIfAborted()
    throw invalidAudio()
  }
}

const waitForSources = async(signal: AbortSignal, ids: Set<string>) => {
  const deadline = Date.now() + 20000
  while (userApi.list.some(api => ids.has(api.id) && (!userApi.instances[api.id] || userApi.instances[api.id].message == 'initing'))) {
    signal.throwIfAborted()
    if (Date.now() >= deadline) break
    await new Promise(resolve => setTimeout(resolve, 120))
  }
}
export const stopQuick = () => {
  if (!quick) return
  quick.abort()
  quick = null
  tester.running = false
  tester.phase = 'stopped'
  void flushRecords()
}
export const invalidateTester = () => {
  stopQuick()
  cancelListen()
  session.abort()
  session = new AbortController()
  streaks.clear()
  tester.limited = []
}
interface TestScope {
  targets: Partial<Record<LX.OnlineSource, string[]>>
  limit: number
}

export const startQuick = async(scope?: TestScope) => {
  if (!advanced() || quick) return
  // 仅无参数时表示全量快测。定向测试冻结逐平台白名单，不能把空选择解释为全部。
  const limit = scope ? scope.limit : 40
  if (!Number.isInteger(limit) || limit < 1 || limit > 40) return
  const plan = new Map<LX.OnlineSource, string[]>()
  for (const source of platforms) {
    const selected = scope?.targets[source]
    if (scope && !Array.isArray(selected)) continue
    const ids = userApi.list.map(api => api.id).filter(id => !scope || selected?.includes(id))
    if (ids.length) plan.set(source, ids)
  }
  if (!plan.size) return
  // 快测独占后台探测，但不能撤销当前播放器仍在等待的取链。
  listening?.checks.abort()
  streaks.clear()
  const run = quick = new AbortController()
  const { signal } = run
  const full = fullCheck()
  Object.assign(tester, { running: true, targeted: !!scope, phase: 'init', done: 0, total: 0, skipped: 0, bytes: 0, limited: [], progress: {} })
  try {
    await waitForSources(signal, new Set([...plan.values()].flat()))
    signal.throwIfAborted()
    tester.phase = 'sample'
    const { sampleSongs } = await import('@renderer/utils/musicSdk/testSamples')
    const jobs: Array<() => Promise<void>> = []
    for (const [source, selected] of plan) {
      signal.throwIfAborted()
      const supported = selected.filter(id => supports(id, source))
      const ids = serial() ? [...new Set([...routes(source).filter(id => supported.includes(id)), ...supported])] : supported
      tester.progress[source] = { done: 0, total: 0 }
      if (!ids.length) continue
      const samples: LX.Music.MusicInfo[] = await sampleSongs(source, signal, limit).catch(() => [])
      const songs = samples.filter((song): song is Song => song.source == source && /^[\w.-]{1,128}$/.test(String(song.meta.songId))).slice(0, limit)
      signal.throwIfAborted()
      tester.skipped += (limit - songs.length) * ids.length
      for (const song of songs) {
        const items = candidates(song, ids, undefined, true)
        const tasks: Array<() => Promise<void>> = []
        tester.skipped += ids.length - items.reduce((sum, item) => sum + item.ids.length, 0)
        for (const item of items) {
          tester.total += item.ids.length
          tester.progress[source].total += item.ids.length
          tasks.push(async() => {
            let measured = 0
            try {
              await queue.add(item.id, signal, async() => {
                if (item.ids.some(id => tester.limited.includes(`${id}:${source}`))) return
                const answer = await request(song, item, signal)
                const rows = await inspect(song, item, answer, signal, 'quick', full)
                if (signal.aborted) return
                rows.forEach(save)
                measured = rows.length
              }, full)
            } catch {
              // 已移除的实例及主动停止不算取链失败。
            } finally {
              if (!signal.aborted) {
                tester.skipped += item.ids.length - measured
                tester.done += item.ids.length
                tester.progress[source].done += item.ids.length
              }
            }
          })
        }
        if (serial()) {
          jobs.push(async() => {
            for (const task of tasks) {
              if (signal.aborted) return
              await task()
            }
          })
        } else jobs.push(...tasks)
      }
    }
    signal.throwIfAborted()
    tester.phase = 'test'
    // 有限工作循环，避免把数千项任务和取消监听器一次性塞入队列。
    let next = 0
    await Promise.all(Array.from({ length: Math.min(jobs.length, serial() || full ? 2 : 8) }, async() => {
      while (!signal.aborted && next < jobs.length) await jobs[next++]()
    }))
    await flushRecords()
    if (!signal.aborted) tester.phase = tester.total && !tester.error ? 'done' : 'error'
  } catch {
    if (!signal.aborted) tester.phase = 'error'
  } finally {
    if (quick === run) {
      quick = null
      tester.running = false
    }
  }
}
