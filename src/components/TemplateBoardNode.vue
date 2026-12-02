<script setup>
// v3.1.2 模板专用看板：按 B站 Obsidian+HiLighter 书架/媒体库/旅行看板复刻。
// 结构复刻，配色沿用 EarthOnline 暖白/黛蓝，不照搬外部深色主题。
// 不新增持久字段：进度/状态/评分用 tags 表达（如 进度:60 / 在读 / 评分:9）。
import { computed, ref } from 'vue'
import { useAppStore } from '../stores/app.js'
import { usePreview } from '../stores/preview.js'
import Icon from './Icon.vue'

const props = defineProps({
  mode: { type: String, default: 'bookshelf' }, // bookshelf | media | travel
  compact: { type: Boolean, default: false },
  full: { type: Boolean, default: false } // v3.1.2 整页视图：放大排版，无卡片壳
})
const store = useAppStore()
const preview = usePreview()
const sel = ref('全部')

const lists = computed(() => store.live || store.data || {})
function tagVal(rec, prefix) {
  const t = (rec.tags || []).find((x) => String(x).startsWith(prefix))
  if (!t) return null
  const v = String(t).slice(prefix.length).trim()
  return v === '' ? true : v
}
function progressOf(rec) {
  const v = tagVal(rec, '进度:')
  const n = Number(String(v || '').replace('%', ''))
  return Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n)) : null
}
function statusOf(rec) {
  return tagVal(rec, '状态:') || (rec.tags || []).find((x) => ['想读', '在读', '已读', '想看', '在看', '看过', '想玩', '在玩', '玩过', '计划中', '进行中', '已完成'].includes(x)) || ''
}
function ratingOf(rec) { return tagVal(rec, '评分:') }

// 收藏按分类标签分组（视频里的 图书/电视剧/电影/动漫/游戏）
const cats = computed(() => {
  const set = new Set()
  ;(lists.value.collections || []).filter((x) => !x.deletedAt).forEach((c) => (c.tags || []).forEach((t) => {
    if (!String(t).startsWith('进度:') && !String(t).startsWith('评分:') && !String(t).startsWith('状态:')) set.add(t)
  }))
  return ['全部', ...Array.from(set).slice(0, 8)]
})
const filtered = computed(() => {
  const all = (lists.value.collections || []).filter((x) => !x.deletedAt)
  return sel.value === '全部' ? all : all.filter((c) => (c.tags || []).includes(sel.value))
})
const stats = computed(() => {
  const all = (lists.value.collections || []).filter((x) => !x.deletedAt)
  const doing = all.filter((c) => { const p = progressOf(c); return p !== null && p > 0 && p < 100 })
  const rated = all.map(ratingOf).filter((x) => x !== null && x !== true && Number(x) > 0).map(Number)
  return {
    total: all.length,
    cats: cats.value.length - 1,
    doing: doing.length,
    avg: rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : '—'
  }
})
const sections = computed(() => {
  const all = (lists.value.collections || []).filter((x) => !x.deletedAt)
  const st = (x) => String(statusOf(x) || '')
  return {
    recent: all.slice(0, 6),
    todo: all.filter((x) => /想|待/.test(st(x))).slice(0, 6),
    doing: all.filter((x) => /在|进行/.test(st(x)) || (progressOf(x) > 0 && progressOf(x) < 100)).slice(0, 6)
  }
})
const notes = computed(() => (lists.value.memos || []).filter((x) => !x.deletedAt).slice(0, 5))
const todos = computed(() => (lists.value.tasks || []).filter((x) => !x.deletedAt && x.taskKind === 'todo').slice(0, 6))
const recs = computed(() => (((lists.value.ledger || {}).records) || []).filter((x) => !x.deletedAt).slice(0, 6))
const photos = computed(() => (lists.value.photos || []).filter((x) => !x.deletedAt).slice(0, 8))
const locationCount = computed(() => (lists.value.locations || []).length)

