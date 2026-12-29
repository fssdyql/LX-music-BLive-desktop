import { computed } from '@common/utils/vueTools'
import { userApi } from '@renderer/store'
import { appSetting, updateSetting } from '@renderer/store/setting'

export const platforms: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg']
export const advanced = () => appSetting['common.sourceTester']
export const protectedMode = () => advanced() || appSetting['player.strictAudioSize']
export const serial = () => advanced() && appSetting['tester.serial']
export const listenEnabled = () => advanced() && !serial() && appSetting['tester.listen']
export const fullCheck = () => advanced() && !serial() && appSetting['tester.full']
export const deduplicate = () => advanced() && !serial() && appSetting['tester.dedupe']
export const supports = (id: string, source: string) => {
  const instance = userApi.instances[id]
  return !!(instance?.status && instance.apis[source as LX.Source]?.getMusicUrl)
}
const mapping = (text: string) => {
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed == 'object' && !Array.isArray(parsed)) return parsed
  } catch {}
  return {}
}
const installed = computed(() => new Set(userApi.list.map(api => api.id)))
const orders = computed<Record<string, string[]>>(() => {
  const saved = mapping(appSetting['tester.orders'])
  return Object.fromEntries(platforms.map(source => [source, Array.isArray(saved[source])
    ? [...new Set<string>(saved[source])].filter(id => installed.value.has(id)) : []]))
})
export const orderFor = (source: string): string[] => [...(orders.value[source] ?? [])]
export const enabled = (id: string, source: string) => !!orders.value[source]?.includes(id)
export const applyOrders = (newOrders: Record<string, string[]>) => {
  updateSetting({ 'tester.orders': JSON.stringify(newOrders) })
}
export const setOrder = (source: string, ids: string[]) => {
  applyOrders({ ...orders.value, [source]: [...new Set(ids)].filter(id => installed.value.has(id)) })
}
export const setEnabled = (ids: string[], source: string, value: boolean) => {
  const current = new Set(orderFor(source))
  for (const id of ids) {
    if (!value) current.delete(id)
    else if (supports(id, source)) current.add(id)
  }
  setOrder(source, [...current])
}
export const routes = (source: LX.OnlineSource): string[] => (listenEnabled() ? [...installed.value] : orderFor(source))
  .filter(id => supports(id, source))

// 只接受用户逐平台明确确认的等价关系；域名、源名与返回地址都不能证明线路相同。
const groups = computed<Record<string, string>>(() => mapping(appSetting['tester.groups']))
export const groupFor = (id: string, source: string) => {
  const target = groups.value[`${source}:${id}`]
  return installed.value.has(target) && target != id && !groups.value[`${source}:${target}`] ? target : ''
}
export const setGroup = (id: string, source: string, target: string) => {
  const key = `${source}:${id}`
  const next = Object.fromEntries(Object.entries(groups.value).filter(([item]) => item != key))
  if (target && target != id && supports(target, source) && !groupFor(target, source)) next[key] = target
  updateSetting({ 'tester.groups': JSON.stringify(next) })
}
export const pruneSettings = () => {
  const active = installed.value
  const groupsKept = Object.fromEntries(Object.entries(groups.value).filter(([key, target]) => active.has(key.split(':')[1]) && active.has(target)))
  const saved = mapping(appSetting['tester.orders'])
  const removed = platforms.some(s => Array.isArray(saved[s]) && saved[s].some((id: string) => !active.has(id)))
  if (removed) applyOrders(orders.value)
  if (Object.keys(groupsKept).length != Object.keys(groups.value).length) updateSetting({ 'tester.groups': JSON.stringify(groupsKept) })
}
