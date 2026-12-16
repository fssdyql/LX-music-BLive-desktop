import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'
import { signRequest } from './utils'
import { httpFetch } from '../../request'

const isSong = item => item?.mid && (item.title || item.name)

export default {
  limit: 50,
  total: 0,
  page: 0,
  allPage: 1,
  successCode: 0,
  async musicSearch(str, page, limit, type = 0) {
    const key = type === 2 ? 'album' : type === 1 ? 'singer' : 'song'
    // 服务端偶尔会返回 code=0、sum=0 的假空页，使用独立请求复核。
    let emptyCount = 0
    let lastError
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, attempt * 250))
      const request = {
        comm: {
          _channelid: '0',
          _os_version: '6.2.9200-2',
          ct: '19',
          cv: '2151',
          guid: '1F70E520B2EAA7D25E11760783C53CA9',
          patch: '118',
          psrf_access_token_expiresAt: 0,
          psrf_qqaccess_token: '',
          psrf_qqopenid: '',
          psrf_qqunionid: '',
          tmeAppID: 'qqmusic',
          tmeLoginType: 0,
          uin: '0',
          wid: '7223299733393904640',
        },
        'music.search.SearchCgiService': {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: {
            grp: 1,
            num_per_page: limit,
            page_num: page,
            query: str,
            remoteplace: 'txt.newclient.top',
            search_type: type,
            searchid: this.getSearchId(),
          },
        },
      }
      const param = request['music.search.SearchCgiService'].param
      if (attempt === 1) {
        delete param.remoteplace
        param.searchid = String(Date.now()) + String(Math.floor(Math.random() * 1000000)).padStart(6, '0')
      }
      try {
        const { body } = await signRequest(attempt === 1 ? {
          comm: { ct: '11', cv: '14090508', v: '14090508', tmeAppID: 'qqmusic', os_ver: '12', nettype: '1020' },
          req: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicMobile',
            param: { ...param, highlight: 0, nqc_flag: 0, multi_zhida: 0, cat: 2, sin: 0, sem: 0 },
          },
        } : request, 5000)
        const req = body?.['music.search.SearchCgiService'] ?? body?.req ?? body?.req_0
        if (body?.code != 0 || req?.code != 0 || !req.data) continue
        const data = req.data
        const section = data.body?.[key] ?? data[key]
        const list = Array.isArray(section) ? section : section?.list ?? section?.itemlist
        if (Array.isArray(list) && list.length) {
          const usable = type === 0 ? list.some(isSong) : list.some(item => item?.[key + 'Name'] || item?.name)
          if (usable) return { ...data, body: { [key]: { list } } }
        } else if (data.meta?.sum != null && Number(data.meta.sum) <= (page - 1) * limit) {
          emptyCount++
        }
      } catch (error) {
        lastError = error
      }
    }
    if (emptyCount >= 2) return { meta: { sum: 0 }, body: { [key]: { list: [] } } }
    throw lastError ?? new Error('Invalid QQ search response')
  },
  async getCatalogPage(type, mid, begin = 0) {
    const request = {
      req: type === 'artist' ? {
        module: 'musichall.song_list_server',
        method: 'GetSingerSongList',
        param: { singerMid: mid, begin, num: 50, order: 1 },
      } : {
        module: 'music.musichallAlbum.AlbumSongList',
        method: 'GetAlbumSongList',
        param: { albumMid: mid, begin, num: 50, order: 2 },
      },
    }
    const url = 'https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=' + encodeURIComponent(JSON.stringify(request))
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { body } = attempt ? await signRequest(request, 5000) : await httpFetch(url, { timeout: 5000 }).promise
        const data = body?.req?.data
        if (body?.code != 0 || body.req?.code != 0 || !Array.isArray(data?.songList)) continue
        const rows = data.songList.map(row => row?.songInfo ?? row)
        if (rows.some(isSong) || (!rows.length && Number(data.totalNum) <= begin)) return { rows, total: Number(data.totalNum ?? data.total) || begin + rows.length }
      } catch (error) {
        if (attempt) throw error
      }
    }
    throw new Error('Invalid QQ ' + type + ' response')
  },
  async getArtistSongs(singerMid) {
    const { rows } = await this.getCatalogPage('artist', singerMid)
    return this.handleResult(rows)
  },
  async getAlbumSongs(albumMid) {
    const songs = new Map()
    let begin = 0
    while (true) {
      const { rows, total } = await this.getCatalogPage('album', albumMid, begin)
      const before = songs.size
      for (const song of this.handleResult(rows)) songs.set(song.songmid, song)
      begin += rows.length
      if (begin >= total || songs.size === before) return Array.from(songs.values())
    }
  },
  /**
   * PC 客户端版 searchid：32 位大写十六进制 GUID + 5 位补零随机数 = 37 字符。
   * 对应 QQ 音乐 PC 端 searchid 形状（服务端只需要唯一的会话 ID，形状一致即可）。
   */
  getSearchId() {
    let guid = ''
    for (let i = 0; i < 32; i++) guid += Math.floor(Math.random() * 16).toString(16)
    return guid.toUpperCase() + String(Math.floor(Math.random() * 100000)).padStart(5, '0')
  },
  handleResult(rawList) {
    // console.log(rawList)
    if (!rawList || !Array.isArray(rawList)) return []
    const list = []
    rawList.forEach(item => {
      if (!isSong(item)) return

      let types = []
      let _types = {}
      const file = item.file ?? {}
      if (file.size_128mp3 > 0) {
        let size = sizeFormate(file.size_128mp3)
        types.push({ type: '128k', size })
        _types['128k'] = {
          size,
        }
      }
      if (file.size_320mp3 > 0) {
        let size = sizeFormate(file.size_320mp3)
        types.push({ type: '320k', size })
        _types['320k'] = {
          size,
        }
      }
      if (file.size_flac > 0) {
        let size = sizeFormate(file.size_flac)
        types.push({ type: 'flac', size })
        _types.flac = {
          size,
        }
      }
      if (file.size_hires > 0) {
        let size = sizeFormate(file.size_hires)
        types.push({ type: 'flac24bit', size })
        _types.flac24bit = {
          size,
        }
      }
      // 🌟 臻品音质 / 臻品音质2.0 / 臻品母带
      if (file.size_new?.[1]) {
        let size = sizeFormate(file.size_new[1])
        types.push({ type: 'atmos', size })
        _types.atmos = {
          size,
        }
      }
      if (file.size_new?.[2]) {
        let size = sizeFormate(file.size_new[2])
        types.push({ type: 'atmos_plus', size })
        _types.atmos_plus = {
          size,
        }
      }
      if (file.size_new?.[0]) {
        let size = sizeFormate(file.size_new[0])
        types.push({ type: 'master', size })
        _types.master = {
          size,
        }
      }
      // types.reverse()
      let albumId = ''
      let albumName = ''
      if (item.album) {
        albumName = item.album.name
        albumId = item.album.mid
      }
      list.push({
        singer: formatSingerName(item.singer ?? [], 'name'),
        artists: item.singer?.map?.(s => ({ name: s.name, id: s.mid || s.id })),
        // name: item.name + (item.title_extra ?? ''),
        name: item.title || item.name,
        albumName,
        albumId,
        source: 'tx',
        interval: item.interval ? formatPlayTime(item.interval) : null,
        songId: item.id,
        albumMid: item.album?.mid ?? '',
        strMediaMid: file.media_mid || item.mid,
        songmid: item.mid,
        img: (albumId === '' || albumId === '空')
          ? item.singer?.length ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg` : ''
          : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumId}.jpg`,
        types,
        _types,
        typeUrl: {},
      })
    })
    // console.log(list)
    return list
  },
  search(str, page = 1, limit) {
    if (limit == null) limit = this.limit
    return this.musicSearch(str, page, limit).then(({ body, meta }) => {
      let list = this.handleResult(body.song.list)

      // 接口返回的 total 偏大（估算值），不足一页即视为最后一页，按实际数量重算；
      // 判断用过滤前的原始数量，避免 handleResult 过滤导致误判提前结束
      const rawLength = body.song?.list?.length ?? 0
      this.total = rawLength < limit
        ? (page - 1) * limit + rawLength
        : Math.max(meta?.sum ?? 0, page * limit + 1)
      this.page = page
      this.allPage = Math.ceil(this.total / limit)

      return Promise.resolve({
        list,
        allPage: this.allPage,
        limit,
        total: this.total,
        source: 'tx',
      })
    })
  },
}
