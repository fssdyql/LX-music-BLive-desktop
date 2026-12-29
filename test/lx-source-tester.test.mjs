// Node 22.18+；除回环地址的合成响应外，不连接任何外部服务。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { compareSize, forUserApi, sizeRejected } from '../src/common/utils/audioSize.ts'
import { probe, resourceLength } from '../src/renderer/core/sourceTester/probe.ts'
import { TestQueue } from '../src/renderer/core/sourceTester/queue.ts'

const sizes = { master: { sizeBytes: 12000 }, atmos: { sizeBytes: 8192 }, flac: { sizeBytes: 5200 }, '320k': { sizeBytes: 4000 } }
const song = { id: 'tx_1', source: 'tx', meta: { songId: '1', _qualitys: sizes } }
test('原始字节优先；遍历全部档位，不把高档、别名或缺失值误当换源', () => {
  assert.deepEqual(compareSize(sizes, 'atmos', 8192), { kind: 'match', observed: 'atmos' })
  assert.deepEqual(compareSize(sizes, 'atmos', 4000), { kind: 'lower', observed: '320k' })
  assert.equal(compareSize(sizes, 'atmos', 12000).kind, 'other')
  assert.equal(compareSize(sizes, 'atmos', 8191).kind, 'route')
  assert.equal(compareSize({ flac24bit: { sizeBytes: 128 } }, 'hires', 128).kind, 'match')
  assert.equal(compareSize({ ...sizes, hires: { sizeBytes: 5200 } }, 'master', 5200).observed, undefined)
  assert.equal(sizeRejected(compareSize(sizes, 'atmos')), false)
  assert.equal(sizeRejected(compareSize({}, 'atmos', 8191)), false)
  assert.equal(compareSize({ atmos: { size: '34.12 MiB' } }, 'atmos', 35772171).kind, 'match')
  assert.equal(compareSize({ atmos: { size: '34.12 MiB' }, flac: { size: '32.89 MiB' } }, 'atmos', 34485000).kind, 'lower')
  assert.equal(compareSize({ atmos: { size: '34.12 MiB', sizeBytes: 35772171 } }, 'atmos', 35772172).kind, 'route')
})
test('发送给脚本的嵌套数据不含本地字节证据，不改变原来的 hash/size 和本地对象', () => {
  const entry = { type: 'flac', size: '34.12 MiB', hash: 'test', sizeBytes: 35772171 }
  const raw = { info: { musicInfo: { types: [entry], _types: { flac: entry }, nested: { song } } } }
  const copy = forUserApi(raw)
  assert.ok(!JSON.stringify(copy).includes('sizeBytes'))
  assert.deepEqual(copy.info.musicInfo.types[0], { type: 'flac', size: '34.12 MiB', hash: 'test' })
  assert.equal(raw.info.musicInfo._types.flac.sizeBytes, 35772171)
})

