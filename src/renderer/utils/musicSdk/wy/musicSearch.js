import { sizeFormate, formatPlayTime } from '../../index'
import { eapiRequest } from './utils/index'

export default {
  limit: 30,
  async musicSearch(str, page, limit) {
    const params = { limit, offset: limit * (page - 1), total: true }
    const requests = [
      ['/api/search/song/list/page', { ...params, keyword: str, needCorrect: '1', channel: 'typing', scene: 'normal' }],
      ['/api/cloudsearch/pc', { ...params, s: str, type: 1 }],
    ]
    let error = new Error('Invalid WY search response')
    for (const [url, data] of requests) {
      try {
        const { body } = await eapiRequest(url, data).promise
        if (body?.code !== 200) continue
        const rows = body.data?.resources ?? body.result?.songs
        const total = body.data?.totalCount ?? body.result?.songCount
        if (total === 0 && !rows) return { list: [], total }
        if (!Array.isArray(rows)) continue
        const list = this.handleResult(rows)
        if (rows.length && !list.length) continue
        return { list, total: total ?? params.offset + list.length }
      } catch (err) { error = err }
    }
    throw error
  },
  getSinger(singers) {
    let arr = []
    singers.forEach(singer => {
      if (singer?.name) arr.push(singer.name)
    })
    return arr.join('、')
  },
  handleResult(rawList) {
    // console.log(rawList)
    if (!rawList) return []
    return rawList.map(row => row?.baseInfo?.simpleSongData ?? row)
      .filter(item => item?.id && item.name && Array.isArray(item.ar))
      .map(item => {
        const types = []
        const _types = {}
        let size

        // 🌟 臻品母带 / 臻品音质
        if (item.privilege?.maxBrLevel == 'jymaster') {
          types.push({ type: 'master', size: null })
          _types.master = {
            size: null,
          }
        } else if (item.privilege?.maxBrLevel == 'jyeffect') {
          types.push({ type: 'atmos', size: null })
          _types.atmos = {
            size: null,
          }
        }
        if (item.privilege?.maxBrLevel == 'hires' || _types.master || _types.atmos) {
          size = item.hr ? sizeFormate(item.hr.size) : null
          types.push({ type: 'flac24bit', size })
          _types.flac24bit = {
            size,
          }
        }
        switch (item.privilege?.maxbr) {
          case 999000:
            size = item.sq ? sizeFormate(item.sq.size) : null
            types.push({ type: 'flac', size })
            _types.flac = {
              size,
            }
          case 320000:
            size = item.h ? sizeFormate(item.h.size) : null
            types.push({ type: '320k', size })
            _types['320k'] = {
              size,
            }
          case 192000:
          case 128000:
            size = item.l ? sizeFormate(item.l.size) : null
            types.push({ type: '128k', size })
            _types['128k'] = {
              size,
            }
        }

        types.reverse()

        return {
          singer: this.getSinger(item.ar),
          artists: item.ar?.filter(Boolean).map(s => ({ name: s.name, id: s.id })),
          name: item.name,
          albumName: item.al?.name,
          albumId: item.al?.id,
          source: 'wy',
          interval: formatPlayTime(item.dt / 1000),
          songmid: item.id,
          img: item.al?.picUrl,
          lrc: null,
          types,
          _types,
          typeUrl: {},
        }
      })
  },
  async search(str, page = 1, limit = this.limit) {
    limit ??= this.limit
    const { list, total } = await this.musicSearch(str, page, limit)
    return { list, total, limit, allPage: Math.ceil(total / limit), source: 'wy' }
  },
}
