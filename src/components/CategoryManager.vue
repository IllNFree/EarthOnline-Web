<script setup>
// v3.2.11 通用分类管理弹窗：相册分类 / 媒体库自定义分类 / 音乐分类
// 数据落在 state.photoAlbums / mediaCategories / musicCategories，重命名与删除由 store 级联到条目
import { ref, computed, watch } from 'vue'
import { useAppStore } from '../stores/app.js'
import GlassBottomSheet from './GlassBottomSheet.vue'
import Icon from './Icon.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  title: { type: String, default: '管理分类' },
  // [{ key: 'album' | 'media' | 'music', label: '相册分类' }]
  tabs: { type: Array, default: () => [{ key: 'media', label: '自定义分类' }] },
  hint: { type: String, default: '' }
})
const emit = defineEmits(['close'])
const store = useAppStore()

const LIST_KEYS = { album: 'photoAlbums', media: 'mediaCategories', music: 'musicCategories', backpack: 'backpackTags', note: 'noteTags', task: 'taskTags' }
const tab = ref('')
const input = ref('')
const editing = ref(null) // { old, val }

watch(() => props.show, (v) => {
  if (!v) return
  tab.value = (props.tabs[0] && props.tabs[0].key) || 'media'
  input.value = ''
  editing.value = null
}, { immediate: true })
watch(tab, () => { input.value = ''; editing.value = null })

const listKey = computed(() => LIST_KEYS[tab.value] || '')
// 背包 / 笔记标签：管理列表 = 持久化标签池 ∪ 条目上实际在用的标签（老数据无需手工迁移）
function usedTagsOf(tabKey, data) {
  if (tabKey === 'backpack') return [...(data.items || []), ...(data.collections || [])].flatMap((x) => (Array.isArray(x.tags) ? x.tags : []))
  if (tabKey === 'note') return (data.memos || []).flatMap((x) => (Array.isArray(x.tags) ? x.tags : []))
  if (tabKey === 'task') return (data.tasks || []).flatMap((x) => (Array.isArray(x.tags) ? x.tags : []))
  return []
}
const list = computed(() => {
  const k = listKey.value
  const base = (k && Array.isArray(store.data[k])) ? store.data[k] : []
  if (tab.value !== 'backpack' && tab.value !== 'note' && tab.value !== 'task') return base
  const set = new Set(base.map((x) => String(x)))
  usedTagsOf(tab.value, store.data).forEach((t) => { const s = String(t || '').trim(); if (s) set.add(s) })
  return Array.from(set)
})
const activeLabel = computed(() => (props.tabs.find((t) => t.key === tab.value) || {}).label || '')

function addCat() {
  const name = input.value.trim()
  if (!name) return
  const r = store.addUserCategory(tab.value, name)
  if (!r || !r.ok) { store.showToast && store.showToast((r && r.error) || '添加失败'); return }
  input.value = ''
  store.showToast && store.showToast('已添加「' + name + '」')
}
function startRename(name) { editing.value = { old: name, val: name } }
function cancelRename() { editing.value = null }
function saveRename() {
  const e = editing.value
  if (!e) return
  const v = String(e.val || '').trim()
  if (!v) { store.showToast && store.showToast('分类名不能为空'); return }
  if (v === e.old) { editing.value = null; return }
  const r = store.renameUserCategory(tab.value, e.old, v)
  if (!r || !r.ok) { store.showToast && store.showToast((r && r.error) || '重命名失败'); return }
  editing.value = null
  store.showToast && store.showToast('已重命名为「' + v + '」，相关条目已同步')
}
function removeCat(name) {
  const r = store.removeUserCategory(tab.value, name)
  if (!r || !r.ok) { store.showToast && store.showToast((r && r.error) || '删除失败'); return }
  store.showToast && store.showToast('已删除「' + name + '」')
}
</script>

