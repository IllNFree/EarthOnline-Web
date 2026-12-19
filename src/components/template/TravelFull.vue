<script setup>
// v3.1.3 旅行看板：地球Online 主题（暖白/黛蓝/马卡龙六色）
// - 地图 × 旅行双向联动：目的地直接落到足迹（locations），点击目的地 → 地图页定位
// - 本页即可直接创建行程 / 目的地 / 旅行笔记，不再跳转到其他页面才能建
// - v3.2：支持多个独立旅行计划，按「旅行:<计划名>」标签隔离行程 / 目的地 / 笔记 / 预算 / 路线
import { computed, reactive, ref, watch, onUnmounted } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { useDialogStore } from '../../stores/dialog.js'
import { todayStr } from '../../lib/model.js'
import { cachedQuery } from '../../lib/onlineCache.js'
import { getBasemap, setBasemap, MAP_BASEMAPS, onBasemapChange } from '../../lib/tileMap.js'
import Icon from '../Icon.vue'
import TileMapCanvas from '../TileMapCanvas.vue'

const store = useAppStore()
const dialog = useDialogStore()
const live = computed(() => store.live || store.data || {})

// ---- 多旅行计划：每个计划用「旅行:<计划名>」标签隔离，互不混用 ----
const PLANS_KEY = 'eo:travel:plans:v1'
const PLAN_CUR_KEY = 'eo:travel:plan:current:v1'
function readLS(key, fallback) {
  try { return localStorage.getItem(key) || fallback } catch (e) { return fallback }
}
function loadPlans() {
  try {
    const raw = localStorage.getItem(PLANS_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : []
  } catch (e) { return [] }
}
const planNames = ref(loadPlans())
const currentPlan = ref(String(readLS(PLAN_CUR_KEY, '') || ''))
function savePlans() { try { localStorage.setItem(PLANS_KEY, JSON.stringify(planNames.value)) } catch (e) { /* ignore */ } }
function saveCurrent() { try { localStorage.setItem(PLAN_CUR_KEY, currentPlan.value) } catch (e) { /* ignore */ } }
const planTag = computed(() => (currentPlan.value ? '旅行:' + currentPlan.value : '旅行'))
function inPlan(x) {
  const tags = (x.tags || []).map(String)
  return currentPlan.value ? tags.includes(planTag.value) : tags.includes('旅行')
}
// 计划列表 = 本地新建的 + 历史数据标签里出现过的
const allPlans = computed(() => {
  const set = new Set(planNames.value)
  const bag = [].concat(
    live.value.tasks || [], live.value.memos || [],
    (live.value.ledger || []), live.value.locations || []
  )
  bag.forEach((x) => {
    (x.tags || []).forEach((t) => {
      const s = String(t)
      if (s.startsWith('旅行:')) {
        const n = s.slice(3).trim()
        if (n) set.add(n)
      }
    })
  })
  return Array.from(set)
})
const planDraft = ref('')
function switchPlan(name) {
  currentPlan.value = name || ''
  saveCurrent()
  route.value = loadRoute()
  drawing.value = false
}
function addPlan() {
  const name = planDraft.value.trim().slice(0, 20)
  if (!name) return store.showToast && store.showToast('先写计划名称')
  if (!planNames.value.includes(name)) {
    planNames.value = [...planNames.value, name]
    savePlans()
  }
  planDraft.value = ''
  switchPlan(name)
  store.showToast && store.showToast('已切换到旅行计划：' + name)
}

// ---- 计划管理：重命名 / 复制 / 删除（记录移回默认计划）/ 导出路线 ----
const renaming = ref(false)
const renameDraft = ref('')

// 当前计划下的全部实体（任务/笔记/目的地/记账），用于批量改标签
function entityLists() {
  const ok = (x) => !x.deletedAt && inPlan(x)
  return {
    tasks: (live.value.tasks || []).filter(ok),
    memos: (live.value.memos || []).filter(ok),
    locations: (live.value.locations || []).filter(ok),
    ledger: (live.value.ledger || []).filter(ok)
  }
}
function retagPlan(fn) {
  const { tasks, memos, locations, ledger } = entityLists()
  tasks.forEach((x) => store.updateTask(x.id, { tags: fn(x.tags || []) }))
  memos.forEach((x) => store.updateMemo(x.id, { tags: fn(x.tags || []) }))
  locations.forEach((x) => store.updateLocation(x.id, { tags: fn(x.tags || []) }))
  ledger.forEach((x) => store.updateLedgerRecord(x.id, { tags: fn(x.tags || []) }))
  return tasks.length + memos.length + locations.length + ledger.length
}
function startRename() {
  if (!currentPlan.value) return
  renameDraft.value = currentPlan.value
  renaming.value = true
}
function applyRename() {
  const next = renameDraft.value.trim().slice(0, 20)
  if (!next) return store.showToast('名称不能为空')
  if (next === currentPlan.value) { renaming.value = false; return }
  if (allPlans.value.includes(next)) return store.showToast('已有同名计划，换个名字')
  const oldTag = planTag.value
  const newTag = '旅行:' + next
  const oldKey = routeKey()
  // 先把路线搬到新 key，避免 currentPlan 变化后 watcher 读到空路线
  try { localStorage.setItem(routeKeyFor(next), JSON.stringify(route.value)) } catch (e) { /* ignore */ }
  const n = retagPlan((tags) => tags.map((t) => (String(t) === oldTag ? newTag : t)))
  planNames.value = planNames.value.map((p) => (p === currentPlan.value ? next : p))
  if (!planNames.value.includes(next)) planNames.value = [...planNames.value, next]
  savePlans()
  renaming.value = false
  currentPlan.value = next
  saveCurrent()
  try { localStorage.removeItem(oldKey) } catch (e) { /* ignore */ }
  store.showToast('已重命名为「' + next + '」，同步更新 ' + n + ' 条记录')
}
function duplicatePlan() {
  if (!currentPlan.value) return
  const base = currentPlan.value + ' 副本'
  let name = base
  let i = 2
  while (allPlans.value.includes(name)) { name = base + ' ' + i; i++ }
  const oldTag = planTag.value
  const newTag = '旅行:' + name
  const swap = (tags) => (tags || []).map((t) => (String(t) === oldTag ? newTag : t))
  const src = entityLists()
  let n = 0
  src.tasks.forEach((x) => {
    const r = store.addTask({
      title: x.title, category: x.category, taskKind: x.taskKind, status: x.status,
      progress: x.progress, note: x.note, dueDate: x.dueDate, dueTime: x.dueTime,
      cover: x.cover, linkUrl: x.linkUrl, tags: swap(x.tags)
    })
    if (r && r.ok) n++
  })
  src.memos.forEach((x) => {
    const r = store.addMemo({
      title: x.title, markdown: x.markdown, type: x.type, cover: x.cover,
      linkUrl: x.linkUrl, date: x.date, tags: swap(x.tags)
    })
    if (r && r.ok) n++
  })
  src.locations.forEach((x) => {
    const r = store.addLocation({ name: x.name, lat: x.lat, lng: x.lng, date: x.date, note: x.note, tags: swap(x.tags) })
    if (r && r.ok) n++
  })
  src.ledger.forEach((x) => {
    const r = store.addLedgerRecord({ type: x.type, amount: x.amount, category: x.category, note: x.note, date: x.date, tags: swap(x.tags) })
    if (r && r.ok) n++
  })
  planNames.value = [...planNames.value, name]
  savePlans()
  try { localStorage.setItem(routeKeyFor(name), JSON.stringify(route.value.map((p) => ({ ...p })))) } catch (e) { /* ignore */ }
  switchPlan(name)
  store.showToast('已复制为「' + name + '」，共 ' + n + ' 条记录')
}
function removePlan() {
  if (!currentPlan.value) return
  const name = currentPlan.value
  dialog.confirm({
    title: '删除旅行计划',
    message: '「' + name + '」下的行程 / 目的地 / 笔记 / 记账会移回「默认计划」，数据不会被删除。',
    danger: true,
    confirmText: '删除计划'
  }).then((ok) => {
    if (!ok) return
    const oldTag = planTag.value
    const n = retagPlan((tags) => {
      const next = tags.filter((t) => String(t) !== oldTag)
      if (!next.map(String).includes('旅行')) next.push('旅行')
      return next
    })
    planNames.value = planNames.value.filter((p) => p !== name)
    savePlans()
    try { localStorage.removeItem(routeKeyFor(name)) } catch (e) { /* ignore */ }
    switchPlan('')
    store.showToast('已删除计划「' + name + '」，' + n + ' 条记录移入默认计划')
  })
}
function exportRoute() {
  const plan = currentPlan.value || '默认计划'
  const payload = {
    plan,
    exportedAt: new Date().toISOString(),
    route: route.value.map((p, i) => ({ index: i + 1, name: p.name || '', lng: p.lng, lat: p.lat })),
    destinations: locations.value.map((l) => ({ name: l.name, lng: l.lng, lat: l.lat, date: l.date || '' })),
    todos: todos.value.map((t) => ({ title: t.title, date: t.dueDate || '', done: t.status === 'done' }))
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'travel-' + plan.replace(/[\\/:*?"<>|\s]+/g, '_') + '-' + todayStr() + '.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  store.showToast('已导出路线 JSON')
}

// 目的地 / 行程 / 笔记 / 预算都按当前计划隔离
const locations = computed(() => (live.value.locations || []).filter((x) => !x.deletedAt && inPlan(x)))
const mapPoints = computed(() => locations.value
  .filter((l) => typeof l.lat === 'number' && typeof l.lng === 'number')
  .map((l) => ({ id: l.id, lng: l.lng, lat: l.lat, name: l.name })))
const todos = computed(() => (live.value.tasks || []).filter((x) => !x.deletedAt && x.taskKind === 'todo' && inPlan(x)))
const notes = computed(() => (live.value.memos || []).filter((x) => !x.deletedAt && inPlan(x)))
const recs = computed(() => (live.value.ledger || []).filter((x) => !x.deletedAt && inPlan(x)))

const go = (path) => { location.hash = '#' + path }
// v3.1.4 地图 ↔ 目的地双向联动 + 预算环形图
const focusedPoint = ref(null)
const highlightedDest = ref(null)

function onPickPoint(p) {
  focusedPoint.value = p.id || p.name
  const l = locations.value.find((x) => String(x.id) === String(p.id))
  highlightedDest.value = l ? l.id : null
  store.showToast && store.showToast('定位到：' + (l ? l.name : p.name))
}
function focusDestLoc(id) {
  highlightedDest.value = id
  const l = locations.value.find((x) => String(x.id) === String(id))
  focusedPoint.value = l ? l.id : null
  // TileMapCanvas 无外部聚焦 API → 先标记高亮，后续如果加了 focus 再调
}

// 预算环形图：按 category 聚合（支出记负，收入记正）
const budgetGroups = computed(() => {
  const byCat = {}
  recs.value.forEach((r) => {
    const cat = (r.tags || []).find((x) => !String(x).startsWith('旅行')) || r.category || '其他'
    if (!byCat[cat]) byCat[cat] = 0
    byCat[cat] += (r.type === 'income' ? 1 : -1) * (Number(r.amount) || 0)
  })
  const colors = ['#E2A94F', '#6FB573', '#6FA5D8', '#9C85D6', '#D68E8E', '#8FD6C2', '#D6B08F', '#A8B7D6']
  return Object.entries(byCat).map(([cat, amt], i) => ({ cat, amt, color: colors[i % colors.length] }))
})
const budgetTotal = computed(() => budgetGroups.value.reduce((s, g) => s + g.amt, 0))
const budgetExpense = computed(() => budgetGroups.value.filter((g) => g.amt < 0).reduce((s, g) => s + Math.abs(g.amt), 0))
const budgetIncome = computed(() => budgetGroups.value.filter((g) => g.amt > 0).reduce((s, g) => s + g.amt, 0))

// 目的地 → 地图页聚焦（双向联动）
const openOnMap = (id) => { focusDestLoc(id); location.hash = '#/map?focus=' + encodeURIComponent(id) }

// ---- v3.2.11 地图底图切换（高德 / 世界街道图）与缩放（拖动平移由 TileMapCanvas 提供） ----
const basemap = ref(getBasemap())
const offBasemap = onBasemapChange((k) => { basemap.value = k })
onUnmounted(() => { try { offBasemap() } catch (e) { /* ignore */ } })
function pickBasemap(k) {
  basemap.value = setBasemap(k)
  const hit = MAP_BASEMAPS.find((b) => b.key === basemap.value)
  store.showToast && store.showToast('地图底图：' + (hit ? hit.label : basemap.value))
}
const tvZoom = ref(1)
function clampTvZoom(v) { return Math.max(1, Math.min(2.4, Math.round((Number(v) || 1) * 10) / 10)) }
const tvZoomPct = computed(() => Math.round(tvZoom.value * 100))

// ---- v3.1.5 路线：手绘折线 + 自动连线 + 导航 ----
function routeKeyFor(name) {
  return 'eo:travel:route:v1:' + (name ? encodeURIComponent(name) : 'default')
}
function routeKey() {
  return routeKeyFor(currentPlan.value)
}
function loadRoute() {
  try { const raw = localStorage.getItem(routeKey()); const arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : [] } catch (e) { return [] }
}
const route = ref(loadRoute())
const drawing = ref(false)
watch(route, (v) => { try { localStorage.setItem(routeKey(), JSON.stringify(v.slice(0, 200))) } catch (e) {} }, { deep: true })
// 切换计划时，路线也跟着切换
watch(currentPlan, () => { route.value = loadRoute(); drawing.value = false })

function toggleDraw() {
  drawing.value = !drawing.value
  if (drawing.value) store.showToast && store.showToast('手绘模式：在地图上单击追加路线点')
}
function onDrawPoint(p) {
  route.value = [...route.value, { lng: p.lng, lat: p.lat, name: '手绘点 ' + (route.value.length + 1) }]
}
function autoRoute() {
  const pts = mapPoints.value.map((p) => ({ lng: p.lng, lat: p.lat, name: p.name }))
  if (pts.length < 2) { store.showToast && store.showToast('至少需要 2 个目的地才能自动连线'); return }
  route.value = pts
  store.showToast && store.showToast('已按目的地顺序连成路线')
}
function undoRoute() {
  if (!route.value.length) return
  route.value = route.value.slice(0, -1)
}
function clearRoute() {
  route.value = []
  drawing.value = false
  store.showToast && store.showToast('已清空路线')
}
// 唤起导航（手机端直接拉起高德/系统导航；桌面打开高德网页路线规划）
function navTo(l) {
  if (!l || typeof l.lng !== 'number') return
  const name = encodeURIComponent(l.name || '目的地')
  const url = 'https://uri.amap.com/navigation?to=' + l.lng + ',' + l.lat + '&name=' + name +
    '&mode=car&policy=1&src=earthonline&coordinate=wgs84&callnative=1'
  try { window.open(url, '_blank', 'noopener') } catch (e) { location.hash = '#/map' }
}

// ---- 本页直接创建 ----
const tripDraft = reactive({ title: '', date: '' })
const destDraft = reactive({ name: '', busy: false })
const noteDraft = reactive({ title: '' })

function addTrip() {
  const title = tripDraft.title.trim()
  if (!title) return store.showToast('先写行程名称')
  const r = store.addTask({ title, taskKind: 'todo', category: 'todo', dueDate: tripDraft.date, tags: planTag.value })
  if (!r || !r.ok) return store.showToast((r && r.error) || '创建失败')
  tripDraft.title = ''
  tripDraft.date = ''
  store.showToast('已加入行程清单')
}
function addNote() {
  const title = noteDraft.title.trim()
  if (!title) return store.showToast('先写笔记标题')
  const r = store.addMemo({ title, markdown: '', tags: planTag.value })
  if (!r || !r.ok) return store.showToast((r && r.error) || '创建失败')
  noteDraft.title = ''
  store.showToast('已创建旅行笔记')
}
// 空地图快捷添加：点击推荐城市直接检索并落点
function quickDest(name) {
  if (destDraft.busy) return
  destDraft.name = name
  addDest()
}
// 目的地：名称 → Open-Meteo 地理编码拿坐标 → 写入足迹（与地图页同一数据源）
async function addDest() {
  const name = destDraft.name.trim()
  if (!name || destDraft.busy) return
  destDraft.busy = true
  try {
    const results = await cachedQuery('geo:v1:' + name.toLowerCase(), async () => {
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), 8000)
      try {
        const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=zh&format=json', { signal: ctl.signal })
        if (!r.ok) throw new Error('HTTP ' + r.status)
        const j = await r.json()
        return j.results || []
      } finally {
        clearTimeout(timer)
      }
    })
    const hit = results[0]
    if (!hit) { store.showToast('没找到这个地点，换个更完整的名称试试'); return }
    const res = store.addLocation({
      name: hit.name + (hit.country ? ' · ' + hit.country : ''),
      lat: hit.latitude,
      lng: hit.longitude,
      date: todayStr(),
      tags: planTag.value
    })
    if (!res || !res.ok) { store.showToast((res && res.error) || '保存失败'); return }
    destDraft.name = ''
    store.showToast('目的地已加入地图')
  } catch (e) {
    store.showToast('地点检索失败，请检查网络')
  } finally {
    destDraft.busy = false
  }
}
</script>

<template>
  <div class="tv">
    <header class="tv-head">
      <div class="tv-title"><span></span>旅行规划 <small>Trip Board</small></div>
      <div class="tv-hint">当前计划：{{ currentPlan || '默认计划' }} · 行程 / 目的地 / 笔记 / 预算各自独立</div>
    </header>

    <!-- 多计划切换：不同旅程互不混用 -->
    <div class="tv-plans">
      <button class="tv-plan" :class="{ on: !currentPlan }" @click="switchPlan('')">默认计划</button>
      <button v-for="p in allPlans" :key="p" class="tv-plan" :class="{ on: currentPlan === p }" @click="switchPlan(p)">{{ p }}</button>
      <span class="tv-plan-add">
        <input v-model="planDraft" placeholder="新建计划，如：关西七日" maxlength="20" @keydown.enter="addPlan" />
        <button class="tv-plan-btn" @click="addPlan">新建</button>
      </span>
      <span class="tv-plan-actions">
        <template v-if="renaming && currentPlan">
          <input v-model="renameDraft" maxlength="20" placeholder="新名称" @keydown.enter="applyRename" />
          <button class="tv-plan-btn" @click="applyRename">保存</button>
          <button class="tv-plan-act" @click="renaming = false">取消</button>
        </template>
        <template v-else>
          <template v-if="currentPlan">
            <button class="tv-plan-act" title="重命名当前计划并同步记录标签" @click="startRename">重命名</button>
            <button class="tv-plan-act" title="复制当前计划的全部记录" @click="duplicatePlan">复制</button>
            <button class="tv-plan-act danger" title="删除计划，记录移回默认计划" @click="removePlan">删除</button>
          </template>
          <button class="tv-plan-act" title="导出当前计划的路线 JSON" @click="exportRoute">导出路线</button>
        </template>
      </span>
    </div>

    <!-- 地图 × 行程：左右分栏（Obsidian DataDeck 看板+地图联动风格） -->
    <section class="tv-main">
      <div class="tv-map">
        <div class="tv-map__head">
          <h3><Icon name="map-pin" :size="15" /> 目的地地图 <span>{{ mapPoints.length }}</span></h3>
          <div class="tv-map__tools">
            <span class="tv-basemap" role="group" aria-label="地图底图">
              <button v-for="b in MAP_BASEMAPS" :key="b.key" class="tv-chip" :class="{ on: basemap === b.key }"
                :title="b.hint" @click="pickBasemap(b.key)">{{ b.label }}</button>
            </span>
            <button class="tv-chip" :class="{ on: drawing }" title="在地图上单击画路线" @click="toggleDraw">
              <Icon name="pen" :size="12" /> 手绘路线
            </button>
            <button class="tv-chip" title="按目的地顺序自动连线" @click="autoRoute"><Icon name="layers" :size="12" /> 自动连线</button>
            <button class="tv-chip" :disabled="!route.length" title="撤销上一个点" @click="undoRoute">撤销</button>
            <button class="tv-chip" :disabled="!route.length" title="清空路线" @click="clearRoute">清空</button>
          </div>
        </div>
        <div class="tv-map__canvas">
          <TileMapCanvas :points="mapPoints" :route="route" :drawing="drawing"
            :zoom="tvZoom" :interactive="true" @pick="onPickPoint" @draw="onDrawPoint" @zoom="tvZoom = clampTvZoom($event)" />
          <div v-if="!mapPoints.length" class="tv-map__empty">
            <Icon name="globe" :size="26" />
            <span>还没有目的地。在下方输入城市，会自动在地图上落点。</span>
            <div class="tv-quick">
              <button v-for="c in ['京都', '大理', '冰岛', '巴黎']" :key="c" :disabled="destDraft.busy" @click="quickDest(c)">{{ c }}</button>
            </div>
          </div>
          <div class="tv-zoom" role="group" aria-label="地图缩放">
            <button title="放大" aria-label="放大地图" :disabled="tvZoom >= 2.4" @click="tvZoom = clampTvZoom(tvZoom + 0.2)">+</button>
            <button title="缩小" aria-label="缩小地图" :disabled="tvZoom <= 1" @click="tvZoom = clampTvZoom(tvZoom - 0.2)">−</button>
            <button class="tv-zoom__pct" title="重置缩放" @click="tvZoom = 1">{{ tvZoomPct }}%</button>
          </div>
          <div v-if="drawing" class="tv-draw-tip">手绘中：单击地图加点，拖拽仍可平移</div>
        </div>
        <div class="tv-dest-add">
          <input v-model="destDraft.name" placeholder="输入城市 / 地点，如：京都、冰岛" maxlength="40" @keydown.enter="addDest" />
          <button class="btn" :disabled="destDraft.busy" @click="addDest">{{ destDraft.busy ? '检索中…' : '加入目的地' }}</button>
        </div>
      </div>

      <!-- 右侧：行程安排为主，其余（目的地/预算/笔记/照片）整合在同一栏 -->
      <aside class="tv-right">
        <section class="tv-sec tv-sec--side">
          <h3>行程清单 <span>{{ todos.length }}</span></h3>
          <div v-if="todos.length" class="tv-side-list">
            <div v-for="t in todos" :key="t.id" class="tv-row">
              <span class="tv-check" :class="{ done: t.status === 'done' }"><Icon v-if="t.status === 'done'" name="check" :size="11" /></span>
              <b>{{ t.title }}</b><small>{{ (t.dueDate || '').slice(5) || '待定' }}</small>
            </div>
          </div>
          <div v-else class="tv-guide"><Icon name="tasks" :size="15" /><span>还没有行程，直接在这里加一条</span></div>
          <div class="tv-add">
            <input v-model="tripDraft.title" placeholder="行程，如：清水寺看夜枫" maxlength="40" @keydown.enter="addTrip" />
            <input v-model="tripDraft.date" type="date" class="tv-date" />
            <button class="btn sm" @click="addTrip">添加</button>
          </div>
        </section>

        <section class="tv-sec">
          <h3>目的地 <span>{{ locations.length }}</span></h3>
          <div v-if="locations.length">
            <div v-for="l in locations" :key="l.id" class="tv-row tv-row--link" :class="{ on: highlightedDest === l.id }" title="在地图中定位" @click="focusDestLoc(l.id)">
              <Icon name="map" :size="13" /><b>{{ l.name }}</b><small>{{ l.date || '' }}</small>
              <button class="tv-nav" title="唤起导航" @click.stop="navTo(l)"><Icon name="location" :size="12" /> 导航</button>
            </div>
          </div>
          <div v-else class="tv-guide"><Icon name="map" :size="15" /><span>上方输入城市即可创建，地图会同步落点</span></div>
        </section>

        <section class="tv-sec">
          <h3>预算 <span>{{ recs.length }} 笔</span></h3>
          <div v-if="budgetGroups.length" class="tv-budget">
            <svg class="tv-ring" viewBox="0 0 36 36">
              <circle v-for="(g, i) in budgetGroups" :key="g.cat + i" cx="18" cy="18" r="15.9"
                fill="none" :stroke="g.color" stroke-width="3.6"
                :stroke-dasharray="Math.max(0.1, Math.abs(g.amt) / Math.max(1, budgetGroups.reduce((s, x) => s + Math.abs(x.amt), 0)) * 100) + ' 100'"
                :stroke-dashoffset="-budgetGroups.slice(0, i).reduce((s, x) => s + Math.abs(x.amt), 0) / Math.max(1, budgetGroups.reduce((s, x) => s + Math.abs(x.amt), 0)) * 100"
                transform="rotate(-90 18 18)" />
              <text x="18" y="18.5" text-anchor="middle" font-size="6.5" font-weight="700" fill="currentColor">{{ Math.round(budgetTotal) }}</text>
              <text x="18" y="22.5" text-anchor="middle" font-size="3.5" fill="var(--eo-ink-faint)">合计</text>
            </svg>
            <div class="tv-ring-legend">
              <div v-for="g in budgetGroups" :key="g.cat" class="tv-ring-item">
                <i :style="{ background: g.color }"></i>
                <b>{{ g.cat }}</b><small>{{ g.amt > 0 ? '+' : '' }}{{ g.amt }}</small>
              </div>
            </div>
            <div class="tv-budget-summary">
              <span>收入 ¥{{ budgetIncome }}</span>
              <span>支出 ¥{{ budgetExpense }}</span>
              <b :class="{ pos: budgetTotal >= 0, neg: budgetTotal < 0 }">结余 ¥{{ budgetTotal }}</b>
            </div>
          </div>
          <div v-else class="tv-guide"><Icon name="wallet" :size="15" /><span>记账时加「旅行」标签即汇总到这里</span><button @click="go('/ledger')">去记账</button></div>
        </section>

        <section class="tv-sec">
          <h3>旅行笔记 <span>{{ notes.length }}</span></h3>
          <div v-if="notes.length">
            <div v-for="m in notes" :key="m.id" class="tv-row"><Icon name="note" :size="13" /><b>{{ m.title }}</b><small>{{ (m.date || m.createdAt || '').slice(5) }}</small></div>
          </div>
          <div v-else class="tv-guide"><Icon name="note" :size="15" /><span>还没有旅行笔记，直接在这里起个标题</span></div>
          <div class="tv-add">
            <input v-model="noteDraft.title" placeholder="笔记标题，如：关西七日" maxlength="40" @keydown.enter="addNote" />
            <button class="btn sm" @click="addNote">记一笔</button>
          </div>
        </section>

      </aside>
    </section>
  </div>
</template>

<style scoped>
.tv { min-height: 100%; background: var(--eo-bg); color: var(--eo-ink); font-family: inherit; padding: 22px clamp(20px, 4vw, 56px) 32px; }
.tv-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.tv-title { font-size: 24px; font-weight: 600; display: flex; align-items: center; gap: 10px; }
.tv-title span { width: 8px; height: 8px; border-radius: 50%; background: var(--eo-primary); box-shadow: 0 0 12px var(--eo-primary); }
.tv-title small { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.tv-hint { font-size: 12px; color: var(--eo-ink-faint); }

/* 多计划切换 */
.tv-plans { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.tv-plan { border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; padding: 6px 14px; border-radius: 999px; cursor: pointer; transition: border-color .16s ease, color .16s ease, background .16s ease; }
.tv-plan:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.tv-plan.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.tv-plan-add { display: inline-flex; align-items: center; gap: 6px; margin-left: 4px; }
.tv-plan-add input { width: 180px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); border-radius: 999px; padding: 6px 12px; font-size: 12px; outline: none; }
.tv-plan-add input:focus { border-color: var(--eo-primary); }
.tv-plan-btn { border: 0; border-radius: 999px; background: var(--eo-chip); color: var(--eo-primary-deep); font-size: 12px; font-weight: 700; padding: 6px 12px; cursor: pointer; }
.tv-plan-btn:hover { background: var(--eo-primary); color: #fff; }
.tv-plan-actions { display: inline-flex; align-items: center; gap: 6px; margin-left: 6px; padding-left: 10px; border-left: 1px solid var(--eo-glass-border); }
.tv-plan-actions input { width: 150px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); border-radius: 999px; padding: 6px 12px; font-size: 12px; outline: none; }
.tv-plan-actions input:focus { border-color: var(--eo-primary); }
.tv-plan-act {
  border: 1px solid var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft);
  font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer;
  transition: border-color .16s ease, color .16s ease, background .16s ease;
}
.tv-plan-act:hover { border-color: var(--eo-primary); color: var(--eo-primary); }
.tv-plan-act.danger:hover { border-color: #C97C72; color: #C97C72; }
/* v3.2.4 去掉顶部统计与中间空态块：计划栏后直接进入地图 × 行程，主体按视口高度铺满 */
.tv-main { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(300px, 1fr); gap: 20px; margin-top: 18px; align-items: stretch; height: clamp(520px, calc(100vh - 178px), 860px); }

.tv-map { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 16px; padding: 14px 16px; box-shadow: var(--eo-shadow-soft); display: flex; flex-direction: column; gap: 10px; height: 100%; min-height: 0; }
.tv-right { display: flex; flex-direction: column; gap: 14px; height: 100%; max-height: none; overflow-y: auto; padding-right: 4px; min-height: 0; }
.tv-map__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.tv-map__head h3 { font-size: 15px; font-weight: 600; margin: 0; display: flex; align-items: center; gap: 8px; }
.tv-map__head h3 span { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.tv-link { display: inline-flex; align-items: center; gap: 4px; border: 0; background: var(--eo-chip); color: var(--eo-primary); font-size: 11.5px; padding: 6px 11px; border-radius: 999px; cursor: pointer; }
/* v3.1.5 路线工具条 */
.tv-map__tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tv-chip {
  display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--eo-glass-border);
  background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11px; font-weight: 600;
  padding: 5px 10px; border-radius: 999px; cursor: pointer; transition: all .18s ease;
}
.tv-chip:hover:not(:disabled) { border-color: var(--eo-primary); color: var(--eo-primary); }
.tv-chip.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.tv-chip:disabled { opacity: .45; cursor: default; }
.tv-draw-tip {
  position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%);
  background: rgba(28,28,30,.78); color: #fff; font-size: 10.5px; padding: 4px 10px;
  border-radius: 999px; pointer-events: none; white-space: nowrap;
}
.tv-nav {
  display: inline-flex; align-items: center; gap: 3px; border: 0; background: transparent;
  color: var(--eo-primary); font-size: 10.5px; font-weight: 600; padding: 3px 8px;
  border-radius: 999px; cursor: pointer; margin-left: 4px;
}
.tv-nav:hover { background: var(--eo-chip); }
/* v3.2.11 预算环：之前缺少尺寸约束导致 SVG 撑满整栏，这里固定为 96px 圆环 + 右侧图例 + 底部汇总 */
.tv-budget { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.tv-ring { width: 96px; height: 96px; flex: none; display: block; color: var(--eo-ink); }
.tv-ring text { font-family: inherit; }
.tv-ring-legend { flex: 1; min-width: 130px; display: flex; flex-direction: column; gap: 6px; }
.tv-ring-item { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--eo-ink-soft); min-width: 0; }
.tv-ring-item i { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.tv-ring-item b { flex: 1; min-width: 0; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tv-ring-item small { flex: none; color: var(--eo-ink-faint); font-variant-numeric: tabular-nums; }
.tv-budget-summary { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; padding-top: 10px; border-top: 1px dashed var(--eo-glass-border); font-size: 11.5px; color: var(--eo-ink-soft); }
.tv-budget-summary b { margin-left: auto; font-size: 12.5px; }
.tv-budget-summary b.pos { color: #3c7a3c; }
.tv-budget-summary b.neg { color: #b34a43; }
.tv-map__canvas { flex: 1; width: 100%; min-height: 240px; border-radius: 12px; overflow: hidden; border: 1px solid var(--eo-glass-border); background: var(--eo-chip); position: relative; }
/* 无点位时：半透明提示层叠在地图上，地图仍可拖动 / 缩放 / 看底图 */
.tv-map__empty {
  position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; color: var(--eo-ink-soft); font-size: 12px; text-align: center; padding: 12px 20px; pointer-events: none;
  background: color-mix(in srgb, var(--eo-bg) 58%, transparent);
}
.tv-map__empty > * { pointer-events: none; }
.tv-map__empty .tv-quick, .tv-map__empty .tv-quick button { pointer-events: auto; }
/* v3.2.11 缩放控件 */
.tv-zoom { position: absolute; right: 10px; bottom: 10px; z-index: 3; display: flex; flex-direction: column; gap: 4px; }
.tv-zoom button {
  width: 32px; height: 32px; border-radius: 9px; border: 1px solid var(--eo-glass-border);
  background: var(--eo-surface); color: var(--eo-ink); font-size: 16px; font-weight: 600; line-height: 1;
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-family: inherit;
  box-shadow: var(--eo-shadow-soft); transition: border-color .16s ease, color .16s ease;
}
.tv-zoom button:hover:not(:disabled) { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.tv-zoom button:disabled { opacity: .45; cursor: default; }
.tv-zoom .tv-zoom__pct { font-size: 9.5px; font-weight: 700; height: 26px; }
.tv-basemap { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tv-quick { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 4px; }
.tv-quick button {
  border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft);
  font-size: 11.5px; font-weight: 600; padding: 4px 12px; border-radius: 999px; cursor: pointer; font-family: inherit;
  transition: border-color .16s ease, color .16s ease, background .16s ease;
}
.tv-quick button:hover:not(:disabled) { border-color: var(--eo-primary); color: var(--eo-primary-deep); background: var(--eo-chip); }
.tv-quick button:disabled { opacity: .5; cursor: default; }
.tv-dest-add { display: flex; gap: 8px; }
.tv-dest-add input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); border-radius: 10px; padding: 9px 12px; font-size: 12.5px; outline: none; }
.tv-dest-add input:focus { border-color: var(--eo-primary); }

.tv-sec--side { padding-bottom: 14px; }
.tv-sec--side .tv-side-list { max-height: 200px; overflow-y: auto; }

.tv-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; }
.tv-sec { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 16px; padding: 18px; min-width: 0; box-shadow: var(--eo-shadow-soft); }
.tv-sec.tv-wide { grid-column: 1/-1; }
.tv-sec h3 { font-size: 16px; font-weight: 600; margin: 0 0 14px; display: flex; align-items: center; gap: 8px; }
.tv-sec h3 span { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.tv-row { display: flex; align-items: center; gap: 9px; padding: 9px 0; border-bottom: 1px solid var(--eo-glass-border); font-size: 12px; }
.tv-row b { flex: 1; font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tv-row small { color: var(--eo-ink-faint); flex: 0 0 auto; }
.tv-row--link { cursor: pointer; border-radius: 8px; padding-left: 6px; padding-right: 6px; }
.tv-row--link:hover { background: var(--eo-chip); }
.tv-row__go { color: var(--eo-ink-faint); flex: 0 0 auto; }
.tv-check { width: 15px; height: 15px; border: 1px solid var(--eo-glass-border); border-radius: 50%; flex: 0 0 auto; display: flex; align-items: center; justify-content: center; }
.tv-check.done { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.tv-photos { display: flex; flex-wrap: wrap; gap: 8px; }
.tv-photos img { width: 72px; height: 72px; object-fit: cover; border-radius: 9px; border: 1px solid var(--eo-glass-border); }
.tv-guide { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--eo-ink-soft); font-size: 12px; padding: 16px 12px; border: 1px dashed var(--eo-glass-border); border-radius: 10px; background: var(--eo-glass); }
.tv-guide span { flex: 1; min-width: 130px; }
.tv-guide button { border: 0; background: var(--eo-chip); color: var(--eo-primary); font-size: 11px; padding: 5px 10px; border-radius: 7px; cursor: pointer; }
.tv-add { display: flex; gap: 8px; margin-top: 12px; }
.tv-add input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); border-radius: 9px; padding: 8px 10px; font-size: 12px; outline: none; }
.tv-add input:focus { border-color: var(--eo-primary); }
.tv-add .tv-date { flex: 0 0 130px; }
@media (max-width: 860px) {
  .tv-main { grid-template-columns: 1fr; height: auto; }
  .tv-grid { grid-template-columns: 1fr; }
  .tv-right { height: auto; max-height: none; overflow: visible; }
  .tv-map { height: auto; }
  .tv-map__canvas { flex: none; aspect-ratio: 4 / 3; min-height: 240px; }
}
</style>
