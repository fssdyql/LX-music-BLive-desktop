import zh_cn from './zh-cn.json'
import zh_tw from './zh-tw.json'
import en_us from './en-us.json'
import ko_kr from './ko-kr.json'

// 各语言包的键集合并不完全一致（ko-kr 等语言的翻译滞后于 zh-cn），
// 因此 Message 取全部语言键的并集且每个键可选，缺失的键在运行时回退到 fallback（zh-cn）
export type MessageKey =
  keyof typeof zh_cn | keyof typeof zh_tw | keyof typeof en_us | keyof typeof ko_kr

type Message = Partial<Record<MessageKey, string>>

type Messages = Record<(typeof langs)[number]['locale'], Message>

const langs = [
  {
    name: 'English',
    locale: 'en-us',
    country: 'us',
    message: en_us,
  },
  {
    name: '한국어',
    locale: 'ko-kr',
    country: 'kr',
    message: ko_kr,
  },
  {
    name: '简体中文',
    locale: 'zh-cn',
    // alternate: 'zh-hans',
    country: 'cn',
    fallback: true,
    message: zh_cn,
  },
  {
    name: '繁體中文',
    locale: 'zh-tw',
    // alternate: 'zh-hk',
    country: 'cn',
    message: zh_tw,
  },
] as const

const langList: Array<{
  name: string
  locale: keyof Messages
  alternate?: string
}> = []
// @ts-expect-error
const messages: Messages = {}
langs.forEach(item => {
  langList.push({
    name: item.name,
    locale: item.locale,
    // alternate: item.alternate,
  })
  messages[item.locale] = item.message
})

export {
  langList,
  messages,
}

export type {
  Messages,
  Message,
}

export * from './i18n'
