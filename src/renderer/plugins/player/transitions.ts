type GetSource = () => MediaElementAudioSourceNode

// Read each channel separately: downmixing can cancel out-of-phase stereo.
const createMeter = (source: MediaElementAudioSourceNode) => {
  const splitter = source.context.createChannelSplitter(2)
  const meters = [0, 1].map(channel => {
    const meter = source.context.createAnalyser()
    meter.fftSize = 4096
    splitter.connect(meter, channel)
    return meter
  })
  source.connect(splitter)
  const data = new Float32Array(4096)
  return {
    silent: (volume: number) => {
      if (source.context.state != 'running') return false
      // Allow a low noise floor (-54 dBFS RMS), but keep transients above -40 dBFS.
      const energyLimit = data.length * (volume * 0.002) ** 2
      for (const meter of meters) {
        meter.getFloatTimeDomainData(data)
        let energy = 0
        for (const sample of data) {
          if (Math.abs(sample) > volume * 0.01) return false
          energy += sample * sample
        }
        if (energy > energyLimit) return false
      }
      return true
    },
    close: () => {
      source.disconnect(splitter)
      splitter.disconnect()
    },
  }
}

type Action = 'pause' | 'change' | 'seek' | 'resume' | 'tail'
interface Ramp {
  action: Action
  start: number
  ms: number
  from: number
  to: number
  output?: GainNode
}

const smooth = (t: number) => t * t * (3 - 2 * t)
const valueAt = (r: Ramp, t: number) => r.from + (r.to - r.from) * smooth(Math.min(1, Math.max(0, t)))

