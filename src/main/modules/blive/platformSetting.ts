// 直播平台相关的设置读取
//
// 哔哩哔哩沿用既有的扁平键（blive.roomId / blive.cookie / blive.roleAdminMax …），
// 抖音使用独立的 blive.dy.* 命名空间，两边互不影响，切换平台时各自的配置原样保留。
// 命令前缀、时长限制等与平台无关的项对所有平台共用。
import { BILI, DY, type BlivePlatform } from './platform'

export interface RoleConf { max: number, cd: number }

const getSetting = () => global.lx.appSetting

const parseJson = <T>(text: unknown, defaultValue: T): T => {
  if (typeof text != 'string') return defaultValue
  try {
    return JSON.parse(text) as T
  } catch {
    return defaultValue
  }
}

// 读取某平台的设置项。抖音读 blive.dy.*；哔哩哔哩读扁平键
export const getPlatformSetting = <T>(platform: BlivePlatform, key: string, fallback: T): T => {
  const fullKey = platform == DY ? `blive.dy.${key}` : `blive.${key}`
  // 键名是运行时拼接的，绕过 AppSetting 的字面量键类型检查
  const value = (getSetting() as unknown as Record<string, unknown>)[fullKey]
  return value === undefined || value === '' ? fallback : value as T
}

const BILI_DEFAULT_ROLES: Record<string, RoleConf> = {
  admin: { max: 10, cd: 0 },
  guard: { max: 5, cd: 30 },
  user: { max: 2, cd: 120 },
}
// 抖音没有舰队概念，guard 留给手动绑定使用；默认限额与哔哩哔哩一致
const DY_DEFAULT_ROLES: Record<string, RoleConf> = { ...BILI_DEFAULT_ROLES }

const getCustomGroupConf = (platform: BlivePlatform, group: string): RoleConf | null => {
  const groups = parseJson<Record<string, Partial<RoleConf>>>(getPlatformSetting<string>(platform, 'customGroups', ''), {})
  const custom = groups[group]
  if (!custom) return null
  return { max: parseInt(String(custom.max)) || 0, cd: parseInt(String(custom.cd)) || 0 }
}

// 获取用户组的限额配置：内置组 → 自定义组 → 回退到路人组
export const getRoleConf = (platform: BlivePlatform, role: string): RoleConf => {
  if (platform == DY) {
    // 抖音的限额整体存在 blive.dy.roles 里
    const roles = parseJson<Record<string, Partial<RoleConf>>>(getPlatformSetting<string>(DY, 'roles', ''), {})
    const builtin = roles[role]
    if (builtin) return { max: Number(builtin.max) || 0, cd: Number(builtin.cd) || 0 }
    return getCustomGroupConf(DY, role) ?? DY_DEFAULT_ROLES[role] ?? DY_DEFAULT_ROLES.user
  }

  // 哔哩哔哩：内置组沿用既有扁平键
  switch (role) {
    case 'admin': return { max: getPlatformSetting(BILI, 'roleAdminMax', 10), cd: getPlatformSetting(BILI, 'roleAdminCd', 0) }
    case 'guard': return { max: getPlatformSetting(BILI, 'roleGuardMax', 5), cd: getPlatformSetting(BILI, 'roleGuardCd', 30) }
    case 'user': return { max: getPlatformSetting(BILI, 'roleUserMax', 2), cd: getPlatformSetting(BILI, 'roleUserCd', 120) }
  }
  return getCustomGroupConf(BILI, role) ?? { max: getPlatformSetting(BILI, 'roleUserMax', 2), cd: getPlatformSetting(BILI, 'roleUserCd', 120) }
}

export const getSkipGroups = (platform: BlivePlatform): string[] =>
  parseJson<string[]>(getPlatformSetting<string>(platform, 'skipGroups', ''), ['admin'])

export const getCustomUsers = (platform: BlivePlatform): Array<{ uid: string, name?: string, group: string }> =>
  parseJson(getPlatformSetting<string>(platform, 'customUsers', ''), [])

export const getDanmakuKeywords = (platform: BlivePlatform): string[] =>
  parseJson<string[]>(getPlatformSetting<string>(platform, 'danmakuKeywords', ''), []).filter(Boolean)

// 解析用户所属用户组：主播/手动绑定 > 房管 > 舰队 > 路人
export const resolveRole = (platform: BlivePlatform, uid: string, isAdmin: boolean, guardLevel: number): string => {
  const streamerId = getPlatformSetting(platform, 'anchorUid', '')
  if (streamerId && uid == String(streamerId)) return 'admin'
  const bound = getCustomUsers(platform).find(u => String(u.uid) == uid)
  if (bound?.group) return bound.group
  if (isAdmin) return 'admin'
  if (guardLevel > 0) return 'guard'
  return 'user'
}

// 是否有切歌权限：主播始终可切，其余按用户组白名单判断
export const canSkip = (platform: BlivePlatform, uid: string, isAdmin: boolean, guardLevel: number): boolean => {
  const streamerId = getPlatformSetting(platform, 'anchorUid', '')
  if (streamerId && uid == String(streamerId)) return true
  return getSkipGroups(platform).includes(resolveRole(platform, uid, isAdmin, guardLevel))
}
