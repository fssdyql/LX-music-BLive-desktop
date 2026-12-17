import { reactive, markRaw } from '@common/utils/vueTools'

// 🌟 任务2：插件能力标记（主进程按插件实现的方法探测，缺失的功能不在对应位置显示）
export interface BliveMFPluginSupports {
  search: boolean
  mediaSource: boolean
  lyric: boolean
  importSheet: boolean
  topList: boolean
  songList: boolean
}

export interface BliveMFUserVariable {
  key: string
  name?: string
  hint?: string
  type?: 'password'
}

export interface BliveMFPluginInfo {
  id: string
  platform: string
  version: string
  // 🌟 任务2：能力标记（旧数据可能缺失，缺失视为全部支持）
  supports?: BliveMFPluginSupports
  userVariables?: BliveMFUserVariable[]
  // 🌟 任务3：共存导入时的平台别名（注册用平台名 = 别名）
  alias?: string
  // 🌟 多选：是否启用（未设置视为启用）
  enabled?: boolean
  // 🌟 是否允许显示更新弹窗（未设置视为允许）
  allowShowUpdateAlert?: boolean
  // 🌟 插件来源地址（在线导入/订阅导入时记录，用于更新检查）
  sourceUrl?: string
  // 🌟 订阅内的插件名（订阅导入时记录）
  name?: string
}

export interface BliveLogItem {
  time: string
  text: string
}

// 点歌请求元数据（含 "不是这首" 候选快照），musicInfo.id -> meta，不持久化
export interface BliveRequestMeta {
  uid: string
  uname: string
  role: string
  // 请求的原始歌名（点歌弹幕内容）
  reqName: string
  // 搜索结果快照（首位 + maxSlots 次切换机会）
  candidates: LX.Music.MusicInfo[]
  candidateIndex: number
}

// 待主播审批的点歌申请（「点歌时向主播申请」开启时使用）
export interface BliveSongRequestApproval {
  id: string
  platform: 'bilibili' | 'douyin'
  uid: string
  uname: string
  role: string
  songName: string
  fuzzy: boolean
  exact: boolean
  time: number
}

// 主屏幕上的点歌提示
export interface BliveRequestToast {
  id: string
  platform: 'bilibili' | 'douyin'
  uname: string
  songName: string
}

export const bliveState = reactive({
  // 弹幕机器人状态
  botStatus: 'disconnected' as 'disconnected' | 'connecting' | 'connected' | 'error',
  // 已登录的B站账号昵称
  botUname: '',
  // 🌟 各平台机器人状态（双平台模式下分别展示）
  botStatuses: {
    bilibili: 'disconnected' as 'disconnected' | 'connecting' | 'connected' | 'error',
    douyin: 'disconnected' as 'disconnected' | 'connecting' | 'connected' | 'error',
  },
  // 🌟 各平台登录账号昵称
  botUnames: {
    bilibili: '',
    douyin: '',
  },
  // 网页登录状态（直播间页）
  loginInfo: {
    isLogin: false,
    uname: '',
    mid: '',
  },
  // 🌟 抖音网页登录状态（直播间页）
  douyinLoginInfo: {
    isLogin: false,
    uname: '',
  },
  // OBS 挂件服务
  obsRunning: false,
  obsAddress: '',
  obsMessage: '',
  // 已加载的 MF 插件
  mfPlugins: [] as BliveMFPluginInfo[],
  // 运行日志（新日志在前）
  logs: [] as BliveLogItem[],
  // 当前正在播放的点歌信息（用于直播间页展示）
  playingRequest: null as { uid: string, uname: string, name: string } | null,
  // 🌟 待审批的点歌申请队列（前端展示队首）
  pendingRequests: [] as BliveSongRequestApproval[],
  // 🌟 当前的点歌提示（短暂显示后自动消失）
  requestToast: null as BliveRequestToast | null,
})

export const requestMetas = markRaw(new Map<string, BliveRequestMeta>())

export const addLog = (text: string) => {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  bliveState.logs.unshift({ time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`, text })
  if (bliveState.logs.length > 200) bliveState.logs.length = 200
}
