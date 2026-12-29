// 使用真实下载工作线程逻辑和本地临时目录；不启动应用，不读取用户数据。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { once } from 'node:events'
import { createServer } from 'node:http'

const src = new URL('../src/', import.meta.url)
const hooks = registerHooks({ resolve(name, ctx, next) {
  if (!ctx.parentURL?.startsWith(src.href)) return next(name, ctx)
  const mock = code => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
  if (name == '@common/utils') return mock('export const log = console, sizeFormate = String')
  if (name == './utils') return mock('export const createDownloadInfo = () => {}')
  if (name == './util') return mock("export const STATUS = {idle:'idle', init:'init', stopped:'stopped', running:'running', failed:'failed', error:'error', completed:'completed'}, getRequestAgent = () => undefined")
  if (name == '@common/utils/download') name += '/index'
  if (name.startsWith('@common/')) return next(new URL(name.slice(1) + '.ts', src).href, ctx)
  if (name.startsWith('./')) return next(name + '.ts', ctx)
  return next(name, ctx)
} })
const downloader = await import('../src/renderer/worker/download/download.ts')
hooks.deregister()

test('原始文件复核发生在写标签前，拒绝时不覆盖已有文件，未知大小放行并标记', { timeout: 10000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'lx-audio-check-'))
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Length': 8192, 'Content-Type': 'audio/mpeg' })
    res.end(Buffer.alloc(8192, 1))
  })
  t.after(async() => {
    server.closeAllConnections()
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const fileName = 'check.mp3'
  const filePath = join(root, fileName)
  const url = `http://127.0.0.1:${server.address().port}/local`
  const run = async(id, sizeBytes) => {
    const task = { id, downloaded: 0, status: 'run', metadata: { url, filePath, fileName, audioCheck: { id: 'song', quality: '320k', sizes: { '320k': { sizeBytes } } } } }
    const result = await new Promise((resolve, reject) => {
      downloader.startTask(task, root, false, event => {
        if (event.action == 'error' || event.action == 'complete') resolve(event)
      }).catch(reject)
    })
    await downloader.removeTask(id)
    return result
  }
  await writeFile(filePath, 'existing')
  assert.equal((await run('different', 8193)).data.error, 'tester__invalid_audio')
  assert.equal(await readFile(filePath, 'utf8'), 'existing')
  assert.deepEqual(await readdir(root), [fileName])
  assert.deepEqual(await run('correct', 8192), { action: 'complete', unverified: false })
  assert.equal((await readFile(filePath)).length, 8192)
  assert.deepEqual(await run('unknown', undefined), { action: 'complete', unverified: true })
  assert.deepEqual(await readdir(root), [fileName])
})
