import { dialog } from '@renderer/plugins/Dialog'

// IDs are scoped to one provider, including the alias of an MF plugin.
export const stableId = value => {
  const id = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  return /^(?:0+|-\d+|null|undefined|NaN|空)$/i.test(id) ? '' : id
}
const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
export const sameName = (a, b) => !!normalize(a) && normalize(a) === normalize(b)
// A parenthesized alias can narrow the candidates but never proves identity.
const artistKey = name => normalize(name).replace(/\s*\([^()]+\)$/, '').trim()
export const sameArtist = (a, b) => !!artistKey(a) && artistKey(a) === artistKey(b)

export function artistsOf(row, fallback = '') {
  const raw = [row.artists, row.singers, row.singerList, row.singer, row.artist].find(v => Array.isArray(v) && v.length)
  const single = [row.artist, row.singer].find(v => v && typeof v === 'object' && !Array.isArray(v))
  const names = [row.artist, row.singer, row.singerName, row.singername, row.artistName, row.ARTIST, fallback].find(v => typeof v === 'string' && v.trim())
  const parts = names?.split(/\s*(?:、|，|;|；|,|&|\s\/\s)\s*/).filter(Boolean) ?? []
  const ids = String(row.singerMID || row.singerMid || row.artistId || row.artistID || row.artistid || row.artist_id || row.singer_id || row.singerId || row.singerid || row.ARTISTID || '').split(/[,;&|、]/)
  const entries = raw || (single ? [single] : parts)
  const artists = new Map()
  entries.forEach((entry, i) => {
    if (!entry) return
    const name = String(typeof entry === 'string' ? entry : entry.name ?? entry.singerName ?? entry.artistName ?? entry.author_name ?? parts[i] ?? '').trim()
    const id = stableId(entry.mid || entry.singerMID || entry.singerMid || entry.id || entry.singerId || entry.singerid || entry.artistId || entry.artistid || entry.author_id || (entries.length === ids.length ? ids[i] : ''))
    if (name) artists.set(id ? 'id:' + id : 'name:' + normalize(name), { name, id })
  })
  return [...artists.values()]
}

export function songHint(song) {
  const meta = song.meta ?? song
  const mf = meta.mfSong ?? {}
  const platform = meta.mfPlatform || mf._platform || mf.platform
  const source = platform ? 'mf__' + platform : song.source === 'local' ? 'all' : song.source
  return {
    source,
    name: song.name,
    songId: source === 'all' ? '' : stableId(song.meta ? meta.songId : song.songmid),
    hash: source === 'kg' ? stableId(meta.hash).toLowerCase() : '',
    albumId: source === 'all' ? '' : stableId(meta.albumMid) || stableId(meta.albumId) || stableId(mf.albumId ?? mf.albumID ?? mf.album?.id),
    albumName: mf.album?.title || mf.album?.name || meta.albumName || mf.albumName || '',
    artists: artistsOf(platform ? mf : meta, song.singer),
  }
}

// Only use an opaque token in the URL, never a local path or raw plugin data.
const hints = new Map()
let sequence = 0
export const getLookup = (token, source) => {
  const hint = hints.get(token)
  return hint?.source === source ? hint : null
}
export const openSongCatalog = (router, song, type, openNested) => {
  if (!song) return
  const hint = songHint(song)
  const text = type === 'artist' ? hint.artists.map(a => a.name).join('、') : hint.albumName || hint.albumId
  if (!text) return dialog(window.i18n.t('search_detail_unavailable'))
  if (openNested) return openNested(type, hint, text)
  const lookup = 'catalog-' + ++sequence
  hints.set(lookup, hint)
  if (hints.size > 32) hints.delete(hints.keys().next().value)
  return router.push({ path: '/search', query: { source: hint.source, type, text, page: 1, lookup } })
}

export const matchesId = (item, id) => !!stableId(id) && [item.rawId, item.altId].some(value => stableId(value) === stableId(id))
export const sameTrack = (a, b) => {
  if (a.source !== b.source || a.source === 'all') return false
  if (a.albumId && b.albumId && a.albumId !== b.albumId) return false
  if (a.hash && b.hash) return a.hash === b.hash
  if (a.songId && b.songId) return a.songId === b.songId
  return !!a.albumId && a.albumId === b.albumId && sameName(a.name, b.name) && a.artists.some(x => b.artists.some(y => sameArtist(x.name, y.name)))
}

export function mergeCredits(credits, artists) {
  if (!credits?.length) return artistsOf({ artists })
  return credits.map(credit => {
    if (credit.id) return credit
    const options = artistsOf({ artists: artists.filter(a => a.id && sameArtist(a.name, credit.name)) })
    return options.length === 1 ? options[0] : credit
  })
}

export function recoverHint(hint, songs) {
  const matches = songs.map(songHint).filter(track => sameTrack(hint, track))
  const albums = new Set(matches.map(t => t.albumId).filter(Boolean))
  const artists = mergeCredits(hint.artists, matches.flatMap(t => t.artists))
  return { ...hint, artists, albumId: hint.albumId || (albums.size === 1 ? [...albums][0] : '') }
}
