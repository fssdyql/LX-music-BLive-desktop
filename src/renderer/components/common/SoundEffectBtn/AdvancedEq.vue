<template>
  <section :class="$style.panel">
    <input ref="picker" type="file" hidden multiple accept=".json" @change="onSelect">
    <base-btn
      min outline :class="[$style.drop, { [$style.over]: over }]" :disabled="busy" :aria-label="$t('eq_import')"
      @click="picker.click()" @dragover.prevent.stop="over = true" @dragleave="over = false" @drop.prevent.stop="importFiles($event.dataTransfer.files)"
    >
      <canvas ref="canvas" />
      <span :class="$style.import"><svg-icon name="add-2" />{{ busy ? '…' : $t('eq_import') }}</span>
    </base-btn>
    <div v-if="errors" role="alert" :class="$style.errors">{{ errors }}</div>
    <div :class="$style.heading">
      <h4>{{ $t('eq_profiles') }}</h4>
      <span v-if="graph" :class="$style.meta">{{ $t('eq_auto') }} {{ (-graph.trim).toFixed(1) }} dB</span>
    </div>
    <div v-for="(name, index) in eq.slots" :key="index" :class="$style.line">
      <base-btn min :outline="eq.slot !== index" :class="$style.slot" :aria-pressed="eq.slot === index" :disabled="!name" @click="eq.slot = index">{{ index ? 'B' : 'A' }}</base-btn>
      <base-selection
        :class="$style.profile" :list="index ? compareOptions : profileOptions" item-key="name" item-name="label"
        :model-value="name" :placeholder="$t('eq_empty')" :aria-label="index ? 'B' : 'A'" @update:model-value="assignSlot(index, $event)"
      />
      <base-btn min outline :class="$style.remove" :disabled="!name" :title="$t('eq_remove', { name })" :aria-label="$t('eq_remove', { name })" @click="remove(name)">
        <svg-icon name="delete" />
      </base-btn>
    </div>
    <div :class="$style.options">
      <base-checkbox id="eq-match" v-model="eq.match" :disabled="!eq.slots[1]" :label="$t('eq_match')" />
      <base-checkbox id="eq-auto" v-model="eq.auto" :label="$t('eq_auto')" />
      <base-checkbox id="eq-ms" v-model="eq.ms" label="M/S" />
      <base-checkbox id="eq-target" v-model="showTarget" :label="$t('eq_target')" />
    </div>
    <div :class="$style.processing">
      <div><span>{{ $t('eq_rate') }}</span><base-selection v-model="eq.factor" :list="rates" item-key="id" item-name="label" /></div>
      <div><span>{{ $t('eq_output') }}</span><base-selection v-model="eq.protect" :list="protection" item-key="id" item-name="label" /></div>
    </div>
    <div v-if="current" :class="$style.bands">
      <div v-for="(band, i) in current.bands" :key="i" :class="$style.line">
        <span :class="$style.number">{{ i + 1 }}</span>
        <span :class="$style.freq" :title="`${band.type} · ${band.frequency} Hz · ${band.gain} dB · Q ${band.q} · ${band.channel || 'both'}`">
          {{ band.frequency }} Hz
        </span>
        <base-btn
          v-for="(label, mode) of modes" :key="mode" min :outline="eq.modes[eq.slot][i] !== mode"
          :aria-pressed="eq.modes[eq.slot][i] === mode" @click="toggleMode(i, mode)"
        >{{ label }}</base-btn>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from '@common/utils/vueTools'
import { eq, graph, current, importProfile, assignSlot, removeProfile, toggleMode } from '@renderer/store/advancedEq'
import { getEqSpectrum } from '@renderer/plugins/player'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'

const t = useI18n()
const modes = computed(() => ({ solo: 'Solo', mute: t('eq_mute'), bypass: t('eq_bypass') }))
const profileOptions = computed(() => eq.profiles.map(({ name }) => ({ name, label: name })))
const compareOptions = computed(() => [{ name: '', label: t('eq_no_compare') }, ...profileOptions.value])
const rates = [1, 2, 4].map(id => ({ id, label: id + '×' }))
const protection = computed(() => ['soft', 'limit', 'off'].map(id => ({ id, label: t('eq_' + id) })))
const picker = ref(null)
const canvas = ref(null)
const over = ref(false)
const busy = ref(false)
const errors = ref('')
const showTarget = ref(true)

const remove = async name => {
  if (await dialog.confirm({ message: t('eq_remove_confirm', { name }), cancelButtonText: t('cancel_button_text'), confirmButtonText: t('confirm_button_text') })) removeProfile(name)
}
const importFiles = async files => {
  over.value = false
  if (busy.value) return
  busy.value = true
  const failures = []
  for (const file of Array.from(files)) {
    try {
      await importProfile(file)
    } catch (err) {
      failures.push(`${file.name}：${err.message}`)
    }
  }
  errors.value = failures.join('\n')
  busy.value = false
}
const onSelect = event => {
  void importFiles(event.target.files)
  event.target.value = ''
}

