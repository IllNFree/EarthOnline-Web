<script setup>
import { ref, computed, provide, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import { TASK_KIND, TASK_STATUS } from '../lib/model.js'
import { BI_LINK_TYPES } from '../lib/bilink.js'
import Icon from '../components/Icon.vue'
import PageHeader from '../components/PageHeader.vue'
import TaskNode from '../components/TaskNode.vue'
import { useSortable, sortByOrder } from '../lib/sortable.js'
import Modal from '../components/GlassBottomSheet.vue'
import EntitySearchDialog from '../components/EntitySearchDialog.vue'
import EntityRelationsPanel from '../components/EntityRelationsPanel.vue'
import EmptyState from '../components/EmptyState.vue'
import CategoryManager from '../components/CategoryManager.vue'

const store = useAppStore()
const dialog = useDialogStore()
const route = useRoute()
// 组合页（HubView）内嵌：由外层 Segmented 控制 daily/todo，隐藏页内切换
const props = defineProps({
  forceTab: { type: String, default: '' },
  hideSeg: { type: Boolean, default: false }
})
const tab = ref(props.forceTab || (route.query.tab === 'todo' ? 'todo' : 'daily'))
watch(() => props.forceTab, (v) => { if (v === 'daily' || v === 'todo') tab.value = v })
watch(() => route.query.tab, (v) => { if (v) tab.value = v === 'todo' ? 'todo' : 'daily' })
// 主页速览「新任务」直达：自动弹开新建任务框
onMounted(() => {
  if (route.query.add) openEditor(null, null)
  // 右下角全局 FAB：在本页注册「新建任务」
  store.setQuickAdd(() => openEditor(null, null))
})
onUnmounted(() => store.setQuickAdd(null))
const hideDone = ref(false)
const showAdd = ref(false)
const batchMode = ref(false)
const selected = ref(new Set())
const kw = ref('')
const filterTag = ref('')
// v3.1.0：全库标签候选（任务页按标签筛选）；v3.2.0 并入标签池（管理标签新增的空标签也展示）
const allTags = computed(() => {
  const set = new Set()
  ;(store.data.taskTags || []).forEach((tag) => set.add(tag))
  store.live.tasks.forEach((t) => (t.tags || []).forEach((tag) => set.add(tag)))
  return Array.from(set).sort()
})
watch(allTags, (list) => { if (filterTag.value && !list.includes(filterTag.value)) filterTag.value = '' })
const tagMgrOpen = ref(false)
function taskMatch(t) {
  const q = kw.value.trim().toLowerCase()
  if (q && !((t.title || '').toLowerCase().includes(q) || (t.tags || []).join(' ').toLowerCase().includes(q))) return false
  if (filterTag.value && !(t.tags || []).includes(filterTag.value)) return false
  return true
}
// 模块三：关联内容弹窗（双向绑定 + 画布语义连线）
const relShow = ref(false)
const relType = ref('task')
const relId = ref(null)
function openRel(type, id) { relType.value = type; relId.value = id; relShow.value = true }
const relatedForEditor = computed(() => (editor.value.id ? store.relatedEntitiesFor('task', editor.value.id) : []))
const relatedLedgerForEditor = computed(() => relatedForEditor.value.filter((r) => r.type === 'ledger'))
// 编辑器：id=null 新建；携带 parentId 表示"给某任务添加子任务"
// v3.1.0：类型随 Tab 自动决定（taskKind），进度从 0 开始
const editor = ref({ id: null, parentId: null, title: '', taskKind: 'task', status: 'active', progress: 0, note: '', dueDate: '', dueTime: '', tags: '', cover: '', linkUrl: '' })
provide('taskEditor', openEditor)
function openEditor(task, parentId) {
  if (task) {
    editor.value = { id: task.id, parentId: task.parentId, title: task.title, taskKind: task.taskKind || 'task', status: task.status, progress: task.progress, note: task.note, dueDate: task.dueDate || '', dueTime: task.dueTime || '', tags: (task.tags || []).join(' '), cover: task.cover || '', linkUrl: task.linkUrl || '' }
  } else {
    editor.value = { id: null, parentId: parentId || null, title: '', taskKind: (tab.value === 'todo' ? 'todo' : 'task'), status: 'active', progress: 0, note: '', dueDate: '', dueTime: '', tags: '', cover: '', linkUrl: '' }
  }
  showAdd.value = true
}

const dailyTasks = computed(() => sortByOrder(store.live.tasks.filter((t) => t.taskKind !== 'todo' && !t.parentId)))
const todoTasks = computed(() => sortByOrder(store.live.tasks.filter((t) => t.taskKind === 'todo')))
// 孤儿任务（父已删但自身在）：当根渲染，避免消失
const orphans = computed(() => {
  const ids = new Set(store.live.tasks.map((t) => t.id))
  return store.live.tasks.filter((t) => t.parentId && !ids.has(t.parentId) && t.taskKind !== 'todo')
})
const roots = computed(() => sortByOrder(dailyTasks.value.concat(orphans.value)))

// v3.1.1：任务拖动排序（根任务 / Todo 卡片；子任务在 TaskNode 内同级排序）
const rootListRef = ref(null)
const todoListRef = ref(null)
const taskDragDisabled = computed(() => batchMode.value || !!kw.value.trim() || !!filterTag.value || hideDone.value)
useSortable(rootListRef, {
  direct: true,
  disabled: () => taskDragDisabled.value || tab.value !== 'daily',
  onReorder: (ids) => {
    store.pushHistory()
    store.reorderEntities('task', ids)
    store.showToast('任务顺序已更新')
  }
})
useSortable(todoListRef, {
  disabled: () => taskDragDisabled.value || tab.value !== 'todo',
  onReorder: (ids) => {
    store.pushHistory()
    store.reorderEntities('task', ids)
    store.showToast('待办顺序已更新')
  }
})
function visibleRoots() { return (hideDone.value ? roots.value.filter((t) => t.status !== 'done') : roots.value).filter(taskMatch) }
function visibleTodo() { return (hideDone.value ? todoTasks.value.filter((t) => t.status !== 'done') : todoTasks.value).filter(taskMatch) }
function statusLabel(s) { return (TASK_STATUS[s] || {}).label || s }
// v3.1.1 Todo 卡片：快速切换完成态 + 逾期判定
function toggleTodoDone(t) {
  const next = t.status === 'done' ? 'active' : 'done'
  store.updateTask(t.id, { status: next })
  store.showToast(next === 'done' ? '已完成' : '已恢复为待办')
}
function isOverdue(t) {
  if (!t.dueDate || t.status === 'done') return false
  return t.dueDate < new Date().toISOString().slice(0, 10)
}

// 可选父任务：排除自身（防环）
const parentOptions = computed(() => store.live.tasks.filter((t) => t.id !== editor.value.id && t.taskKind !== 'todo'))

// 截止日期时间：原生 datetime-local（鼠标友好），底层仍拆存 dueDate + dueTime
const dueLocal = computed({
  get() { return (editor.value.dueDate || '') + (editor.value.dueTime ? 'T' + editor.value.dueTime : '') },
  set(v) {
    if (!v) { editor.value.dueDate = ''; editor.value.dueTime = ''; return }
    const [d, t] = String(v).split('T')
    editor.value.dueDate = d || ''
    editor.value.dueTime = t ? t.slice(0, 5) : ''
  }
})

function saveEditor() {
  const f = editor.value
  if (!String(f.title || '').trim()) { store.showToast('标题不能为空'); return }
  if (f.id) {
    store.updateTask(f.id, { title: f.title, status: f.status, note: f.note, dueDate: f.dueDate || null, dueTime: f.dueTime || null, parentId: f.parentId || null, taskKind: f.taskKind, tags: f.tags, cover: f.cover, linkUrl: f.linkUrl })
    store.showToast('已保存修改')
  } else {
    const r = store.addTask({ title: f.title, taskKind: f.taskKind, status: f.status, note: f.note, dueDate: f.dueDate, dueTime: f.dueTime, parentId: f.parentId || null, tags: f.tags, cover: f.cover, linkUrl: f.linkUrl })
    if (!r.ok) { store.showToast(r.error); return }
    store.showToast(f.parentId ? '已添加子任务' : '已创建任务')
  }
  showAdd.value = false
}
// Enter 快速保存（Shift+Enter 保留换行）
function onEditorKeypress(e) {
  if (e.key === 'Enter' && !e.shiftKey && (e.ctrlKey || e.metaKey)) {
    e.preventDefault(); saveEditor()
  }
}
function toggleSelect(id) {
  if (selected.value.has(id)) selected.value.delete(id)
  else selected.value.add(id)
  selected.value = new Set(selected.value)
}
async function removeTodo(id) {
  const ok = await dialog.confirm({ title: '删除任务', message: '该任务将移入回收站（30 天内可恢复）。', danger: true, confirmText: '删除' })
  if (!ok) return
  store.deleteTask(id)
  store.showToast('已移入回收站')
}
function batchComplete() {
  selected.value.forEach((id) => store.updateTask(id, { status: 'done' }))
  store.showToast('已批量完成')
  selected.value = new Set(); batchMode.value = false
}
function batchDelete() {
  selected.value.forEach((id) => store.deleteTask(id))
  store.showToast('已移入回收站')
  selected.value = new Set(); batchMode.value = false
}
function batchExport() {
  const ids = selected.value
  const items = store.live.tasks.filter((t) => ids.has(t.id))
  const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tasks-export.json'; a.click()
  store.showToast('已导出')
}
</script>

<template>
  <div class="page wide">
    <PageHeader title="任务" v-model:query="kw" placeholder="搜索标题 / 标签…"
      :subtitle="`共 ${store.live.tasks.length} 条 · ${store.live.tasks.filter((t) => t.status !== 'done').length} 条待完成`">
      <template #actions>
        <button class="add-btn" @click="openEditor(null, null)"><Icon name="plus" :size="16" /> 新建</button>
      </template>
      <template #filters>
        <div v-if="!hideSeg" class="seg">
          <button :class="{ 'is-on': tab === 'daily' }" @click="tab = 'daily'">日常</button>
          <button :class="{ 'is-on': tab === 'todo' }" @click="tab = 'todo'">Todo</button>
        </div>
        <button class="chip" :class="{ 'is-on': !filterTag }" @click="filterTag = ''">全部标签</button>
        <button v-for="tag in allTags" :key="tag" class="chip" :class="{ 'is-on': filterTag === tag }" @click="filterTag = filterTag === tag ? '' : tag">
          <Icon name="tag" :size="12" /> {{ tag }}
        </button>
        <button class="chip" :class="{ 'is-on': hideDone }" @click="hideDone = !hideDone">
          <Icon name="checklist" :size="14" /> 隐藏已完成
        </button>
      </template>
      <template #tools>
        <button class="chip" title="管理标签：新增 / 重命名 / 删除" @click="tagMgrOpen = true"><Icon name="tag" :size="13" /> 管理标签</button>
        <button class="chip" @click="batchMode = !batchMode"><Icon name="layers" :size="14" /> 批量</button>
      </template>
    </PageHeader>

    <!-- 日常：主/支线合并，父子嵌套树 -->
    <div v-if="tab === 'daily'">
      <template v-if="!batchMode">
        <div ref="rootListRef">
          <TaskNode v-for="t in visibleRoots()" :key="t.id" :task="t" :depth="0" />
        </div>
      </template>
      <template v-else>
        <div v-for="t in store.live.tasks.filter((x) => x.taskKind !== 'todo' && taskMatch(x))" :key="t.id" class="glass list-item" @click="toggleSelect(t.id)">
          <input type="checkbox" :checked="selected.has(t.id)" @click.stop="toggleSelect(t.id)" />
          <div style="flex:1;min-width:0">
            <div style="font-weight:600">{{ t.title }}</div>
            <div class="row" style="gap:6px;margin-top:4px">
              <span v-for="tag in (t.tags || [])" :key="tag" class="chip">{{ tag }}</span>
              <span class="chip" :class="t.status">{{ statusLabel(t.status) }}</span>
            </div>
          </div>
        </div>
      </template>
      <EmptyState v-if="!store.live.tasks.some((t) => t.taskKind !== 'todo')" icon="sprout" title="还没有日常任务" subtitle="从一个目标开始，人生游戏正式开局。">
        <button class="btn" @click="openEditor(null, null)"><Icon name="plus" :size="16" /> 添加你的第一个任务</button>
      </EmptyState>
    </div>

    <!-- Todo：卡片式任务列表（v3.1.1 参考卡片式任务管理：标题/标签/截止/状态分层，已完成降对比） -->
    <div v-else>
      <div v-if="visibleTodo().length">
        <div class="todo-summary">
          <span class="todo-summary__title">待办清单</span>
          <span class="muted">{{ visibleTodo().filter((t) => t.status !== 'done').length }} 项待完成 / 共 {{ visibleTodo().length }} 项</span>
        </div>
        <div class="todo-list" ref="todoListRef">
          <div v-for="t in visibleTodo()" :key="t.id" :data-sort-id="t.id" class="glass card todo-card" :class="{ 'is-done': t.status === 'done' }">
            <button class="todo-card__check" :class="{ on: t.status === 'done' }" :title="t.status === 'done' ? '标记未完成' : '标记完成'"
              @pointerdown.stop @click.stop="toggleTodoDone(t)">
              <Icon v-if="t.status === 'done'" name="check" :size="13" />
            </button>
            <div class="todo-card__main">
              <div class="todo-card__title">{{ t.title }}</div>
              <div class="todo-card__meta">
                <span v-for="tag in (t.tags || [])" :key="tag" class="chip">{{ tag }}</span>
                <span class="todo-card__due" :class="{ late: isOverdue(t) }">
                  <Icon name="clock" :size="12" /> {{ t.dueDate ? t.dueDate + (t.dueTime ? ' ' + t.dueTime : '') : '无期限' }}
                </span>
                <span class="chip" :class="t.status">{{ statusLabel(t.status) }}</span>
              </div>
            </div>
            <div class="todo-card__ops">
              <button class="ghost-btn" title="编辑" @pointerdown.stop @click.stop="openEditor(t, null)"><Icon name="edit" :size="16" /></button>
              <button class="ghost-btn" title="删除" @pointerdown.stop @click.stop="removeTodo(t.id)"><Icon name="trash" :size="16" /></button>
            </div>
          </div>
        </div>
      </div>
      <EmptyState v-else icon="checklist" title="还没有 Todo" subtitle="轻松搞定琐碎小事，把脑子里的杂事都倒出来吧。">
        <button class="btn" @click="openEditor(null, null)"><Icon name="plus" :size="16" /> 新建 Todo</button>
      </EmptyState>
    </div>

    <div v-if="batchMode" class="row" style="gap:8px;margin-top:14px">
      <button class="btn" @click="batchComplete"><Icon name="checklist" :size="16" /> 完成</button>
      <button class="btn ghost" @click="batchExport"><Icon name="download" :size="16" /> 导出</button>
      <button class="btn danger" @click="batchDelete"><Icon name="trash" :size="16" /> 删除</button>
    </div>

    <Modal :title="editor.id ? '编辑任务' : (editor.parentId ? '添加子任务' : '新建任务')" :show="showAdd" @close="showAdd = false">
      <div v-if="editor.parentId" class="muted" style="font-size:12px;margin-bottom:8px">将添加为「{{ (store.live.tasks.find((t) => t.id === editor.parentId) || {}).title }}」的子任务</div>
      <div class="field"><label>标题</label><input v-model="editor.title" placeholder="要做点什么？" @keydown="onEditorKeypress" /></div>
      <div class="field"><label>类型</label>
        <select v-model="editor.taskKind">
          <option value="task">任务（日常）</option>
          <option value="todo">待办（Todo）</option>
        </select>
      </div>
      <div class="field" v-if="editor.id"><label>状态</label>
        <select v-model="editor.status">
          <option value="planning">规划中</option><option value="active">进行中</option><option value="paused">搁置</option><option value="done">已完成</option>
        </select>
      </div>
      <div class="field" v-if="editor.id"><label>父任务（可选，支持多级嵌套）</label>
        <select v-model="editor.parentId">
          <option :value="null">无（顶层任务）</option>
          <option v-for="t in parentOptions" :key="t.id" :value="t.id">{{ t.title }}</option>
        </select>
      </div>
      <div class="field"><label>备注（支持 Markdown 语法）</label>
        <textarea v-model="editor.note" placeholder="补充说明，支持 Markdown"></textarea>
      </div>
      <div class="field"><label>标签（空格或逗号分隔）</label>
        <input v-model="editor.tags" placeholder="如：工作 重要" />
      </div>
      <div class="field"><label>封面链接（可选）</label><input v-model="editor.cover" placeholder="http(s) / data:image" /></div>
      <div class="field"><label>跳转链接（可选）</label><input v-model="editor.linkUrl" placeholder="http(s)://…" /></div>
      <div class="field"><label>截止日期与时间（可选）</label>
        <input type="datetime-local" v-model="dueLocal" />
      </div>
      <!-- 模块三：关联内容（双向绑定 + 画布语义连线） -->
      <div v-if="editor.id" class="rel-block">
        <div class="rel-block-head">
          <span>关联内容（{{ relatedForEditor.length }}）</span>
          <button class="chip" @click="openRel('task', editor.id)"><Icon name="link" :size="14" /> 管理关联</button>
        </div>
        <div v-if="relatedLedgerForEditor.length" class="rel-ledger">
          <span class="muted" style="font-size:12px">关联账目</span>
          <div class="rel-ledger-row" v-for="r in relatedLedgerForEditor" :key="r.type + r.id">
            <Icon name="wallet" :size="14" /> <span>{{ r.title }}</span>
          </div>
        </div>
        <EntityRelationsPanel type="task" :id="editor.id" />
        <div v-if="!relatedForEditor.length" class="muted" style="font-size:12px">尚未关联任何实体，点击「管理关联」建立双向关联。</div>
      </div>
      <button class="btn" style="width:100%" @click="saveEditor"><Icon name="checklist" :size="16" /> {{ editor.id ? '保存修改' : '创建' }}</button>
    </Modal>

    <EntitySearchDialog :source-type="relType" :source-id="relId" :show="relShow" @close="relShow = false" />

    <CategoryManager :show="tagMgrOpen" title="管理标签" :tabs="[{ key: 'task', label: '标签' }]"
      hint="新增的标签会显示在筛选栏；重命名或删除会同步更新已用该标签的任务 / 待办。"
      @close="tagMgrOpen = false" />
  </div>
</template>

<style scoped>
.ghost-btn { color: var(--eo-ink-soft); padding: 6px; }
.rel-block { border-top: 1px dashed var(--eo-glass-border); margin-top: 12px; padding-top: 12px; }
.rel-block-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; }
.rel-ledger { background: rgba(44, 44, 44, .10); border: 1px solid var(--eo-glass-border); border-radius: 10px; padding: 8px 10px; margin-bottom: 8px; }
.rel-ledger-row { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--eo-ink); margin-top: 4px; }
.rel-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.rel-chip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--eo-chip); color: var(--eo-ink); }
.rel-chip.dir-in { background: rgba(44, 44, 44, .16); }
.rel-dir { font-size: 10px; opacity: .7; }
/* v3.1.1 Todo 卡片式列表：标题/标签/截止/状态分层，呼吸感留白 */
.todo-list { display: flex; flex-direction: column; gap: 10px; max-height: 60vh; overflow-y: auto; padding-right: 4px; }
.todo-summary { display: flex; align-items: baseline; gap: 10px; margin: 10px 2px 4px; }
.todo-summary__title { font-size: 16px; font-weight: 600; color: var(--eo-ink); }
.todo-summary .muted { font-size: 12px; }
.todo-card { display: flex; align-items: center; gap: 12px; padding: 14px 16px; min-height: 96px; box-sizing: border-box; transition: transform .18s ease, box-shadow .18s ease; }
.todo-card:hover { transform: translateY(-2px); box-shadow: 0 10px 26px -16px rgba(44,44,44,.28); }
.todo-card.is-done { opacity: .58; }
.todo-card.is-done .todo-card__title { text-decoration: line-through; }
.todo-card__check { flex: 0 0 24px; width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--eo-ink-soft); background: transparent; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }
.todo-card__check.on { background: #7E9A7E; border-color: #7E9A7E; color: #fff; }
.todo-card__main { flex: 1; min-width: 0; }
.todo-card__title { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.todo-card__meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.todo-card__due { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--eo-ink-soft); }
.todo-card__due.late { color: #A97C72; }
.todo-card__ops { display: flex; gap: 2px; flex: 0 0 auto; }
</style>
