<template lang="pug">
dt#blive {{ $t('setting__blive') }}
dd
  .gap-top
    base-checkbox(id="setting_blive_enable" :model-value="appSetting['blive.enable']" :label="$t('setting__blive_enable')" @update:model-value="updateSetting({'blive.enable': $event})")
  .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_enable_tip') }}
//- 🌟 关闭"启用点歌模式"时自动隐藏下方所有设置区块
dd(v-if="appSetting['blive.enable']")
  h3#blive_platform {{ $t('setting__blive_platform') }}
  div
    .gap-top(:class="$style.row")
      base-selection(:class="$style.select" :model-value="appSetting['blive.platform']" :list="platformList" item-key="id" item-name="name" @update:model-value="handlePlatformChange")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_platform_tip') }}

//- 🌟 哔哩哔哩直播间配置（切到抖音时隐藏，但保留已填写的值）
dd(v-if="appSetting['blive.enable'] && showBilibili" :aria-label="$t('setting__blive_room_tip')")
  h3#blive_room {{ $t('setting__blive_room_title') }}
  div
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_room_tip') }}
    //- 🌟 直播隐私模式：开启后 房间号/主播UID/Cookie 均以星号显示
    .gap-top
      base-checkbox(id="setting_blive_privacyMode" :model-value="appSetting['blive.privacyMode']" :label="$t('setting__blive_privacy_mode')" @update:model-value="updateSetting({'blive.privacyMode': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_privacy_mode_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_room_id') }}
      base-input(:class="$style.input" :type="privacyInputType" :model-value="appSetting['blive.roomId']" :placeholder="$t('setting__blive_room_id')" @update:model-value="setRoomId")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_anchor_uid') }}
      base-input(:class="$style.input" :type="privacyInputType" :model-value="appSetting['blive.anchorUid']" :placeholder="$t('setting__blive_anchor_uid')" @update:model-value="setAnchorUid")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_cookie') }}
      //- 🌟 Cookie 防窥模糊：光标不在输入框内时文字高斯模糊遮挡（隐私模式已是星号显示，无需模糊）
      base-input(:class="[$style.inputLarge, cookieBlurOn ? $style.blurInput : null]" :type="privacyInputType" :model-value="appSetting['blive.cookie']" :placeholder="$t('setting__blive_cookie_tip')" @update:model-value="setCookie")
      //- 🌟 清除缓存的 Cookie（配置 + 内嵌网页会话一并清除）
      base-btn.btn(min @click="clearCookie") {{ $t('setting__blive_cookie_clear') }}

//- 🌟 抖音直播间配置：与哔哩哔哩完全独立，切换平台时各自保留
dd(v-if="appSetting['blive.enable'] && isDouyinEnabled")
  h3#blive_dy_room {{ $t('blive__room_douyin') }}
  div
    .gap-top.p.small(:class="$style.tipText") {{ $t('blive__dy_room_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('blive__dy_room_id') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.dy.roomId']" :placeholder="$t('blive__dy_room_id')" @update:model-value="setDyRoomId")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_anchor_uid') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.dy.anchorUid']" :placeholder="$t('setting__blive_anchor_uid')" @update:model-value="setDyAnchorUid")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_cookie') }}
      base-input(:class="$style.inputLarge" :model-value="appSetting['blive.dy.cookie']" :placeholder="$t('setting__blive_cookie_tip')" @update:model-value="setDyCookie")
dd(v-if="appSetting['blive.enable']")
  h3#blive_command {{ $t('setting__blive_command_title') }}
  div
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_command_prefix') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.commandPrefix']" :placeholder="$t('setting__blive_command_prefix')" @update:model-value="setCommandPrefix")
    //- 🌟 模糊搜索指令：先取搜索联想词再用联想词搜索点歌（留空禁用）
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_fuzzy_prefix') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.fuzzySearchPrefix']" :placeholder="$t('setting__blive_fuzzy_prefix_tip')" @update:model-value="setFuzzyPrefix")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_fuzzy_tip') }}
    //- 🌟 精确点歌指令：使用相关度排序的旧版搜索逻辑，支持长歌名拼接（留空禁用）
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_exact_prefix') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.exactPrefix']" :placeholder="$t('setting__blive_exact_prefix_tip')" @update:model-value="setExactPrefix")
      span(:class="$style.label") {{ $t('setting__blive_append_suffix') }}
      base-input(:class="$style.inputNum" :model-value="appSetting['blive.appendSuffix']" @update:model-value="setAppendSuffix")
      span(:class="$style.label") {{ $t('setting__blive_append_wait_time') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['blive.appendWaitTime']" @update:model-value="setNumberSetting('blive.appendWaitTime', $event)")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_exact_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_skip_prefix') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.skipPrefix']" :placeholder="$t('setting__blive_skip_prefix')" @update:model-value="setSkipPrefix")
    //- 🌟 撤回：撤回自己最近点的一首歌（支持"撤回 歌名"，指令留空禁用）
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_withdraw_prefix') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.withdrawPrefix']" :placeholder="$t('setting__blive_withdraw_prefix_tip')" @update:model-value="setWithdrawPrefix")
      base-checkbox(id="setting_blive_withdrawResetCd" :model-value="appSetting['blive.withdrawResetCd']" :label="$t('setting__blive_withdraw_reset_cd')" @update:model-value="updateSetting({'blive.withdrawResetCd': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_withdraw_tip') }}
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_skip_groups') }}
      base-checkbox(
        v-for="group in allGroups" :id="`setting_blive_skip_group_${group.id}`" :key="group.id"
        :model-value="skipGroups.includes(group.id)" :label="group.name" @update:model-value="toggleSkipGroup(group.id, $event)")
dd(v-if="appSetting['blive.enable']")
  h3#blive_request_sources {{ $t('setting__blive_song_request_sources') }}
  div
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_song_request_sources_tip') }}
    .gap-top(:class="$style.row")
      base-checkbox(
        v-for="s in songRequestSourceList" :id="`setting_blive_req_src_${s.id}`" :key="s.id"
        :model-value="songRequestSources.includes(s.id)" :label="s.name" @update:model-value="toggleSongRequestSource(s.id, $event)")
//- 🌟 任务4：点歌记录（自 设置-其他 移入直播间设置）
dd(v-if="appSetting['blive.enable']")
  h3#blive_song_request_record {{ $t('setting__other_song_request_record') }}
  div
    .gap-top
      base-checkbox(id="setting_song_request_record" :model-value="appSetting['blive.songRequestRecord']" :label="$t('setting__other_song_request_record_enable')" @update:model-value="updateSetting({'blive.songRequestRecord': $event})")
    .p.gap-top
      | {{ $t('setting__other_song_request_record_label') }}
      span.auto-hidden {{ songRequestRecords.length }}
    .p
      base-btn.btn(min @click="isShowSongRequestRecord = true") {{ $t('setting__other_song_request_record_show_btn') }}
  SongRequestRecordModal(v-model="isShowSongRequestRecord")
dd(v-if="appSetting['blive.enable']")
  h3#blive_not_this {{ $t('setting__blive_not_this') }}
  div
    .gap-top
      base-checkbox(id="setting_blive_notThisEnabled" :model-value="appSetting['blive.notThisEnabled']" :label="$t('setting__is_enable')" @update:model-value="updateSetting({'blive.notThisEnabled': $event})")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_not_this_keyword') }}
      base-input(:class="$style.input" :model-value="appSetting['blive.notThisKeyword']" :placeholder="$t('setting__blive_not_this_keyword')" @update:model-value="setNotThisKeyword")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_not_this_max_slots') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['blive.notThisMaxSlots']" @update:model-value="setNumberSetting('blive.notThisMaxSlots', $event)")
dd(v-if="appSetting['blive.enable']")
  h3#blive_filter {{ $t('setting__blive_filter_title') }}
  div
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_max_song_duration') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['blive.maxSongDuration']" @update:model-value="setNumberSetting('blive.maxSongDuration', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_max_play_duration') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['blive.maxPlayDuration']" @update:model-value="setNumberSetting('blive.maxPlayDuration', $event)")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_danmaku_keywords') }}
      base-input(v-model="danmakuKeywordInput" :class="$style.input" :placeholder="$t('setting__blive_keyword_input_tip')" @submit="addKeyword('blive.danmakuKeywords', danmakuKeywordInput); danmakuKeywordInput = ''")
      base-btn.btn(min @click="addKeyword('blive.danmakuKeywords', danmakuKeywordInput); danmakuKeywordInput = ''") {{ $t('setting__blive_keyword_add') }}
    .gap-top(v-if="danmakuKeywords.length" :class="$style.tagRow")
      span(v-for="kw in danmakuKeywords" :key="kw" :class="$style.tag")
        | {{ kw }}
        button(:class="$style.tagRemoveBtn" :aria-label="$t('setting__blive_remove')" @click="removeKeyword('blive.danmakuKeywords', kw)") ×
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_song_name_keywords') }}
      base-input(v-model="songNameKeywordInput" :class="$style.input" :placeholder="$t('setting__blive_keyword_input_tip')" @submit="addKeyword('blive.songNameKeywords', songNameKeywordInput); songNameKeywordInput = ''")
      base-btn.btn(min @click="addKeyword('blive.songNameKeywords', songNameKeywordInput); songNameKeywordInput = ''") {{ $t('setting__blive_keyword_add') }}
    .gap-top(v-if="songNameKeywords.length" :class="$style.tagRow")
      span(v-for="kw in songNameKeywords" :key="kw" :class="$style.tag")
        | {{ kw }}
        button(:class="$style.tagRemoveBtn" :aria-label="$t('setting__blive_remove')" @click="removeKeyword('blive.songNameKeywords', kw)") ×
