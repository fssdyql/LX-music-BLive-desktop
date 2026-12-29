<template lang="pug">
dt#play {{ $t('setting__play') }}
dd
  .gap-top
    base-checkbox(id="setting_player_startup_auto_play" :model-value="appSetting['player.startupAutoPlay']" :label="$t('setting__play_startup_auto_play')" @update:model-value="updateSetting({'player.startupAutoPlay': $event})")
  .gap-top
    base-checkbox(id="setting_player_power_save_blocker" :model-value="appSetting['player.powerSaveBlocker']" :label="$t('setting__play_power_save_blocker')" @update:model-value="handleUpdatePowerSaveBlocker")
  .gap-top
    base-checkbox(id="setting_player_save_play_time" :model-value="appSetting['player.isSavePlayTime']" :label="$t('setting__play_save_play_time')" @update:model-value="updateSetting({'player.isSavePlayTime': $event})")
  .gap-top
    base-checkbox(id="setting_player_auto_clean_played_list" :model-value="appSetting['player.isAutoCleanPlayedList']" :label="$t('setting__play_auto_clean_played_list')" @update:model-value="updateSetting({'player.isAutoCleanPlayedList': $event})")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('setting__play_auto_clean_played_list_tip')")
  .gap-top
    base-checkbox(id="setting_player_lyric_transition" :model-value="appSetting['player.isShowLyricTranslation']" :label="$t('setting__play_lyric_transition')" @update:model-value="updateSetting({'player.isShowLyricTranslation': $event})")
  .gap-top
    base-checkbox(id="setting_player_lyric_roma" :model-value="appSetting['player.isShowLyricRoma']" :label="$t('setting__play_lyric_roma')" @update:model-value="updateSetting({'player.isShowLyricRoma': $event})")
  .gap-top
    base-checkbox(id="setting_player_awap_lyric_trans_roma" :model-value="appSetting['player.isSwapLyricTranslationAndRoma']" :label="$t('setting__player_swap_lyric_trans_roma')" @update:model-value="updateSetting({'player.isSwapLyricTranslationAndRoma': $event})")
  .gap-top
    base-checkbox(id="setting_player_auto_skip_on_error" :model-value="appSetting['player.autoSkipOnError']" :label="$t('setting__play_auto_skip_on_error')" @update:model-value="updateSetting({'player.autoSkipOnError': $event})")
  .gap-top
    base-checkbox(id="setting_player_skip_tail" :model-value="appSetting['player.skipSilentTail']" :label="$t('setting__play_skip_tail')" @update:model-value="handleTail")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('setting__play_skip_tail_tip')")
  .gap-top(:class="$style.fadeRow")
    base-checkbox(id="setting_player_fade" :model-value="appSetting['player.fade']" :label="$t('setting__play_fade')" @update:model-value="updateSetting({'player.fade': $event})")
    div(v-if="appSetting['player.fade']" :class="$style.duration")
      base-slider-bar(
        :class="$style.slider" :min="50" :max="1000" :step="1" :value="fadeDuration"
        role="slider" tabindex="0" :aria-label="$t('setting__play_fade')" aria-valuemin="50" aria-valuemax="1000"
        :aria-valuenow="fadeDuration" :aria-valuetext="fadeDuration + ' ms'"
        @change="setDuration" @keydown.left.stop.prevent="setDuration(fadeDuration - 10)" @keydown.right.stop.prevent="setDuration(fadeDuration + 10)"
        @keydown.home.stop.prevent="setDuration(50)" @keydown.end.stop.prevent="setDuration(1000)")
      span(:class="$style.value") {{ fadeDuration }} ms
      base-btn(min outline :class="$style.reset" :aria-label="$t('player__sound_effect_biquad_filter_reset_btn')" :title="$t('player__sound_effect_biquad_filter_reset_btn')" @click="setDuration(300)")
        svg-icon(name="refresh")
  .gap-top
    //- 🌟 禁用失败换源：取链失败后不再自动切换平台
    base-checkbox(id="setting_player_disable_toggle_source" :model-value="appSetting['player.disableToggleSourceOnError']" :label="$t('setting__play_disable_toggle_source')" @update:model-value="updateSetting({'player.disableToggleSourceOnError': $event})")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('setting__play_disable_toggle_source_tip')")
  .gap-top
    base-checkbox(id="setting_player_strict_audio_size" :model-value="appSetting['player.strictAudioSize']" :label="$t('tester__strict')" @update:model-value="updateSetting({'player.strictAudioSize': $event})")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('tester__strict_tip')")
  .gap-top
    base-checkbox(id="setting_player_lyric_s2t" :model-value="appSetting['player.isS2t']" :label="$t('setting__play_lyric_s2t')" @update:model-value="updateSetting({'player.isS2t': $event})")
  .gap-top
    base-checkbox(id="setting_player_lyric_play_lxlrc" :model-value="appSetting['player.isPlayLxlrc']" :label="$t('setting__play_lyric_lxlrc')" @update:model-value="updateSetting({'player.isPlayLxlrc': $event})")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('setting__play_lyric_lxlrc_tip')")
  .gap-top
    base-checkbox(id="setting_player_showTaskProgess" :model-value="appSetting['player.isShowTaskProgess']" :label="$t('setting__play_task_bar')" @update:model-value="updateSetting({'player.isShowTaskProgess': $event})")
  .gap-top(v-if="isMac")
    base-checkbox(id="setting_player_showStatusBarLyric" :model-value="appSetting['player.isShowStatusBarLyric']" :label="$t('setting__play_statusbar_lyric')" @update:model-value="updateSetting({'player.isShowStatusBarLyric': $event})")
    svg-icon(class="help-icon" name="help-circle-outline" :aria-label="$t('setting__play_statusbar_lyric_tip')")
  .gap-top
    base-checkbox(id="setting_player_isMaxOutputChannelCount" :model-value="isMaxOutputChannelCount" :label="$t('setting__play_max_output_channel_count')" @update:model-value="handleUpdateMaxOutputChannelCount")
  .gap-top
    base-checkbox(id="setting_player_isMediaDeviceRemovedStopPlay" :model-value="appSetting['player.isMediaDeviceRemovedStopPlay']" :label="$t('setting__play_mediaDevice_remove_stop_play')" @update:model-value="updateSetting({'player.isMediaDeviceRemovedStopPlay': $event})")

