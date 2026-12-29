<template lang="pug">
dt#basic {{ $t('setting__basic') }}
dd
  div
    .gap-top
      base-checkbox(id="setting_show_animate" :model-value="appSetting['common.isShowAnimation']" :label="$t('setting__basic_show_animation')" @update:model-value="updateSetting({'common.isShowAnimation': $event})")
    .gap-top
      base-checkbox(id="setting_animate" :disabled="!appSetting['common.isShowAnimation']" :model-value="appSetting['common.randomAnimate']" :label="$t('setting__basic_animation')" @update:model-value="updateSetting({'common.randomAnimate': $event})")
    .gap-top
      base-checkbox(id="setting_start_in_fullscreen" :model-value="appSetting['common.startInFullscreen']" :label="$t('setting__basic_start_in_fullscreen')" @update:model-value="updateSetting({'common.startInFullscreen': $event})")
    .gap-top
      base-checkbox(id="setting_to_tray" :model-value="appSetting['tray.enable']" :label="$t('setting__basic_to_tray')" @update:model-value="updateSetting({'tray.enable': $event})")
    .p.gap-top
      base-btn.btn(min @click="isShowPlayTimeoutModal = true") {{ $t('setting__play_timeout')}} {{ timeLabel ? ` (${timeLabel})` : '' }}

dd
  h3#basic_theme {{ $t('setting__basic_theme') }}
  div
    ul(:class="$style.theme")
      li(v-for="theme in themeList" :key="theme.id" :aria-label="theme.name" :style="theme.styles" :class="[$style.themeItem, {[$style.active]: themeId == theme.id}]" @click="toggleTheme(theme)" @contextmenu="handleEditTheme(theme)")
        div(:class="$style.bg")
        span(:class="$style.label") {{ theme.name }}
      li(v-if="showAllTheme || themeId == 'auto'" :aria-label="$t('theme_auto_tip')" :style="autoTheme" :class="[$style.themeItem, $style.auto, {[$style.active]: themeId == 'auto'}]" @click="handleSetThemeAuto" @contextmenu="isShowThemeSelectorModal = true")
        div(:class="$style.bg")
          div(:class="$style.bgContent")
            div(:class="$style.light")
            div(:class="$style.dark")
        span(:class="$style.label") {{ $t('theme_auto') }}
      li(v-if="showAllTheme" :aria-label="$t('theme_add')" :class="[$style.themeItem, $style.add]" @click="handleEditTheme()")
        div(:class="$style.bg")
          div(:class="$style.bgContent")
            svg-icon(:class="$style.icon" name="plus")
        span(:class="$style.label") {{ $t('theme_add') }}
      li(v-if="!showAllTheme" :aria-label="$t('theme_more_btn_show')" :class="[$style.themeItem, $style.moreThme]" @click="showAllTheme = true")
        span(:class="$style.label") {{ $t('theme_more_btn_show') }}
        svg-icon(name="angle-right-solid" :class="$style.activeIcon")