//- 🌟 权限与防刷：两个平台各自独立保存，编辑的是当前选中的平台
dd(v-if="appSetting['blive.enable']")
  h3#blive_role {{ $t('setting__blive_role_title') }}
  div
    //- 🌟 双平台模式下需先选择要编辑哪个平台的权限配置
    .gap-top(v-if="appSetting['blive.platform'] == 'dual'" :class="$style.row")
      span(:class="$style.label") {{ $t('blive__platform') }}
      base-selection(:class="$style.select" :model-value="rolePlatform" :list="rolePlatformList" item-key="id" item-name="name" @update:model-value="rolePlatform = $event")
    .gap-top.p.small(v-if="appSetting['blive.platform'] == 'dual'" :class="$style.tipText") {{ $t('setting__blive_platform_dual_scope_tip') }}
    .gap-top(v-for="role in builtinRoles" :key="role.id" :class="$style.row")
      span(:class="$style.roleName") {{ role.name }}
      span {{ $t('setting__blive_role_max') }}
      base-input(:class="$style.inputNum" type="number" :model-value="roleConf(role.id).max" @update:model-value="setRoleConf(role.id, 'max', $event)")
      span {{ $t('setting__blive_role_cd') }}
      base-input(:class="$style.inputNum" type="number" :model-value="roleConf(role.id).cd" @update:model-value="setRoleConf(role.id, 'cd', $event)")
