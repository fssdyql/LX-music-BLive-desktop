<template>
  <table :class="$style.matrix">
    <thead>
      <tr>
        <th>{{ $t('setting__basic_source_lx_plugins') }}</th>
        <th v-for="source in platforms" :key="source" scope="col">
          <base-btn v-if="targets" min outline :disabled="!available[source].length" :aria-pressed="allSelected(source)" @click="column(source)">
            {{ source.toUpperCase() }}
          </base-btn>
          <template v-else>{{ source.toUpperCase() }}</template>
        </th>
        <th v-if="!targets" />
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="(api, index) in userApi.list" :key="api.id" :class="{ [$style.selected]: targets ? hasTarget(api.id) : selected.includes(api.id) }"
        @click="!targets && select(index, $event)"
      >
        <td>
          <button
            type="button" :aria-pressed="targets ? hasTarget(api.id) : selected.includes(api.id)" :title="apiLabel(api)" :class="$style.name"
            @click="targets && toggleRow(api.id)"
          >
            <span>{{ api.name }}</span>
            <small v-if="api.version">{{ apiVersion(api) }}</small>
          </button>
          <small v-if="apiStatus(api.id) !== 'success'">{{ $t('setting__basic_source_status_' + apiStatus(api.id)) }}</small>
        </td>
        <td v-for="source in platforms" :key="source">
          <base-checkbox
            v-if="supports(api.id, source)" :id="`tester_${api.id}_${source}`" :aria-label="api.name + ' · ' + source.toUpperCase()"
            :model-value="targets ? targets[source]?.includes(api.id) === true : enabled(api.id, source)"
            @click.stop @update:model-value="toggle(api.id, source, $event)"
          />
          <span v-else :aria-label="unavailable(api.id)" :class="$style.muted">{{ symbols[apiStatus(api.id)] }}</span>
        </td>
        <td v-if="!targets">
          <base-btn min outline :aria-label="$t('tester__details')" @click.stop="$emit('detail', api.id)">
            <svg-icon name="information-slab-circle-outline" />
          </base-btn>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<script setup>
import { computed, ref } from '@common/utils/vueTools'
import { useI18n } from '@root/lang'
import { userApi } from '@renderer/store'
import { enabled, platforms, setEnabled, supports } from '@renderer/core/sourceTester'
import { apiLabel, apiStatus, apiVersion } from './lxTesterUi'

const props = defineProps({ targets: { type: Object, default: null } })
const emit = defineEmits(['detail', 'update:targets'])
const t = useI18n()
const selected = ref([])
// 定向测试使用独立的临时矩阵，行、列、单元格都不触发播放设置写入。
const available = computed(() => Object.fromEntries(platforms.map(source => [source,
  userApi.list.map(api => api.id).filter(id => supports(id, source)),
])))
const hasTarget = id => platforms.some(source => props.targets[source]?.includes(id))
const allSelected = source => !!available.value[source].length && available.value[source].every(id => props.targets[source]?.includes(id))
const column = source => {
  emit('update:targets', { ...props.targets, [source]: allSelected(source) ? [] : available.value[source] })
}
const changeTarget = (id, sources, value) => {
  const next = { ...props.targets }
  for (const source of sources) {
    const ids = new Set(next[source])
    if (value) ids.add(id)
    else ids.delete(id)
    next[source] = [...ids]
  }
  emit('update:targets', next)
}
const toggleRow = id => {
  const sources = platforms.filter(source => supports(id, source))
  changeTarget(id, sources, !sources.every(source => props.targets[source]?.includes(id)))
}
const symbols = { initing: '…', failed: '×', success: '—' }
const unavailable = id => apiStatus(id) === 'success' ? t('tester__unsupported') : t('setting__basic_source_status_' + apiStatus(id))
let anchor = ''
const select = (index, event) => {
  const id = userApi.list[index].id
  const add = event.ctrlKey || event.metaKey
  const start = userApi.list.findIndex(api => api.id === anchor)
  if (event.shiftKey && start >= 0) {
    const range = userApi.list.slice(Math.min(start, index), Math.max(start, index) + 1).map(api => api.id)
    selected.value = add ? [...new Set([...selected.value, ...range])] : range
    return
  }
  anchor = id
  if (!add) selected.value = [id]
  else if (selected.value.includes(id)) selected.value = selected.value.filter(item => item !== id)
  else selected.value.push(id)
}
const toggle = (id, source, value) => {
  if (props.targets) {
    changeTarget(id, [source], value)
    return
  }
  if (!selected.value.includes(id)) {
    selected.value = [id]
    anchor = id
  }
  setEnabled(selected.value.filter(item => supports(item, source)), source, value)
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.matrix {
  width: 100%;
  table-layout: fixed;
  border-spacing: 0;
  text-align: center;
  th, td { padding: 7px 2px; vertical-align: middle; text-align: center; line-height: 1.5; }
  th {
    position: sticky;
    z-index: 1;
    top: 0;
    font-size: 12px;
    background: var(--color-content-background);
    border-bottom: var(--color-list-header-border-bottom);
  }
  th:first-child, td:first-child { width: 38%; text-align: left; padding-left: 8px; }
  th:empty { width: 36px; }
  th button[aria-pressed='true'] { background-color: var(--color-button-background-selected); }
  tbody td { border-bottom: var(--color-list-header-border-bottom); }
  tbody tr {
    cursor: pointer;
    transition: background-color @transition-fast;
    &:hover { background-color: var(--color-primary-background-hover); }
    &.selected { background-color: var(--color-primary-background-active); }
    svg { font-size: 17px; }
  }
  small, .muted { color: var(--color-font-label); font-size: 12px; }
}
.name {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  border: 0;
  background: none;
  cursor: pointer;
  padding: 0;
  font-size: inherit;
  span, small { .mixin-ellipsis-1(); }
  small { max-width: 40%; }
}
</style>
