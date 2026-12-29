<template>
  <material-modal
    :show="modelValue" teleport="#view" width="94%" height="92%" max-width="58rem" max-height="92%"
    :bg-close="!locked" :close-btn="!locked" @close="close"
  >
    <main
      :class="[$style.main, { [$style.dragging]: dragging }]"
      @dragenter="enter" @dragover="dragOver" @dragleave="leave" @drop="drop"
    >
      <header :class="$style.header">
        <base-btn v-if="page !== 'sources'" min outline :disabled="locked" @click="back">{{ $t('back') }}</base-btn>
        <h2>{{ $t(page === 'sources' ? 'tester__title' : 'tester__' + page) }}</h2>
        <template v-if="page === 'sources'">
          <span v-if="!serial && appSetting['tester.listen'] && !tester.running" :class="$style.hint" :aria-label="$t('tester__listen_help')">{{ $t('tester__listen') }}</span>
          <base-btn min :disabled="locked || !userApi.list.length || tester.error" @click="page = 'configure'">{{ $t('tester__configure') }}</base-btn>
          <base-btn min outline :disabled="locked" :aria-label="$t('setting')" @click="page = 'settings'">
            <svg viewBox="0 0 493.23 436.47" width="18" height="18" aria-hidden="true"><use xlink:href="#icon-setting" /></svg>
          </base-btn>
        </template>
        <span v-else-if="page === 'target'">{{ $t('tester__target_count', { count: targetCount }) }}</span>
      </header>
      <p v-if="tester.error" :class="$style.notice" role="alert">{{ $t('tester__storage_error') }}</p>
      <div v-if="page === 'sources'" :class="$style.sources">
        <p v-if="userApi.list.length" :class="$style.hint">{{ $t(serial ? 'tester__serial_tip' : 'tester__matrix_tip') }}</p>
        <div v-if="!userApi.list.length" :class="$style.empty">
          <svg-icon name="plus" />
          <p>{{ $t('tester__drop') }}</p>
          <p :class="$style.hint">{{ $t('user_api__note') }}</p>
        </div>
        <div v-else class="scroll" :class="$style.list" :inert="locked ? '' : null">
          <template v-if="serial">
            <LxTesterPriority v-for="source in platforms" :key="source" :source="source" @detail="openDetail" />
            <div v-if="unavailable.length" :class="$style.unavailable">
              <base-btn v-for="api in unavailable" :key="api.id" min outline @click="openDetail(api.id)">
                {{ apiLabel(api) }} · {{ statusText(api.id) }}
              </base-btn>
            </div>
          </template>
          <LxTesterMatrix v-else @detail="openDetail" />
        </div>
        <p v-if="userApi.list.length" :class="$style.drop">{{ $t('tester__drop') }}</p>
        <p v-if="tester.limited.length" :class="$style.notice">{{ $t('tester__limited') }} · {{ limitedNames }}</p>
        <footer :class="$style.footer">
          <div v-if="tester.phase !== 'idle'" :class="$style.progress" role="status">
            <p>
              {{ $t(tester.targeted ? 'tester__target' : 'tester__quick') }} · {{ $t('tester__phase_' + tester.phase) }} · {{ tester.done }}/{{ tester.total }} · {{ sizeFormate(tester.bytes) }}
              · {{ $t('tester__skipped', { count: tester.skipped }) }}
            </p>
            <div v-if="tester.total" :class="$style.meter" role="progressbar" :aria-valuenow="tester.done" :aria-valuemax="tester.total" :aria-label="$t('tester__phase_' + tester.phase)">
              <span :style="{ width: `${tester.done * 100 / tester.total}%` }" />
            </div>
            <div v-if="tester.total" :class="$style.platforms">
              <span v-for="(progress, source) in tester.progress" :key="source">
                {{ source.toUpperCase() }} {{ progress.done }}/{{ progress.total }}
              </span>
            </div>
          </div>
          <div v-else :class="$style.hint">{{ $t('tester__quick_tip') }}</div>
          <base-btn v-if="tester.running" @click="stopQuick">{{ $t('tester__stop') }}</base-btn>
          <div v-else :class="$style.buttons">
            <base-btn min outline :disabled="locked || !userApi.list.length" @click="openTarget()">{{ $t('tester__target') }}</base-btn>
            <base-btn min :disabled="locked || !userApi.list.length" :aria-label="$t('tester__quick_tip')" @click="run(quick)">{{ $t('tester__quick') }}</base-btn>
          </div>
        </footer>
      </div>
      <div v-else-if="page === 'target'" :class="$style.sources" :inert="locked ? '' : null">
        <p :class="$style.hint">{{ $t('tester__target_tip') }}</p>
        <div class="scroll" :class="$style.list"><LxTesterMatrix v-model:targets="targets" /></div>
        <footer :class="[$style.footer, $style.targetFooter]">
          <div :class="$style.buttons">
            <span>{{ $t('tester__limit') }}</span>
            <base-checkbox
              v-for="n in [1, 5, 10, 20, 40]" :id="`tester_limit_${n}`" :key="n" v-model="limit" need name="tester_limit"
              :value="n" :label="String(n)"
            />
          </div>
          <div :class="$style.buttons">
            <base-btn min outline :disabled="!targetCount" @click="targets = {}">{{ $t('tester__reset_targets') }}</base-btn>
            <base-btn min :disabled="locked || !targetCount" @click="run(targeted)">{{ $t('tester__start', { count: targetCount * limit }) }}</base-btn>
          </div>
        </footer>
      </div>
      <div v-else :key="page" class="scroll" :class="$style.panel" :inert="locked ? '' : null">
        <LxTesterSettings v-if="page === 'settings'" @run="run" />
        <LxTesterConfigure v-else-if="page === 'configure'" @close="back" />
        <LxTesterDetail v-else-if="current" :api="current" @run="run" @remove="run(remove)" @target="openTarget" />
      </div>
      <div v-if="dragging" :class="$style.overlay">{{ $t('tester__drop') }}</div>
    </main>
  </material-modal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from '@common/utils/vueTools'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from '@common/utils/vueRouter'
