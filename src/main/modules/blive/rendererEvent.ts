// 直播间点歌模块渲染进程事件
import { execFile } from 'child_process'
import { join } from 'path'
import { mainHandle, mainOn } from '@common/mainIpc'
import { BLIVE_EVENT_NAME } from '@common/ipcNames'
import * as bot from './bot'
import * as douyin from './douyin'
import * as obs from './obsServer'
import * as mfHost from './mfHost'
import * as bilibili from './bilibili'
import { getEnabledPlatforms, type BlivePlatform, type ChatBot } from './platform'

export default () => {
  mainOn(BLIVE_EVENT_NAME.toggle_system_mute, () => {
    if (process.platform !== 'win32') return
    // 只发送一次 Windows 静音媒体键，不采集系统音量。
    const powershell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', '(New-Object -ComObject WScript.Shell).SendKeys([char]173)'], { windowsHide: true, timeout: 5000 }, error => {
      if (error) console.warn('Failed to toggle Windows mute', error.message)
    })
  })

  // 弹幕机器人控制：按当前启用的平台分发（双平台模式下同时连接）
  mainHandle<{ action: string, data?: any, platform?: BlivePlatform }, any>(BLIVE_EVENT_NAME.bot_action, async({ params }) => {
    // 未指定平台时作用于全部已启用平台；指定时只作用于该平台
    const platforms = params.platform ? [params.platform] : getEnabledPlatforms()
    const bots: ChatBot[] = platforms.map(platform => platform == 'douyin' ? douyin : bot)

    switch (params.action) {
      case 'connect':
        await Promise.all(bots.map(async b => b.connect()))
        break
      case 'disconnect':
        bots.forEach(b => { b.disconnect() })
        break
      case 'status': {
        const list = bots.map(b => b.getStatus())
        // 单平台时保持旧的返回结构，双平台时返回每个平台的状态列表
        return list.length == 1 ? list[0] : list
      }
      case 'queue_mirror':
        bots.forEach(b => { b.setQueueUidCounts(params.data) })
        break
      case 'reset_cd':
        bots.forEach(b => { b.resetUserCd(params.data) })
        break
    }
  })

  // OBS 挂件服务控制
  mainHandle<{ action: string, data?: any }, any>(BLIVE_EVENT_NAME.obs_action, async({ params }) => {
    switch (params.action) {
      case 'start': return obs.startServer(parseInt(params.data.port))
      case 'stop': return obs.stopServer()
      case 'status': return obs.getStatus()
    }
  })

  // 渲染进程推送播放状态给 OBS 挂件（高频，用 send 而非 invoke）
  mainOn<{ type: string, data: any }>(BLIVE_EVENT_NAME.obs_broadcast, ({ params }) => {
    obs.broadcast(params.type, params.data)
  })

  // MusicFree 插件管理与调用
  mainHandle<{ action: string, data?: any }, any>(BLIVE_EVENT_NAME.mf_action, async({ params }) => {
    switch (params.action) {
      case 'load': return mfHost.loadPlugins(params.data)
      case 'scan': return mfHost.scanPluginDir(params.data ?? [])
      case 'import': return mfHost.importPlugin()
      // 🌟 任务3：文本导入也走同名冲突检查（取消/替换/共存）
      case 'import_code': return mfHost.importPluginWithCheck(params.data)
      case 'import_online': return mfHost.importPluginOnline(params.data)
      case 'subscribe_fetch': return mfHost.fetchSubscribe(params.data)
      case 'subscribe_parse': return mfHost.parseSubscribe(params.data)
      case 'subscribe_import': return mfHost.importSubscribe(params.data)
      case 'check_update': return mfHost.checkPluginUpdates(params.data)
      case 'update_online': return mfHost.updatePluginOnline(params.data.id, params.data.url)
      case 'update': return mfHost.updatePlugin(params.data)
      case 'remove': return mfHost.removePlugin(params.data)
      case 'list': return mfHost.getLoadedPlugins()
      case 'get_variables': return mfHost.getPluginVariables(params.data)
      case 'set_variables': mfHost.setPluginVariables(params.data.id, params.data.values); break
      case 'search': return mfHost.searchAll(params.data)
      case 'search_platform': return mfHost.searchPlatform(params.data.platform, params.data.keyword, params.data.page, params.data.type)
      case 'catalog_page': return mfHost.getCatalogPage(params.data.platform, params.data.item, params.data.page, params.data.kind)
      case 'toplists': return mfHost.getTopLists(params.data)
      case 'toplist_detail': return mfHost.getTopListDetail(params.data.platform, params.data.topListItem, params.data.page)
      // 🌟 任务1：歌单页 MF 歌单广场
      case 'sheet_tags': return mfHost.getRecommendSheetTags(params.data)
      case 'sheets_by_tag': return mfHost.getRecommendSheetsByTag(params.data.platform, params.data.tag, params.data.page)
      case 'sheet_info': return mfHost.getMusicSheetInfo(params.data.platform, params.data.sheetItem, params.data.page)
      case 'media_source': {
        const result = await mfHost.getMediaSource(params.data.platform, params.data.songInfo, params.data.qualityPreference, params.data.quality)
        // 播放前登记自定义请求头，由 webRequest 底层注入；
        // 指定 quality 的请求来自下载（请求头随下载任务携带），不覆盖当前播放的请求头
        if (!params.data.quality) mfHost.setAudioHeaders(result.headers)
        return result
      }
      case 'lyric': return mfHost.getLyric(params.data.platform, params.data.songInfo)
      case 'music_info': return mfHost.getMusicInfo(params.data.platform, params.data.songInfo)
      case 'import_sheet': return mfHost.importMusicSheet(params.data)
      case 'set_audio_headers': mfHost.setAudioHeaders(params.data ?? null); break
      case 'clear_audio_headers': mfHost.setAudioHeaders(null); break
    }
  })

  // 哔哩哔哩网页登录辅助
  mainHandle<{ action: string, data?: any }, any>(BLIVE_EVENT_NAME.bilibili_api, async({ params }) => {
    switch (params.action) {
      case 'login_status': return bilibili.getLoginStatus()
      case 'room_by_uid': return bilibili.getRoomIdByUid(params.data)
      case 'cookies': return bilibili.getWebCookies()
      // 🌟 清除内嵌网页会话缓存的 Cookie
      case 'clear_cookies': return bilibili.clearWebCookies()
      case 'lock_room': bilibili.setRoomLock(params.data ?? null); break
    }
  })
}
