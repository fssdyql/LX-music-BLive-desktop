import { compareSize, sizeRejected, type AudioSizes } from '@common/utils/audioSize'
import { appSetting } from '@renderer/store/setting'
import { getRequestAgent } from '@renderer/utils/request'
import { probe, type Probe } from './probe'

export const invalidAudio = () => new Error(window.i18n.t('tester__invalid_audio'))
export const validateUrl = async(url: string, sizes: AudioSizes, quality: LX.Quality, signal?: AbortSignal) => {
  if (!appSetting['player.strictAudioSize']) return
  const info = await probe(url, { signal, agent: getRequestAgent })
  if (info.state != 'readable' && info.state != 'unknown') throw invalidAudio()
  const result = compareSize(sizes, quality, info.bytes)
  if (sizeRejected(result)) throw invalidAudio()
  return result.kind == 'unverified'
}

// 只记录已执行检查得到的证据；长度异常和传输中断是两个不同原因。
export const evidence = (sizes: AudioSizes, quality: LX.Quality, info: Probe) => {
  const reasons: LX.UserApi.TestReason[] = []
  const { kind, observed } = compareSize(sizes, quality, info.bytes)
  const failed = info.state == 'invalid' || info.state == 'rate' || info.state == 'unknown'
  if (failed) {
    reasons.push(info.state == 'rate' ? 'rate' : info.state == 'unknown' ? 'timeout' : 'invalid')
    if (info.state == 'unknown') reasons.push('unverified')
  } else if (info.state == 'partial') reasons.push('partial')
  else if (kind != 'match') reasons.push(kind)
  const status: LX.UserApi.TestRecord['status'] = failed ? 'red' : reasons.some(reason => reason != 'unverified') ? 'yellow' : 'green'
  const depth: LX.UserApi.TestRecord['depth'] = failed ? 'none' : info.full && info.state == 'readable' ? 'full' : info.bytes ? 'size' : 'prefix'
  return {
    status,
    reasons,
    depth,
    ...(info.bytes ? { bytes: info.bytes } : {}),
    ...(observed && info.state == 'readable' ? { observed } : {}),
  }
}
