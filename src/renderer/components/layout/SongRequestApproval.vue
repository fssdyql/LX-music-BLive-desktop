<template>
  <section :class="$style.approval" aria-live="assertive">
    <div :class="$style.titleRow">
      <strong>{{ $t('blive__approval_title') }}</strong>
      <span>{{ platformName }}</span>
    </div>
    <p :class="$style.song">{{ request.songName }}</p>
    <p :class="$style.user">{{ request.uname }}</p>
    <div :class="$style.actions">
      <base-btn min @click="$emit('reject', request.id)">{{ $t('blive__approval_reject') }}</base-btn>
      <base-btn min @click="$emit('accept', request.id)">{{ $t('blive__approval_accept') }}</base-btn>
    </div>
    <span v-if="pendingCount > 1" :class="$style.count">
      {{ $t('blive__approval_pending', { count: pendingCount }) }}
    </span>
  </section>
</template>

<script setup lang="ts">
import { computed } from '@common/utils/vueTools'
import type { BliveSongRequestApproval } from '@renderer/store/blive'

// 由父组件在 v-if 保证非空后传入，避免模板中对可空对象取属性
const props = defineProps<{
  request: BliveSongRequestApproval
  pendingCount: number
}>()

defineEmits<{
  (e: 'accept', id: string): void
  (e: 'reject', id: string): void
}>()

const platformName = computed(() => props.request.platform == 'douyin' ? '抖音' : '哔哩哔哩')
</script>

<style lang="less" module>
.approval {
  box-sizing: border-box;
  padding: 12px;
  min-height: 142px;
  border: 1px solid var(--color-primary-alpha-300);
  border-radius: 6px;
  background: var(--color-content-background);
  color: var(--color-font);
  box-shadow: 0 5px 18px rgba(0, 0, 0, .18);
  pointer-events: auto;
}
.titleRow {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--color-font-label);
}
.song {
  margin-top: 10px;
  font-size: 15px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.user {
  margin-top: 4px;
  font-size: 12px;
  color: var(--color-font-label);
  overflow-wrap: anywhere;
}
.actions {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.count {
  display: block;
  margin-top: 8px;
  text-align: right;
  font-size: 11px;
  color: var(--color-font-label);
}
</style>
