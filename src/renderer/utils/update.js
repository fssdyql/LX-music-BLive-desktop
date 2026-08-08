import pkg from '../../../package.json'
import { httpFetch } from './request'

// 🌟 LX-music-BLive-Desktop 独立更新源：版本检查指向本项目的 GitHub Releases
// （原版本检查通道均指向上游 lx-music-desktop，会误提示"新版本 2.x"并替换回原版）
const RELEASES_API_URL = 'https://api.github.com/repos/fssdyql/LX-music-BLive-desktop/releases'
// 回退通道：与 electron-updater 相同的 latest.yml 下载地址（部分网络环境 api.github.com 被拦截而该通道可用）
const LATEST_YML_URL = 'https://github.com/fssdyql/LX-music-BLive-desktop/releases/latest/download/latest.yml'

const request = async(url) => {
  const resp = await httpFetch(url, {
    timeout: 10000,
    follow_max: 5,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `lx-music-blive-desktop/${pkg.version}`,
    },
  }).promise
  if (resp.statusCode !== 200) throw new Error(`HTTP ${resp.statusCode}`)
  return resp.body
}

// release tag（如 v0.1.2）解析为版本号
const parseVersion = (release) => String(release.tag_name || release.name || '').replace(/^v/i, '').trim()

// 主通道：GitHub Releases API（可获取版本号 + 更新说明 + 历史版本）
const getInfoFromApi = async() => {
  let body = await request(`${RELEASES_API_URL}?per_page=10`)
  if (typeof body == 'string') body = JSON.parse(body)
  const releases = body.filter(release => !release.draft && !release.prerelease && parseVersion(release))
  // 仓库尚未发布任何 Release 时视为当前即最新版，避免界面提示"检查更新失败"
  if (!releases.length) {
    return {
      version: pkg.version,
      desc: '',
      history: [],
    }
  }
  const [latest, ...history] = releases
  return {
    version: parseVersion(latest),
    desc: latest.body || '',
    history: history.map(release => ({ version: parseVersion(release), desc: release.body || '' })),
  }
}

// 🌟 回退通道：直接下载最新 Release 的 latest.yml 解析版本号
// （与主进程 electron-updater 使用同一通道，api.github.com 被拦截时该通道通常仍然可用）
const getInfoFromYml = async() => {
  const body = await request(LATEST_YML_URL)
  const text = typeof body == 'string' ? body : JSON.stringify(body)
  const matched = /(?:^|\n)version:\s*['"]?([\w.-]+)/.exec(text)
  if (!matched) throw new Error('invalid latest.yml')
  return {
    version: matched[1].trim(),
    desc: '更新内容请前往项目发布页查看：\nhttps://github.com/fssdyql/LX-music-BLive-desktop/releases',
    history: [],
  }
}

export const getVersionInfo = async() => {
  try {
    return await getInfoFromApi()
  } catch {
    return await getInfoFromYml()
  }
}
