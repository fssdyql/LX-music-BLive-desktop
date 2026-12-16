<template>
  <div :class="$style.container">
    <div :class="$style.header">
      <div ref="sourceAreaRef" :class="$style.sourceArea">
        <base-selection
          v-if="useSourceSelection"
          :class="$style.sourceSelection"
          :model-value="source"
          :list="sources"
          item-key="id"
          item-name="label"
          @change="handleSourceChange($event.id)"
        />
        <base-tab v-else v-model="source" :class="$style.sourceTab" :list="sources" @change="handleSourceChange" />
      </div>
      <base-selection
        v-if="isDualMode"
        :class="[$style.sourceSelection, $style.mfSelection]"
        :model-value="source"
        :list="mfSourceList"
        item-key="id"
        item-name="label"
        :placeholder="$t('search__mf_plugin_select')"
        @change="handleSourceChange($event.id)"
      />
      <base-tab v-model="searchType" :class="$style.typeTab" :list="searchTypes" @change="handleTypeChange" />
    </div>
    <div :class="$style.main">
      <song-list-list v-if="searchType == 'songlist'" v-show="searchText" :page="page" :source-id="source" />
      <catalog-list v-else-if="searchType === 'artist' || searchType === 'album'" :type="searchType" :source="source" :text="searchText" :page="page" />
      <music-list v-else v-show="searchText" :page="page" :source-id="source" />
      <blank-view :visible="!searchText" :source="source" />
    </div>
  </div>
</template>

<script>
import { useRoute, useRouter } from '@common/utils/vueRouter'
import { searchText } from '@renderer/store/search/state'
import { getSearchSetting, setSearchSetting } from '@renderer/utils/data'
import { sources as _sources } from '@renderer/store/search/music'

import CatalogList from './CatalogList.vue'
import MusicList from './MusicList/index.vue'
import SongListList from './SongListList/index.vue'
import BlankView from './components/BlankView.vue'
import { computed, ref, watch, onMounted, onBeforeUnmount } from '@common/utils/vueTools'
import { sourceNames } from '@renderer/store'
import { appSetting } from '@renderer/store/setting'
import { bliveState } from '@renderer/store/blive/state'

const source = ref('kw')
const searchType = ref(null)
const page = ref(1)

const verifyQueryParams = async(to, from, next) => {
  let _source = to.query.source
  let _type = to.query.type
  let _page = to.query.page

  if (_source == null || _type == null) {
    const setting = await getSearchSetting()
    _source ??= setting.source
    _type ??= setting.type

    next({
      path: to.path,
      query: { ...to.query, source: _source, type: _type, page: _page },
    })
    return
  }
  source.value = _source
  searchType.value = _type

  if (_page) page.value = parseInt(_page)

  if (to.query.text != null) {
    searchText.value = to.query.text
    if (!_page) page.value = 1
  }
  next()
  if (!to.query.lookup) void setSearchSetting({ source: _source, type: _type })
}

