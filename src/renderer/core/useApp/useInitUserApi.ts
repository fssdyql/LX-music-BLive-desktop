import { markRaw, onBeforeUnmount, watch } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { onUserApiStatus, getUserApiList, sendUserApiRequest as sendUserApiRequestRemote, userApiRequestCancel, onShowUserApiUpdateAlert } from '@renderer/utils/ipc'
import { openUrl } from '@common/utils/electron'
import { qualityList, userApi } from '@renderer/store'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { dialog } from '@renderer/plugins/Dialog'
import { parseApiSources, runtimeIds, setUserApis } from '@renderer/core/apiSource'
import { advanced, listenEnabled, enabled, pruneSettings } from '@renderer/core/sourceTester/policy'
import { forgetRecords, flushRecords } from '@renderer/core/sourceTester/records'
import { invalidateTester, stopQuick } from '@renderer/core/sourceTester/engine'
import { ipcRenderer } from 'electron'
import { clearPrepared } from '@renderer/core/music/online'
import { QUALITYS } from '@common/constants'

const sendUserApiRequest: typeof sendUserApiRequestRemote = async(data) => {
  let stop: () => void
  return new Promise<void>((resolve, reject) => {
    stop = watch(() => appSetting['common.apiSources'], () => {
      reject(new Error('source changed'))
    })
    void sendUserApiRequestRemote(data).then(resolve).catch(reject)
  }).finally(() => {
    stop()
  })
}

// 🌟 hires 与 flac24bit 是同一档音质的两种命名（本项目解析器产出 flac24bit，部分插件声明 hires），互为别名
const QUALITY_ALIAS: Partial<Record<LX.Quality, LX.Quality>> = {
  hires: 'flac24bit',
  flac24bit: 'hires',
}

// 🌟 多实例：为单个插件实例构建各平台 api（请求携带 apiId 路由到对应实例）
const buildInstanceApis = (apiId: string, sources: LX.UserApi.UserApiSources) => {
  const apis: any = {}
  const qualitys: LX.QualityList = {}
  for (const [source, { actions, type, qualitys: sourceQualitys }] of Object.entries(sources)) {
    if (type != 'music') continue
    apis[source as LX.Source] = {}
    for (const action of actions) {
      switch (action) {
        case 'musicUrl':
          apis[source].getMusicUrl = (songInfo: LX.Music.MusicInfo, type: LX.Quality) => {
            const requestKey = `request__${Math.random().toString().substring(2)}`
            // 🌟 插件未声明该音质命名时，转用其别名请求（如歌曲元数据为 flac24bit、插件声明 hires）
            let reqType = type
            const alias = QUALITY_ALIAS[type]
            if (!sourceQualitys.includes(type) && alias && sourceQualitys.includes(alias)) reqType = alias
            return {
              canceleFn() {
                userApiRequestCancel(requestKey)
              },
              promise: sendUserApiRequest({
                requestKey,
                apiId,
                data: {
                  source,
                  action: 'musicUrl',
                  info: {
                    type: reqType,
                    musicInfo: songInfo,
                  },
                },
                // eslint-disable-next-line @typescript-eslint/promise-function-async
              }).then(res => {
                // console.log(res)
                return { type, url: res.data.url }
              }).catch(async err => {
                if (!advanced()) console.log(err.message)
                return Promise.reject(err)
              }),
            }
          }
          break
        case 'lyric':
          apis[source].getLyric = (songInfo: LX.Music.MusicInfo) => {
            const requestKey = `request__${Math.random().toString().substring(2)}`
            return {
              canceleFn() {
                userApiRequestCancel(requestKey)
              },
              promise: sendUserApiRequest({
                requestKey,
                apiId,
                data: {
                  source,
                  action: 'lyric',
                  info: {
                    type,
                    musicInfo: songInfo,
                  },
                },
                // eslint-disable-next-line @typescript-eslint/promise-function-async
              }).then(res => {
                // console.log(res)
                return res.data
              }).catch(async err => {
                if (!advanced()) console.log(err.message)
                return Promise.reject(err)
              }),
            }
          }
          break
        case 'pic':
          apis[source].getPic = (songInfo: LX.Music.MusicInfo) => {
            const requestKey = `request__${Math.random().toString().substring(2)}`
            return {
              canceleFn() {
                userApiRequestCancel(requestKey)
              },
              promise: sendUserApiRequest({
                requestKey,
                apiId,
                data: {
                  source,
                  action: 'pic',
                  info: {
                    type,
                    musicInfo: songInfo,
                  },
                },
                // eslint-disable-next-line @typescript-eslint/promise-function-async
              }).then(res => {
                // console.log(res)
                return res.data
              }).catch(async err => {
                if (!advanced()) console.log(err.message)
                return Promise.reject(err)
              }),
            }
          }
          break
        default:
          break
      }
    }
    qualitys[source as LX.Source] = sourceQualitys
  }
  return { apis: markRaw(apis), qualitys }
}

