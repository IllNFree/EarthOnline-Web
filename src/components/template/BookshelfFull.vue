<script setup>
// v3.2.0 书库：封面墙 + 列表双视图、想读/在读/已读/搁置、评分/年份/类型/页码/书摘/日志、
// 在线添加（iTunes / Google Books / Open Library）、链接导入补全、CSV 导入、Markdown/JSON 导出、年度回顾。
// 数据仍用 collections：新字段结构化存储并同步回 tags，旧存档完全兼容。
import { computed, ref, reactive, watch } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { usePreview } from '../../stores/preview.js'
import { isBook } from '../../lib/kinds.js'
import { devBooks } from '../../lib/devSamples.js'
import { searchOnline } from '../../lib/onlineMedia.js'
import { coverUrlFor, coverFallback } from '../../lib/onlineCache.js'
import { fetchProductMeta } from '../../lib/cover.js'
import { BOOK_STATUS, statusOf, progressOf, ratingOf, creatorOf, yearOf, genresOf, categoryOf, isFavorite, tagVal } from '../../lib/library.js'
import Icon from '../Icon.vue'
import EmptyState from '../EmptyState.vue'
import LibraryDetail from '../LibraryDetail.vue'
import AnnualReview from '../AnnualReview.vue'

const store = useAppStore()
const preview = usePreview()
const tab = ref('全部')
const sortBy = ref('最近加入')
const view = ref('wall')
const kw = ref('')
const cat = ref('全部')
const tabs = ['全部', ...BOOK_STATUS]

const real = computed(() => (store.live?.collections || []).filter((x) => !x.deletedAt && isBook(x)))
const usingSamples = computed(() => !real.value.length && import.meta.env.DEV)
const all = computed(() => (usingSamples.value ? devBooks() : real.value))

const fmtOf = (rec) => String(tagVal(rec, '格式:') || 'EPUB').toUpperCase()
const coverOf = (rec) => {
  const u = String(rec.cover || '')
  if (!/^(data:image\/|https?:)/i.test(u)) return ''
  return /^data:image\//i.test(u) ? u : coverUrlFor(u, 400)
}
const initial = (t) => String(t || '书').slice(0, 1)
const pctOf = (rec) => progressOf(rec)
const categories = computed(() => {
  const set = new Set()
  let hasNone = false
  all.value.forEach((x) => { const c = categoryOf(x); if (c) set.add(c); else hasNone = true })
  const arr = Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'))
  if (hasNone) arr.push('未分类')
  return arr
})

