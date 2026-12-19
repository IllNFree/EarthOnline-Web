<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import Icon from '../components/Icon.vue'
import PageHeader from '../components/PageHeader.vue'
import MarkdownView from '../components/MarkdownView.vue'
import EntityPicker from '../components/EntityPicker.vue'
import EntitySearchDialog from '../components/EntitySearchDialog.vue'
import EntityRelationsPanel from '../components/EntityRelationsPanel.vue'
import EmptyState from '../components/EmptyState.vue'
import CategoryManager from '../components/CategoryManager.vue'
import Modal from '../components/GlassBottomSheet.vue'
import { useSortable, sortByOrder } from '../lib/sortable.js'

const store = useAppStore()
const dialog = useDialogStore()
const route = useRoute()
// 主页速览「写笔记」直达：自动弹开新建笔记窗口
onMounted(() => {
  if (route.query.add) openNew()
  // 右下角全局 FAB：在本页注册「写笔记」（对齐 Android NotesScreen FAB）
  store.setQuickAdd(() => openNew())
})
onUnmounted(() => store.setQuickAdd(null))
const showEdit = ref(false)
const editing = ref(null)
const relShow = ref(false)
// 取消默认分类：类型与标签合并为纯用户自定义标签（需求 #15）
const form = ref({ id: null, title: '', tags: '', cover: '', linkUrl: '', html: '' })
const editorRef = ref(null)

const notes = computed(() => sortByOrder(store.live.memos))
const kw = ref('')
const tagFilter = ref('')
const allTags = computed(() => {
  const s = new Set()
  ;(store.data.noteTags || []).forEach((t) => s.add(t))
  notes.value.forEach((m) => (m.tags || []).forEach((t) => s.add(t)))
  return Array.from(s)
})
watch(allTags, (list) => { if (tagFilter.value && !list.includes(tagFilter.value)) tagFilter.value = '' })
const tagMgrOpen = ref(false)
// v3.2.0：批量管理（多选 / 批量加标签 / 批量删除）
const batchMode = ref(false)
const selected = ref(new Set())
const batchTag = ref('')
const batchAllSelected = computed(() => shownNotes.value.length > 0 && shownNotes.value.every((m) => selected.value.has(m.id)))
function toggleSelect(id) {
  if (selected.value.has(id)) selected.value.delete(id); else selected.value.add(id)
  selected.value = new Set(selected.value)
}
function toggleSelectAll() { selected.value = batchAllSelected.value ? new Set() : new Set(shownNotes.value.map((m) => m.id)) }
function exitBatch() { batchMode.value = false; selected.value = new Set(); batchTag.value = ''; visibleCount.value = PAGE }
function toggleBatch() {
  if (batchMode.value) { exitBatch(); return }
  if (!shownNotes.value.length) { store.showToast('当前没有可批量管理的笔记'); return }
  selected.value = new Set()
  visibleCount.value = shownNotes.value.length
  batchMode.value = true
}
function batchAddTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择笔记'); return }
  const pool = store.live.memos || []
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (cur.includes(tag)) return
    const r = store.updateMemo(id, { tags: [...cur, tag] })
    if (r && r.ok !== false) n++
  })
  store.showToast(n ? `已为 ${n} 篇笔记添加标签「${tag}」` : `所选笔记已有标签「${tag}」`)
  batchTag.value = ''
}
function batchRemoveTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择笔记'); return }
  const pool = store.live.memos || []
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (!cur.includes(tag)) return
    const next = cur.filter((t) => t !== tag)
    const r = store.updateMemo(id, { tags: next })
    if (r && r.ok !== false) n++
  })
  store.showToast(n ? `已为 ${n} 篇笔记移除标签「${tag}」` : `所选笔记没有标签「${tag}」`)
  batchTag.value = ''
}
async function batchDelete() {
  const n = selected.value.size
  if (!n) { store.showToast('请先选择笔记'); return }
  const ok = await dialog.confirm({ title: '批量删除', message: `所选 ${n} 篇笔记将移入回收站（30 天内可恢复）。`, danger: true, confirmText: '删除' })
  if (!ok) return
  selected.value.forEach((id) => store.deleteMemo(id))
  store.showToast(`已移入回收站 ${n} 篇`)
  exitBatch()
}
const shownNotes = computed(() => {
  let list = notes.value
  if (tagFilter.value) list = list.filter((m) => (m.tags || []).includes(tagFilter.value))
  const q = kw.value.trim().toLowerCase()
  if (!q) return list
  return list.filter((m) => (m.title || '').toLowerCase().includes(q) || (m.tags || []).join(' ').toLowerCase().includes(q) || (m.markdown || '').toLowerCase().includes(q))
})
// 长列表分批渲染：首屏 24 篇，其余「加载更多」
const PAGE = 24
const visibleCount = ref(PAGE)
const pagedNotes = computed(() => shownNotes.value.slice(0, visibleCount.value))
const hasMoreNotes = computed(() => shownNotes.value.length > visibleCount.value)
function loadMore() { visibleCount.value += PAGE }
watch([kw, tagFilter], () => { visibleCount.value = PAGE; if (batchMode.value) exitBatch() })
// v3.1.1：笔记卡片拖动排序（搜索/标签筛选或分页未全部显示时禁用）
const noteGridRef = ref(null)
useSortable(noteGridRef, {
  disabled: () => batchMode.value || !!kw.value.trim() || !!tagFilter.value || notes.value.length > visibleCount.value,
  onReorder: (ids) => {
    store.pushHistory()
    store.reorderEntities('memo', ids)
    store.showToast('笔记顺序已更新')
  }
})