let frame
onMounted(() => {
  const el = canvas.value
  const ctx = el.getContext('2d')
  const analyser = getEqSpectrum()
  const bins = new Float32Array(analyser.frequencyBinCount)
  const style = getComputedStyle(el)
  let last = 0
  const draw = time => {
    frame = requestAnimationFrame(draw)
    if (time - last < 40 || !el.clientWidth) return
    last = time
    const w = el.clientWidth
    const h = el.clientHeight
    const scale = window.devicePixelRatio
    if (el.width != Math.round(w * scale) || el.height != Math.round(h * scale)) {
      el.width = Math.round(w * scale)
      el.height = Math.round(h * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
    }
    const color = style.getPropertyValue('--color-primary')
    const text = style.getPropertyValue('--color-font')
    ctx.clearRect(0, 0, w, h)
    const width = w - 40
    const height = h - 36
    const y = db => 18 + height * (0.5 - Math.max(-24, Math.min(db, 24)) / 48)
    ctx.font = '10px sans-serif'
    ctx.fillStyle = text
    for (const db of [24, 12, 0, -12, -24]) {
      ctx.globalAlpha = 0.17
      ctx.fillRect(24, y(db), width, 1)
      ctx.globalAlpha = 0.8
      ctx.fillText(db > 0 ? `+${db}` : db, 1, y(db) + 3)
    }
    for (const f of [20, 100, 1000, 5000, 20000]) {
      const x = 24 + width * Math.log10(f / 20) / 3
      ctx.fillText(f < 1000 ? f : `${f / 1000}k`, x - 8, h - 3)
    }
    analyser.getFloatFrequencyData(bins)
    ctx.globalAlpha = 0.32
    ctx.fillStyle = color
    for (let x = 0; x < width; x++) {
      const bin = Math.min(bins.length - 1, Math.round(20 * 1000 ** (x / width) * analyser.fftSize / analyser.context.sampleRate))
      const size = height * Math.max(0, Math.min(1, 1 + bins[bin] / 96))
      ctx.fillRect(24 + x, y(-24) - size, 1, size)
    }
    ctx.globalAlpha = 1
    const plot = (values, stroke, dashed) => {
      ctx.beginPath()
      ctx.lineWidth = dashed ? 1 : 1.6
      ctx.setLineDash(dashed ? [4, 3] : [])
      ctx.strokeStyle = stroke
      values.forEach((value, i) => ctx.lineTo(24 + width * i / (values.length - 1), y(value)))
      ctx.stroke()
    }
    const data = graph.value
    if (data) {
      plot(data.curve.map(db => db[0]), color, false)
      if (eq.ms) plot(data.curve.map(db => db[1]), '#df8b36', false)
      if (showTarget.value) plot(data.target, text, true)
    }
    ctx.fillStyle = text
    ctx.fillText(`dB · ${eq.ms ? 'M / S' : 'EQ'}${showTarget.value ? '  ┄ ' + t('eq_target') : ''} · Hz`, 24, 10)
  }
  frame = requestAnimationFrame(draw)
})
onBeforeUnmount(() => { cancelAnimationFrame(frame) })
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';
.panel, .bands {
  display: flex;
  flex-flow: column nowrap;
  min-width: 0;
  gap: 8px;
  font-size: 12px;
}
.panel .drop {
  display: block;
  padding: 8px;
  width: 100%;
  border: 1px dashed var(--color-primary-light-100-alpha-700);
  transition: border-color @transition-normal, background-color @transition-normal;
  &:hover, &.over {
    border-color: var(--color-primary);
    background-color: var(--color-button-background);
  }
  > * { pointer-events: none; }
  canvas { display: block; width: 100%; height: 148px; }
}
.heading, .line, .import, .processing, .processing > div {
  display: flex;
  align-items: center;
  gap: 6px;
}
.import {
  justify-content: center;
  margin-top: 8px;
  svg { width: 12px; height: 12px; }
}
.heading { justify-content: space-between; margin-top: 4px; flex-wrap: wrap; }
.meta, .number { color: var(--color-font-label); font-variant-numeric: tabular-nums; }
.line {
  min-width: 0;
  .profile { --selection-width: auto; flex: 1; min-width: 0; }
  .slot, .remove { height: 28px; width: 28px; line-height: 0; padding: 0; }
  .remove svg { width: 14px; height: 14px; }
  button[aria-pressed=true] { font-weight: bold; color: var(--color-button-font); }
}
.options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(106px, 1fr));
  gap: 10px 6px;
  margin: 5px 0;
}
.processing {
  flex-wrap: wrap;
  gap: 8px 12px;
  > div {
    flex: 1 0 auto;
    --selection-width: auto;
    > :last-child { flex: 1; min-width: 72px; }
  }
}
.bands {
  padding-top: 8px;
  border-top: 1px dashed var(--color-primary-light-100-alpha-700);
  gap: 5px;
  .number { width: 16px; text-align: right; }
  .freq { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; .mixin-ellipsis-1(); }
  button { padding: 4px 6px; min-width: 40px; }
}
.errors { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.4; color: var(--color-font); }
</style>
