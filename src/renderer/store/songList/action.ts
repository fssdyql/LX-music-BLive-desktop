// import { getSongListSetting } from '@renderer/utils/data'
import { deduplicationList, toNewMusicInfo } from '@renderer/utils'
import musicSdk from '@renderer/utils/musicSdk'
import { markRaw, markRawList } from '@common/utils/vueTools'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { createMFMusicInfo } from '@renderer/store/blive/action'
import {
  tags,
  listInfo,
  listDetailInfo,
  selectListInfo,
  isVisibleListDetail,
  openSongListInputInfo,
  mfTagItems,
  mfSheetItems,
} from './state'
import type {
  ListDetailInfo,
  ListInfoItem,
  ListInfo,
  TagInfo,
  TagInfoItem,
  TagInfoTypeItem,
} from './state'

const cache = new Map<string, any>()

export const setTags = (tagInfo: TagInfo, source: LX.OnlineSource) => {
  tags[source] = markRaw(tagInfo)
}

export const clearList = () => {
  listInfo.list = []
  listInfo.total = 0
  listInfo.noItemLabel = ''
  listInfo.page = 1
  listInfo.key = ''
}

export const setList = (result: ListInfo, tagId: string, sortId: string, page: number) => {
  listInfo.list = markRaw([...result.list])
  if (page == 1 || (result.total && result.list.length)) listInfo.total = result.total
  else listInfo.total = result.limit * page
  listInfo.limit = result.limit
  listInfo.page = page
  listInfo.source = result.source
  listInfo.tagId = tagId
  listInfo.sortId = sortId
  if (result.list.length) listInfo.noItemLabel = ''
  else if (page == 1) listInfo.noItemLabel = window.i18n.t('no_item')
}
export const setListDetail = (result: ListDetailInfo, id: string, page: number) => {
  listDetailInfo.list = markRaw([...result.list])
  listDetailInfo.id = id
  listDetailInfo.source = result.source
  if (page == 1 || (result.total && result.list.length)) listDetailInfo.total = result.total
  else listDetailInfo.total = result.limit * page
  listDetailInfo.limit = result.limit
  listDetailInfo.page = page
  listDetailInfo.info = markRaw({ ...result.info })
  if (result.list.length) listDetailInfo.noItemLabel = ''
  else if (page == 1) listDetailInfo.noItemLabel = window.i18n.t('no_item')
}

export const setSelectListInfo = (info: ListInfoItem) => {
  selectListInfo.author = info.author
  selectListInfo.desc = info.desc
  selectListInfo.id = info.id
  selectListInfo.img = info.img
  selectListInfo.name = info.name
  selectListInfo.play_count = info.play_count
  selectListInfo.source = info.source
}
export const clearListDetail = () => {
  listDetailInfo.list = []
  listDetailInfo.id = ''
  listDetailInfo.source = 'kw'
  listDetailInfo.total = 0
  listDetailInfo.limit = 30
  listDetailInfo.page = 1
  listDetailInfo.key = null
  listDetailInfo.info = {}
  listDetailInfo.noItemLabel = ''
}

export const getTags = async<T extends LX.OnlineSource>(source: T) => {
  // 🌟 任务1：MF 框架歌单广场，source 形如 mf__<platform>
  if ((source as string).startsWith('mf__')) return await (getMfTags(source as string) as Promise<TagInfo<T>>)
  return musicSdk[source]?.songList.getTags() as Promise<TagInfo<T>>
}

// ==================== 🌟 任务1：MF 框架歌单广场 ====================

const MF_SHEET_LIMIT = 30

// MF getRecommendSheetTags 返回 { pinned: [tag...], data: [{ title, data: [tag...] }] }
// 转成 LX 的 TagInfo（pinned -> 热门标签，分组 -> 标签列表），并登记原始 tag 对象供后续取歌单列表用
const getMfTags = async(source: string): Promise<TagInfo> => {
  const platform = source.replace(/^mf__/, '')
  const res = await sendBliveMfAction<{ pinned?: any[], data?: any[] }>({ action: 'sheet_tags', data: platform }).catch((err: any): { pinned?: any[], data?: any[] } => {
    console.log(err)
    return {}
  })
  // 重建该平台的标签映射
  for (const key of mfTagItems.keys()) {
    if (key.startsWith(`${source}__`)) mfTagItems.delete(key)
  }
  let index = 0
  const toTagItem = (item: any, parentName: string): TagInfoItem => {
    const id = String(item?.id ?? `tag_${index}`)
    index++
    mfTagItems.set(`${source}__${id}`, { platform, item: markRaw(item) })
    return { parent_id: parentName, parent_name: parentName, id, name: String(item?.title ?? item?.name ?? id), source: source as LX.OnlineSource }
  }
  const hotTag = (res.pinned ?? []).map(item => toTagItem(item, 'pinned'))
  const tagGroups: TagInfoTypeItem[] = []
  for (const group of (res.data ?? [])) {
    if (!Array.isArray(group?.data)) continue
    const name = String(group.title ?? '')
    tagGroups.push({ name, list: group.data.map((item: any) => toTagItem(item, name)) })
  }
  return { tags: tagGroups, hotTag, source: source as LX.OnlineSource }
}