function exec(cmd) { document.execCommand(cmd, false, null); editorRef.value && editorRef.value.focus() }
// 真·复选框：插入标准 input[type=checkbox]，点击打勾/取消；无选区时只插空复选框，不插占位文字
function toggleTodo() {
  const sel = window.getSelection()
  const text = sel && sel.toString() ? sel.toString() : ''
  document.execCommand('insertHTML', false,
    '<div class="eo-todo"><label><input type="checkbox" /><span>' + text.replace(/</g, '&lt;') + '</span></label></div>')
}
function openNew() {
  editing.value = null
  form.value = { id: null, title: '', tags: '', cover: '', linkUrl: '', html: '' }
  showEdit.value = true
  nextTick(() => editorRef.value && (editorRef.value.innerHTML = ''))
}
function openEdit(m) {
  editing.value = m
  form.value = { id: m.id, title: m.title, tags: (m.tags || []).join(' '), cover: m.cover || '', linkUrl: m.linkUrl || '', html: m.markdown || '' }
  showEdit.value = true
  nextTick(() => { if (editorRef.value) editorRef.value.innerHTML = m.markdown || '' })
}
function save() {
  const payload = { title: form.value.title, tags: form.value.tags, cover: form.value.cover, linkUrl: form.value.linkUrl, markdown: editorRef.value ? editorRef.value.innerHTML : form.value.html }
  if (editing.value) { store.updateMemo(editing.value.id, payload); store.showToast('已保存') }
  else { const r = store.addMemo(payload); if (!r.ok) return store.showToast(r.error); store.showToast('已保存笔记') }
  showEdit.value = false
}
function del(id) {
  dialog.confirm({ title: '删除笔记', message: '该笔记将移入回收站（30 天内可恢复）。', danger: true, confirmText: '删除' })
    .then((ok) => { if (ok) { store.deleteMemo(id); store.showToast('已移入回收站') } })
}

// 需求 4：双向链接编辑层 —— @ 触发全局级联选择器，插入 @[Type:ID] 语法
const showPicker = ref(false)
let caretRange = null
function openPicker() {
  const el = editorRef.value
  if (el) {
    const sel = window.getSelection()
    if (sel && sel.rangeCount) caretRange = sel.getRangeAt(0).cloneRange()
  }
  showPicker.value = true
}
function onPick(entity) {
  const token = '@[' + entity.type + ':' + entity.id + ']'
  const el = editorRef.value
  if (el && document.createRange && window.getSelection) {
    el.focus()
    const sel = window.getSelection()
    if (caretRange) { sel.removeAllRanges(); sel.addRange(caretRange) }
    const r = sel.getRangeAt(0)
    const before = r.startContainer.textContent ? r.startContainer.textContent.slice(0, r.startOffset) : ''
    if (before.endsWith('@')) {
      const tr = document.createRange()
      tr.setStart(r.startContainer, Math.max(0, r.startOffset - 1))
      tr.setEnd(r.startContainer, r.startOffset)
      tr.deleteContents()
    }
    document.execCommand('insertText', false, token + ' ')
  } else if (el) {
    el.innerHTML += token
  }
  caretRange = null
  showPicker.value = false
}
function onEditorInput() {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return
  const r = sel.getRangeAt(0)
  const before = r.startContainer.textContent ? r.startContainer.textContent.slice(0, r.startOffset) : ''
  if (before.endsWith('@')) openPicker()
}
</script>

