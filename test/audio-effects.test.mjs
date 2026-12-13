// Node 22.18+ (native TypeScript stripping): node --test test/audio-effects.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { makeBank, targetCurve, validateProfile } from '../src/renderer/plugins/player/advancedEq/profile.js'
import { createTransitions } from '../src/renderer/plugins/player/transitions.ts'

const example = JSON.parse(readFileSync(new URL('../doc/advanced-eq.example.json', import.meta.url), 'utf8'))
const band = { type: 'peaking', frequency: 1000, q: 1, gain: 0 }
const flat = { version: 1, name: 'flat', inputGain: 0, outputGain: 0, bands: [band] }
const profile = change => ({ ...flat, bands: [{ ...band, ...change }] })
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`)

test('JSON v1 accepts five filters and endpoints, rejects invalid values without coercion', () => {
  validateProfile(example)
  validateProfile({ ...flat, inputGain: -24, outputGain: 24, bands: Array(40).fill(band) })
  validateProfile(profile({ frequency: 20, gain: -24, q: 0.1 }))
  validateProfile(profile({ frequency: 20000, gain: 24, q: 10 }))
  for (const invalid of [null, {}, { ...flat, version: '1' }, { ...flat, bands: [] }, { ...flat, extra: true },
    { ...flat, bands: Array(41).fill(band) }, { ...flat, inputGain: -24.1 }, { ...flat, outputGain: 25 },
    { ...flat, target: [[300, 2], [300, 3]] }, { ...flat, target: [[50, 3], [300, 25]] }]) {
    assert.throws(() => validateProfile(invalid))
  }
  for (const invalid of [{ type: 'bandpass' }, { type: 'highpass', gain: -1 }, { channel: 'mono' },
    { gain: '3' }, { gain: null }, { q: 0.09 }, { q: 10.1 }, { gain: 24.1 }, { frequency: 19 }, { frequency: 20001 }, { frequency: Infinity }]) {
    assert.throws(() => validateProfile(profile(invalid)), /第 1 段/)
  }
  assert.throws(() => validateProfile(profile({ frequency: 16000 }), 32000))
})

const rate = 48000
const code = readFileSync(new URL('../src/renderer/plugins/player/advancedEq/processor.js', import.meta.url), 'utf8')
let Processor
runInNewContext(code, {
  sampleRate: rate,
  AudioWorkletProcessor: class { port = {} },
  registerProcessor(name, processor) {
    assert.equal(name, 'blive-advanced-eq')
    Processor = processor
  },
})
const create = (banks, opts) => {
  const node = new Processor()
  node.port.onmessage({ data: { banks, factor: 1, slot: 0, protect: 'off', ...opts } })
  return node
}
// Compare the final steady-state RMS of a 1 kHz sine to its input.
const measure = (node, polarity = 1, hz = 1000) => {
  const l = new Float32Array(128)
  const r = new Float32Array(128)
  const out = [new Float32Array(128), new Float32Array(128)]
  let energy = 0
  let peak = 0
  for (let n = 0; n < 150; n++) {
    for (let i = 0; i < l.length; i++) {
      l[i] = 0.125 * Math.sin(2 * Math.PI * hz * (128 * n + i) / rate)
      r[i] = l[i] * polarity
    }
    node.process([[l, r]], [out])
    if (n < 75) continue
    for (const x of out[0]) {
      energy += x * x
      peak = Math.max(peak, Math.abs(x))
    }
  }
  return { peak, db: 10 * Math.log10(energy / (75 * 128 * 0.125 ** 2 / 2)) }
}

test('EQ response, target, M/S routing, compensation and 1x/2x/4x output', () => {
  const p = profile({ gain: 6, channel: 'side' })
  for (const factor of [1, 2, 4]) {
    const bank = makeBank(p, rate * factor, true)
    near(bank.peak, 6)
    const node = create([bank], { ms: true, factor })
    near(measure(node).db, 0, 0.01)
    near(measure(node, -1).db, 6, 0.01)
    bank.gains = bank.gains.map(v => v * 10 ** (-bank.peak / 20))
    near(measure(create([bank], { ms: true, factor }), -1).db, 0, 0.01)
  }
  const target = targetCurve(example, makeBank(example, rate, false))
  near(target[0], -8)
  near(target.at(-1), -6)
})

test('stopping the worklet releases the audio thread', () => {
  const node = create([makeBank(flat, rate, false)])
  let closed = false
  node.port.close = () => { closed = true }
  node.port.onmessage({ data: null })
  assert.ok(closed)
  assert.equal(node.process([[]], [[]]), false)
})

test('bypass, mute and solo are distinct and do not mutate the profile', () => {
  const p = profile({ gain: 9 })
  const render = mode => create([makeBank(p, rate, false, [mode])])
  near(measure(render('bypass')).db, 0)
  assert.ok(measure(render('mute')).db < -90)
  near(measure(render('solo')).db, 0)
  assert.ok(measure(render('solo'), 1, 100).db < -15)
  assert.equal(p.bands[0].gain, 9)
})

test('A/B match attenuates the louder bank, output protection caps peaks', () => {
  const banks = [flat, { ...flat, inputGain: 6, outputGain: 3 }].map(p => makeBank(p, rate, false))
  for (const match of [true, false]) {
    const node = create(banks, { match })
    near(measure(node).db, 0)
    node.port.onmessage({ data: { slot: 1 } })
    near(measure(node).db, match ? 0 : 9, 0.01)
  }
  const hot = [makeBank({ ...flat, outputGain: 24 }, rate, false)]
  assert.ok(measure(create(hot)).peak > 1)
  for (const protect of ['limit', 'soft']) assert.ok(measure(create(hot, { protect })).peak <= 1)
})

function playback(t) {
  let now = 0
  let tick
  let peak = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.method(globalThis, 'setInterval', fn => { tick = fn; return 1 })
  t.mock.method(globalThis, 'clearInterval', () => { tick = undefined })
  const audio = Object.assign(new EventTarget(), {
    src: 'old', volume: 0.8, currentTime: 50, duration: 100, readyState: 4, paused: false, playbackRate: 1,
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')) },
    play() { this.paused = false; this.dispatchEvent(new Event('playing')) },
    removeAttribute() { this.src = '' },
    load() {},
  })
  const source = {
    context: {
      state: 'running',
      createAnalyser: () => ({ getFloatTimeDomainData(data) { data.fill(peak) } }),
      createChannelSplitter: () => ({ connect() {}, disconnect() {} }),
    },
    connect() {}, disconnect() {},
  }
  const player = createTransitions(audio, () => source)
  audio.play()
  return { player, audio, step(ms, value = 0) { peak = value; now += ms; audio.currentTime += ms / 1000; tick?.() } }
}

test('pause, resume, interruption, track replacement and user volume', t => {
  const { player, audio, step } = playback(t)
  player.configure(300, false)
  player.pause()
  step(150)
  near(audio.volume, 0.4)
  player.play()
  step(300)
  assert.equal(audio.paused, false)
  near(audio.volume, 0.8)
  player.pause()
  step(300)
  assert.ok(audio.paused)
  player.play()
  step(300)
  player.change()
  player.load('discard')
  step(150)
  assert.equal(audio.src, 'old')
  player.change()
  player.load('latest')
  step(150)
  assert.equal(audio.src, 'latest')
  near(audio.volume, 0)
  audio.play()
  player.volume(0.5)
  step(300)
  near(audio.volume, 0.5)
  player.configure(0, false)
  player.pause()
  assert.ok(audio.paused)
})

test('pause during a track fade suppresses autoplay on the replacement; stop cancels queued changes', t => {
  const { player, audio, step } = playback(t)
  player.configure(100, false)
  player.change()
  player.load('next')
  player.pause()
  step(100)
  assert.equal(audio.src, 'next')
  assert.equal(audio.autoplay, false)
  player.play()
  step(100)
  near(audio.volume, 0.8)
  player.change()
  player.load('cancel')
  player.stop()
  step(300)
  assert.equal(audio.src, 'next')
})

test('skip only sustained, audible-volume tail silence, not mid-song, mute or buffering', t => {
  const { player, audio, step } = playback(t)
  player.configure(0, true)
  step(1000)
  step(1000)
  near(audio.currentTime, 52)
  let ended = 0
  player.onEnded(() => { ended++ })
  audio.currentTime = 93
  audio.muted = true
  step(1000)
  step(1000)
  audio.muted = false
  audio.readyState = 2
  step(800)
  step(800)
  audio.readyState = 4
  step(100)
  step(500, 0.01)
  step(300)
  step(400)
  assert.ok(audio.currentTime < 99 && !audio.paused)
  step(200)
  assert.ok(audio.paused)
  assert.equal(ended, 1)
  audio.ended = true
  audio.dispatchEvent(new Event('ended'))
  assert.equal(ended, 1)
})

test('quiet noise triggers a single end without seeking; louder audio, a seek or a disabled setting do not', t => {
  const { player, audio, step } = playback(t)
  let ends = 0
  player.onEnded(() => { ends++ })
  player.configure(0, true)
  audio.currentTime = 92
  step(40, 0.005)
  step(700, 0.005)
  step(40, 0.0005)
  step(350, 0.0005)
  audio.dispatchEvent(new Event('seeking'))
  step(350, 0.0005)
  assert.equal(ends, 0)
  player.configure(0, false)
  step(700)
  assert.equal(ends, 0)
  player.configure(0, true)
  step(40, 0.0005)
  step(550, 0.0005)
  assert.equal(ends, 1)
  assert.ok(audio.currentTime < 99)
})

test('tail detection continues across the start of a 1000 ms fade', t => {
  const { player, audio, step } = playback(t)
  let ends = 0
  player.onEnded(() => { ends++ })
  player.configure(1000, true)
  audio.currentTime = 98.55
  step(50, 0.0002)
  step(410, 0.0002)
  assert.equal(ends, 0)
  step(115, 0.0002)
  assert.equal(ends, 1)
  assert.ok(audio.paused && audio.currentTime < audio.duration)
})

test('interactive seek coalesces, waits for playable data and never restarts paused audio', t => {
  const { player, audio, step } = playback(t)
  player.configure(1000, false)
  player.seek(65, true)
  step(15)
  assert.ok(audio.volume < 0.8 && audio.volume > 0)
  player.seek(71, true)
  assert.equal(player.position(), 71)
  audio.seeking = true
  step(20)
  near(audio.currentTime, 71)
  near(audio.volume, 0)
  audio.dispatchEvent(new Event('waiting'))
  audio.seeking = false
  audio.dispatchEvent(new Event('seeked'))
  step(300)
  near(audio.volume, 0)
  audio.play()
  step(20)
  assert.ok(audio.volume < 0.8 && audio.volume > 0)
  step(25)
  near(audio.volume, 0.8)
  audio.pause()
  player.seek(12, true)
  assert.equal(audio.currentTime, 12)
  assert.equal(audio.paused, true)
})

test('changing tracks cancels a pending seek; disabled fades seek immediately', t => {
  const { player, audio, step } = playback(t)
  player.seek(11, true)
  assert.equal(audio.currentTime, 11)
  player.configure(300, false)
  player.seek(44, true)
  step(15)
  player.change()
  player.load('replacement')
  step(300)
  assert.equal(audio.src, 'replacement')
  assert.ok(player.position() < 12)
  audio.play()
  step(300)
  near(audio.volume, 0.8)
})
