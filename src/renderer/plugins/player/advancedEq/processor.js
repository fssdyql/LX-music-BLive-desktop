/* global AudioWorkletProcessor, registerProcessor, sampleRate */

// Polyphase windowed-sinc interpolation and low-pass filtering before decimation.
class Resampler {
  constructor(factor) {
    this.factor = factor
    const half = 16 * factor
    this.taps = new Float64Array(2 * half + 1)
    for (let i = -half; i <= half; i++) {
      const x = Math.PI * i / factor
      const phase = Math.PI * i / half
      const window = 0.42 + 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase)
      this.taps[i + half] = (x ? Math.sin(x) / x : 1) * window / factor
    }
    this.history = new Float64Array(64)
    this.output = new Float64Array(256)
    this.index = 0
    this.pos = 0
  }

  up(sample, phase) {
    if (!phase) {
      this.index = (this.index - 1) & 63
      this.history[this.index] = sample
    }
    let value = 0
    let i = this.index
    for (let k = phase; k < this.taps.length; k += this.factor) value += this.taps[k] * this.history[i++ & 63]
    return value * this.factor
  }

  down(sample, phase) {
    this.pos = (this.pos - 1) & 255
    this.output[this.pos] = sample
    if (phase != this.factor - 1) return 0
    let value = 0
    for (let k = 0; k < this.taps.length; k++) value += this.taps[k] * this.output[(this.pos + k) & 255]
    return value
  }
}

// Transposed direct form II, independent state for each section and channel.
class Cascade {
  constructor(filters, gain) {
    this.filters = new Float64Array(filters.flat())
    this.history = new Float64Array(2 * filters.length)
    this.gain = gain
  }

  run(x) {
    const c = this.filters
    const h = this.history
    for (let i = 0, j = 0; i < c.length; i += 5, j += 2) {
      const y = c[i] * x + h[j]
      h[j] = c[i + 1] * x - c[i + 3] * y + h[j + 1]
      h[j + 1] = c[i + 2] * x - c[i + 4] * y
      x = y
    }
    return x * this.gain
  }
}

const limit = x => Math.max(-1, Math.min(1, x))
const soft = x => Math.abs(x) < 0.75 ? x : Math.sign(x) * (0.75 + 0.25 * Math.tanh(4 * (Math.abs(x) - 0.75)))
const identity = x => x

class AdvancedEQ extends AudioWorkletProcessor {
  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (!data) {
        this.disposed = true
        this.port.close()
        return
      }
      this.slot = data.slot
      if (!data.banks) return // Keep both banks and their meters warm during A/B.
      this.factor = data.factor
      this.ms = data.ms
      this.match = data.match && data.banks.length == 2
      this.protect = data.protect == 'soft' ? soft : data.protect == 'limit' ? limit : identity
      this.mix = this.slot
      this.mixStep = 1 / (0.012 * sampleRate * this.factor)
      this.left = new Resampler(this.factor)
      this.right = new Resampler(this.factor)
      this.banks = data.banks.map(({ channels, gains }) => ({
        x: new Cascade(channels[0], gains[0]),
        y: new Cascade(channels[1], gains[1]),
        level: 0,
        energy: 0,
        scale: 1,
        target: 1,
      }))
    }
  }

  process(inputs, outputs) {
    if (this.disposed) return false
    const input = inputs[0]
    const left = outputs[0][0]
    const right = outputs[0][1]
    if (!input.length || !right) return true
    const l = input[0]
    const r = input[1] || l
    if (!this.banks) {
      left.set(l)
      right.set(r)
      return true
    }
    const banks = this.banks
    const factor = this.factor
    const frames = left.length * factor
    for (let i = 0; i < left.length; i++) {
      for (let phase = 0; phase < factor; phase++) {
        const a = factor == 1 ? l[i] : this.left.up(l[i], phase)
        const b = factor == 1 ? r[i] : this.right.up(r[i], phase)
        const x = this.ms ? (a + b) * 0.5 : a
        const y = this.ms ? (a - b) * 0.5 : b
        this.mix += Math.max(-this.mixStep, Math.min(this.mixStep, this.slot - this.mix))
        let u = 0
        let v = 0
        for (let j = 0; j < banks.length; j++) {
          const bank = banks[j]
          const p = bank.x.run(x)
          const q = bank.y.run(y)
          bank.energy += p * p + q * q
          bank.scale += (bank.target - bank.scale) / (0.02 * sampleRate * factor)
          const weight = (j ? this.mix : 1 - this.mix) * bank.scale
          u += weight * p
          v += weight * q
        }
        const outL = this.protect(this.ms ? u + v : u)
        const outR = this.protect(this.ms ? u - v : v)
        left[i] = factor == 1 ? outL : this.left.down(outL, phase)
        right[i] = factor == 1 ? outR : this.right.down(outR, phase)
      }
      // The decimation filter can overshoot the ceiling.
      if (this.protect != identity) {
        left[i] = limit(left[i])
        right[i] = limit(right[i])
      }
    }
    const alpha = 1 - Math.exp(-left.length / (0.4 * sampleRate))
    for (let j = 0; j < banks.length; j++) {
      const bank = banks[j]
      bank.level += alpha * (bank.energy / frames - bank.level)
      bank.energy = 0
    }
    if (this.match) {
      const ref = Math.min(banks[0].level, banks[1].level)
      if (ref > 1e-12) {
        banks[0].target = Math.sqrt(ref / banks[0].level)
        banks[1].target = Math.sqrt(ref / banks[1].level)
      }
    }
    return true
  }
}

registerProcessor('blive-advanced-eq', AdvancedEQ)
