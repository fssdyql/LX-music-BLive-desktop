// 🌟 OBS 挂件内置样式注册表（主进程按此生成 /theme.css，设置页按此渲染样式下拉框）
// 样式 = CSS 变量覆盖 + 可选附加 CSS；自定义样式/样式包同样使用该结构
// 🌟 预设按“风格”而非“配色”设计：玻璃卡片/全透明/融合紧凑/纯文字/暗黑/霓虹/终端/水墨，覆盖不同直播场景

export interface BliveObsTheme {
  id: string
  name: string
  // CSS 变量覆盖（作用于 :root），可用变量：
  // --bg 卡片背景 --surface 次级背景 --border 边框 --text 正文 --muted 次要文字
  // --accent 主色 --accent2 辅色 --green/--red/--yellow 状态色 --radius 圆角 --blur 模糊
  vars: Record<string, string>
  // 附加 CSS（追加在变量之后，可覆盖任意规则）
  css?: string
}

// 🌟 样式包文件格式（JSON，后缀建议 .lxbstyle.json）：
// { "type": "lxb-obs-style-pack", "version": 1, "styles": [{ "id", "name", "vars", "css" }] }
export const STYLE_PACK_TYPE = 'lxb-obs-style-pack'

export const BLIVE_OBS_THEMES: BliveObsTheme[] = [
  {
    id: 'modern',
    name: '现代玻璃紫（默认）',
    vars: {},
  },
  {
    // 🌟 全透明风格：去掉卡片背景/边框/阴影，文字加投影，适合直接叠加在游戏/摄像头画面上
    id: 'pure-transparent',
    name: '无框全透明（直接叠画面）',
    vars: {
      '--bg': 'rgba(0, 0, 0, 0)',
      '--surface': 'rgba(0, 0, 0, 0.35)',
      '--border': 'rgba(0, 0, 0, 0)',
      '--text': '#ffffff',
      '--muted': 'rgba(255, 255, 255, 0.75)',
      '--accent': '#8ec5ff',
      '--accent2': '#e3b8ff',
      '--radius': '10px',
      '--blur': '0px',
    },
    css: `.glass-card { background: transparent !important; border: none !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
body { text-shadow: 0 2px 6px rgba(0,0,0,0.75); }
li, .toast { background: rgba(0,0,0,0.35) !important; border-color: transparent !important; }
.progress-bar { background: rgba(255,255,255,0.25) !important; }
.chip { background: rgba(0,0,0,0.35) !important; }`,
  },
  {
    // 🌟 紧凑风格：整体缩小间距/字号/封面，信息密度高，推荐配合 combo.html 四合一挂件
    id: 'compact-fusion',
    name: '融合紧凑（推荐 combo 四合一）',
    vars: {
      '--bg': 'rgba(20, 20, 28, 0.88)',
      '--surface': 'rgba(50, 50, 65, 0.5)',
      '--border': 'rgba(255, 255, 255, 0.08)',
      '--radius': '12px',
      '--blur': '10px',
    },
    css: `body { padding: 6px !important; }
.combo { padding: 10px 12px !important; gap: 6px !important; max-width: 380px; }
.combo .cover { width: 40px !important; height: 40px !important; }
.player { padding: 8px 12px !important; gap: 10px !important; }
.cover-wrap { width: 52px !important; height: 52px !important; }
.title { font-size: 14px !important; }
.panel { padding: 10px !important; }
li { padding: 5px 8px !important; margin-bottom: 4px !important; }
.lyric-box { padding: 8px 14px !important; }
.cur { font-size: 18px !important; min-height: 27px !important; }
.toast { padding: 8px 12px !important; font-size: 13px !important; }`,
  },
  {
    // 🌟 纯文字风格：隐藏封面/进度条/均衡条等图形元素，透明背景仅保留文字
    id: 'text-only',
    name: '极简纯文字（透明背景）',
    vars: {
      '--bg': 'rgba(0, 0, 0, 0)',
      '--surface': 'rgba(0, 0, 0, 0)',
      '--border': 'rgba(0, 0, 0, 0)',
      '--text': '#ffffff',
      '--muted': 'rgba(255, 255, 255, 0.7)',
      '--accent': '#ffffff',
      '--accent2': '#d8d8d8',
      '--radius': '0px',
      '--blur': '0px',
    },
    css: `.glass-card { background: transparent !important; border: none !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
body { text-shadow: 0 1px 4px rgba(0,0,0,0.85); }
.cover-wrap, .cover, .cover-hole, .eq, .head, .num, .icon, .progress-row, .progress-bar { display: none !important; }
.chip { background: transparent !important; border: none !important; padding: 0 !important; }
li { background: transparent !important; border: none !important; padding: 2px 0 !important; margin-bottom: 2px !important; }
.toast { background: transparent !important; border: none !important; box-shadow: none !important; }
.q-num { display: none !important; }`,
  },
  {
    // 🌟 紧凑仅文字风格：在纯文字基础上进一步压缩字号与间距，适合角落小字提示
    id: 'mini-bar',
    name: '紧凑小字条（角落仅文字）',
    vars: {
      '--bg': 'rgba(0, 0, 0, 0)',
      '--surface': 'rgba(0, 0, 0, 0)',
      '--border': 'rgba(0, 0, 0, 0)',
      '--text': '#ffffff',
      '--muted': 'rgba(255, 255, 255, 0.65)',
      '--accent': '#ffffff',
      '--accent2': '#cccccc',
      '--radius': '0px',
      '--blur': '0px',
    },
    css: `.glass-card { background: transparent !important; border: none !important; box-shadow: none !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
body { padding: 4px !important; text-shadow: 0 1px 3px rgba(0,0,0,0.9); }
.cover-wrap, .cover, .cover-hole, .eq, .head, .num, .icon, .progress-row, .progress-bar, .roma, .trans, .next { display: none !important; }
.player, .panel, .combo, .lyric-box { padding: 2px 4px !important; gap: 4px !important; max-width: none !important; }
.title { font-size: 13px !important; }
.singer, .sub, .s-user, .q-user, .t2 { font-size: 11px !important; }
.s-name, .q-name, .q-item, .t1, .empty, .q-empty, .alert-bar { font-size: 12px !important; }
.chip { background: transparent !important; border: none !important; padding: 0 !important; font-size: 11px !important; }
li { background: transparent !important; border: none !important; padding: 1px 0 !important; margin-bottom: 1px !important; }
.toast { background: transparent !important; border: none !important; box-shadow: none !important; padding: 2px 4px !important; font-size: 12px !important; }
.cur { font-size: 15px !important; min-height: 0 !important; }
.combo .lrc { font-size: 12px !important; }`,
  },
  {
    id: 'clean-white',
    name: '简洁透明白',
    vars: {
      '--bg': 'rgba(255, 255, 255, 0.28)',
      '--surface': 'rgba(255, 255, 255, 0.35)',
      '--border': 'rgba(255, 255, 255, 0.55)',
      '--text': '#1f2937',
      '--muted': '#6b7280',
      '--accent': '#374151',
      '--accent2': '#111827',
      '--radius': '14px',
      '--blur': '18px',
    },
    css: '.glass-card { box-shadow: 0 8px 26px rgba(0,0,0,0.12); } .num { color: #ffffff !important; }',
  },
  {
    id: 'dark-minimal',
    name: '极简暗黑',
    vars: {
      '--bg': 'rgba(10, 10, 12, 0.94)',
      '--surface': 'rgba(28, 28, 32, 0.9)',
      '--border': 'rgba(255, 255, 255, 0.06)',
      '--text': '#e5e5e5',
      '--muted': '#7a7a80',
      '--accent': '#d4d4d8',
      '--accent2': '#a1a1aa',
      '--radius': '8px',
      '--blur': '0px',
    },
    css: '.glass-card { box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }',
  },
  {
    id: 'neon-cyber',
    name: '赛博霓虹',
    vars: {
      '--bg': 'rgba(6, 8, 24, 0.9)',
      '--surface': 'rgba(20, 24, 52, 0.8)',
      '--border': 'rgba(0, 229, 255, 0.4)',
      '--text': '#d8faff',
      '--muted': '#5e8ba6',
      '--accent': '#00e5ff',
      '--accent2': '#ff2ec4',
      '--green': '#39ff88',
      '--red': '#ff3b5c',
      '--yellow': '#ffe14d',
      '--radius': '10px',
      '--blur': '10px',
    },
    css: '.glass-card { box-shadow: 0 0 18px rgba(0, 229, 255, 0.35), inset 0 0 12px rgba(255, 46, 196, 0.12); }',
  },
  {
    id: 'retro-terminal',
    name: '复古终端绿',
    vars: {
      '--bg': 'rgba(2, 8, 2, 0.95)',
      '--surface': 'rgba(6, 24, 8, 0.9)',
      '--border': 'rgba(51, 255, 51, 0.4)',
      '--text': '#33ff33',
      '--muted': '#1f9e1f',
      '--accent': '#33ff33',
      '--accent2': '#00cc66',
      '--green': '#33ff33',
      '--red': '#ff5533',
      '--yellow': '#ccff33',
      '--radius': '0px',
      '--blur': '0px',
    },
    css: "body { font-family: 'Consolas', 'Courier New', monospace !important; } .glass-card { box-shadow: 0 0 12px rgba(51,255,51,0.25); backdrop-filter: none; -webkit-backdrop-filter: none; }",
  },
  {
    id: 'ink',
    name: '水墨白',
    vars: {
      '--bg': 'rgba(250, 250, 248, 0.92)',
      '--surface': 'rgba(240, 240, 236, 0.9)',
      '--border': 'rgba(30, 30, 30, 0.18)',
      '--text': '#1c1c1c',
      '--muted': '#6f6f6a',
      '--accent': '#2f2f2f',
      '--accent2': '#5a5a55',
      '--radius': '6px',
      '--blur': '6px',
    },
    css: "body { font-family: 'KaiTi', 'STKaiti', 'Microsoft YaHei', serif !important; } .glass-card { box-shadow: 0 4px 18px rgba(0,0,0,0.14); } .num { color: #ffffff !important; }",
  },
]

