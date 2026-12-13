<template lang="pug">
material-modal(:show="modelValue" bg-close teleport="#view" @close="handleClose")
  //- 🌟 支持把音源文件直接拖进窗口导入
  main.scroll(:class="$style.main" @dragenter.prevent="handleDragEnter" @dragover.prevent="handleDragOver" @dragleave.prevent="handleDragLeave" @drop.prevent="handleDrop")
    h2 {{ $t('user_api__title') }}
    div(:class="[$style.dropZone, {[$style.dropping]: isDragging}]")
      ul.scroll(v-if="apiList.length" :class="$style.content")
        li(v-for="(api, index) in visibleApiList" :key="api.id" :class="[$style.listItem, {[$style.active]: enabledApiIds.includes(api.id)}]")
          div(:class="$style.listLeft")
            h3
              | {{ api.name }}
              span(v-if="api.version") {{ /^\d/.test(api.version) ? `v${api.version}` : api.version }}
              span(v-if="api.author") {{ api.author }}
            p {{ api.description }}
            div
              base-checkbox(:id="`user_api_${api.id}`" v-model="api.allowShowUpdateAlert" :class="$style.checkbox" :label="$t('user_api__allow_show_update_alert')" @change="handleChangeAllowUpdateAlert(api, $event)")
          base-btn(:class="$style.listBtn" outline :aria-label="$t('user_api__btn_remove')" @click.stop="handleRemove(index)")
            svg(v-once version="1.1" xmlns="http://www.w3.org/2000/svg" xlink="http://www.w3.org/1999/xlink" viewBox="0 0 212.982 212.982" space="preserve")
              use(xlink:href="#icon-delete")
      div(v-else :class="$style.content")
        div(:class="$style.noitem") {{ $t('user_api__noitem') }}
      div(v-if="isDragging" :class="$style.dropHint") {{ $t('setting__user_api_drop_tip') }}
    //- 🌟 超过 10 个时折叠后续音源，避免列表过长
    div(v-if="collapsedCount > 0" :class="$style.collapseBar")
      base-btn.btn(min @click="showAll = !showAll") {{ showAll ? $t('setting__user_api_expand') : $t('setting__user_api_collapsed', { count: collapsedCount }) }}
    div(:class="$style.note")
      p(:class="[$style.ruleLink]")
        | {{ $t('user_api__readme') }}
        span.hover.underline(aria-label="https://lxmusic.toside.cn/desktop/custom-source" @click="handleOpenUrl('https://lyswhut.github.io/lx-music-doc/desktop/custom-source')") FAQ
      p {{ $t('user_api__note') }}
    div(:class="$style.footer")
      base-btn(:class="$style.footerBtn" @click="isShowOnlineImportModal = true") {{ $t('user_api__btn_import_online') }}
      base-btn(:class="$style.footerBtn" @click="handleImport") {{ $t('user_api__btn_import') }}
      //- base-btn(:class="$style.footerBtn" @click="handleExport") {{ $t('user_api__btn_export') }}
    UserApiOnlineImportModal(v-model:show="isShowOnlineImportModal" @import="handleOnlineImport")
</template>

<script>
import { importUserApi, removeUserApi, showSelectDialog, setAllowShowUserApiUpdateAlert } from '@renderer/utils/ipc'
import { collectDroppedFiles } from '@renderer/utils/dropImport'
import { readFile } from '@common/utils/nodejs'
import { openUrl } from '@common/utils/electron'
import { userApi } from '@renderer/store'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { computed, ref } from '@common/utils/vueTools'
import { dialog } from '@renderer/plugins/Dialog'

import UserApiOnlineImportModal from './UserApiOnlineImportModal.vue'

