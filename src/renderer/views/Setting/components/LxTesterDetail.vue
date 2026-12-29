<template>
  <section :class="$style.summary">
    <div :class="$style.heading">
      <h3 class="select">{{ apiLabel(api) }}</h3>
      <span :class="$style.status">{{ $t('setting__basic_source_status_' + apiStatus(api.id)) }}</span>
      <span v-if="api.author" class="select">{{ api.author }}</span>
      <base-btn v-for="link in links" :key="link.key" min outline :aria-label="link.url" @click="$emit('run', () => openUrl(link.url))">
        {{ $t('tester__' + link.key) }}
      </base-btn>
    </div>
    <p v-if="api.descriptionFull || api.description" class="select" :class="$style.description">{{ api.descriptionFull || api.description }}</p>
    <div :class="$style.actions">
      <base-checkbox
        id="tester_updates" :key="revision" :model-value="api.allowShowUpdateAlert" :label="$t('user_api__allow_show_update_alert')"
        @update:model-value="allowUpdates"
      />
      <base-btn min :disabled="!rows.some(row => row.supported)" @click="$emit('target', api.id)">{{ $t('tester__target') }}</base-btn>
      <base-btn min outline @click="$emit('remove')">{{ $t('user_api__btn_remove') }}</base-btn>
    </div>
  </section>
  <section v-if="appSetting['tester.dedupe'] && !appSetting['tester.serial']" :class="$style.sharing">
    <h3>{{ $t('tester__share') }}</h3>
    <div :class="$style.groups">
      <div v-for="group in groups" :key="group.source">
        <span>{{ group.source.toUpperCase() }}</span>
        <span v-if="group.members.length">{{ $t('tester__members', { names: group.members.join(', ') }) }}</span>
        <base-selection
          v-else-if="group.supported || group.target" :list="group.choices" item-key="id" item-name="name"
          :model-value="group.target" :aria-label="$t('tester__share') + ' · ' + group.source.toUpperCase()"
          @update:model-value="share(group, $event)"
        />
        <span v-else>—</span>
      </div>
    </div>
  </section>
  <div class="scroll" :class="$style.tableWrap">
    <table :class="$style.table">
      <thead>
        <tr>
          <th scope="col">{{ $t('tester__samples') }}</th>
          <th v-for="color in colors" :key="color" scope="col">
            <span :class="$style.legend"><i :class="$style[color]" aria-hidden="true" />{{ $t('tester__' + color) }}</span>
          </th>
          <th scope="col">{{ $t('tester__linked') }}</th>
          <th scope="col">{{ $t('tester__highest') }}</th>
          <th scope="col">{{ $t('tester__latency') }}</th>
          <th scope="col" :aria-label="$t('tester__target')" />
        </tr>
      </thead>
      <tbody v-for="{ source, stats, limited, supported } in rows" :key="source">
        <tr :class="{ [$style.noData]: !stats.total }">
          <th scope="row">{{ source.toUpperCase() }} <span :class="$style.count">{{ stats.total }}</span></th>
          <td v-for="color in colors" :key="color">{{ rate(stats[color], stats.total) }}</td>
          <td>{{ rate(stats.linked, stats.total) }}</td>
          <td>{{ stats.highest || '—' }}</td>
          <td>{{ stats.measured ? `${stats.latency} ms` : '—' }}</td>
          <td>
            <base-btn v-if="supported" min outline :aria-label="`${$t('tester__target')} · ${source.toUpperCase()}`" @click="$emit('target', api.id, source)">
              {{ $t('tester__test') }}
            </base-btn>
            <span v-else :aria-label="$t('tester__unsupported')">—</span>
          </td>
        </tr>
        <tr v-if="limited || stats.shared || stats.unknown">
          <td colspan="8" :class="$style.notes">
            <span v-if="limited"><i :class="$style.yellow" aria-hidden="true" />{{ $t('tester__limited') }}</span>
            <span v-if="stats.shared">{{ $t('tester__shared') }} · {{ stats.shared }}</span>
            <span v-if="stats.unknown">{{ $t('tester__reason_unverified') }} · {{ stats.unknown }}</span>
          </td>
        </tr>
        <tr aria-hidden="true">
          <td colspan="8" :class="$style.separator">
            <div :class="$style.track" :title="distribution(stats)">
              <span v-for="color in colors" :key="color" :class="$style[color]" :style="{ flexGrow: stats[color] }" />
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <p :class="$style.hint">{{ $t('tester__stats_tip') }}</p>
  <h3 :class="$style.recent">{{ $t('tester__recent') }}</h3>
  <p v-if="!recent.length" :class="$style.hint">{{ $t('tester__empty') }}</p>
  <ul>
    <li v-for="record in recent" :key="record.recordId" :class="$style.record">
      <span><i :class="$style[record.status]" aria-hidden="true" />{{ $t('tester__' + record.status) }}</span>
      <span>{{ record.source.toUpperCase() }} · {{ $t(record.mode === 'quick' ? 'tester__manual' : 'tester__listen') }} · {{ dateFormat(record.at) }}</span>
      <span>{{ record.quality }} → {{ record.observed || '—' }} · {{ $t('tester__depth_' + record.depth) }}</span>
      <span v-if="record.sharedBy">{{ $t('tester__shared') }} · {{ sharedName(record.sharedBy) }}</span>
      <span v-else-if="record.linked">{{ record.latency }} ms</span>
      <span v-for="reason in record.reasons" :key="reason">{{ $t('tester__reason_' + reason) }}</span>
    </li>
  </ul>