import { sizeFormate } from '@common/utils/common'
import { readFile } from '@common/utils/nodejs'
import { useI18n } from '@root/lang'
import { importUserApi, removeUserApi } from '@renderer/utils/ipc'
import { collectDroppedFiles } from '@renderer/utils/dropImport'
import { userApi } from '@renderer/store'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { parseApiSources } from '@renderer/core/apiSource'
import { enabled, loadRecords, platforms, startQuick, stopQuick, supports, tester } from '@renderer/core/sourceTester'
import { dialog } from '@renderer/plugins/Dialog'
import { apiLabel, apiStatus, confirmTester } from './lxTesterUi'
import LxTesterMatrix from './LxTesterMatrix.vue'
import LxTesterPriority from './LxTesterPriority.vue'
import LxTesterDetail from './LxTesterDetail.vue'
import LxTesterSettings from './LxTesterSettings.vue'
import LxTesterConfigure from './LxTesterConfigure.vue'

const props = defineProps({ modelValue: Boolean })
const emit = defineEmits(['update:modelValue'])
const t = useI18n()
const page = ref('sources')
const currentId = ref('')
const current = computed(() => userApi.list.find(api => api.id === currentId.value))
const targets = ref({})
const limit = ref(1)
const selectedTargets = computed(() => Object.fromEntries(platforms.map(source => [source,
  (targets.value[source] || []).filter(id => supports(id, source)),
])))
const targetCount = computed(() => Object.values(selectedTargets.value).reduce((n, ids) => n + ids.length, 0))
const serial = computed(() => appSetting['tester.serial'])
const busy = ref(false)
const dragDepth = ref(0)
const locked = computed(() => busy.value || tester.running)
const unavailable = computed(() => userApi.list.filter(api => !platforms.some(source => supports(api.id, source) || enabled(api.id, source))))
const statusText = id => apiStatus(id) === 'success' ? t('tester__unsupported') : t('setting__basic_source_status_' + apiStatus(id))
const limitedNames = computed(() => tester.limited.map(key => {
  const [id, source] = key.split(':')
  const api = userApi.list.find(api => api.id === id)
  return api && `${api.name} (${source.toUpperCase()})`
}).filter(Boolean).join(', '))

let disposed = false
const active = () => !disposed && props.modelValue && appSetting['common.sourceTester']
const run = async action => {
  if (!active() || locked.value) return
  busy.value = true
  try {
    await action(active)
  } catch {
    if (active()) await dialog(t('tester__failed'))
  } finally {
    busy.value = false
  }
}
const openDetail = id => {
  if (locked.value) return
  currentId.value = id
  page.value = 'details'
}
const openTarget = (id, platform) => {
  if (locked.value) return
  targets.value = id ? Object.fromEntries(platforms
    .filter(source => (!platform || platform === source) && supports(id, source))
    .map(source => [source, [id]])) : {}
  limit.value = 1
  page.value = 'target'
}
const back = () => {
  if (page.value === 'target' && current.value) {
    page.value = 'details'
    return
  }
  currentId.value = ''
  page.value = 'sources'
}
const close = () => {
  if (locked.value) return
  if (page.value !== 'sources') back()
  else emit('update:modelValue', false)
}
const canLeave = () => !props.modelValue || !locked.value
onBeforeRouteLeave(canLeave)
onBeforeRouteUpdate(canLeave)
onBeforeUnmount(() => {
  disposed = true
  if (tester.running) stopQuick()
})
watch(() => props.modelValue, show => {
  if (!show) {
    if (tester.running) stopQuick()
    return
  }
  currentId.value = ''
  back()
  dragDepth.value = 0
  void run(loadRecords)
}, { immediate: true, flush: 'sync' })

