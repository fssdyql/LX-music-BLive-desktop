// Node 22.18+，仅用合成头部、临时目录和独立 SQLite，不启动宿主。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'

const src = new URL('../src/', import.meta.url)
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!context.parentURL?.startsWith(src.href)) return next(name, context)
    if (name === 'electron') return { url: 'data:text/javascript,export const dialog={},shell={}', shortCircuit: true }
    if (name === '@common/utils') return { url: 'data:text/javascript,export const log={}', shortCircuit: true }
    if (name === './config') return next('./config/index.ts', context)
    if (name.startsWith('./')) return next(`${name}.ts`, context)
    if (name.startsWith('@')) return next(new URL(name.slice(1) + '.ts', src).href, context)
    return next(name, context)
  },
})
const { handleTests, deleteApisAndTests, discardPreview } = await import('../src/main/modules/userApi/tests.ts')
const { getUserApis, importApi, getApiDetails, setAllowShowUpdateAlert, parseScriptInfo } = await import('../src/main/modules/userApi/utils.ts')
const { closeTestStore } = await import('../src/main/modules/userApi/testStore.ts')
const { isOld, MAX_BACKUP_BYTES } = await import('../src/main/modules/userApi/testBackup.ts')
const { default: getStore } = await import('../src/main/utils/store.ts')
hooks.deregister()

const request = (action, data = {}, owner = 42) => handleTests({ action, ...data }, owner)
const digest = value => createHash('sha256').update(value).digest('hex')
const sign = ({ checksum, ...body }) => JSON.stringify({ ...body, checksum: digest(JSON.stringify(body)) })
const description = '描述'.repeat(64)
const first = `\uFEFF/**\r\n * @name 同名\r\n * @description ${description}\r\n * @donate https://example.invalid/support\r\n */\r\nthrow Error('must never execute')`
const second = first.replaceAll('\r\n', '\n')
const makeRecord = apiId => ({
  recordId: randomUUID(),
  apiId,
  source: 'tx',
  songId: '000_song-2',
  at: Date.now(),
  mode: 'quick',
  quality: 'flac',
  observed: '320k',
  status: 'yellow',
  reasons: ['lower'],
  latency: 42,
  bytes: 13000,
  depth: 'size',
  linked: true,
})

test('UTC calendar month clamps month end; future exports warn', () => {
  const start = Date.parse('2024-01-31T23:59:59Z')
  const end = Date.parse('2024-02-29T23:59:59Z')
  assert.equal(isOld(start, end), false)
  assert.equal(isOld(start, end + 1), true)
  assert.equal(isOld(end, start), true)
  assert.equal(isOld(Date.parse('2025-12-31T00:00:00Z'), Date.parse('2026-01-31T00:00:00Z')), false)
})