</template>

<script setup>
import { computed, ref } from '@common/utils/vueTools'
import { openUrl } from '@common/utils/electron'
import { dateFormat } from '@common/utils/common'
import { useI18n } from '@root/lang'
import { userApi } from '@renderer/store'
import { appSetting } from '@renderer/store/setting'
import { setAllowShowUserApiUpdateAlert } from '@renderer/utils/ipc'
import { groupFor, platforms, setGroup, statsFor, supports, tester } from '@renderer/core/sourceTester'
import { apiLabel, apiStatus, confirmTester, rate } from './lxTesterUi'

const props = defineProps({ api: { type: Object, required: true } })
const emit = defineEmits(['run', 'remove', 'target'])
const t = useI18n()
const revision = ref(0)
const colors = ['green', 'yellow', 'red']
const links = computed(() => ['homepage', 'donate'].flatMap(key => {
  const value = props.api[key]
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return []
  try {
    const url = new URL(value)
    if (url.username || url.password) return []
    return [{ key, url: url.href }]
  } catch { return [] }
}))
const allowUpdates = value => {
  const api = props.api
  emit('run', async() => {
    try {
      await setAllowShowUserApiUpdateAlert(api.id, value)
      const current = userApi.list.find(item => item.id === api.id)
      if (current) current.allowShowUpdateAlert = value
    } finally {
      revision.value++
    }
  })
}
const groups = computed(() => platforms.map(source => {
  const id = props.api.id
  const target = groupFor(id, source)
  const members = userApi.list.filter(api => groupFor(api.id, source) === id).map(apiLabel)
  const choices = userApi.list
    .filter(api => api.id !== id && !groupFor(api.id, source) && (api.id === target || supports(api.id, source)))
    .map(api => ({ id: api.id, name: apiLabel(api) }))
  choices.unshift({ id: '', name: t('tester__independent') })
  return { source, target, members, choices, supported: supports(id, source) }
}))
const share = ({ source, target, choices }, id) => {
  if (id === target) return
  if (!id) {
    setGroup(props.api.id, source, '')
    return
  }
  const name = choices.find(item => item.id === id)?.name
  if (!name) return
  emit('run', async() => {
    if (!await confirmTester(t('tester__share_confirm', { name, source: source.toUpperCase() }))) return
    if (!groupFor(id, source) && supports(id, source) && supports(props.api.id, source)) setGroup(props.api.id, source, id)
  })
}
const distribution = stats => stats.total
  ? colors.map(color => `${t('tester__' + color)} ${stats[color]}/${stats.total} · ${rate(stats[color], stats.total)}`).join('   ')
  : t('tester__empty')
