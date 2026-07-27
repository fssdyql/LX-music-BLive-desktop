<template>
  <material-modal :show="visible" bg-close teleport="#view" @close="$emit('update:visible', false)">
    <div :class="$style.header">
      <h2>{{ $t('playlist_sync__title') }}</h2>
    </div>
    <div v-if="loggedInSources.length" :class="$style.sourceTabs">
      <button
        v-for="s in loggedInSources" :key="s"
        :class="[$style.sourceTab, { [$style.active]: activeSource == s }]"
        @click="handleToggleSource(s)"
      >{{ sourceNames[s] }}</button>
    </div>
    <main class="scroll" :class="$style.main">
      <div v-if="!loggedInSources.length" :class="$style.noItem">
        <p v-text="$t('playlist_sync__no_login')" />
      </div>
      <div v-else-if="isLoading" :class="$style.noItem">
        <p v-text="$t('playlist_sync__loading')" />
      </div>
      <div v-else-if="errorMsg" :class="$style.noItem">
        <p v-text="errorMsg" />
      </div>
      <ul v-else-if="playlists.length" :class="$style.list">
        <li v-for="item in playlists" :key="item.id" :class="$style.listItem">
          <img v-if="item.img" :class="$style.listImg" :src="item.img" loading="lazy" decoding="async">
          <div v-else :class="$style.listImgHolder" />
          <div :class="$style.listLeft">
            <h3 :class="$style.text">{{ item.name }}</h3>
            <div :class="$style.label">
              {{ $t('playlist_sync__count', { num: item.count }) }}
              <template v-if="item.author"> · {{ item.author }}</template>
            </div>
          </div>
          <div :class="$style.btns">
            <base-btn
              :class="$style.collectBtn" min :disabled="collectingIds.includes(item.id)"
              @click="handleCollect(item)"
            >{{ collectingIds.includes(item.id) ? $t('playlist_sync__collecting') : $t('playlist_sync__collect') }}</base-btn>
          </div>
        </li>
      </ul>
      <div v-else :class="$style.noItem">
        <p v-text="$t('no_item')" />
      </div>
    </main>
    <div :class="$style.footer">
      <div :class="$style.tips">{{ $t('playlist_sync__tips') }}</div>
    </div>
  </material-modal>
</template>

<script>
import { ref, shallowRef, watch, computed } from '@common/utils/vueTools'
import { getLoggedInSources } from '@renderer/utils/cookieManager'
import accountApi from '@renderer/utils/musicSdk/account'
import { addSongListDetail } from '@renderer/views/songList/Detail/action'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'
import { sourceNames as allSourceNames } from '@renderer/store'

export default {
  props: {
    visible: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:visible'],
  setup(props) {
    const t = useI18n()

    const loggedInSources = shallowRef([])
    const activeSource = ref('')
    const playlists = shallowRef([])
    const isLoading = ref(false)
    const errorMsg = ref('')
    const collectingIds = ref([])

    const sourceNames = computed(() => allSourceNames.value)

    // 🌟 加载指定平台的账号歌单
    const loadPlaylists = async(source) => {
      isLoading.value = true
      errorMsg.value = ''
      playlists.value = []
      try {
        const lists = await accountApi[source].getUserPlaylists()
        if (activeSource.value != source) return
        playlists.value = lists
      } catch (err) {
        if (activeSource.value != source) return
        errorMsg.value = err.message ?? t('playlist_sync__load_failed')
      } finally {
        if (activeSource.value == source) isLoading.value = false
      }
    }

    const handleToggleSource = (source) => {
      if (activeSource.value == source) return
      activeSource.value = source
      void loadPlaylists(source)
    }

    // 打开弹窗时刷新已登录平台列表
    watch(() => props.visible, (visible) => {
      if (!visible) return
      loggedInSources.value = getLoggedInSources()
      if (loggedInSources.value.length) {
        activeSource.value = loggedInSources.value.includes(activeSource.value)
          ? activeSource.value
          : loggedInSources.value[0]
        void loadPlaylists(activeSource.value)
      } else {
        activeSource.value = ''
        playlists.value = []
      }
    })

    // 🌟 收藏账号歌单到本地列表（复用在线歌单收藏流程，支持后续自动更新）
    const handleCollect = async(item) => {
      if (collectingIds.value.includes(item.id)) return
      collectingIds.value = [...collectingIds.value, item.id]
      try {
        const created = await addSongListDetail(item.id, activeSource.value, item.name)
        if (created) void dialog(t('playlist_sync__collect_success', { name: item.name }))
      } catch (err) {
        console.log('[playlistSync] 收藏歌单失败:', err)
        void dialog(t('playlist_sync__collect_failed', { message: err.message ?? String(err) }))
      } finally {
        collectingIds.value = collectingIds.value.filter(id => id != item.id)
      }
    }

    return {
      loggedInSources,
      activeSource,
      playlists,
      isLoading,
      errorMsg,
      collectingIds,
      sourceNames,
      handleToggleSource,
      handleCollect,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

@width: 500px;

.header {
  flex: none;
  padding: 15px;
  text-align: center;
  h2 {
    word-break: break-all;
  }
}

.sourceTabs {
  flex: none;
  display: flex;
  flex-flow: row wrap;
  gap: 8px;
  padding: 0 15px 10px;
}

.sourceTab {
  border: 1px solid var(--color-primary-light-100-alpha-700);
  background: none;
  border-radius: @radius-border;
  padding: 4px 12px;
  font-size: 12px;
  color: var(--color-button-font);
  cursor: pointer;
  transition: .2s ease;
  transition-property: background-color, color, border-color;

  &:hover {
    background-color: var(--color-button-background-hover);
  }

  &.active {
    color: var(--color-primary);
    border-color: var(--color-primary);
  }
}

.main {
  min-height: 200px;
  max-height: 60vh;
  width: @width;
  max-width: 100%;
}

.list {
  font-size: 13px;
  position: relative;
}

.listItem {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  gap: 10px;
  padding: 10px 15px;
  transition: background-color .2s ease;

  &:hover {
    background-color: var(--color-primary-background-hover);
  }
}

.listImg, .listImgHolder {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: @radius-border;
  object-fit: cover;
  background-color: var(--color-primary-light-400-alpha-700);
}

.listLeft {
  flex: auto;
  min-width: 0;
}

.text {
  .mixin-ellipsis-1();
  line-height: 1.4;
}

.label {
  font-size: 12px;
  color: var(--color-font-label);
  margin-top: 3px;
  .mixin-ellipsis-1();
}

.btns {
  flex: none;
}

.collectBtn {
  white-space: nowrap;
}

.noItem {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;

  p {
    font-size: 13px;
    color: var(--color-font-label);
    padding: 0 20px;
    text-align: center;
    line-height: 1.6;
  }
}

.footer {
  flex: none;
  padding: 10px 15px;
}

.tips {
  font-size: 12px;
  color: var(--color-font-label);
  line-height: 1.5;
}
</style>
