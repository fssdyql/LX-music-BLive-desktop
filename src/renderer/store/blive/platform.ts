// 直播平台切换
//
// 哔哩哔哩与抖音的直播间信息、用户组权限与防刷配置分别存放于
// blive.bili.* / blive.dy.*，切换平台时各自的配置原样保留，
// 双平台模式下两者同时连接，界面上可切换查看两个直播间页面。
import { computed } from '@common/utils/vueTools'
import { appSetting, updateSetting } from '@renderer/store/setting'

export type BlivePlatform = 'bilibili' | 'douyin'
export type PlatformMode = 'bilibili' | 'douyin' | 'dual'

export const PLATFORM_LABEL: Record<BlivePlatform, string> = {
  bilibili: '哔哩哔哩',
  douyin: '抖音',
}

// 当前平台模式
export const platformMode = computed<PlatformMode>(() => appSetting['blive.platform'] ?? 'bilibili')

// 当前模式包含哪些平台
export const enabledPlatforms = computed<BlivePlatform[]>(() => {
  switch (platformMode.value) {
    case 'douyin': return ['douyin']
    case 'dual': return ['bilibili', 'douyin']
    default: return ['bilibili']
  }
})

// 双平台模式下直播间页可切换；单平台时无需切换按钮
export const canSwitchRoomPage = computed(() => platformMode.value == 'dual')

export const isPlatformEnabled = (platform: BlivePlatform) => enabledPlatforms.value.includes(platform)

const platformPrefix = (platform: BlivePlatform) => platform == 'douyin' ? 'blive.dy.' : 'blive.bili.'

// 读取某平台的设置项（未设置时回退）
export const getPlatformSetting = <T>(platform: BlivePlatform, key: string, fallback: T): T => {
  const value = (appSetting as unknown as Record<string, unknown>)[`${platformPrefix(platform)}${key}`]
  return value === undefined || value === '' ? fallback : value as T
}

// 写入某平台的设置项
export const setPlatformSetting = (platform: BlivePlatform, key: string, value: unknown) => {
  updateSetting({ [`${platformPrefix(platform)}${key}`]: value } as any)
}

// 各平台需要独立保存的配置项（切换平台时不会互相覆盖）
export const PLATFORM_SCOPED_KEYS = ['roomId', 'anchorUid', 'cookie', 'roles', 'skipGroups', 'customUsers', 'customGroups', 'danmakuKeywords'] as const
export type PlatformScopedKey = typeof PLATFORM_SCOPED_KEYS[number]

// 切换平台模式；首次切到含抖音的模式时提示实验性
export const setPlatformMode = (mode: PlatformMode) => {
  updateSetting({ 'blive.platform': mode })
}

let lastPlatform: BlivePlatform = 'bilibili'
export const getLastPlatform = () => lastPlatform
export const setLastPlatform = (platform: BlivePlatform) => { lastPlatform = platform }
