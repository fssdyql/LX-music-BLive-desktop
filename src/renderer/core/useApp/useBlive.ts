import { watch } from '@common/utils/vueTools'
import { appSetting } from '@renderer/store/setting'
import { initBlive, startBlive, stopBlive, connectBot, loadMfPlugins, syncMfPluginDir, checkMfPluginUpdates, startObs, stopObs, bliveState } from '@renderer/store/blive'
import { sendBliveObsBroadcast } from '@renderer/utils/ipc'

export default () => {
  initBlive()

  watch(() => appSetting['blive.enable'], enable => {
    if (enable) void startBlive()
    else void stopBlive()
  })

  // 🌟 平台模式变化时重连（各平台的房间号 / Cookie 变化同样会触发重连）
  watch(() => appSetting['blive.platform'], () => {
    if (!appSetting['blive.enable']) return
    // 切换平台时清空待审批申请，避免上一个直播间的申请残留
    bliveState.pendingRequests.length = 0
    void connectBot()
  })

  // 房间号 / Cookie 变化时重连弹幕（connect 内部会先断开旧连接）
  watch(() => [
    appSetting['blive.roomId'], appSetting['blive.cookie'],
    appSetting['blive.dy.roomId'], appSetting['blive.dy.cookie'],
  ], () => {
    if (!appSetting['blive.enable']) return
    void connectBot()
  })

  watch(() => appSetting['blive.obsEnable'], enable => {
    if (!appSetting['blive.enable']) return
    if (enable) void startObs()
    else void stopObs()
  })

  watch(() => appSetting['blive.obsPort'], () => {
    if (!appSetting['blive.enable'] || !appSetting['blive.obsEnable']) return
    void stopObs().then(startObs)
  })

  // 🌟 挂件样式（或自定义样式内容）变化时通知所有挂件页面刷新（重新拉取 /theme.css）
  watch(() => [appSetting['blive.obsTheme'], appSetting['blive.obsCustomThemes']], () => {
    if (!bliveState.obsRunning) return
    sendBliveObsBroadcast('themeUpdate', {})
  })

  // 插件列表 / 模式变化时重载 MF 插件（MF/双框架模式下即使未开启点歌也要加载）
  watch(() => [appSetting['blive.mfPlugins'], appSetting['blive.mode']], () => {
    if (!appSetting['blive.enable'] && appSetting['blive.mode'] == 'lx') return
    void loadMfPlugins()
  })

  return async() => {
    // 🌟 每次进入软件先扫描插件目录，把配置中未登记的 .js 插件补录进 blive.mfPlugins
    await syncMfPluginDir().catch(() => {})
    if (appSetting['blive.enable']) await startBlive()
    else if (appSetting['blive.mode'] != 'lx') await loadMfPlugins().catch(() => {})
    // 🌟 启动时检查 MF 插件更新（仅对允许显示更新弹窗且有来源地址的插件）
    void checkMfPluginUpdates()
  }
}

export { bliveState }
