export interface WindowSize {
  id: number
  name: string
  width: number
  height: number
}

export const windowSizeList: WindowSize[] = [
  {
    id: 0,
    name: 'smaller',
    width: 828,
    height: 540,
  },
  {
    id: 1,
    name: 'small',
    width: 920,
    height: 600,
  },
  {
    id: 2,
    name: 'medium',
    width: 1020,
    height: 660,
  },
  {
    id: 3,
    name: 'big',
    width: 1114,
    height: 718,
  },
  {
    id: 4,
    name: 'larger',
    width: 1202,
    height: 776,
  },
  {
    id: 5,
    name: 'oversized',
    width: 1385,
    height: 896,
  },
  {
    id: 6,
    name: 'huge',
    width: 1700,
    height: 1070,
  },
]

// 导航/内嵌网页白名单：直播间页内嵌哔哩哔哩/抖音网页（登录页/直播间页）需要放行，
// 否则 will-attach-webview / will-navigate 守卫会阻止 webview 加载导致页面空白
export const navigationUrlWhiteList: RegExp[] = [
  /^https:\/\/(?:[\w-]+\.)*bilibili\.com(?:\/|$)/,
  // 抖音直播间与登录页（含扫码登录后的跳转域名）
  /^https:\/\/(?:[\w-]+\.)*douyin\.com(?:\/|$)/,
]

// 基础黑白色
// export const commonColorNames = [
//   '--color-000', '--color-050', '--color-100', '--color-200', '--color-300', '--color-400',
//   '--color-500', '--color-600', '--color-700', '--color-800', '--color-900',
// ] as const
// export const commonLightColorValues = [
//   'rgb(255, 255, 255)',
//   'rgb(217,217,217)',
//   'rgb(184,184,184)',
//   'rgb(156,156,156)',
//   'rgb(133,133,133)',
//   'rgb(113,113,113)',
//   'rgb(96,96,96)',
//   'rgb(82,82,82)',
//   'rgb(70,70,70)',
//   'rgb(60,60,60)',
//   'rgb(51,51,51)',
// ] as const
// export const commonDarkColorValues = [
//   'rgb(11, 11, 11)',
//   'rgb(60,60,60)',
//   'rgb(99,99,99)',
//   'rgb(130,130,130)',
//   'rgb(155,155,155)',
//   'rgb(175,175,175)',
//   'rgb(191,191,191)',
//   'rgb(204,204,204)',
//   'rgb(214,214,214)',
//   'rgb(222,222,222)',
//   'rgb(229,229,229)',
// ] as const

