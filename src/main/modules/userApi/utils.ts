import { userApis as defaultUserApis } from './config'
import { STORE_NAMES } from '@common/constants'
import getStore from '@main/utils/store'
import zlib from 'node:zlib'
import { randomUUID } from 'node:crypto'

let userApis: LX.UserApi.UserApiInfo[] | null
const scripts = new Map<string, string>()

// 普通导入、删除和备份操作共用队列，避免异步解压期间清单被换掉。
let pending = Promise.resolve()
export const queueApiChange = async <T>(task: () => Promise<T>): Promise<T> => {
  const result = pending.then(task)
  pending = result.then(() => {}, () => {})
  return result
}

const saveData = (apis = userApis!, additions = new Map<string, string>()) => {
  const store = getStore(STORE_NAMES.USER_API)
  const previous = store.get('userApis')
  try {
    store.set('userApis', apis.map(api => ({ ...api, script: additions.get(api.id) ?? scripts.get(api.id) })))
  } catch (error) {
    // Store.set 先更新内存才原子替换文件，失败时也必须恢复其缓存。
    try { store.set('userApis', previous) } catch {}
    throw error
  }
}

export const getUserApis = (): LX.UserApi.UserApiInfo[] => {
  if (userApis) return userApis

  const electronStore_userApi = getStore(STORE_NAMES.USER_API)
  const infoFull = electronStore_userApi.get<LX.UserApi.UserApiInfoFull[]>('userApis') ?? defaultUserApis
  userApis = []
  for (const { script, ...info } of infoFull) {
    info.allowShowUpdateAlert ??= false
    // 预览和查询不写清单；老版本未压缩的元数据在内存中补齐。
    if (info.version == null) {
      try {
        userApis.push({ ...parseScriptInfo(script), ...info })
      } catch { continue }
    } else userApis.push(info)
    scripts.set(info.id, script)
  }
  return userApis
}

const INFO_NAMES = {
  name: 24,
  description: 2048,
  author: 56,
  homepage: 1024,
  donate: 1024,
  version: 36,
} as const
type INFO_NAMES_Type = typeof INFO_NAMES
const matchInfo = (scriptInfo: string) => {
  const infoArr = scriptInfo.split(/\r?\n/)
  const rxp = /^\s?\*\s?@(\w+)\s(.+)$/
  const infos: Partial<Record<keyof typeof INFO_NAMES, string>> = {}
  for (const info of infoArr) {
    const result = rxp.exec(info)
    if (!result) continue
    const key = result[1] as keyof typeof INFO_NAMES
    if (!Object.hasOwn(INFO_NAMES, key)) continue
    infos[key] = result[2].trim()
  }

  for (const [key, len] of Object.entries(INFO_NAMES) as Array<{ [K in keyof INFO_NAMES_Type]: [K, INFO_NAMES_Type[K]] }[keyof INFO_NAMES_Type]>) {
    infos[key] ||= ''
    if (infos[key] == null) infos[key] = ''
    else if (infos[key].length > len) infos[key] = infos[key].substring(0, len) + '...'
  }

  return infos as Record<keyof typeof INFO_NAMES, string>
}
const donateUrl = (value: string) => {
  if (!/^https?:\/\//i.test(value) || value.length > INFO_NAMES.donate || /\s/.test(value)) return
  try {
    const url = new URL(value)
    if (!url.username && !url.password) return url.href
  } catch {}
}

export const parseScriptInfo = (script: string) => {
  const result = /^\uFEFF?\/\*[\s\S]+?\*\//.exec(script)
  if (!result) throw new Error('无效的自定义源文件')

  const { description, donate, ...info } = matchInfo(result[0])
  info.name ||= `user_api_${new Date().toLocaleString()}`
  return {
    ...info,
    description: description.length > 36 ? description.substring(0, 36) + '...' : description,
    descriptionFull: description,
    donate: donateUrl(donate),
  }
}
const deflateScript = async(script: string) => new Promise<string>((resolve, reject) => {
  zlib.deflate(Buffer.from(script, 'utf8'), (err, buf) => {
    if (err) {
      reject(err)
      return
    }
    resolve('gz_' + buf.toString('base64'))
  })
})
const inflateScript = async(script: string, maxOutputLength?: number) => new Promise<string>((resolve, reject) => {
  if (script.startsWith('gz_')) {
    zlib.inflate(Buffer.from(script.substring(3), 'base64'), { maxOutputLength }, (err, buf) => {
      if (err) {
        reject(err)
        return
      }
      resolve(buf.toString('utf8'))
    })
  } else resolve(script)
})
export const prepareApi = async(raw: string) => {
  const info: LX.UserApi.UserApiInfo = {
    id: `user_api_${randomUUID()}`,
    ...parseScriptInfo(raw),
    allowShowUpdateAlert: true,
  }
  return { info, script: await deflateScript(raw) }
}

export const installApis = (added: Array<Awaited<ReturnType<typeof prepareApi>>>) => {
  if (!added.length) return
  const all = [...getUserApis(), ...added.map(api => api.info)]
  const packed = new Map(added.map(api => [api.info.id, api.script]))
  saveData(all, packed)
  for (const [id, script] of packed) scripts.set(id, script)
  userApis = all
}

export const importApi = async(scriptRaw: string): Promise<LX.UserApi.UserApiInfo> => {
  const prepared = await prepareApi(scriptRaw)
  for (const api of getUserApis()) {
    if (scripts.get(api.id) === prepared.script) {
      throw new Error(`导入失败，脚本内容与已有的源「${api.name}」相同`)
    }
  }
  installApis([prepared])
  return prepared.info
}

export const removeApi = (ids: string[]) => {
  const remaining = getUserApis().filter(api => !ids.includes(api.id))
  saveData(remaining)
  for (const id of ids) scripts.delete(id)
  userApis = remaining
}

export const setAllowShowUpdateAlert = (id: string, enable: boolean) => {
  const targetApi = userApis?.find(api => api.id == id)
  if (!targetApi) return
  targetApi.allowShowUpdateAlert = enable
  saveData()
}

export const getScript = async(id: string, maxOutputLength?: number) => {
  return inflateScript(scripts.get(id) ?? '', maxOutputLength)
}

// 旧清单只有短介绍，按需从原头部补齐，不为此重写脚本和偏好。
export const getApiDetails = async() => {
  for (const api of getUserApis()) {
    if (api.descriptionFull != null) continue
    try {
      const details = parseScriptInfo(await getScript(api.id, 8 * 1024 * 1024))
      api.descriptionFull = details.descriptionFull
      api.donate = details.donate
    } catch {
      api.descriptionFull = api.description
    }
  }
  return getUserApis()
}