dd
  h3#basic_play_quality {{ $t('setting__play_playQuality') }}
  div
    base-checkbox.gap-left(
      v-for="item in playQualityList" :id="`setting_play_quality_${item}`" :key="item"
      name="setting_play_quality" need :model-value="appSetting['player.playQuality']" :value="item" :label="$t(`setting_play_quality_${item}`)"
      @update:model-value="updateSetting({'player.playQuality': $event})")

dd
  h3#play_mf_quality {{ $t('setting__play_mf_quality') }}
  div
    base-checkbox.gap-left(
      id="setting_play_mf_quality_high" name="setting_play_mf_quality"
      need :model-value="appSetting['blive.mfQualityPreference']" value="high" :label="$t('setting__play_mf_quality_high')"
      @update:model-value="updateSetting({'blive.mfQualityPreference': $event})")
    base-checkbox.gap-left(
      id="setting_play_mf_quality_low" name="setting_play_mf_quality"
      need :model-value="appSetting['blive.mfQualityPreference']" value="low" :label="$t('setting__play_mf_quality_low')"
      @update:model-value="updateSetting({'blive.mfQualityPreference': $event})")

dd(:aria-label="$t('setting__play_mediaDevice_title')")
  h3#play_mediaDevice {{ $t('setting__play_mediaDevice') }}
  div
    base-selection.gap-left(v-model="mediaDeviceId" :list="mediaDevices" item-key="deviceId" item-name="label" @change="handleMediaDeviceIdChnage")
</template>

<script>
import { ref, onBeforeUnmount, watch } from '@common/utils/vueTools'
import { hasInitedAdvancedAudioFeatures, setMediaDeviceId } from '@renderer/plugins/player'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting, saveMediaDeviceId, updateSetting } from '@renderer/store/setting'
import { setPowerSaveBlocker } from '@renderer/core/player/utils'
import { isPlay } from '@renderer/store/player/state'
import { TRY_QUALITYS_LIST } from '@renderer/core/music/utils'
import { isMac } from '@common/utils'


