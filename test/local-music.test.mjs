// Node 22.18+: node --test test/local-music.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 只在加载工作线程模块时解析项目别名，实际文件读取和标签解析不做模拟。
const src = new URL('../src/', import.meta.url)
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!context.parentURL?.startsWith(src.href)) return next(name, context)
    if (name == 'electron-log/node') return next('electron-log/node.js', context)
    if (name == './common' || name == './util') return next(`${name}.ts`, context)
    if (name == '@common/utils') name += '/index'
    if (name.startsWith('@common/') || name == '@renderer/utils/music') {
      const ext = name.endsWith('/kg') ? '.js' : '.ts'
      return next(new URL(name.slice(1) + ext, src).href, context)
    }
    return next(name, context)
  },
})
const { createLocalMusicInfos } = await import('../src/renderer/worker/main/list.ts')
hooks.deregister()

// 仅写入 FLAC 的 STREAMINFO 和 Vorbis 注释块，无需音频素材或外部工具。
const flac = tags => {
  const uint32 = value => {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32LE(value)
    return bytes
  }
  const text = value => Buffer.concat([uint32(Buffer.byteLength(value)), Buffer.from(value)])
  const comments = Buffer.concat([text('test'), uint32(tags.length), ...tags.map(text)])
  const stream = Buffer.alloc(34)
  stream.writeBigUInt64BE(44100n << 44n | 1n << 41n | 15n << 36n | 441000n, 10)
  const header = Buffer.alloc(4)
  header.writeUInt32BE(0x84000000 + comments.length)
  return Buffer.concat([Buffer.from('fLaC\0\0\0\x22'), stream, header, comments])
}

test('local import reads single credits and artist lists without confusing album credits', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lx-local-music-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cases = [
    [['ARTIST= 歌手甲 '], '歌手甲'],
    [['ARTIST=A feat. B'], 'A feat. B'],
    [['ARTIST= 甲 ', 'ARTIST= ', 'ARTIST=乙'], '甲、乙'],
    [['ARTIST=A & B', 'ARTISTS=A', 'ARTISTS=B'], 'A、B'],
    [['ARTIST=甲', 'ARTISTS= '], '甲'],
    [['ARTIST= '], ''],
    [[], ''],
  ]
  const paths = cases.map(([tags], i) => {
    const path = join(dir, `${i}.flac`)
    writeFileSync(path, flac(['TITLE= 曲名 ', 'ALBUM= 专辑 ', 'ALBUMARTIST=合辑', ...tags]))
    return path
  })
  const songs = await createLocalMusicInfos(paths)
  assert.deepEqual(songs.map(song => song.singer), cases.map(([, expected]) => expected))
  for (const [i, song] of songs.entries()) {
    assert.equal(song.id, paths[i])
    assert.equal(song.name, '曲名')
    assert.equal(song.meta.albumName, '专辑')
    assert.equal(song.interval, '00:10')
  }
})
