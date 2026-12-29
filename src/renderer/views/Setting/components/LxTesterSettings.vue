<template>
  <div :class="$style.settings">
    <section v-for="key in visibleOptions" :key="key">
      <base-checkbox
        :id="'tester_' + key" :key="revision" :model-value="appSetting['tester.' + key]"
        :label="$t('tester__' + key)" @update:model-value="change(key, $event)"
      />
      <p>{{ $t('tester__' + key + '_help') }}</p>
    </section>
    <section>
      <h3>{{ $t('setting__backup') }} · JSON</h3>
      <p>{{ $t('tester__backup_tip') }}</p>
      <div :class="$style.actions">
        <base-btn min @click="$emit('run', exportBackup)">{{ $t('export') }}</base-btn>
        <base-btn min @click="$emit('run', restore)">{{ $t('import') }}</base-btn>
        <base-btn min @click="$emit('run', clear)">{{ $t('tester__clear') }}</base-btn>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from '@common/utils/vueTools'
import { useI18n } from '@root/lang'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { userApi } from '@renderer/store'
import { loadRecords, testData, tester } from '@renderer/core/sourceTester'
import { openSaveDir, showSelectDialog } from '@renderer/utils/ipc'
import { dialog } from '@renderer/plugins/Dialog'
import { confirmTester } from './lxTesterUi'

const emit = defineEmits(['run'])
const t = useI18n()
const revision = ref(0)
const visibleOptions = computed(() => appSetting['tester.serial'] ? ['serial'] : ['serial', 'listen', 'full', 'dedupe'])
const change = (key, value) => {
  const save = () => { updateSetting({ ['tester.' + key]: value }) }
  const needsConfirmation = (key === 'full' && value) || (appSetting['tester.full'] && (
    (key === 'listen' && value) || (key === 'serial' && !value)
  ))
  if (!needsConfirmation) {
    save()
    return
  }
  // base-checkbox 直接修改了原生 checked，等待确认时恢复原值。
  revision.value++
  emit('run', async active => {
    if (await confirmTester(t('tester__traffic')) && active()) save()
  })
}

const filters = [{ name: 'JSON', extensions: ['json'] }]
const exportBackup = async active => {
  const warning = tester.error ? `\n\n${t('tester__saved_only')}` : ''
  if (!await confirmTester(t('tester__privacy') + warning) || !active()) return
  const { canceled, filePath } = await openSaveDir({
    title: t('setting__backup_all_export_desc'),
    defaultPath: `lx-tester-${new Date().toISOString().slice(0, 10)}.json`,
    filters,
  })
  if (canceled || !filePath || !active()) return
  await testData({ action: 'export', path: filePath })
  await loadRecords()
  if (active()) await dialog(t('tester__saved'))
}
const restore = async active => {
  const { canceled, filePaths } = await showSelectDialog({
    title: t('setting__backup_all_import_desc'),
    properties: ['openFile'],
    filters,
  })
  if (canceled || !filePaths?.length || !active()) return
  const { token, added, matched, records, old, conflicts } = await testData({ action: 'preview', path: filePaths[0] })
  let restored = false
  try {
    const summary = t('tester__preview', { added, matched, records, conflicts })
    if (!active() || !await confirmTester(`${summary}\n\n${t('tester__restore_trust')}`)) return
    if (old && (!active() || !await confirmTester(t('tester__old')))) return
    if (!active()) return
    userApi.list = await testData({ action: 'restore', token })
    restored = true
    await loadRecords()
    if (active()) await dialog(t('tester__restored'))
  } finally {
    if (!restored) await testData({ action: 'discard', token })
  }
}
const clear = async active => {
  if (!await confirmTester(t('tester__clear_confirm')) || !active()) return
  await testData({ action: 'clear' })
  await loadRecords()
  if (active()) await dialog(t('tester__cleared'))
}
</script>

<style lang="less" module>
.settings {
  section { padding: 9px 0; border-top: var(--color-list-header-border-bottom); }
  p { color: var(--color-font-label); font-size: 12px; margin-top: 4px; }
  h3 { font-size: 14px; }
}
.actions { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; }
</style>