dd
  h3#basic_source {{ $t('setting__basic_source') }}
  div(:inert="isShowTester ? '' : null")
    .gap-top(:class="$style.sourceModes")
      base-checkbox(id="setting_source_play_mode_race" name="setting_source_play_mode" need :disabled="advanced" :inert="advanced ? '' : null" :model-value="appSetting['common.sourcePlayMode']" value="race" :label="$t('setting__basic_source_play_mode_race')" @update:model-value="updateSetting({'common.sourcePlayMode': $event})")
      base-checkbox(id="setting_source_play_mode_quality" name="setting_source_play_mode" need :disabled="advanced" :inert="advanced ? '' : null" :model-value="appSetting['common.sourcePlayMode']" value="quality" :label="$t('setting__basic_source_play_mode_quality')" @update:model-value="updateSetting({'common.sourcePlayMode': $event})")
      base-checkbox(id="setting_source_tester" :key="confirming" :disabled="confirming" :model-value="advanced" :label="$t('tester__advanced')" @update:model-value="toggleAdvanced")
    .gap-top.p.small(:class="$style.tipText") {{ $t(advanced ? 'tester__advanced_tip' : 'setting__basic_source_multi_tip') }}
    .gap-top(v-if="advanced")
      h4.gap-top {{ $t('setting__basic_source_lx_plugins') }}
      .gap-top.p
        base-btn.btn(min @click="isShowTester = true") {{ $t('tester__title') }}
    .gap-top(v-else-if="lxPlugins.length")
      h4.gap-top {{ $t('setting__basic_source_lx_plugins') }}
      //- 竖向排列：每个源独占一行
      .gap-top(v-for="api in lxPlugins" :key="api.id")
        base-checkbox.gap-left(
          :id="`setting_api_source_${api.id}`"
          :model-value="api.enabled" :label="api.label"
          @update:model-value="toggleLxPlugin(api.id, $event)")
    .gap-top(v-if="mfPluginList.length")
      h4.gap-top {{ $t('setting__basic_source_mf_plugins') }}
      //- 竖向排列：每个源独占一行
      .gap-top(v-for="plugin in mfPluginList" :key="plugin.id")
        base-checkbox.gap-left(
          :id="`setting_mf_source_${plugin.id}`"
          :model-value="plugin.enabled" :label="plugin.label"
          @update:model-value="toggleMfPlugin(plugin.id, $event)")
    .gap-top.p
      base-btn.btn(v-if="!advanced" min @click="isShowUserApiModal = true") {{ $t('setting__basic_source_user_api_btn') }}
      base-btn.btn.gap-left(min @click="isShowMfPluginModal = true") {{ $t('setting__basic_source_mf_manage_btn') }}

dd
  h3#basic_music_framework {{ $t('setting__basic_music_framework') }}
  div
    .gap-top
      base-checkbox(id="setting_music_framework_lx" name="setting_music_framework" need :model-value="appSetting['blive.mode']" value="lx" :label="$t('setting__basic_music_framework_lx')" @update:model-value="updateSetting({'blive.mode': $event})")
      base-checkbox.gap-left(id="setting_music_framework_mf" name="setting_music_framework" need :model-value="appSetting['blive.mode']" value="mf" :label="$t('setting__basic_music_framework_mf')" @update:model-value="updateSetting({'blive.mode': $event})")
      base-checkbox.gap-left(id="setting_music_framework_dual" name="setting_music_framework" need :model-value="appSetting['blive.mode']" value="dual" :label="$t('setting__basic_music_framework_dual')" @update:model-value="updateSetting({'blive.mode': $event})")
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__basic_music_framework_tip') }}

dd
  h3#basic_window_size {{ $t('setting__basic_window_size') }}
  div
    base-checkbox.gap-left(
      v-for="item in windowSizeList" :id="`setting_window_size_${item.id}`" :key="item.id"
      name="setting_window_size" need :model-value="appSetting['common.windowSizeId']" :disabled="isFullscreen" :value="item.id" :label="$t('setting__basic_window_size_' + item.name)"
      @update:model-value="updateSetting({'common.windowSizeId': $event})")

dd
  h3#basic_font_size {{ $t('setting__basic_font_size') }}
  div
    //- base-selection.gap-teft(:list="fontSizeList" :model-value="appSetting['common.fontSize']" @update:model-value="updateSetting({'common.fontSize': $event})")
    base-checkbox.gap-left(
      v-for="item in fontSizeList" :id="`setting_basic_font_size_${item.id}`" :key="item.id"
      name="setting_basic_font_size" need :model-value="appSetting['common.fontSize']" :value="item.id"
      :label="item.label" :disabled="isFullscreen" @update:model-value="updateSetting({'common.fontSize': $event})")

