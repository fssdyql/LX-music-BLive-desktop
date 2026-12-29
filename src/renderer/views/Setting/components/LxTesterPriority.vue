<template>
  <div :class="$style.row">
    <strong>{{ source.toUpperCase() }}</strong>
    <div class="scroll" :class="$style.track">
      <div ref="list" :class="$style.group">
        <base-btn
          v-for="(api, index) in active" :key="api.id" min :title="apiLabel(api)"
          @click="detail(api.id)" @contextmenu.stop.prevent="toggle(api.id, false)"
          @keydown.left.prevent.stop="move(index - 1, index)" @keydown.right.prevent.stop="move(index + 1, index)"
          @keydown.delete.prevent.stop="toggle(api.id, false)"
        >
          {{ index + 1 }} · {{ api.name }}
          <span v-if="!supports(api.id, source)"> · {{ $t('tester__unavailable') }}</span>
        </base-btn>
      </div>
      <span v-if="!active.length" :class="$style.none">{{ $t('tester__none') }}</span>
      <div v-if="inactive.length" :class="[$style.group, $style.off]">
        <span>{{ $t('tester__disabled') }} · A–Z</span>
        <base-btn
          v-for="api in inactive" :key="api.id" min outline :title="apiLabel(api)"
          @click="detail(api.id)" @contextmenu.stop.prevent="toggle(api.id, true)" @keydown.insert.prevent.stop="toggle(api.id, true)"
        >{{ api.name }}</base-btn>
      </div>
    </div>
  </div>
</template>

<script setup>
import Sortable from 'sortablejs/modular/sortable.core.esm'
import { computed, onMounted, onBeforeUnmount, ref, useCssModule } from '@common/utils/vueTools'
import { userApi } from '@renderer/store'
import useDrag from '@renderer/utils/compositions/useDrag'
import { enabled, orderFor, setEnabled, setOrder, supports, tester } from '@renderer/core/sourceTester'
import { apiLabel } from './lxTesterUi'

const props = defineProps({ source: { type: String, required: true } })
const emit = defineEmits(['detail'])
const list = ref(null)
const collator = new Intl.Collator('zh-Hans-u-co-pinyin', { numeric: true, sensitivity: 'base' })
const active = computed(() => {
  const byId = new Map(userApi.list.map(api => [api.id, api]))
  return orderFor(props.source).map(id => byId.get(id)).filter(Boolean)
})
const inactive = computed(() => userApi.list
  .filter(api => supports(api.id, props.source) && !enabled(api.id, props.source))
  .sort((a, b) => collator.compare(a.name, b.name)))

let held = false
const detail = id => {
  if (!held && !tester.running) emit('detail', id)
}
const toggle = (id, value) => {
  if (!tester.running) setEnabled([id], props.source, value)
}
const move = (to, from) => {
  const ids = active.value.map(api => api.id)
  if (tester.running || to === from || !ids[from] || !ids[to]) return
  ids.splice(to, 0, ids.splice(from, 1)[0])
  setOrder(props.source, ids)
}
// 全局样式禁用了原生拖放，必须在创建实例时为当前行选用指针拖动。
const styles = useCssModule()
const drag = useDrag({
  dom_list: list,
  dragingItemClassName: styles.dragging,
  options: {
    forceFallback: true,
    direction: 'horizontal',
    delay: 250,
    touchStartThreshold: 5,
    fallbackTolerance: 3,
    chosenClass: styles.chosen,
  },
  onStart() { held = true },
  onEnd() { setTimeout(() => { held = false }, 0) },
  onUpdate: move,
})
onMounted(() => { drag.setDisabled(false) })
onBeforeUnmount(() => Sortable.get(list.value)?.destroy())
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.row, .track, .group {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 12px;
}
.row {
  border-bottom: var(--color-list-header-border-bottom);
  strong { width: 2.3em; flex: none; }
}
.track { flex: auto; min-width: 0; padding: 8px 0; }
.group {
  flex: none;
  button {
    max-width: 12rem;
    cursor: grab;
    padding: 6px 9px;
    .mixin-ellipsis-1();
    &.chosen {
      cursor: grabbing;
      color: var(--color-button-font-selected);
      background-color: var(--color-button-background-selected);
      box-shadow: inset 0 0 0 1px var(--color-primary-alpha-500);
    }
  }
  &:empty { display: none; }
}
.none, .off { color: var(--color-font-label); }
.off {
  border-left: var(--color-list-header-border-bottom);
  padding-left: 10px;
  margin-left: 4px;
  button { color: var(--color-font-label); cursor: pointer; }
}
.dragging { opacity: .4; }
</style>
