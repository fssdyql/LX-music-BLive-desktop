import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import ts from 'typescript'

// 只运行本地解析器和转换代码；网络、签名、页面依赖全部由内存桩替代。
const compiled = new Map()
const fixture = (fetch, clock = globalThis) => {
  const identity = value => value
  const modules = new Map([
    ['../request', { httpFetch: fetch }],
    ['utils', { formatSingerName: () => 'singer' }],
    ['options', {}],
    ['kg/util', { signatureParams: () => '' }],
    ['@renderer/utils/musicSdk/kg/vendors/infSign.min', {}],
    ['kw/album', {}],
    ['kw/util', { formatSinger: identity, getArtists: () => [] }],
    ['tx/utils', {}],
    ['wy/utils/crypto', { weapi: identity }],
    ['wy/utils/index', { eapiRequest: (url, data, cookie) => fetch(url, { data, cookie }) }],
    ['mg/utils', {}],
    ['mg/utils/index', {}],
    ['url', {}],
  ])
  const load = name => {
    if (modules.has(name)) return modules.get(name)
    if (!compiled.has(name)) {
      const path = name.startsWith('@common/') ? name.slice(1) + '.ts' : `renderer/utils/musicSdk/${name}.js`
      const text = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
      const { outputText } = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      compiled.set(name, compileFunction(outputText, ['exports', 'require', 'setTimeout', 'clearTimeout', 'Date'], { filename: path }))
    }
    const exports = {}
    modules.set(name, exports)
    compiled.get(name)(exports, spec => load(spec.startsWith('.') ? posix.join(posix.dirname(name), spec) : spec), clock.setTimeout, clock.clearTimeout, clock.Date)
    return exports
  }
  modules.set('../index', { ...load('@common/utils/common'), decodeName: identity, formatPlayCount: identity })
  const { sampleSongs } = load('testSamples')
  return { load, sampleSongs }
}

const rows = (n, fn) => Array.from({ length: n }, (_, index) => fn(index + 1))
const ok = body => ({ promise: Promise.resolve({ statusCode: 200, body }) })
const sizes = (song, expected) => {
  for (const [type, sizeBytes] of Object.entries(expected)) {
    const quality = song.types.find(quality => quality.type === type)
    assert.equal(quality.sizeBytes, sizeBytes)
    assert.deepEqual(quality, { type, ...song._types[type] })
    if (sizeBytes === undefined) assert.ok(!('sizeBytes' in quality))
  }
}
const txSong = id => ({ id, mid: `s${id}`, title: `song${id}`, file: { size_128mp3: '1024', size_320mp3: 2048, size_flac: 4096, size_hires: 8192, size_new: [18003, 13001, 15002] }, album: {}, singer: [] })
const wySong = id => ({ id, name: `song${id}`, ar: [], l: { size: 1024 }, h: { size: 2048 }, sq: { size: 4096 } })
const privilege = id => ({ id, maxbr: 999000, maxBrLevel: 'jymaster' })

