import http from 'node:http'
import https from 'node:https'

export interface Probe {
  state: 'readable' | 'invalid' | 'partial' | 'unknown' | 'rate'
  bytes?: number
  received: number
  full: boolean
}
interface Options {
  full?: boolean
  signal?: AbortSignal
  agent?: (url: string) => http.Agent | undefined
  onBytes?: (size: number) => void
}

const positive = (text?: string) => {
  const n = Number(text)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}
export const resourceLength = (status: number, headers: http.IncomingHttpHeaders) => {
  if (headers['content-encoding'] && headers['content-encoding'] != 'identity') return
  if (status == 206) return positive(/^bytes\s+0-\d+\/(\d+)$/i.exec(headers['content-range'] ?? '')?.[1])
  if (status == 200) return positive(headers['content-length'])
}
const badPrefix = (data: Buffer) => /^(?:<|\{|\[|error\b|access denied|forbidden|not found)/i.test(data.toString('utf8', 0, 100).trimStart())

// 轻量请求最多消费首块，不依赖 HEAD；完整检查逐块计数，不落盘、不拼接整曲。
export const probe = async(url: string, opts: Options = {}): Promise<Probe> => {
  const { signal, full = false, agent, onBytes } = opts
  let received = 0
  let bytes: number | undefined
  const result = (state: Probe['state']): Probe => ({ state, received, bytes, full })
  let ranged = !full
  const controller = new AbortController()
  const cancel = () => { controller.abort() }
  signal?.throwIfAborted()
  signal?.addEventListener('abort', cancel, { once: true })
  const deadline = setTimeout(cancel, full ? 300_000 : 9000)
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const target = new URL(url)
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return result('invalid')
      const client = target.protocol == 'https:' ? https : http
      const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
        const req = client.get(target, {
          agent: agent?.(target.href),
          signal: controller.signal,
          headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0', ...(ranged ? { Range: 'bytes=0-4095' } : {}) },
        }, resolve)
        req.on('error', reject)
        req.setTimeout(15000, cancel)
      })
      const status = res.statusCode ?? 0
      try {
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          url = new URL(res.headers.location, target).href
          continue
        }
        if (ranged && [400, 403, 405, 416].includes(status)) {
          ranged = false
          continue
        }
        if (status == 429) return result('rate')
        if (status != 200 && status != 206) return result('invalid')
        if (/^(?:text\/|image\/|application\/(?:json|xml|xhtml))/i.test(res.headers['content-type'] ?? '')) return result('invalid')
        bytes = resourceLength(status, res.headers)
        if (status == 206 && !/^bytes\s+0-/i.test(res.headers['content-range'] ?? '')) return result('unknown')
        let prefix = Buffer.alloc(0)
        for await (const chunk of res) {
          received += chunk.length
          onBytes?.(chunk.length)
          if (prefix.length < 100) {
            prefix = Buffer.concat([prefix, chunk.subarray(0, 100 - prefix.length)])
            if (badPrefix(prefix)) return result('invalid')
          }
          if (!full && received >= 100) return result('readable')
        }
        if (!received) return result('invalid')
        if (!res.complete || (full && bytes && received != bytes)) return result('partial')
        return result('readable')
      } finally {
        res.destroy()
      }
    }
    return result('invalid')
  } catch {
    signal?.throwIfAborted()
    return result(received ? 'partial' : 'unknown')
  } finally {
    clearTimeout(deadline)
    signal?.removeEventListener('abort', cancel)
  }
}