const books = computed(() => {
  let list = all.value
  if (tab.value === '想读') list = list.filter((x) => statusOf(x) === '想读' || (statusOf(x) === '' && pctOf(x) === 0))
  else if (tab.value === '在读') list = list.filter((x) => { const p = pctOf(x); return statusOf(x) === '在读' || (statusOf(x) === '' && p > 0 && p < 100) })
  else if (tab.value === '已读') list = list.filter((x) => statusOf(x) === '已读' || pctOf(x) >= 100)
  else if (tab.value === '搁置') list = list.filter((x) => statusOf(x) === '搁置')
  if (cat.value === '未分类') list = list.filter((x) => !categoryOf(x))
  else if (cat.value !== '全部') list = list.filter((x) => categoryOf(x) === cat.value)
  if (kw.value.trim()) {
    const q = kw.value.trim().toLowerCase()
    list = list.filter((x) => [x.title, creatorOf(x), categoryOf(x), x.year, x.publisher, x.series, ...(genresOf(x) || [])].join(' ').toLowerCase().includes(q))
  }
  const arr = list.slice()
  if (sortBy.value === '书名') arr.sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-CN'))
  else if (sortBy.value === '进度') arr.sort((a, b) => pctOf(b) - pctOf(a))
  else if (sortBy.value === '评分') arr.sort((a, b) => (ratingOf(b) || 0) - (ratingOf(a) || 0))
  else if (sortBy.value === '年份') arr.sort((a, b) => String(yearOf(b)).localeCompare(String(yearOf(a))))
  else if (sortBy.value === '作者') arr.sort((a, b) => creatorOf(a).localeCompare(creatorOf(b), 'zh-CN'))
  else arr.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return arr
})
const stats = computed(() => {
  const list = all.value
  const doing = list.filter((x) => { const p = pctOf(x); return statusOf(x) === '在读' || (p > 0 && p < 100) }).length
  const done = list.filter((x) => statusOf(x) === '已读' || pctOf(x) >= 100).length
  const rates = list.map(ratingOf).filter((v) => v !== null)
  return {
    total: list.length, doing, done,
    avg: rates.length ? (rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(1) : '—'
  }
})

// 长列表分批渲染：首屏 24 本，其余「加载更多」
const PAGE = 24
const visibleCount = ref(PAGE)
const shownBooks = computed(() => books.value.slice(0, visibleCount.value))
const hasMore = computed(() => books.value.length > visibleCount.value)
function loadMore() { visibleCount.value += PAGE }
watch([tab, sortBy, kw, cat], () => { visibleCount.value = PAGE })

const go = (path) => { location.hash = '#' + path }

// 详情编辑弹窗
const detailOpen = ref(false)
const detailBook = ref(null)
function openDetail(b) { detailBook.value = b; detailOpen.value = true }
function closeDetail() { detailOpen.value = false; detailBook.value = null }
function onUpdated(rec) {
  if (rec) detailBook.value = rec
  else if (detailBook.value) {
    const f = all.value.find((x) => x.id === detailBook.value.id)
    if (f) detailBook.value = f
  }
}
function open(b) { openDetail(b) }

// 年度回顾
const reviewOpen = ref(false)

// ---- 在线添加（iTunes / Google Books / Open Library，免 Key）----
const online = reactive({ open: false })
const oq = ref('')
const oState = ref('idle')
const oErr = ref('')
const oFallback = ref('')
const oList = ref([])
const added = reactive(new Set())
function openOnline() { online.open = true }
function closeOnline() { online.open = false }
let searchSeq = 0
async function doSearch() {
  const q = oq.value.trim()
  if (!q) return
  const seq = ++searchSeq
  oState.value = 'loading'; oErr.value = ''; oFallback.value = ''; oList.value = []
  const r = await searchOnline('books', q)
  if (seq !== searchSeq) return
  if (r.error) { oState.value = 'fail'; oErr.value = r.error; oFallback.value = r.fallbackUrl || ''; return }
  oList.value = r.list || []
  oState.value = 'done'
}
function addOnline(item) {
  if (added.has(item.key)) return
  const r = store.addCollection({
    title: item.title, content: item.content || item.sub || '', cover: item.cover || '', url: item.url || '',
    tags: ['图书', '想读'],
    creator: item.creator || '', year: item.year || '', genres: item.genres || [],
    totalPages: item.totalPages || null, publisher: item.publisher || '', isbn: item.isbn || '',
    status: '想读', sourceUrl: item.url || ''
  })
  if (r && r.ok) { added.add(item.key); store.showToast && store.showToast('已加入书架：' + item.title) }
  else store.showToast && store.showToast((r && r.error) || '加入失败')
}

// ---- 链接导入（豆瓣 / 微信读书 / 京东图书 / Open Library 等公开页）----
const linkOpen = ref(false)
const linkUrl = ref('')
const linkLoading = ref(false)
const linkErr = ref('')
async function importLink() {
  const url = linkUrl.value.trim()
  if (!/^https?:\/\//i.test(url)) { linkErr.value = '请输入 http(s) 开头的图书链接'; return }
  linkLoading.value = true; linkErr.value = ''
  try {
    const r = await fetchProductMeta(url)
    if (!r || !r.ok) { linkErr.value = (r && r.error) || '解析失败，可关闭后手动添加'; return }
    const res = store.addCollection({
      title: r.title || '未命名图书', content: r.description || '', cover: r.image || '', url: url,
      tags: ['图书', '想读'], creator: r.creator || '', year: r.year || '', genres: r.genres || [],
      totalPages: r.totalPages || null, publisher: r.publisher || '', isbn: r.isbn || '', status: '想读', sourceUrl: url
    })
    if (res && res.ok) {
      store.showToast && store.showToast('已从链接导入：' + res.collection.title)
      linkOpen.value = false; linkUrl.value = ''
      openDetail(res.collection)
    } else linkErr.value = (res && res.error) || '保存失败'
  } catch (e) {
    linkErr.value = '解析失败：' + (e && e.message ? e.message : '网络不可用')
  } finally { linkLoading.value = false }
}

// ---- CSV 导入（豆瓣 / Goodreads / NeoDB 导出）----
const csvInput = ref(null)
const csvState = ref('')
function pickCsv() { csvInput.value && csvInput.value.click() }
function parseCsv(text) {
  const rows = []
  let row = [], cell = '', inQ = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') inQ = false
      else cell += ch
    } else if (ch === '"') inQ = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((c) => c.trim() !== '')) rows.push(row) }
  return rows
}
function mapCsvStatus(v) {
  const s = String(v || '').trim()
  if (/读|read|done|finished/i.test(s) && !/想|want|to/.test(s.toLowerCase())) return '已读'
  if (/在读|currently|reading/i.test(s)) return '在读'
  if (/搁置|paused|on hold/i.test(s)) return '搁置'
  return '想读'
}
function importCsv(e) {
  const f = e.target.files && e.target.files[0]
  e.target.value = ''
  if (!f) return
  if (f.size > 3 * 1024 * 1024) { csvState.value = 'CSV 过大（上限 3MB）'; return }
  const r = new FileReader()
  r.onload = () => {
    try {
      const rows = parseCsv(String(r.result || '').replace(/^\uFEFF/, ''))
      if (rows.length < 2) { csvState.value = 'CSV 没有数据行'; return }
      const head = rows[0].map((h) => h.trim().toLowerCase())
      const idx = (...names) => head.findIndex((h) => names.some((n) => h === n || h.includes(n)))
      const iTitle = idx('title', '书名', '标题')
      if (iTitle < 0) { csvState.value = '未找到书名列（需要 title / 书名）'; return }
      const iAuthor = idx('author', '作者', 'creator')
      const iRating = idx('my rating', 'rating', '评分', '我的评分', 'star')
      const iStatus = idx('status', 'exclusive shelf', '状态', '想读', 'shelf')
      const iPages = idx('pages', '页数', 'number of pages')
      const iPublisher = idx('publisher', '出版社')
      const iYear = idx('year', '出版年', 'published', 'date', 'original publication year')
      const iIsbn = idx('isbn')
      const iTags = idx('tags', '标签', 'genre', 'bookshelves')
      let n = 0, skip = 0
      const existing = new Set(real.value.map((x) => String(x.title || '').trim().toLowerCase()))
      for (let i = 1; i < rows.length && n < 500; i++) {
        const row = rows[i]
        const title = String(row[iTitle] || '').trim()
        if (!title) continue
        if (existing.has(title.toLowerCase())) { skip++; continue }
        existing.add(title.toLowerCase())
        let rating = iRating >= 0 ? Number(String(row[iRating] || '').replace(/[^\d.]/g, '')) : null
        if (rating !== null && rating > 5) rating = null // 豆瓣 10 分制以外（Goodreads 5 星）换算
        else if (rating !== null) rating = rating * 2
        const yearM = iYear >= 0 ? String(row[iYear] || '').match(/\b(19|20)\d{2}\b/) : null
        const res = store.addCollection({
          title,
          content: (iAuthor >= 0 ? String(row[iAuthor] || '').slice(0, 60) : ''),
          tags: ['图书', '想读'],
          creator: iAuthor >= 0 ? String(row[iAuthor] || '').slice(0, 120) : '',
          year: yearM ? yearM[0] : '',
          rating: rating && rating > 0 ? Math.min(10, rating) : null,
          status: mapCsvStatus(iStatus >= 0 ? row[iStatus] : ''),
          totalPages: iPages >= 0 ? Number(row[iPages]) || null : null,
          publisher: iPublisher >= 0 ? String(row[iPublisher] || '').slice(0, 120) : '',
          isbn: iIsbn >= 0 ? String(row[iIsbn] || '').slice(0, 24) : '',
          genres: iTags >= 0 ? String(row[iTags] || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean).slice(0, 6) : []
        })
        if (res && res.ok) n++
      }
      csvState.value = `已导入 ${n} 本` + (skip ? `，跳过重复 ${skip} 本` : '')
      store.showToast && store.showToast(csvState.value)
    } catch (err) { csvState.value = 'CSV 解析失败：' + (err && err.message ? err.message : err) }
  }
  r.readAsText(f)
}

