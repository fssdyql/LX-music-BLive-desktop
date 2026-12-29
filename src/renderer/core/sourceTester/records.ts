import { computed, markRaw, reactive, toRaw } from '@common/utils/vueTools'
import { rankOf } from '@common/utils/audioSize'
import { WIN_MAIN_RENDERER_EVENT_NAME } from '@common/ipcNames'
import { rendererInvoke } from '@common/rendererIpc'
import { appSetting } from '@renderer/store/setting'
import { userApi } from '@renderer/store'
import { orderFor, platforms, serial, supports } from './policy'

type Row = LX.UserApi.TestRecord
type Phase = 'idle' | 'init' | 'sample' | 'test' | 'done' | 'stopped' | 'error'
export const tester = reactive({
  running: false,
  targeted: false,
  phase: 'idle' as Phase,
  done: 0,
  total: 0,
  skipped: 0,
  bytes: 0,
  progress: Object.create(null) as Record<string, { done: number, total: number }>,
  limited: [] as string[],
  records: [] as Row[],
  error: false,
})

let pending: Row[] = []
let saving = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | undefined
let loaded = false
export const flushRecords = async() => {
  clearTimeout(timer)
  timer = undefined
  saving = saving.then(async() => {
    while (pending.length) {
      const records = pending.slice(0, 100)
      await rendererInvoke(WIN_MAIN_RENDERER_EVENT_NAME.user_api_tests, { action: 'append', records })
      const stored = new Set(records.map(row => row.recordId))
      pending = pending.filter(row => !stored.has(row.recordId))
    }
    tester.error = false
  }).catch(() => { tester.error = true })
  return saving
}
export const addRecord = (record: Row) => {
  if (!userApi.list.some(api => api.id == record.apiId)) return
  pending.push(record)
  if (loaded) tester.records.push(markRaw(record))
  timer ??= setTimeout(() => { void flushRecords() }, 200)
}
export const testData = async(params: { action: string, [key: string]: any }): Promise<any> => {
  await flushRecords()
  if (tester.error && !['list', 'clear', 'export', 'discard'].includes(params.action)) throw new Error('test storage')
  const result = await rendererInvoke<typeof params, any>(WIN_MAIN_RENDERER_EVENT_NAME.user_api_tests, toRaw(params))
  if (params.action == 'clear') {
    tester.error = false
    pending = []
    tester.records = []
    tester.limited = []
  }
  return result
}
export const loadRecords = async() => {
  try {
    const rows: Row[] = await testData({ action: 'list' })
    const seen = new Set(rows.map(r => r.recordId))
    tester.records = [...rows, ...pending.filter(r => !seen.has(r.recordId))].map(row => markRaw(row))
    loaded = true
  } catch {
    tester.error = true
  }
}
export const forgetRecords = (ids: Set<string>) => {
  const keep = (row: Row) => !ids.has(row.apiId) && !(row.sharedBy && ids.has(row.sharedBy))
  pending = pending.filter(keep)
  tester.records = tester.records.filter(keep)
}

const emptyStats = () => ({ green: 0, yellow: 0, red: 0, total: 0, highest: '' as LX.Quality | '', latency: 0, linked: 0, shared: 0, unknown: 0, measured: 0, reasons: new Set<string>() })
const summaries = computed(() => {
  const map = new Map<string, ReturnType<typeof emptyStats>>()
  for (const row of tester.records) {
    const key = `${row.apiId}:${row.source}`
    const item = map.get(key) ?? emptyStats()
    map.set(key, item)
    item.total++
    item[row.status]++
    if (row.sharedBy) item.shared++
    if (row.linked) {
      item.linked++
      if (!row.sharedBy) {
        item.latency += row.latency
        item.measured++
      }
    }
    if (row.reasons.includes('unverified')) item.unknown++
    for (const reason of row.reasons) item.reasons.add(reason)
    if (row.observed && row.status != 'red' && (!item.highest || rankOf(row.observed) < rankOf(item.highest))) item.highest = row.observed
  }
  for (const item of map.values()) item.latency = item.measured ? Math.round(item.latency / item.measured) : 0
  return map
})
export const statsFor = (id: string, source: string) => summaries.value.get(`${id}:${source}`) ?? emptyStats()
export const suggestOrders = () => {
  const orders: Record<string, string[]> = {}
  for (const source of platforms) {
    const current = orderFor(source)
    const ids = [...new Set([...current, ...userApi.list.map(api => api.id)])]
    const next = ids.filter(id => {
      const { total, green, reasons } = statsFor(id, source)
      if ((appSetting['tester.rejectPartial'] && reasons.has('partial')) ||
          (appSetting['tester.rejectLower'] && reasons.has('lower')) ||
          (appSetting['tester.rejectRoute'] && reasons.has('route'))) return false
      if (total < 5 || !supports(id, source)) return current.includes(id)
      return green > 0
    })
    if (serial()) {
      const score = (id: string) => {
        const info = statsFor(id, source)
        if (info.total < 5) return Infinity
        switch (appSetting['tester.priority']) {
          case 'quality': return info.highest ? rankOf(info.highest) : Infinity
          case 'speed': return info.measured ? info.latency : Infinity
          default: return -info.green / info.total
        }
      }
      next.sort((a, b) => score(a) - score(b) || statsFor(b, source).total - statsFor(a, source).total)
    }
    orders[source] = next
  }
  return orders
}