// 按标签取 MF 推荐歌单列表（tagId 为空 = 默认/全部）
const getMfSheetList = async(source: string, tagId: string, page: number): Promise<ListInfo> => {
  const platform = source.replace(/^mf__/, '')
  let tag: any = {}
  if (tagId) {
    let entry = mfTagItems.get(`${source}__${tagId}`)
    if (!entry) {
      // 启动后直接恢复上次选中的标签时映射尚未建立：先重建标签映射再取
      await getMfTags(source).catch(() => {})
      entry = mfTagItems.get(`${source}__${tagId}`)
    }
    tag = entry?.item ?? { id: tagId }
  }
  const res = await sendBliveMfAction<{ list: any[], isEnd: boolean }>({ action: 'sheets_by_tag', data: { platform, tag, page } })
  const list: ListInfoItem[] = res.list.map((item: any, i: number) => {
    const id = `${source}__${String(item?.id ?? `${page}_${i}`)}`
    mfSheetItems.set(id, { platform, item: markRaw(item) })
    return {
      play_count: item?.playCount == null ? '' : String(item.playCount),
      id,
      author: String(item?.artist ?? item?.author ?? ''),
      name: String(item?.title ?? item?.name ?? ''),
      time: '',
      img: item?.artwork ?? item?.coverImg ?? '',
      desc: item?.description ?? null,
      source: source as LX.OnlineSource,
      total: item?.worksNum == null ? undefined : String(item.worksNum),
    }
  })
  return {
    list,
    // MF 插件只返回 isEnd 不返回总数：未到底时多留一页
    total: res.isEnd ? (page - 1) * MF_SHEET_LIMIT + list.length : (page + 1) * MF_SHEET_LIMIT,
    page,
    limit: MF_SHEET_LIMIT,
    key: null,
    noItemLabel: '',
    source: source as LX.OnlineSource,
    tagId,
    sortId: '',
  }
}

// MF 歌单详情（歌曲列表）
const getMfListDetail = async(id: string, source: string, page: number): Promise<ListDetailInfo> => {
  const entry = mfSheetItems.get(id)
  if (!entry) {
    // 插件未加载/会话恢复后映射丢失：返回空结果而不是抛错，避免报错弹窗
    console.log('mf sheet not found: ' + id)
    return {
      list: [],
      id,
      source: source as LX.OnlineSource,
      desc: null,
      total: 0,
      page,
      limit: MF_SHEET_LIMIT,
      key: null,
      info: {},
      noItemLabel: window.i18n.t('no_item'),
    }
  }
  const res = await sendBliveMfAction<{ list: any[], isEnd: boolean, sheetItem: any }>({
    action: 'sheet_info',
    data: { platform: entry.platform, sheetItem: entry.item, page },
  })
  // 插件可能补全了歌单信息：更新映射供翻页/收藏使用
  if (res.sheetItem) entry.item = markRaw(res.sheetItem)
  const raw = entry.item ?? {}
  const list = markRawList(deduplicationList(res.list.map(createMFMusicInfo) as LX.Music.MusicInfoOnline[]))
  return {
    list,
    id,
    source: source as LX.OnlineSource,
    desc: raw.description ?? null,
    // MF 插件只返回 isEnd 不返回总数：未到底时多留一页
    total: res.isEnd ? (page - 1) * MF_SHEET_LIMIT + list.length : (page + 1) * MF_SHEET_LIMIT,
    page,
    limit: MF_SHEET_LIMIT,
    key: null,
    info: {
      name: raw.title ?? raw.name,
      img: raw.artwork ?? raw.coverImg,
      desc: raw.description,
      author: raw.artist ?? raw.author,
      play_count: raw.playCount == null ? undefined : String(raw.playCount),
    },
    noItemLabel: '',
  }
}