export const createTransitions = (audio: HTMLAudioElement, getSource: GetSource, getOutput: () => GainNode | undefined = () => undefined) => {
  let meter: ReturnType<typeof createMeter> | undefined
  let duration = 0
  let baseVolume = audio.volume
  let level = 1
  let ramp: Ramp | null = null
  let silentSince = -1
  let timer: ReturnType<typeof setInterval> | undefined
  let pending = ''
  let seekTarget: number | null = null
  let seekIn = false
  let pauseAfterChange = false
  let playing = false
  let ended = false
  const listeners = new Set<() => void>()

  const setLevel = (value: number) => {
    const output = getOutput()
    level = value
    if (output) {
      const now = output.context.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(level, now)
    }
    audio.volume = output ? baseVolume : baseVolume * level
  }
  const clearTimer = () => {
    clearInterval(timer)
    timer = undefined
  }
  const cancelRamp = () => {
    silentSince = -1
    if (ramp) setLevel(valueAt(ramp, (performance.now() - ramp.start) / ramp.ms))
    ramp = null
    clearTimer()
  }
  const schedule = () => {
    clearTimer()
    if (ramp != null || (playing && (duration > 0 || meter != null))) {
      const interval = ramp != null && !ramp.output ? 5 : 10
      timer = setInterval(tick, ramp != null || duration > 0 ? interval : 40)
    }
  }
  const load = (src: string) => {
    if (ramp?.action == 'change') {
      pending = src
      return
    }
    cancelRamp()
    playing = ended = seekIn = false
    seekTarget = null
    setLevel(duration ? 0 : 1)
    audio.autoplay = !pauseAfterChange
    audio.src = src
  }
  const endTrack = () => {
    if (ended || ramp?.action == 'change' || ramp?.action == 'pause') return
    ended = true
    playing = false
    cancelRamp()
    // A VBR or streaming source may clamp a seek to the last decodable frame.
    // Notify the normal ended subscribers once instead of seeking to duration.
    if (!audio.paused) audio.pause()
    for (const notify of listeners) notify()
  }
  const finish = (action: Action) => {
    clearTimer()
    ramp = null
    if (action == 'change') {
      playing = false
      if (pending) load(pending)
      else {
        audio.removeAttribute('src')
        audio.load()
      }
      pending = ''
    } else if (action == 'pause') {
      playing = false
      audio.pause()
    } else if (action == 'seek') {
      const target = seekTarget
      seekTarget = null
      if (target != null) audio.currentTime = target
      if (!audio.seeking) resume()
    } else if (action == 'resume') schedule()
  }
  const fade = (action: Action, ms: number) => {
    if (ramp?.action == action) return
    if (ramp) cancelRamp()
    const to = action == 'resume' ? 1 : 0
    if (ms <= 0 || level == to || audio.paused || audio.ended || !playing) {
      if (ms > 0) setLevel(to)
      finish(action)
      return
    }
    const output = getOutput()
    ramp = { action, start: performance.now(), ms, from: level, to, output }
    // Schedule on the audio clock when Web Audio is active. Do not force a
    // custom output device through Web Audio just to enable fades.
    if (output) {
      setLevel(level)
      const now = output.context.currentTime
      for (let step = 1; step <= 32; step++) {
        const t = step / 32
        output.gain.linearRampToValueAtTime(valueAt(ramp, t), now + t * ms / 1000)
      }
    }
    schedule()
  }
  const tick = () => {
    if (ramp) {
      const progress = (performance.now() - ramp.start) / ramp.ms
      if (progress < 1) {
        if (!ramp.output) setLevel(valueAt(ramp, progress))
        // The meter is upstream of the fade. Keep listening through a natural ending.
        if (ramp.action != 'tail') return
      } else {
        setLevel(ramp.to)
        finish(ramp.action)
        return
      }
    }
    const time = audio.currentTime
    const remaining = audio.duration - time
    if (!playing || audio.paused || audio.seeking || audio.readyState < 3 || !Number.isFinite(remaining) || remaining <= 0) {
      silentSince = -1
      return
    }
    if (meter && !audio.muted && audio.volume >= 0.001 && remaining <= Math.min(8, audio.duration * 0.15) && meter.silent(audio.volume)) {
      if (silentSince < 0 || time < silentSince) silentSince = time
      else if (time - silentSince >= 0.5 * audio.playbackRate) {
        endTrack()
        return
      }
    } else silentSince = -1
    const remainingMs = remaining * 1000 / audio.playbackRate
    if (!ramp && duration && remainingMs <= duration) fade('tail', remainingMs)
  }
  const resume = () => {
    if (ramp?.action == 'change' || ramp?.action == 'seek' || audio.seeking || audio.paused || ended) return
    const ms = seekIn ? Math.min(45, duration) : duration
    seekIn = false
    if (level < 1 || ramp?.action == 'pause') fade('resume', ms)
    else if (!ramp) schedule()
  }
  const seek = (time: number, interactive = false) => {
    if (!Number.isFinite(time) || ramp?.action == 'change') return
    silentSince = -1
    ended = false
    if (interactive && duration && !audio.paused && ramp?.action != 'pause' && (playing || seekIn)) {
      seekTarget = time
      seekIn = true
      // Drag/lyric/shortcut seeks share one short outgoing ramp. Keep only the latest target.
      fade('seek', Math.min(35, duration / 2))
    } else {
      if (ramp?.action == 'tail') {
        cancelRamp()
        setLevel(1)
        schedule()
      }
      audio.currentTime = time
    }
  }
  audio.addEventListener('playing', () => {
    if (ended || audio.paused) return
    playing = true
    if (ramp?.action != 'pause') resume()
  })
  audio.addEventListener('seeking', () => { silentSince = -1 })
  audio.addEventListener('ratechange', () => { silentSince = -1 })
  audio.addEventListener('seeked', () => {
    if (seekIn && playing && audio.readyState >= 3 && ramp?.action != 'pause') resume()
  })
  audio.addEventListener('ended', () => { if (audio.ended) endTrack() })
  const suspend = () => {
    playing = false
    if (ramp?.action == 'change' || ramp?.action == 'pause' || ramp?.action == 'seek') return
    cancelRamp()
  }
  for (const event of ['pause', 'waiting', 'error', 'emptied']) audio.addEventListener(event, suspend)
  return {
    configure: (ms: number, skip: boolean) => {
      silentSince = -1
      duration = ms && Number.isFinite(ms) ? Math.max(50, Math.min(1000, ms)) : 0
      if (skip) {
        const source = getSource()
        meter ??= createMeter(source)
        const context = source.context
        if (!audio.paused && context.state == 'suspended' && context instanceof AudioContext) {
          void context.resume().catch((error) => { console.error('Resume audio context failed:', error) })
        }
      } else {
        meter?.close()
        meter = undefined
      }
      if (!duration) {
        const action = ramp?.action
        cancelRamp()
        setLevel(1)
        if (action) finish(action)
      }
      schedule()
    },
    onEnded: (callback: () => void) => {
      listeners.add(callback)
      return () => { listeners.delete(callback) }
    },
    load,
    seek,
    position: () => seekTarget ?? audio.currentTime,
    change: () => {
      pending = ''
      seekTarget = null
      pauseAfterChange = seekIn = false
      fade('change', duration)
    },
    changing: () => ramp?.action == 'change',
    pausing: () => ramp?.action == 'pause' || pauseAfterChange,
    play: () => {
      ended = pauseAfterChange = false
      audio.autoplay = true
      if (ramp?.action == 'change') return
      if (ramp?.action == 'pause') resume()
      if (audio.paused && duration) setLevel(0)
      void audio.play()
    },
    pause: () => {
      if (ramp?.action == 'change') pauseAfterChange = true
      else {
        seekTarget = null
        seekIn = false
        fade('pause', duration)
      }
    },
    stop: () => {
      cancelRamp()
      pending = ''
      seekTarget = null
      playing = pauseAfterChange = seekIn = false
      setLevel(1)
    },
    volume: (value: number) => {
      baseVolume = value
      audio.volume = getOutput() ? baseVolume : baseVolume * level
    },
  }
}
