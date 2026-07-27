import pkg from '../../../package.json'

// 🌟 LX-music-BLive-Desktop 独立分支：原版本检查通道均指向上游 lx-music-desktop（npm/gitee/jsdelivr 镜像），
// 继续检查会误提示"新版本 2.x"。独立分支暂无自有更新源，因此直接返回当前版本（视为已是最新版）。
export const getVersionInfo = async() => {
  return {
    version: pkg.version,
    desc: '',
    history: [],
  }
}