<template>
  <div class="page wide" :class="{ 'has-batch-bar': batchMode }">
    <PageHeader title="笔记" v-model:query="kw" placeholder="搜索笔记标题 / 标签 / 内容…"
      :subtitle="`共 ${store.live.memos.length} 篇`">
      <template #actions>
        <button class="add-btn" @click="openNew"><Icon name="plus" :size="16" /> 写笔记</button>
      </template>
      <template #filters>
        <button class="chip" :class="{ 'is-on': !tagFilter }" @click="tagFilter = ''">全部</button>
        <button v-for="t in allTags" :key="t" class="chip" :class="{ 'is-on': tagFilter === t }" @click="tagFilter = tagFilter === t ? '' : t">
          <Icon name="tag" :size="12" /> {{ t }}
        </button>
      </template>
      <template #tools>
        <button class="chip" title="管理标签：新增 / 重命名 / 删除" @click="tagMgrOpen = true"><Icon name="tag" :size="13" /> 管理标签</button>
        <button class="chip" :class="{ 'is-on': batchMode }" @click="toggleBatch"><Icon name="layers" :size="14" /> {{ batchMode ? '退出批量' : '批量' }}</button>
      </template>
    </PageHeader>
    <div class="cols-2 note-grid" ref="noteGridRef">
    <div v-for="m in pagedNotes" :key="m.id" :data-sort-id="m.id" class="glass note-card" :class="{ selectable: batchMode, selected: batchMode && selected.has(m.id) }" @click="batchMode ? toggleSelect(m.id) : openEdit(m)">
      <div class="note-card__head">
        <span v-if="batchMode" class="note-check" :class="{ on: selected.has(m.id) }"><Icon v-if="selected.has(m.id)" name="check" :size="13" /></span>
        <b>{{ m.title }}</b>
        <button v-if="!batchMode" class="ghost-btn" @click.stop="del(m.id)"><Icon name="trash" :size="15" /></button>
      </div>
      <div class="row wrap note-card__tags" v-if="(m.tags || []).length">
        <span v-for="t in (m.tags || [])" :key="t" class="chip"><Icon name="tag" :size="11" />{{ t }}</span>
      </div>
      <div v-if="m.markdown" class="md-preview note-card__body"><MarkdownView :text="m.markdown" is-html /></div>
      <div v-else class="note-card__empty">空笔记</div>
    </div>
    </div>
    <div v-if="hasMoreNotes" class="note-more">
      <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ pagedNotes.length }} / {{ shownNotes.length }}）</button>
    </div>
    <EmptyState v-if="!shownNotes.length" icon="note" :title="notes.length ? '没有符合条件的笔记' : '还没有笔记'" :subtitle="notes.length ? '换个标签或关键词，或清除筛选再看看。' : '把灵感、复盘、摘抄记下来，人生会更有迹可循。'">
      <button v-if="notes.length" class="btn ghost" @click="tagFilter = ''; kw = ''">清除筛选</button>
      <button v-else class="btn" @click="openNew"><Icon name="plus" :size="16" /> 写第一篇笔记</button>
    </EmptyState>

    <!-- v3.2.0 批量操作栏 -->
    <div v-if="batchMode" class="batch-bar">
      <span>已选 {{ selected.size }} 篇</span>
      <button class="btn sm ghost" :disabled="!shownNotes.length" @click="toggleSelectAll">{{ batchAllSelected ? '取消全选' : '全选' }}</button>
      <input v-model="batchTag" list="note-batch-tags" maxlength="30" placeholder="标签（可输入或选择）…" @keydown.enter.prevent="batchAddTag" />
      <datalist id="note-batch-tags"><option v-for="t in allTags" :key="t" :value="t" /></datalist>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchAddTag"><Icon name="tag" :size="13" /> 加标签</button>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchRemoveTag"><Icon name="minus" :size="13" /> 移除标签</button>
      <button class="btn sm danger" :disabled="!selected.size" @click="batchDelete"><Icon name="trash" :size="13" /> 删除</button>
      <button class="btn sm ghost" @click="exitBatch">取消</button>
    </div>

    <Modal title="笔记编辑" :show="showEdit" @close="showEdit = false">
      <div class="field"><label>标题</label><input v-model="form.title" placeholder="标题" /></div>
      <div class="field"><label>标签（纯标签，空格/逗号分隔）</label><input v-model="form.tags" placeholder="如：复盘 灵感" /></div>
      <div class="field"><label>封面链接（可选）</label><input v-model="form.cover" placeholder="http(s) / data:image" /></div>
      <div class="field"><label>跳转链接（可选）</label><input v-model="form.linkUrl" placeholder="http(s)://…" /></div>
      <div class="row" style="gap:8px;margin:8px 0;position:sticky;top:0">
        <button class="chip" @click="exec('bold')"><b>B</b></button>
        <button class="chip" @click="exec('italic')"><i>I</i></button>
        <button class="chip" @click="exec('insertUnorderedList')"><Icon name="checklist" :size="14" /> 列表</button>
        <button class="chip" @click="toggleTodo"><Icon name="checklist" :size="14" /> 待办</button>
        <button class="chip" @click="openPicker"><Icon name="link" :size="14" /> 关联</button>
      </div>
      <div ref="editorRef" class="eo-editor" contenteditable="true" @input="onEditorInput"></div>
      <!-- v2.1.0 模块四：统一关联实体（与画布连线同源双向同步） -->
      <div v-if="form.id" class="rel-block">
        <div class="rel-block-head">
          <span>关联实体</span>
          <button class="chip" @click="relShow = true"><Icon name="link" :size="14" /> 管理关联</button>
        </div>
        <EntityRelationsPanel type="memo" :id="form.id" />
      </div>
      <button class="btn" style="width:100%;margin-top:14px" @click="save"><Icon name="edit" :size="16" /> 保存</button>
    </Modal>

    <CategoryManager :show="tagMgrOpen" title="管理标签" :tabs="[{ key: 'note', label: '标签' }]"
      hint="新增的标签会显示在筛选栏；重命名或删除会同步更新已用该标签的笔记。"
      @close="tagMgrOpen = false" />

    <EntitySearchDialog source-type="memo" :source-id="form.id || ''" :show="relShow" @close="relShow = false" />

    <teleport to="body">
      <div v-if="showPicker" class="ep-overlay" @click.self="showPicker = false" style="position:fixed;inset:0;z-index:85;display:flex;align-items:center;justify-content:center;background:rgba(28, 28, 27, .3);backdrop-filter:blur(4px)">
        <EntityPicker @select="onPick" @close="showPicker = false" />
      </div>
    </teleport>
  </div>