/**
 * 获取歌单列表
 * @param source 歌单源
 * @param tabId 类型id
 * @param sortId 排序
 * @param page 页数
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getAndSetList = async(source: LX.OnlineSource, tabId: string, sortId: string, page: number, isRefresh = false) => {
  // let source = rootState.setting.songList.source
  // let tabId = rootState.setting.songList.tagInfo.id
  // let sortId = rootState.setting.songList.sortId
  // console.log(sortId)
  let key = `slist__${source}__${sortId}__${tabId}__${page}`
  // if (state.list.list.length && state.list.key == key) return
  if (!isRefresh) {
    if (listInfo.key == key && listInfo.list.length) return
    if (cache.has(key)) {
      listInfo.key = key
      setList(cache.get(key), tabId, sortId, page)
      return
    }
  }
  listInfo.noItemLabel = window.i18n.t('list__loading')
  listInfo.key = key
  // clearList()
  // 🌟 任务1：MF 框架歌单广场
  if ((source as string).startsWith('mf__')) {
    return getMfSheetList(source as string, tabId, page).then((result) => {
      // 空结果不缓存：插件可能尚未加载完成，等其就绪后重新进入可正常拉取
      if (result.list.length) cache.set(key, result)
      if (key != listInfo.key) return
      setList(result, tabId, sortId, page)
    }).catch((error: any) => {
      clearList()
      listInfo.noItemLabel = window.i18n.t('list__load_failed')
      console.log(error)
      throw error
    })
  }
  return musicSdk[source]?.songList.getList(sortId, tabId, page).then((result: ListInfo) => {
    cache.set(key, result)
    if (key != listInfo.key) return
    setList(result, tabId, sortId, page)
  }).catch((error: any) => {
    clearList()
    listInfo.noItemLabel = window.i18n.t('list__load_failed')
    console.log(error)
    throw error
  })
}

/**
 * 获取歌单内单页歌曲
 * @param id 歌单id
 * @param source 歌单源
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getListDetail = async(id: string, source: LX.OnlineSource, page: number, isRefresh = false): Promise<ListDetailInfo> => {
  let key = `sdetail__${source}__${id}__${page}`
  if (!isRefresh && cache.has(key)) return cache.get(key)

  // 🌟 任务1：MF 框架歌单详情
  if ((source as string).startsWith('mf__')) {
    return getMfListDetail(id, source as string, page).then((result) => {
      // 空结果不缓存：插件可能尚未加载完成，等其就绪后重新进入可正常拉取
      if (result.list.length) cache.set(key, result)
      return result
    })
  }

  return musicSdk[source]?.songList.getListDetail(id, page).then((result: ListDetailInfo) => {
    result.list = markRawList(deduplicationList(result.list.map(m => toNewMusicInfo(m)) as LX.Music.MusicInfoOnline[]))
    cache.set(key, result)
    return result
  })
}

/**
 * 获取歌单内全部歌曲
 * @param id 歌单id
 * @param source 歌单源
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getListDetailAll = async(id: string, source: LX.OnlineSource, isRefresh = false): Promise<LX.Music.MusicInfoOnline[]> => {
  // 🌟 任务1：MF 歌单逐页拉取直到 isEnd（total <= page*limit 即到底），防御性上限 20 页
  if ((source as string).startsWith('mf__')) {
    const list: LX.Music.MusicInfoOnline[] = []
    for (let page = 1; page <= 20; page++) {
      const result = await getListDetail(id, source, page, isRefresh)
      list.push(...result.list)
      if (!result.list.length || result.total <= page * result.limit) break
    }
    return deduplicationList(list)
  }
  // console.log(source, id)
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  const loadData = (id: string, page: number): Promise<ListDetailInfo> => {
    let key = `sdetail__${source}__${id}__${page}`
    if (isRefresh && cache.has(key)) cache.delete(key)
    return cache.has(key)
      ? Promise.resolve(cache.get(key))
      : musicSdk[source]?.songList.getListDetail(id, page).then((result: ListDetailInfo) => {
        result.list = markRawList(deduplicationList(result.list.map(m => toNewMusicInfo(m)) as LX.Music.MusicInfoOnline[]))
        cache.set(key, result)
        return result
      }) ?? Promise.reject(new Error('source not found' + source))
  }
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  return loadData(id, 1).then((result: ListDetailInfo) => {
    if (result.total <= result.limit) return result.list

    let maxPage = Math.ceil(result.total / result.limit)
    // eslint-disable-next-line @typescript-eslint/promise-function-async
    const loadDetail = (loadPage = 2): Promise<ListDetailInfo['list']> => {
      return loadPage == maxPage
        ? loadData(id, loadPage).then((result: ListDetailInfo) => result.list)
        // eslint-disable-next-line @typescript-eslint/promise-function-async
        : loadData(id, loadPage).then((result1: ListDetailInfo) => loadDetail(++loadPage).then((result2: ListDetailInfo['list']) => [...result1.list, ...result2]))
    }
    return loadDetail().then(result2 => [...result.list, ...result2])
  }).then((list: ListDetailInfo['list']) => deduplicationList(list))
}


/**
 * 获取并设置歌单内单页歌曲
 * @param id 歌单id
 * @param source 歌单源
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getAndSetListDetail = async(id: string, source: LX.OnlineSource, page: number, isRefresh = false) => {
  let key = `sdetail__${source}__${id}__${page}`

  if (!isRefresh && listDetailInfo.key == key && listDetailInfo.list.length) return

  listDetailInfo.key = key
  listDetailInfo.noItemLabel = window.i18n.t('list__loading')

  return getListDetail(id, source, page, isRefresh).then((result: ListDetailInfo) => {
    if (key != listDetailInfo.key) return
    setListDetail(result, id, page)
  }).catch((error: any) => {
    clearListDetail()
    listDetailInfo.noItemLabel = window.i18n.t('list__load_failed')
    console.log(error)
    throw error
  })
}

export const setVisibleListDetail = (visible: boolean) => {
  isVisibleListDetail.value = visible
}

export const setOpenSongListInputInfo = (text: string, source: string) => {
  openSongListInputInfo.text = text
  openSongListInputInfo.source = source
}
