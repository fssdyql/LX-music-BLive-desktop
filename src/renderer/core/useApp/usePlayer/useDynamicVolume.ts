// 实时音量：按系统（或麦克风）音量动态调整播放音量
//
// 正比模式：系统音量越大，音乐音量越大。按「统计窗口」内的平均音量计算，
//   计算前剔除持续不足 5 秒的突发音量，结果再做平滑（限制单次最大变化幅度），
//   最后整体降低一个「降低程度」。目的是在游戏等场景下既听得清音乐、又不盖住其他声音。
// 反比模式：系统音量越大，音乐音量越小；可限定只统计人声频段、只在超过阈值时生效。
import { watch, onBeforeUnmount } from '@common/utils/vueTools'
import { setVolume as setAudioVolume } from '@renderer/plugins/player'
import { volume as storeVolume, isMute } from '@renderer/store/player/volume'
import { appSetting } from '@renderer/store/setting'
import { sendBliveVolumeAction, onBliveVolumeSample } from '@renderer/utils/ipc'
import { addLog } from '@renderer/store/blive/state'

// 音量调整周期（毫秒）
const SAMPLE_INTERVAL = 100
// 突发判定：持续时长不足该值时视为突发，计算平均音量时剔除
const SPIKE_MIN_DURATION = 5000
// 统计窗口上限（避免用户设置过长的窗口时占用过多内存）
const MAX_WINDOW_SAMPLES = 600

interface Sample { time: number, value: number }

// 采样缓冲（各自独立，便于按来源分别统计）
let speakerSamples: Sample[] = []
let microphoneSamples: Sample[] = []

// 平滑后的当前输出音量；null 表示尚未初始化（首个周期直接跳到目标值）
let smoothedVolume: number | null = null

const clearSamples = () => {
  speakerSamples = []
  microphoneSamples = []
  smoothedVolume = null
}

// 剔除突发音量：连续高音量片段若持续不足 SPIKE_MIN_DURATION，则整段忽略，
// 用该段之前的值替代，避免瞬间的提示音、音效把音乐音量带偏。
export const removeSpikes = (samples: Sample[]): Sample[] => {
  if (samples.length < 2) return samples
  const result: Sample[] = []
  let index = 0
  while (index < samples.length) {
    const current = samples[index]
    // 找到与当前值「明显不同」的连续片段起点
    let end = index + 1
    while (end < samples.length && Math.abs(samples[end].value - current.value) < 0.15) end++
    const duration = samples[end - 1].time - current.time
    if (duration >= SPIKE_MIN_DURATION) {
      // 持续够长，保留
      for (let i = index; i < end; i++) result.push(samples[i])
    } else {
      // 突发：用前一段的最后一个值替代，保持时间轴连续
      const fallback = result.length ? result[result.length - 1].value : current.value
      for (let i = index; i < end; i++) result.push({ time: samples[i].time, value: fallback })
    }
    index = end
  }
  return result
}

// 平均音量（按时间加权，采样间隔基本均匀，直接取算术平均即可）
const average = (samples: Sample[]): number => {
  if (!samples.length) return 0
  let total = 0
  for (const sample of samples) total += sample.value
  return total / samples.length
}

// 人声频段近似：麦克风/系统音量本身是标量，无法做频谱分析，
// 这里用一个带通近似的加权——人声集中在 300Hz~3.4kHz，对应音量计的中间量程，
// 通过压缩两端来近似「只统计人声」，忽略极低（背景低频）与极高（尖锐噪声）部分。
const voiceWeight = (value: number): number => {
  if (value <= 0.05) return 0
  if (value >= 0.95) return 1
  // 中间量程放大、两端收敛的平滑曲线
  return Math.min(1, Math.max(0, (value - 0.05) / 0.9))
}

