import { provide } from 'vue'
import { computed, nextTick, onBeforeUnmount, ref, shallowReactive, shallowRef, watch } from '@common/utils/vueTools'
import { useRoute, useRouter } from '@common/utils/vueRouter'
import { LIST_IDS } from '@common/constants'
import { dialog } from '@renderer/plugins/Dialog'
import { toMD5 } from '@renderer/utils'
import { userLists, tempListMeta } from '@renderer/store/list/state'
import { setTempList, createUserList, overwriteListMusics } from '@renderer/store/list/action'
import { playList } from '@renderer/core/player/action'
import useKeyBack from '@renderer/views/songList/Detail/useKeyBack'
import { entityPage, resolveLookup, searchPage } from './catalogDetail'
import { getLookup, mergeCredits, songHint } from './catalogIdentity'
import { fillSingerPictures } from './singerPictures'

const t = (key, args) => window.i18n.t(key, args)

export default function useCatalog(props) {
  const route = useRoute()
  const router = useRouter()
  const view = shallowRef(null)
  const cards = ref(null)
  const history = []
  let serial = 0
  const isDetail = computed(() => ['artist', 'album'].includes(view.value?.kind))
  const credits = computed(() => {
    const { kind, item, data } = view.value
    if (kind !== 'album') return []
    const tracks = data?.list.flatMap(song => songHint(song).artists) ?? []
    const albumArtists = mergeCredits(item.artists, data?.artists ?? [])
    if (!albumArtists.length && !tracks.length) return view.value.hint?.artists ?? []
    return mergeCredits(albumArtists, tracks)
  })
  const title = computed(() => {
    const { kind, item, type } = view.value
    if (kind === 'lookup') return t(type === 'artist' ? 'search_select_artist' : 'search_select_album')
    return item?.name
  })
  const subtitle = computed(() => {
    const { kind, text } = view.value
    if (kind === 'albums') return t('search_artist_albums')
    if (kind === 'lookup') return text
    return credits.value.map(a => a.name).join('、')
  })
  const message = computed(() => {
    const v = view.value
    if (v.loading) return t('list__loading')
    if (v.failed) return t('list__load_failed')
    if (!v.data) return t('search_detail_unavailable')
    return v.data.list.length ? '' : t('no_item')
  })
  const ready = computed(() => !message.value && !view.value.busy)

  const load = async(frame, page, push = false) => {
    if (push && view.value) {
      view.value.top = cards.value?.getScrollTop() ?? 0
      history.push(view.value)
      if (history.length > 32) history.splice(1, 1)
    }
    const key = ++serial
    const current = () => serial === key
    const v = shallowReactive({ ...frame, page, key, loading: true, failed: false, busy: false, data: null })
    view.value = v
    try {
      if (v.kind === 'lookup') {
        const result = await resolveLookup(v.type, v.hint, v.text, page, current)
        if (!current()) return
        if (result.selected) {
          v.kind = v.type
          v.item = result.selected
          v.data = result.first
        } else v.data = result
      }
      if (v.kind === 'search') v.data = await searchPage(v.source, v.type, v.text, page)
      else if (!v.data) v.data = await entityPage(v.item, v.kind, page)
      if (!current() || !v.data || isDetail.value) return
      v.data.list = v.data.list.map(item => {
        if (v.kind === 'lookup' && item.rawId) item.author = [item.artist, item.rawId].filter(Boolean).join(' · ')
        return shallowReactive(item)
      })
      if (v.type === 'artist') fillSingerPictures(v.data.list, () => view.value === v || history.includes(v))
    } catch (error) {
      v.failed = error?.code !== 'CATALOG_UNAVAILABLE'
    } finally {
      v.loading = false
    }
  }
  const back = () => {
    if (!view.value || view.value.kind === 'search' || route.path !== '/search') return
    serial++
    if (!history.length) return router.back()
    const prev = history.pop()
    view.value = prev
    nextTick(() => cards.value?.scrollTo(prev.top))
  }
  useKeyBack(back)
  const go = page => view.value.kind === 'search'
    ? router.replace({ path: route.path, query: { ...route.query, page } })
    : load(view.value, page)
  const retry = () => load(view.value, view.value.page)
  const lookup = (type, hint, text) => load({ kind: 'lookup', source: hint.source, type, hint, text }, 1, true)
  provide('openNestedCatalog', lookup)
  const open = item => item.credit ? lookup('artist', item.credit, item.name) : load({ kind: item.type, source: item.source, item }, 1, true)
  const albums = () => load({ kind: 'albums', source: view.value.source, item: view.value.item }, 1, true)
  const artists = () => {
    const { source, item } = view.value
    if (credits.value.length === 1 && item.parentArtist?.rawId && item.parentArtist.rawId === credits.value[0].id) return open(item.parentArtist)
    return lookup('artist', { source, artists: credits.value, albumId: item.rawId, albumName: item.name }, subtitle.value)
  }
  watch(() => [props.source, props.type, props.text, props.page, route.query.lookup], () => {
    serial++
    history.length = 0
    view.value = null
    const { type, source, text, page } = props
    if (!text) return
    const hint = getLookup(route.query.lookup, source)
    load({ kind: hint ? 'lookup' : 'search', hint, type, source, text }, page)
  }, { immediate: true })
  onBeforeUnmount(() => {
    serial++
    history.length = 0
  })

  // Only publish a complete snapshot. A plugin that ignores the page parameter
  // must not cause an endless import or silently overwrite a previous collection.
  const allSongs = async(v, first, current) => {
    const songs = new Map()
    for (let page = 1; current(); page++) {
      if (page > 500) throw new Error('Too many catalog pages')
      const data = page === 1 ? first : page === v.page ? v.data : await entityPage(v.item, v.kind, page)
      if (!current()) return
      if (!data || !data.list.length) throw new Error('Incomplete catalog')
      const before = songs.size
      for (const song of data.list) songs.set(song.id, song)
      if (before === songs.size) throw new Error('Repeated catalog page')
      if (!data.more) return [...songs.values()]
    }
  }
  const run = async(action, index = 0) => {
    const v = view.value
    if (!ready.value || !v.data.list[index]) return
    const token = serial
    const current = () => serial === token && view.value === v
    const { source, kind, item } = v
    const key = [source, kind, item.rawId || item.id].join('__')
    v.busy = true
    try {
      if (action === 'page') {
        await setTempList(key + '__' + v.page, [...v.data.list])
        if (current() && tempListMeta.id === key + '__' + v.page) playList(LIST_IDS.TEMP, index)
        return
      }
      const id = item.rawId ? 'catalog_' + toMD5(key) : undefined
      const existing = id && userLists.find(list => list.id === id)
      if (action === 'collect' && existing) {
        const confirmed = await dialog.confirm({ message: t('duplicate_list_tip', { name: existing.name }) })
        if (!confirmed || !current()) return
      }
      const first = v.page === 1 ? v.data : await entityPage(item, kind, 1)
      if (!current()) return
      if (!first?.list.length) throw new Error('Empty catalog')
      if (action === 'play') {
        await setTempList(key, [...first.list])
        const playing = () => current() && tempListMeta.id === key
        if (!playing()) return
        playList(LIST_IDS.TEMP, 0)
        if (first.more) {
          const full = await allSongs(v, first, playing)
          if (playing() && full) await setTempList(key, full)
        }
      } else {
        const list = await allSongs(v, first, current)
        if (!current() || !list) return
        // This is a local snapshot: an entity ID is not a synchronizable playlist ID.
        if (existing) await overwriteListMusics({ listId: id, musicInfos: list })
        else await createUserList({ id, name: item.name, list })
        dialog(t('playlist_sync__collect_success', { name: existing?.name || item.name }))
      }
    } catch {
      if (current()) dialog(t('list__load_failed'))
    } finally {
      v.busy = false
    }
  }
  return {
    view,
    cards,
    isDetail,
    credits,
    title,
    subtitle,
    message,
    ready,
    back,
    retry,
    open,
    go,
    albums,
    artists,
    play: index => run('page', index),
    playAll: () => run('play'),
    collect: () => run('collect'),
  }
}
