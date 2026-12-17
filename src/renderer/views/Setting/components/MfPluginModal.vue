<template lang="pug">
material-modal(:show="modelValue" bg-close teleport="#view" @close="handleClose")
  //- 🌟 支持把插件文件（.js）/订阅文件（.json）直接拖入窗口导入
  main.scroll(:class="$style.main" @dragenter.prevent="handleDragEnter" @dragover.prevent="handleDragOver" @dragleave.prevent="handleDragLeave" @drop.prevent="handleDrop")
    h2 {{ $t('mf_plugin__title') }}
    //- 🌟 第二页：订阅导入（本地/在线导入订阅文件，逐个下载安装其中的插件）
    div(:class="$style.tabs")
      button(type="button" :class="[$style.tab, {[$style.tabActive]: activeTab == 'plugin'}]" @click="activeTab = 'plugin'") {{ $t('mf_plugin__tab_plugin') }}
      button(type="button" :class="[$style.tab, {[$style.tabActive]: activeTab == 'subscribe'}]" @click="activeTab = 'subscribe'") {{ $t('mf_plugin__tab_subscribe') }}
    template(v-if="activeTab == 'plugin'")
      ul.scroll(v-if="pluginList.length" :class="$style.content")
        li(v-for="plugin in pluginList" :key="plugin.id" :class="[$style.listItem, {[$style.active]: plugin.enabled !== false}]")
          div(:class="$style.listLeft")
            h3
              | {{ plugin.name || plugin.platform }}
              span(v-if="plugin.version") v{{ plugin.version }}
              span(v-if="plugin.name && plugin.name != plugin.platform") {{ plugin.platform }}
            p(v-if="plugin.sourceUrl") {{ plugin.sourceUrl }}
            div
              base-checkbox(:id="`mf_plugin_alert_${plugin.id}`" :model-value="plugin.allowShowUpdateAlert !== false" :class="$style.checkbox" :label="$t('mf_plugin__allow_show_update_alert')" @update:model-value="handleChangeAllowUpdateAlert(plugin, $event)")
          base-btn(v-if="hasOptions(plugin)" :class="$style.configBtn" min outline :disabled="importing || configBusy" @click.stop="openConfig(plugin)") {{ $t('mf_plugin__btn_config') }}
          base-btn(:class="$style.listBtn" outline :aria-label="$t('mf_plugin__btn_remove')" @click.stop="handleRemove(plugin)")
            svg(v-once version="1.1" xmlns="http://www.w3.org/2000/svg" xlink="http://www.w3.org/1999/xlink" viewBox="0 0 212.982 212.982" space="preserve")
              use(xlink:href="#icon-delete")
      div(v-else :class="$style.content")
        div(:class="$style.noitem") {{ $t('mf_plugin__noitem') }}
      div(v-if="isDragging" :class="$style.dropHint") {{ $t('mf_plugin__drop_tip') }}
      div(:class="$style.note")
        p {{ $t('mf_plugin__note') }}
      div(:class="$style.footer")
        base-btn(:class="$style.footerBtn" :disabled="importing" @click="handleShowOnlineImport('plugin')") {{ $t('mf_plugin__btn_import_online') }}
        base-btn(:class="$style.footerBtn" :disabled="importing" @click="handleImportLocal") {{ $t('mf_plugin__btn_import') }}
    template(v-else)
      div(:class="[$style.content, $style.subscribeContent]")
        p(:class="$style.subscribeTip") {{ $t('mf_plugin__subscribe_tip') }}
        div.scroll(v-if="subscribeResults.length" :class="$style.subscribeResults")
          div(v-for="(result, index) in subscribeResults" :key="index" :class="$style.subscribeResultItem")
            span(:class="[$style.resultMark, result.success ? $style.resultOk : $style.resultFail]") {{ result.success ? '✓' : '✕' }}
            span(:class="$style.resultName") {{ result.name || result.url }}
            span(v-if="result.success && result.info" :class="$style.resultVersion") v{{ result.info.version }}
            span(v-else-if="!result.success" :class="$style.resultMsg") {{ result.msg }}
      div(v-if="isDragging" :class="$style.dropHint") {{ $t('mf_plugin__drop_tip') }}
      div(:class="$style.note")
        p {{ $t('mf_plugin__note') }}
      div(:class="$style.footer")
        base-btn(:class="$style.footerBtn" :disabled="importing" @click="handleShowOnlineImport('subscribe')") {{ $t('mf_plugin__btn_import_online') }}
        base-btn(:class="$style.footerBtn" :disabled="importing" @click="handleImportSubscribeLocal") {{ $t('mf_plugin__btn_import') }}