const launch = async scope => {
  if (!serial.value && appSetting['tester.full']) {
    const prompt = scope ? t('tester__target_traffic', { count: targetCount.value * scope.limit }) : t('tester__traffic')
    if (!await confirmTester(prompt)) return
  }
  if (!active()) return
  currentId.value = ''
  page.value = 'sources'
  // 开始后由 running 锁定，停止时无需等待已发出的脚本请求返回。
  void startQuick(scope).catch(() => { if (active()) void dialog(t('tester__phase_error')) })
}
const quick = async() => launch()
const targeted = async() => {
  if (!targetCount.value) return
  await launch({ targets: selectedTargets.value, limit: limit.value })
}
const remove = async() => {
  const api = current.value
  if (!api || !await confirmTester(t('tester__remove', { name: apiLabel(api) })) || !active()) return
  const list = await removeUserApi([api.id])
  const ids = parseApiSources()
  const changes = {}
  if (ids.includes(api.id)) changes['common.apiSources'] = JSON.stringify(ids.filter(id => id !== api.id))
  if (appSetting['common.apiSource'] === api.id) changes['common.apiSource'] = 'temp'
  if (Object.keys(changes).length) updateSetting(changes)
  userApi.list = list
  back()
  await loadRecords()
}

// 仅处理系统文件拖放。优先级行内 Sortable 的文本拖动必须继续冒泡。
const canDrop = computed(() => !locked.value && page.value === 'sources')
const dragging = computed(() => canDrop.value && dragDepth.value > 0)
const isFileDrag = event => event.dataTransfer?.types.includes('Files')
const enter = event => {
  if (!isFileDrag(event)) return
  event.preventDefault()
  dragDepth.value++
}
const leave = event => {
  if (isFileDrag(event) && dragDepth.value) dragDepth.value--
}
const dragOver = event => {
  if (!isFileDrag(event)) return
  event.preventDefault()
  event.dataTransfer.dropEffect = canDrop.value ? 'copy' : 'none'
}
const drop = event => {
  dragDepth.value = 0
  if (!isFileDrag(event)) return
  event.preventDefault()
  event.stopPropagation()
  if (!canDrop.value) return
  const { paths, inline } = collectDroppedFiles(event, /\.(?:js|cjs|mjs)$/i)
  const files = [...paths, ...inline]
  const total = event.dataTransfer.files.length
  void run(async() => {
    if (!files.length) return dialog(t('tester__drop'))
    if (!await confirmTester(t('tester__trust', { count: files.length }))) return
    let count = 0
    let list
    for (const file of files) {
      if (!active()) break
      try {
        const script = typeof file === 'string' ? (await readFile(file)).toString() : await file.text()
        list = (await importUserApi(script)).apiList
        count++
      } catch {
        // 错误可能包含脚本原文或私有配置，只汇报计数。
      }
    }
    if (list) userApi.list = list
    if (active()) await dialog(t('tester__import_result', { count, failed: total - count }))
  })
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main, .sources {
  display: flex;
  flex: auto;
  flex-direction: column;
  min-height: 0;
  gap: 8px;
}
.main {
  padding: 10px 15px 13px;
  color: var(--color-font);
  font-size: 14px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  button:focus-visible { outline: 1px solid currentColor; outline-offset: -2px; }
  button:has(> svg) { line-height: 0; }
}
.header, .footer, .platforms, .unavailable {
  display: flex;
  align-items: center;
  gap: 8px;
}
.header {
  flex-wrap: wrap;
  padding-bottom: 6px;
  border-bottom: var(--color-list-header-border-bottom);
  h2 { font-size: 16px; font-weight: 600; flex: auto; }
  span { color: var(--color-font-label); font-size: 12px; }
}
.buttons {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 12px;
}
.list, .panel {
  min-height: 0;
  flex: auto;
  overscroll-behavior: contain;
}
.panel { position: relative; padding-right: 6px; }
.unavailable, .platforms { flex-wrap: wrap; }
.unavailable { margin-top: 8px; }
.footer {
  justify-content: space-between;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: var(--color-list-header-border-bottom);
  button { flex: none; }
  > .buttons:last-child { margin-left: auto; }
  > .progress, > .hint { flex: 1 1 235px; min-width: 0; }
}
.targetFooter { padding: 10px 4px 0; }
.hint, .drop, .progress, .notice { font-size: 12px; }
.hint, .drop, .platforms { color: var(--color-font-label); }
.progress { font-variant-numeric: tabular-nums; }
.meter {
  margin: 5px 0;
  height: 4px;
  border-radius: @radius-progress-border;
  overflow: hidden;
  background: var(--color-primary-alpha-900);
  span { display: block; height: 100%; background: var(--color-primary); transition: width @transition-fast; }
}
.notice {
  padding-left: 8px;
  border-left: 3px solid var(--color-badge-tertiary);
  max-height: 4.5em;
  overflow: auto;
}
.empty, .drop {
  border: 1px dashed var(--color-primary-alpha-500);
  border-radius: @radius-border;
  padding: 5px 10px;
  text-align: center;
}
.empty, .overlay {
  display: flex;
  flex: auto;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 10px;
}
.empty { overflow: auto; svg { font-size: 24px; color: var(--color-primary); } }
.dragging { background-color: var(--color-primary-background-hover); }
.overlay {
  position: absolute;
  inset: 18px 0 0;
  background-color: var(--color-content-background);
  color: var(--color-primary-font);
  box-shadow: inset 0 0 0 2px var(--color-primary-alpha-500);
  pointer-events: none;
  z-index: 3;
}
</style>