// 按 id 查找样式（先查内置，再查自定义），找不到回退默认
export const findObsTheme = (id: string, customThemes: BliveObsTheme[]): BliveObsTheme => {
  return BLIVE_OBS_THEMES.find(t => t.id == id) ?? customThemes.find(t => t.id == id) ?? BLIVE_OBS_THEMES[0]
}

// 生成 /theme.css 内容
export const buildObsThemeCss = (id: string, customThemes: BliveObsTheme[]): string => {
  const theme = findObsTheme(id, customThemes)
  const vars = Object.entries(theme.vars ?? {})
    .filter(([k]) => /^--[\w-]+$/.test(k))
    .map(([k, v]) => `    ${k}: ${String(v).replace(/[;{}]/g, '')};`)
    .join('\n')
  return `/* theme: ${theme.id} */\n:root {\n${vars}\n}\n${theme.css ?? ''}\n`
}

// 校验并解析样式包 JSON，返回其中合法的样式列表（非法时抛错）
export const parseStylePack = (json: any): BliveObsTheme[] => {
  if (!json || json.type != STYLE_PACK_TYPE || !Array.isArray(json.styles)) throw new Error('invalid style pack')
  const styles: BliveObsTheme[] = []
  for (const s of json.styles) {
    if (!s || typeof s.id != 'string' || !s.id || typeof s.name != 'string' || !s.name) continue
    if (s.vars != null && typeof s.vars != 'object') continue
    styles.push({
      id: s.id.replace(/[^\w-]/g, '_'),
      name: String(s.name).slice(0, 40),
      vars: Object.fromEntries(Object.entries(s.vars ?? {}).filter(([k, v]) => /^--[\w-]+$/.test(k) && typeof v == 'string')) as Record<string, string>,
      css: typeof s.css == 'string' ? s.css : undefined,
    })
  }
  if (!styles.length) throw new Error('empty style pack')
  return styles
}

