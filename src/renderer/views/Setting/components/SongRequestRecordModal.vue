<template lang="pug">
material-modal(:show="modelValue" teleport="#view" height="80%" width="80%" @close="$emit('update:modelValue', false)")
  main(:class="$style.main")
    h2 {{ $t('setting__other_song_request_record_modal_title') }}
    div.scroll(:class="$style.content")
      div(v-if="!songRequestRecords.length" :class="$style.empty") {{ $t('setting__other_song_request_record_empty') }}
      div(v-for="record in songRequestRecords" v-else :key="record.id" :class="$style.item")
        div(:class="$style.itemInfo")
          div(:class="$style.itemTitle")
            span(:class="$style.itemName") {{ record.musicInfo.name }}
            span(:class="$style.itemSinger")  {{ record.musicInfo.singer }}
          div(:class="$style.itemMeta")
            span {{ formatTime(record.time) }}
            span {{ $t('setting__other_song_request_record_user') }}{{ record.user }}
            span(v-if="record.reqName && record.reqName != record.musicInfo.name") {{ $t('setting__other_song_request_record_req_name') }}{{ record.reqName }}
        div(:class="$style.itemBtns")
          base-btn(min @click="handleCollect(record)") {{ $t('setting__other_song_request_record_collect_btn') }}
          base-btn(min @click="removeSongRequestRecord(record.id)") {{ $t('setting__other_song_request_record_remove_btn') }}
  div(:class="$style.footer")
    div(:class="$style.tips") {{ $t('setting__other_song_request_record_tips') }}
    base-btn(:class="$style.btn" :disabled="!songRequestRecords.length" @click="handleClear") {{ $t('setting__other_song_request_record_clear_btn') }}
  common-list-add-modal(v-model:show="isShowListAdd" :music-info="selectedMusicInfo" teleport="#root")
</template>

<script>
import { ref } from '@common/utils/vueTools'
import { dateFormat } from '@common/utils/common'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'
import { songRequestRecords, removeSongRequestRecord, clearSongRequestRecords } from '@renderer/store/blive/songRequestRecord'

export default {
  props: {
    modelValue: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:modelValue'],
  setup() {
    const t = useI18n()
    const isShowListAdd = ref(false)
    const selectedMusicInfo = ref(null)

    const handleCollect = (record) => {
      selectedMusicInfo.value = record.musicInfo
      isShowListAdd.value = true
    }

    const handleClear = async() => {
      if (!await dialog.confirm({
        message: t('setting__other_song_request_record_clear_tip_confirm'),
        cancelButtonText: t('cancel_button_text'),
        confirmButtonText: t('setting__other_resource_cache_confirm'),
      })) return
      clearSongRequestRecords()
    }

    const formatTime = (time) => dateFormat(time)

    return {
      songRequestRecords,
      removeSongRequestRecord,
      isShowListAdd,
      selectedMusicInfo,
      handleCollect,
      handleClear,
      formatTime,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  flex: auto;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  h2 {
    flex: none;
    margin: 20px;
    font-size: 16px;
    color: var(--color-font);
    line-height: 1.3;
    text-align: center;
  }
}

.content {
  flex: auto;
  max-height: 100%;
  padding: 0 15px;
}

.empty {
  padding: 30px 0;
  text-align: center;
  font-size: 13px;
  color: var(--color-550);
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  margin-bottom: 8px;
  border-radius: 4px;
  background-color: var(--color-primary-light-200-alpha-900);
}

.itemInfo {
  flex: auto;
  min-width: 0;
}

.itemTitle {
  .mixin-ellipsis-1();
}

.itemName {
  font-size: 14px;
  color: var(--color-font);
}

.itemSinger {
  font-size: 12px;
  color: var(--color-550);
}

.itemMeta {
  margin-top: 2px;
  display: flex;
  flex-flow: row wrap;
  gap: 2px 12px;
  font-size: 12px;
  color: var(--color-550);
}

.itemBtns {
  flex: none;
  display: flex;
  gap: 8px;
}

.footer {
  box-sizing: border-box;
  flex: none;
  padding: 15px 15px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.tips {
  font-size: 12px;
  line-height: 1.25;
  color: var(--color-550);
  white-space: pre-wrap;
}
.btn {
  min-width: 80px;
}
</style>