// 🌟 汇总所有启用实例的状态：任一成功即可用，音质列表取并集
const updateAggregateState = () => {
  const ids = runtimeIds()
  const instances = ids.map(id => userApi.instances[id]).filter(instance => instance != null)
  userApi.status = instances.some(instance => instance.status)
  const union: LX.QualityList = {}
  for (const id of ids) {
    const instance = userApi.instances[id]
    if (!instance?.status) continue
    for (const [source, qualitys] of Object.entries(instance.qualitys) as Array<[LX.Source, LX.Quality[] | undefined]>) {
      if (!qualitys?.length) continue
      if (advanced() && (!instance.apis[source]?.getMusicUrl || (!listenEnabled() && !enabled(id, source)))) continue
      const exist = new Set([...(union[source] ?? []), ...qualitys])
      // 🌟 hires/flac24bit 互为别名：插件声明其中一种时两种命名都可用，
      // 使歌曲元数据（解析器产出 flac24bit，部分源产出 hires）都能匹配上音质列表
      for (const q of qualitys) {
        const alias = QUALITY_ALIAS[q]
        if (alias) exist.add(alias)
      }
      union[source] = QUALITYS.filter(q => exist.has(q))
    }
  }
  qualityList.value = union

  if (!window.lx.apiInitPromise[1]) {
    if (userApi.status) {
      window.lx.apiInitPromise[2](true)
    } else if (instances.length == ids.length && instances.every(instance => instance.message != 'initing')) {
      // 所有启用实例均已上报且没有一个成功
      window.lx.apiInitPromise[2](false)
    }
  }
}

export default () => {
  const t = useI18n()

  const rUserApiStatus = onUserApiStatus(({ params: { status, message, apiInfo } }) => {
    // console.log({ status, message, apiInfo })
    if (!apiInfo) return
    const instance = userApi.instances[apiInfo.id]
    if (!instance) return // 已不在启用列表中的实例，忽略
    instance.status = status
    instance.message = message ?? ''
    if (status) {
      if (apiInfo.sources) {
        const { apis, qualitys } = buildInstanceApis(apiInfo.id, apiInfo.sources)
        instance.apis = apis
        instance.qualitys = qualitys
      }
    } else if (message && !advanced()) {
      void dialog({
        message: `${t('user_api__init_failed_alert', { name: apiInfo.name })}\n${message}`,
        selection: true,
        confirmButtonText: t('ok'),
      })
    }
    userApi.message = message
    updateAggregateState()
  })

  const rUserApiShowUpdateAlert = onShowUserApiUpdateAlert(({ params: { name, log, updateUrl } }) => {
    if (updateUrl) {
      void dialog({
        message: `${t('user_api__update_alert', { name })}\n${log}`,
        selection: true,
        showCancel: true,
        confirmButtonText: t('user_api__update_alert_open_url'),
        cancelButtonText: t('close'),
      }).then(confirm => {
        if (!confirm) return
        window.setTimeout(() => {
          void openUrl(updateUrl)
        }, 300)
      })
    } else {
      void dialog({
        message: `${t('user_api__update_alert', { name })}\n${log}`,
        selection: true,
        confirmButtonText: t('ok'),
      })
    }
  })

  let started = false
  let initTimeout: ReturnType<typeof setTimeout> | undefined
  watch(() => [appSetting['player.strictAudioSize'], appSetting['common.sourcePlayMode'], appSetting['cookie.playWithAccount'],
    appSetting['cookie.kw'], appSetting['cookie.kg'], appSetting['cookie.tx'], appSetting['cookie.wy'], appSetting['cookie.mg'],
    appSetting['player.disableToggleSourceOnError'], appSetting['player.playQuality'], userApi.instances], clearPrepared)
  const syncHost = async() => {
    clearTimeout(initTimeout)
    if (advanced()) {
      initTimeout = setTimeout(() => {
        for (const instance of Object.values(userApi.instances)) {
          if (instance.message == 'initing') instance.message = 'timeout'
        }
        updateAggregateState()
      }, 20000)
    }
    await setUserApis(runtimeIds())
    if (advanced()) updateAggregateState()
  }
  watch(() => userApi.list.map(api => api.id), (ids, prev) => {
    if (!started) return
    const removed = new Set(prev.filter(id => !ids.includes(id)))
    if (removed.size) {
      pruneSettings()
      forgetRecords(removed)
    }
    if (advanced()) {
      invalidateTester()
      void syncHost()
    }
  })
  watch([advanced, () => appSetting['common.apiSources']], ([active], [wasActive]) => {
    if (!started || (active && wasActive)) return
    invalidateTester()
    void syncHost()
  })
  watch(() => [appSetting['tester.orders'], appSetting['tester.groups'], appSetting['tester.serial'], appSetting['tester.listen'], appSetting['tester.dedupe'], appSetting['tester.full']], () => {
    if (!started || !advanced()) return
    clearPrepared()
    invalidateTester()
    updateAggregateState()
  })
  const dispose = () => {
    clearTimeout(initTimeout)
    invalidateTester()
    void flushRecords()
  }
  ipcRenderer.on('lx_test_stop', stopQuick)
  window.addEventListener('beforeunload', dispose)
  onBeforeUnmount(() => {
    dispose()
    ipcRenderer.off('lx_test_stop', stopQuick)
    window.removeEventListener('beforeunload', dispose)
    rUserApiStatus()
    rUserApiShowUpdateAlert()
  })

  return async() => {
    let ids = parseApiSources()
    if (!ids.length && /^user_api/.test(appSetting['common.apiSource'])) {
      ids = [appSetting['common.apiSource']]
      updateSetting({ 'common.apiSources': JSON.stringify(ids) })
    }
    if (advanced()) {
      userApi.list = await getUserApiList()
      pruneSettings()
      await syncHost()
    } else {
      await setUserApis(ids)
      void getUserApiList().then(list => {
        userApi.list = list
      }).catch(console.error)
    }
    started = true
  }
}
