import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@root/lang'
import { userApi } from '@renderer/store'

const t = useI18n()

export const confirmTester = message => dialog.confirm({
  message,
  cancelButtonText: t('btn_cancel'),
  confirmButtonText: t('btn_confirm'),
})

export const apiStatus = id => {
  const instance = userApi.instances[id]
  if (!instance || instance.message == 'initing') return 'initing'
  return instance.status ? 'success' : 'failed'
}

export const apiVersion = api => /^\d/.test(api.version) ? `v${api.version}` : api.version

// 同名同版本的不同脚本可以并存，关联线路或预览时不能混淆。
export const apiLabel = api => {
  const label = [api.name, apiVersion(api)].filter(Boolean).join(' ')
  const duplicate = userApi.list.some(item => item.id != api.id && item.name == api.name && item.version == api.version)
  return duplicate ? `${label} · ${api.id.slice(-6)}` : label
}

export const rate = (count, total) => total ? `${+(count * 100 / total).toFixed(1)}%` : '—'