</template>

<style scoped>
.ghost-btn { color: var(--eo-ink-soft); padding: 6px; }
/* 固定竖版卡片：统一高度，正文在卡内滚动，不再横向排列 */
.cols-2.note-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.note-card { height: 300px; display: flex; flex-direction: column; padding: 12px; overflow: hidden; cursor: pointer; }
.note-card.selectable { user-select: none; }
.note-card.selected { outline: 2.5px solid var(--eo-primary); outline-offset: 2px; }
.note-card__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex: none; }
.note-card__head b { font-size: 14px; line-height: 1.4; flex: 1; min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.note-check {
  flex: none; width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  border: 1.5px solid var(--eo-glass-border); background: var(--eo-chip); color: var(--eo-ink); margin-top: 1px;
}
.note-check.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.note-card__tags { flex: none; gap: 4px; margin-top: 6px; }
.note-card__body { flex: 1; min-height: 0; overflow: auto; margin-top: 6px; opacity: .86; font-size: 12px; }
.note-card__empty { flex: 1; color: var(--eo-ink-faint); font-size: 12px; }
.note-more { display: flex; justify-content: center; margin: 20px 0 4px; }
.notes-fab { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom, 0px) + 96px); z-index: 58; }
@media (min-width: 900px) {
  .notes-fab { left: auto; right: 28px; transform: none; bottom: 28px; }
}
</style>
<style>
/* 复选框待办行 / 编辑器（非 scoped：内容由动态 HTML 插入） */
.eo-todo { margin: 4px 0; }
.rel-block { border-top: 1px dashed var(--eo-glass-border); margin-top: 12px; padding-top: 12px; }
.rel-block-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; }
.eo-todo label { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.eo-todo input[type='checkbox'] { width: 17px; height: 17px; accent-color: #2C2C2C; cursor: pointer; }
.eo-editor { min-height: 160px; border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 12px; background: var(--eo-glass); font-size: 15px; outline: none; }
</style>