test('offline source history and backup', async t => {
  const root = mkdtempSync(join(tmpdir(), 'lx-tests-'))
  global.lxDataPath = join(root, 'profile', 'LxDatas')
  mkdirSync(global.lxDataPath, { recursive: true })
  const dbPath = join(global.lxDataPath, 'user_api_tests.db')
  const file = join(root, 'backup.json')
  const preview = () => request('preview', { path: file })
  const restore = token => request('restore', { token })
  t.after(() => {
    discardPreview()
    closeTestStore()
    rmSync(root, { force: true, recursive: true })
    delete global.lxDataPath
  })
  const store = getStore('user_api')
  store.set('userApis', [{ id: 'legacy', name: '同名', description: 'short', version: '', allowShowUpdateAlert: false, script: first }])
  const [a] = await getApiDetails()
  const b = await importApi(second)
  const record = makeRecord(a.id)
  const shared = { ...makeRecord(b.id), sharedBy: a.id }
  await t.test('legacy details, safe donate, lazy creation and strict record whitelist', async() => {
    assert.equal(a.descriptionFull, description)
    assert.equal(a.donate, 'https://example.invalid/support')
    assert.equal(b.description.length, 39)
    assert.equal(parseScriptInfo(first.replace('https://example.invalid/support', 'javascript:foo')).donate, undefined)
    assert.equal(parseScriptInfo(first.replace('@donate', '@homepage')).donate, undefined)
    assert.deepEqual(await request('list'), [])
    for (const patch of [
      { url: 'private' }, { headers: {} }, { key: 'secret' }, { script: 'x' }, { source: 'local' }, { apiId: 'x' },
      { reasons: ['other', 'bad'] }, { depth: 'invalid' }, { latency: -1 }, { sharedBy: 'absent' }, { at: Infinity },
      { bytes: 2.5 }, { songId: 'https://example.invalid' }, { quality: 'raw' }, { recordId: '' },
    ]) await assert.rejects(request('append', { records: [record, { ...shared, ...patch }] }))
    assert.equal(existsSync(dbPath), false)
    await Promise.all([record, shared, record].map(row => request('append', { records: [row] })))
    closeTestStore()
    assert.deepEqual(await request('list'), [record, shared])
    await assert.rejects(request('append', { records: [{ ...record, bytes: 1 }] }))
    assert.deepEqual(await request('list'), [record, shared])
    assert.equal(readFileSync(dbPath).includes('must never execute'), false)
  })
  await request('export', { path: file })
  const original = JSON.parse(readFileSync(file, 'utf8'))
  await t.test('export portable content IDs, no script exposure, stale and damaged packages', async() => {
    assert.deepEqual(original.sources, [first, second].map(script => ({ contentId: digest(script), script })))
    assert.equal(original.records[1].apiId, digest(second))
    assert.equal(original.records[1].sharedBy, digest(first))
    const info = await preview()
    assert.deepEqual(info, { token: info.token, added: 0, matched: 2, records: 0, old: false, conflicts: 0 })
    await assert.rejects(request('restore', { token: info.token }, 43))
    await request('discard', { token: info.token })
    await assert.rejects(restore(info.token))
    for (const exportedAt of [1, Date.now() + 3600000]) {
      writeFileSync(file, sign({ ...original, exportedAt }))
      assert.equal((await preview()).old, true)
    }
    for (const bad of [
      '{', JSON.stringify({ ...original, checksum: 'corrupt' }), sign({ ...original, schemaVersion: 2 }),
      sign({ ...original, records: [{ ...original.records[0], apiId: 'legacy' }] }),
      sign({ ...original, records: [{ ...original.records[0], headers: 'private' }] }),
      sign({ ...original, sources: [{ ...original.sources[0], script: second }] }),
    ]) {
      writeFileSync(file, bad)
      await assert.rejects(preview())
    }
    truncateSync(file, MAX_BACKUP_BYTES + 1)
    await assert.rejects(preview())
    for (const path of ['relative.json', join(root, 'file.txt'), join(global.lxDataPath, 'user_api.json')]) {
      await assert.rejects(request('export', { path }))
    }
    assert.deepEqual(await request('list'), [record, shared])
  })
  writeFileSync(file, JSON.stringify(original))
  await t.test('failed source writes roll back both stores; no script or preference installed during preview', async() => {
    await deleteApisAndTests([b.id])
    assert.deepEqual(await request('list'), [record])
    const plan = await preview()
    assert.deepEqual(plan, { token: plan.token, added: 1, matched: 1, records: 1, old: false, conflicts: 0 })
    assert.deepEqual(getUserApis(), [a])
    const originalSet = store.set
    store.set = () => { throw new Error('simulated disk full') }
    try {
      await assert.rejects(restore(plan.token))
      await assert.rejects(deleteApisAndTests([a.id]))
    } finally { store.set = originalSet }
    assert.deepEqual(await request('list'), [record])
    assert.deepEqual(getUserApis(), [a])
    await assert.rejects(restore(plan.token))
  })
  await t.test('single-use snapshot, exact content, shared executor remap, preferences and idempotence', async() => {
    const plan = await preview()
    writeFileSync(file, '{}')
    const list = await restore(plan.token)
    assert.equal(list.length, 2)
    assert.equal(list.some(api => 'script' in api), false)
    assert.equal(list[0].allowShowUpdateAlert, false)
    assert.notEqual(list[1].id, b.id)
    assert.deepEqual(await request('list'), [record, { ...shared, apiId: list[1].id }])
    await assert.rejects(restore(plan.token))
    writeFileSync(file, JSON.stringify(original))
    setAllowShowUpdateAlert(list[1].id, false)
    const again = await preview()
    assert.equal(again.records, 0)
    assert.equal((await restore(again.token))[1].allowShowUpdateAlert, false)
    const changed = { ...original.records[0], latency: 999 }
    writeFileSync(file, sign({ ...original, records: [changed] }))
    const conflict = await preview()
    assert.equal(conflict.conflicts, 1)
    await restore(conflict.token)
    assert.deepEqual((await request('list'))[0], record)
    assert.equal((await request('list')).length, 2)
  })
  await t.test('recover interrupted stages, delete executor, reject stale token, preserve scripts when clearing', async() => {
    closeTestStore()
    const db = new Database(dbPath)
    db.prepare('UPDATE records SET staged = 1 WHERE id = ?').run(shared.recordId)
    db.prepare('INSERT INTO pending VALUES (?)').run('never-installed')
    db.close()
    assert.deepEqual(await request('list'), [record])
    writeFileSync(file, JSON.stringify(original))
    await restore((await preview()).token)
    const old = await preview()
    await deleteApisAndTests([a.id])
    await assert.rejects(restore(old.token))
    assert.deepEqual(await request('list'), [])
    const current = await restore((await preview()).token)
    const result = await request('list')
    assert.notEqual(result[0].apiId, a.id)
    assert.equal(result[1].sharedBy, result[0].apiId)
    await request('clear')
    assert.deepEqual(await request('list'), [])
    assert.deepEqual(getUserApis(), current)
  })
})
