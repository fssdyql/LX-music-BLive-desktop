<template>
  <div :class="$style.stack">
    <transition name="fade">
      <!-- 🌟 点歌申请：待主播审批（同意后才入队） -->
      <layout-song-request-approval
        v-if="request"
        :request="request"
        :pending-count="bliveState.pendingRequests.length"
        @accept="approveSongRequest"
        @reject="rejectSongRequest"
      />
    </transition>
    <transition name="fade">
      <!-- 🌟 点歌提示：短暂显示点歌人与歌名 -->
      <section v-if="toast" :class="$style.toast" aria-live="polite">
        <span :class="$style.toastLabel">{{ platformName(toast?.platform) }}</span>
        <strong>{{ toast?.songName }}</strong>
        <span>{{ toast?.uname }}</span>
      </section>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { computed, watch, onMounted, onBeforeUnmount } from '@common/utils/vueTools'
import { appSetting } from '@renderer/store/setting'
import { bliveState, approveSongRequest, rejectSongRequest } from '@renderer/store/blive'

// 队首的待审批申请；模板里通过 request 取值，避免对可能为 null 的对象做属性访问
const request = computed(() => bliveState.pendingRequests[0])
const toast = computed(() => bliveState.requestToast)

const platformName = (platform?: 'bilibili' | 'douyin') => platform == 'douyin' ? '抖音' : '哔哩哔哩'

// 点歌提示展示 5 秒后自动消失
const TOAST_DURATION = 5000
let toastTimer: ReturnType<typeof setTimeout> | null = null
watch(() => bliveState.requestToast?.id, () => {
  if (toastTimer) clearTimeout(toastTimer)
  if (!bliveState.requestToast) return
  toastTimer = setTimeout(() => {
    bliveState.requestToast = null
  }, TOAST_DURATION)
})

// 🌟 同意 / 拒绝快捷键（可在设置-直播间中配置）
const normalizeKey = (event: KeyboardEvent) => {
  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('mod')
  if (event.altKey) parts.push('alt')
  if (event.shiftKey) parts.push('shift')
  let key = event.key.toLowerCase()
  if (key == ' ') key = 'space'
  parts.push(key)
  return parts.join('+')
}

const handleKeydown = (event: KeyboardEvent) => {
  const current = request.value
  if (!current || event.repeat || window.lx.isEditingHotKey) return
  const key = normalizeKey(event)
  if (key == appSetting['blive.requestApprovalAcceptHotkey']) {
    event.preventDefault()
    void approveSongRequest(current.id)
  } else if (key == appSetting['blive.requestApprovalRejectHotkey']) {
    event.preventDefault()
    rejectSongRequest(current.id)
  }
}

onMounted(() => { document.addEventListener('keydown', handleKeydown, true) })
onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown, true)
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<style lang="less" module>
.stack {
  position: absolute;
  top: 48px;
  right: 16px;
  z-index: 1200;
  width: 300px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  pointer-events: none;
}
.toast {
  box-sizing: border-box;
  padding: 10px 12px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 3px 8px;
  font-size: 12px;
  border: 1px solid var(--color-primary-alpha-300);
  border-radius: 6px;
  background: var(--color-content-background);
  color: var(--color-font);
  box-shadow: 0 5px 18px rgba(0, 0, 0, .18);
  pointer-events: auto;
}
.toast strong {
  overflow-wrap: anywhere;
}
.toast > span:last-child {
  grid-column: 2;
  color: var(--color-font-label);
  overflow-wrap: anywhere;
}
.toastLabel {
  color: var(--color-primary);
}
</style>
