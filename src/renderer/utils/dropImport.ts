// 插件/自定义源管理页的拖入导入支持：把 DataTransfer 里的文件拆成
// "可读路径的文件" 与 "只能读内容的文件" 两类。
//
// Electron 从 32 起移除了 File.path，改用 webUtils.getPathForFile()；
// 主窗口开启 nodeIntegration，可直接 require('electron') 取到 webUtils。
// 取不到路径时（例如从压缩包拖出）退回 File.text()，由调用方走文本导入。

export interface DroppedFiles {
  paths: string[]
  inline: File[]
}

let webUtilsGetter: null | ((file: File) => string) = null
let webUtilsResolved = false

const getPathForFile = (file: File): string => {
  if (!webUtilsResolved) {
    webUtilsResolved = true
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { webUtils } = require('electron')
      if (typeof webUtils?.getPathForFile == 'function') {
        webUtilsGetter = (f: File) => webUtils.getPathForFile(f) as string
      }
    } catch {}
  }
  if (webUtilsGetter) {
    try {
      const p = webUtilsGetter(file)
      if (p) return p
    } catch {}
  }
  // 旧版 Electron 的回退路径
  return (file as File & { path?: string }).path ?? ''
}

// 按扩展名从拖放事件里取出插件文件
export const collectDroppedFiles = (event: DragEvent, extensions: RegExp): DroppedFiles => {
  const files = Array.from(event.dataTransfer?.files ?? [])
  const paths: string[] = []
  const inline: File[] = []
  for (const file of files) {
    if (!extensions.test(file.name)) continue
    const filePath = getPathForFile(file)
    if (filePath) paths.push(filePath)
    else inline.push(file)
  }
  return { paths, inline }
}