dd(v-if="appSetting['blive.enable']")
  h3#blive_custom_group {{ $t('setting__blive_custom_group_title') }}
  div
    .gap-top(:class="$style.row")
      base-input(v-model="customGroupNameInput" :class="$style.input" :placeholder="$t('setting__blive_custom_group_name')" @submit="addCustomGroup")
      base-btn.btn(min @click="addCustomGroup") {{ $t('setting__blive_custom_group_add') }}
    .gap-top(v-for="group in customGroups" :key="group.id" :class="$style.row")
      span(:class="$style.roleName") {{ group.name }}
      span {{ $t('setting__blive_role_max') }}
      base-input(:class="$style.inputNum" type="number" :model-value="group.max" @update:model-value="updateCustomGroup(group.id, 'max', $event)")
      span {{ $t('setting__blive_role_cd') }}
      base-input(:class="$style.inputNum" type="number" :model-value="group.cd" @update:model-value="updateCustomGroup(group.id, 'cd', $event)")
      base-btn.btn(min @click="removeCustomGroup(group.id)") {{ $t('setting__blive_remove') }}
dd(v-if="appSetting['blive.enable']")
  h3#blive_custom_user {{ $t('setting__blive_custom_user_title') }}
  div
    .gap-top(:class="$style.row")
      base-input(v-model="customUserUidInput" :class="$style.input" :placeholder="$t('setting__blive_custom_user_uid')" @submit="addCustomUser")
      base-selection(:class="$style.select" :model-value="customUserGroupInput" :list="allGroups" item-key="id" item-name="name" @update:model-value="customUserGroupInput = $event")
      base-btn.btn(min @click="addCustomUser") {{ $t('setting__blive_custom_user_add') }}
    .gap-top(v-for="user in customUsers" :key="user.uid" :class="$style.row")
      span(:class="$style.roleName") {{ user.uid }}
      span {{ groupName(user.group) }}
      base-btn.btn(min @click="removeCustomUser(user.uid)") {{ $t('setting__blive_remove') }}
