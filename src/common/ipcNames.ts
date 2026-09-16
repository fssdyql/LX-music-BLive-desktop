const modules = {
  common: {
    get_env_params: 'get_env_params',
    deeplink: 'deeplink',
    clear_env_params_deeplink: 'clear_env_params_deeplink',
    system_theme_change: 'system_theme_change',
    theme_change: 'theme_change',
    get_system_fonts: 'get_system_fonts',
    get_app_setting: 'get_app_setting',
    set_app_setting: 'set_app_setting',
  },
  player: {
    invoke_play_music: 'play_music',
    invoke_play_next: 'play_next',
    invoke_play_prev: 'play_prev',
    invoke_toggle_play: 'toggle_play',
    player_play: 'player_play',
    player_pause: 'player_pause',
    player_stop: 'player_stop',
    player_error: 'player_error',

    list_data_overwire: 'list_data_overwire',
    list_get: 'list_get',
    list_add: 'list_add',
    list_remove: 'list_remove',
    list_update: 'list_update',
    list_update_position: 'list_update_position',
    list_music_get: 'list_music_get',
    list_music_add: 'list_music_add',
    list_music_move: 'list_music_move',
    list_music_remove: 'list_music_remove',
    list_music_update: 'list_music_update',
    list_music_update_position: 'list_music_update_position',
    list_music_overwrite: 'list_music_overwrite',
    list_music_clear: 'list_music_clear',
    list_music_check_exist: 'list_music_check_exist',
    list_music_get_list_ids: 'list_music_get_list_ids',
  },
  dislike: {
    get_dislike_music_infos: 'get_dislike_music_infos',
    add_dislike_music_infos: 'add_dislike_music_infos',
    overwrite_dislike_music_infos: 'overwrite_dislike_music_infos',
    clear_dislike_music_infos: 'clear_dislike_music_infos',
  },
  winMain: {
    focus: 'focus',
    close: 'close',
    min: 'min',
    max: 'max',
    fullscreen: 'fullscreen',
    set_app_name: 'set_app_name',
    clear_cache: 'clear_cache',
    get_cache_size: 'get_cache_size',
    inited: 'inited',
    show_save_dialog: 'show_save_dialog',
    show_select_dialog: 'show_select_dialog',
    show_dialog: 'show_dialog',
    open_dir_in_explorer: 'open_dir_in_explorer',
    open_dev_tools: 'open_dev_tools',
    set_power_save_blocker: 'set_power_save_blocker',

    player_status: 'player_status',
    change_tray: 'change_tray',
    quit_update: 'quit_update',
    update_check: 'update_check',
    update_download_update: 'update_download_update',
    update_available: 'update_available',
    update_error: 'update_error',
    update_progress: 'update_progress',
    update_downloaded: 'update_downloaded',
    update_not_available: 'update_not_available',
    set_ignore_mouse_events: 'set_ignore_mouse_events',
    set_window_size: 'set_window_size',

    handle_request: 'handle_request',
    cancel_request: 'cancel_request',


    restart_window: 'restart_window',

    get_lyric_info: 'get_lyric_info',
    set_lyric_info: 'set_lyric_info',
    set_config: 'set_config',
    set_hot_key_config: 'set_hot_key_config',
    on_config_change: 'on_config_change',
    key_down: 'key_down',
    quit: 'quit',
    min_toggle: 'min_toggle',
    hide_toggle: 'hide_toggle',

    get_other_source: 'get_other_source',
    save_other_source: 'save_other_source',
    clear_other_source: 'clear_other_source',
    get_other_source_count: 'get_other_source_count',
    get_data: 'get_data',
    save_data: 'save_data',
    get_sound_effect_eq_preset: 'get_sound_effect_eq_preset',
    save_sound_effect_eq_preset: 'save_sound_effect_eq_preset',
    get_sound_effect_convolution_preset: 'get_sound_effect_convolution_preset',
    save_sound_effect_convolution_preset: 'save_sound_effect_convolution_preset',
    // get_sound_effect_pitch_shifter_preset: 'get_sound_effect_pitch_shifter_preset',
    // save_sound_effect_pitch_shifter_preset: 'save_sound_effect_pitch_shifter_preset',
    get_hot_key: 'get_hot_key',

    import_user_api: 'import_user_api',
    remove_user_api: 'remove_user_api',
    set_user_api: 'set_user_api',
    get_user_api_list: 'get_user_api_list',
    request_user_api: 'request_user_api',
    request_user_api_cancel: 'request_user_api_cancel',
    get_user_api_status: 'get_user_api_status',
    user_api_status: 'user_api_status',
    user_api_show_update_alert: 'user_api_show_update_alert',
    user_api_set_allow_update_alert: 'user_api_set_allow_update_alert',

    get_palyer_lyric: 'get_lyric',
    // save_lyric: 'save_lyric',
    // clear_lyric: 'clear_lyric',
    get_lyric_raw: 'get_lyric_raw',
    save_lyric_raw: 'save_lyric_raw',
    clear_lyric_raw: 'clear_lyric_raw',
    get_lyric_raw_count: 'get_lyric_raw_count',
    get_lyric_edited: 'get_lyric_edited',
    save_lyric_edited: 'save_lyric_edited',
    remove_lyric_edited: 'remove_lyric_edited',
    clear_lyric_edited: 'clear_lyric_edited',
    get_lyric_edited_count: 'get_lyric_edited_count',
    get_music_url: 'get_music_url',
    save_music_url: 'save_music_url',
    clear_music_url: 'clear_music_url',
    get_music_url_count: 'get_music_url_count',

    open_api_action: 'open_api_action',
    sync_action: 'sync_action',
    sync_get_server_devices: 'sync_get_server_devices',
    sync_remove_server_device: 'sync_remove_server_device',

    process_new_desktop_lyric_client: 'process_new_desktop_lyric_client',

    player_action_set_buttons: 'player_action_set_buttons',
    // player_action_set_thumbnail_clip: 'player_action_set_thumbnail_clip',
    player_action_on_button_click: 'player_action_on_button_click',

    get_themes: 'get_themes',
    save_theme: 'save_theme',
    remove_theme: 'remove_theme',

    download_list_get: 'download_list_get',
    download_list_add: 'download_list_add',
    download_list_update: 'download_list_update',
    download_list_remove: 'download_list_remove',
    download_list_clear: 'download_list_clear',

    // 🌟 平台账号一键登录（应用内打开平台登录页并抓取 Cookie）
    account_login_open: 'account_login_open',
  },
  winLyric: {
    close: 'close',
    set_config: 'set_config',
    get_config: 'get_config',
    on_config_change: 'on_config_change',
    main_window_inited: 'main_window_inited',
    set_win_bounds: 'set_win_bounds',
    set_win_resizeable: 'set_win_resizeable',
    key_down: 'key_down',
    request_main_window_channel: 'request_main_window_channel',
    provide_main_window_channel: 'provide_main_window_channel',
    mouse_enter_leave: 'mouse_enter_leave',
  },
  hotKey: {
    enable: 'enable',
    status: 'status',
    set_config: 'set_config',
  },
  blive: {
    // 弹幕机器人
    bot_action: 'bot_action', // 控制机器人 连接/断开/获取状态
    bot_status: 'bot_status', // 主进程 -> 渲染进程 机器人状态变化
    bot_event: 'bot_event', // 主进程 -> 渲染进程 弹幕事件（点歌/切歌/不是这首等）

    // OBS 挂件服务
    obs_action: 'obs_action', // 启动/停止/获取状态
    obs_broadcast: 'obs_broadcast', // 渲染进程 -> 主进程 推送播放状态给OBS挂件

    // MusicFree 插件
    mf_action: 'mf_action', // 插件管理：载入/搜索/获取url/歌词/封面/导入歌单

    // 哔哩哔哩网页登录辅助
    bilibili_api: 'bilibili_api', // 获取登录状态/根据UID查直播间/读取cookie

    // 实时音量：系统/麦克风音量采集
    volume_action: 'volume_action', // 启动/停止采集、查询状态
    volume_sample: 'volume_sample', // 主进程 -> 渲染进程 音量采样（扬声器/麦克风）
  },
}


for (const moduleName of Object.keys(modules) as Array<keyof typeof modules>) {
  let eventNames = modules[moduleName]
  for (const eventName of Object.keys(eventNames) as Array<keyof typeof eventNames>) {
    eventNames[eventName] = `${moduleName}_${eventName as string}` as never
  }
}

// for (const moduleName of Object.keys(modules) as Array<keyof typeof modules>) {
//   let eventNames = modules[moduleName]
//   for (const eventName of Object.keys(eventNames)) {
//     eventNames[eventName] = `${moduleName}_${eventName}`
//   }
// }


export const CMMON_EVENT_NAME = modules.common
export const PLAYER_EVENT_NAME = modules.player
export const DISLIKE_EVENT_NAME = modules.dislike
export const WIN_MAIN_RENDERER_EVENT_NAME = modules.winMain
export const WIN_LYRIC_RENDERER_EVENT_NAME = modules.winLyric
export const HOTKEY_RENDERER_EVENT_NAME = modules.hotKey
export const BLIVE_EVENT_NAME = modules.blive
