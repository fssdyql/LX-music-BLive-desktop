import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface MFUserVariable {
  key: string
  name?: string
  hint?: string
  type?: 'password'
}

type Values = Record<string, string>
type Storage = Pick<Electron.SafeStorage, 'encryptString' | 'decryptString' | 'isEncryptionAvailable' | 'getSelectedStorageBackend'>

// 插件列表只携带表单声明，用户填写的内容不随设置导出。
export const getVariableFields = (variables: unknown): MFUserVariable[] => {
  const fields: MFUserVariable[] = []
  if (!Array.isArray(variables)) return fields
  const seen = new Set<string>()
  for (const item of variables) {
    if (typeof item?.key != 'string' || !item.key.trim() || seen.has(item.key)) continue
    seen.add(item.key)
    const field: MFUserVariable = { key: item.key }
    if (typeof item.name == 'string') field.name = item.name
    if (typeof item.hint == 'string') field.hint = item.hint
    if (item.type == 'password') field.type = 'password'
    fields.push(field)
  }
  return fields
}

// 按安装 ID 隔离同名插件，目录扫描导入的 ID 也可能是任意文件名。
export const createVariableStore = (getDir: () => string, storage: Storage) => {
  const cache = new Map<string, Values>()
  const fileFor = (id: string) => path.join(getDir(), createHash('sha256').update(id).digest('hex') + '.vars')

  const read = (id: string): Values => {
    let values = cache.get(id)
    if (!values) {
      const file = fileFor(id)
      values = fs.existsSync(file) ? JSON.parse(storage.decryptString(fs.readFileSync(file))) as Values : {}
      cache.set(id, values)
    }
    return { ...values }
  }

  const remove = (id: string) => {
    fs.rmSync(fileFor(id), { force: true })
    cache.delete(id)
  }

  const save = (id: string, values: Values) => {
    if (!values || typeof values != 'object' || Array.isArray(values) || Object.values(values).some(value => typeof value != 'string')) {
      throw new Error('Invalid plugin variables')
    }
    if (!Object.values(values).some(Boolean)) {
      remove(id)
      return
    }
    if (!storage.isEncryptionAvailable() || (process.platform == 'linux' && storage.getSelectedStorageBackend() == 'basic_text')) {
      throw new Error('Secure storage unavailable')
    }
    const data = storage.encryptString(JSON.stringify(values))
    const file = fileFor(id)
    try {
      fs.writeFileSync(file + '.tmp', data, { mode: 0o600 })
      fs.renameSync(file + '.tmp', file)
    } catch (err) {
      fs.rmSync(file + '.tmp', { force: true })
      throw err
    }
    cache.set(id, { ...values })
  }

  const clearCache = () => { cache.clear() }
  return { read, save, remove, clearCache }
}
