import path from 'node:path'
import os from 'node:os'

const isMac = process.platform == 'darwin'
const isWin = process.platform == 'win32'

const defaultSetting: LX.AppSetting = {
  version: '2.1.0',

  'common.windowSizeId': 3,
  'common.fontSize': 16,
  'common.startInFullscreen': false,
  'common.langId': null,
  'common.apiSource': 'temp',
  'common.sourceNameType': 'alias',
  'common.sourcePlayMode': 'race',
  // 🌟 新增：启用的自定义源（插件）id 列表，JSON 数组，可多选
  'common.apiSources': '[]',
  'common.sourceTester': false,
  'tester.orders': '{}',
  'tester.groups': '{}',
  'tester.serial': false,
  'tester.listen': false,
  'tester.full': false,
  'tester.dedupe': false,
  'tester.rejectPartial': false,
  'tester.rejectLower': false,
  'tester.rejectRoute': false,
  'tester.priority': 'stable',
  'player.strictAudioSize': false,
  'common.font': '',
  'common.isShowAnimation': true,
  'common.randomAnimate': true,
  'common.isAgreePact': false,
  'common.controlBtnPosition': isMac ? 'left' : 'right',
  'common.playBarProgressStyle': 'mini',
  'common.transparentWindow': !isMac,
  'common.tryAutoUpdate': true,
  'common.showChangeLog': true,
  // 🌟 新增：Logo 自定义文本（空 = 默认）、“最小化到托盘”按钮开关
  'common.logoText': '',
  'common.showMinToTrayBtn': false,

  // 🌟 新增：平台账号 Cookie（账号登录）
  'cookie.wy': '',
  'cookie.tx': '',
  'cookie.kg': '',
  'cookie.kw': '',
  'cookie.mg': '',
  'cookie.playWithAccount': true,

  'player.startupAutoPlay': false,
  'player.togglePlayMethod': 'listLoop',
  'player.playQuality': '128k',
  'player.isShowTaskProgess': true,
  'player.isShowStatusBarLyric': false,
  'player.volume': 1,
  'player.powerSaveBlocker': true,
  'player.isMute': false,
  'player.playbackRate': 1,
  'player.preservesPitch': true,
  'player.isMaxOutputChannelCount': false,
  'player.mediaDeviceId': 'default',
  'player.isMediaDeviceRemovedStopPlay': false,
  'player.isShowLyricTranslation': false,
  'player.isShowLyricRoma': false,
  'player.isSwapLyricTranslationAndRoma': false,
  'player.isS2t': false,
  'player.isPlayLxlrc': !isMac,
  'player.isSavePlayTime': false,
  'player.audioVisualization': false,
  'player.waitPlayEndStop': true,
  'player.waitPlayEndStopTime': '',
  'player.autoSkipOnError': true,
  'player.skipSilentTail': false,
  'player.fade': false,
  'player.fadeDuration': 300,
  'player.soundEffect.advancedEQ': false,
  'player.soundEffect.advancedProfiles': '',
  // 🌟 新增：禁用失败换源（播放链接获取失败后不再自动切换平台重试）
  'player.disableToggleSourceOnError': false,
  'player.isAutoCleanPlayedList': false,
  'player.soundEffect.convolution.fileName': '',
  'player.soundEffect.convolution.mainGain': 10,
  'player.soundEffect.convolution.sendGain': 0,
  'player.soundEffect.biquadFilter.hz31': 0,
  'player.soundEffect.biquadFilter.hz62': 0,
  'player.soundEffect.biquadFilter.hz125': 0,
  'player.soundEffect.biquadFilter.hz250': 0,
  'player.soundEffect.biquadFilter.hz500': 0,
  'player.soundEffect.biquadFilter.hz1000': 0,
  'player.soundEffect.biquadFilter.hz2000': 0,
  'player.soundEffect.biquadFilter.hz4000': 0,
  'player.soundEffect.biquadFilter.hz8000': 0,
  'player.soundEffect.biquadFilter.hz16000': 0,
  'player.soundEffect.panner.enable': false,
  'player.soundEffect.panner.soundR': 5,
  'player.soundEffect.panner.speed': 25,
  'player.soundEffect.pitchShifter.playbackRate': 1,

  'playDetail.isZoomActiveLrc': false,
  'playDetail.clickLyricSeek': false,
  'playDetail.isShowLyricProgressSetting': false,
  'playDetail.style.fontSize': 140,
  'playDetail.style.align': 'center',
  'playDetail.isDelayScroll': true,

  'desktopLyric.enable': false,
  'desktopLyric.isLock': false,
  'desktopLyric.isAlwaysOnTop': false,
  'desktopLyric.isAlwaysOnTopLoop': false,
  'desktopLyric.isShowTaskbar': false,
  'desktopLyric.audioVisualization': false,
  'desktopLyric.fullscreenHide': true,
  'desktopLyric.pauseHide': true,
  'desktopLyric.width': 450,
  'desktopLyric.height': 300,
  'desktopLyric.x': null,
  'desktopLyric.y': null,
  'desktopLyric.isLockScreen': isWin,
  'desktopLyric.isDelayScroll': true,
  'desktopLyric.scrollAlign': 'center',
  'desktopLyric.isHoverHide': false,
  'desktopLyric.direction': 'horizontal',
  'desktopLyric.style.align': 'center',
  'desktopLyric.style.font': '',
  'desktopLyric.style.fontSize': 20,
  'desktopLyric.style.lineGap': 15,
  'desktopLyric.style.lyricUnplayColor': 'rgba(255, 255, 255, 1)',
  'desktopLyric.style.lyricPlayedColor': 'rgba(7, 197, 86, 1)',
  'desktopLyric.style.lyricShadowColor': 'rgba(0, 0, 0, 0.18)',
  // 'desktopLyric.style.fontWeight': false,
  'desktopLyric.style.opacity': 95,
  'desktopLyric.style.ellipsis': false,
  'desktopLyric.style.isZoomActiveLrc': false,
  'desktopLyric.style.isFontWeightFont': true,
  'desktopLyric.style.isFontWeightLine': true,
  'desktopLyric.style.isFontWeightExtended': true,

  'list.isClickPlayList': false,
  'list.isShowSource': true,
  'list.isSaveScrollLocation': true,
  'list.addMusicLocationType': 'top',
  'list.actionButtonsVisible': false,

  'download.enable': false,
  'download.isSavePathGroupByListName': false,
  'download.savePath': path.join(os.homedir(), 'Desktop'),
  'download.fileName': '歌名 - 歌手',
  'download.maxDownloadNum': 3,
  'download.skipExistFile': true,
  'download.isDownloadLrc': false,
  'download.isDownloadLxLrc': true,
  'download.isDownloadTLrc': false,
  'download.isDownloadRLrc': false,
  'download.lrcFormat': 'utf8',
  'download.isEmbedPic': true,
  'download.isEmbedLyric': false,
  'download.isEmbedLyricLx': true,
  'download.isEmbedLyricT': false,
  'download.isEmbedLyricR': false,
  'download.isUseOtherSource': false,

  'search.isShowHotSearch': false,
  'search.isShowHistorySearch': false,
  'search.isFocusSearchBox': false,

  'network.proxy.enable': false,
  'network.proxy.host': '',
  'network.proxy.port': '',

  'tray.enable': false,
  // 'tray.isToTray': false,
  'tray.themeId': 0,

  'sync.mode': 'server',
  'sync.enable': false,
  'sync.server.port': '23332',
  'sync.server.maxSsnapshotNum': 5,
  'sync.client.host': '',

  'openAPI.enable': false,
  'openAPI.port': '23330',
  'openAPI.bindLan': false,

  // 'theme.id': 'blue_plus',
  'theme.id': 'green',
  'theme.lightId': 'green',
  'theme.darkId': 'black',

  'odc.isAutoClearSearchInput': false,
  'odc.isAutoClearSearchList': false,

  'blive.enable': true,
  'blive.mode': 'lx',
  'blive.roomId': '',
  'blive.anchorUid': '',
  'blive.cookie': '',
  'blive.commandPrefix': '点歌',
  'blive.skipPrefix': '切歌',
  'blive.skipGroups': '["admin"]',
  'blive.notThisEnabled': true,
  'blive.notThisKeyword': '不是这首',
  'blive.notThisMaxSlots': 5,
  'blive.maxSongDuration': 0,
  'blive.maxPlayDuration': 0,
  'blive.danmakuKeywords': '[]',
  'blive.songNameKeywords': '[]',
  'blive.roleAdminMax': 10,
  'blive.roleAdminCd': 0,
  'blive.roleGuardMax': 5,
  'blive.roleGuardCd': 30,
  'blive.roleUserMax': 2,
  'blive.roleUserCd': 120,
  'blive.customUsers': '[]',
  'blive.customGroups': '{}',
  'blive.fallbackEnable': true,
  'blive.autoStop': false,
  'blive.obsEnable': false,
  'blive.obsPort': '23331',
  'blive.obsLyricEnable': true,
  'blive.obsLyricWordByWord': true,
  'blive.obsLyricTranslation': true,
  'blive.obsLyricRoma': false,
  'blive.mfPlugins': '[]',
  // 🌟 新增：点歌时使用的源（空数组表示全部已启用的源）
  'blive.songRequestSources': '[]',
  // 🌟 新增：MF插件音质喜好
  'blive.mfQualityPreference': 'high',
  // 🌟 新增：点歌记录开关（开启后自动记录点过的歌，可在 设置-其他 查看并收藏到歌单）
  'blive.songRequestRecord': false,
  // 🌟 新增：模糊搜索指令（先取搜索联想词再用联想词搜索点歌，留空禁用）
  'blive.fuzzySearchPrefix': '搜歌',
  // 🌟 新增：精确点歌指令（使用相关度排序的旧版搜索逻辑，支持长歌名拼接，留空禁用）
  'blive.exactPrefix': '精确点歌',
  // 🌟 新增：长歌名拼接指令后缀（精确点歌歌名以该后缀结尾时等待下一条弹幕拼接歌名）
  'blive.appendSuffix': '@',
  // 🌟 新增：长歌名拼接等待时间（秒）
  'blive.appendWaitTime': 10,
  // 🌟 新增：撤回点歌指令（撤回自己最近点的一首歌，支持"撤回 歌名"，留空禁用）
  'blive.withdrawPrefix': '撤回',
  // 🌟 新增：撤回成功时重置该用户的点歌冷却
  'blive.withdrawResetCd': true,
  // 🌟 新增：直播隐私模式（开启后界面上的 Cookie/主播UID/房间号等以星号显示）
  'blive.privacyMode': false,
  // 🌟 新增：是否已提示过开启隐私模式（首次填写直播间信息时弹一次）
  'blive.privacyPrompted': false,
  // 🌟 新增：OBS 挂件样式 id（内置样式或自定义样式）
  'blive.obsTheme': 'modern',
  // 🌟 新增：自定义 OBS 样式（JSON数组：{id,name,vars,css}）
  'blive.obsCustomThemes': '[]',
  // 🌟 新增：直播平台（bilibili / douyin / dual），抖音与双平台为实验性功能
  'blive.platform': 'bilibili',
  // 🌟 新增：实验性平台提示是否已弹过
  'blive.experimentalPrompted': false,

  // 🌟 新增：抖音平台独立配置（与哔哩哔哩互不影响，切换平台时各自保留）
  'blive.dy.roomId': '',
  'blive.dy.anchorUid': '',
  'blive.dy.cookie': '',
  'blive.dy.roles': JSON.stringify({
    admin: { max: 10, cd: 0 },
    guard: { max: 5, cd: 30 },
    user: { max: 2, cd: 120 },
  }),
  'blive.dy.skipGroups': '["admin"]',
  'blive.dy.customUsers': '[]',
  'blive.dy.customGroups': '{}',
  'blive.dy.danmakuKeywords': '[]',

  // 🌟 新增：点歌时向主播申请（收到点歌指令后弹窗询问，同意才入队）
  'blive.requestApproval': false,
  'blive.requestApprovalAcceptHotkey': 'mod+shift+a',
  'blive.requestApprovalRejectHotkey': 'mod+shift+d',
  // 🌟 新增：点歌时在主屏幕弹出点歌提示
  'blive.requestToast': true,

  // 🌟 新增：播放记录（记录播放超过 500ms 的曲目与真实播放时长）
  'playHistory.enable': false,
  'playHistory.records': '[]',

}


// 使用新年皮肤
if (new Date().getMonth() < 2) {
  defaultSetting['theme.id'] = 'happy_new_year'
  defaultSetting['desktopLyric.style.lyricPlayedColor'] = 'rgba(255, 57, 71, 1)'
}


export default defaultSetting