//- 🌟 在线导入弹窗（插件链接 / 订阅链接共用）
material-modal(:show="isShowOnlineImportModal" teleport="#view" @close="isShowOnlineImportModal = false" @after-enter="$refs.urlInput.focus()")
  main(:class="$style.onlineMain")
    h2 {{ onlineImportMode == 'subscribe' ? $t('mf_plugin__subscribe_online_title') : $t('mf_plugin__import_online_title') }}
    base-input(
      ref="urlInput"
      v-model="onlineUrl"
      :class="$style.onlineInput"
      type="url"
      :placeholder="onlineImportMode == 'subscribe' ? $t('mf_plugin__subscribe_online_input_tip') : $t('mf_plugin__import_online_input_tip')"
      @submit="handleOnlineImportSubmit")
    div(:class="$style.onlineFooter")
      base-btn(:class="$style.onlineBtn" @click="isShowOnlineImportModal = false") {{ $t('btn_close') }}
      base-btn(:class="$style.onlineBtn" :disabled="importing" @click="handleOnlineImportSubmit") {{ importing ? $t('mf_plugin__input_loading') : $t('mf_plugin__input_confirm') }}

material-modal(:show="showConfig" teleport="#view" @close="closeConfig" @after-leave="clearConfig")
  main(v-if="config" :class="$style.onlineMain")
    h2 {{ $t('mf_plugin__btn_config') }} · {{ config.title }}
    div.scroll(:class="$style.configFields")
      label(v-for="field in config.fields" :key="field.key" :class="$style.configField")
        span {{ field.name || field.key }}
        small(v-if="field.hint") {{ field.hint }}
        base-input(
          v-model="field.value"
          :type="field.type == 'password' ? 'password' : 'text'"
          :placeholder="field.key"
          :trim="false"
          :auto-paste="false"
          :disabled="configBusy"
          autocomplete="off"
          spellcheck="false")
    div(:class="$style.onlineFooter")
      base-btn(:class="$style.onlineBtn" :disabled="configBusy" @click="closeConfig") {{ $t('btn_cancel') }}
      base-btn(:class="$style.onlineBtn" :disabled="configBusy" @click="saveConfig") {{ $t('btn_save') }}
</template>

<script>
import { computed, ref } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting } from '@renderer/store/setting'
import { showSelectDialog } from '@renderer/utils/ipc'
import { collectDroppedFiles } from '@renderer/utils/dropImport'
import { readFile } from '@common/utils/nodejs'
import { dialog } from '@renderer/plugins/Dialog'
import {
  bliveState,
  getMfPluginVariables,
  setMfPluginVariables,
  importMfPluginCode,
  importMfPluginOnline,
  importMfSubscribeOnline,
  importMfSubscribeText,
  removeMfPlugin,
  setMfPluginAllowUpdateAlert,
} from '@renderer/store/blive'

