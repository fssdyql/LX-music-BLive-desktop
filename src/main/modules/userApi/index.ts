import { closeAllWindows } from './main'
import { getApiDetails, getUserApis, importApi as handleImportApi, queueApiChange, setAllowShowUpdateAlert as saveAllowShowUpdateAlert } from './utils'
import { deleteApisAndTests, discardPreview } from './tests'
import { closeTestStore } from './testStore'
import { loadApis, unloadApis, setAllowShowUpdateAlert as setRendererEventAllowShowUpdateAlert, init } from './rendererEvent/rendererEvent'

export const getApiList = getApiDetails
export { handleTests } from './tests'

export const importApi = async(script: string): Promise<LX.UserApi.ImportUserApi> => queueApiChange(async() => {
  return {
    apiInfo: await handleImportApi(script),
    apiList: getUserApis(),
  }
})
export const removeApi = async(ids: string[]): Promise<LX.UserApi.UserApiInfo[]> => queueApiChange(async() => {
  await unloadApis(ids)
  await deleteApisAndTests(ids)
  return getUserApis()
})

// 🌟 多实例：设置当前启用的自定义源列表（多选）
export const setApis = async(ids: string[]) => {
  await loadApis(ids)
}

export const setAllowShowUpdateAlert = (id: string, enable: boolean) => {
  saveAllowShowUpdateAlert(id, enable)
  setRendererEventAllowShowUpdateAlert(id, enable)
}


export * from './rendererEvent/rendererEvent'

export default () => {
  init()

  global.lx.event_app.on('main_window_close', () => {
    void queueApiChange(async() => {
      discardPreview()
      closeTestStore()
    })
    void closeAllWindows()
  })
}
