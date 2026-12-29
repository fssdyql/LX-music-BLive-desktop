import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { isUtf8 } from 'node:buffer'
import { parseScriptInfo } from './utils'
import { MAX_RECORDS } from './testStore'

export const MAX_SCRIPT_BYTES = 8 * 1024 * 1024
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024
export const MAX_SOURCES = 256
const FORMAT = 'lx-user-api-tests'
const qualities = new Set<LX.Quality>(['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master', 'ape', 'wav'])
const reasons = new Set<LX.UserApi.TestReason>(['lower', 'route', 'other', 'partial', 'unverified', 'invalid', 'timeout', 'noLink', 'rate'])
const recordFields = new Set(['recordId', 'apiId', 'source', 'songId', 'at', 'mode', 'quality', 'observed', 'status', 'reasons', 'latency', 'bytes', 'depth', 'linked', 'sharedBy'])
const identifier = (id: string) => typeof id === 'string' && /^[\w.-]{1,128}$/.test(id)
const timestamp = (at: number) => Number.isSafeInteger(at) && at > 0 && at <= 8640000000000000
export const hashText = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

export function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid user API test data')
}

export const plain = (value: unknown) => value != null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype

// 每个入口都重建白名单对象，禁止把取链结果、错误正文、请求头等写入历史或送回渲染层。
export const mapRecord = (record: LX.UserApi.TestRecord, ids: Map<string, string>): LX.UserApi.TestRecord => {
  check(plain(record) && Object.keys(record).every(key => recordFields.has(key)))
  const { recordId, apiId, source, songId, at, mode, quality, observed, status, reasons: flags, latency, bytes, depth, linked, sharedBy } = record
  check(identifier(recordId) && identifier(songId) && timestamp(at) && ids.has(apiId))
  check(sharedBy === undefined || ids.has(sharedBy))
  check(['kw', 'kg', 'tx', 'wy', 'mg'].includes(source) && ['quick', 'listen'].includes(mode))
  check(qualities.has(quality) && (observed === undefined || qualities.has(observed)))
  check(['green', 'yellow', 'red'].includes(status) && ['none', 'prefix', 'size', 'full'].includes(depth))
  check(Array.isArray(flags) && flags.length <= reasons.size && new Set(flags).size === flags.length && [...flags].every(flag => reasons.has(flag)))
  check(Number.isSafeInteger(latency) && latency >= 0 && typeof linked === 'boolean')
  check(bytes === undefined || (Number.isSafeInteger(bytes) && bytes >= 0))
  return {
    recordId,
    apiId: ids.get(apiId)!,
    source,
    songId,
    at,
    mode,
    quality,
    ...(observed === undefined ? {} : { observed }),
    status,
    reasons: [...flags].sort(),
    latency,
    ...(bytes === undefined ? {} : { bytes }),
    depth,
    linked,
    ...(sharedBy === undefined ? {} : { sharedBy: ids.get(sharedBy)! }),
  }
}

export interface BackupSource {
  contentId: string
  script: string
}
interface Backup {
  format: string
  schemaVersion: number
  exportedAt: number
  sources: BackupSource[]
  records: LX.UserApi.TestRecord[]
  checksum: string
}

export const isOld = (exportedAt: number, now = Date.now()) => {
  if (exportedAt > now) return true
  const deadline = new Date(exportedAt)
  const day = deadline.getUTCDate()
  deadline.setUTCMonth(deadline.getUTCMonth() + 2, 0)
  deadline.setUTCDate(Math.min(day, deadline.getUTCDate()))
  return now > deadline.getTime()
}

// 只接受本机绝对 JSON 文件路径，拒绝设备、流、链接、目录及应用自己的数据文件。
const filePath = async(input: string, writing: boolean) => {
  check(typeof input === 'string' && input.length <= 4096 && path.isAbsolute(input) && path.extname(input).toLowerCase() === '.json')
  check(!input.includes('\0') && !/^[\\/]{2}/.test(input) && !input.split(/[\\/]/).includes('..'))
  if (process.platform === 'win32') {
    check(/^[A-Za-z]:[\\/]/.test(input) && !/[:*?"<>|]/.test(input.slice(2)))
    check(!/(?:^|[\\/])(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|[\\/]|$)/i.test(input))
  }
  const directory = await realpath(path.dirname(input))
  const target = path.join(directory, path.basename(input))
  const relative = path.relative(await realpath(path.dirname(global.lxDataPath)), target)
  check(relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
  const stat = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (!writing || error.code !== 'ENOENT') throw error
  })
  if (stat) check(stat.isFile() && stat.nlink === 1)
  return target
}

export const writeBackup = async(input: string, sources: BackupSource[], records: LX.UserApi.TestRecord[]) => {
  const file = await filePath(input, true)
  const body = { format: FORMAT, schemaVersion: 1, exportedAt: Date.now(), sources, records }
  const checksum = hashText(JSON.stringify(body))
  const text = JSON.stringify({ ...body, checksum })
  check(Buffer.byteLength(text) <= MAX_BACKUP_BYTES)
  const temp = path.join(path.dirname(file), `.lx-tests-${randomUUID()}.tmp`)
  const handle = await open(temp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

const readFile = async(input: string) => {
  const file = await filePath(input, false)
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await handle.stat()
    check(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= MAX_BACKUP_BYTES)
    const data = Buffer.allocUnsafe(stat.size)
    let offset = 0
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset)
      check(bytesRead > 0)
      offset += bytesRead
    }
    check((await handle.stat()).size === stat.size && isUtf8(data))
    return data.toString('utf8')
  } finally {
    await handle.close()
  }
}

export const readBackup = async(input: string) => {
  const backup = JSON.parse(await readFile(input)) as Backup
  check(plain(backup) && Object.keys(backup).length === 6)
  const { format, schemaVersion, exportedAt, sources, records, checksum } = backup
  check(format === FORMAT && schemaVersion === 1 && timestamp(exportedAt))
  check(Array.isArray(sources) && sources.length <= MAX_SOURCES && Array.isArray(records) && records.length <= MAX_RECORDS)
  const ids = new Map<string, string>()
  for (const source of sources) {
    check(plain(source) && Object.keys(source).length === 2)
    const { contentId, script } = source
    check(typeof script === 'string' && Buffer.byteLength(script) <= MAX_SCRIPT_BYTES && Buffer.from(script).toString('utf8') === script)
    check(contentId === hashText(script) && !ids.has(contentId))
    parseScriptInfo(script)
    ids.set(contentId, contentId)
  }
  const rows = records.map(record => mapRecord(record, ids))
  // 校验和只防止损坏，不证明来源可信。新脚本仍需用户确认，预览不执行。
  check(checksum === hashText(JSON.stringify({ format, schemaVersion, exportedAt, sources, records })))
  return { sources, records: rows, old: isOld(exportedAt) || rows.some(record => record.at > Date.now()) }
}