export default {
  components: {
    UserApiOnlineImportModal,
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:modelValue'],
  setup() {
    const isShowOnlineImportModal = ref(false)
    const apiList = computed(() => userApi.list)
    // 🌟 多选：已启用的自定义源（插件）id 列表
    const enabledApiIds = computed(() => {
      try {
        const ids = JSON.parse(appSetting['common.apiSources'])
        return Array.isArray(ids) ? ids : []
      } catch {
        return []
      }
    })

    // 🌟 导入数量不再限制；超过 10 个时先折叠后面的，可展开查看
    const showAll = ref(false)
    const COLLAPSE_AFTER = 10
    const collapsedCount = computed(() => showAll.value ? 0 : Math.max(0, apiList.value.length - COLLAPSE_AFTER))
    const visibleApiList = computed(() => showAll.value ? apiList.value : apiList.value.slice(0, COLLAPSE_AFTER))

    // 🌟 拖入窗口导入
    const isDragging = ref(false)
    let dragDepth = 0
    const handleDragEnter = () => {
      dragDepth++
      isDragging.value = true
    }
    const handleDragOver = () => {
      isDragging.value = true
    }
    const resetDrag = () => {
      dragDepth = 0
      isDragging.value = false
    }
    const handleDragLeave = () => {
      if (--dragDepth <= 0) resetDrag()
    }

    return {
      userApi,
      apiList,
      appSetting,
      enabledApiIds,
      isShowOnlineImportModal,
      showAll,
      collapsedCount,
      visibleApiList,
      isDragging,
      handleDragEnter,
      handleDragOver,
      handleDragLeave,
      resetDrag,
    }
  },
  methods: {
    async handleOnlineImport(script) {
      try {
        await this.importUserApi(script)
      } catch (err) {
        void dialog(this.$t('user_api_import__failed', { message: err.message }))
      }
    },
    async importUserApi(script) {
      return importUserApi(script).then(({ apiList }) => {
        userApi.list = apiList
      })
    },
    // 🌟 逐个导入多个文件，单个失败不影响其余文件
    async importFiles(filePaths) {
      let ok = 0
      const failures = []
      for (const file of filePaths) {
        try {
          const script = typeof file == 'string' ? (await readFile(file)).toString() : await file.text()
          await this.importUserApi(script)
          ok++
        } catch (err) {
          failures.push(`${typeof file == 'string' ? file : file.name}: ${err.message}`)
        }
      }
      if (ok > 1) void dialog(this.$t('user_api_import_multi__success', { count: ok }))
      if (failures.length) void dialog(this.$t('user_api_import__failed', { message: failures.join('\n') }))
      return ok
    },
    handleImport() {
      void showSelectDialog({
        title: this.$t('user_api__import_file'),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'LX API File', extensions: ['js'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      }).then(async result => {
        if (result.canceled || !result.filePaths?.length) return
        await this.importFiles(result.filePaths)
      })
    },
    // 🌟 拖拽导入：没有文件路径时（如从压缩包直接拖）退回读取 File 对象
    async handleDrop(event) {
      this.resetDrag()
      const { paths, inline } = collectDroppedFiles(event, /\.(js|cjs|mjs|json)$/i)
      if (!paths.length && !inline.length) return dialog(this.$t('user_api_import__failed', { message: '.js / .cjs / .mjs / .json' }))
      await this.importFiles([...paths, ...inline])
    },
    handleExport() {

    },
    async handleRemove(index) {
      const api = this.apiList[index]
      if (!api) return
      // 🌟 多选：从已启用列表中移除该插件
      if (this.enabledApiIds.includes(api.id)) {
        updateSetting({ 'common.apiSources': JSON.stringify(this.enabledApiIds.filter(id => id != api.id)) })
      }
      userApi.list = await removeUserApi([api.id])
    },
    handleClose() {
      this.resetDrag()
      this.$emit('update:modelValue', false)
    },
    handleOpenUrl(url) {
      void openUrl(url)
    },
    handleChangeAllowUpdateAlert(api, enable) {
      void setAllowShowUserApiUpdateAlert(api.id, enable)
    },
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  padding: 15px 8px;
  max-width: 550px;
  min-width: 300px;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  // max-height: 100%;
  // overflow: hidden;
  h2 {
    font-size: 16px;
    color: var(--color-font);
    line-height: 1.3;
    text-align: center;
  }
}

.name {
  color: var(--color-primary);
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

// 🌟 拖拽导入区域
.dropZone {
  position: relative;
  flex: auto;
  min-height: 0;
  display: flex;
  flex-flow: column nowrap;
  border-radius: @radius-border;
  transition: @transition-fast;
  transition-property: background-color, box-shadow;

  &.dropping {
    background-color: var(--color-primary-background-hover);
    box-shadow: inset 0 0 0 2px var(--color-primary-alpha-500);
  }
}
.dropHint {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  font-size: 14px;
  color: var(--color-primary);
  background-color: var(--color-primary-background-active);
  border-radius: @radius-border;
  pointer-events: none;
}
.collapseBar {
  padding: 0 7px;
  margin-top: 8px;
  display: flex;
  justify-content: center;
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
    font-size: 14px;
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
.ruleLink {
  .mixin-ellipsis-1();
}

</style>
