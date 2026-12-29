import { randomUUID } from 'node:crypto'
import { getScript, getUserApis, installApis, prepareApi, queueApiChange, removeApi } from './utils'
import { clearRecords, planRecords, readRecords, removeRecordsWithApis, storeRecords } from './testStore'
import { type BackupSource, check, hashText, mapRecord, MAX_BACKUP_BYTES, MAX_SCRIPT_BYTES, MAX_SOURCES, plain, readBackup, writeBackup } from './testBackup'

// 原文只在备份/预览时形成快照，日常追加只缓存不可变实例 ID 到内容标识的映射。
const fingerprints = new Map<string, string>()
const contentId = async(id: string) => {
  const cached = fingerprints.get(id)
  if (cached) return cached
  // 旧版普通导入没有备份的单源大小限制；不让大文件阻止其它源记账或删除。
  const key = hashText(await getScript(id))
  fingerprints.set(id, key)
  return key
}

const currentIds = async() => {
  const ids = new Map<string, string>()
  for (const { id } of getUserApis()) ids.set(id, await contentId(id))
  return ids
}

const snapshot = async() => {
  const sources = new Map<string, string>()
  let bytes = 0
  for (const { id } of getUserApis()) {
    const script = await getScript(id, MAX_SCRIPT_BYTES)
    const size = Buffer.byteLength(script)
    bytes += size
    check(size > 0 && size <= MAX_SCRIPT_BYTES && bytes <= MAX_BACKUP_BYTES)
    const key = hashText(script)
    check(!sources.has(key) || sources.get(key) === script)
    sources.set(key, script)
    fingerprints.set(id, key)
  }
  check(sources.size <= MAX_SOURCES)
  return sources
}

const visibleRecords = (ids: Map<string, string>) => readRecords()
  .filter(row => ids.has(row.apiId) && (row.sharedBy === undefined || ids.has(row.sharedBy)))
  .map(row => mapRecord(row, ids))

interface Preview {
  owner: number
  token: string
  added: BackupSource[]
  records: LX.UserApi.TestRecord[]
  conflicts: number
  count: number
  apiIds: string[]
  timer: NodeJS.Timeout
}
let preview: Preview | undefined
export const discardPreview = () => {
  clearTimeout(preview?.timer)
  preview = undefined
}

const createPreview = async(file: string, owner: number): Promise<LX.UserApi.TestPreview> => {
  discardPreview()
  const { sources, records, old } = await readBackup(file)
  const current = await snapshot()
  const added = sources.filter(({ contentId, script }) => {
    const match = current.get(contentId)
    if (match == null) return true
    // 已校验为无损 UTF-8，精确比较原文，不做 BOM、空白或换行归一化。
    check(script === match)
    return false
  })
  check(current.size + added.length <= MAX_SOURCES)
  const { additions, conflicts } = planRecords(records)
  const token = randomUUID()
  preview = {
    token,
    owner,
    added,
    records,
    conflicts,
    count: additions.size,
    apiIds: getUserApis().map(api => api.id),
    timer: setTimeout(discardPreview, 10 * 60 * 1000).unref(),
  }
  return { token, added: added.length, matched: sources.length - added.length, records: additions.size, old, conflicts }
}

const restore = async(plan: Preview) => {
  const current = getUserApis()
  check(current.length === plan.apiIds.length && current.every((api, index) => api.id === plan.apiIds[index]))
  const { additions, conflicts } = planRecords(plan.records)
  check(conflicts === plan.conflicts && additions.size === plan.count)
  const prepared: Array<Awaited<ReturnType<typeof prepareApi>>> = []
  for (const source of plan.added) prepared.push(await prepareApi(source.script))
  storeRecords(additions, prepared.length ? { id: prepared[0].info.id, commit: () => { installApis(prepared) } } : undefined)
  return getUserApis()
}

export const deleteApisAndTests = async(ids: string[]) => {
  const target = getUserApis().filter(api => ids.includes(api.id)).map(api => api.id)
  if (!target.length) return
  await removeRecordsWithApis(target, async() => {
    const keys = await currentIds()
    const removing = new Set(target)
    const retained = new Set([...keys].filter(([id]) => !removing.has(id)).map(([, key]) => key))
    return target.map(id => keys.get(id)!).filter(key => !retained.has(key))
  }, () => { removeApi(target) })
  for (const id of target) fingerprints.delete(id)
  discardPreview()
}

export const handleTests = async(command: LX.UserApi.TestCommand, owner: number) => queueApiChange(async() => {
  check(plain(command))
  const fields = Object.keys(command).length
  switch (command.action) {
    case 'list': {
      check(fields === 1)
      const ids = await currentIds()
      return visibleRecords(new Map([...ids].map(([id, key]) => [key, id])))
    }
    case 'append': {
      check(fields === 2 && Array.isArray(command.records) && command.records.length <= 2048)
      const ids = await currentIds()
      const records = command.records.map(record => mapRecord(record, ids))
      const { additions, conflicts } = planRecords(records)
      check(conflicts === 0)
      storeRecords(additions)
      return
    }
    case 'clear':
      check(fields === 1)
      discardPreview()
      clearRecords()
      return
    case 'export': {
      check(fields === 2)
      const sources = await snapshot()
      const rows = visibleRecords(new Map([...sources.keys()].map(id => [id, id])))
      return writeBackup(command.path, [...sources].map(([contentId, script]) => ({ contentId, script })), rows)
    }
    case 'preview':
      check(fields === 2)
      return createPreview(command.path, owner)
    case 'discard':
      check(fields === 2 && typeof command.token === 'string')
      if (preview?.owner === owner && command.token === preview.token) discardPreview()
      return
    case 'restore': {
      check(fields === 2 && preview != null && preview.owner === owner && command.token === preview.token)
      const plan = preview
      discardPreview()
      return restore(plan)
    }
    default: throw new Error('Invalid test operation')
  }
})