const rows = computed(() => platforms.map(source => ({
  source,
  supported: supports(props.api.id, source),
  stats: statsFor(props.api.id, source),
  limited: tester.limited.includes(`${props.api.id}:${source}`),
})))
const recent = computed(() => tester.records.filter(row => row.apiId === props.api.id).sort((a, b) => b.at - a.at).slice(0, 20))
const sharedName = id => userApi.list.find(api => api.id === id)?.name ?? '—'
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.summary {
  padding: 10px 12px;
  border-radius: @radius-border;
  background: var(--color-primary-alpha-900);
}
.heading, .actions, .groups, .groups > div, .record {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 10px;
}
.heading, .hint, .notes, .description { color: var(--color-font-label); font-size: 12px; }
.heading h3 { color: var(--color-font); font-size: 15px; font-weight: 600; }
.status, .count {
  padding: 1px 6px;
  border-radius: @form-radius;
  color: var(--color-primary-font);
  background: var(--color-primary-background);
  font-size: 12px;
  font-weight: normal;
}
.description { white-space: pre-line; line-height: 1.5; margin: 4px 0 0; }
.actions {
  margin-top: 8px;
  font-size: 12px;
  > :first-child { margin-right: auto; }
}
.sharing, .recent { margin: 14px 0 6px; font-weight: 600; }
.groups { margin-top: 6px; font-size: 12px; --selection-width: 10rem; }
.tableWrap { overflow-x: auto; margin: 12px 0 8px; }
.table {
  width: 100%;
  min-width: 530px;
  border-collapse: separate;
  table-layout: fixed;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  th, td {
    padding: 8px 2px 6px;
    vertical-align: middle;
    text-align: center;
    line-height: 1.4;
  }
  thead th { background: var(--color-primary-alpha-900); padding: 8px 2px; font-weight: 500; }
  th:first-child { padding-left: 8px; text-align: left; white-space: nowrap; }
  thead th:first-child { width: 16%; border-radius: @radius-border 0 0 @radius-border; white-space: normal; }
  thead th:nth-child(6), thead th:nth-child(7) { width: 15%; }
  thead th:last-child { width: 11%; border-radius: 0 @radius-border @radius-border 0; }
  tbody { transition: background-color @transition-fast; }
  tbody:hover { background-color: var(--color-primary-background-hover); }
  tbody td { white-space: nowrap; }
  .noData td, .count { color: var(--color-font-label); }
  .count { margin-left: 3px; background: var(--color-primary-alpha-900); }
  .notes { text-align: left; padding: 0 8px 5px; white-space: normal; span { margin-right: 10px; } }
  .separator { padding: 0 6px 4px; }
}
.legend { display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; }
.track {
  height: 4px;
  display: flex;
  overflow: hidden;
  border-radius: 2px;
  background: color-mix(in srgb, var(--color-font-label) 22%, transparent);
  span { flex-basis: 0; min-width: 0; }
}
.hint { line-height: 1.55; }
.record {
  border-top: var(--color-list-header-border-bottom);
  font-size: 12px;
  padding: 8px 4px;
  font-variant-numeric: tabular-nums;
  > :nth-child(2) { color: var(--color-font-label); }
}
.green { background-color: #22b573; }
.yellow { background-color: #efa823; }
.red { background-color: #e55959; }
i.green, i.yellow, i.red {
  display: inline-block;
  flex: none;
  width: 7px;
  height: 7px;
  margin-right: 5px;
  vertical-align: .08em;
}
i.green { border-radius: 50%; }
i.yellow { transform: rotate(45deg); }
</style>
