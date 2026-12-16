<template lang="pug">
dt#about {{ $t('setting__about') }}
dd
  .p.small
    strong.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/fssdyql/LX-music-BLive-desktop')") LX-music-BLive-Desktop
    | &nbsp;{{ $t('setting__about_intro') }}
  .p.small
    strong {{ $t('setting__about_free') }}
    | &nbsp;{{ $t('setting__about_refund') }}
  .p.small
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://lyswhut.github.io/lx-music-doc/desktop/faq')") {{ $t('setting__about_faq') }}
  .p.small
    strong {{ $t('setting__about_no_support') }}
    | &nbsp;{{ $t('setting__about_no_official_account') }}
  br
  .p.small {{ $t('setting__about_purpose') }}
  .p.small
    | {{ $t('setting__about_license_accepted') }}&nbsp;
    base-btn(min @click="handleShowPact") {{ $t('setting__about_license') }}
    | &nbsp;
    strong.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/lyswhut/lx-music-desktop#%E9%A1%B9%E7%9B%AE%E5%8D%8F%E8%AE%AE')") {{ $t('setting__about_license_online') }}
  br
  .p.small
    | {{ $t('setting__about_project') }}&nbsp;
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/fssdyql/LX-music-BLive-desktop')") https://github.com/fssdyql/LX-music-BLive-desktop
  br
  .p.small
    | {{ $t('setting__about_author') }}&nbsp;
    strong FS (FSSDYQL)
  .p.small
    | {{ $t('setting__about_original') }}&nbsp;
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/lyswhut/lx-music-desktop#readme')") {{ $t('setting__about_original_project') }}
    | &nbsp;·&nbsp;
    strong {{ $t('setting__about_original_author') }}
</template>

<script>
import { isShowPact } from '@renderer/store'
import { openUrl } from '@common/utils/electron'

export default {
  name: 'SettingAbout',
  setup() {
    const handleShowPact = () => {
      isShowPact.value = true
    }
    return {
      openUrl,
      handleShowPact,
    }
  },
}
</script>
