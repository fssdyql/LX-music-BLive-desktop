// import { getLeaderboardSetting } from '@renderer/utils/data'
import { deduplicationList, toNewMusicInfo } from '@renderer/utils'
import musicSdk from '@renderer/utils/musicSdk'
import { markRaw, markRawList } from '@common/utils/vueTools'
import { sendBliveMfAction } from '@renderer/utils/ipc'
import { createMFMusicInfo } from '@renderer/store/blive/action'
import { boards, mfBoardItems, type Board, type BoardItem, listDetailInfo, type ListDetailInfo } from './state'

const cache = new Map<string, any>()

export const setBoard = (board: Board, source: LX.OnlineSource) => {
  boards[source] = markRaw(board)
}

export const setListDetail = (result: ListDetailInfo, id: string, page: number) => {
  listDetailInfo.list = markRaw([...result.list])
  listDetailInfo.id = id
  listDetailInfo.source = result.source
  if (page == 1 || (result.total && result.list.length)) listDetailInfo.total = result.total
  else listDetailInfo.total = result.limit * page
  listDetailInfo.limit = result.limit
  listDetailInfo.page = page

  if (result.list.length) listDetailInfo.noItemLabel = ''
  else if (page == 1) listDetailInfo.noItemLabel = window.i18n.t('no_item')
}
export const clearListDetail = () => {
  listDetailInfo.list = []
  listDetailInfo.id = ''
  listDetailInfo.source = null
  listDetailInfo.total = 0
  listDetailInfo.limit = 30
  listDetailInfo.page = 1
  listDetailInfo.key = null
  listDetailInfo.noItemLabel = ''
}

export const getBoardsList = async(source: LX.OnlineSource) => {
  // const source = (await getLeaderboardSetting()).source as LX.OnlineSource
  // 🌟 MF 框架：source 形如 mf__<platform>，走插件排行榜
  if ((source as string).startsWith('mf__')) return getMfBoardsList(source as string)
  return musicSdk[source]?.leaderboard.getBoards() as Promise<Board>
}

// ==================== 🌟 MF 框架排行榜 ====================

// MF getTopLists 返回分组结构 [{ title, data: [榜单...] }]，也兼容返回扁平榜单数组的插件
const getMfBoardsList = async(source: string): Promise<Board> => {
  const platform = source.replace(/^mf__/, '')
  // 插件可能不支持排行榜：失败时返回空榜单列表而不是抛错
  const groups = await sendBliveMfAction<any[]>({ action: 'toplists', data: platform }).catch((err: any) => {
    console.log(err)
    return []
  })
  // 重建该平台的榜单映射
  for (const key of mfBoardItems.keys()) {
    if (key.startsWith(`${source}__`)) mfBoardItems.delete(key)
  }
  const list: BoardItem[] = []
  let index = 0
  const addItem = (item: any) => {
    const bangid = String(item?.id ?? index)
    const id = `${source}__${index}`
    index++
    mfBoardItems.set(id, { platform, item: markRaw(item) })
    list.push({ id, name: String(item?.title ?? item?.name ?? bangid), bangid })
  }
  for (const group of (groups ?? [])) {
    if (Array.isArray(group?.data)) for (const item of group.data) addItem(item)
    else if (group) addItem(group)
  }
  return { list, source: source as LX.OnlineSource }
}

const getMfListDetail = async(id: string, page: number): Promise<ListDetailInfo> => {
  let entry = mfBoardItems.get(id)
  if (!entry) {
    // 启动后直接恢复上次选中的 MF 榜单时映射表尚未建立：先拉取该平台榜单列表重建映射再重试
    const source = id.replace(/__\d+$/, '')
    await getMfBoardsList(source).catch(() => {})
    entry = mfBoardItems.get(id)
  }
  if (!entry) {
    // 插件未加载/榜单已不存在：返回空结果而不是抛错，避免报错弹窗
    console.log('mf board not found: ' + id)
    return {
      list: [],
      total: 0,
      page,
      limit: 100,
      key: null,
      source: 'local' as unknown as LX.OnlineSource,
      id,
      noItemLabel: window.i18n.t('no_item'),
    }
  }
  const result = await sendBliveMfAction<{ list: any[], isEnd: boolean }>({
    action: 'toplist_detail',
    data: { platform: entry.platform, topListItem: entry.item, page },
  })
  const limit = 100
  const list = markRawList(deduplicationList(result.list.map(createMFMusicInfo)) as LX.Music.MusicInfoOnline[])
  return {
    list,
    // MF 插件只返回 isEnd 不返回总数：未到底时多留一页
    total: result.isEnd ? (page - 1) * limit + list.length : (page + 1) * limit,
    page,
    limit,
    key: null,
    source: 'local' as unknown as LX.OnlineSource,
    id,
    noItemLabel: '',
  }
}