// ---- 导出：Markdown / JSON（整库）----
function exportMarkdown() {
  const lines = ['# 我的书库', '', `导出时间：${new Date().toISOString().slice(0, 10)} · 共 ${all.value.length} 本`, '']
  const byStatus = {}
  all.value.forEach((b) => { const s = statusOf(b) || '未标记'; (byStatus[s] = byStatus[s] || []).push(b) })
  Object.keys(byStatus).forEach((s) => {
    lines.push('## ' + s, '')
    byStatus[s].forEach((b) => {
      const meta = [creatorOf(b), yearOf(b), ratingOf(b) ? '★' + ratingOf(b) : '', pctOf(b) + '%'].filter(Boolean).join(' · ')
      lines.push(`- **${b.title}**${meta ? ' — ' + meta : ''}`)
      if (b.quotes && b.quotes.length) b.quotes.forEach((q) => lines.push(`  > ${String(q.text).replace(/\n/g, ' ')}`))
      ;(b.notes || []).forEach((n) => lines.push(`  - ${String(n.text).replace(/\n/g, ' ')}`))
    })
    lines.push('')
  })
  downloadFile(lines.join('\n'), '书库-' + new Date().toISOString().slice(0, 10) + '.md', 'text/markdown;charset=utf-8')
  store.showToast && store.showToast('已导出 Markdown')
}
function exportJson() {
  downloadFile(JSON.stringify(all.value, null, 2), '书库-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json;charset=utf-8')
  store.showToast && store.showToast('已导出 JSON')
}
function downloadFile(text, name, mime) {
  try {
    const blob = new Blob([text], { type: mime })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
  } catch (e) { store.showToast && store.showToast('导出失败') }
}
</script>

