<template>
  <material-modal :show="!!listId" teleport="#view" bg-close max-width="70%" min-width="200px" @close="close">
    <main :class="$style.main">
      <h2>{{ title[0] }}<span :class="$style.name">{{ source?.name }}</span>{{ title[1] }}</h2>
      <div class="scroll" :class="$style.btnContent">
        <base-btn
          v-for="list in fixedLists" :key="list.id" :class="$style.btn" :aria-label="$t(list.name)"
          :disabled="busy || list.id != lastFixedId" @click="moveAfter(list.id)"
        >{{ $t(list.name) }}</base-btn>
        <base-btn
          v-for="list in userLists" :key="list.id" :class="$style.btn" :aria-label="list.name"
          :disabled="busy || list.id == listId" @click="moveAfter(list.id)"
        >{{ list.name }}</base-btn>
      </div>
    </main>
  </material-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from '@common/utils/vueTools'
import { useI18n } from '@renderer/plugins/i18n'
import { appSetting } from '@renderer/store/setting'
import { defaultList, loveList, bliveList, userLists } from '@renderer/store/list/state'
import { updateUserListPosition } from '@renderer/store/list/action'

const props = defineProps<{ listId: string }>()
const emit = defineEmits(['close'])
const t = useI18n()
const title = computed(() => t('lists__move_after').split('{name}'))
const busy = ref(false)
const source = computed(() => props.listId ? userLists.find(l => l.id == props.listId) : null)
const fixedLists = computed(() => appSetting['blive.enable'] ? [defaultList, loveList, bliveList] : [defaultList, loveList])
const lastFixedId = computed(() => fixedLists.value[fixedLists.value.length - 1].id)
const close = () => { if (!busy.value) emit('close') }
watch(source, list => { if (!list && props.listId) close() })

const moveAfter = async(id: string) => {
  if (busy.value || id == props.listId) return
  const from = userLists.findIndex(l => l.id == props.listId)
  const target = userLists.findIndex(l => l.id == id)
  if (from < 0 || (target < 0 && id != lastFixedId.value)) return
  // 先移除原歌单，向下移动时目标下标会减一。
  const position = from < target ? target : target + 1
  if (position == from) {
    close()
    return
  }
  busy.value = true
  try {
    await updateUserListPosition({ ids: [props.listId], position })
    emit('close')
  } finally {
    busy.value = false
  }
}
</script>

<style lang="less" module>
@import '@renderer/components/common/listPicker.less';

.main h2 {
  overflow-wrap: anywhere;
}
.btnContent {
  justify-content: flex-start;
}
</style>
