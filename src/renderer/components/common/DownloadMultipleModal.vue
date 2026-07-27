<template>
  <material-modal :show="show" :bg-close="bgClose" :teleport="teleport" @close="handleClose">
    <main :class="$style.main">
      <h2>{{ $t('download__multiple_tip', { len: list.length }) }}<br>{{ $t('download__multiple_tip2') }}</h2>
      <base-btn :class="$style.btn" @click="handleClick('128k')">{{ $t('download__normal') }} - 128K</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('320k')">{{ $t('download__high_quality') }} - 320K</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('flac')">{{ $t('download__lossless') }} - FLAC</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('flac24bit')">{{ $t('download__lossless') }} - FLAC Hires</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('hires')">{{ $t('download__lossless') }} - Hires</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('atmos')">{{ $t('download__lossless') }} - 臻品音质</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('atmos_plus')">{{ $t('download__lossless') }} - 臻品音质2.0</base-btn>
      <base-btn :class="$style.btn" @click="handleClick('master')">{{ $t('download__lossless') }} - 臻品母带</base-btn>
    </main>
  </material-modal>
</template>

<script>
import { createDownloadTasks } from '@renderer/store/download/action'
import { isBliveMFMusic } from '@renderer/core/music/blivemf'
import { refreshMusicInfoListQuality } from '@renderer/utils/musicQuality'
import { updateListMusics } from '@renderer/store/list/action'

export default {
  props: {
    show: {
      type: Boolean,
      default: false,
    },
    bgClose: {
      type: Boolean,
      default: true,
    },
    listId: {
      type: String,
      default: '',
    },
    list: {
      type: Array,
      default() {
        return []
      },
    },
    teleport: {
      type: String,
      default: '#root',
    },
  },
  emits: ['update:show', 'confirm'],
  methods: {
    async handleClick(quality) {
      // 🌟 MF 插件歌曲（source 为 local）也可下载，LX 音质命名由任务创建时映射为 MF 音质
      const list = this.list.filter(item => item.source != 'local' || isBliveMFMusic(item))
      this.handleClose()
      this.$emit('confirm')
      // 🌟 创建任务前批量刷新音质信息（存量列表数据缺少臻品等高音质，避免任务被降级）
      const refreshed = await refreshMusicInfoListQuality(list).catch(() => list)
      if (this.listId) {
        const changed = refreshed.filter((m, i) => m !== list[i])
        if (changed.length) void updateListMusics(changed.map(musicInfo => ({ id: this.listId, musicInfo })))
      }
      void createDownloadTasks(refreshed, quality, this.listId)
    },
    handleClose() {
      this.$emit('update:show', false)
    },
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.main {
  padding: 15px;
  max-width: 400px;
  min-width: 200px;
  display: flex;
  flex-flow: column nowrap;
  justify-content: center;
  h2 {
    font-size: 13px;
    color: var(--color-font);
    line-height: 1.3;
    text-align: center;
    margin-bottom: 15px;
  }
}

.btn {
  display: block;
  margin-bottom: 15px;
  &:last-child {
    margin-bottom: 0;
  }
}

</style>