<template>
  <div class="bs">
    <div class="bs-glow" aria-hidden="true"></div>

    <!-- 悬浮胶囊工具栏 -->
    <header class="bs-caps">
      <span class="bs-logo">EO</span>
      <span class="bs-name">书库</span>
      <nav class="bs-seg" aria-label="阅读状态">
        <button v-for="t in tabs" :key="t" :class="{ on: tab === t }" @click="tab = t">{{ t }}</button>
      </nav>
      <label class="bs-search">
        <Icon name="search" :size="14" />
        <input v-model="kw" placeholder="搜索书名 / 作者 / 类型 / 年份" aria-label="搜索书库" />
      </label>
      <select v-model="sortBy" class="bs-sort" aria-label="排序方式">
        <option>最近加入</option><option>书名</option><option>进度</option><option>评分</option><option>年份</option><option>作者</option>
      </select>
      <button class="bs-online" title="封面墙 / 列表视图切换" @click="view = view === 'wall' ? 'list' : 'wall'">
        <Icon :name="view === 'wall' ? 'list' : 'grid'" :size="14" /> {{ view === 'wall' ? '列表' : '封面墙' }}
      </button>
      <button class="bs-online" title="在线搜索图书并加入书架（免 Key）" @click="openOnline"><Icon name="search" :size="14" /> 在线添加</button>
      <button class="bs-online" title="从图书链接导入并补全元数据" @click="linkOpen = true; linkErr = ''"><Icon name="link" :size="14" /> 链接导入</button>
    </header>

    <!-- 统计条 -->
    <section class="bs-stats">
      <div><b>{{ stats.total }}</b><span>藏书</span></div>
      <div><b>{{ stats.doing }}</b><span>在读</span></div>
      <div><b>{{ stats.done }}</b><span>已读</span></div>
      <div><b>{{ stats.avg }}</b><span>平均评分</span></div>
      <span v-if="usingSamples" class="bs-dev">示例数据 · 仅开发预览</span>
      <button class="bs-review" @click="reviewOpen = true"><Icon name="trophy" :size="14" /> 年度回顾</button>
      <button class="bs-mini" title="导出 Markdown" @click="exportMarkdown"><Icon name="download" :size="13" /> Markdown</button>
      <button class="bs-mini" title="导出 JSON" @click="exportJson"><Icon name="download" :size="13" /> JSON</button>
      <button class="bs-mini" title="导入豆瓣 / Goodreads / NeoDB 导出的 CSV" @click="pickCsv"><Icon name="upload" :size="13" /> CSV</button>
      <input ref="csvInput" type="file" accept=".csv,text/csv" style="display:none" @change="importCsv" />
      <span v-if="csvState" class="bs-dev">{{ csvState }}</span>
    </section>

    <!-- 分类筛选 -->
    <div v-if="categories.length" class="bs-cats">
      <button class="bs-cat" :class="{ on: cat === '全部' }" @click="cat = '全部'">全部分类</button>
      <button v-for="c in categories" :key="c" class="bs-cat" :class="{ on: cat === c }" @click="cat = c">{{ c }}</button>
    </div>

    <!-- 封面墙 -->
    <div v-if="books.length && view === 'wall'" class="bs-wall">
      <button v-for="b in shownBooks" :key="b.id" class="bs-book card-hover" @click="open(b)">
        <span class="bs-cover">
          <span class="bs-cover-ph">{{ initial(b.title) }}</span>
          <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" decoding="async" :alt="b.title"
            @load="e => e.target.classList.add('is-loaded')"
            @error="coverFallback($event, b.cover)" />
          <em v-if="isFavorite(b)" class="bs-fav"><Icon name="heart" :size="12" /></em>
          <em class="bs-fmt">{{ fmtOf(b) }}</em>
          <span class="bs-prog"><i :style="{ width: pctOf(b) + '%' }"></i></span>
        </span>
        <span class="bs-meta">
          <b>{{ b.title }}</b>
          <i>{{ statusOf(b) || '未标记' }} · {{ pctOf(b) }}%<template v-if="ratingOf(b)"> · ★{{ ratingOf(b) }}</template></i>
        </span>
      </button>
    </div>

    <!-- 列表视图 -->
    <div v-else-if="books.length" class="bs-list">
      <button v-for="b in shownBooks" :key="b.id" class="bs-row" @click="open(b)">
        <span class="bs-row-cover">
          <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" decoding="async" :alt="b.title" @error="coverFallback($event, b.cover)" />
          <b v-else>{{ initial(b.title) }}</b>
        </span>
        <span class="bs-row-main">
          <b>{{ b.title }} <em v-if="ratingOf(b)" class="bs-star">★ {{ ratingOf(b) }}</em></b>
          <small>{{ creatorOf(b) || '未知作者' }}<template v-if="yearOf(b)"> · {{ yearOf(b) }}</template><template v-if="categoryOf(b)"> · {{ categoryOf(b) }}</template></small>
          <span class="bs-row-bar"><i :style="{ width: pctOf(b) + '%' }"></i></span>
        </span>
        <span class="bs-row-side">
          <em>{{ statusOf(b) || '未标记' }}</em>
          <small>{{ pctOf(b) }}%</small>
        </span>
      </button>
    </div>

    <EmptyState v-else icon="book" title="书架还空着"
      subtitle="用上方「在线添加 / 链接导入 / CSV 导入」录入第一本书，封面墙会自动生成">
      <button class="btn" @click="openOnline">在线添加一本书</button>
    </EmptyState>

    <div v-if="hasMore" class="bs-more">
      <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ shownBooks.length }} / {{ books.length }}）</button>
    </div>

    <p v-if="books.length" class="bs-foot">
      共 {{ books.length }} 本 · {{ stats.doing }} 本在读 · 点击卡片编辑状态、进度、书摘与日志
    </p>

    <!-- 书籍详情编辑（统一组件） -->
    <LibraryDetail :show="detailOpen" :item="detailBook" kind="book" @close="closeDetail" @updated="onUpdated" />

    <!-- 年度回顾 -->
    <AnnualReview :show="reviewOpen" :list="all" kind="book" @close="reviewOpen = false" />

    <!-- 链接导入 -->
    <div v-if="linkOpen" class="ol-ov" @click.self="linkOpen = false">
      <div class="ol-sheet" style="width:min(560px,100%)">
        <header class="ol-head">
          <b>从链接导入图书</b>
          <button class="ol-x" title="关闭" @click="linkOpen = false">×</button>
        </header>
        <p class="ol-tip">支持豆瓣读书、微信读书、京东 / 当当图书、Open Library 等公开页面；只解析公开元数据，失败会保留链接，可在详情里手动补全。</p>
        <div class="ol-search">
          <Icon name="link" :size="14" />
          <input v-model="linkUrl" placeholder="粘贴图书链接 https://…" @keydown.enter.prevent="importLink" />
          <button class="ol-go" :disabled="linkLoading" @click="importLink">{{ linkLoading ? '解析中…' : '导入' }}</button>
        </div>
        <div v-if="linkErr" class="ol-msg" style="margin-top:10px">{{ linkErr }}</div>
      </div>
    </div>

    <!-- 在线添加图书 -->
    <div v-if="online.open" class="ol-ov" @click.self="closeOnline">
      <div class="ol-sheet">
        <header class="ol-head">
          <b>在线添加图书</b>
          <button class="ol-x" title="关闭" @click="closeOnline">×</button>
        </header>
        <div class="ol-search">
          <Icon name="search" :size="14" />
          <input v-model="oq" placeholder="输入书名 / 作者，回车搜索" @keydown.enter.prevent="doSearch" />
          <button class="ol-go" :disabled="oState === 'loading'" @click="doSearch">{{ oState === 'loading' ? '搜索中…' : '搜索' }}</button>
        </div>
        <p class="ol-tip">数据来自 iTunes 电子书 / Google Books / Open Library（均免 Key）；封面与条目信息版权归原作者。</p>
        <div v-if="oState === 'fail'" class="ol-msg">
          {{ oErr }}
          <a v-if="oFallback" :href="oFallback" target="_blank" rel="noopener">打开搜索页</a>
        </div>
        <div v-else-if="oState === 'done' && !oList.length" class="ol-msg">没有找到结果，换个关键词试试。</div>
        <div v-else class="ol-grid">
          <button v-for="it in oList" :key="it.key" class="ol-item card-hover" :class="{ on: added.has(it.key) }" @click="addOnline(it)">
            <span class="ol-cover">
              <img v-if="it.cover" :src="coverUrlFor(it.cover, 300)" loading="lazy" decoding="async" alt="" @error="coverFallback($event, it.cover)" />
              <b v-else>{{ String(it.title || '书').slice(0, 1) }}</b>
            </span>
            <span class="ol-name">{{ it.title }}</span>
            <span class="ol-sub">{{ it.sub }}</span>
            <span class="ol-add">{{ added.has(it.key) ? '已加入' : '＋ 加入书架' }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bs { position: relative; min-height: 100%; padding: 18px clamp(18px, 3.4vw, 44px) 44px; background: var(--eo-bg); color: var(--eo-ink); font-family: inherit; }
.bs-glow {
  position: absolute; inset: 0 0 auto; height: 360px; pointer-events: none; z-index: 0;
  background:
    radial-gradient(760px 300px at 12% -8%, rgba(226, 169, 79, .18), transparent 68%),
    radial-gradient(680px 280px at 88% -12%, rgba(112, 135, 161, .16), transparent 70%);
}
.bs-caps {
  position: sticky; top: 10px; z-index: 3;
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 8px 12px 8px 10px; border-radius: 28px;
  background: var(--eo-glass-strong); border: 1px solid var(--eo-glass-border);
  backdrop-filter: blur(20px) saturate(160%); -webkit-backdrop-filter: blur(20px) saturate(160%);
  box-shadow: var(--eo-shadow-soft);
}
.bs-logo { width: 30px; height: 30px; border-radius: 10px; background: var(--eo-primary); color: #fff; font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; letter-spacing: .5px; }
.bs-name { font-size: 14px; font-weight: 800; letter-spacing: .02em; padding-right: 2px; }
.bs-seg { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.bs-seg button { border: 0; background: transparent; color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; padding: 6px 12px; min-height: 32px; border-radius: 999px; cursor: pointer; transition: background .16s, color .16s; }
.bs-seg button.on { background: var(--eo-surface); color: var(--eo-primary-deep); box-shadow: 0 1px 4px rgba(44,44,44,.10); }
.bs-search { flex: 1; min-width: 130px; display: flex; align-items: center; gap: 6px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-faint); }
.bs-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 12px; padding: 8px 0; }
.bs-sort { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); font-size: 12px; padding: 7px 10px; border-radius: 999px; cursor: pointer; }
.bs-add { display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 8px 14px; cursor: pointer; flex: none; transition: transform .16s ease, box-shadow .16s ease; }
.bs-add:hover { transform: translateY(-1px); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }

