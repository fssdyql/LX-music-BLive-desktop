import Database from 'better-sqlite3'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { getUserApis } from './utils'

// 库内和备份内的 apiId / sharedBy 都是原文内容标识，不是本机实例 ID。
type TestRecord = LX.UserApi.TestRecord
export const MAX_RECORDS = 50000
let database: Database.Database | undefined

// 两个存储的提交点是原有 user_api.json 的原子替换。批量新增用其中一个新 ID
// 作见证，批量删除用其中一个被删 ID；崩溃重启后同样能判断暂存行应留还是删。
const settle = (db: Database.Database) => {
  const pending = db.prepare<[], { apiId: string }>('SELECT apiId FROM pending').get()
  if (!pending) return
  const keep = getUserApis().some(api => api.id === pending.apiId)
  db.transaction(() => {
    db.exec(keep ? 'UPDATE records SET staged = 0 WHERE staged = 1' : 'DELETE FROM records WHERE staged = 1')
    db.exec('DELETE FROM pending')
  })()
}

const open = (create = false) => {
  if (!database) {
    const file = path.join(global.lxDataPath, 'user_api_tests.db')
    if (!create && !existsSync(file)) return
    if (create) mkdirSync(global.lxDataPath, { recursive: true })
    const db = new Database(file, process.versions.electron ? {
      nativeBinding: path.join(__dirname, '../node_modules/better-sqlite3/build/Release/better_sqlite3.node'),
    } : {})
    try {
      db.exec(`
        PRAGMA synchronous = FULL;
        PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS records (
          id TEXT PRIMARY KEY, data TEXT NOT NULL, staged INTEGER NOT NULL DEFAULT 0,
          owner TEXT AS (json_extract(data, '$.apiId')), executor TEXT AS (json_extract(data, '$.sharedBy'))
        );
        CREATE INDEX IF NOT EXISTS records_owner ON records(owner);
        CREATE INDEX IF NOT EXISTS records_executor ON records(executor);
        CREATE TABLE IF NOT EXISTS pending (apiId TEXT NOT NULL);
      `)
    } catch (error) {
      db.close()
      throw error
    }
    database = db
  }
  settle(database)
  return database
}

export const closeTestStore = () => {
  database?.close()
  database = undefined
}

export const readRecords = (): TestRecord[] => {
  const db = open()
  if (!db) return []
  return db.prepare<[], { data: string }>('SELECT data FROM records ORDER BY rowid').all().map(row => JSON.parse(row.data) as TestRecord)
}

export const clearRecords = () => {
  open()?.exec('DELETE FROM records')
}

// JSON 已过白名单并统一字段顺序。冲突保留已有项，不允许后来的值静默改写历史。
export const planRecords = (records: TestRecord[]) => {
  const db = open()
  const lookup = db?.prepare<[string], { data: string }>('SELECT data FROM records WHERE id = ?')
  const additions = new Map<string, string>()
  let conflicts = 0
  for (const record of records) {
    const data = JSON.stringify(record)
    const previous = additions.get(record.recordId) ?? lookup?.get(record.recordId)?.data
    if (previous == null) additions.set(record.recordId, data)
    else if (data !== previous) conflicts++
  }
  const count = db?.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM records').get()?.n ?? 0
  if (count + additions.size > MAX_RECORDS) throw new Error('test record limit')
  return { additions, conflicts }
}

const withApiCommit = (db: Database.Database, apiId: string, change: () => void, commit: () => void) => {
  db.transaction(() => {
    change()
    db.prepare('INSERT INTO pending VALUES (?)').run(apiId)
  })()
  try {
    commit()
  } finally {
    // 即使此时磁盘已满，见证行也会保留到下次 open 再收尾，不能重放脚本安装。
    try { settle(db) } catch {}
  }
}

export const storeRecords = (additions: Map<string, string>, install?: { id: string, commit: () => void }) => {
  if (!additions.size) return install?.commit()
  const db = open(true)!
  const insert = db.prepare('INSERT INTO records (id, data, staged) VALUES (?, ?, ?)')
  const write = () => {
    for (const [id, data] of additions) insert.run(id, data, install ? 1 : 0)
  }
  if (install) withApiCommit(db, install.id, write, install.commit)
  else db.transaction(write)()
}

export const removeRecordsWithApis = async(ids: string[], contentIds: () => Promise<string[]>, commit: () => void) => {
  const db = open()
  if (!db) { commit(); return }
  const keys = await contentIds()
  if (!keys.length) { commit(); return }
  const mark = db.prepare('UPDATE records SET staged = 1 WHERE owner = ? OR executor = ?')
  withApiCommit(db, ids[0], () => {
    for (const key of keys) mark.run(key, key)
  }, commit)
}
