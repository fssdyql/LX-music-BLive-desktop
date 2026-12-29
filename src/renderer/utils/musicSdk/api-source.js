import apiSourceInfo from './api-source-info'
import { validateUrl } from '@renderer/core/sourceTester/check'
import { userApi } from '@renderer/store'
import { appSetting } from '@renderer/store/setting'

const supportQuality = {}

for (const api of apiSourceInfo) {
  supportQuality[api.id] = api.supportQualitys
}

// 🌟 多实例：按勾选顺序取所有已就绪且支持该平台的插件实例 api
const getEnabledSourceApis = source => {
  let ids
  try {
    ids = JSON.parse(appSetting['common.apiSources'])
  } catch {
    ids = []
  }
  if (!Array.isArray(ids)) ids = []
  const sourceApis = []
  for (const id of ids) {
    const instance = userApi.instances[id]
    if (instance?.status && instance.apis[source]) sourceApis.push(instance.apis[source])
  }
  return sourceApis
}

// Promise.any 兼容实现：最先成功者胜出，全部失败则抛最后一个错误
const promiseAny = async promises => {
  return new Promise((resolve, reject) => {
    let count = promises.length
    if (!count) {
      reject(new Error('no task'))
      return
    }
    let lastErr
    for (const promise of promises) {
      promise.then(resolve).catch(err => {
        lastErr = err
        if (--count == 0) reject(lastErr)
      })
    }
  })
}

// 🌟 竞速：并发请求所有已启用插件，先成功者胜出；质量：按勾选顺序依次尝试
const createRaceHandler = handlers => (...args) => {
  if (handlers.length == 1) return handlers[0](...args)
  if (appSetting['common.sourcePlayMode'] == 'race') {
    const tasks = handlers.map(handler => handler(...args))
    return {
      canceleFn() {
        for (const task of tasks) task.canceleFn?.()
      },
      promise: promiseAny(tasks.map(async task => task.promise)),
    }
  }
  return createFallbackHandler(handlers)(...args)
}

// 顺序回退：前一个插件失败才尝试下一个
const createFallbackHandler = handlers => (...args) => {
  let current = null
  let canceled = false
  const run = async() => {
    let lastErr
    for (const handler of handlers) {
      if (canceled) throw lastErr ?? new Error('Cancel request')
      current = handler(...args)
      try {
        return await current.promise
      } catch (err) {
        lastErr = err
      }
    }
    throw lastErr ?? new Error('request failed')
  }
  return {
    canceleFn() {
      canceled = true
      current?.canceleFn?.()
    },
    promise: run(),
  }
}

const apis = source => {
  const sourceApis = getEnabledSourceApis(source)
  if (!sourceApis.length) throw new Error('Api is not found')
  const api = {}
  const musicUrlHandlers = sourceApis.map(a => a.getMusicUrl).filter(Boolean)
  if (musicUrlHandlers.length) {
    // 旧模式仅在用户单独开启严格校验时包装候选；错误链接不能提前赢得竞速。
    const checked = source != 'local' && appSetting['player.strictAudioSize']
    api.getMusicUrl = createRaceHandler(checked ? musicUrlHandlers.map(handler => (song, quality) => {
      const task = handler(song, quality)
      return {
        ...task,
        promise: task.promise.then(async result => {
          const unverified = await validateUrl(result.url, song._types ?? {}, quality)
          return { ...result, unverified }
        }),
      }
    }) : musicUrlHandlers)
  }
  const lyricHandlers = sourceApis.map(a => a.getLyric).filter(Boolean)
  if (lyricHandlers.length) api.getLyric = createFallbackHandler(lyricHandlers)
  const picHandlers = sourceApis.map(a => a.getPic).filter(Boolean)
  if (picHandlers.length) api.getPic = createFallbackHandler(picHandlers)
  return api
}

export { apis, supportQuality }
