<template>
  <material-modal :show="show" :bg-close="bgClose" :teleport="teleport" @close="handleClose">
    <main :class="$style.main">
      <h2>{{ info.name }}<br>{{ info.singer }}</h2>
      <div v-if="isMF" :class="$style.qualityList">
        <base-btn v-for="quality in mfQualitys" :key="quality.type" :class="$style.btn" @click="handleClick(quality.type)">
          {{ quality.name }}
        </base-btn>
      </div>
      <div v-else :class="[$style.qualityList, qualitys.length > 4 && $style.scrollable]">
        <base-btn v-for="quality in qualitys" :key="quality.type" :class="$style.btn" @click="handleClick(quality.type)">
          {{ getTypeName(quality.type) }}{{ quality.size && ` - ${quality.size.toUpperCase()}` }}
        </base-btn>
      </div>
    </main>
  </material-modal>
</template>

<script>
import { markRaw } from 'vue'
import { createDownloadTasks } from '@renderer/store/download/action'
import { isBliveMFMusic } from '@renderer/core/music/blivemf'
import { sizeFormate } from '@common/utils/common'
import { refreshMusicInfoQuality } from '@renderer/utils/musicQuality'
import { updateListMusics } from '@renderer/store/list/action'

export default {
  props: {
    show: {
      type: Boolean,
      default: false,
    },
    musicInfo: {
      type: [Object, null],
      required: true,
    },
    listId: {
      type: String,
      default: '',
    },
    bgClose: {
      type: Boolean,
      default: true,
    },
    teleport: {
      type: String,
      default: '#root',
    },
  },
  emits: ['update:show'],
  data() {
    return {
      // 🌟 弹窗打开时实时刷新的音质信息（存量列表数据可能缺少 Hires/臻品等高音质）
      freshMusicInfo: null,
    }
  },
  computed: {
    targetMusicInfo() {
      return this.freshMusicInfo ?? this.musicInfo
    },
    info() {
      return (this.freshMusicInfo ?? this.musicInfo) || {}
    },
    // 🌟 MF 插件歌曲（使用 MF 标准音质等级，插件端从所选音质起逐级降级）
    isMF() {
      return !!this.musicInfo && isBliveMFMusic(this.musicInfo)
    },
    mfQualitys() {
      // 🌟 MF 插件若在歌曲数据中提供 qualities（含 size 字段）则显示文件大小（多数插件不提供）
      const qualities = this.musicInfo?.meta?.mfSong?.qualities || {}
      const getSize = type => {
        const size = qualities[type]?.size
        if (size == null || size === '') return ''
        return ` - ${(typeof size == 'number' ? sizeFormate(size) : String(size)).toUpperCase()}`
      }
      return [
        { type: 'super', name: `${this.$t('download__lossless')} 超高音质${getSize('super')}` },
        { type: 'high', name: `${this.$t('download__high_quality')} 高音质${getSize('high')}` },
        { type: 'standard', name: `${this.$t('download__normal')} 标准音质${getSize('standard')}` },
        { type: 'low', name: `${this.$t('download__normal')} 低音质${getSize('low')}` },
      ]
    },
    // 🌟 直接显示歌曲实际拥有的音质（更新歌单时已写入真实音质与大小），
    // 不再按源插件声明的音质列表过滤（插件未声明臻品/母带等时会被隐藏）；
    // 下载时会从所选音质起自动向下降级
    qualitys() {
      return this.info.meta?.qualitys || []
    },
  },
  watch: {
    show(visible) {
      if (visible) void this.refreshQuality()
      else this.freshMusicInfo = null
    },
  },
  methods: {
    async refreshQuality() {
      const musicInfo = this.musicInfo
      if (!musicInfo || musicInfo.source == 'local') return
      const updated = await refreshMusicInfoQuality(musicInfo).catch(() => null)
      if (!updated || this.musicInfo != musicInfo) return
      // 🌟 markRaw 阻止 Vue 深层代理：下载任务通过 postMessage 传给 worker，
      // reactive Proxy 无法被结构化克隆（DataCloneError）
      this.freshMusicInfo = markRaw(updated)
      // 持久化到所属列表，下次打开无需再刷新
      if (this.listId) void updateListMusics([{ id: this.listId, musicInfo: updated }])
    },
    handleClick(quality) {
      void createDownloadTasks([this.targetMusicInfo], quality, this.listId)
      this.handleClose()
    },
    handleClose() {
      this.$emit('update:show', false)
    },
    getTypeName(quality) {
      switch (quality) {
        case 'master':
          return this.$t('download__lossless') + ' Master 臻品母带'
        case 'atmos_plus':
          return this.$t('download__lossless') + ' 臻品音质2.0'
        case 'atmos':
          return this.$t('download__lossless') + ' 臻品音质'
        case 'hires':
          return this.$t('download__lossless') + ' Hires'
        case 'flac24bit':
          return this.$t('download__lossless') + ' FLAC Hires'
        case 'flac':
        case 'ape':
        case 'wav':
          return this.$t('download__lossless') + ' ' + quality.toUpperCase()
        case '320k':
          return this.$t('download__high_quality') + ' ' + quality.toUpperCase()
        case '192k':
        case '128k':
          return this.$t('download__normal') + ' ' + quality.toUpperCase()
      }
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

.qualityList {
  display: flex;
  flex-direction: column;
  gap: 15px;

  &.scrollable {
    max-height: 260px;
    overflow-y: auto;
    padding-right: 5px;

    &::-webkit-scrollbar {
      width: 6px;
    }

    &::-webkit-scrollbar-track {
      background: var(--color-secondary-background);
      border-radius: 3px;
    }

    &::-webkit-scrollbar-thumb {
      background: var(--color-border);
      border-radius: 3px;

      &:hover {
        background: var(--color-primary);
      }
    }
  }
}

.btn {
  display: block;
  flex-shrink: 0;
}

</style>
