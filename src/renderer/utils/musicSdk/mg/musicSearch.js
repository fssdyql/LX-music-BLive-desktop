import { httpFetch } from '../../request'
import { sizeFormate, formatPlayTime } from '../../index'
import { toMD5, formatSingerName } from '../utils'

export const createSignature = (time, str) => {
  const deviceId = '963B7AA0D21511ED807EE5846EC87D20'
  const signatureMd5 = '6cdc72a439cef99a3418d2a78aa28c73'
  const sign = toMD5(`${str}${signatureMd5}yyapp2d16148780a1dcc7408e06336b98cfd50${deviceId}${time}`)
  return { sign, deviceId }
}

const pending = new Map()

export default {
  limit: 20,
  total: 0,
  page: 0,
  allPage: 1,

  musicSearch(str, page, limit, category = 'song') {
    const key = JSON.stringify([category, str, page, limit])
    if (!pending.has(key)) {
      const request = this.fetchSearch(str, page, limit, category).finally(() => pending.delete(key))
      pending.set(key, request)
    }
    return pending.get(key)
  },
  async fetchSearch(str, page, limit, category) {
    const switches = { song: 0, album: 0, singer: 0, tagSong: 0, mvSong: 0, bestShow: 0, songlist: 0, lyricSong: 0, [category]: 1 }
    const params = new URLSearchParams({ text: str, pageNo: page, pageSize: limit, searchSwitch: JSON.stringify(switches), isCorrect: 0, isCopyright: 1, sort: 0, sid: 'USS' })
    const urls = ['https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/search_all.do', 'https://jadeite.migu.cn/music_search/v3/search/searchAll']
    for (const [index, url] of urls.entries()) {
      const timestamp = String(Date.now())
      const { sign, deviceId } = createSignature(timestamp, str)
      try {
        const { body } = await httpFetch(url + '?' + params.toString(), {
          timeout: index ? 6500 : 3500,
          headers: { uiVersion: 'A_music_3.6.1', deviceId, timestamp, sign, channel: '0146921', 'User-Agent': 'Mozilla/5.0 (Linux; Android 11; MI 11) AppleWebKit/534.30' },
        }).promise
        const data = body?.[category + 'ResultData']
        const rows = category === 'song' ? data?.resultList : data?.result ?? data?.resultList
        if (body?.code !== '000000' || !data) continue
        if (Number(data.totalCount) === 0 && !rows?.length) return body
        if (!Array.isArray(rows)) continue
        if (category === 'song' && rows.length && !rows.flat().some(row => (row?.songId || row?.id) && row.copyrightId)) continue
        if (rows.length || page > 1) return body
      } catch (err) {
        if (index) throw err
      }
    }
    throw new Error('Invalid MG search response')
  },
  filterData(rawData) {
    const list = []
    const ids = new Set()

    rawData.flat().forEach(data => {
      const songId = data?.songId || data?.id
      if (!songId || !data.copyrightId || ids.has(data.copyrightId)) return
      ids.add(data.copyrightId)

      const types = []
      const _types = {}
      const formats = [data.audioFormats, data.newRateFormats, data.rateFormats].find(list => Array.isArray(list) && list.length) ?? []
      formats.forEach(type => {
        const bytes = Number(type?.asize || type?.isize || type?.size)
        const size = bytes > 0 ? sizeFormate(bytes) : null
        switch (type?.formatType) {
          case 'PQ':
            types.push({ type: '128k', size })
            _types['128k'] = {
              size,
            }
            break
          case 'HQ':
            types.push({ type: '320k', size })
            _types['320k'] = {
              size,
            }
            break
          case 'SQ':
            types.push({ type: 'flac', size })
            _types.flac = {
              size,
            }
            break
          case 'ZQ24':
            types.push({ type: 'flac24bit', size })
            _types.flac24bit = {
              size,
            }
            break
        }
      })

      let img = data.img3 || data.img2 || data.img1 || data.imgItems?.[0]?.img || null
      if (img && !/https?:/.test(img)) img = 'https://d.musicapp.migu.cn' + img

      list.push({
        singer: formatSingerName(data.singerList ?? data.singers ?? []),
        artists: (data.singerList ?? data.singers ?? []).map?.(s => ({ name: s.name ?? s.singerName, id: s.id ?? s.singerId })),
        name: data.name,
        albumName: data.album ?? data.albums?.[0]?.name,
        albumId: data.albumId ?? data.albums?.[0]?.id,
        songmid: songId,
        copyrightId: data.copyrightId,
        source: 'mg',
        interval: data.duration ? formatPlayTime(data.duration) : null,
        img,
        lrc: null,
        lrcUrl: data.lrcUrl ?? data.lyricUrl,
        mrcUrl: data.mrcurl ?? data.mrcUrl,
        trcUrl: data.trcUrl,
        types,
        _types,
        typeUrl: {},
      })
    })
    return list
  },
  async search(str, page = 1, limit) {
    limit = Math.min(limit ?? this.limit, this.limit)
    const { songResultData } = await this.musicSearch(str, page, limit)
    const rows = songResultData.resultList ?? []
    const list = this.filterData(rows)
    if (rows.length && !list.length) throw new Error('Invalid MG song data')
    const total = Number(songResultData.totalCount ?? list.length)
    return { list, allPage: Math.ceil(total / limit), limit, total, source: 'mg' }
  },
}
