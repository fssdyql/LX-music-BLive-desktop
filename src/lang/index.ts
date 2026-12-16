import languages from './languages.json'
import zh_cn from './zh-cn.json'
import zh_tw from './zh-tw.json'
import en_us from './en-us.json'
import ja_jp from './ja-jp.json'
import ru_ru from './ru-ru.json'
import ko_kr from './ko-kr.json'

const packs = {
  'zh-cn': zh_cn,
  'zh-tw': zh_tw,
  'en-us': en_us,
  'ja-jp': ja_jp,
  'ru-ru': ru_ru,
  'ko-kr': ko_kr,
}

type Locale = keyof typeof packs
// 允许各语言包缺少部分词条，运行时由 i18n 回退。
export type MessageKey = { [L in Locale]: keyof typeof packs[L] }[Locale]
export type Message = Partial<Record<MessageKey, string>>
export type Messages = Record<Locale, Message>

export const messages: Messages = packs
export const langList = languages as Array<{
  name: string
  locale: Locale
  alternate?: string
}>

export const resolveLocale = (language: string): Locale => {
  const tag = language.toLowerCase().replaceAll('_', '-')
  const exact = langList.find(lang => lang.locale == tag || lang.alternate == tag)
  if (exact) return exact.locale
  const [code, ...variants] = tag.split('-')
  if (code == 'zh' && variants.some(part => ['hant', 'tw', 'hk', 'mo'].includes(part))) return 'zh-tw'
  return langList.find(lang => lang.locale.startsWith(code + '-'))?.locale ?? 'en-us'
}

export * from './i18n'