dd
  h3#basic_font {{ $t('setting__basic_font') }}
  div(style="--selection-width: 12rem;")
    base-selection.gap-left(:list="fontList" :model-value="fonts[0]" item-key="id" item-name="label" @update:model-value="updateFonts($event, fonts[1])")
    base-selection.gap-left(v-if="fonts[0]" :list="fontList" :model-value="fonts[1]" item-key="id" item-name="label" @update:model-value="updateFonts(fonts[0], $event)")
    //- base-selection.gap-teft(:list="fontList" :model-value="appSetting['common.font']" item-key="id" item-name="label" @update:model-value="updateSetting({'common.font': $event})")

dd
  h3#basic_lang {{ $t('setting__basic_lang') }}
  div
    base-checkbox.gap-left(
      v-for="item in langList" :id="`setting_lang_${item.locale}`" :key="item.locale" name="setting_lang"
      need :model-value="appSetting['common.langId']" :value="item.locale" :label="item.name" @update:model-value="updateSetting({'common.langId': $event})")

dd
  h3#basic_sourcename {{ $t('setting__basic_sourcename') }}
  div
    base-checkbox.gap-left(
      v-for="item in sourceNameTypes" :id="`setting_abasic_sourcename_${item.id}`" :key="item.id"
      name="setting_basic_sourcename" need :model-value="appSetting['common.sourceNameType']" :value="item.id" :label="item.label" @update:model-value="updateSetting({'common.sourceNameType': $event})")
dd
  h3#basic_control_btn_position {{ $t('setting__basic_control_btn_position') }}
  div
    base-checkbox.gap-left(
      v-for="item in controlBtnPositionList" :id="`setting_basic_control_btn_position_${item.id}`" :key="item.id"
      name="setting_basic_control_btn_position" need :model-value="appSetting['common.controlBtnPosition']" :value="item.id" :label="item.name" @update:model-value="updateSetting({'common.controlBtnPosition': $event})")
dd
  h3#basic_playbar_progress_style {{ $t('setting__basic_playbar_progress_style') }}
  div
    base-checkbox.gap-left(
      id="setting_basic_playbar_progress_style_mini" name="setting_basic_playbar_progress_style"
      need :model-value="appSetting['common.playBarProgressStyle']" value="mini" :label="$t('setting__basic_playbar_progress_style_mini')" @update:model-value="updateSetting({'common.playBarProgressStyle': $event})")
    base-checkbox.gap-left(
      id="setting_basic_playbar_progress_style_middle" name="setting_basic_playbar_progress_style"
      need :model-value="appSetting['common.playBarProgressStyle']" value="middle" :label="$t('setting__basic_playbar_progress_style_middle')" @update:model-value="updateSetting({'common.playBarProgressStyle': $event})")
    base-checkbox.gap-left(
      id="setting_basic_playbar_progress_style_full" name="setting_basic_playbar_progress_style"
      need :model-value="appSetting['common.playBarProgressStyle']" value="full" :label="$t('setting__basic_playbar_progress_style_full')" @update:model-value="updateSetting({'common.playBarProgressStyle': $event})")

dd
  h3#basic_logo_text {{ $t('setting__basic_logo_text') }}
  div
    .gap-top.p.small(:class="$style.tipText") {{ $t('setting__basic_logo_text_tip') }}
    .gap-top
      base-input(:class="$style.logoInput" :model-value="appSetting['common.logoText']" :placeholder="$t('setting__basic_logo_text_placeholder')" @update:model-value="setLogoText")
dd
  h3#basic_min_to_tray_btn {{ $t('setting__basic_min_to_tray_btn') }}
  div
    .gap-top
      base-checkbox(id="setting_show_min_to_tray_btn" :model-value="appSetting['common.showMinToTrayBtn']" :label="$t('setting__basic_min_to_tray_btn_enable')" @update:model-value="updateSetting({'common.showMinToTrayBtn': $event})")

ThemeSelectorModal(v-model="isShowThemeSelectorModal")
ThemeEditModal(v-model="isShowThemeEditModal" :theme-id="editThemeId" @submit="handleRefreshTheme")
play-timeout-modal(v-model="isShowPlayTimeoutModal")
LxTesterModal(v-if="advanced" v-model="isShowTester")
user-api-modal(v-else v-model="isShowUserApiModal")
mf-plugin-modal(v-model="isShowMfPluginModal")
</template>

