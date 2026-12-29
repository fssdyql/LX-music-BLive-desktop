import { mainOn } from '@common/mainIpc'

import USER_API_RENDERER_EVENT_NAME from './name'
import { closeAllWindows, closeWindow, createWindow, getApiIdFromWebContents, getProxy, openDevTools, sendEvent } from '../main'
import { getUserApis } from '../utils'
import { sendShowUpdateAlert, sendStatusChange } from '@main/modules/winMain'

// 🌟 多实例：同时加载多个自定义源，各自维护独立状态
const loadedApis = new Map<string, LX.UserApi.UserApiInfo>()
const apiStatuses = new Map<string, LX.UserApi.UserApiStatus>()
const requestQueue = new Map()
const timeouts = new Map<string, NodeJS.Timeout>()
interface InitParams {
  event: Electron.IpcMainEvent
  params: {
    status: boolean
    message: string
    data: LX.UserApi.UserApiInfo
  }
}
interface ResponseParams {
  params: {
    status: boolean
    message: string
    data: {
      requestKey: string
      result: any
    }
  }
}
interface UpdateInfoParams {
  event: Electron.IpcMainEvent
  params: {
    data: {
      log: string
      updateUrl: string
    }
  }
}

export const init = () => {
  const handleInit = ({ event, params: { status, message, data: apiInfo } }: InitParams) => {
    const apiId = getApiIdFromWebContents(event.sender)
    if (!apiId) return
    const userApi = loadedApis.get(apiId)
    if (!userApi) return
    const apiStatus: LX.UserApi.UserApiStatus = status
      ? { status: true, apiInfo: { ...userApi, sources: apiInfo.sources } }
      : { status: false, apiInfo: userApi, message }
    apiStatuses.set(apiId, apiStatus)
    sendStatusChange(apiStatus)
  }
  const handleResponse = ({ params: { status, data: { requestKey, result }, message } }: ResponseParams) => {
    const request = requestQueue.get(requestKey)
    if (!request) return
    requestQueue.delete(requestKey)
    clearRequestTimeout(requestKey)
    if (status) {
      request[0](result)
    } else {
      request[1](new Error(message))
    }
  }
  const handleOpenDevTools = ({ event }: { event: Electron.IpcMainEvent }) => {
    openDevTools(getApiIdFromWebContents(event.sender) ?? undefined)
  }
  const handleShowUpdateAlert = ({ event, params: { data } }: UpdateInfoParams) => {
    const apiId = getApiIdFromWebContents(event.sender)
    const userApi = apiId == null ? null : loadedApis.get(apiId)
    if (!userApi?.allowShowUpdateAlert) return
    sendShowUpdateAlert({
      name: userApi.name,
      description: userApi.description,
      log: data.log,
      updateUrl: data.updateUrl,
    })
  }
  const handleGetProxy = ({ event }: { event: Electron.IpcMainEvent }) => {
    const apiId = getApiIdFromWebContents(event.sender)
    if (apiId == null) return
    sendEvent(apiId, USER_API_RENDERER_EVENT_NAME.proxyUpdate, getProxy())
  }
  mainOn(USER_API_RENDERER_EVENT_NAME.init, handleInit)
  mainOn(USER_API_RENDERER_EVENT_NAME.response, handleResponse)
  mainOn(USER_API_RENDERER_EVENT_NAME.openDevTools, handleOpenDevTools)
  mainOn(USER_API_RENDERER_EVENT_NAME.showUpdateAlert, handleShowUpdateAlert)
  mainOn(USER_API_RENDERER_EVENT_NAME.getProxy, handleGetProxy)
}

export const clearRequestTimeout = (requestKey: string) => {
  const timeout = timeouts.get(requestKey)
  if (timeout) {
    clearTimeout(timeout)
    timeouts.delete(requestKey)
  }
}

// 🌟 按启用列表同步实例：多余的关闭，新增的加载
let syncVersion = 0
export const loadApis = async(apiIds: string[]) => {
  const version = ++syncVersion
  const apiList = getUserApis()
  const targetIds = apiIds.filter(id => apiList.some(a => a.id == id))
  // 已加载的实例不会重新上报初始化状态，先重发缓存状态，
  // 避免关闭被移除实例耗时或出错时其他源一直停留在“初始化中”
  for (const id of targetIds) {
    if (!loadedApis.has(id)) continue
    const status = apiStatuses.get(id)
    if (status) sendStatusChange(status)
  }
  for (const id of [...loadedApis.keys()]) {
    if (syncVersion != version) return
    if (targetIds.includes(id)) continue
    loadedApis.delete(id)
    apiStatuses.delete(id)
    await closeWindow(id).catch(err => {
      console.error('close user api window failed:', err)
    })
  }
  for (const id of targetIds) {
    if (syncVersion != version) return
    if (loadedApis.has(id)) continue
    const targetApi = getUserApis().find(api => api.id == id)
    if (!targetApi) continue
    loadedApis.set(id, targetApi)
    if (!global.lx.appSetting['common.sourceTester']) console.log('load api', targetApi.name)
    try {
      await createWindow(targetApi)
    } catch (err) {
      loadedApis.delete(id)
      if (!global.lx.appSetting['common.sourceTester']) throw err
      const status = { status: false, apiInfo: targetApi, message: 'init failed' }
      apiStatuses.set(id, status)
      sendStatusChange(status)
    }
  }
}

export const unloadApis = async(ids: string[]) => {
  for (const id of ids) {
    if (!loadedApis.has(id)) continue
    loadedApis.delete(id)
    apiStatuses.delete(id)
    await closeWindow(id)
  }
}

export const unloadAllApis = async() => {
  loadedApis.clear()
  apiStatuses.clear()
  await closeAllWindows()
}

export const cancelRequest = (requestKey: string, reason = 'Cancel request') => {
  if (!requestQueue.has(requestKey)) return
  const request = requestQueue.get(requestKey)
  request[1](new Error(reason))
  requestQueue.delete(requestKey)
  clearRequestTimeout(requestKey)
}

export const request = async({ requestKey, apiId, data }: LX.UserApi.UserApiRequestParams): Promise<any> => await new Promise((resolve, reject) => {
  if (!loadedApis.has(apiId)) {
    reject(new Error('user api is not load'))
    return
  }

  // const requestKey = `request__${Math.random().toString().substring(2)}`
  const timeout = timeouts.get(requestKey)
  if (timeout) {
    clearTimeout(timeout)
    timeouts.delete(requestKey)
    cancelRequest(requestKey)
  }

  timeouts.set(requestKey, setTimeout(() => {
    cancelRequest(requestKey, global.lx.appSetting['common.sourceTester'] ? 'request timeout' : 'Cancel request')
  }, 20000))

  requestQueue.set(requestKey, [resolve, reject, data])
  sendEvent(apiId, USER_API_RENDERER_EVENT_NAME.request, { requestKey, data })
})

export const getStatus = (): LX.UserApi.UserApiStatus => {
  if (!apiStatuses.size) return { status: false }
  for (const status of apiStatuses.values()) {
    if (status.status) return status
  }
  return apiStatuses.values().next().value!
}

export const setAllowShowUpdateAlert = (id: string, enable: boolean) => {
  const userApi = loadedApis.get(id)
  if (!userApi) return
  userApi.allowShowUpdateAlert = enable
}