//- 🌟 点歌审批与屏幕提示
dd(v-if="appSetting['blive.enable']")
  h3#blive_approval {{ $t('blive__approval_title') }}
  div
    .gap-top
      base-checkbox(id="setting_blive_requestApproval" :model-value="appSetting['blive.requestApproval']" :label="$t('setting__blive_request_approval')" @update:model-value="updateSetting({'blive.requestApproval': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_request_approval_tip') }}
    .gap-top(v-if="appSetting['blive.requestApproval']" :class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_request_approval_accept_hotkey') }}
      base-input(:class="$style.input" :readonly="true" :model-value="appSetting['blive.requestApprovalAcceptHotkey']" :placeholder="$t('setting__blive_request_approval_hotkey_placeholder')" @focus="startRecordHotkey('accept')" @keydown="recordHotkey($event, 'accept')")
      base-btn.btn(min @click="updateSetting({'blive.requestApprovalAcceptHotkey': ''})") {{ $t('setting__blive_remove') }}
    .gap-top(v-if="appSetting['blive.requestApproval']" :class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_request_approval_reject_hotkey') }}
      base-input(:class="$style.input" :readonly="true" :model-value="appSetting['blive.requestApprovalRejectHotkey']" :placeholder="$t('setting__blive_request_approval_hotkey_placeholder')" @focus="startRecordHotkey('reject')" @keydown="recordHotkey($event, 'reject')")
      base-btn.btn(min @click="updateSetting({'blive.requestApprovalRejectHotkey': ''})") {{ $t('setting__blive_remove') }}
    .gap-top.p.small(v-if="appSetting['blive.requestApproval']" :class="$style.tipText") {{ $t('setting__blive_request_approval_hotkey_tip') }}
    .gap-top
      base-checkbox(id="setting_blive_requestToast" :model-value="appSetting['blive.requestToast']" :label="$t('setting__blive_request_toast')" @update:model-value="updateSetting({'blive.requestToast': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_request_toast_tip') }}

dd(v-if="appSetting['blive.enable']")
  h3#blive_fallback {{ $t('setting__blive_fallback_title') }}
  .gap-top
    base-checkbox(id="setting_blive_fallbackEnable" :model-value="appSetting['blive.fallbackEnable']" :label="$t('setting__blive_fallback_enable')" @update:model-value="updateSetting({'blive.fallbackEnable': $event})")
  .gap-top
    base-checkbox(id="setting_blive_autoStop" :model-value="appSetting['blive.autoStop']" :label="$t('setting__blive_auto_stop')" @update:model-value="updateSetting({'blive.autoStop': $event})")
dd(v-if="appSetting['blive.enable']")
  h3#blive_obs {{ $t('setting__blive_obs_title') }}
  div
    .gap-top
      base-checkbox(id="setting_blive_obsEnable" :model-value="appSetting['blive.obsEnable']" :label="$t('setting__blive_obs_enable')" @update:model-value="updateSetting({'blive.obsEnable': $event})")
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_obs_port') }}
      base-input(:class="$style.inputNum" type="number" :model-value="appSetting['blive.obsPort']" @update:model-value="setObsPort")
    .gap-top(v-if="bliveState.obsRunning" :class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_obs_address') }}
      span.auto-hidden.hover(:aria-label="$t('setting__blive_obs_address_tip')" @click="openUrl(bliveState.obsAddress)") {{ bliveState.obsAddress }}
    //- 🌟 挂件样式：内置多种风格 + 自定义样式 + 样式包导入/导出
    .gap-top(:class="$style.row")
      span(:class="$style.label") {{ $t('setting__blive_obs_theme') }}
      base-selection(:class="$style.themeSelect" :model-value="appSetting['blive.obsTheme']" :list="obsThemeList" item-key="id" item-name="name" @update:model-value="updateSetting({'blive.obsTheme': $event})")
      base-btn.btn(v-if="isCustomTheme" min @click="removeCustomTheme") {{ $t('setting__blive_remove') }}
    .gap-top(:class="$style.row")
      base-input(v-model="customThemeNameInput" :class="$style.input" :placeholder="$t('setting__blive_obs_theme_save_name')" @submit="saveCustomTheme")
      base-btn.btn(min @click="saveCustomTheme") {{ $t('setting__blive_obs_theme_save') }}
      base-btn.btn(min @click="triggerImportStylePack") {{ $t('setting__blive_obs_theme_import') }}
      base-btn.btn(min @click="exportCurrentTheme") {{ $t('setting__blive_obs_theme_export') }}
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__blive_obs_theme_tip') }}
    input(ref="dom_styleFileInput" type="file" accept=".json,.lxbstyle" style="display: none" @change="handleStyleFileChange")
    .gap-top(:class="$style.row")
      base-checkbox(id="setting_blive_obsLyricEnable" :model-value="appSetting['blive.obsLyricEnable']" :label="$t('setting__blive_obs_lyric_enable')" @update:model-value="updateSetting({'blive.obsLyricEnable': $event})")
      base-checkbox(id="setting_blive_obsLyricWordByWord" :disabled="!appSetting['blive.obsLyricEnable']" :model-value="appSetting['blive.obsLyricWordByWord']" :label="$t('setting__blive_obs_lyric_word_by_word')" @update:model-value="updateSetting({'blive.obsLyricWordByWord': $event})")
      base-checkbox(id="setting_blive_obsLyricTranslation" :disabled="!appSetting['blive.obsLyricEnable']" :model-value="appSetting['blive.obsLyricTranslation']" :label="$t('setting__blive_obs_lyric_translation')" @update:model-value="updateSetting({'blive.obsLyricTranslation': $event})")
      base-checkbox(id="setting_blive_obsLyricRoma" :disabled="!appSetting['blive.obsLyricEnable']" :model-value="appSetting['blive.obsLyricRoma']" :label="$t('setting__blive_obs_lyric_roma')" @update:model-value="updateSetting({'blive.obsLyricRoma': $event})")
</template>

<script>
import { ref, computed, watch } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { bliveState, addLog } from '@renderer/store/blive'
import { sendBliveBilibiliApi } from '@renderer/utils/ipc'
import music from '@renderer/utils/musicSdk'
import { openUrl } from '@common/utils/electron'
import { debounce } from '@common/utils'
import { dialog } from '@renderer/plugins/Dialog'
import { BLIVE_OBS_THEMES, STYLE_PACK_TYPE, findObsTheme, parseStylePack } from '@common/bliveObsThemes'
import { songRequestRecords } from '@renderer/store/blive/songRequestRecord'
import SongRequestRecordModal from './SongRequestRecordModal.vue'

const parseJson = (text, defaultValue) => {
  try {
    return JSON.parse(text)
  } catch {
    return defaultValue
  }
}

export default {
  name: 'SettingBlive',
  components: {
    SongRequestRecordModal,
  },
  setup() {
    const t = useI18n()

    const danmakuKeywordInput = ref('')
    const songNameKeywordInput = ref('')
    const customGroupNameInput = ref('')
    const customUserUidInput = ref('')
    const customUserGroupInput = ref('user')
    // 🌟 任务4：点歌记录弹窗（自 设置-其他 移入）
    const isShowSongRequestRecord = ref(false)

    // ==================== 🌟 直播隐私模式 ====================
    const privacyInputType = computed(() => appSetting['blive.privacyMode'] ? 'password' : 'text')
    // 🌟 Cookie 防窥模糊：未开隐私模式且已有 Cookie 内容时生效（隐私模式本就以星号显示）
    const cookieBlurOn = computed(() => !appSetting['blive.privacyMode'] && !!appSetting['blive.cookie'])
    // 首次填写直播间信息时提示一次是否开启隐私模式（附加粗的信息泄露危害警示）
    const maybePromptPrivacy = (value) => {
      if (!value || appSetting['blive.privacyPrompted']) return
      updateSetting({ 'blive.privacyPrompted': true })
      void dialog.confirm({
        message: `${t('setting__blive_privacy_prompt')}\n\n<strong>${t('setting__blive_privacy_prompt_danger')}</strong>`,
        html: true,
        cancelButtonText: t('setting__blive_privacy_prompt_no'),
        confirmButtonText: t('setting__blive_privacy_prompt_yes'),
      }).then(confirmed => {
        if (confirmed) updateSetting({ 'blive.privacyMode': true })
      })
    }

    // ==================== 文本设置（防抖保存） ====================
    const setRoomId = debounce(value => {
      updateSetting({ 'blive.roomId': value.trim() })
      maybePromptPrivacy(value.trim())
    }, 500)
    const setAnchorUid = debounce(value => {
      updateSetting({ 'blive.anchorUid': value.trim() })
      maybePromptPrivacy(value.trim())
    }, 500)
    const setCookie = debounce(value => {
      updateSetting({ 'blive.cookie': value.trim() })
      maybePromptPrivacy(value.trim())
    }, 500)
    // 🌟 清除缓存的 Cookie：同时清空配置项与内嵌哔哩哔哩网页会话的 Cookie（防止被自动同步回填）
    const clearCookie = async() => {
      const confirmed = await dialog.confirm({
        message: t('setting__blive_cookie_clear_confirm'),
        cancelButtonText: t('btn_cancel'),
        confirmButtonText: t('btn_confirm'),
      })
      if (!confirmed) return
      updateSetting({ 'blive.cookie': '' })
      await sendBliveBilibiliApi({ action: 'clear_cookies' }).catch(() => {})
      bliveState.loginInfo.isLogin = false
      bliveState.loginInfo.uname = ''
      bliveState.loginInfo.mid = ''
      addLog(t('setting__blive_cookie_cleared'))
    }
    // 🌟 撤回指令（允许留空 = 禁用撤回功能）
    const setWithdrawPrefix = debounce(value => {
      updateSetting({ 'blive.withdrawPrefix': value.trim() })
    }, 500)
    const setCommandPrefix = debounce(value => {
      updateSetting({ 'blive.commandPrefix': value.trim() || '点歌' })
    }, 500)
    // 🌟 模糊搜索指令（允许留空 = 禁用模糊搜索）
    const setFuzzyPrefix = debounce(value => {
      updateSetting({ 'blive.fuzzySearchPrefix': value.trim() })
    }, 500)
    // 🌟 精确点歌指令（允许留空 = 禁用精确点歌）
    const setExactPrefix = debounce(value => {
      updateSetting({ 'blive.exactPrefix': value.trim() })
    }, 500)
    // 🌟 长歌名拼接指令后缀（留空恢复默认 @）
    const setAppendSuffix = debounce(value => {
      updateSetting({ 'blive.appendSuffix': value.trim() || '@' })
    }, 500)
    const setSkipPrefix = debounce(value => {
      updateSetting({ 'blive.skipPrefix': value.trim() })
    }, 500)
    const setNotThisKeyword = debounce(value => {
      updateSetting({ 'blive.notThisKeyword': value.trim() || '不是这首' })
    }, 500)
    const setObsPort = debounce(value => {
      const port = parseInt(value)
      if (isNaN(port) || port < 1 || port > 65535) return
      updateSetting({ 'blive.obsPort': String(port) })
    }, 500)
    const setNumberSetting = debounce((key, value) => {
      const num = parseInt(value)
      if (isNaN(num) || num < 0) return
      updateSetting({ [key]: num })
    }, 500)

    // ==================== 🌟 平台 ====================
    const platformList = computed(() => [
      { id: 'bilibili', name: t('setting__blive_platform_bilibili') },
      { id: 'douyin', name: t('setting__blive_platform_douyin') },
      { id: 'dual', name: t('setting__blive_platform_dual') },
    ])
    const isDouyinEnabled = computed(() => appSetting['blive.platform'] == 'douyin' || appSetting['blive.platform'] == 'dual')
    const showBilibili = computed(() => appSetting['blive.platform'] != 'douyin')
    // 权限/防刷配置编辑的是哪个平台：双平台下可切换（默认哔哩哔哩）
    const rolePlatform = ref('bilibili')
    watch(() => appSetting['blive.platform'], (mode) => {
      if (mode == 'douyin') rolePlatform.value = 'douyin'
      else if (mode == 'bilibili') rolePlatform.value = 'bilibili'
    })
    const rolePlatformList = computed(() => [
      { id: 'bilibili', name: t('setting__blive_platform_bilibili') },
      { id: 'douyin', name: t('setting__blive_platform_douyin') },
    ])

    // 🌟 切换到含抖音的模式时提示这是实验性功能（只提示一次）
    const handlePlatformChange = (mode) => {
      if (mode != 'bilibili' && !appSetting['blive.experimentalPrompted']) {
        void dialog.confirm(t('setting__blive_platform_experimental')).then(confirmed => {
          updateSetting({ 'blive.experimentalPrompted': true })
          if (!confirmed) return
          updateSetting({ 'blive.platform': mode })
        })
        return
      }
      updateSetting({ 'blive.platform': mode })
    }

    // 🌟 审批快捷键录制：聚焦输入框后按下组合键即可录入
    const startRecordHotkey = () => {
      window.lx.isEditingHotKey = true
    }
    // 与 SongRequestOverlay 的按键归一化保持一致
    const normalizeHotkey = (event) => {
      const parts = []
      if (event.ctrlKey || event.metaKey) parts.push('mod')
      if (event.altKey) parts.push('alt')
      if (event.shiftKey) parts.push('shift')
      let key = String(event.key).toLowerCase()
      if (key == ' ' || key == 'spacebar') key = 'space'
      // 只按下修饰键时不算一次完整录入
      if (['control', 'shift', 'alt', 'meta', 'os'].includes(key)) return ''
      parts.push(key)
      return parts.join('+')
    }
    const recordHotkey = (event, which) => {
      event.preventDefault()
      const combo = normalizeHotkey(event)
      if (!combo) return
      updateSetting({
        [which == 'accept' ? 'blive.requestApprovalAcceptHotkey' : 'blive.requestApprovalRejectHotkey']: combo,
      })
      window.lx.isEditingHotKey = false
    }

    // ==================== 🌟 抖音独立配置 ====================
    const setDyRoomId = debounce(value => {
      updateSetting({ 'blive.dy.roomId': String(value).trim() })
    }, 500)
    const setDyAnchorUid = debounce(value => {
      updateSetting({ 'blive.dy.anchorUid': String(value).trim() })
    }, 500)
    const setDyCookie = debounce(value => {
      updateSetting({ 'blive.dy.cookie': String(value).trim() })
    }, 500)

    // ==================== 用户组 ====================
    // 🌟 两个平台的限额各自保存：哔哩哔哩用既有的扁平键，抖音整体存在 blive.dy.roles
    const builtinRoles = computed(() => [
      { id: 'admin', name: t('setting__blive_role_admin') },
      { id: 'guard', name: t('setting__blive_role_guard') },
      { id: 'user', name: t('setting__blive_role_user') },
    ])
    const DY_ROLE_DEFAULTS = {
      admin: { max: 10, cd: 0 },
      guard: { max: 5, cd: 30 },
      user: { max: 2, cd: 120 },
    }
    const dyRoles = computed(() => {
      const saved = parseJson(appSetting['blive.dy.roles'], {})
      return Object.fromEntries(Object.keys(DY_ROLE_DEFAULTS).map(id => [id, { ...DY_ROLE_DEFAULTS[id], ...(saved[id] ?? {}) }]))
    })
    const roleConf = (id) => {
      if (rolePlatform.value == 'douyin') return dyRoles.value[id]
      const map = {
        admin: { max: appSetting['blive.roleAdminMax'], cd: appSetting['blive.roleAdminCd'] },
        guard: { max: appSetting['blive.roleGuardMax'], cd: appSetting['blive.roleGuardCd'] },
        user: { max: appSetting['blive.roleUserMax'], cd: appSetting['blive.roleUserCd'] },
      }
      return map[id]
    }
    const setRoleConf = debounce((id, key, value) => {
      const num = parseInt(value)
      if (isNaN(num) || num < 0) return
      if (rolePlatform.value == 'douyin') {
        const roles = { ...dyRoles.value }
        roles[id] = { ...roles[id], [key]: num }
        updateSetting({ 'blive.dy.roles': JSON.stringify(roles) })
        return
      }
      const cap = id.charAt(0).toUpperCase() + id.slice(1)
      updateSetting({ [`blive.role${cap}${key == 'max' ? 'Max' : 'Cd'}`]: num })
    }, 500)

    // 🌟 用户组 / 防刷配置按当前编辑的平台读写（抖音为 blive.dy.*，哔哩哔哩为既有扁平键）
    const scopedKey = (key) => rolePlatform.value == 'douyin' ? `blive.dy.${key}` : `blive.${key}`

    // 自定义用户组存储结构：{ [id]: { name, max, cd } }
    const customGroupsMap = computed(() => parseJson(appSetting[scopedKey('customGroups')], {}))
    const customGroups = computed(() => Object.entries(customGroupsMap.value).map(([id, g]) => ({ id, name: g.name || id, max: g.max, cd: g.cd })))
    const allGroups = computed(() => [
      ...builtinRoles.value.map(r => ({ id: r.id, name: r.name })),
      ...customGroups.value.map(g => ({ id: g.id, name: g.name })),
    ])
    const groupName = (id) => allGroups.value.find(g => g.id == id)?.name ?? id

    const saveCustomGroups = (groups) => {
      updateSetting({ [scopedKey('customGroups')]: JSON.stringify(groups) })
    }
    const addCustomGroup = () => {
      const name = customGroupNameInput.value.trim()
      if (!name) return
      if (allGroups.value.some(g => g.name == name)) {
        void dialog(t('setting__blive_custom_group_exist'))
        return
      }
      const groups = { ...customGroupsMap.value }
      groups[`g_${Date.now().toString(36)}`] = { name, max: 5, cd: 60 }
      saveCustomGroups(groups)
      customGroupNameInput.value = ''
    }
    const updateCustomGroup = debounce((id, key, value) => {
      const num = parseInt(value)
      if (isNaN(num) || num < 0) return
      const groups = { ...customGroupsMap.value }
      if (!groups[id]) return
      groups[id] = { ...groups[id], [key]: num }
      saveCustomGroups(groups)
    }, 500)
    const removeCustomGroup = (id) => {
      const groups = Object.fromEntries(Object.entries(customGroupsMap.value).filter(([gid]) => gid != id))
      // 清理引用：从切歌白名单移除；绑定到该组的用户回退为路人
      const skipGroups = parseJson(appSetting[scopedKey('skipGroups')], ['admin']).filter(g => g != id)
      const users = parseJson(appSetting[scopedKey('customUsers')], []).map(u => u.group == id ? { ...u, group: 'user' } : u)
      updateSetting({
        [scopedKey('customGroups')]: JSON.stringify(groups),
        [scopedKey('skipGroups')]: JSON.stringify(skipGroups),
        [scopedKey('customUsers')]: JSON.stringify(users),
      })
    }

    // ==================== 切歌权限组 ====================
    const skipGroups = computed(() => parseJson(appSetting[scopedKey('skipGroups')], ['admin']))
    const toggleSkipGroup = (id, enabled) => {
      const groups = skipGroups.value.filter(g => g != id)
      if (enabled) groups.push(id)
      updateSetting({ [scopedKey('skipGroups')]: JSON.stringify(groups) })
    }

    // ==================== 用户绑定 ====================
    const customUsers = computed(() => parseJson(appSetting[scopedKey('customUsers')], []))
    const addCustomUser = () => {
      const uid = customUserUidInput.value.trim()
      if (!uid) return
      if (!/^\d+$/.test(uid)) {
        void dialog(t('setting__blive_custom_user_uid_error'))
        return
      }
      const users = customUsers.value.filter(u => String(u.uid) != uid)
      users.push({ uid, group: customUserGroupInput.value })
      updateSetting({ [scopedKey('customUsers')]: JSON.stringify(users) })
      customUserUidInput.value = ''
    }
    const removeCustomUser = (uid) => {
      const users = customUsers.value.filter(u => String(u.uid) != String(uid))
      updateSetting({ [scopedKey('customUsers')]: JSON.stringify(users) })
    }

    // ==================== 点歌来源 ====================
    // LX 模式列出内置源，MF 模式列出已导入的插件（id 前缀 mf__），双框架两者都列出；不勾选任何项 = 使用全部
    const songRequestSources = computed(() => parseJson(appSetting['blive.songRequestSources'], []))
    const songRequestSourceList = computed(() => {
      // 🌟 任务2：不支持搜索的插件无法用于点歌，不在此显示（旧数据缺 supports 时视为支持）
      const mfList = bliveState.mfPlugins.filter(p => !p.supports || p.supports.search).map(p => ({ id: `mf__${p.platform}`, name: p.platform }))
      if (appSetting['blive.mode'] == 'mf') return mfList
      // 🌟 仅列出支持搜索的源（排除 all 以及虾米等已无搜索接口的源，与实际点歌搜索逻辑一致）
      const lxList = music.sources.filter(s => s.id != 'all' && music[s.id]?.musicSearch?.search).map(s => ({ id: s.id, name: appSetting['common.sourceNameType'] == 'alias' ? t(`source_alias_${s.id}`) : t(`source_${s.id}`) }))
      if (appSetting['blive.mode'] == 'dual') return [...mfList, ...lxList]
      return lxList
    })
    const toggleSongRequestSource = (id, enabled) => {
      const sources = songRequestSources.value.filter(s => s != id)
      if (enabled) sources.push(id)
      updateSetting({ 'blive.songRequestSources': JSON.stringify(sources) })
    }

    // ==================== 🌟 OBS 挂件样式 ====================
    const customThemeNameInput = ref('')
    const dom_styleFileInput = ref(null)
    const customObsThemes = computed(() => parseJson(appSetting['blive.obsCustomThemes'], []))
    const obsThemeList = computed(() => [
      ...BLIVE_OBS_THEMES.map(th => ({ id: th.id, name: th.name })),
      ...customObsThemes.value.map(th => ({ id: th.id, name: `${th.name}${t('setting__blive_obs_theme_custom_suffix')}` })),
    ])
    const isCustomTheme = computed(() => customObsThemes.value.some(th => th.id == appSetting['blive.obsTheme']))
    const saveCustomThemes = (themes) => {
      updateSetting({ 'blive.obsCustomThemes': JSON.stringify(themes) })
    }
    // 以当前选中样式为底稿保存一份自定义样式（可导出样式包后手工编辑再导入）
    const saveCustomTheme = () => {
      const name = customThemeNameInput.value.trim()
      if (!name) return
      const cur = findObsTheme(appSetting['blive.obsTheme'], customObsThemes.value)
      const id = `c_${Date.now().toString(36)}`
      saveCustomThemes([...customObsThemes.value, { id, name, vars: { ...cur.vars }, css: cur.css }])
      updateSetting({ 'blive.obsTheme': id })
      customThemeNameInput.value = ''
    }
    const removeCustomTheme = () => {
      const id = appSetting['blive.obsTheme']
      saveCustomThemes(customObsThemes.value.filter(th => th.id != id))
      updateSetting({ 'blive.obsTheme': 'modern' })
    }
    const triggerImportStylePack = () => {
      dom_styleFileInput.value?.click()
    }
    // 🌟 导入样式包（JSON：{type:'lxb-obs-style-pack',version:1,styles:[{id,name,vars,css}]}），同 id 覆盖
    const handleStyleFileChange = (event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const styles = parseStylePack(JSON.parse(String(reader.result)))
          const ids = new Set(styles.map(s => s.id))
          saveCustomThemes([...customObsThemes.value.filter(th => !ids.has(th.id)), ...styles])
          void dialog(t('setting__blive_obs_theme_import_success', { num: styles.length }))
        } catch {
          void dialog(t('setting__blive_obs_theme_import_fail'))
        }
      }
      reader.readAsText(file)
    }
    // 🌟 导出当前样式为样式包文件
    const exportCurrentTheme = () => {
      const cur = findObsTheme(appSetting['blive.obsTheme'], customObsThemes.value)
      const pack = { type: STYLE_PACK_TYPE, version: 1, styles: [{ id: cur.id, name: cur.name, vars: cur.vars, css: cur.css ?? '' }] }
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `lxb-style-${cur.id}.lxbstyle.json`
      a.click()
      setTimeout(() => { URL.revokeObjectURL(a.href) }, 10000)
    }

    // ==================== 关键词过滤 ====================
    const danmakuKeywords = computed(() => parseJson(appSetting['blive.danmakuKeywords'], []))
    const songNameKeywords = computed(() => parseJson(appSetting['blive.songNameKeywords'], []))
    const addKeyword = (key, value) => {
      const kw = String(value).trim()
      if (!kw) return
      const keywords = parseJson(appSetting[key], [])
      if (keywords.includes(kw)) return
      keywords.push(kw)
      updateSetting({ [key]: JSON.stringify(keywords) })
    }
    const removeKeyword = (key, kw) => {
      const keywords = parseJson(appSetting[key], []).filter(k => k != kw)
      updateSetting({ [key]: JSON.stringify(keywords) })
    }

    return {
      appSetting,
      updateSetting,
      bliveState,
      openUrl,
      platformList,
      isDouyinEnabled,
      showBilibili,
      rolePlatformList,
      rolePlatform,
      handlePlatformChange,
      roleConf,
      setRoleConf,
      setDyRoomId,
      setDyAnchorUid,
      setDyCookie,
      startRecordHotkey,
      recordHotkey,
      danmakuKeywordInput,
      songNameKeywordInput,
      customGroupNameInput,
      customUserUidInput,
      customUserGroupInput,
      setRoomId,
      setAnchorUid,
      setCookie,
      clearCookie,
      setCommandPrefix,
      setFuzzyPrefix,
      setExactPrefix,
      setAppendSuffix,
      setSkipPrefix,
      setWithdrawPrefix,
      privacyInputType,
      cookieBlurOn,
      customThemeNameInput,
      dom_styleFileInput,
      obsThemeList,
      isCustomTheme,
      saveCustomTheme,
      removeCustomTheme,
      triggerImportStylePack,
      handleStyleFileChange,
      exportCurrentTheme,
      setNotThisKeyword,
      setObsPort,
      setNumberSetting,
      builtinRoles,
      customGroups,
      allGroups,
      groupName,
      addCustomGroup,
      updateCustomGroup,
      removeCustomGroup,
      skipGroups,
      toggleSkipGroup,
      customUsers,
      addCustomUser,
      removeCustomUser,
      danmakuKeywords,
      songNameKeywords,
      addKeyword,
      removeKeyword,
      songRequestSources,
      songRequestSourceList,
      toggleSongRequestSource,
      songRequestRecords,
      isShowSongRequestRecord,
    }
  },
}
</script>

<style lang="less" module>
// 🌟 label 与输入框/按钮统一走 flex 行布局，避免依赖 gap-left 相邻选择器造成的重叠
.row {
  display: flex;
  flex-flow: row wrap;
  align-items: center;
  gap: 8px;
}
.label {
  flex: none;
}
.input {
  width: 180px;
}
.inputLarge {
  width: 320px;
}
// 🌟 Cookie 防窥模糊：光标不在输入框内时文字以高斯模糊（约0.8em）遮挡，聚焦后恢复清晰
// 只模糊文字（color 透明 + text-shadow 扩散），不影响输入框边框与背景
.blurInput:not(:focus) {
  color: transparent;
  text-shadow: 0 0 0.8em var(--color-button-font);
}
.inputNum {
  width: 70px;
}
.select {
  width: 120px;
}
.themeSelect {
  width: 200px;
}
.roleName {
  display: inline-block;
  min-width: 70px;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tipText {
  font-size: 12px;
  opacity: .6;
}
.tagRow {
  display: flex;
  flex-flow: row wrap;
  align-items: center;
  gap: 6px;
}
.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  background-color: var(--color-primary-background);
}
.tagRemoveBtn {
  border: none;
  background: none;
  color: var(--color-font);
  cursor: pointer;
  padding: 0 2px;
  font-size: 13px;
  line-height: 1;
  opacity: .6;
  &:hover {
    opacity: 1;
  }
}
</style>