<template>
  <GlassBottomSheet :show="show" :title="title" @close="emit('close')">
    <div class="cm">
      <div v-if="tabs.length > 1" class="cm-tabs" role="tablist">
        <button v-for="t in tabs" :key="t.key" class="cm-tab" :class="{ on: tab === t.key }" role="tab"
          :aria-selected="tab === t.key" @click="tab = t.key">{{ t.label }}</button>
      </div>
      <p v-if="hint" class="cm-hint">{{ hint }}</p>
      <div class="cm-add">
        <input v-model="input" maxlength="30" :placeholder="'新增' + (activeLabel || '分类') + '名称'" @keydown.enter.prevent="addCat" />
        <button class="btn sm" :disabled="!input.trim()" @click="addCat"><Icon name="plus" :size="13" /> 添加</button>
      </div>
      <div v-if="!list.length" class="cm-empty">还没有{{ activeLabel || '分类' }}，在上面添加一个；之后在条目详情里即可选择，重命名或删除会同步更新已用的条目。</div>
      <div v-else class="cm-list">
        <div v-for="name in list" :key="name" class="cm-row">
          <template v-if="editing && editing.old === name">
            <input class="cm-edit" v-model="editing.val" maxlength="30" @keydown.enter.prevent="saveRename" @keydown.esc="cancelRename" />
            <button class="cm-btn ok" title="保存" @click="saveRename"><Icon name="check" :size="13" /></button>
            <button class="cm-btn" title="取消" @click="cancelRename"><Icon name="x" :size="13" /></button>
          </template>
          <template v-else>
            <span class="cm-name"><Icon name="tag" :size="12" /> {{ name }}</span>
            <button class="cm-btn" title="重命名（同步更新已用条目）" @click="startRename(name)"><Icon name="edit" :size="13" /></button>
            <button class="cm-btn danger" title="删除并清除条目上的该分类" @click="removeCat(name)"><Icon name="trash" :size="13" /></button>
          </template>
        </div>
      </div>
      <p class="cm-tip">删除只会清除条目上对应的标记，条目本身不会删除。</p>
    </div>
  </GlassBottomSheet>
</template>

<style scoped>
.cm { display: flex; flex-direction: column; gap: 10px; max-height: 68vh; overflow-y: auto; padding: 2px 2px 6px; }
.cm-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.cm-tab { border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; padding: 6px 14px; border-radius: 999px; cursor: pointer; }
.cm-tab.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.cm-hint { margin: 0; font-size: 11.5px; color: var(--eo-ink-faint); line-height: 1.6; }
.cm-add { display: flex; gap: 8px; align-items: center; }
.cm-add input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); border-radius: 9px; padding: 8px 11px; font-size: 12.5px; outline: none; min-height: 36px; box-sizing: border-box; }
.cm-add input:focus { border-color: var(--eo-primary); }
.cm-empty { font-size: 11.5px; color: var(--eo-ink-faint); text-align: center; padding: 14px; border: 1px dashed var(--eo-glass-border); border-radius: 10px; line-height: 1.7; }
.cm-list { display: flex; flex-direction: column; gap: 6px; }
.cm-row { display: flex; align-items: center; gap: 6px; padding: 6px 8px 6px 11px; border-radius: 11px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); min-height: 40px; box-sizing: border-box; }
.cm-name { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 500; color: var(--eo-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-edit { flex: 1; min-width: 0; border: 1px solid var(--eo-primary); background: var(--eo-surface); color: var(--eo-ink); border-radius: 8px; padding: 6px 9px; font-size: 12.5px; outline: none; min-height: 32px; box-sizing: border-box; }
.cm-btn { flex: none; width: 30px; height: 30px; border-radius: 50%; border: 0; background: transparent; color: var(--eo-ink-soft); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.cm-btn:hover { background: var(--eo-chip); color: var(--eo-primary-deep); }
.cm-btn.ok { color: #3c7a3c; }
.cm-btn.danger:hover { color: #b34a43; }
.cm-tip { margin: 2px 2px 0; font-size: 10.5px; color: var(--eo-ink-faint); }
</style>
