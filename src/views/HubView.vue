<script setup>
// ===== 竖屏组合页（v3.2.0） =====
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Icon from '../components/Icon.vue'
import Tasks from './Tasks.vue'
import Notes from './Notes.vue'
import Backpack from './Backpack.vue'
import Album from './Album.vue'
import Map from './Map.vue'

const route = useRoute()
const GROUPS = {
  work: [
    { key: 'daily', label: '日常', icon: 'sprout' },
    { key: 'todo', label: 'Todo', icon: 'checklist' },
    { key: 'notes', label: '笔记', icon: 'note' }
  ],
  life: [
    { key: 'backpack', label: '背包', icon: 'backpack' },
    { key: 'album', label: '相册', icon: 'album' },
    { key: 'map', label: '足迹', icon: 'map-pin' }
  ]
}
const group = computed(() => (route.meta && route.meta.hub) || 'work')
const tabs = computed(() => GROUPS[group.value] || GROUPS.work)
const storeKey = computed(() => 'eo_hub_tab_' + group.value)
const tab = ref('')
function readTab() {
  let saved = ''
  try { saved = localStorage.getItem(storeKey.value) || '' } catch (e) { /* 忽略隐私模式异常 */ }
  tab.value = tabs.value.some((t) => t.key === saved) ? saved : tabs.value[0].key
}
readTab()
watch(group, readTab)
watch(tab, (v) => { try { localStorage.setItem(storeKey.value, v) } catch (e) {} })
</script>

<template>
  <div class="hub">
    <div class="hub-tabs">
      <button v-for="t in tabs" :key="t.key" :class="{ on: tab === t.key }" @click="tab = t.key">
        <Icon :name="t.icon" :size="15" /><span>{{ t.label }}</span>
      </button>
    </div>
    <div class="hub-body">
      <Tasks v-if="group === 'work' && (tab === 'daily' || tab === 'todo')" :force-tab="tab" hide-seg />
      <Notes v-else-if="group === 'work' && tab === 'notes'" />
      <Backpack v-else-if="group === 'life' && tab === 'backpack'" />
      <Album v-else-if="group === 'life' && tab === 'album'" />
      <Map v-else-if="group === 'life' && tab === 'map'" />
    </div>
  </div>
</template>

<style scoped>
.hub {
  position: absolute; inset: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;
  background: var(--eo-bg);
}
.hub-tabs {
  position: sticky; top: 0; z-index: 6;
  display: flex; gap: 4px;
  padding: 10px 12px;
  background: var(--eo-bg);
  border-bottom: 1px solid var(--eo-glass-border);
}
/* 竖屏：左上角有导航按钮，Tab 条整体下移让位 */
@media (max-width: 899px) {
  .hub { padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 86px); }
  .hub-tabs { padding-top: 56px; }
}
.hub-tabs button {
  flex: 1 1 0; min-width: 0; height: 36px;
  display: flex; align-items: center; justify-content: center; gap: 5px;
  border-radius: 10px; font-size: 13px; font-weight: 600;
  color: var(--eo-ink-soft); background: var(--eo-chip);
  white-space: nowrap;
}
.hub-tabs button.on { color: #FFFFFF; background: var(--eo-primary); }
.hub-tabs button:active { transform: scale(.97); }
/* 子页面改为普通流：滚动交给 .hub，避免内层再出现一个滚动容器 */
.hub-body :deep(.page) {
  position: static; inset: auto; width: auto;
  overflow: visible; max-width: none; margin: 0;
  padding: 8px 16px 20px;
}
</style>
