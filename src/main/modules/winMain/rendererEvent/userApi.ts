import { WIN_MAIN_RENDERER_EVENT_NAME } from '@common/ipcNames'
import { mainHandle } from '@common/mainIpc'
import {
  getApiList,
  handleTests,
  importApi,
  removeApi,
  setApis,
  getStatus,
  request,
  cancelRequest,
  setAllowShowUpdateAlert,
} from '@main/modules/userApi'
import { getWebContents, sendEvent } from '@main/modules/winMain/main'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export default () => {
  mainHandle<LX.UserApi.TestCommand, Awaited<ReturnType<typeof handleTests>>>(WIN_MAIN_RENDERER_EVENT_NAME.user_api_tests, async({ event, params }) => {
    try {
      const main = getWebContents()
      if (event.sender !== main || event.senderFrame !== main.mainFrame) throw new Error('Invalid sender')
      const url = new URL(main.mainFrame.url)
      const trusted = process.env.NODE_ENV === 'production'
        ? url.protocol === 'file:' && fileURLToPath(url) === path.join(__dirname, 'index.html')
        : url.origin === 'http://localhost:9080'
      if (!trusted) throw new Error('Invalid origin')
      return await handleTests(params, main.id)
    } catch {
      // JSON 解析异常可能包含脚本原文；禁止把底层错误返回到窗口或 IPC 日志。
      throw new Error('User API test operation failed')
    }
  })

  mainHandle<string, LX.UserApi.ImportUserApi>(WIN_MAIN_RENDERER_EVENT_NAME.import_user_api, async({ params: script }) => {
    return importApi(script)
  })

  mainHandle<string[], LX.UserApi.UserApiInfo[]>(WIN_MAIN_RENDERER_EVENT_NAME.remove_user_api, async({ params: apiIds }) => {
    return removeApi(apiIds)
  })

  mainHandle<LX.UserApi.UserApiSetApiParams>(WIN_MAIN_RENDERER_EVENT_NAME.set_user_api, async({ params: apiIds }) => {
    // 🌟 多实例：同时启用多个自定义源
    await setApis(Array.isArray(apiIds) ? apiIds : [])
  })

  mainHandle<LX.UserApi.UserApiInfo[]>(WIN_MAIN_RENDERER_EVENT_NAME.get_user_api_list, async() => {
    return getApiList()
  })

  mainHandle<LX.UserApi.UserApiStatus>(WIN_MAIN_RENDERER_EVENT_NAME.get_user_api_status, async() => {
    return getStatus()
  })

  mainHandle<LX.UserApi.UserApiSetAllowUpdateAlertParams>(WIN_MAIN_RENDERER_EVENT_NAME.user_api_set_allow_update_alert, async({ params: { id, enable } }) => {
    setAllowShowUpdateAlert(id, enable)
  })

  mainHandle<LX.UserApi.UserApiRequestParams>(WIN_MAIN_RENDERER_EVENT_NAME.request_user_api, async({ params }) => {
    return request(params)
  })
  mainHandle<LX.UserApi.UserApiRequestCancelParams>(WIN_MAIN_RENDERER_EVENT_NAME.request_user_api_cancel, async({ params: requestKey }) => {
    cancelRequest(requestKey)
  })
}

export const sendStatusChange = (status: LX.UserApi.UserApiStatus) => {
  sendEvent(WIN_MAIN_RENDERER_EVENT_NAME.user_api_status, status)
}
export const sendShowUpdateAlert = (info: LX.UserApi.UserApiUpdateInfo) => {
  sendEvent(WIN_MAIN_RENDERER_EVENT_NAME.user_api_show_update_alert, info)
}

