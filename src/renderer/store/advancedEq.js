import { computed, reactive, watch } from '@common/utils/vueTools'
import { dialog } from '@renderer/plugins/Dialog'
import { getAudioContext, routeEQ, selectEqSlot } from '@renderer/plugins/player'
import { makeBank, targetCurve, validateProfile } from '@renderer/plugins/player/advancedEq/profile'
import { appSetting, updateSetting } from './setting'

const libraryKey = 'player.soundEffect.advancedProfiles'
const defaults = { factor: 1, protect: 'soft', auto: true, ms: false, match: true }
export const eq = reactive({ profiles: [], slots: ['', ''], slot: 0, modes: [[], []], ...defaults })
export const enabled = computed(() => appSetting['player.soundEffect.advancedEQ'])
export const selected = computed(() => eq.slots.map(name => eq.profiles.find(p => p.name == name)))
export const current = computed(() => selected.value[eq.slot])

const persist = () => {
  const { profiles, slots, slot, factor, protect, auto, ms, match } = eq
  return JSON.stringify({ profiles, slots, slot, factor, protect, auto, ms, match })
}

const restore = text => {
  const data = text ? JSON.parse(text) : { profiles: [], slots: [] }
  if (!Array.isArray(data.profiles) || !Array.isArray(data.slots)) throw new Error('配置库格式不正确')
  const names = new Set()
  for (const p of data.profiles) {
    validateProfile(p)
    if (names.has(p.name)) throw new Error(`配置名称重复：${p.name}`)
    names.add(p.name)
  }
  const a = names.has(data.slots[0]) ? data.slots[0] : data.profiles[0]?.name || ''
  const b = names.has(data.slots[1]) ? data.slots[1] : ''
  Object.assign(eq, defaults, { profiles: data.profiles, slots: [a, b], slot: b && data.slot === 1 ? 1 : 0, modes: [[], []] })
  if ([1, 2, 4].includes(data.factor)) eq.factor = data.factor
  if (['off', 'soft', 'limit'].includes(data.protect)) eq.protect = data.protect
  for (const key of ['auto', 'ms', 'match']) if (typeof data[key] == 'boolean') eq[key] = data[key]
}

export const assignSlot = (index, name) => {
  eq.slots[index] = name
  eq.modes[index] = []
  if (!name) eq.slot = 0
}

export const removeProfile = name => {
  eq.profiles = eq.profiles.filter(p => p.name != name)
  if (eq.slots[1] == name) assignSlot(1, '')
  if (eq.slots[0] == name) assignSlot(0, eq.profiles.find(p => p.name != eq.slots[1])?.name || eq.slots[1])
  if (eq.slots[0] == eq.slots[1]) assignSlot(1, '')
}

export const importProfile = async file => {
  if (!/\.json$/i.test(file.name)) throw new Error('仅接受 .json 文件')
  if (file.size > 256 * 1024) throw new Error('单个 JSON 文件不能超过 256 KiB')
  const text = await file.text()
  const profile = validateProfile(JSON.parse(text.charCodeAt(0) == 0xFEFF ? text.slice(1) : text), getAudioContext().sampleRate)
  if (eq.profiles.some(item => item.name == profile.name)) throw new Error(`配置「${profile.name}」已存在，请使用不同名称`)
  eq.profiles.push(profile)
  if (!eq.slots[0]) assignSlot(0, profile.name)
  else if (!eq.slots[1]) assignSlot(1, profile.name)
  else assignSlot(eq.slot, profile.name)
}

export const toggleMode = (index, mode) => {
  const modes = eq.modes[eq.slot]
  const next = modes[index] == mode ? '' : mode
  if (next == 'solo' && modes.includes('solo')) modes[modes.indexOf('solo')] = ''
  modes[index] = next
}

const banks = computed(() => {
  if (!enabled.value) return []
  const rate = getAudioContext().sampleRate
  return selected.value.filter(Boolean).map((profile, i) => {
    const bank = makeBank(profile, rate * eq.factor, eq.ms, eq.modes[i])
    const trim = eq.auto ? bank.peak : 0
    const gains = bank.gains.map(gain => gain * 10 ** (-trim / 20))
    return { ...bank, gains, trim }
  })
})

export const graph = computed(() => {
  if (!enabled.value || !current.value) return null
  const bank = banks.value[eq.slot]
  const original = makeBank(current.value, getAudioContext().sampleRate * eq.factor, eq.ms)
  return { ...bank, target: targetCurve(current.value, original) }
})

const handleError = message => {
  updateSetting({ 'player.soundEffect.advancedEQ': false })
  dialog(message)
}

export const initAdvancedEQ = () => {
  try {
    restore(appSetting[libraryKey])
  } catch (err) {
    handleError(err.message)
  }
  watch(persist, text => {
    if (text != appSetting[libraryKey]) updateSetting({ [libraryKey]: text })
  })
  watch([enabled, banks, () => eq.match, () => eq.protect], () => {
    if (enabled.value) {
      try {
        for (const p of selected.value) if (p) validateProfile(p, getAudioContext().sampleRate)
      } catch (err) {
        handleError(err.message)
        return
      }
    }
    const config = enabled.value ? {
      banks: banks.value.map(({ channels, gains }) => ({ channels, gains })),
      slot: eq.slot,
      ms: eq.ms,
      factor: eq.factor,
      match: eq.match,
      protect: eq.protect,
    } : null
    routeEQ(config, handleError).catch(err => handleError(err.message))
  }, { immediate: true })
  watch(() => eq.slot, selectEqSlot)
}
