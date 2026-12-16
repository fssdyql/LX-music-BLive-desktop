<template lang="pug">
dt#account {{ $t('setting__account') }}
dd
  .p.gap-top(:class="$style.tipText") {{ $t('setting__account_desc') }}
  div
    .gap-top
      base-checkbox(
        id="setting_account_play_with_account"
        :model-value="appSetting['cookie.playWithAccount']"
        :label="$t('setting__account_play_with_account')"
        @update:model-value="updateSetting({ 'cookie.playWithAccount': $event })")

dd(v-for="item in platforms" :key="item.id")
  h3(:id="`account_${item.id}`") {{ $t(item.nameKey) }}
  div
    .p(:class="$style.statusLine")
      span(:class="[$style.status, loginStatus[item.id].loggedIn ? $style.loggedIn : null]")
        | {{ loginStatus[item.id].loggedIn ? ($t('setting__account_status_logged_in') + (loginStatus[item.id].nickname || '')) : $t('setting__account_status_not_logged_in') }}
    //- 🌟 直播隐私模式下 Cookie 以星号显示且只读（防止把星号存回设置），需修改请先关闭隐私模式
    .p
      //- 🌟 Cookie 防窥模糊：光标不在输入框内时文字高斯模糊遮挡（隐私模式已是星号显示，无需模糊）
      textarea(
        :class="[$style.cookieInput, !privacyOn && appSetting[item.settingKey] ? $style.blurInput : null]"
        :value="privacyOn ? maskText(appSetting[item.settingKey]) : appSetting[item.settingKey]"
        :placeholder="item.placeholderKey ? $t(item.placeholderKey) : item.placeholder"
        :readonly="privacyOn"
        rows="3"
        spellcheck="false"
        @input="handleCookieChange(item, $event.target.value)")
    .p.small(v-if="privacyOn" :class="$style.tipText") {{ $t('setting__account_privacy_readonly_tip') }}
    .p(:class="$style.btnLine")
      base-btn.btn(min :disabled="quickLoginId == item.id" @click="handleQuickLogin(item)") {{ quickLoginId == item.id ? $t('setting__account_quick_login_pending') : $t('setting__account_quick_login') }}
      base-btn.btn(v-if="item.qr" min @click="handleQrLogin(item.id)") {{ $t('setting__account_qr_login') }}
      base-btn.btn(min @click="handleRefreshStatus(item.id)") {{ $t('setting__account_refresh') }}
      base-btn.btn(min @click="handleClear(item)") {{ $t('setting__account_cookie_clear') }}
      base-btn.btn(min @click="handleOpenWebsite(item)") {{ $t('setting__account_open_website') }}
    .p(v-if="item.qr && qrState.show && qrState.source == item.id" :class="$style.qrBox")
      img(v-if="qrState.dataUrl" :class="$style.qrImg" :src="qrState.dataUrl" @click="handleQrLogin(item.id)")
      span(:class="$style.qrTip") {{ qrTipText }}
</template>

<script>
import { ref, reactive, computed, onBeforeUnmount } from '@common/utils/vueTools'
import { debounce } from '@common/utils'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { SOURCE_DOMAIN, isCookieValid, setCookie } from '@renderer/utils/cookieManager'
import accountApi from '@renderer/utils/musicSdk/account'
import { openAccountLoginWindow } from '@renderer/utils/ipc'
import { openUrl } from '@common/utils/electron'
import { useI18n } from '@renderer/plugins/i18n'
import QRCode from 'qrcode'

