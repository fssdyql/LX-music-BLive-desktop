// 统一歌词解析器（移植自 LX-BLive core/LyricParser.js）
// 支持格式：普通 LRC / 增强 LRC(行内 <mm:ss.xx>) / QQ QRC / 网易 YRC / 酷狗 KRC / LX 逐字歌词
// 统一输出行结构: { t(秒), d(秒), text, words: [{t, d, text}]|null, tl(翻译), rl(罗马音) }

export interface LyricWord {
  t: number
  d: number
  text: string
}

export interface LyricLine {
  t: number
  d: number
  text: string
  words: LyricWord[] | null
  tl?: string
  rl?: string
}

export interface ParsedLyric {
  lines: LyricLine[]
  hasWords: boolean
  hasTrans: boolean
  hasRoma: boolean
}

// 行内 <mm:ss.xx> 逐字时间（增强 LRC，部分 MF 插件返回此格式）
const parseElrcWords = (body: string): LyricWord[] | null => {
  const re = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g
  const marks: Array<{ t: number, start: number, end: number }> = []
  let m
  while ((m = re.exec(body))) {
    const frac = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0
    marks.push({ t: parseInt(m[1]) * 60 + parseInt(m[2]) + frac, start: m.index, end: re.lastIndex })
  }
  if (!marks.length) return null
  const words: LyricWord[] = []
  for (let i = 0; i < marks.length; i++) {
    const text = body.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : undefined)
    if (!text) continue
    const d = i + 1 < marks.length ? Math.max(0, marks[i + 1].t - marks[i].t) : 1
    words.push({ t: marks[i].t, d, text })
  }
  return words.length ? words : null
}

// 行内 <偏移,时长>（LX 逐字歌词，偏移为相对行首毫秒），如 [00:12.34]<0,300>你<300,250>好
const parseLxWords = (body: string, lineT: number): LyricWord[] | null => {
  const re = /<(\d+),(\d+)>/g
  const marks: Array<{ t: number, d: number, start: number, end: number }> = []
  let m
  while ((m = re.exec(body))) {
    marks.push({ t: parseInt(m[1]) / 1000, d: parseInt(m[2]) / 1000, start: m.index, end: re.lastIndex })
  }
  if (!marks.length) return null
  const words: LyricWord[] = []
  for (let i = 0; i < marks.length; i++) {
    const text = body.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : undefined)
    if (!text) continue
    words.push({ t: lineT + marks[i].t, d: marks[i].d, text })
  }
  return words.length ? words : null
}

// 普通 / 增强 LRC / LX 逐字歌词
const parseLrc = (text: string): LyricLine[] => {
  const out: LyricLine[] = []
  const tagRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  for (const raw of String(text).split(/\r?\n/)) {
    tagRe.lastIndex = 0
    let m
    let last = 0
    const times: number[] = []
    while ((m = tagRe.exec(raw))) {
      const frac = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0
      times.push(parseInt(m[1]) * 60 + parseInt(m[2]) + frac)
      last = tagRe.lastIndex
    }
    if (!times.length) continue
    const body = raw.slice(last)
    for (const t of times) {
      const words = parseElrcWords(body) ?? parseLxWords(body, t)
      const txt = words ? words.map(w => w.text).join('').trim() : body.trim()
      if (!txt) continue
      out.push({ t, d: 0, text: txt, words })
    }
  }
  return out.sort((a, b) => a.t - b.t)
}

// QQ QRC（词在前: text(start,dur)）与网易 YRC（时间在前: (start,dur,0)text），偏移均为绝对毫秒
const parseQrcYrc = (text: string): LyricLine[] => {
  const out: LyricLine[] = []
  const lineRe = /^\[(\d+),(\d+)\](.*)$/
  const gRe = /\((\d+),(\d+)(?:,\d+)?\)/g
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('{')) continue // YRC 的 JSON 元数据行
    const lm = lineRe.exec(line)
    if (!lm) continue
    const lineT = parseInt(lm[1]) / 1000
    const lineD = parseInt(lm[2]) / 1000
    const body = lm[3]
    gRe.lastIndex = 0
    const segs: Array<{ pre: string, gt: number, gd: number }> = []
    let m
    let last = 0
    while ((m = gRe.exec(body))) {
      segs.push({ pre: body.slice(last, m.index), gt: parseInt(m[1]) / 1000, gd: parseInt(m[2]) / 1000 })
      last = gRe.lastIndex
    }
    if (!segs.length) {
      const txt = body.trim()
      if (txt) out.push({ t: lineT, d: lineD, text: txt, words: null })
      continue
    }
    const tail = body.slice(last)
    const words: LyricWord[] = []
    if (segs[0].pre.trim() == '') {
      // YRC：时间标记在词前
      for (let i = 0; i < segs.length; i++) {
        const txt = i + 1 < segs.length ? segs[i + 1].pre : tail
        if (txt) words.push({ t: segs[i].gt, d: segs[i].gd, text: txt })
      }
    } else {
      // QRC：时间标记在词后
      for (const s of segs) {
        if (s.pre) words.push({ t: s.gt, d: s.gd, text: s.pre })
      }
    }
    if (!words.length) continue
    out.push({ t: lineT, d: lineD, text: words.map(w => w.text).join(''), words })
  }
  return out.sort((a, b) => a.t - b.t)
}

