<template>
  <material-modal :show="props.modelValue" teleport="#view" width="60%" @close="emit('update:model-value', $event)" @after-enter="$refs.input.focus()">
    <main class="scroll" :class="$style.main">
      <h2>{{ $t('songlist__import_input_title') }}</h2>
      <div :class="$style.inputContent">
        <base-selection v-model="source" :class="$style.select" :list="sourceListWithMf" item-key="id" item-name="name" />
        <base-input
          ref="input"
          v-model.trim="text"
          :class="$style.input"
          :placeholder="$t('songlist__import_input_tip')"
          @submit="handleSubmit"
        />
      </div>
      <div :class="$style.footer">
        <div :class="$style.tips">
          <ul>
            <li>{{ $t('songlist__import_input_tip_1') }}</li>
            <li>{{ $t('songlist__import_input_tip_2') }}</li>
            <li>{{ $t('songlist__import_input_tip_3') }}</li>
            <li>
              {{ $t('songlist__import_input_tip_4') }}
              <span
                class="hover underline"
                aria-label="https://lyswhut.github.io/lx-music-doc/desktop/faq/cannot-open-songlist"
                @click="openUrl('https://lyswhut.github.io/lx-music-doc/desktop/faq/cannot-open-songlist')"
              >FAQ</span>
            </li>
          </ul>
        </div>
        <base-btn :class="$style.btn" @click="handleSubmit">{{ $t('songlist__import_input_btn_confirm') }}</base-btn>
      </div>
    </main>
  </material-modal>
</template>

<script setup>
import { openSongListInputInfo } from '@renderer/store/songList/state'
import { setOpenSongListInputInfo } from '@renderer/store/songList/action'
import { ref, watch, computed } from '@common/utils/vueTools'
import { useRoute, useRouter } from '@common/utils/vueRouter'
import { openUrl } from '@common/utils/electron'
import { appSetting } from '@renderer/store/setting'
import { bliveState, createMFMusicInfo } from '@renderer/store/blive'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { LIST_IDS } from '@common/constants'
import { useI18n } from '@renderer/plugins/i18n'
import { dialog } from '@renderer/plugins/Dialog'

const props = defineProps({
  modelValue: Boolean,
  sourceList: {
    type: Array,
    required: true,
  },
})

const emit = defineEmits(['update:model-value'])

const t = useI18n()
const router = useRouter()
const route = useRoute()
const text = ref('')
const source = ref('')
const mfImporting = ref(false)

// 🌟 MF/双框架下追加各 MF 插件作为单独的歌单导入来源，用户可选择特定插件解析
// 🌟 任务2：不支持歌单导入的插件不在此显示（旧数据缺 supports 时视为支持）
const sourceListWithMf = computed(() => {
  if (appSetting['blive.mode'] == 'lx' || !bliveState.mfPlugins.length) return props.sourceList
  return [
    ...bliveState.mfPlugins.filter(p => !p.supports || p.supports.importSheet).map(p => ({ id: `mf__${p.platform}`, name: p.platform })),
    ...props.sourceList,
  ]
})

watch(() => props.modelValue, (visible) => {
  if (!visible) return
  source.value = openSongListInputInfo.source || route.query.source
  if (appSetting['blive.mode'] == 'mf' && bliveState.mfPlugins.length && !source.value) source.value = 'mf'
  // text.value = openSongListInputInfo.text
})

const handleSubmit = async() => {
  if (!text.value.length) return

  // 🌟 MF 插件歌单导入：按选中插件逐个尝试解析
  if (source.value.startsWith('mf__')) {
    if (mfImporting.value) return
    mfImporting.value = true
    const result = await sendBliveMfAction({ action: 'import_sheet', data: text.value }).catch(err => ({
      success: false,
      msg: err.message,
    }))
    mfImporting.value = false
    if (result.success && result.songs?.length) {
      // 结果写入默认歌单
      const musicInfos = result.songs.map(createMFMusicInfo)
      const { addListMusics } = await import('@renderer/store/list/action')
      await addListMusics(LIST_IDS.DEFAULT, musicInfos)
      text.value = ''
      emit('update:model-value', false)
      void dialog(t('setting__blive_mf_sheet_success', { num: musicInfos.length }))
    } else {
      void dialog(`${t('setting__blive_mf_sheet_failed')}: ${result.msg ?? ''}`)
    }
    return
  }

  setOpenSongListInputInfo(text.value, source.value)
  void router.push({
    path: '/songList/detail',
    query: {
      source: source.value,
      id: text.value,
      refresh: 'true',
    },
  })
}

</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  padding: 0 15px;
  // max-width: 530px;
  // min-width: 300px;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  // max-height: 100%;
  // overflow: hidden;
  h2 {
    font-size: 14px;
    color: var(--color-font);
    line-height: 1.3;
    word-break: break-all;
    // text-align: center;
    padding: 15px 0 8px;
  }
}
.inputContent {
  display: flex;
  flex-flow: row nowrap;
}
.select {
  width: auto;
  :global {
    .label-content {
      height: 100%;
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
    }

    .selection-list {
      li {
        // background-color: var(--color-main-background);
        text-align: center;
        line-height: 32px;
        font-size: 13px;
        &:hover {
          background-color: var(--color-button-background-hover);
        }
        &:active {
          background-color: var(--color-button-background-active);
        }
      }
    }
  }
}
.input {
  flex: auto;
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
  // width: 100%;
  // height: 26px;
  padding: 8px 8px;
  color: var(--color-font);
}
.footer {
  margin: 50px 0 15px;
  display: flex;
  flex-flow: row nowrap;
  align-items: flex-end;
}

.tips {
  flex: auto;
  font-size: 12px;
  color: var(--color-font);
  line-height: 1.5;
  ul {
    list-style: decimal;
    padding-left: 15px;
  }
}

.btn {
  // box-sizing: border-box;
  // margin-left: 15px;
  // margin-bottom: 15px;
  // height: 36px;
  // line-height: 36px;
  // padding: 0 10px !important;
  min-width: 80px;
  // .mixin-ellipsis-1();
}


</style>
