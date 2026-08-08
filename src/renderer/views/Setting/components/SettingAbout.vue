<template lang="pug">
dt#about {{ $t('setting__about') }}
dd
  .p.small
    //- 🌟 软件名可直接点击跳转到项目地址
    strong.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/fssdyql/LX-music-BLive-desktop')") LX-music-BLive-Desktop
    | &nbsp;是基于&nbsp;
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/lyswhut/lx-music-desktop#readme')") 落雪无痕（lyswhut）开源的洛雪音乐助手（lx-music-desktop）
    | &nbsp;二次开发的直播间弹幕点歌软件，在此感谢原作者的开源工作。
  .p.small
    strong 本软件完全免费且永久免费
    | ，如果你是付费购买得到的本软件，说明你遇到了倒卖的骗子，请立即差评退款并举报商家！
  .p.small
    | 软件的常见问题可转至：
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://lyswhut.github.io/lx-music-doc/desktop/faq')") 桌面版常见问题
  .p.small
    strong 本软件没有客服
    | ，也没有微信公众号之类的所谓「官方账号」，谨防被骗！
  br
  .p.small 由于软件开发的初衷仅是为了对新技术的学习与研究，因此软件直至停止维护都将会一直保持纯净。
  .p.small
    | 你已签署本软件的
    base-btn(min @click="handleShowPact") 许可协议
    | ，协议的在线版本在
    strong.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/lyswhut/lx-music-desktop#%E9%A1%B9%E7%9B%AE%E5%8D%8F%E8%AE%AE')") 这里
    | 。
  br

  .p.small
    | 项目地址：
    span.hover.underline(:aria-label="$t('setting__click_open')" @click="openUrl('https://github.com/fssdyql/LX-music-BLive-desktop')") https://github.com/fssdyql/LX-music-BLive-desktop
  br

  .p.small
    | By:&nbsp;
    strong FS（FSSDYQL）
  .p.small
    | 原作（洛雪音乐助手）By:&nbsp;
    strong 落雪无痕（lyswhut）
</template>

<script>
// import { ref, onBeforeUnmount } from '@common/utils/vueTools'
import { isShowPact } from '@renderer/store'
import { openUrl, clipboardWriteText } from '@common/utils/electron'

export default {
  name: 'SettingAbout',
  setup() {
    const handleShowPact = () => {
      isShowPact.value = true
    }
    return {
      openUrl,
      clipboardWriteText,
      handleShowPact,
    }
  },
}
</script>