function open(c) {
  if (!c) return
  const u = c.linkUrl || c.url || ''
  if (/^https?:\/\//i.test(u)) { try { window.open(u, '_blank', 'noopener') } catch (e) {} ; return }
  try { preview.open('collection', c.id) } catch (e) {}
}
const initial = (t) => String(t || '?').slice(0, 1)
</script>

<template>
  <div class="tb" :class="['tb-' + mode, { 'tb-compact': compact, 'tb-full': full }]">
    <!-- HiLighter 书架：统计栏 + 分类 + 封面卡片网格（封面/进度条/作者） -->
    <template v-if="mode === 'bookshelf'">
      <div class="tb-stat">
        <div><b>{{ stats.total }}</b><span>全部藏书</span></div>
        <div><b>{{ stats.cats }}</b><span>分类</span></div>
        <div><b>{{ stats.doing }}</b><span>在读</span></div>
        <div><b>{{ stats.avg }}</b><span>平均评分</span></div>
      </div>
      <div class="tb-tabs">
        <button v-for="c in cats" :key="c" :class="{ on: sel === c }" @pointerdown.stop @click.stop="sel = c">{{ c }}</button>
      </div>
      <div class="tb-grid">
        <button v-for="c in filtered" :key="c.id" class="tb-book" :title="c.title" @pointerdown.stop @click.stop="open(c)">
          <span class="tb-cover">
            <img v-if="c.cover && /^data:image\//i.test(c.cover)" :src="c.cover" loading="lazy" decoding="async" :alt="c.title" />
            <b v-else>{{ initial(c.title) }}</b>
            <i v-if="progressOf(c) !== null" class="tb-prog"><em :style="{ width: progressOf(c) + '%' }"></em></i>
          </span>
          <span class="tb-book-title">{{ c.title }}</span>
          <span class="tb-book-meta">{{ statusOf(c) || (c.tags || []).slice(0, 2).join(' · ') || '未分类' }}<i v-if="ratingOf(c)"> · {{ ratingOf(c) }}分</i></span>
        </button>
        <div v-if="!filtered.length" class="tb-empty">把书加入「书」等标签，封面墙会自动显示</div>
      </div>
    </template>

    <!-- 媒体库看板：统计 + 分类 + 最近加入/待体验/正在进行 + 进度条 -->
    <template v-else-if="mode === 'media'">
      <div class="tb-stat tb-stat--dark">
        <div><b>{{ stats.total }}</b><span>全部条目</span></div>
        <div><b>{{ stats.cats }}</b><span>分类</span></div>
        <div><b>{{ stats.doing }}</b><span>正在进行</span></div>
        <div><b>{{ stats.avg }}</b><span>平均评分</span></div>
      </div>
      <div class="tb-tabs">
        <button v-for="c in cats" :key="c" :class="{ on: sel === c }" @pointerdown.stop @click.stop="sel = c">{{ c }}</button>
      </div>
      <div class="tb-cols">
        <div class="tb-col">
          <div class="tb-col-h">最近加入 <span>{{ sections.recent.length }}</span></div>
          <div v-for="c in sections.recent" :key="c.id" class="tb-media-item" @pointerdown.stop @click.stop="open(c)">
            <span class="tb-media-cover"><img v-if="c.cover" :src="c.cover" loading="lazy" decoding="async" alt="" /><b v-else>{{ initial(c.title) }}</b></span>
            <span class="tb-media-info"><b>{{ c.title }}</b><small>{{ (c.tags || []).slice(0, 2).join(' · ') || '未分类' }}</small></span>
          </div>
        </div>
        <div class="tb-col">
          <div class="tb-col-h">待体验 <span>{{ sections.todo.length }}</span></div>
          <div v-for="c in sections.todo" :key="c.id" class="tb-media-item" @pointerdown.stop @click.stop="open(c)">
            <span class="tb-media-cover"><img v-if="c.cover" :src="c.cover" loading="lazy" decoding="async" alt="" /><b v-else>{{ initial(c.title) }}</b></span>
            <span class="tb-media-info"><b>{{ c.title }}</b><small>{{ statusOf(c) || '待体验' }}</small></span>
          </div>
          <div v-if="!sections.todo.length" class="tb-empty sm">给条目加「想看」标签</div>
        </div>
        <div class="tb-col tb-col--doing">
          <div class="tb-col-h">正在进行 <span>{{ sections.doing.length }}</span></div>
          <div v-for="c in sections.doing" :key="c.id" class="tb-doing-item" @pointerdown.stop @click.stop="open(c)">
            <b>{{ c.title }}</b>
            <span class="tb-line"><em :style="{ width: (progressOf(c) || 10) + '%' }"></em></span>
            <small>{{ progressOf(c) !== null ? progressOf(c) + '%' : statusOf(c) || '进行中' }}</small>
          </div>
          <div v-if="!sections.doing.length" class="tb-empty sm">给条目加「在看/在玩」或「进度:N」标签</div>
        </div>
      </div>
    </template>

    <!-- 旅行看板：统计 + 分区（行程/地图/预算/照片/笔记） -->
    <template v-else>
      <div class="tb-stat">
        <div><b>{{ todos.length }}</b><span>行程项</span></div>
        <div><b>{{ locationCount }}</b><span>目的地</span></div>
        <div><b>{{ recs.length }}</b><span>花销记录</span></div>
        <div><b>{{ photos.length }}</b><span>照片</span></div>
      </div>
      <div class="tb-travel-grid">
        <div class="tb-travel-sec">
          <div class="tb-col-h">行程清单</div>
          <div v-for="t in todos" :key="t.id" class="tb-travel-row"><span :class="{ done: t.status === 'done' }">{{ t.title }}</span><small>{{ (t.dueDate || '').slice(5) || '待定' }}</small></div>
          <div v-if="!todos.length" class="tb-empty sm">在 Todo 页加「旅行」标签</div>
        </div>
        <div class="tb-travel-sec">
          <div class="tb-col-h">旅行笔记</div>
          <div v-for="m in notes" :key="m.id" class="tb-travel-row"><span>{{ m.title }}</span><small>{{ (m.date || m.createdAt || '').slice(5) }}</small></div>
          <div v-if="!notes.length" class="tb-empty sm">笔记加「旅行」标签</div>
        </div>
        <div class="tb-travel-sec">
          <div class="tb-col-h">预算</div>
          <div v-for="r in recs" :key="r.id" class="tb-travel-row"><span>{{ (r.tags || []).join(' ') || r.category || '支出' }}</span><small>{{ r.amount }}</small></div>
          <div v-if="!recs.length" class="tb-empty sm">账本加「旅行」标签</div>
        </div>
        <div class="tb-travel-sec">
          <div class="tb-col-h">旅途照片</div>
          <div class="tb-photo-row">
            <img v-for="p in photos" :key="p.id" :src="p.dataUrl" loading="lazy" decoding="async" :alt="p.name" />
          </div>
          <div v-if="!photos.length" class="tb-empty sm">相册加「旅行」标签</div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tb { display: flex; flex-direction: column; gap: 10px; width: 100%; height: 100%; overflow: auto; padding: 10px 12px 14px; box-sizing: border-box; font-size: 12px; color: var(--eo-ink); }
.tb-stat { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.tb-stat > div { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 4px; border-radius: 10px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); }
.tb-stat b { font-size: 18px; font-weight: 600; color: var(--eo-primary); }
.tb-stat span { font-size: 10px; color: var(--eo-ink-soft); }
.tb-stat--dark > div { background: var(--eo-glass); border-color: var(--eo-glass-border); }
.tb-stat--dark b { color: var(--eo-primary); }
.tb-stat--dark span { color: var(--eo-ink-soft); }
.tb-tabs { display: flex; flex-wrap: wrap; gap: 5px; }
.tb-tabs button { border: 1px solid var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft); font-size: 11px; padding: 4px 10px; border-radius: 999px; cursor: pointer; }
.tb-tabs button.on, .tb-tabs button:hover { background: var(--eo-primary); color: var(--eo-bg); border-color: var(--eo-primary); }
.tb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 10px; align-content: start; }
.tb-book { display: flex; flex-direction: column; gap: 4px; background: transparent; border: 0; padding: 0; text-align: left; cursor: pointer; color: inherit; }
.tb-cover { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 3 / 4; border-radius: 6px; overflow: hidden; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); box-shadow: 0 4px 10px -6px rgba(44,44,44,.3); }
.tb-cover img { width: 100%; height: 100%; object-fit: cover; }
.tb-cover b { font-size: 22px; font-weight: 600; color: var(--eo-primary-deep); }
.tb-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(44,44,44,.16); }
.tb-prog em { display: block; height: 100%; background: #7E9A7E; }
.tb-book-title { font-size: 11px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb-book-meta { font-size: 10px; color: var(--eo-ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb-cols { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 10px; }
.tb-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.tb-col-h { font-size: 12px; font-weight: 600; padding-bottom: 4px; border-bottom: 1px solid var(--eo-glass-border); display: flex; justify-content: space-between; }
.tb-col-h span { color: var(--eo-ink-soft); font-weight: 400; }
.tb-media-item { display: flex; gap: 6px; align-items: center; cursor: pointer; min-width: 0; }
.tb-media-cover { flex: 0 0 30px; width: 30px; height: 42px; border-radius: 4px; overflow: hidden; background: var(--eo-glass); display: flex; align-items: center; justify-content: center; }
.tb-media-cover img { width: 100%; height: 100%; object-fit: cover; }
.tb-media-cover b { font-size: 12px; }
.tb-media-info { min-width: 0; display: flex; flex-direction: column; }
.tb-media-info b { font-size: 11px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb-media-info small { font-size: 9px; color: var(--eo-ink-soft); }
.tb-doing-item { display: flex; flex-direction: column; gap: 3px; cursor: pointer; }
.tb-doing-item b { font-size: 11px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb-line { display: block; height: 5px; border-radius: 999px; background: var(--eo-chip); overflow: hidden; }
.tb-line em { display: block; height: 100%; background: var(--eo-primary-deep); }
.tb-doing-item small { font-size: 9px; color: var(--eo-ink-soft); }
.tb-travel-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.tb-travel-sec { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.tb-travel-row { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; padding: 3px 0; border-bottom: 1px dashed var(--eo-glass-border); }
.tb-travel-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tb-travel-row span.done { opacity: .5; text-decoration: line-through; }
.tb-travel-row small { color: var(--eo-ink-soft); flex: 0 0 auto; }
.tb-photo-row { display: flex; flex-wrap: wrap; gap: 4px; }
.tb-photo-row img { width: 38px; height: 38px; object-fit: cover; border-radius: 4px; }
.tb-empty { font-size: 11px; color: var(--eo-ink-soft); padding: 18px 6px; text-align: center; }
.tb-empty.sm { padding: 8px 2px; font-size: 10px; }
.tb-compact .tb-stat b { font-size: 14px; }
/* v3.1.2 整页视图：无卡片壳，放大到接近 HiLighter / Obsidian 媒体库截图的信息层级 */
.tb-full { height: 100%; padding: 28px clamp(24px, 5vw, 72px) 48px; gap: 20px; font-size: 14px; max-width: 1600px; margin: 0 auto; }
.tb-full .tb-stat { gap: 14px; }
.tb-full .tb-stat > div { padding: 16px 12px; border-radius: 14px; }
.tb-full .tb-stat b { font-size: 30px; }
.tb-full .tb-stat span { font-size: 12px; }
.tb-full .tb-tabs { gap: 8px; }
.tb-full .tb-tabs button { font-size: 13px; padding: 7px 16px; }
.tb-full .tb-grid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 18px; }
.tb-full .tb-book-title { font-size: 14px; }
.tb-full .tb-book-meta { font-size: 12px; }
.tb-full .tb-cover b { font-size: 38px; }
.tb-full .tb-prog { height: 5px; }
.tb-full .tb-cols { grid-template-columns: 1.4fr 1fr 1fr; gap: 20px; }
.tb-full .tb-col-h { font-size: 16px; padding-bottom: 8px; }
.tb-full .tb-media-cover { flex-basis: 46px; width: 46px; height: 64px; }
.tb-full .tb-media-info b { font-size: 13px; }
.tb-full .tb-media-info small { font-size: 11px; }
.tb-full .tb-doing-item b { font-size: 13px; }
.tb-full .tb-line { height: 7px; }
.tb-full .tb-travel-grid { grid-template-columns: repeat(2, 1fr); gap: 18px; }
.tb-full .tb-travel-row { font-size: 13px; padding: 6px 0; }
.tb-full .tb-photo-row img { width: 54px; height: 54px; }
.tb-full .tb-empty { font-size: 13px; padding: 28px 8px; }
</style>
