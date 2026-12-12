<template>
  <div v-if="text" :class="$style.catalog">
    <template v-if="selected">
      <div :class="$style.header">
        <base-btn :title="$t('back')" :aria-label="$t('back')" @click="close">‹</base-btn>
        <img v-if="selected.img" :src="selected.img" alt="">
        <strong :title="selected.name">{{ selected.name }}</strong>
        <span v-if="selected.artist" :title="selected.artist">{{ selected.artist }}</span>
      </div>
      <material-online-list :key="selected.id" :list="listInfo.list" :no-item="listInfo.noItemLabel" :page="1" :limit="1000" :total="listInfo.list.length" check-api-source @play-list="handlePlayList" />
    </template>
    <base-btn v-else-if="failed" @click="load">{{ $t('list__load_failed') }}</base-btn>
    <SongList v-else catalog :visible-source="source === 'all'" :list-info="cards" @select="open" @toggle-page="go" />
  </div>
</template>
<script>
import SongList from '@renderer/views/songList/List/components/SongList.vue'
import music from '@renderer/utils/musicSdk'
import { toNewMusicInfo } from '@renderer/utils'
import { search as searchMusic } from '@renderer/store/search/music'
import { eapiRequest } from '@renderer/utils/musicSdk/wy/utils'
import { LIST_IDS } from '@common/constants'
import { setTempList } from '@renderer/store/list/action'
import { playList } from '@renderer/core/player/action'
import { searchCatalog } from './catalog'
import { fillSingerPictures } from './singerPictures'
import { useRoute, useRouter } from '@common/utils/vueRouter'
import { computed, onBeforeUnmount, ref, shallowReactive, watch } from '@common/utils/vueTools'

export default {
  components: { SongList },
  props: {
    type: { type: String, required: true },
    source: { type: String, required: true },
    text: { type: String, default: '' },
    page: { type: Number, default: 1 },
  },
  setup(props) {
    const route = useRoute()
    const router = useRouter()
    const list = ref([])
    const loading = ref(false)
    const failed = ref(false)
    const more = ref(false)
    const selected = ref(null)
    const listInfo = shallowReactive({ list: [], noItemLabel: '' })
    // OnlineList 只在开启 list.isClickPlayList 时触发 play-list，关闭时由它处理单曲播放。
    const handlePlayList = async index => {
      const item = selected.value
      const songs = listInfo.list
      if (!item || !songs[index]) return
      const listId = [item.source, props.type, item.rawId || item.name].join('__')
      await setTempList(listId, [...songs])
      if (selected.value === item && listInfo.list === songs) playList(LIST_IDS.TEMP, index)
    }
    const cards = computed(() => ({
      list: list.value,
      page: props.page,
      limit: 30,
      total: (props.page + Number(more.value)) * 30,
      noItemLabel: loading.value ? window.i18n.t('list__loading') : list.value.length ? '' : window.i18n.t('no_item'),
    }))
    let serial = 0
    onBeforeUnmount(() => {
      serial++
      list.value = []
    })
    const load = async() => {
      selected.value = null
      const id = ++serial
      const { type, source, text, page } = props
      list.value = []
      if (!text) return
      failed.value = false
      loading.value = true
      more.value = false
      const { lookup, albumId } = route.query
      if (lookup && page === 1 && source === 'tx' && type === 'album' && typeof albumId === 'string' && /^[A-Za-z0-9]{14}$/.test(albumId)) {
        loading.value = false
        await open({
          id: 'tx:' + albumId,
          source,
          rawId: albumId,
          name: text,
          img: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + albumId + '.jpg',
        })
        return
      }
      const sources = source === 'all' ? ['kw', 'kg', 'tx', 'wy', 'mg'] : [source]
      const results = await Promise.allSettled(sources.map(async s => searchCatalog(s, type, text, page)))
      if (serial !== id) return
      failed.value = results.every(r => r.status === 'rejected')
      for (const result of results) {
        if (result.status !== 'fulfilled') continue
        list.value.push(...result.value.list)
        more.value ||= result.value.more
      }
      loading.value = false
      if (type === 'artist') {
        const current = list.value
        void fillSingerPictures(current, () => list.value === current)
      }
      if (lookup && page === 1) {
        let match
        for (const item of list.value) {
          if (type === 'album' && albumId && String(item.rawId) === String(albumId)) {
            match = item
            break
          }
          if (!match && item.name.trim().toLowerCase() === text.trim().toLowerCase()) match = item
        }
        if (match) await open(match)
      }
    }
    const go = async page => router.replace({ path: route.path, query: { ...route.query, page } })
    const close = async() => {
      serial++
      selected.value = null
      if (route.query.lookup) {
        return router.replace({ path: route.path, query: { ...route.query, lookup: undefined, albumId: undefined } })
      }
    }
    const open = async item => {
      const id = ++serial
      selected.value = item
      listInfo.list = []
      listInfo.noItemLabel = window.i18n.t('list__loading')
      const album = props.type === 'album'
      try {
        let songs
        if (item.source === 'tx' && item.rawId) {
          const rows = album
            ? await music.tx.musicSearch.getAlbumSongs(item.rawId)
            : await music.tx.musicSearch.getArtistSongs(item.rawId)
          songs = rows.map(row => toNewMusicInfo(row))
        } else if (item.source === 'wy' && item.rawId) {
          const url = (album ? '/api/v1/album/' : '/api/v1/artist/') + item.rawId
          const { body } = await eapiRequest(url, {}).promise
          const rows = album ? body?.songs : body?.hotSongs
          if (Array.isArray(rows)) songs = music.wy.musicSearch.handleResult(rows).map(row => toNewMusicInfo(row))
        }
        if (!songs) {
          const rows = item.source.startsWith('mf__')
            ? await searchMusic(item.name, 1, item.source)
            : (await music[item.source].musicSearch.search(item.name, 1, 50)).list.map(row => toNewMusicInfo(row))
          const normalize = name => String(name || '').trim().toLowerCase()
          songs = rows.filter(song => album
            ? (item.rawId != null && String(song.meta?.albumId) === String(item.rawId)) || normalize(song.meta?.albumName) === normalize(item.name)
            : (song.singer || '').split(/[、,，&/]/).some(name => normalize(name) === normalize(item.name)))
        }
        if (id !== serial) return
        listInfo.list = songs
        listInfo.noItemLabel = songs.length ? '' : window.i18n.t('no_item')
      } catch (error) {
        if (id === serial) listInfo.noItemLabel = window.i18n.t('list__load_failed')
      }
    }
    watch(() => [props.type, props.source, props.text, props.page, route.query.lookup, route.query.albumId], load, { immediate: true })
    return { cards, selected, close, listInfo, handlePlayList, failed, load, go, open }
  },
}
</script>
<style module>
.catalog { position: absolute; inset: 0; display: flex; flex-direction: column; }
.header { display: flex; padding: 8px 12px; gap: 12px; align-items: center; }
.header strong, .header span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.header img { flex: none; width: 72px; height: 72px; object-fit: cover; border-radius: 5px; }
</style>