.bs-stats { position: relative; z-index: 1; display: flex; align-items: center; gap: clamp(14px, 3vw, 36px); flex-wrap: wrap; margin: 22px 2px 20px; }
.bs-stats > div { display: flex; flex-direction: column; gap: 1px; }
.bs-stats b { font-size: clamp(22px, 2.6vw, 30px); font-weight: 700; color: var(--eo-primary-deep); line-height: 1.15; }
.bs-stats span { font-size: 11px; color: var(--eo-ink-faint); letter-spacing: .04em; }
.bs-dev { font-size: 10.5px; color: var(--eo-ink-faint); border: 1px dashed var(--eo-glass-border); border-radius: 999px; padding: 4px 10px; background: var(--eo-glass); }
.bs-review { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 6px 13px; border-radius: 999px; border: 1px solid var(--eo-primary); background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; cursor: pointer; margin-left: auto; transition: transform .16s ease, box-shadow .16s ease; }
.bs-review:hover { transform: translateY(-1px); box-shadow: var(--eo-shadow-lift); }
.bs-mini { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11.5px; font-weight: 600; cursor: pointer; transition: border-color .16s ease, color .16s ease; }
.bs-mini:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }

.bs-cats { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 2px 18px; }
.bs-cat { border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11.5px; font-weight: 600; padding: 6px 12px; border-radius: 999px; cursor: pointer; transition: border-color .16s ease, color .16s ease, background .16s ease; }
.bs-cat:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.bs-cat.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }

.bs-wall { position: relative; z-index: 1; padding-top: 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: clamp(18px, 2.4vw, 28px) clamp(14px, 1.8vw, 20px); }
.bs-book { display: flex; flex-direction: column; gap: 8px; background: transparent; border: 0; padding: 0; cursor: pointer; text-align: left; color: inherit; }
.bs-cover {
  position: relative; display: flex; align-items: center; justify-content: center;
  aspect-ratio: 2 / 3; border-radius: 13px; overflow: hidden;
  background: var(--eo-chip); border: 1px solid var(--eo-glass-border);
  box-shadow: 0 12px 26px -18px rgba(44, 44, 44, .5);
  transform-origin: center bottom; will-change: transform;
  transition: transform .22s cubic-bezier(.22, .61, .36, 1), box-shadow .22s ease;
}
.bs-book:hover .bs-cover { transform: translateY(-4px) scale(1.025); box-shadow: 0 20px 34px -20px rgba(44, 44, 44, .5); }
.bs-cover img { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .28s ease; }
.bs-cover img.is-loaded { opacity: 1; }
.bs-cover::before {
  content: ''; position: absolute; inset: 0; z-index: 0;
  background: linear-gradient(100deg, var(--eo-chip) 20%, rgba(255,255,255,.55) 40%, var(--eo-chip) 60%);
  background-size: 220% 100%; animation: bs-shimmer 1.4s ease-in-out infinite;
}
@keyframes bs-shimmer { 0% { background-position: 160% 0; } 100% { background-position: -60% 0; } }
@media (prefers-reduced-motion: reduce) { .bs-cover::before { animation: none; } .bs-cover, .bs-book:hover .bs-cover { transition: none; transform: none; } }
.bs-cover-ph { position: relative; z-index: 0; font-size: 40px; font-weight: 600; color: var(--eo-primary-deep); opacity: .5; }
.bs-fav { position: absolute; top: 6px; right: 6px; z-index: 2; width: 22px; height: 22px; border-radius: 50%; background: rgba(255,255,255,.88); color: #c2554f; font-style: normal; display: flex; align-items: center; justify-content: center; }
.bs-fmt { position: absolute; top: 7px; left: 7px; z-index: 2; font-style: normal; font-size: 9px; letter-spacing: .4px; color: #fff; background: rgba(30,30,28,.42); backdrop-filter: blur(6px); border-radius: 5px; padding: 2px 6px; }
.bs-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.32); z-index: 2; }
.bs-prog i { display: block; height: 100%; background: var(--eo-primary); transition: width .35s ease; }
.bs-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 0 2px; }
.bs-meta b { font-size: 12px; font-weight: 600; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-meta i { font-size: 10.5px; font-style: normal; color: var(--eo-ink-faint); }

/* 列表视图 */
.bs-list { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 8px; }
.bs-row { display: flex; align-items: center; gap: 12px; padding: 9px 12px; border-radius: 14px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); text-align: left; color: inherit; cursor: pointer; transition: transform .18s cubic-bezier(.22,.61,.36,1), border-color .18s ease, box-shadow .18s ease; }
.bs-row:hover { transform: translateY(-2px); border-color: var(--eo-primary); box-shadow: var(--eo-shadow-soft); }
.bs-row-cover { width: 44px; height: 60px; flex: none; border-radius: 7px; overflow: hidden; background: var(--eo-chip); display: flex; align-items: center; justify-content: center; }
.bs-row-cover img { width: 100%; height: 100%; object-fit: cover; }
.bs-row-cover b { color: var(--eo-primary-deep); opacity: .5; }
.bs-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.bs-row-main b { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-star { font-style: normal; color: var(--eo-primary-deep); font-size: 11.5px; margin-left: 4px; }
.bs-row-main small { font-size: 11px; color: var(--eo-ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-row-bar { display: block; height: 4px; border-radius: 3px; background: var(--eo-chip); overflow: hidden; max-width: 260px; }
.bs-row-bar i { display: block; height: 100%; background: var(--eo-primary); }
.bs-row-side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
.bs-row-side em { font-style: normal; font-size: 11px; font-weight: 600; color: var(--eo-primary-deep); }
.bs-row-side small { font-size: 11px; color: var(--eo-ink-faint); }

.bs-foot { position: relative; z-index: 1; margin-top: 30px; padding-top: 12px; border-top: 1px solid var(--eo-glass-border); font-size: 11px; color: var(--eo-ink-faint); }
.bs-more { position: relative; z-index: 1; display: flex; justify-content: center; margin-top: 22px; }
@media (max-width: 720px) {
  .bs-caps { border-radius: 18px; }
  .bs-search { order: 4; flex-basis: 100%; }
  .bs-wall { grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); }
  .bs-review { margin-left: 0; }
}
/* ---- 在线添加 / 链接导入 ---- */
.bs-online { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-surface); color: var(--eo-primary-deep); font-size: 12px; font-weight: 600; padding: 7px 12px; cursor: pointer; flex: none; transition: border-color .16s ease, transform .16s ease; }
.bs-online:hover { border-color: var(--eo-primary); transform: translateY(-1px); }
.ol-ov { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center; padding: clamp(12px, 3vw, 36px); background: rgba(28, 28, 26, .42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: ol-fade .18s ease; }
@keyframes ol-fade { from { opacity: 0 } to { opacity: 1 } }
.ol-sheet { width: min(900px, 100%); max-height: 100%; overflow-y: auto; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 20px; box-shadow: 0 30px 80px -30px rgba(20, 20, 18, .45); padding: 16px clamp(14px, 2.4vw, 22px) 22px; animation: ol-pop .22s cubic-bezier(.2,.8,.3,1); }
@keyframes ol-pop { from { opacity: 0; transform: translateY(12px) scale(.98) } to { opacity: 1; transform: none } }
@media (prefers-reduced-motion: reduce) { .ol-ov, .ol-sheet { animation: none; } }
.ol-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.ol-head b { font-size: 15px; font-weight: 700; color: var(--eo-ink); }
.ol-x { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-chip); color: var(--eo-ink-soft); font-size: 17px; line-height: 1; cursor: pointer; }
.ol-search { display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-bg); color: var(--eo-ink-faint); }
.ol-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 13px; padding: 10px 0; }
.ol-go { flex: none; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 8px 15px; cursor: pointer; }
.ol-go:disabled { opacity: .6; cursor: default; }
.ol-tip { margin: 8px 2px 12px; font-size: 10.5px; color: var(--eo-ink-faint); }
.ol-msg { padding: 18px 14px; text-align: center; font-size: 12.5px; color: var(--eo-ink-soft); border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
.ol-msg a { margin-left: 8px; color: var(--eo-primary-deep); font-weight: 600; }
.ol-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(126px, 1fr)); gap: 16px 14px; }
.ol-item { display: flex; flex-direction: column; gap: 4px; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.ol-item.on { opacity: .62; cursor: default; }
.ol-cover { position: relative; aspect-ratio: 2 / 3; border-radius: 10px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); display: flex; align-items: center; justify-content: center; box-shadow: var(--eo-shadow-soft); transition: transform .16s ease; }
.ol-item:hover .ol-cover { transform: translateY(-3px); }
.ol-cover img { width: 100%; height: 100%; object-fit: cover; }
.ol-cover b { font-size: 30px; color: var(--eo-primary-deep); opacity: .5; }
.ol-name { font-size: 12px; font-weight: 600; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-sub { font-size: 10.5px; color: var(--eo-ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-add { margin-top: 2px; font-size: 10.5px; font-weight: 700; color: var(--eo-primary-deep); }
.ol-item.on .ol-add { color: var(--eo-ink-faint); }
</style>
