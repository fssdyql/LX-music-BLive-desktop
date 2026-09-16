<template lang="pug">
dt#volume {{ $t('setting__volume') }}
dd
  .gap-top
    base-checkbox(id="setting_volume_enable" :model-value="appSetting['volume.enable']" :label="$t('setting__volume_enable')" @update:model-value="updateSetting({'volume.enable': $event})")
  .gap-top.p.small(:class="$style.tipText") {{ $t('setting__volume_enable_tip') }}
dd(v-if="appSetting['volume.enable']")
  h3#volume_mode {{ $t('setting__volume_mode') }}
  div
    .gap-top(:class="$style.row")
      base-selection(:class="$style.select" :model-value="appSetting['volume.mode']" :list="modeList" item-key="id" item-name="name" @update:model-value="updateSetting({'volume.mode': $event})")

//- 🌟 正比模式：系统音量越大，音乐越大
dd(v-if="appSetting['volume.enable'] && appSetting['volume.mode'] == 'direct'")
  h3#volume_direct {{ $t('setting__volume_mode_direct') }}
  div
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_direct_min') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.direct.min')" @update:model-value="setPercent('volume.direct.min', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_direct_max') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.direct.max')" @update:model-value="setPercent('volume.direct.max', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_direct_smoothness') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.direct.smoothness')" @update:model-value="setPercent('volume.direct.smoothness', $event)")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__volume_direct_smoothness_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_direct_window') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['volume.direct.window']" @update:model-value="setWindow($event)")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__volume_direct_window_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_direct_reduction') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.direct.reduction')" @update:model-value="setPercent('volume.direct.reduction', $event)")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__volume_direct_reduction_tip') }}

//- 🌟 反比模式：系统音量越大，音乐越小（上方正比配置自动失效并隐藏）
dd(v-if="appSetting['volume.enable'] && appSetting['volume.mode'] == 'inverse'")
  h3#volume_inverse {{ $t('setting__volume_mode_inverse') }}
  div
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_inverse_base') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.inverse.base')" @update:model-value="setPercent('volume.inverse.base', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_inverse_range') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.inverse.range')" @update:model-value="setPercent('volume.inverse.range', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_inverse_source') }}
      base-selection(:class="$style.select" :model-value="appSetting['volume.inverse.source']" :list="sourceList" item-key="id" item-name="name" @update:model-value="updateSetting({'volume.inverse.source': $event})")
    .gap-top
      base-checkbox(id="setting_volume_voiceOnly" :model-value="appSetting['volume.inverse.voiceOnly']" :label="$t('setting__volume_inverse_voice_only')" @update:model-value="updateSetting({'volume.inverse.voiceOnly': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__volume_inverse_voice_only_tip') }}
    .gap-top
      base-checkbox(id="setting_volume_thresholdEnable" :model-value="appSetting['volume.inverse.thresholdEnable']" :label="$t('setting__volume_inverse_threshold_enable')" @update:model-value="updateSetting({'volume.inverse.thresholdEnable': $event})")
    .gap-top(v-if="appSetting['volume.inverse.thresholdEnable']" :class="$style.row")
      span(:class="$style.label") {{ $t('setting__volume_inverse_threshold') }}
      base-input(:class="$style.inputNum" type="number" :model-value="percent('volume.inverse.threshold')" @update:model-value="setPercent('volume.inverse.threshold', $event)")

//- 🌟 实时采样展示（便于确认音量是否被正确读取）
dd(v-if="appSetting['volume.enable']")
  h3#volume_meter {{ $t('setting__volume_sample') }}
  div
    .gap-top(:class="$style.meterRow")
      span(:class="$style.meterLabel") {{ $t('setting__volume_sample_speaker') }}
      .meter
        .meterFill(:style="{ width: `${Math.round(sample.speaker * 100)}%` }")
      span(:class="$style.meterValue") {{ Math.round(sample.speaker * 100) }}%
    .gap-top(:class="$style.meterRow")
      span(:class="$style.meterLabel") {{ $t('setting__volume_sample_microphone') }}
      .meter
        .meterFill(:style="{ width: `${Math.round(sample.microphone * 100)}%` }")
      span(:class="$style.meterValue") {{ Math.round(sample.microphone * 100) }}%
</template>

<script>
import { ref, computed, onMounted, onBeforeUnmount } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { onBliveVolumeSample } from '@renderer/utils/ipc'
import { debounce } from '@common/utils'

export default {
  name: 'SettingVolume',
  setup() {
    const t = useI18n()

    const modeList = computed(() => [
      { id: 'direct', name: t('setting__volume_mode_direct') },
      { id: 'inverse', name: t('setting__volume_mode_inverse') },
    ])
    const sourceList = computed(() => [
      { id: 'speaker', name: t('setting__volume_inverse_source_speaker') },
      { id: 'microphone', name: t('setting__volume_inverse_source_microphone') },
      { id: 'both', name: t('setting__volume_inverse_source_both') },
    ])

    // 设置值以 0~1 存储，界面上以百分比展示
    const percent = key => Math.round((appSetting[key] ?? 0) * 100)
    const setPercent = debounce((key, value) => {
      const num = parseInt(value)
      if (isNaN(num)) return
      updateSetting({ [key]: Math.min(1, Math.max(0, num / 100)) })
    }, 400)
    const setWindow = debounce(value => {
      const num = parseInt(value)
      if (isNaN(num) || num < 1) return
      updateSetting({ 'volume.direct.window': Math.min(60, num) })
    }, 400)

    // 实时采样展示
    const sample = ref({ speaker: 0, microphone: 0 })
    let removeListener = null
    onMounted(() => {
      removeListener = onBliveVolumeSample(({ params }) => {
        sample.value = { speaker: params.speaker, microphone: params.microphone }
      })
    })
    onBeforeUnmount(() => {
      removeListener?.()
    })

    return {
      appSetting,
      updateSetting,
      modeList,
      sourceList,
      percent,
      setPercent,
      setWindow,
      sample,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.row {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
}

.label {
  flex: none;
  min-width: 140px;
  font-size: 13px;
  color: var(--color-font-label);
}

.inputNum {
  width: 90px;
}

.select {
  width: 240px;
}

.tipText {
  color: var(--color-font-label);
  font-size: 12px;
  line-height: 1.4;
}

.meterRow {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  gap: 10px;
}

.meterLabel {
  flex: none;
  min-width: 140px;
  font-size: 13px;
  color: var(--color-font-label);
}

.meter {
  flex: auto;
  max-width: 240px;
  height: 8px;
  border-radius: 4px;
  background-color: var(--color-primary-background-active);
  overflow: hidden;
}

.meterFill {
  height: 100%;
  background-color: var(--color-primary);
  transition: width 0.1s linear;
}

.meterValue {
  flex: none;
  min-width: 42px;
  font-size: 12px;
  color: var(--color-font);
}
</style>
