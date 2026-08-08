import pkg from '../../../package.json'
import { httpFetch } from './request'

// 🌟 LX-music-BLive-Desktop 独立更新源：版本检查改为查询本项目的 GitHub Releases
// （原版本检查通道均指向上游 lx-music-desktop，会误提示"新版本 2.x"并替换回原版）
const RELEASES_API_URL = 'https://api.github.com/repos/fssdyql/LX-music-BLive-desktop/releases'

const request = async(url) => {
  const resp = await httpFetch(url, {
    timeout: 10000,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `lx-music-blive-desktop/${pkg.version}`,
    },
  }).promise
  if (resp.statusCode !== 200) throw new Error(`HTTP ${resp.statusCode}`)
  return typeof resp.body == 'string' ? JSON.parse(resp.body) : resp.body
}

// release tag（如 v0.1.2）解析为版本号
const parseVersion = (release) => String(release.tag_name || release.name || '').replace(/^v/i, '').trim()

export const getVersionInfo = async() => {
  const releases = (await request(`${RELEASES_API_URL}?per_page=10`))
    .filter(release => !release.draft && !release.prerelease && parseVersion(release))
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