// 酷狗 KRC / LX 逐字歌词：[行偏移,时长]<词偏移,词时长,0>字…（词偏移为相对行首毫秒）
const parseKrc = (text: string): LyricLine[] => {
  const out: LyricLine[] = []
  const lineRe = /^\[(\d+),(\d+)\](.*)$/
  const wRe = /<(\d+),(\d+),\d*>([^<]*)/g
  for (const raw of String(text).split(/\r?\n/)) {
    const lm = lineRe.exec(raw.trim())
    if (!lm) continue
    const lineT = parseInt(lm[1]) / 1000
    const lineD = parseInt(lm[2]) / 1000
    const words: LyricWord[] = []
    let m
    wRe.lastIndex = 0
    while ((m = wRe.exec(lm[3]))) {
      if (m[3]) words.push({ t: lineT + parseInt(m[1]) / 1000, d: parseInt(m[2]) / 1000, text: m[3] })
    }
    const txt = words.length ? words.map(w => w.text).join('').trim() : lm[3].replace(/<[^>]*>/g, '').trim()
    if (txt) out.push({ t: lineT, d: lineD, text: txt, words: words.length ? words : null })
  }
  return out.sort((a, b) => a.t - b.t)
}

// 自动识别格式
export const parseAny = (text?: string | null): LyricLine[] => {
  if (!text) return []
  const s = String(text)
  if (/<\d+,\d+,\d*>/.test(s)) return parseKrc(s)
  if (/^\s*\[\d+,\d+\]/m.test(s)) return parseQrcYrc(s)
  return parseLrc(s)
}

// 将辅助歌词（翻译/罗马音）按时间戳挂到主歌词行上（容差 0.8s 取最近行）
const attachAux = (lines: LyricLine[], auxText: string, field: 'tl' | 'rl') => {
  const aux = parseAny(auxText).filter(l => l.text)
  if (!aux.length) return
  for (const l of lines) {
    let best: LyricLine | null = null
    let bestDiff = 0.8
    for (const a of aux) {
      const diff = Math.abs(a.t - l.t)
      if (diff <= bestDiff) {
        best = a
        bestDiff = diff
      }
    }
    if (best && best.text != l.text && best.text != '//') l[field] = best.text
  }
}

// 主入口。src: { lyric, tlyric, rlyric, ylyric(逐字源), ytlyric, yrlyric }
export const parse = (src?: { lyric?: string | null, tlyric?: string | null, rlyric?: string | null, ylyric?: string | null, ytlyric?: string | null, yrlyric?: string | null } | null): ParsedLyric | null => {
  if (!src) return null
  let base: LyricLine[] = []
  let usedWordSource = false
  if (src.ylyric) {
    base = parseAny(src.ylyric).filter(l => l.text)
    usedWordSource = base.some(l => l.words)
    if (!usedWordSource) base = []
  }
  if (!base.length) base = parseAny(src.lyric).filter(l => l.text)
  if (!base.length) return null

  const tSrc = (usedWordSource && src.ytlyric) ? src.ytlyric : src.tlyric
  const rSrc = (usedWordSource && src.yrlyric) ? src.yrlyric : src.rlyric
  if (tSrc) attachAux(base, tSrc, 'tl')
  if (rSrc) attachAux(base, rSrc, 'rl')

  return {
    lines: base,
    hasWords: base.some(l => l.words?.length),
    hasTrans: base.some(l => l.tl),
    hasRoma: base.some(l => l.rl),
  }
}
