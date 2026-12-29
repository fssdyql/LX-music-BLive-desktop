declare namespace LX {
  namespace UserApi {
    type UserApiSourceInfoType = 'music'
    type UserApiSourceInfoActions = 'musicUrl' | 'lyric' | 'pic'

    interface UserApiSourceInfo {
      name: string
      type: UserApiSourceInfoType
      actions: UserApiSourceInfoActions[]
      qualitys: LX.Quality[]
    }

    type UserApiSources = Record<LX.Source, UserApiSourceInfo>


    interface UserApiInfoFull {
      id: string
      name: string
      description: string
      script: string
      allowShowUpdateAlert: boolean
      author?: string
      homepage?: string
      donate?: string
      descriptionFull?: string
      version?: string
      sources?: UserApiSources
    }

    type UserApiInfo = Omit<UserApiInfoFull, 'script'>

    type TestReason = 'lower' | 'route' | 'other' | 'partial' | 'unverified' | 'invalid' | 'timeout' | 'noLink' | 'rate'
    interface TestRecord {
      recordId: string
      apiId: string
      source: LX.OnlineSource
      songId: string
      at: number
      mode: 'quick' | 'listen'
      quality: LX.Quality
      observed?: LX.Quality
      status: 'green' | 'yellow' | 'red'
      reasons: TestReason[]
      latency: number
      bytes?: number
      depth: 'none' | 'prefix' | 'size' | 'full'
      linked: boolean
      sharedBy?: string
    }

    interface TestPreview {
      token: string
      added: number
      matched: number
      records: number
      old: boolean
      conflicts: number
    }

    type TestCommand =
      | { action: 'list' | 'clear' }
      | { action: 'append', records: TestRecord[] }
      | { action: 'export' | 'preview', path: string }
      | { action: 'restore' | 'discard', token: string }

    interface UserApiStatus {
      status: boolean
      message?: string
      apiInfo?: UserApiInfo
    }

    interface UserApiUpdateInfo {
      name: string
      description: string
      log: string
      updateUrl?: string
    }

    interface UserApiRequestParams {
      requestKey: string
      // 🌟 多实例：请求需指明发往哪个自定义源实例
      apiId: string
      data: any
    }
    type UserApiRequestCancelParams = string
    // 🌟 多实例：设置当前启用的自定义源列表
    type UserApiSetApiParams = string[]

    interface UserApiSetAllowUpdateAlertParams {
      id: string
      enable: boolean
    }

    interface ImportUserApi {
      apiInfo: UserApiInfo
      apiList: UserApiInfo[]
    }

  }
}
