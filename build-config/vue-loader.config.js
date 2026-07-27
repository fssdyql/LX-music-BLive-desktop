const isDev = process.env.NODE_ENV === 'development'

module.exports = {
  // preserveWhitepace: true,
  compilerOptions: {
    whitespace: 'preserve',
    // 🌟 webview 是 Electron 原生标签，不作为 Vue 组件解析（消除 Failed to resolve component 警告）
    isCustomElement: tag => tag === 'webview',
  },
  extractCSS: !isDev,
  // cssModules: {
  //   localIndetName: '',
  // },
}