export default {
  name: 'SettingAccount',
  setup() {
    const t = useI18n()

    // 🌟 五个支持账号登录的平台（wy 支持扫码，全部支持一键登录）
    //    login: 一键登录配置 — url 登录页 / domain 抓取 Cookie 的根域名 / checkNames 登录成功标志字段（* 结尾为前缀匹配）
    //    clickSelector: 打开官网后自动点击的登录入口，自动弹出登录框
    //    reloadCheckNames: 扫码确认后需重定向一次才种最终 Cookie 的平台（QQ），命中基础登录 Cookie 时自动重载页面完成兑换
    const platforms = [
      { id: 'wy', nameKey: 'setting__account_platform_wy', settingKey: 'cookie.wy', qr: true, placeholder: 'MUSIC_U=xxx; __csrf=xxx; ...', login: { url: 'https://music.163.com/#/login', domain: 'music.163.com', checkNames: ['MUSIC_U'] } },
      { id: 'tx', nameKey: 'setting__account_platform_tx', settingKey: 'cookie.tx', qr: false, placeholder: 'uin=xxx; qqmusic_key=xxx; ...', login: { url: 'https://y.qq.com', domain: 'qq.com', checkNames: ['qqmusic_key', 'qm_keyst'], clickSelector: 'a.top_login__link, a.top_login_link, .mod_top_login a', reloadCheckNames: ['p_skey', 'p_uin'] } },
      { id: 'kg', nameKey: 'source_kg', settingKey: 'cookie.kg', qr: false, placeholder: 'token=xxx; userid=xxx; kg_mid=xxx; ...', login: { url: 'https://www.kugou.com', domain: 'kugou.com', checkNames: ['token', 'KuGoo'], clickSelector: '.cmhead1_d5._login' } },
      { id: 'kw', nameKey: 'source_kw', settingKey: 'cookie.kw', qr: false, placeholderKey: 'setting__account_placeholder_kw', login: { url: 'https://www.kuwo.cn', domain: 'kuwo.cn', checkNames: ['userid', 'kw_token'], clickSelector: '.reg_text span' } },
      { id: 'mg', nameKey: 'source_mg', settingKey: 'cookie.mg', qr: false, placeholderKey: 'setting__account_placeholder_mg', login: { url: 'https://music.migu.cn', domain: 'migu.cn', checkNames: ['pacmtoken', 'migu_music_sid', 'USER_ID'], clickSelector: '.right-login .login' } },
    ]

    const loginStatus = reactive({
      wy: { loggedIn: false, nickname: '' },
      tx: { loggedIn: false, nickname: '' },
      kg: { loggedIn: false, nickname: '' },
      kw: { loggedIn: false, nickname: '' },
      mg: { loggedIn: false, nickname: '' },
    })

    // 刷新平台登录状态（cookie 有效时请求昵称）
    // cookieOverride：扫码登录成功后设置项尚未异步落盘时，直接用返回的 Cookie 校验
    const refreshStatus = async(id, cookieOverride) => {
      if (!isCookieValid(id, cookieOverride)) {
        loginStatus[id].loggedIn = false
        loginStatus[id].nickname = ''
        return
      }
      loginStatus[id].loggedIn = true
      try {
        const info = await accountApi[id].getUserInfo(cookieOverride)
        loginStatus[id].nickname = info.nickname
      } catch {
        loginStatus[id].nickname = ''
      }
    }
    for (const p of platforms) void refreshStatus(p.id)

    // 🌟 直播隐私模式：Cookie 显示为等长星号（textarea 无 password 类型，用星号替换显示 + 只读）
    const privacyOn = computed(() => appSetting['blive.privacyMode'])
    const maskText = (value) => '*'.repeat(String(value ?? '').length)

    const saveCookie = debounce((key, id, value) => {
      updateSetting({ [key]: value.trim() })
      void refreshStatus(id)
    }, 400)

    const handleCookieChange = (item, value) => {
      if (privacyOn.value) return // 只读态下不落盘，防止星号覆盖真实 Cookie
      saveCookie(item.settingKey, item.id, value)
    }

    const handleClear = (item) => {
      updateSetting({ [item.settingKey]: '' })
      loginStatus[item.id].loggedIn = false
      loginStatus[item.id].nickname = ''
    }

    const handleOpenWebsite = (item) => {
      void openUrl(`https://${SOURCE_DOMAIN[item.id]}`)
    }

    const handleRefreshStatus = (id) => {
      void refreshStatus(id)
    }

    // ==================== 一键登录（应用内打开平台登录页，自动抓取 Cookie） ====================
    const quickLoginId = ref('')
    const handleQuickLogin = async(item) => {
      if (quickLoginId.value) return
      quickLoginId.value = item.id
      try {
        const result = await openAccountLoginWindow({
          source: item.id,
          url: item.login.url,
          domain: item.login.domain,
          checkNames: item.login.checkNames,
          reloadCheckNames: item.login.reloadCheckNames,
          clickSelector: item.login.clickSelector,
        })
        if (result.cookie && isCookieValid(item.id, result.cookie)) {
          updateSetting({ [item.settingKey]: result.cookie })
          void refreshStatus(item.id, result.cookie)
        } else if (result.success) {
          // 标志字段命中但启发式校验没过（理论上不会发生），仍然保存
          updateSetting({ [item.settingKey]: result.cookie })
          void refreshStatus(item.id, result.cookie)
        }
        // 用户未登录就关闭窗口：静默返回，不覆盖已有 Cookie
      } catch (err) {
        console.log('[account] 一键登录失败:', err)
      } finally {
        quickLoginId.value = ''
      }
    }

    // ==================== 扫码登录（wy） ====================
    const qrState = reactive({
      show: false,
      source: '',
      dataUrl: '',
      status: 'waiting', // waiting | scanned | success | expired
    })
    const qrTipText = computed(() => {
      switch (qrState.status) {
        case 'scanned': return t('setting__account_qr_tip_scanned')
        case 'success': return t('setting__account_qr_tip_success')
        case 'expired': return t('setting__account_qr_tip_expired')
        default: return t('setting__account_qr_tip_waiting')
      }
    })
    let pollTimer = null
    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
      }
    }
    const handleQrLogin = async(id) => {
      stopPoll()
      qrState.show = true
      qrState.source = id
      qrState.status = 'waiting'
      qrState.dataUrl = ''
      try {
        const { key, qrContent } = await accountApi[id].createLoginQr()
        qrState.dataUrl = await QRCode.toDataURL(qrContent, { width: 180, margin: 1 })
        let errorCount = 0
        pollTimer = setInterval(async() => {
          try {
            const result = await accountApi[id].checkLoginQr(key)
            errorCount = 0
            qrState.status = result.status
            if (result.status == 'success') {
              stopPoll()
              setCookie(id, result.cookie)
              // 设置项走异步 IPC 落盘，这里直接用返回的 Cookie 立即刷新界面状态
              void refreshStatus(id, result.cookie)
              setTimeout(() => { qrState.show = false }, 1500)
            } else if (result.status == 'expired') {
              stopPoll()
            }
          } catch (err) {
            console.log('[account] 扫码状态查询失败:', err)
            // 连续多次失败（如登录成功但未取到 Cookie）时给出可见反馈，避免界面无响应
            if (++errorCount >= 3) {
              stopPoll()
              qrState.status = 'expired'
            }
          }
        }, 2000)
      } catch (err) {
        console.log('[account] 创建二维码失败:', err)
        qrState.status = 'expired'
      }
    }
    onBeforeUnmount(stopPoll)

    return {
      appSetting,
      updateSetting,
      platforms,
      loginStatus,
      privacyOn,
      maskText,
      handleCookieChange,
      handleClear,
      handleOpenWebsite,
      handleRefreshStatus,
      quickLoginId,
      handleQuickLogin,
      handleQrLogin,
      qrState,
      qrTipText,
    }
  },
}
</script>

