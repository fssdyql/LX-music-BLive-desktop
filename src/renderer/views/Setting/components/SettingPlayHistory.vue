<template lang="pug">
dt#play_history {{ $t('setting__play_history') }}
dd
  .gap-top
    base-checkbox(id="setting_play_history_enable" :model-value="appSetting['playHistory.enable']" :label="$t('setting__play_history_enable')" @update:model-value="updateSetting({'playHistory.enable': $event})")
  .p.small {{ $t('setting__play_history_enable_tip') }}
  .gap-top(:class="$style.summary")
    span {{ $t('setting__play_history_count', { count: playHistoryRecords.length }) }}
    span {{ $t('setting__play_history_duration', { duration: formatDuration(totalPlayDurationMs) }) }}
  .gap-top(:class="$style.actions")
    base-btn(min @click="exportRecords") {{ $t('setting__play_history_export') }}
    base-btn(min @click="chooseImport") {{ $t('setting__play_history_import') }}
    base-btn(min @click="confirmClear") {{ $t('setting__play_history_clear') }}
    input(ref="fileInput" type="file" accept=".json,.lxplayhistory" hidden @change="handleImport")
dd
  h3 {{ $t('setting__play_history_recent') }}
  div(:class="$style.list")
    div(v-for="item in playHistoryRecords.slice(0, 200)" :key="item.recordId" :class="$style.item")
      div(:class="$style.music")
        strong {{ item.name }}
        span {{ item.singer }} · {{ item.source }} · {{ item.musicId }}
      div(:class="$style.meta")
        span {{ formatDate(item.startedAt) }}
        span {{ formatDuration(item.durationMs) }}
    p(v-if="!playHistoryRecords.length" :class="$style.empty") {{ $t('setting__play_history_empty') }}
</template>

<script setup lang="ts">
import { computed, ref } from '@common/utils/vueTools'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { playHistoryRecords, totalPlayDurationMs, clearPlayHistory, importPlayHistory, type PlayHistoryRecord } from '@renderer/store/playHistory'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'

const t = useI18n()
const fileInput = ref<HTMLInputElement | null>(null)
const formatDuration = (ms: number) => {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor(total % 3600 / 60)
  const s = total % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
const dateFormatter = computed(() => new Intl.DateTimeFormat(appSetting['common.langId'] ?? undefined, {
  dateStyle: 'short',
  timeStyle: 'medium',
}))
const formatDate = (time: number) => Number.isFinite(time) ? dateFormatter.value.format(time) : ''
const confirmClear = async() => {
  if (await dialog.confirm(t('setting__play_history_clear_confirm'))) clearPlayHistory()
}
const exportRecords = () => {
  const payload = { type: 'lx-play-history', version: 1, records: playHistoryRecords }
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `lx-play-history-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 10000)
}
const chooseImport = () => fileInput.value?.click()
const handleImport = async(event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const data = JSON.parse(await file.text()) as { records?: PlayHistoryRecord[] }
    if (!Array.isArray(data?.records)) throw new Error(t('setting__play_history_import_invalid'))
    const merge = await dialog.confirm({
      message: t('setting__play_history_import_mode'),
      confirmButtonText: t('setting__play_history_import_merge'),
      cancelButtonText: t('setting__play_history_import_replace'),
    })
    // 关闭选择框也会返回 false，不能据此直接覆盖现有记录。
    if (!merge && !(await dialog.confirm(t('setting__play_history_replace_confirm')))) return
    importPlayHistory(data.records, merge ? 'merge' : 'replace')
    void dialog(t('setting__play_history_import_success', { count: playHistoryRecords.length }))
  } catch (err) {
    const msg = err instanceof Error && !(err instanceof SyntaxError) ? err.message : t('setting__play_history_import_invalid')
    void dialog(t('setting__play_history_import_failed', { msg }))
  }
}
</script>

<style lang="less" module>
.summary, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.list { padding: 0 15px; }
.item { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 9px 0; border-bottom: var(--color-list-header-border-bottom); }
.music { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.music strong, .music span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.music span, .meta { color: var(--color-font-label); font-size: 12px; }
.meta { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
.empty { color: var(--color-font-label); padding: 20px 0; text-align: center; }
</style>
