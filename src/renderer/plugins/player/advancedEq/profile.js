const types = ['peaking', 'lowshelf', 'highshelf', 'lowpass', 'highpass']

const fields = (obj, keys, label) => {
  if (!obj || typeof obj != 'object' || Array.isArray(obj)) throw new Error(`${label}必须是对象`)
  for (const key of Object.keys(obj)) {
    if (!keys.includes(key)) throw new Error(`${label}存在未知字段 ${key}`)
  }
}

const range = (value, min, max, label) => {
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${label} 必须是 ${min} ~ ${max} 的数字`)
}

export const validateProfile = (profile, sampleRate = 48000) => {
  fields(profile, ['version', 'name', 'inputGain', 'outputGain', 'bands', 'target'], '配置')
  if (profile.version !== 1) throw new Error('version 必须为数字 1')
  if (typeof profile.name != 'string' || !profile.name.trim() || profile.name.length > 64) throw new Error('name 必须为 1 ~ 64 个字符的非空名称')
  range(profile.inputGain, -24, 24, 'inputGain (dB)')
  range(profile.outputGain, -24, 24, 'outputGain (dB)')
  if (!Array.isArray(profile.bands) || !profile.bands.length || profile.bands.length > 40) throw new Error('bands 必须包含 1 ~ 40 个频段')
  const maxHz = Math.min(20000, sampleRate / 2 - 1)
  for (const [i, band] of profile.bands.entries()) {
    const label = `第 ${i + 1} 段：`
    fields(band, ['type', 'frequency', 'q', 'gain', 'channel'], label)
    if (!types.includes(band.type)) throw new Error(`${label}type 仅支持 ${types.join(' / ')}`)
    range(band.frequency, 20, maxHz, label + 'frequency (Hz)')
    range(band.q, 0.1, 10, label + 'q')
    range(band.gain, -24, 24, label + 'gain (dB)')
    if (band.type.endsWith('pass') && band.gain !== 0) throw new Error(`${label}低通和高通的 gain 必须为 0`)
    if (band.channel !== undefined && !['both', 'mid', 'side'].includes(band.channel)) throw new Error(label + 'channel 仅支持 both / mid / side')
  }
  if (profile.target !== undefined) {
    if (!Array.isArray(profile.target) || profile.target.length < 2 || profile.target.length > 256) throw new Error('target 必须包含 2 ~ 256 个 [Hz, dB] 点')
    let last = 0
    for (const point of profile.target) {
      if (!Array.isArray(point) || point.length !== 2) throw new Error('target 的每个点必须为 [Hz, dB]')
      range(point[0], 20, 20000, 'target 频率 (Hz)')
      range(point[1], -24, 24, 'target 增益 (dB)')
      if (point[0] <= last) throw new Error('target 频率必须严格递增')
      last = point[0]
    }
  }
  return profile
}

// RBJ biquads, normalized to a0 = 1. Plot and processor share these coefficients.
const coefficients = ({ frequency, type, gain, q }, rate, mode) => {
  const w = 2 * Math.PI * frequency / rate
  const c = Math.cos(w)
  const alpha = Math.sin(w) / (2 * q)
  const a = 10 ** (gain / 40)
  const p = a + 1
  const m = a - 1
  const b = 2 * Math.sqrt(a) * alpha
  const norm = (b0, b1, b2, a0, a1, a2) => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
  if (mode == 'solo') return norm(alpha, 0, -alpha, 1 + alpha, -2 * c, 1 - alpha)
  if (mode == 'mute') return norm(1, -2 * c, 1, 1 + alpha, -2 * c, 1 - alpha)
  switch (type) {
    case 'peaking': return norm(1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a)
    case 'lowpass': return norm((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha)
    case 'highpass': return norm((1 + c) / 2, -1 - c, (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha)
    case 'lowshelf': return norm(a * (p - m * c + b), 2 * a * (m - p * c), a * (p - m * c - b), p + m * c + b, -2 * (m + p * c), p + m * c - b)
    case 'highshelf': return norm(a * (p + m * c + b), -2 * a * (m + p * c), a * (p + m * c - b), p - m * c + b, 2 * (m - p * c), p - m * c - b)
    default: throw new Error('未知滤波器')
  }
}

const responseDb = (filters, w) => {
  const c = Math.cos(w)
  const s = Math.sin(w)
  const power = (a, b, d) => Math.max(1e-30, ((a + d) * c + b) ** 2 + ((a - d) * s) ** 2)
  let db = 0
  for (const [b0, b1, b2, a1, a2] of filters) db += 10 * Math.log10(power(b0, b1, b2) / power(1, a1, a2))
  return db
}

export const makeBank = (profile, rate, ms, modes = []) => {
  const solo = modes.indexOf('solo')
  const channels = ['mid', 'side'].map(channel => {
    const filters = []
    for (const [i, band] of profile.bands.entries()) {
      if (modes[i] == 'bypass' || (solo >= 0 && solo != i)) continue
      if (ms && band.channel && band.channel != 'both' && band.channel != channel) continue
      filters.push(coefficients(band, rate, modes[i]))
    }
    return filters
  })
  const trim = profile.inputGain + profile.outputGain
  const response = hz => channels.map(filters => solo >= 0 && !filters.length ? -120 : trim + responseDb(filters, 2 * Math.PI * hz / rate))
  const curve = Array.from({ length: 361 }, (_, i) => response(20 * 1000 ** (i / 360)))
  const peak = Math.max(0, ...curve.flat(), ...profile.bands.flatMap(b => response(b.frequency)))
  const gains = channels.map(filters => solo >= 0 && !filters.length ? 0 : 10 ** (trim / 20))
  return { channels, gains, curve, peak }
}

export const targetCurve = (profile, bank) => {
  const points = profile.target
  if (!points) return bank.curve.map(([a, b]) => Math.max(a, b))
  return bank.curve.map((_, i) => {
    const hz = 20 * 1000 ** (i / (bank.curve.length - 1))
    const j = points.findIndex(([freq]) => freq >= hz)
    if (j < 0) return points[points.length - 1][1]
    if (!j) return points[0][1]
    const [f0, y0] = points[j - 1]
    const [f1, y1] = points[j]
    return y0 + (y1 - y0) * Math.log(hz / f0) / Math.log(f1 / f0)
  })
}