/**
 * 获取排行榜内单页歌曲
 * @param id 排行榜id  {souce}__{id}
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getListDetail = async(id: string, page: number, isRefresh = false): Promise<ListDetailInfo> => {
  // let [source, bangId] = tabId.split('__')
  // if (!bangId) return
  let key = `${id}__${page}`

  if (!isRefresh && cache.has(key)) return cache.get(key)

  if (id.startsWith('mf__')) {
    return getMfListDetail(id, page).then((result) => {
      // 空结果不缓存：插件可能尚未加载完成，等其就绪后重新进入可正常拉取
      if (result.list.length) cache.set(key, result)
      return result
    })
  }

  const [source, bangId] = id.split('__') as [LX.OnlineSource, string]

  return musicSdk[source]?.leaderboard?.getList(bangId, page).then((result: ListDetailInfo) => {
    result.list = markRawList(deduplicationList(result.list.map(m => toNewMusicInfo(m)) as LX.Music.MusicInfoOnline[]))
    cache.set(key, result)
    return result
  })
}


/**
 * 获取排行榜内全部歌曲
 * @param id 排行榜id  {souce}__{id}
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getListDetailAll = async(id: string, isRefresh = false): Promise<LX.Music.MusicInfoOnline[]> => {
  // 🌟 MF 榜单：逐页拉取直到 isEnd（total <= page*limit 即到底），防御性上限 20 页
  if (id.startsWith('mf__')) {
    const list: LX.Music.MusicInfoOnline[] = []
    for (let page = 1; page <= 20; page++) {
      const result = await getListDetail(id, page, isRefresh)
      list.push(...result.list)
      if (!result.list.length || result.total <= page * result.limit) break
    }
    return deduplicationList(list)
  }
  const [source, bangId] = id.split('__') as [LX.OnlineSource, string]
  // console.log(source, id)
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  const loadData = async(id: string, page: number): Promise<ListDetailInfo> => {
    let key = `${source}__${id}__${page}`
    if (!isRefresh && cache.has(key)) return cache.get(key)

    return musicSdk[source]?.leaderboard.getList(id, page).then((result: ListDetailInfo) => {
      result.list = markRawList(deduplicationList(result.list.map(m => toNewMusicInfo(m)) as LX.Music.MusicInfoOnline[]))
      cache.set(key, result)
      return result
    }) ?? Promise.reject(new Error('source not found' + source))
  }
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  return loadData(bangId, 1).then((result: ListDetailInfo) => {
    if (result.total <= result.limit) return result.list

    let maxPage = Math.ceil(result.total / result.limit)
    // eslint-disable-next-line @typescript-eslint/promise-function-async
    const loadDetail = (loadPage = 2): Promise<ListDetailInfo['list']> => {
      return loadPage == maxPage
        ? loadData(bangId, loadPage).then((result: ListDetailInfo) => result.list)
        // eslint-disable-next-line @typescript-eslint/promise-function-async
        : loadData(bangId, loadPage).then((result1: ListDetailInfo) => loadDetail(++loadPage).then((result2: ListDetailInfo['list']) => [...result1.list, ...result2]))
    }
    return loadDetail().then(result2 => [...result.list, ...result2])
  }).then((list: ListDetailInfo['list']) => deduplicationList(list))
}


/**
 * 获取并设置排行榜内单页歌曲
 * @param id 排行榜id  {souce}__{id}
 * @param isRefresh 是否跳过缓存
 * @returns
 */
export const getAndSetListDetail = async(id: string, page: number, isRefresh = false) => {
  // let [source, bangId] = tabId.split('__')
  // if (!bangId) return
  let key = `${id}__${page}`

  if (!isRefresh && listDetailInfo.key == key && listDetailInfo.list.length) return

  listDetailInfo.key = key
  listDetailInfo.noItemLabel = window.i18n.t('list__loading')

  return getListDetail(id, page, isRefresh).then((result: ListDetailInfo) => {
    if (key != listDetailInfo.key) return
    setListDetail(result, id, page)
  }).catch((error: any) => {
    clearListDetail()
    listDetailInfo.noItemLabel = window.i18n.t('list__load_failed')
    console.log(error)
    throw error
  })
}