<script>
import { computed, ref, watch, reactive, shallowReactive } from '@common/utils/vueTools'
import { windowSizeList, userApi, isFullscreen, themeId } from '@renderer/store'
import { langList, useI18n } from '@root/lang'
import { getSystemFonts } from '@renderer/utils/ipc'
import { useTimeout } from '@renderer/core/player/timeoutStop'
import { dialog } from '@renderer/plugins/Dialog'
import { debounce } from '@common/utils'

import ThemeSelectorModal from './ThemeSelectorModal.vue'
import ThemeEditModal from './ThemeEditModal/index.vue'
import PlayTimeoutModal from './PlayTimeoutModal.vue'
import UserApiModal from './UserApiModal.vue'
import LxTesterModal from './LxTesterModal.vue'
import { confirmTester } from './lxTesterUi'
import MfPluginModal from './MfPluginModal.vue'
import { appSetting, updateSetting } from '@renderer/store/setting'
import { getThemes, applyTheme, findTheme, buildBgUrl } from '@renderer/store/utils'
import { setMfPluginEnabled, bliveState } from '@renderer/store/blive'

export default {
  name: 'SettingBasic',
  components: {
    ThemeSelectorModal,
    ThemeEditModal,
    PlayTimeoutModal,
    UserApiModal,
    LxTesterModal,
    MfPluginModal,
  },
  setup() {
    const t = useI18n()

    const showAllTheme = ref(false)
    const defaultThemesRaw = shallowReactive([])
    const defaultThemes = computed(() => {
      return defaultThemesRaw.map(theme => ({ ...theme, isDefault: true, name: t('theme_' + theme.id) }))
    })
    const userThemes = shallowReactive([])
    const allThemes = computed(() => {
      return [...defaultThemes.value, ...userThemes]
    })
    const themeList = computed(() => {
      if (!allThemes.value.length) return []
      return showAllTheme.value
        ? allThemes.value
        : themeId.value == 'auto'
          ? []
          : [allThemes.value.find(t => t.id == themeId.value) ?? allThemes.value[0]]
    })
    const autoTheme = reactive({})
    const updateAutoTheme = (info) => {
      let light = findTheme(info, appSetting['theme.lightId'])
      light ??= info.themes.find(theme => theme.id == 'green')
      let dark = findTheme(info, appSetting['theme.darkId'])
      dark ??= info.themes.find(theme => theme.id == 'black')
      autoTheme['--color-primary-theme-light'] = light.config.themeColors['--color-theme']
      autoTheme['--background-image-theme-light'] = light.isCustom
        ? light.config.extInfo['--background-image'] == 'none'
          ? 'none'
          : buildBgUrl(light.config.extInfo['--background-image'], info.dataPath)
        : light.config.extInfo['--background-image']
      autoTheme['--color-primary-theme-dark'] = dark.config.themeColors['--color-theme']
      autoTheme['--background-image-theme-dark'] = dark.isCustom
        ? dark.config.extInfo['--background-image'] == 'none'
          ? 'none'
          : buildBgUrl(dark.config.extInfo['--background-image'], info.dataPath)
        : dark.config.extInfo['--background-image']
    }

    let dataPath = ''
    const init = () => {
      getThemes((info) => {
        // console.log(info)
        dataPath = info.dataPath
        defaultThemesRaw.splice(0, defaultThemesRaw.length, ...info.themes.map(t => {
          return {
            id: t.id,
            styles: {
              '--color-primary-theme': t.config.themeColors['--color-theme'],
              '--background-image-theme': t.config.extInfo['--background-image'],
            },
          }
        }))
        userThemes.splice(0, userThemes.length, ...info.userThemes.map(t => {
          return {
            id: t.id,
            name: t.name,
            styles: {
              '--color-primary-theme': t.config.themeColors['--color-theme'],
              '--background-image-theme': t.config.extInfo['--background-image'] == 'none'
                ? 'none'
                : buildBgUrl(t.config.extInfo['--background-image'], info.dataPath),
            },
          }
        }))
        updateAutoTheme(info)
      })
    }
    const editThemeId = ref('')
    const handleEditTheme = (theme) => {
      // console.log(theme)
      if (theme?.isDefault) return
      if (!theme && userThemes.length >= 10) {
        void dialog({
          message: t('theme_max_tip'),
          confirmButtonText: t('alert_button_text'),
        })
        return
      }
      editThemeId.value = theme ? theme.id : ''
      isShowThemeEditModal.value = true
    }
    const handleRefreshTheme = () => {
      init()
    }
    init()
    const toggleTheme = (theme) => {
      if (themeId.value == theme.id) return
      themeId.value = theme.id
      applyTheme(theme.id, appSetting['theme.lightId'], appSetting['theme.darkId'], dataPath)
      updateSetting({ 'theme.id': theme.id })
    }

    watch(() => [appSetting['theme.lightId'], appSetting['theme.darkId']], () => {
      getThemes(updateAutoTheme)
    })
    const isShowThemeSelectorModal = ref(false)
    const handleSetThemeAuto = () => {
      if (themeId.value == 'auto') return
      if (window.localStorage.getItem('theme-auto-tip') != 'true') {
        window.localStorage.setItem('theme-auto-tip', 'true')
        void dialog({
          message: t('setting__basic_theme_auto_tip'),
          confirmButtonText: t('ok'),
        })
      }
      toggleTheme({ id: 'auto' })
    }
    const isShowThemeEditModal = ref(false)

    const isShowPlayTimeoutModal = ref(false)
    const { timeLabel } = useTimeout()

    const isShowUserApiModal = ref(false)
    const isShowMfPluginModal = ref(false)
    const advanced = computed(() => appSetting['common.sourceTester'])
    const isShowTester = ref(false)
    const confirming = ref(false)
    watch(advanced, () => {
      isShowTester.value = isShowUserApiModal.value = false
    })
    const toggleAdvanced = async value => {
      if (confirming.value || isShowTester.value) return
      if (value && appSetting['tester.listen'] && appSetting['tester.full'] && !appSetting['tester.serial']) {
        confirming.value = true
        const confirmed = await confirmTester(t('tester__traffic'))
        confirming.value = false
        if (!confirmed) return
      }
      updateSetting({ 'common.sourceTester': value })
    }

    // 🌟 多选：解析 JSON 数组类设置项
    const parseJsonArray = (str) => {
      try {
        const arr = JSON.parse(str)
        return Array.isArray(arr) ? arr : []
      } catch {
        return []
      }
    }
    // 🌟 多选：单个 LX 音源插件实例的运行状态
    const getApiStatusLabel = (id) => {
      const instance = userApi.instances[id]
      if (!instance) return ''
      let status
      if (instance.status) status = t('setting__basic_source_status_success')
      else if (instance.message == 'initing') status = t('setting__basic_source_status_initing')
      else status = t('setting__basic_source_status_failed')
      return `[${status}]`
    }
    // 🌟 多选：LX 音源插件列表（自定义源脚本）
    const lxPlugins = computed(() => {
      const enabledIds = parseJsonArray(appSetting['common.apiSources'])
      return userApi.list.map(api => {
        const enabled = enabledIds.includes(api.id)
        const version = /^\d/.test(api.version) ? `v${api.version}` : api.version
        return {
          id: api.id,
          enabled,
          label: `${api.name}${version ? ` (${version})` : ''}${enabled ? getApiStatusLabel(api.id) : ''}`,
        }
      })
    })
    const toggleLxPlugin = (id, enabled) => {
      let ids = parseJsonArray(appSetting['common.apiSources'])
      if (enabled) {
        if (!ids.includes(id)) ids.push(id)
      } else {
        ids = ids.filter(i => i != id)
      }
      // 按插件列表顺序排序，保证质量模式下的尝试顺序稳定
      const order = userApi.list.map(api => api.id)
      ids.sort((a, b) => order.indexOf(a) - order.indexOf(b))
      updateSetting({ 'common.apiSources': JSON.stringify(ids) })
    }
    // 🌟 多选：MF 插件列表
    // 🌟 任务2：不支持获取播放链接的插件无法作为音源，不在此显示
    // （配置里的旧条目可能缺 supports，优先取已加载插件的实时能力标记；均缺失时视为支持）
    const mfPluginList = computed(() => {
      return parseJsonArray(appSetting['blive.mfPlugins']).filter(plugin => {
        const supports = bliveState.mfPlugins.find(p => p.id == plugin.id)?.supports ?? plugin.supports
        return !supports || supports.mediaSource
      }).map(plugin => ({
        id: plugin.id,
        enabled: plugin.enabled !== false,
        label: `${plugin.platform}${plugin.version ? ` (v${plugin.version})` : ''}`,
      }))
    })
    const toggleMfPlugin = (id, enabled) => {
      void setMfPluginEnabled(id, enabled)
    }

    const sourceNameTypes = computed(() => {
      return [
        { id: 'real', label: t('setting__basic_sourcename_real') },
        { id: 'alias', label: t('setting__basic_sourcename_alias') },
      ]
    })

    const controlBtnPositionList = computed(() => {
      return [
        { id: 'left', name: t('setting__basic_control_btn_position_left') },
        { id: 'right', name: t('setting__basic_control_btn_position_right') },
      ]
    })

    const systemFontList = ref([])
    const fontList = computed(() => {
      return [{ id: '', label: t('setting__desktop_lyric_font_default') }, ...systemFontList.value]
    })
    void getSystemFonts().then(fonts => {
      systemFontList.value = fonts.map(f => ({ id: f, label: f.replace(/(^"|"$)/g, '') }))
    })

    const fonts = computed(() => {
      if (!appSetting['common.font']) return ['', '']
      let [f1 = '', f2 = ''] = appSetting['common.font'].split(',')
      return [f1.trim(), f2.trim()]
    })
    const updateFonts = (font1, font2) => {
      let font = []
      if (font1) font.push(font1)
      if (font2) font.push(font2)
      updateSetting({ 'common.font': font.join(', ') })
    }
    const fontSizeList = computed(() => {
      return [
        { id: 14, label: t('setting__basic_font_size_14px') },
        { id: 15, label: t('setting__basic_font_size_15px') },
        { id: 16, label: t('setting__basic_font_size_16px') },
        { id: 17, label: t('setting__basic_font_size_17px') },
        { id: 18, label: t('setting__basic_font_size_18px') },
        { id: 19, label: t('setting__basic_font_size_19px') },
      ]
    })


    // 🌟 Logo 自定义文本：只允许大写字母，最长 4 个字符，空 = 默认
    const setLogoText = debounce(value => {
      let text = String(value).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)
      updateSetting({ 'common.logoText': text })
    }, 500)


    return {
      appSetting,
      updateSetting,
      setLogoText,
      userThemes,
      autoTheme,
      showAllTheme,
      themeList,
      fonts,
      updateFonts,
      isShowThemeSelectorModal,
      isShowThemeEditModal,
      handleSetThemeAuto,
      isShowPlayTimeoutModal,
      timeLabel,
      lxPlugins,
      toggleLxPlugin,
      mfPluginList,
      toggleMfPlugin,
      isShowUserApiModal,
      isShowMfPluginModal,
      advanced,
      isShowTester,
      confirming,
      toggleAdvanced,
      windowSizeList,
      langList,
      sourceNameTypes,
      controlBtnPositionList,
      fontList,
      isFullscreen,
      toggleTheme,
      themeId,
      handleRefreshTheme,
      editThemeId,
      handleEditTheme,
      fontSizeList,
    }
  },
}
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.theme {
  display: flex;
  flex-flow: row wrap;
  // padding: 0 15px;
  margin-bottom: -20px;

  .themeItem {
    display: flex;
    flex-flow: column nowrap;
    align-items: center;
    cursor: pointer;
    // color: var(--color-primary);
    margin-right: 8px;
    transition: .3s ease;
    transition-property: color, opacity;
    margin-bottom: 18px;
    width: 86px;

    &:hover {
      opacity: .7;
    }

    &:last-child {
      margin-right: 0;
    }

    &.active {
      color: var(--color-primary-font-active);
      .bg {
        border-color: var(--color-primary-font-active);
      }

      &:hover {
        opacity: 1;
      }
    }

    .bg {
      display: block;
      width: 36px;
      height: 36px;
      margin-bottom: 5px;
      border: 2Px solid transparent;
      padding: 2Px;
      transition: border-color .3s ease;
      border-radius: 5px;
      &:after {
        display: block;
        content: ' ';
        width: 100%;
        height: 100%;
        border-radius: @radius-border;
        background-position: center;
        background-size: cover;
        background-repeat: no-repeat;
        background-color: var(--color-primary-theme);
        background-image: var(--background-image-theme);
      }
    }

    .label {
      width: 100%;
      text-align: center;
      height: 1.2em;
    }

    &.auto {

      &.active {
        color: var(--color-primary-font-active);
        .bg {
          border-color: var(--color-primary-font-active);
        }
      }

      >.bg {
        &:after {
          content: none;
        }
      }
      .bgContent {
        position: relative;
        height: 100%;
        overflow: hidden;
        border-radius: 5px;
      }
      .light, .dark {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
        height: 100%;
        &:after {
          display: block;
          content: ' ';
          width: 100%;
          height: 100%;
          background-position: center;
          background-size: cover;
          background-repeat: no-repeat;
        }
      }
      .light {
        &:after {
          clip-path: polygon(0 0, 100% 0, 0 100%);
        }
        svg {
          fill: var(--color-primary-theme-light);
        }
        &:after {
          background-color: var(--color-primary-theme-light);
          background-image: var(--background-image-theme-light);
        }
      }
      .dark {
        &:after {
          clip-path: polygon(0 100%, 100% 0, 100% 100%);
        }
        svg {
          fill: var(--color-primary-theme-dark);
        }
        &:after {
          background-color: var(--color-primary-theme-dark);
          background-image: var(--background-image-theme-dark);
        }
      }
    }

    &.add {
      >.bg {
        &:after {
          content: none;
        }
        .bgContent {
          transition: .3s ease;
          transition-property: border, color;
          box-sizing: border-box;
          border: 1Px dashed var(--color-primary-light-100-alpha-300);
          color: var(--color-primary-light-100-alpha-300);
          position: relative;
          height: 100%;
          overflow: hidden;
          border-radius: 5px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .icon {
          // position: absolute;
          // font-size: 16px;
          width: 66%;
          height: auto;
        }
      }
      .label {
        color: var(--color-primary-dark-100-alpha-300);
      }
    }

    &.moreThme {
      flex-direction: row;
      width: auto;
      gap: 5px;
      color: var(--color-primary-font-active);
      .label {
        height: auto;
      }
    }
  }
}

.sourceModes {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}

.sourceLabel {
  flex: auto;
  margin-left: 5px;
  line-height: 1.5;
  cursor: pointer;

  .desc {
    color: var(--color-500);
    font-size: 12px;
    margin-left: 5px;
  }

  .status {
    margin-left: 5px;
  }
}

.tipText {
  font-size: 12px;
  opacity: .6;
}

.logoInput {
  width: 180px;
}

.mfPluginItem {
  display: flex;
  flex-flow: row wrap;
  align-items: center;
  gap: 8px;

  .desc {
    color: var(--color-500);
    font-size: 12px;
  }
}

.mfPluginName {
  display: inline-block;
  min-width: 70px;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

</style>
