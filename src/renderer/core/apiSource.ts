import { apiSource, qualityList, userApi } from '@renderer/store'
import { appSetting } from '@renderer/store/setting'
import { setUserApi as setUserApiAction } from '@renderer/utils/ipc'

// 🌟 多实例：解析已启用的自定义源（插件）id 列表
export const parseApiSources = (): string[] => {
  let ids: unknown
  try {
    ids = JSON.parse(appSetting['common.apiSources'])
  } catch {
    return []
  }
  if (!Array.isArray(ids)) return []
  return ids.filter((id): id is string => typeof id == 'string' && /^user_api/.test(id))
}

export const runtimeIds = () => appSetting['common.sourceTester'] ? userApi.list.map(api => api.id) : parseApiSources()

let prevIds = '\u0000'
export const setUserApis = async(apiIds: string[]) => {
  const key = `${String(appSetting['common.sourceTester'])}:${apiIds.join(',')}`
  if (prevIds == key) return
  prevIds = key
  if (window.lx.apiInitPromise[1]) {
    window.lx.apiInitPromise[0] = new Promise<boolean>(resolve => {
      window.lx.apiInitPromise[1] = false
      window.lx.apiInitPromise[2] = (result: boolean) => {
        window.lx.apiInitPromise[1] = true
        resolve(result)
      }
    })
  }

  qualityList.value = {}
  userApi.status = false
  userApi.message = 'initing'
  // 🌟 为每个启用的插件建立实例占位，等待各自的初始化状态上报
  const instances: typeof userApi.instances = {}
  for (const id of apiIds) instances[id] = { status: false, message: 'initing', apis: {}, qualitys: {} }
  userApi.instances = instances
  apiSource.value = apiIds[0] ?? ''

  if (!apiIds.length) {
    // 未启用任何插件：直接就绪（无可用在线源，本地功能不受影响）
    userApi.message = ''
    void setUserApiAction([]).catch(err => {
      console.log(err)
    })
    if (!window.lx.apiInitPromise[1]) window.lx.apiInitPromise[2](true)
    return
  }

  await setUserApiAction(apiIds).catch(err => {
    if (prevIds != key) return
    console.log(err)
    userApi.status = false
    userApi.message = err.message
    if (!window.lx.apiInitPromise[1]) window.lx.apiInitPromise[2](false)
  })
}