let base
let server
let ranges = []
test.before(async() => {
  server = createServer((req, res) => {
    const path = req.url
    ranges.push(req.headers.range)
    if (path == '/redirect') return res.writeHead(302, { Location: '/correct' }).end()
    if (path == '/page') return res.end('<html>not an audio resource</html>')
    if (path == '/denied') return res.writeHead(403).end()
    if (path == '/busy') return res.writeHead(429).end()
    if (path == '/unknown') {
      res.writeHead(200, { 'Transfer-Encoding': 'chunked' })
      return res.end(Buffer.alloc(256))
    }
    if (path == '/partial' || path == '/stall') {
      res.writeHead(200, { 'Content-Length': 8192 })
      res.write(Buffer.alloc(1024))
      if (path == '/partial') setTimeout(() => res.destroy(), 20)
      return
    }
    const length = path == '/lower' ? 4000 : path == '/wrong' ? 8123 : 8192
    if (req.headers.range && path != '/ignore') {
      res.writeHead(206, { 'Content-Length': 256, 'Content-Range': `bytes 0-255/${length}` })
      return res.end(Buffer.alloc(256))
    }
    res.writeHead(200, { 'Content-Length': length })
    res.end(Buffer.alloc(length))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`
})
test.after(() => {
  server.closeAllConnections()
  server.close()
  hooks.deregister()
})

test('轻量探测识别分段总长、重定向、忽略范围与未知长度', async() => {
  assert.equal(resourceLength(206, { 'content-length': '256' }), undefined)
  assert.equal(resourceLength(200, { 'content-encoding': 'gzip', 'content-length': '256' }), undefined)
  assert.equal((await probe(base + '/redirect')).bytes, 8192)
  assert.equal((await probe(base + '/ignore')).bytes, 8192)
  assert.equal((await probe(base + '/unknown')).bytes, undefined)
  assert.equal((await probe(base + '/page')).state, 'invalid')
  assert.equal((await probe(base + '/denied')).state, 'invalid')
  assert.equal((await probe(base + '/busy')).state, 'rate')
})
test('完整读取能发现前段正常、后段中断；主动停止不记为中断', async() => {
  assert.equal((await probe(base + '/partial')).state, 'readable')
  const read = await probe(base + '/partial', { full: true })
  assert.equal(read.state, 'partial')
  assert.equal(read.received, 1024)
  assert.equal((await probe(base + '/correct', { full: true })).received, 8192)
  const stop = new AbortController()
  const task = probe(base + '/stall', { full: true, signal: stop.signal })
  setTimeout(() => stop.abort(), 20)
  await assert.rejects(task, { name: 'AbortError' })
})

test('单实例、全局、完整流和串行模式不同任务的并发上限', async() => {
  for (const [serial, full, sources, expected] of [[false, false, 1, 4], [false, false, 3, 8], [true, false, 3, 2], [false, true, 3, 2]]) {
    const queue = new TestQueue(() => serial)
    let n = 0
    let peak = 0
    await Promise.all(Array.from({ length: 10 }, async(_, i) => queue.add(String(i % sources), new AbortController().signal, async() => {
      peak = Math.max(peak, ++n)
      await wait(3)
      n--
    }, full)))
    assert.equal(peak, expected)
  }
})

// 替换窗口、IPC 和歌单接口，运行生产的调度、统计和校验代码。
const src = new URL('../src/', import.meta.url)
const userApi = { list: [], instances: {} }
const settings = {}
let saved = []
const stub = {
  '@renderer/store': 'export const userApi = globalThis.fixture.userApi, qualityList = {value:{tx:["atmos"]}}',
  '@renderer/store/utils': 'export const assertApiSupport = () => true',
  '@renderer/store/list/action': 'export const updateListMusics = () => {}',
  '@renderer/utils/musicSdk': 'export default {tx: {getMusicUrl: (...args) => globalThis.fixture.apis("tx").getMusicUrl(...args)}}',
  '@renderer/utils/musicSdk/account': 'export const canUseAccountPlay = () => !!globalThis.fixture.account, getAccountMusicUrl = async () => ({url:globalThis.fixture.account,type:"atmos"})',
  '@renderer/utils': 'export const langS2T = String, toNewMusicInfo = m => m, toOldMusicInfo = m => ({songmid: m.meta.songId, _types: m.meta._qualitys})',
  '@renderer/utils/ipc': 'export const getMusicUrl=async()=>globalThis.fixture.cached, saveMusicUrl=async(_m,_q,url)=>{globalThis.fixture.cached=url}, getPlayerLyric=()=>{},saveLyric=()=>{}',
  '@renderer/utils/message': 'export const requestMsg = {tooManyRequests:"limited"}',
  './api-source-info': 'export default []',
  '@renderer/store/setting': 'export const appSetting = globalThis.fixture.settings; export const updateSetting = data => Object.assign(appSetting, data)',
  '@renderer/utils/request': 'export const getRequestAgent = () => undefined',
  '@common/utils/tools': 'export const toOldMusicInfo = m => ({songmid: m.meta.songId, _types: m.meta._qualitys})',
  '@common/utils/vueTools': 'export const reactive = v => v, markRaw = v => v, toRaw = v => v, computed = fn => ({get value(){return fn()}})',
  '@common/ipcNames': 'export const WIN_MAIN_RENDERER_EVENT_NAME = {user_api_tests:"test"}',
  '@common/rendererIpc': 'export const rendererInvoke = (_, data) => globalThis.fixture.receive(data)',
  '@renderer/utils/musicSdk/testSamples': `export const sampleSongs = async (source, signal, limit) => {
    globalThis.fixture.sampleCalls.push([source, limit])
    return globalThis.fixture.samples
  }`,
}
globalThis.window = { i18n: { t: key => key } }
globalThis.fixture = { userApi, settings, samples: [song], receive: data => {
  if (data.action == 'append') saved.push(...data.records)
  if (data.action == 'list') return saved.slice()
} }
const hooks = registerHooks({ resolve(name, ctx, next) {
  if (!ctx.parentURL?.startsWith(src.href)) return next(name, ctx)
  if (name in stub) return { url: 'data:text/javascript,' + encodeURIComponent(stub[name]), shortCircuit: true }
  if (name == '@common/utils/audioSize') return next(new URL('common/utils/audioSize.ts', src).href, ctx)
  if (name == '@renderer/utils/musicSdk/api-source') return next(new URL('renderer/utils/musicSdk/api-source.js', src).href, ctx)
  if (name.startsWith('@renderer/core/')) return next(new URL(name.slice(1) + '.ts', src).href, ctx)
  if (name.startsWith('./') || name.startsWith('../')) return next(name + '.ts', ctx)
  return next(name, ctx)
} })
const engine = await import('../src/renderer/core/sourceTester/engine.ts')
const policy = await import('../src/renderer/core/sourceTester/policy.ts')
const data = await import('../src/renderer/core/sourceTester/records.ts')
const online = await import('../src/renderer/core/music/online.ts')
globalThis.fixture.apis = (await import('../src/renderer/utils/musicSdk/api-source.js')).apis
window.lx = { apiInitPromise: [Promise.resolve(true)] }
const setup = async(routes, delay = 0) => {
  online.clearPrepared()
  globalThis.fixture.cached = ''
  globalThis.fixture.account = ''
  globalThis.fixture.samples = [song]
  globalThis.fixture.sampleCalls = []
  engine.invalidateTester()
  await data.flushRecords()
  saved = []
  ranges = []
  const calls = []
  for (const k of Object.keys(settings)) delete settings[k]
  Object.assign(settings, { 'common.sourceTester': true, 'common.apiSources': '["old"]', 'tester.orders': '{}', 'tester.groups': '{}' })
  userApi.list = Object.keys(routes).map(id => ({ id }))
  userApi.instances = Object.fromEntries(Object.entries(routes).map(([id, path]) => [id, {
    status: true, qualitys: { tx: ['atmos', 'flac'] }, apis: { tx: { getMusicUrl(info, quality) {
      calls.push([id, info.songmid, quality])
      return { promise: wait(delay).then(() => {
        if (!path) throw new Error('test failure')
        return { url: base + path, type: quality }
      }) }
    } } },
  }]))
  await data.loadRecords()
  return calls
}
test('旧顺序、缓存和账号优先保持不变；仅严格模式逐个验证并跳过错误大小', async() => {
  const calls = await setup({ old: '/lower', second: '/correct' })
  settings['common.sourceTester'] = false
  settings['common.sourcePlayMode'] = 'quality'
  settings['common.apiSources'] = '["old","second"]'
  const options = { musicInfo: song, quality: 'atmos', allowToggleSource: false, isRefresh: false, playback: true }
  assert.equal(await online.getMusicUrl(options), base + '/lower')
  assert.equal(await online.getMusicUrl(options), base + '/lower')
  assert.equal(calls.length, 1)
  assert.equal(ranges.length, 0)
  settings['player.strictAudioSize'] = true
  assert.equal(await online.getMusicUrl(options), base + '/correct')
  assert.equal(globalThis.fixture.cached, base + '/lower')
  assert.deepEqual(calls.map(c => c[0]), ['old', 'old', 'second'])
  settings['common.sourcePlayMode'] = 'race'
  assert.equal(await online.getMusicUrl(options), base + '/correct')
  settings['common.sourceTester'] = true
  globalThis.fixture.account = base + '/correct'
  assert.equal(await online.getMusicUrl(options), base + '/correct')
  assert.equal(calls.length, 5)
  assert.equal(saved.length, 0)
})
test('短期预加载复用一次，不用旧缓存，切换策略后不能复用', async() => {
  const calls = await setup({ old: '/unknown' })
  policy.setOrder('tx', ['old'])
  settings['player.strictAudioSize'] = true
  globalThis.fixture.cached = 'not-checked'
  const options = { musicInfo: song, quality: 'atmos', allowToggleSource: false, isRefresh: false }
  await online.getMusicUrl({ ...options, preload: true })
  let flag
  const play = { ...options, playback: true, onResolved: (_m, _q, status) => { flag = status } }
  assert.equal(await online.getMusicUrl(play), base + '/unknown')
  assert.equal(flag, true)
  assert.equal(calls.length, 1)
  await online.getMusicUrl(play)
  assert.equal(calls.length, 2)
  await online.getMusicUrl({ ...options, preload: true })
  online.clearPrepared()
  await online.getMusicUrl(play)
  assert.equal(calls.length, 4)
  assert.equal(globalThis.fixture.cached, 'not-checked')
})
test('在途去重只覆盖已确认的同配置同档请求，不同档和独立实例不合并', async() => {
  const calls = await setup({ a: '/correct', b: '/correct' }, 15)
  settings['tester.dedupe'] = true
  policy.setOrder('tx', ['a', 'b'])
  await Promise.all(['atmos', 'atmos', 'flac'].map(q => engine.resolveAdvanced(song, q)))
  assert.equal(calls.length, 4)
  assert.deepEqual(calls.map(item => item[0]).sort(), ['a', 'a', 'b', 'b'])
})
test('默认不继承旧选择；单曲按序，拒绝大小错误后继续，成功即停', async() => {
  const calls = await setup({ old: '/correct', b: '/lower', c: '/correct' })
  await assert.rejects(engine.resolveAdvanced(song, 'atmos'), /no_source/)
  assert.equal(calls.length, 0)
  policy.setOrder('tx', ['b', 'c', 'old'])
  settings['tester.serial'] = settings['player.strictAudioSize'] = true
  assert.equal((await engine.resolveAdvanced(song, 'atmos')).url, base + '/correct')
  assert.deepEqual(calls.map(c => c[0]), ['b', 'c'])
  assert.equal(settings['common.apiSources'], '["old"]')
  assert.deepEqual(policy.orderFor('kg'), [])
})
test('定向测试使用逐平台白名单，不扩展成源与平台的笛卡尔积，不改变播放勾选', async() => {
  const calls = await setup({ a: '/correct', b: '/lower', c: '/wrong' })
  for (const [id, instance] of Object.entries(userApi.instances)) {
    instance.qualitys.kw = ['atmos']
    instance.apis.kw = { getMusicUrl(info, q) {
      calls.push([id, info.songmid, q])
      return { promise: Promise.resolve({ url: base + '/correct' }) }
    } }
  }
  const kw = { ...song, source: 'kw', id: 'kw_2', meta: { ...song.meta, songId: '2' } }
  globalThis.fixture.samples = [song, kw, { ...song, id: 'tx_3', meta: { ...song.meta, songId: '3' } }]
  policy.setOrder('tx', ['c', 'a'])
  policy.setOrder('kw', ['a', 'b'])
  settings['tester.serial'] = true
  const before = settings['tester.orders']
  const targets = { tx: ['a', 'a'], kw: ['b'] }
  const run = engine.startQuick({ targets, limit: 1 })
  targets.tx.push('c')
  await run
  assert.equal(settings['tester.orders'], before)
  assert.deepEqual(globalThis.fixture.sampleCalls, [['kw', 1], ['tx', 1]])
  assert.deepEqual(calls.map(r => r.slice(0, 2)).sort(), [['a', '1'], ['b', '2']])
  assert.equal(data.tester.total, 2)
  assert.equal(data.tester.targeted, true)
  assert.deepEqual(saved.map(row => `${row.apiId}:${row.source}`).sort(), ['a:tx', 'b:kw'])
})
test('定向测试不会把空选择当成全选，也不会调用未选中的等价组主', async() => {
  const calls = await setup({ a: '/correct', b: '/lower' })
  policy.setGroup('b', 'tx', 'a')
  settings['tester.dedupe'] = true
  for (const targets of [{}, { tx: [] }, { tx: ['deleted'] }, { mg: ['b'] }]) await engine.startQuick({ targets, limit: 1 })
  for (const limit of [0, 41, 2.5]) await engine.startQuick({ targets: { tx: ['a'] }, limit })
  assert.deepEqual(globalThis.fixture.sampleCalls, [])
  assert.equal(calls.length, 0)
  await engine.startQuick({ targets: { tx: ['b'] }, limit: 5 })
  assert.deepEqual(globalThis.fixture.sampleCalls, [['tx', 5]])
  assert.deepEqual(calls.map(c => c[0]), ['b'])
  assert.equal(saved.length, 1)
  assert.equal(saved[0].apiId, 'b')
  assert.equal(saved[0].sharedBy, undefined)
  assert.equal(data.tester.skipped, 4)
})
test('快速测试不依赖勾选；用户确认的等价组共享一次结果，低档和换源分别记录', async() => {
  const calls = await setup({ a: '/lower', b: '/lower', c: '/wrong', d: '', e: '/correct' })
  policy.setGroup('b', 'tx', 'a')
  settings['tester.dedupe'] = true
  settings['tester.full'] = true
  await engine.startQuick()
  assert.equal(data.tester.phase, 'done')
  assert.equal(data.tester.total, 5)
  assert.equal(calls.length, 4)
  assert.equal(saved.length, 5)
  assert.ok(ranges.length && ranges.every(range => !range))
  const byId = Object.fromEntries(saved.map(row => [row.apiId, row]))
  assert.equal(byId.b.sharedBy, 'a')
  assert.deepEqual(byId.a.reasons, ['lower'])
  assert.equal(byId.a.observed, '320k')
  assert.deepEqual(byId.c.reasons, ['route'])
  assert.equal(byId.d.status, 'red')
  assert.equal(byId.e.status, 'green')
  assert.ok(!JSON.stringify(saved).includes('http:'))
  policy.setOrder('tx', ['a', 'c'])
  settings['tester.rejectRoute'] = true
  assert.deepEqual(data.suggestOrders().tx, ['a'])
})
test('真实播放和边听共用请求，已确认无封面且无歌词不计分且不打断播放', async() => {
  const calls = await setup({ a: '/correct', b: '/lower' }, 15)
  settings['tester.listen'] = settings['tester.full'] = true
  const first = engine.beginListen(song)
  const play = engine.resolveAdvanced(song, 'atmos', true)
  first(false)
  first(false)
  await play
  await wait(40)
  assert.equal(data.tester.records.length, 0)
  const second = engine.beginListen(song)
  second(false)
  second(true)
  engine.listenRequests(song, 'atmos')
  await engine.resolveAdvanced(song, 'atmos', true)
  for (let i = 0; i < 50 && data.tester.records.length < 2; i++) await wait(10)
  assert.equal(calls.length, 4)
  assert.equal(data.tester.records.length, 2)
  assert.ok(data.tester.records.every(row => row.depth == 'full'))
  assert.deepEqual(policy.orderFor('tx'), [])
})
test('优先级快测两个槽分给不同歌曲，同一首歌始终按界面优先级串行', async() => {
  const calls = await setup({ a: '/correct', b: '/lower', c: '/wrong' }, 12)
  policy.setOrder('tx', ['b', 'a'])
  settings['tester.serial'] = true
  globalThis.fixture.samples = [song, { ...song, id: 'tx_2', meta: { ...song.meta, songId: '2' } }]
  await engine.startQuick()
  assert.equal(calls.length, 6)
  assert.deepEqual(calls.slice(0, 2).map(row => row[1]).sort(), ['1', '2'])
  for (const id of ['1', '2']) assert.deepEqual(calls.filter(row => row[1] == id).map(row => row[0]), ['b', 'a', 'c'])
})
test('快速配置优先排除禁项，稳定/延迟/音质排序独立，样本不足保留手选', async() => {
  await setup({ a: '/correct', b: '/lower', c: '/wrong', d: '/correct' })
  settings['tester.serial'] = true
  settings['tester.rejectRoute'] = true
  policy.setOrder('tx', ['c', 'd'])
  for (const [apiId, latency, observed] of [['a', 250, 'flac'], ['b', 100, 'atmos'], ['c', 10, 'master']]) {
    for (let i = 0; i < 5; i++) data.tester.records.push({
      apiId, source: 'tx', linked: true, latency, observed,
      status: i == 0 && apiId != 'a' ? 'yellow' : 'green',
      reasons: i == 0 ? apiId == 'b' ? ['lower'] : apiId == 'c' ? ['route'] : [] : [],
    })
  }
  settings['tester.priority'] = 'stable'
  assert.deepEqual(data.suggestOrders().tx, ['a', 'b', 'd'])
  for (const priority of ['quality', 'speed']) {
    settings['tester.priority'] = priority
    assert.deepEqual(data.suggestOrders().tx, ['b', 'a', 'd'])
  }
  settings['tester.rejectLower'] = true
  assert.deepEqual(data.suggestOrders().tx, ['a', 'd'])
  assert.deepEqual(policy.orderFor('tx'), ['c', 'd'])
})
test('停止后迟到的结果不会入库，串行时不应用隐藏选项', async() => {
  const calls = await setup({ a: '/correct', b: '/lower' }, 30)
  settings['tester.serial'] = settings['tester.listen'] = settings['tester.full'] = settings['tester.dedupe'] = true
  assert.equal(engine.beginListen(song), undefined)
  assert.equal(policy.fullCheck(), false)
  assert.equal(policy.deduplicate(), false)
  const quick = engine.startQuick()
  await wait(10)
  engine.stopQuick()
  await quick
  assert.ok(calls.length <= 2)
  assert.equal(data.tester.phase, 'stopped')
  assert.equal(saved.length, 0)
})
