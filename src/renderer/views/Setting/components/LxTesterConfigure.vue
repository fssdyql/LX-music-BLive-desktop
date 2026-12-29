<template>
  <div v-if="!preview" :class="$style.options">
    <p>{{ $t('tester__criteria') }}</p>
    <base-checkbox
      v-for="key in Object.keys(exclusions)" :id="'tester_' + key" :key="key" :model-value="appSetting['tester.' + key]"
      :label="$t('tester__' + key)" @update:model-value="updateSetting({ ['tester.' + key]: $event })"
    />
    <div v-if="appSetting['tester.serial']" :class="$style.sort">
      <span>{{ $t('tester__priority') }}</span>
      <base-checkbox
        v-for="key in ['speed', 'quality', 'stable']" :id="'tester_' + key" :key="key" name="tester_priority" need
        :value="key" :label="$t('tester__' + key)" :model-value="appSetting['tester.priority']"
        @update:model-value="updateSetting({ 'tester.priority': $event })"
      />
    </div>
    <base-btn :disabled="tester.error" @click="buildPreview">{{ $t('tester__view_changes') }}</base-btn>
  </div>
  <template v-else>
    <p :class="$style.hint">{{ $t('tester__evidence') }}</p>
    <section v-for="row in preview.rows" :key="row.source" :class="$style.platform">
      <h3>
        {{ row.source.toUpperCase() }}
        <span v-if="!row.available"> · {{ $t('tester__no_source') }}</span>
      </h3>
      <div v-for="item in row.items" :key="item.id" :class="$style.entry">
        <span :class="{ [$style.active]: item.next }">{{ item.state }}</span>
        <div>{{ item.label }}</div>
        <div :class="$style.hint">{{ item.reason }}</div>
      </div>
    </section>
    <footer :class="$style.footer">
      <base-btn min outline @click="preview = null">{{ $t('btn_cancel') }}</base-btn>
      <base-btn min :disabled="tester.error" @click="apply">{{ $t('tester__apply') }}</base-btn>
    </footer>
  </template>
</template>

<script setup>
import { shallowRef } from '@common/utils/vueTools'
import { useI18n } from '@root/lang'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { userApi } from '@renderer/store'
import { applyOrders, enabled, platforms, statsFor, suggestOrders, supports, tester } from '@renderer/core/sourceTester'
import { apiLabel, rate } from './lxTesterUi'

const emit = defineEmits(['close'])
const t = useI18n()
const exclusions = { rejectPartial: 'partial', rejectLower: 'lower', rejectRoute: 'route' }
const preview = shallowRef(null)

// 预览和应用必须使用同一次建议，即使边听边测又产生了样本。
const buildPreview = () => {
  const orders = suggestOrders()
  const checked = new Set(tester.records.filter(row => row.depth === 'full').map(row => `${row.apiId}:${row.source}`))
  const rows = platforms.map(source => {
    const ids = orders[source]
    const items = []
    for (const api of userApi.list) {
      const id = api.id
      const supported = supports(id, source)
      const before = enabled(id, source)
      const rank = ids.indexOf(id)
      const next = rank >= 0
      if (!supported && !before && !next) continue
      const stats = statsFor(id, source)
      const reasons = Object.entries(exclusions)
        .filter(([key, reason]) => appSetting['tester.' + key] && stats.reasons.has(reason))
        .map(([, reason]) => t('tester__reason_' + reason))
      if (!reasons.length && !supported) reasons.push(t('tester__unavailable'))
      if (!reasons.length && stats.total < 5) reasons.push(t('tester__insufficient'))
      if (stats.total) {
        reasons.push(`${t('tester__green')} ${stats.green}/${stats.total} (${rate(stats.green, stats.total)})`)
        if (stats.measured) reasons.push(`${stats.latency} ms`)
        if (stats.highest) reasons.push(stats.highest)
      }
      if (appSetting['tester.rejectPartial'] && !checked.has(`${id}:${source}`)) reasons.push(t('tester__no_full'))
      const state = next ? t('tester__enabled') : t('tester__disabled')
      const prefix = next && appSetting['tester.serial'] ? `${rank + 1} · ` : ''
      items.push({ id, next, rank, label: apiLabel(api), state: prefix + (before === next ? state : `→ ${state}`), reason: reasons.join(' · ') })
    }
    items.sort((a, b) => Number(b.next) - Number(a.next) || a.rank - b.rank)
    return { source, items, available: ids.some(id => supports(id, source)) }
  })
  preview.value = { orders, rows }
}
const apply = () => {
  applyOrders(preview.value.orders)
  emit('close')
}
</script>

<style lang="less" module>
.options {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding-top: 8px;
  p { color: var(--color-font-label); }
}
.sort, .footer { display: flex; flex-wrap: wrap; gap: 12px; }
.platform {
  padding: 8px 0;
  border-bottom: var(--color-list-header-border-bottom);
  h3 { margin-bottom: 4px; font-size: 14px; }
  h3 span { border-left: 3px solid var(--color-badge-tertiary); }
}
.entry { display: grid; grid-template-columns: 19% 30% 1fr; gap: 8px; padding: 3px 0; font-size: 13px; }
.active { color: var(--color-primary-font-active); }
.hint { color: var(--color-font-label); font-size: 12px; }
.footer {
  position: sticky;
  bottom: 0;
  justify-content: flex-end;
  padding: 8px 0;
  background-color: var(--color-content-background);
}
</style>
