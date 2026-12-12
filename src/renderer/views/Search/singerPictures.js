import { httpFetch } from '@renderer/utils/request'

const cache = new Map()
const pending = new Map()

const fetchPicture = async(source, id) => {
  const url = source === 'kg'
    ? 'https://mobiles.kugou.com/api/v3/singer/info?format=json&singerid=' + id
    : 'https://c.musicapp.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceType=2002&resourceId=' + id
  const { body } = await httpFetch(url, { timeout: 4500 }).promise
  let img
  if (source === 'kg') {
    if (body?.status != 1 || (body.data?.singerid != null && String(body.data.singerid) !== id)) return ''
    img = body.data?.imgurl
  } else {
    const singer = body?.resource?.find(item => String(item.singerId) === id)
    img = singer?.imgs?.find(item => item.img)?.img || singer?.miguSingerPicItems?.find(item => item.img)?.img
  }
  return typeof img === 'string' && /^https?:\/\//i.test(img) ? img.replace(/^http:/i, 'https:').replace('{size}', '240') : ''
}

const getPicture = (source, id) => {
  const key = source + ':' + id
  if (cache.has(key)) return cache.get(key)
  if (!pending.has(key)) {
    const request = fetchPicture(source, id).then(img => {
      if (img) {
        if (cache.size >= 300) cache.delete(cache.keys().next().value)
        cache.set(key, img)
      }
      return img
    }).finally(() => pending.delete(key))
    pending.set(key, request)
  }
  return pending.get(key)
}

// 只补搜索接口未返回的头像，不阻塞列表或影响已打开的详情。
export const fillSingerPictures = async(list, isCurrent) => {
  const queue = list.filter(item => !item.img && (item.source === 'kg' || item.source === 'mg') && /^\d+$/.test(item.rawId))
  const worker = async() => {
    while (queue.length && isCurrent()) {
      const item = queue.shift()
      try {
        const img = await getPicture(item.source, String(item.rawId))
        if (isCurrent() && img && !item.img) item.img = img
      } catch {
        // 歌手资料接口可能暂时不可用，下次搜索时重试。
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, worker))
}