<style lang="less" module>
.tipText {
  font-size: 12px;
  opacity: .6;
  line-height: 1.6;
}

.statusLine {
  display: flex;
  align-items: center;
  gap: 10px;
}

.status {
  font-size: 12px;
  color: var(--color-font-label);

  &.loggedIn {
    color: var(--color-primary);
  }
}

.btnLine {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.cookieInput {
  width: 100%;
  min-height: 60px;
  padding: 6px 8px;
  border-radius: 4px;
  border: 1px solid var(--color-primary-light-200-alpha-700);
  background-color: var(--color-main-background);
  color: var(--color-font);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
  transition: border-color 0.2s ease;

  &:focus {
    border-color: var(--color-primary);
  }

  &::placeholder {
    color: var(--color-font-label);
  }
}

// 🌟 Cookie 防窥模糊：光标不在输入框内时文字以高斯模糊（约0.8em）遮挡，聚焦后恢复清晰
// 只模糊文字（color 透明 + text-shadow 扩散），不影响输入框边框与背景
.blurInput:not(:focus) {
  color: transparent;
  text-shadow: 0 0 0.8em var(--color-font);
}

.qrBox {
  display: flex;
  flex-flow: column nowrap;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 0;
}

.qrImg {
  width: 180px;
  height: 180px;
  border-radius: 4px;
  cursor: pointer;
}

.qrTip {
  font-size: 12px;
  color: var(--color-font-label);
}
</style>