test('原始字节与 UI 大小、各档 hash、格式变体匹配，拒绝无效值和纯展示文本', async() => {
  const { load } = fixture(() => ok({ code: 0, req: { code: 0, data: { track_info: { ...txSong(1), file: { ...txSong(1).file, media_mid: 'file' } } } } }))
  const tx = txSong(1)
  for (const song of [
    load('tx/musicSearch').default.handleResult([tx])[0], load('tx/leaderboard').default.filterData([tx])[0],
    load('tx/songList').default.filterListDetail([tx])[0], load('tx/singer').filterMusicInfoItem(tx), await load('tx/musicInfo').default(tx.mid),
  ]) {
    sizes(song, { '128k': 1024, '320k': 2048, flac: 4096, flac24bit: 8192, atmos: 13001, atmos_plus: 15002, master: 18003 })
    assert.equal(song.types[0].size, '1.00 KiB')
  }
  const kg = load('kg/musicSearch').default.filterData({ FileSize: '3001', FileHash: 'A', HQFileSize: 5001, HQFileHash: 'B', SQFileSize: 0, ResFileSize: 0 })
  sizes(kg, { '128k': 3001, '320k': 5001 })
  assert.equal(kg._types['320k'].hash, 'B')
  for (const invalid of ['1024x', '2.5', '1e3', '0x10', ' ', -2, 0, true, [123], NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    sizes(load('kg/quality_detail').getAudioQualities({ filesize: invalid }), { '128k': undefined })
    sizes(load('mg/musicInfo').getFormatQualities([{ formatType: 'HQ', size: invalid }]), { '320k': undefined })
    sizes(load('wy/quality_detail').getSongQualities({ h: { size: invalid } }, privilege(1)), { '320k': undefined })
  }
  const mg = load('mg/musicSearch').default.filterData([{ songId: 1, copyrightId: 'c', audioFormats: [{ formatType: 'ZQ24', asize: '3000', isize: 4000, size: 5000 }, { formatType: 'HQ', isize: 2500 }] }])[0]
  sizes(mg, { flac24bit: 3000, '320k': 2500 })
  const mgInfo = load('mg/musicInfo').filterMusicInfoList([{ songId: 1, newRateFormats: [{ formatType: 'ZQ', size: 2500, androidSize: 1500 }, { formatType: 'PQ', androidSize: '1000' }] }])[0]
  sizes(mgInfo, { flac24bit: 2500, '128k': 1000 })
  const wy = load('wy/musicSearch').default.handleResult([{ ...wySong(1), privilege: privilege(1) }])[0]
  sizes(wy, { master: undefined, flac24bit: undefined, flac: 4096, '320k': 2048, '128k': 1024 })
  assert.equal(wy._types.master.size, null)
})

test('KW 三个不同公开歌单均衡去重，保留文本大小且不取消前台请求', async() => {
  const ids = new Set()
  const { load, sampleSongs } = fixture(url => {
    if (url.includes('getRcmPlayList')) return ok({ code: 200, data: { data: rows(8, id => ({ id, digest: 8 })).concat({ id: 12, digest: 13 }) } })
    const id = Number(new URL(url).searchParams.get('pid'))
    ids.add(id)
    return ok({ result: 'ok', musiclist: rows(60, n => ({ id: n < 3 ? 1 : id * 100 + n, name: `${id}`, N_MINFO: 'level:a,bitrate:128,format:mp3,size:3.56m' })) })
  })
  const sdk = load('kw/songList').default
  let cancelled = 0
  const foreground = sdk._requestObj_list = { cancelHttp: () => cancelled++ }
  const songs = await sampleSongs('kw')
  assert.equal(cancelled, 0)
  assert.equal(sdk._requestObj_list, foreground)
  assert.equal(ids.size, 3)
  assert.equal(songs.length, 40)
  assert.equal(new Set(songs.map(s => s.id)).size, 40)
  for (const id of ids) assert.ok(songs.filter(s => s.name === String(id)).length >= 13)
  for (const song of songs) {
    assert.equal(song.meta.qualitys[0].size, '3.56m')
    assert.deepEqual(song.meta._qualitys['128k'], { size: '3.56M' })
  }
})

test('TX 不把页码当重试次数，仅对最终样本批量补全', async() => {
  const attempts = new Map()
  const batches = []
  const { sampleSongs } = fixture((url, options) => {
    if (options?.body?.req) {
      const ids = options.body.req.param.ids
      batches.push(ids)
      return ok({ code: 0, req: { code: 0, data: { tracks: ids.map(id => ({ id, file: { size_new: [id + 12345] } })) } } })
    }
    if (url.includes('musicu.fcg')) return ok({ code: 0, playlist: { data: { FeedRsp: { List: rows(6, tid => ({ Playlist: { basic: { tid, creator: {}, cover: {}, desc: '' } } })) } } } })
    const id = Number(new URL(url).searchParams.get('disstid'))
    attempts.set(id, (attempts.get(id) ?? 0) + 1)
    if (attempts.get(id) < 3) return ok({ code: 1 })
    return ok({ code: 0, subcode: 0, cdlist: [{ desc: '', songlist: rows(70, n => txSong(id * 100 + n)) }] })
  })
  const songs = await sampleSongs('tx')
  assert.equal(songs.length, 40)
  assert.equal(attempts.size, 3)
  assert.deepEqual(batches, [songs.map(song => song.meta.id)])
  for (const { meta } of songs) assert.equal(meta.qualitys[0].sizeBytes, meta._qualitys.master.sizeBytes)
  attempts.clear()
  batches.length = 0
  const single = await sampleSongs('tx', undefined, 1)
  assert.equal(single.length, 1)
  assert.equal(attempts.size, 1)
  assert.deepEqual(batches, [[single[0].meta.id]])
  assert.deepEqual(await sampleSongs('tx', undefined, 0), [])
  assert.deepEqual(await sampleSongs('tx', undefined, 41), [])
})

test('KG 按歌单公开 ID 取有界页，保持各档不同 hash，补全不丢旧档大小', async() => {
  const { load, sampleSongs } = fixture((url, options) => {
    if (url.includes('getSpecial')) return ok({ status: 1, special_db: rows(3, specialid => ({ specialid })) })
    if (url.includes('special/info')) return ok({ data: { global_specialid: new URL(url).searchParams.get('specialid') } })
    if (url.includes('get_other_list_file')) return ok({ data: { info: rows(50, n => ({ hash: `${new URL(url).searchParams.get('global_collection_id')}${n}` })) } })
    if (url.includes('album_audio')) return ok({ error_code: 0, data: options.body.data.map(({ hash }) => [{ songname: hash, album_info: {}, audio_info: { hash, audio_id: hash, filesize: '1200', filesize_320: '0', filesize_flac: '0', filesize_high: '0' } }]) })
    return ok({ error_code: 0, data: options.body.resource.map(({ hash }) => ({ relate_goods: [{ quality: 'flac', hash: hash + '_sq', info: { filesize: '4500' } }] })) })
  })
  const sdk = load('kg/songList').default
  const tag = { id: 1, info: { total: 5 } }
  sdk.currentTagInfo = Object.freeze(tag)
  const songs = await sampleSongs('kg')
  assert.equal(sdk.currentTagInfo, tag)
  assert.equal(songs.length, 40)
  for (const { meta } of songs) {
    assert.equal(meta.qualitys[0].sizeBytes, 1200)
    assert.equal(meta.qualitys[1].sizeBytes, 4500)
    assert.equal(meta._qualitys.flac.hash, meta.hash + '_sq')
  }
})

test('MG 一单失败时有限补抽，歌曲不足不凑数、不读写前台缓存', async() => {
  let attempts = 0
  const { load, sampleSongs } = fixture(url => {
    if (url.includes('playlist-square')) return ok({ code: '000000', data: { contents: rows(20, resId => ({ resType: 2021, resId })) } })
    attempts++
    if (attempts === 1) return { promise: Promise.reject(new Error('offline')) }
    return ok({ code: '000000', data: { songList: rows(4, songId => ({ songId, copyrightId: 'c' + songId, songName: 'song', audioFormats: [{ formatType: 'PQ', androidSize: '8192' }] })) } })
  })
  const sdk = load('mg/songList').default
  sdk.cachedDetailInfo = Object.freeze({})
  const songs = await sampleSongs('mg')
  assert.equal(attempts, 6)
  assert.equal(songs.length, 4)
  assert.equal(songs[0].meta._qualitys['128k'].sizeBytes, 8192)
})

const wyFixture = quality => fixture((url, options) => {
  if (url.includes('/playlist/list')) return ok({ code: 200, playlists: rows(5, id => ({ id, creator: {} })) })
  if (url.includes('/playlist/detail')) {
    if (options.cookie !== 'MUSIC_U=') throw new Error('unexpected cookie')
    const ids = rows(100, n => Number(options.data.id) * 100 + n)
    return ok({ code: 200, playlist: { trackIds: ids.map(id => ({ id })), tracks: [] }, privileges: [] })
  }
  if (url.includes('/song/detail')) {
    const ids = JSON.parse(options.form.ids)
    return ok({ code: 200, songs: ids.map(wySong), privileges: ids.map(privilege) })
  }
  return quality(Number(new URL(url).searchParams.get('songId')))
})

test('WY 不使用前台 cookie，40 首入选后再两路补全', async() => {
  let active = 0
  let peak = 0
  const requested = []
  const { load, sampleSongs } = wyFixture(id => {
    requested.push(id)
    peak = Math.max(peak, ++active)
    return {
      promise: Promise.resolve().then(() => {
        active--
        return { statusCode: 200, body: { code: 200, data: { jm: { size: '32768' } } } }
      }),
    }
  })
  const sdk = load('wy/songList').default
  sdk.cookie = 'foreground'
  const songs = await sampleSongs('wy')
  assert.equal(sdk.cookie, 'foreground')
  assert.equal(songs.length, 40)
  assert.deepEqual(requested, songs.map(s => s.meta.songId))
  assert.equal(peak, 2)
  assert.equal(songs[0].meta._qualitys.master.sizeBytes, 32768)
  assert.equal(songs[0].meta.qualitys.at(-1).sizeBytes, 32768)
})

test('停止撤销在途请求，禁止后续子请求；已停止及不支持的平台不采集', async() => {
  const controller = new AbortController()
  let started = 0
  let cancelled = 0
  const { sampleSongs } = wyFixture(() => {
    if (++started === 2) queueMicrotask(() => controller.abort())
    return { promise: new Promise(() => {}), cancelHttp: () => cancelled++ }
  })
  assert.deepEqual(await sampleSongs('wy', controller.signal), [])
  assert.deepEqual(await sampleSongs('wy', controller.signal), [])
  assert.deepEqual(await sampleSongs('local'), [])
  assert.equal(started, 2)
  assert.equal(cancelled, 2)
})

test('KG 在歌单 ID 请求中停止时不再发起备用查询，迟到结果无效', async() => {
  const controller = new AbortController()
  let requests = 0
  let reply
  const { sampleSongs } = fixture(() => {
    if (++requests === 1) return ok({ status: 1, special_db: [{ specialid: 42 }] })
    queueMicrotask(() => controller.abort())
    return { promise: new Promise(resolve => { reply = resolve }) }
  })
  assert.deepEqual(await sampleSongs('kg', controller.signal), [])
  reply({ body: { data: { global_specialid: '42' } } })
  await Promise.resolve()
  assert.equal(requests, 2)
})

test('平台超时会撤销悬挂请求，不再翻页', async() => {
  let now = 0
  let attempts = 0
  let cancelled = 0
  const clock = { Date: { now: () => now }, setTimeout: fn => queueMicrotask(() => { now += 60000; fn() }), clearTimeout: () => {} }
  const { sampleSongs } = fixture(() => {
    attempts++
    return { promise: new Promise(() => {}), cancelHttp: () => cancelled++ }
  }, clock)
  assert.deepEqual(await sampleSongs('kw'), [])
  assert.equal(attempts, 1)
  assert.equal(cancelled, 1)
})
