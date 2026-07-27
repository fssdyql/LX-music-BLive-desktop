<template>
  <div :class="$style.container">
    <div :class="$style.header">
      <div :class="$style.status">
        <span :class="$style.statusItem" :aria-label="$t('blive__login_status')">
          <span :class="[$style.dot, bliveState.loginInfo.isLogin ? $style.dotOk : $style.dotOff]" />
          {{ bliveState.loginInfo.isLogin ? $t('blive__logged_in', { name: bliveState.loginInfo.uname }) : $t('blive__not_login') }}
        </span>
        <span :class="$style.statusItem" :aria-label="$t('blive__bot_status')">
          <span :class="[$style.dot, bliveState.botStatus == 'connected' ? $style.dotOk : $style.dotOff]" />
          {{ botStatusText }}
        </span>
        <!-- 🌟 隐私模式下房间号以星号显示 -->
        <span v-if="appSetting['blive.roomId']" :class="$style.statusItem">{{ $t('blive__room_id', { id: displayRoomId }) }}</span>
      </div>
      <div :class="$style.controls">
        <base-input
          v-model="anchorUid" :class="$style.uidInput" :type="appSetting['blive.privacyMode'] ? 'password' : 'text'" :placeholder="$t('blive__anchor_uid_tip')"
          @submit="handleLocate"
        />
        <base-btn min :disabled="locating" @click="handleLocate">{{ locating ? $t('blive__locating') : $t('blive__locate') }}</base-btn>
        <base-btn min @click="handleRelogin">{{ $t('blive__relogin') }}</base-btn>
      </div>
    </div>
    <div :class="$style.content">
      <webview
        ref="dom_webview"
        :class="$style.webview"
        :src="currentUrl"
        partition="persist:bilibili"
      />
      <div :class="$style.side">
        <div :class="$style.sideSection">
          <h3 :class="$style.sideTitle">{{ $t('blive__playing') }}</h3>
          <p :class="$style.playingName">{{ playingText }}</p>
          <div :class="$style.sideBtns">
            <base-btn min @click="handleUiSkip">{{ $t('blive__skip') }}</base-btn>
            <base-btn min @click="handleUiNotThis">{{ $t('blive__not_this') }}</base-btn>
          </div>
        </div>
        <div :class="$style.sideSection">
          <h3 :class="$style.sideTitle">{{ $t('blive__manual_add') }}</h3>
          <base-input
            v-model="manualSongName" :class="$style.manualInput" :placeholder="$t('blive__manual_add_tip')"
            @submit="handleManualAdd"
          />
        </div>
        <div :class="[$style.sideSection, $style.logSection]">
          <!-- 🌟 日志可手动隐藏/显示（默认显示）；隐私模式开启时自动隐藏且不提供切换按钮 -->
          <h3 :class="[$style.sideTitle, $style.logTitle]">
            {{ $t('blive__logs') }}
            <base-btn v-if="!appSetting['blive.privacyMode']" min @click="showLogs = !showLogs">{{ showLogs ? $t('blive__logs_hide') : $t('blive__logs_show') }}</base-btn>
          </h3>
          <div v-if="logsVisible" class="scroll" :class="$style.logList">
            <div v-for="(log, index) in bliveState.logs" :key="index" :class="$style.logItem">
              <span :class="$style.logTime">{{ log.time }}</span>{{ log.text }}
            </div>
            <div v-if="!bliveState.logs.length" :class="$style.logItem">{{ $t('blive__logs_empty') }}</div>
          </div>
          <div v-else :class="$style.logItem">{{ appSetting['blive.privacyMode'] ? $t('blive__logs_privacy_hidden') : $t('blive__logs_hidden') }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, computed, onMounted, onBeforeUnmount } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { bliveState, addLog, manualAddSong, handleSkip, handleNotThis } from '@renderer/store/blive'
import { sendBliveBilibiliApi } from '@renderer/utils/ipc'
import { dialog } from '@renderer/plugins/Dialog'

const LOGIN_URL = 'https://passport.bilibili.com/login'
const getRoomUrl = (roomId) => `https://live.bilibili.com/${roomId}`