// 根据设置计算目标播放音量（0-1）
const computeTarget = (): number => {
  if (appSetting['volume.mode'] == 'inverse') {
    const source = appSetting['volume.inverse.source']
    let level: number
    if (source == 'microphone') level = average(microphoneSamples)
    else if (source == 'speaker') level = average(speakerSamples)
    else level = Math.max(average(speakerSamples), average(microphoneSamples))

    if (appSetting['volume.inverse.voiceOnly']) level = voiceWeight(level)

    // 仅在达到阈值时生效：低于阈值时用基础音量
    if (appSetting['volume.inverse.thresholdEnable'] && level < appSetting['volume.inverse.threshold']) {
      return appSetting['volume.inverse.base']
    }
    // 音量越大，播放越小
    const base = appSetting['volume.inverse.base']
    const range = appSetting['volume.inverse.range']
    const target = base - level * range
    return Math.min(1, Math.max(0, target))
  }

  // 正比模式
  const windowMs = Math.max(1, appSetting['volume.direct.window']) * 1000
  const samples = removeSpikes(speakerSamples)
  let level = average(samples.length ? samples : speakerSamples)
  if (samples.length && windowMs > 0) level = Math.min(1, level)

  const min = appSetting['volume.direct.min']
  const max = appSetting['volume.direct.max']
  const reduction = appSetting['volume.direct.reduction']
  // 系统音量 0 → min，1 → max
  const target = min + level * Math.max(0, max - min) - reduction
  return Math.min(1, Math.max(0, target))
}

// 平滑：单次调整不超过 smoothness 指定的幅度
const smooth = (target: number): number => {
  const step = Math.max(0.01, appSetting['volume.direct.smoothness'])
  if (smoothedVolume == null) {
    smoothedVolume = target
    return target
  }
  const diff = target - smoothedVolume
  if (Math.abs(diff) <= step) smoothedVolume = target
  else smoothedVolume += Math.sign(diff) * step
  return smoothedVolume
}

let started = false
let applyTimer: ReturnType<typeof setInterval> | null = null
let removeSampleListener: (() => void) | null = null

const applyVolume = () => {
  if (isMute.value) return
  // 两个采样缓冲都按同一统计窗口裁剪，避免长时间运行后占用过多内存
  const windowMs = Math.max(1, appSetting['volume.direct.window']) * 1000
  const minTime = Date.now() - windowMs
  let start = 0
  while (start < speakerSamples.length && speakerSamples[start].time < minTime) start++
  if (start > 0) speakerSamples = speakerSamples.slice(start)
  while (microphoneSamples.length && microphoneSamples[0].time < minTime) microphoneSamples.shift()

  const target = computeTarget()
  const finalVolume = appSetting['volume.mode'] == 'inverse' ? target : smooth(target)
  // 直接作用于音频元素，不改动用户设置的音量，关闭功能后立即还原
  setAudioVolume(finalVolume)
}

const onSample = ({ params }: { params: { speaker: number, microphone: number, time: number } }) => {
  const time = params.time || Date.now()
  speakerSamples.push({ time, value: params.speaker })
  microphoneSamples.push({ time, value: params.microphone })
  const cap = MAX_WINDOW_SAMPLES * 2
  if (speakerSamples.length > cap) speakerSamples = speakerSamples.slice(speakerSamples.length - cap)
  if (microphoneSamples.length > cap) microphoneSamples = microphoneSamples.slice(microphoneSamples.length - cap)
}

const restoreVolume = () => {
  setAudioVolume(storeVolume.value)
}

export const startDynamicVolume = async() => {
  if (started) return
  started = true
  clearSamples()
  removeSampleListener = onBliveVolumeSample(onSample)
  const result = await sendBliveVolumeAction<{ success: boolean, msg?: string }>({ action: 'start' }).catch(err => ({ success: false, msg: err.message as string }))
  if (!result.success) {
    addLog(`[实时音量] 启动失败: ${result.msg ?? '未知错误'}`)
    stopDynamicVolume()
    return
  }
  applyTimer = setInterval(applyVolume, SAMPLE_INTERVAL)
  addLog('[实时音量] 已启用')
}

export const stopDynamicVolume = () => {
  if (!started) return
  started = false
  if (applyTimer) clearInterval(applyTimer)
  applyTimer = null
  removeSampleListener?.()
  removeSampleListener = null
  void sendBliveVolumeAction({ action: 'stop' }).catch(() => {})
  restoreVolume()
  clearSamples()
  addLog('[实时音量] 已关闭')
}

let initialized = false
export default () => {
  if (initialized) return
  initialized = true

  const sync = () => {
    if (appSetting['volume.enable']) void startDynamicVolume()
    else stopDynamicVolume()
  }
  sync()
  watch(() => appSetting['volume.enable'], sync)
  // 关闭动态音量时若用户改了音量，立即恢复为设置值
  watch(storeVolume, value => {
    if (!appSetting['volume.enable']) setAudioVolume(value)
  })

  onBeforeUnmount(() => {
    stopDynamicVolume()
  })
}