export default {
  name: 'SettingPlay',
  setup() {
    const t = useI18n()
    const playQualityList = [...TRY_QUALITYS_LIST, '128k'].reverse()

    const mediaDevices = ref([])
    const getMediaDevice = async() => {
      const devices = await navigator.mediaDevices.enumerateDevices()
      let audioDevices = devices.filter(device => device.kind === 'audiooutput')
      mediaDevices.value = audioDevices
      // console.log(this.mediaDevices)
    }
    void getMediaDevice()

    navigator.mediaDevices.addEventListener('devicechange', getMediaDevice)
    onBeforeUnmount(() => {
      navigator.mediaDevices.removeEventListener('devicechange', getMediaDevice)
    })

    const mediaDeviceId = ref(appSetting['player.mediaDeviceId'])
    const handleMediaDeviceIdChnage = async() => {
      if (hasInitedAdvancedAudioFeatures()) {
        await dialog({
          message: t('setting__play_media_device_error_tip'),
          confirmButtonText: t('alert_button_text'),
        })
        mediaDeviceId.value = appSetting['player.mediaDeviceId']
      } else if (appSetting['player.audioVisualization']) {
        const confirm = await dialog.confirm({
          message: t('setting__play_media_device_tip'),
          cancelButtonText: t('cancel_button_text'),
          confirmButtonText: t('confirm_button_text'),
        })
        if (confirm) {
          updateSetting({
            'player.audioVisualization': false,
            'player.mediaDeviceId': mediaDeviceId.value,
          })
        } else {
          mediaDeviceId.value = appSetting['player.mediaDeviceId']
        }
      } else {
        appSetting['player.mediaDeviceId'] = mediaDeviceId.value
      }
    }
    watch(() => appSetting['player.mediaDeviceId'], val => {
      mediaDeviceId.value = val
    })

    const handleUpdatePowerSaveBlocker = (enabled) => {
      if (enabled) {
        if (isPlay.value) setPowerSaveBlocker(true, true)
      } else {
        setPowerSaveBlocker(false, true)
      }
      updateSetting({ 'player.powerSaveBlocker': enabled })
    }

    const fadeDuration = ref(appSetting['player.fadeDuration'])
    let durationTimer
    const saveDuration = () => {
      clearTimeout(durationTimer)
      durationTimer = null
      if (appSetting['player.fadeDuration'] != fadeDuration.value) updateSetting({ 'player.fadeDuration': fadeDuration.value })
    }
    const setDuration = value => {
      fadeDuration.value = Math.min(1000, Math.max(50, Math.round(value)))
      clearTimeout(durationTimer)
      durationTimer = setTimeout(saveDuration, 120)
    }
    watch(() => appSetting['player.fadeDuration'], value => {
      if (!durationTimer) fadeDuration.value = value
    })
    onBeforeUnmount(() => {
      if (durationTimer) saveDuration()
    })
    const handleTail = async(enabled) => {
      if (enabled && appSetting['player.mediaDeviceId'] != 'default') {
        if (!await dialog.confirm({
          message: t('setting__play_advanced_audio_features_tip'),
          cancelButtonText: t('cancel_button_text'),
          confirmButtonText: t('confirm_button_text'),
        })) return
        await setMediaDeviceId('default')
        saveMediaDeviceId('default')
      }
      updateSetting({ 'player.skipSilentTail': enabled })
    }
    const isMaxOutputChannelCount = ref(appSetting['player.isMaxOutputChannelCount'])
    const handleUpdateMaxOutputChannelCount = async(enabled) => {
      isMaxOutputChannelCount.value = enabled
      if (appSetting['player.mediaDeviceId'] != 'default') {
        const confirm = await dialog.confirm({
          message: t('setting__play_advanced_audio_features_tip'),
          cancelButtonText: t('cancel_button_text'),
          confirmButtonText: t('confirm_button_text'),
        })
        if (!confirm) {
          isMaxOutputChannelCount.value = false
          return
        }
        await setMediaDeviceId('default').catch(_ => _)
        saveMediaDeviceId('default')
      }
      updateSetting({ 'player.isMaxOutputChannelCount': enabled })
    }


    return {
      appSetting,
      updateSetting,
      mediaDevices,
      mediaDeviceId,
      handleMediaDeviceIdChnage,
      handleUpdatePowerSaveBlocker,
      handleTail,
      fadeDuration,
      setDuration,
      isMaxOutputChannelCount,
      handleUpdateMaxOutputChannelCount,
      playQualityList,
      isMac,
    }
  },
}
</script>

<style lang="less" module>
.fadeRow, .duration {
  display: flex;
  align-items: center;
}
.fadeRow {
  flex-wrap: wrap;
  gap: 6px 16px;
}
.duration {
  gap: 8px;
  width: 270px;
  max-width: 100%;
  font-size: 12px;
  color: var(--color-button-font);
  .slider {
    flex: 1;
    width: auto;
    min-width: 72px;
    &:focus-visible { opacity: 1; outline: 1px solid currentColor; outline-offset: 3px; }
  }
  .value {
    width: 52px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .reset {
    padding: 4px;
    line-height: 0;
    svg { width: 13px; height: 13px; }
  }
}
</style>