export default {
  name: 'Blive',
  setup() {
    const t = useI18n()

    const dom_webview = ref(null)
    const anchorUid = ref(appSetting['blive.anchorUid'])
    const manualSongName = ref('')
    const locating = ref(false)

    // 已定位直播间则直接打开直播间（导航已被锁定），否则打开登录页
    const initialUrl = appSetting['blive.roomId'] ? getRoomUrl(appSetting['blive.roomId']) : LOGIN_URL
    const currentUrl = ref(initialUrl)

    // webview 必须在 dom-ready 后才能调用 loadURL，未就绪时先暂存待加载地址
    let webviewReady = false
    let pendingUrl = null
    const loadUrl = (url) => {
      currentUrl.value = url
      if (webviewReady && dom_webview.value) {
        try {
          dom_webview.value.loadURL(url)
          return
        } catch {}
      }
      pendingUrl = url
    }
    const onWebviewDomReady = () => {
      webviewReady = true
      if (pendingUrl) {
        const url = pendingUrl
        pendingUrl = null
        try {
          currentUrl.value = url
          dom_webview.value?.loadURL(url)
        } catch {}
      }
    }

    const botStatusText = computed(() => {
      switch (bliveState.botStatus) {
        case 'connected': return t('blive__status_connected', { name: bliveState.botUname })
        case 'connecting': return t('blive__status_connecting')
        case 'error': return t('blive__status_error')
        default: return t('blive__status_disconnected')
      }
    })
    const playingText = computed(() => {
      const req = bliveState.playingRequest
      return req ? `${req.name}（${req.uname}）` : t('blive__playing_none')
    })
    // 🌟 直播隐私模式：房间号显示为等长星号
    const displayRoomId = computed(() => {
      const id = String(appSetting['blive.roomId'] ?? '')
      return appSetting['blive.privacyMode'] ? '*'.repeat(id.length) : id
    })
    // 🌟 运行日志显隐：默认显示，可手动切换；隐私模式开启时强制隐藏
    const showLogs = ref(true)
    const logsVisible = computed(() => !appSetting['blive.privacyMode'] && showLogs.value)

    // 同步网页登录 Cookie 到点歌配置（JSON 数组格式，bot 连接时解析）
    const syncCookie = async() => {
      const cookies = await sendBliveBilibiliApi({ action: 'cookies' }).catch(() => null)
      if (!cookies?.some(c => c.name == 'SESSDATA')) return false
      const cookieStr = JSON.stringify(cookies)
      if (appSetting['blive.cookie'] != cookieStr) {
        updateSetting({ 'blive.cookie': cookieStr })
        addLog(t('blive__cookie_synced'))
      }
      return true
    }

    let lastLoginCheck = 0
    const checkLoginStatus = async() => {
      if (Date.now() - lastLoginCheck < 3000) return
      lastLoginCheck = Date.now()
      const status = await sendBliveBilibiliApi({ action: 'login_status' }).catch(() => null)
      if (!status) return
      const wasLogin = bliveState.loginInfo.isLogin
      bliveState.loginInfo.isLogin = status.isLogin
      bliveState.loginInfo.uname = status.uname
      bliveState.loginInfo.mid = status.mid
      if (status.isLogin) {
        await syncCookie()
        if (!wasLogin) {
          // 🌟 扫码/网页登录成功后：主播UID为空时自动填入登录账号的UID并定位直播间
          if (!appSetting['blive.anchorUid'] && status.mid) {
            anchorUid.value = String(status.mid)
            updateSetting({ 'blive.anchorUid': String(status.mid) })
            void handleLocate()
          } else if (appSetting['blive.anchorUid'] && !appSetting['blive.roomId']) {
            // 已配置主播UID但未定位直播间 → 自动定位
            void handleLocate()
          }
        }
      }
    }

    // 按主播UID查询直播间号，定位后锁定导航
    const handleLocate = async() => {
      const uid = String(anchorUid.value).trim()
      if (!uid) return
      if (!/^\d+$/.test(uid)) {
        void dialog(t('blive__anchor_uid_error'))
        return
      }
      if (locating.value) return
      locating.value = true
      try {
        const roomId = await sendBliveBilibiliApi({ action: 'room_by_uid', data: uid })
        updateSetting({ 'blive.anchorUid': uid, 'blive.roomId': roomId })
        await sendBliveBilibiliApi({ action: 'lock_room', data: roomId })
        loadUrl(getRoomUrl(roomId))
        addLog(t('blive__locate_success', { id: roomId }))
      } catch (err) {
        void dialog(`${t('blive__locate_failed')}: ${err.message}`)
      }
      locating.value = false
    }

    // 重新登录：解除导航锁并打开登录页
    const handleRelogin = async() => {
      await sendBliveBilibiliApi({ action: 'lock_room', data: null })
      loadUrl(LOGIN_URL)
    }

    const handleManualAdd = () => {
      const name = manualSongName.value.trim()
      if (!name) return
      if (!appSetting['blive.enable']) {
        void dialog(t('blive__enable_tip'))
        return
      }
      manualSongName.value = ''
      void manualAddSong(name)
    }

    const handleUiSkip = () => {
      void handleSkip(t('blive__ui_user'))
    }
    const handleUiNotThis = () => {
      void handleNotThis('', t('blive__ui_user'), true)
    }

    const onWebviewNavigate = () => {
      void checkLoginStatus()
    }

    let loginTimer = null
    onMounted(() => {
      // 已配置直播间时恢复导航锁（主进程默认跟随设置，这里确保重新登录后的状态被覆盖）
      if (appSetting['blive.roomId']) void sendBliveBilibiliApi({ action: 'lock_room', data: appSetting['blive.roomId'] })
      dom_webview.value?.addEventListener('dom-ready', onWebviewDomReady)
      dom_webview.value?.addEventListener('did-navigate', onWebviewNavigate)
      dom_webview.value?.addEventListener('did-navigate-in-page', onWebviewNavigate)
      void checkLoginStatus()
      // 登录页扫码登录不触发导航事件，轮询兜底
      loginTimer = setInterval(() => {
        if (!bliveState.loginInfo.isLogin) void checkLoginStatus()
      }, 5000)
    })
    onBeforeUnmount(() => {
      if (loginTimer) clearInterval(loginTimer)
      dom_webview.value?.removeEventListener('dom-ready', onWebviewDomReady)
      dom_webview.value?.removeEventListener('did-navigate', onWebviewNavigate)
      dom_webview.value?.removeEventListener('did-navigate-in-page', onWebviewNavigate)
    })

    return {
      appSetting,
      bliveState,
      dom_webview,
      anchorUid,
      manualSongName,
      locating,
      currentUrl,
      botStatusText,
      playingText,
      displayRoomId,
      showLogs,
      logsVisible,
      handleLocate,
      handleRelogin,
      handleManualAdd,
      handleUiSkip,
      handleUiNotThis,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.container {
  display: flex;
  flex-flow: column nowrap;
  height: 100%;
  border-top: var(--color-list-header-border-bottom);
}

.header {
  flex: none;
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 15px;
  border-bottom: var(--color-list-header-border-bottom);
}

.status {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  gap: 15px;
  min-width: 0;
}

.statusItem {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  color: var(--color-font);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--color-font-label);
  flex: none;
}
.dotOk {
  background-color: var(--color-primary);
}
.dotOff {
  background-color: var(--color-font-label);
}

.controls {
  flex: none;
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
  gap: 8px;
}

.uidInput {
  width: 180px;
}

.content {
  flex: auto;
  display: flex;
  flex-flow: row nowrap;
  min-height: 0;
}

.webview {
  flex: auto;
  height: 100%;
}

.side {
  flex: none;
  width: 260px;
  display: flex;
  flex-flow: column nowrap;
  border-left: var(--color-list-header-border-bottom);
  min-height: 0;
}

.sideSection {
  flex: none;
  padding: 10px 12px;
  border-bottom: var(--color-list-header-border-bottom);
}

.sideTitle {
  font-size: 13px;
  color: var(--color-font-label);
  margin-bottom: 8px;
}

// 🌟 日志标题行：标题在左，隐藏/显示按钮在右
.logTitle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.playingName {
  font-size: 13px;
  color: var(--color-font);
  .mixin-ellipsis-2();
  margin-bottom: 8px;
}

.sideBtns {
  display: flex;
  gap: 8px;
}

.manualInput {
  width: 100%;
  box-sizing: border-box;
}

.logSection {
  flex: auto;
  display: flex;
  flex-flow: column nowrap;
  min-height: 0;
  border-bottom: none;
}

.logList {
  flex: auto;
  overflow-y: auto;
  min-height: 0;
}

.logItem {
  font-size: 12px;
  color: var(--color-font);
  line-height: 1.5;
  padding: 2px 0;
  word-break: break-all;
}

.logTime {
  color: var(--color-font-label);
  margin-right: 5px;
}
</style>