export default {
  components: {
    CatalogList,
    MusicList,
    SongListList,
    BlankView,
  },
  beforeRouteEnter: verifyQueryParams,
  beforeRouteUpdate: verifyQueryParams,
  setup() {
    const route = useRoute()
    const router = useRouter()

    // 🌟 MF 框架下隐藏内置 LX 搜索源（含聚合），改为按 MF 插件平台分标签（id 形如 mf__<platform>）
    //    双框架模式下 LX 源以标签页显示，MF 插件收纳在右侧下拉菜单
    const isMfMode = computed(() => appSetting['blive.mode'] == 'mf' && bliveState.mfPlugins.length > 0)
    const isDualMode = computed(() => appSetting['blive.mode'] == 'dual' && bliveState.mfPlugins.length > 0)
    // 🌟 任务2：不支持搜索的插件不在搜索页显示（旧数据缺 supports 时视为支持）
    const mfSourceList = computed(() => bliveState.mfPlugins.filter(p => !p.supports || p.supports.search).map(p => ({ id: `mf__${p.platform}`, label: p.platform })))
    const sources = computed(() => {
      if (isMfMode.value) return mfSourceList.value
      return _sources.map(id => {
        return {
          id,
          label: sourceNames.value[id],
        }
      })
    })
    const handleSourceChange = (id) => {
      void router.replace({
        path: route.path,
        query: {
          ...route.query,
          lookup: undefined,
          albumId: undefined,
          source: id,
          page: 1,
        },
      })
    }

    // 🌟 MF 插件过多导致标签页超出可用宽度时，自动切换为下拉菜单选择来源
    const sourceAreaRef = ref(null)
    const sourceAreaWidth = ref(0)
    let resizeObserver = null
    onMounted(() => {
      resizeObserver = new ResizeObserver(entries => {
        sourceAreaWidth.value = entries[0].contentRect.width
      })
      if (sourceAreaRef.value) resizeObserver.observe(sourceAreaRef.value)
    })
    onBeforeUnmount(() => {
      resizeObserver?.disconnect()
      resizeObserver = null
    })
    const TAB_MAX_WIDTH = 110 // 与 .sourceTab li 的 max-width 一致
    const useSourceSelection = computed(() => {
      return sourceAreaWidth.value > 0 && sources.value.length * (isMfMode.value ? TAB_MAX_WIDTH : 48) > sourceAreaWidth.value
    })

    // 当前源不在可用范围内（如切换 LX/MF/双框架 模式后）时自动跳到第一个源
    const allSourceIds = computed(() => {
      const ids = sources.value.map(s => s.id)
      if (isDualMode.value) ids.push(...mfSourceList.value.map(s => s.id))
      return ids
    })
    watch(allSourceIds, (ids) => {
      if (!route.query.lookup && ids.length && !ids.includes(source.value)) handleSourceChange(ids[0])
    }, { immediate: true })

    // MF 源不显示歌单搜索
    const isMfSourceActive = computed(() => isMfMode.value || (source.value ?? '').startsWith('mf__'))
    const searchTypes = computed(() => {
      const types = isMfSourceActive.value ? ['music'] : ['music', 'songlist']
      types.push('album', 'artist')
      return types.map(id => ({ id, label: window.i18n.t('search__type_' + id) }))
    })
    watch(isMfSourceActive, (mf) => {
      if (mf && searchType.value == 'songlist') handleTypeChange('music')
    })
    const handleTypeChange = (type) => {
      void router.replace({
        path: route.path,
        query: {
          ...route.query,
          lookup: undefined,
          albumId: undefined,
          type,
          page: 1,
        },
      })
    }
    if (isMfSourceActive.value && searchType.value == 'songlist') handleTypeChange('music')


    return {
      sources,
      source,
      handleSourceChange,
      searchTypes,
      searchType,
      handleTypeChange,
      page,
      searchText,
      isDualMode,
      mfSourceList,
      sourceAreaRef,
      useSourceSelection,
    }
  },
}


</script>

<style lang="less" module>
.container {
  display: flex;
  flex-flow: column nowrap;
}

.header {
  // padding: 5px 0;
  flex: none;
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  gap: 8px;
}

// 来源标签区域占满剩余空间，宽度稳定便于测量是否放得下所有标签
.sourceArea {
  flex: auto;
  min-width: 0;
  display: flex;
  align-items: center;
}

.sourceSelection {
  --selection-width: 150px;
  flex: none;
}

.mfSelection {
  --selection-width: 130px;
}

.typeTab {
  flex: none;
}

.main {
  position: relative;
  flex: auto;
  // min-height: 0;
}

// 🌟 MF 插件平台名可能较长，限制单个标签宽度防止文字溢出
.sourceTab {
  min-width: 0;
  overflow: hidden;
  li {
    max-width: 110px;
    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}
</style>
