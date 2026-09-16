// 直播平台定义与当前启用的平台判定
//
// blive.platform 决定弹幕机器人连接哪个平台：
//   bilibili —— 仅哔哩哔哩（默认）
//   douyin   —— 仅抖音（实验性）
//   dual     —— 双平台同时连接（实验性）
export type BlivePlatform = 'bilibili' | 'douyin'

export const BILI = 'bilibili' as const
export const DY = 'douyin' as const

export const PLATFORM_MODES = ['bilibili', 'douyin', 'dual'] as const
export type PlatformMode = typeof PLATFORM_MODES[number]

export const getPlatformMode = (): PlatformMode => {
  const mode = global.lx.appSetting['blive.platform']
  return PLATFORM_MODES.includes(mode) ? mode : 'bilibili'
}

// 当前模式包含哪些平台
export const getEnabledPlatforms = (): BlivePlatform[] => {
  switch (getPlatformMode()) {
    case 'douyin': return ['douyin']
    case 'dual': return ['bilibili', 'douyin']
    default: return ['bilibili']
  }
}

export const isPlatformEnabled = (platform: BlivePlatform): boolean => getEnabledPlatforms().includes(platform)

// ==================== 弹幕机器人接口 ====================

export type BotStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface BotStatusInfo {
  status: BotStatus
  uname: string
  platform?: BlivePlatform
  secUid?: string
}

// 哔哩哔哩（bot.ts）与抖音（douyin.ts）都实现这套接口，由 rendererEvent 按平台分发
export interface ChatBot {
  connect: () => Promise<void>
  disconnect: () => void
  getStatus: () => BotStatusInfo
  setQueueUidCounts: (counts: Record<string, number>) => void
  resetUserCd: (uid: string) => void
}