export default {
  props: {
    modelValue: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const t = useI18n()

    const activeTab = ref('plugin')
    const importing = ref(false)
    const subscribeResults = ref([])
    const isShowOnlineImportModal = ref(false)
    const onlineImportMode = ref('plugin')
    const onlineUrl = ref('')

    // 🌟 拖入窗口导入：dragDepth 用于抵消子元素冒泡导致的 dragleave 抖动
    const isDragging = ref(false)
    let dragDepth = 0
    const handleDragEnter = () => {
      dragDepth++
      isDragging.value = true
    }
    const handleDragOver = () => {
      isDragging.value = true
    }
    const handleDragLeave = () => {
      if (--dragDepth <= 0) {
        dragDepth = 0
        isDragging.value = false
      }
    }

    // 插件列表直接读设置项，导入/删除后设置更新会自动刷新
    const pluginList = computed(() => {
      try {
        const list = JSON.parse(appSetting['blive.mfPlugins'])
        return Array.isArray(list) ? list : []
      } catch {
        return []
      }
    })

    const showConfig = ref(false)
    const configBusy = ref(false)
    const config = ref(null)
    const hasOptions = (plugin) => {
      const loaded = bliveState.mfPlugins.find(p => p.id == plugin.id)
      // 旧版插件列表缺少字段信息时，允许用户按需读取。
      return (loaded?.userVariables ?? plugin.userVariables)?.length !== 0
    }
    const openConfig = async(plugin) => {
      if (configBusy.value) return
      configBusy.value = true
      try {
        const fields = await getMfPluginVariables(plugin.id)
        if (!props.modelValue || !pluginList.value.some(p => p.id == plugin.id)) return
        if (!fields.length) {
          void dialog(t('mf_plugin__config_empty'))
          return
        }
        config.value = { id: plugin.id, title: plugin.platform, fields }
        showConfig.value = true
      } catch {
        void dialog(t('mf_plugin__config_load_error'))
      } finally {
        configBusy.value = false
      }
    }
    const closeConfig = () => {
      if (!configBusy.value) showConfig.value = false
    }
    const clearConfig = () => {
      if (!showConfig.value) config.value = null
    }
    const saveConfig = async() => {
      if (!config.value || configBusy.value) return
      configBusy.value = true
      try {
        const { id, fields } = config.value
        const values = Object.fromEntries(fields.map(field => [field.key, field.value]))
        await setMfPluginVariables(id, values)
        showConfig.value = false
      } catch {
        void dialog(t('mf_plugin__config_save_error'))
      } finally {
        configBusy.value = false
      }
    }

    const handleClose = () => {
      closeConfig()
      emit('update:modelValue', false)
    }

    const handleChangeAllowUpdateAlert = (plugin, enable) => {
      setMfPluginAllowUpdateAlert(plugin.id, enable)
    }

    const handleRemove = async(plugin) => {
      const confirmed = await dialog.confirm({
        message: t('mf_plugin__remove_tip', { name: plugin.name || plugin.platform }),
        cancelButtonText: t('cancel_button_text_2'),
        confirmButtonText: t('confirm_button_text'),
      })
      if (!confirmed) return
      await removeMfPlugin(plugin.id)
    }

    // 批量导入插件：逐个导入，单个失败（含同名冲突选择取消）不影响其余文件
    const importPluginFiles = async(sources) => {
      let ok = 0
      const failures = []
      for (const source of sources) {
        try {
          const code = typeof source == 'string' ? (await readFile(source)).toString() : source.code
          const name = typeof source == 'string' ? source : source.name
          const importResult = await importMfPluginCode(code)
          if (importResult.success) ok++
          // 🌟 任务3：同名冲突弹窗中选择"取消"不弹失败提示
          else if (importResult.msg != 'canceled') failures.push(`${name}: ${importResult.msg ?? ''}`)
        } catch (err) {
          failures.push(`${typeof source == 'string' ? source : source.name}: ${err.message}`)
        }
      }
      if (ok > 1) void dialog(t('mf_plugin__import_multi_success', { count: ok }))
      if (failures.length) void dialog(t('mf_plugin__import_failed', { message: failures.join('\n') }))
      return ok
    }

    // 本地导入插件（js 文件，支持多选）
    const handleImportLocal = async() => {
      const result = await showSelectDialog({
        title: t('mf_plugin__import_file'),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'MusicFree Plugin', extensions: ['js'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })
      if (result.canceled || !result.filePaths?.length) return
      importing.value = true
      try {
        await importPluginFiles(result.filePaths)
      } finally {
        importing.value = false
      }
    }

    // 批量导入订阅文件：逐个解析，导入结果合并展示
    const importSubscribeFiles = async(sources) => {
      const results = []
      for (const source of sources) {
        try {
          const text = typeof source == 'string' ? (await readFile(source)).toString() : source.text
          results.push(...await importMfSubscribeText(text))
        } catch (err) {
          results.push({ success: false, name: typeof source == 'string' ? source : source.name, msg: err.message })
        }
      }
      subscribeResults.value = results
      if (results.length) {
        void dialog(t('mf_plugin__subscribe_result', {
          success: results.filter(r => r.success).length,
          failed: results.filter(r => !r.success).length,
        }))
      }
      return results
    }

    // 本地导入订阅文件（json，支持多选）
    const handleImportSubscribeLocal = async() => {
      const result = await showSelectDialog({
        title: t('mf_plugin__subscribe_file'),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Subscription File', extensions: ['json'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })
      if (result.canceled || !result.filePaths?.length) return
      importing.value = true
      try {
        await importSubscribeFiles(result.filePaths)
      } catch (err) {
        void dialog(t('mf_plugin__subscribe_import_failed', { message: err.message }))
      } finally {
        importing.value = false
      }
    }

    // 🌟 拖入窗口导入：按当前标签页决定解析插件文件还是订阅文件
    const handleDrop = async(event) => {
      dragDepth = 0
      isDragging.value = false
      if (importing.value) return
      const isSubscribe = activeTab.value == 'subscribe'
      const { paths, inline } = collectDroppedFiles(event, isSubscribe ? /\.json$/i : /\.(js|cjs|mjs)$/i)
      if (!paths.length && !inline.length) return
      // 无路径的文件（如从压缩包拖出）只能读内容，按目标类型包装成文本导入
      const texts = await Promise.all(inline.map(async file => file.text()))
      importing.value = true
      try {
        if (isSubscribe) {
          await importSubscribeFiles(paths.concat(texts.map((text, i) => ({ name: inline[i].name, text }))))
        } else {
          await importPluginFiles(paths.concat(texts.map((code, i) => ({ name: inline[i].name, code }))))
        }
      } finally {
        importing.value = false
      }
    }

    const handleShowOnlineImport = (mode) => {
      onlineImportMode.value = mode
      onlineUrl.value = ''
      isShowOnlineImportModal.value = true
    }

    const handleOnlineImportSubmit = async() => {
      const url = onlineUrl.value.trim()
      if (!/^https?:\/\//.test(url)) {
        onlineUrl.value = ''
        return
      }
      importing.value = true
      try {
        if (onlineImportMode.value == 'subscribe') {
          const results = await importMfSubscribeOnline(url)
          subscribeResults.value = results
          isShowOnlineImportModal.value = false
          void dialog(t('mf_plugin__subscribe_result', {
            success: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
          }))
        } else {
          const result = await importMfPluginOnline(url)
          if (result.success) {
            isShowOnlineImportModal.value = false
          } else if (result.msg != 'canceled') {
            // 🌟 任务3：同名冲突弹窗中选择"取消"不弹失败提示
            void dialog(t('mf_plugin__import_failed', { message: result.msg ?? '' }))
          }
        }
      } catch (err) {
        void dialog(onlineImportMode.value == 'subscribe'
          ? t('mf_plugin__subscribe_import_failed', { message: err.message })
          : t('mf_plugin__import_failed', { message: err.message }))
      } finally {
        importing.value = false
      }
    }

    return {
      activeTab,
      importing,
      subscribeResults,
      isShowOnlineImportModal,
      onlineImportMode,
      onlineUrl,
      pluginList,
      config,
      configBusy,
      showConfig,
      hasOptions,
      openConfig,
      closeConfig,
      clearConfig,
      saveConfig,
      isDragging,
      handleDragEnter,
      handleDragOver,
      handleDragLeave,
      handleDrop,
      handleClose,
      handleChangeAllowUpdateAlert,
      handleRemove,
      handleImportLocal,
      handleImportSubscribeLocal,
      handleShowOnlineImport,
      handleOnlineImportSubmit,
    }
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  padding: 15px 8px;
  max-width: 550px;
  min-width: 320px;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  h2 {
    font-size: 16px;
    color: var(--color-font);
    line-height: 1.3;
    text-align: center;
  }
}

.tabs {
  display: flex;
  flex-flow: row nowrap;
  margin: 12px 7px 0;
  border-bottom: 1px solid var(--color-primary-light-100-alpha-700);
}
.tab {
  flex: none;
  border: none;
  background: none;
  cursor: pointer;
  padding: 6px 14px;
  font-size: 14px;
  color: var(--color-font-label);
  border-bottom: 2px solid transparent;
  transition: color .2s ease, border-color .2s ease;
  &:hover {
    color: var(--color-font);
  }
}
.tabActive {
  color: var(--color-primary-font-active);
  border-bottom-color: var(--color-primary-font-active);
}

.checkbox {
  margin-top: 3px;
  font-size: 14px;
  opacity: .86;
}

.content {
  flex: auto;
  min-height: 80px;
  max-height: 100%;
  margin-top: 15px;
  padding: 0 7px;
}
.listItem {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  transition: background-color 0.2s ease;
  padding: 15px 10px;
  border-radius: @radius-border;
  &:hover {
    background-color: var(--color-primary-background-hover);
  }
  &.active {
    background-color: var(--color-primary-background-active);
  }
  h3 {
    font-size: 15px;
    color: var(--color-font);
    word-break: break-all;
    span {
      font-size: 12px;
      color: var(--color-font-label);
      margin-left: 6px;
    }
  }
  p {
    margin-top: 5px;
    font-size: 12px;
    color: var(--color-font-label);
    word-break: break-all;
  }
}
.noitem {
  height: 100px;
  font-size: 18px;
  color: var(--color-font-label);
  display: flex;
  justify-content: center;
  align-items: center;
}
.listLeft {
  flex: auto;
  min-width: 0;
  display: flex;
  flex-flow: column nowrap;
  justify-content: center;
}
.configBtn {
  flex: none;
  height: 30px;
  margin: 0 8px;
}
.configFields {
  min-height: 0;
  max-height: 50vh;
  padding: 0 5px;
}
.configField {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 14px;
  color: var(--color-font);
  overflow-wrap: anywhere;
  small {
    font-size: 12px;
    color: var(--color-font-label);
    white-space: pre-wrap;
  }
  + .configField {
    margin-top: 12px;
  }
}
.listBtn {
  flex: none;
  height: 30px;
  width: 30px;
  padding: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  svg {
    width: 60%;
  }
}

.subscribeContent {
  display: flex;
  flex-flow: column nowrap;
  min-height: 120px;
}
.subscribeTip {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-font-label);
}
.subscribeResults {
  flex: auto;
  min-height: 0;
  max-height: 220px;
  margin-top: 10px;
  overflow-y: auto;
}
.subscribeResultItem {
  display: flex;
  flex-flow: row nowrap;
  align-items: baseline;
  gap: 6px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--color-font);
}
.resultMark {
  flex: none;
  font-weight: bold;
}
.resultOk {
  color: var(--color-primary);
}
.resultFail {
  color: var(--color-btn-hide);
}
.resultName {
  flex: none;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.resultVersion {
  flex: none;
  font-size: 12px;
  color: var(--color-font-label);
}
.resultMsg {
  flex: auto;
  min-width: 0;
  font-size: 12px;
  color: var(--color-font-label);
  word-break: break-all;
}

// 🌟 拖入文件时的提示条
.dropHint {
  margin: 15px 7px 0;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--color-primary);
  border: 1px dashed var(--color-primary);
  border-radius: @radius-border;
  text-align: center;
}

.note {
  padding: 0 7px;
  margin-top: 15px;
  font-size: 12px;
  line-height: 1.25;
  color: var(--color-font);
  p {
    + p {
      margin-top: 5px;
    }
  }
}
.footer {
  padding: 0 7px;
  margin-top: 15px;
  display: flex;
  flex-flow: row nowrap;
}
.footerBtn {
  flex: auto;
  height: 36px;
  line-height: 36px;
  padding: 0 10px !important;
  width: 150px;
  .mixin-ellipsis-1();
  + .footerBtn {
    margin-left: 15px;
  }
}

.onlineMain {
  padding: 0 15px;
  width: 450px;
  min-width: 280px;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  h2 {
    font-size: 13px;
    color: var(--color-font);
    line-height: 1.3;
    word-break: break-all;
    padding: 15px 0 8px;
  }
}
.onlineInput {
  padding: 8px 8px;
}
.onlineFooter {
  margin: 20px 0 15px auto;
}
.onlineBtn {
  min-width: 70px;
  + .onlineBtn {
    margin-left: 10px;
  }
}
</style>
