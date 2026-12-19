<script setup>
// v3.2.0 媒体库：分类 + 状态筛选 + 排序/搜索、详情直接编辑（状态/进度/评分/集数/单集记录/片单/提醒）、
// 在线添加（TVMaze / 豆瓣条目源 Bangumi / iTunes / Kitsu / Steam）、链接导入、年度回顾、Markdown/JSON 导出。
// 数据仍用 collections：新字段结构化并同步回 tags，旧存档兼容。
import { computed, ref, reactive, watch, onMounted, onUnmounted } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { usePreview } from '../../stores/preview.js'
import { isMedia } from '../../lib/kinds.js'
import { devMedia } from '../../lib/devSamples.js'
import { searchOnline, ONLINE_KINDS } from '../../lib/onlineMedia.js'
import { coverUrlFor, coverFallback } from '../../lib/onlineCache.js'
import { fetchProductMeta } from '../../lib/cover.js'
import { MEDIA_STATUS_ALL, MUSIC_STATUS, statusOf, progressOf, ratingOf, creatorOf, yearOf, genresOf, categoryOf, isFavorite, tagVal } from '../../lib/library.js'
import Icon from '../Icon.vue'
import EmptyState from '../EmptyState.vue'
import LibraryDetail from '../LibraryDetail.vue'
import AnnualReview from '../AnnualReview.vue'
import CategoryManager from '../CategoryManager.vue'

const store = useAppStore()
const preview = usePreview()
const cat = ref('全部')
const statusFilter = ref('')
const sortBy = ref('最近加入')
const kw = ref('')
const active = ref(null)
const detailOpen = ref(false)

const real = computed(() => (store.live?.collections || []).filter((x) => !x.deletedAt))
const usingSamples = computed(() => !real.value.length && import.meta.env.DEV)
const all = computed(() => (usingSamples.value ? devMedia() : real.value))
const kindOf = (rec) => {
  const plain = (rec.tags || []).filter((t) => !String(t).includes(':'))
  return plain.find((t) => ['电影', '电视剧', '动漫', '音乐', '图书', '游戏'].includes(t)) || '其他'
}
const mediaAll = computed(() => all.value.filter((x) => isMedia(x) && kindOf(x) !== '游戏'))
const coverOf = (rec) => {
  const u = String(rec.cover || '')
  if (!/^(data:image\/|https?:)/i.test(u)) return ''
  return /^data:image\//i.test(u) ? u : coverUrlFor(u, 400)
}
const initial = (t) => String(t || '影').slice(0, 1)
const go = (path) => { location.hash = '#' + path }
const plainTags = (rec) => (rec.tags || []).filter((t) => !isSysLike(t))
function isSysLike(t) {
  return String(t).includes(':') || ['电影', '电视剧', '动漫', '音乐', '图书', '游戏', ...MEDIA_STATUS_ALL].includes(String(t))
}
const hasProgress = (rec) => rec.progress !== null && rec.progress !== undefined && Number(rec.progress) > 0
const pctOf = (rec) => progressOf(rec)

const kinds = ['全部', '电影', '电视剧', '动漫', '音乐']
// v3.2.11：自定义分类（mediaCategories）与音乐分类（musicCategories）都可管理并展示为筛选标签
const mediaCats = computed(() => (store.data.mediaCategories || []).filter((c) => !kinds.includes(c)))
const musicCats = computed(() => (store.data.musicCategories || []).filter((c) => !kinds.includes(c)))
const cats = computed(() => {
  const derived = Array.from(new Set(mediaAll.value.flatMap((x) => [...plainTags(x), ...genresOf(x)]))).filter((t) => !kinds.includes(t))
  const managed = Array.from(new Set([...mediaCats.value, ...musicCats.value]))
  const extra = Array.from(new Set([...managed, ...derived])).slice(0, Math.max(6, managed.length))
  return [...kinds, ...extra]
})
watch(cats, (list) => { if (cat.value !== '全部' && !list.includes(cat.value)) cat.value = '全部' })
const catMgrOpen = ref(false)
const lists = computed(() => Array.from(new Set(mediaAll.value.flatMap((x) => x.lists || []).filter(Boolean))))
const stats = computed(() => {
  const list = mediaAll.value
  const doing = list.filter((x) => { const p = pctOf(x); return /在/.test(statusOf(x)) || (p > 0 && p < 100) }).length
  const rates = list.map(ratingOf).filter((x) => x !== null)
  return {
    total: list.length, cats: Math.max(0, cats.value.length - 1), doing,
    avg: rates.length ? (rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(1) : '—'
  }
})
const filtered = computed(() => {
  let list = mediaAll.value
  if (cat.value !== '全部') list = list.filter((x) => plainTags(x).includes(cat.value) || kindOf(x) === cat.value || genresOf(x).includes(cat.value) || (x.lists || []).includes(cat.value))
  if (statusFilter.value) list = list.filter((x) => statusOf(x) === statusFilter.value)
  if (kw.value.trim()) {
    const q = kw.value.trim().toLowerCase()
    list = list.filter((x) => [x.title, creatorOf(x), x.year, x.platform, categoryOf(x), ...(x.lists || []), ...(genresOf(x) || [])].join(' ').toLowerCase().includes(q))
  }
  const arr = list.slice()
  if (sortBy.value === '评分') arr.sort((a, b) => (ratingOf(b) || 0) - (ratingOf(a) || 0))
  else if (sortBy.value === '年份') arr.sort((a, b) => String(yearOf(b)).localeCompare(String(yearOf(a))))
  else if (sortBy.value === '进度') arr.sort((a, b) => pctOf(b) - pctOf(a))
  else if (sortBy.value === '最近更新') arr.sort((a, b) => String(b.finishedAt || b.startedAt || b.createdAt || '').localeCompare(String(a.finishedAt || a.startedAt || a.createdAt || '')))
  else arr.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return arr
})
const recent = computed(() => filtered.value.slice(0, 12))
const todo = computed(() => filtered.value.filter((x) => /想/.test(statusOf(x))).slice(0, 6))
const doing = computed(() => filtered.value.filter((x) => /在/.test(statusOf(x)) || (pctOf(x) > 0 && pctOf(x) < 100)).slice(0, 8))
const relations = computed(() => {
  const cur = active.value
  if (!cur) return []
  return all.value.filter((x) => x.id !== cur.id && kindOf(x) === kindOf(cur)).slice(0, 6)
})
// 状态筛选：影视状态 + 音乐独立状态词（想听 / 在听 / 听过）
const statusChips = computed(() => Array.from(new Set([...MEDIA_STATUS_ALL, ...MUSIC_STATUS])))
const statusOptions = computed(() => {
  const k = active.value ? kindOf(active.value) : ''
  if (k === '音乐') return MUSIC_STATUS
  if (k === '电影' || k === '电视剧' || k === '动漫') return MEDIA_STATUS_ALL
  return ['想看', '在看', '看过', '搁置']
})

function openDetail(b) { active.value = b; detailOpen.value = true }
function closeDetail() { detailOpen.value = false; active.value = null }
function onUpdated(rec) {
  if (rec) active.value = rec
  else if (active.value) {
    const f = all.value.find((x) => x.id === active.value.id)
    if (f) active.value = f
  }
}
function openLink(b) {
  const u = b.url || b.linkUrl || ''
  if (/^https?:\/\//i.test(u)) { try { window.open(u, '_blank', 'noopener') } catch (e) { /* ignore */ } }
}
function onKey(e) { if (e.key === 'Escape') { if (online.open) closeOnline(); else if (linkOpen.value) linkOpen.value = false; else closeDetail() } }
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

// 想看随机抽
const rollResult = ref(null)
function rollRandom() {
  const pool = mediaAll.value.filter((x) => /想/.test(statusOf(x)))
  const src = pool.length ? pool : mediaAll.value
  if (!src.length) { store.showToast && store.showToast('媒体库还没有条目'); return }
  rollResult.value = src[Math.floor(Math.random() * src.length)]
  store.showToast && store.showToast('今天就选它：' + rollResult.value.title)
}

// 年度回顾 / 导出
const reviewOpen = ref(false)
function downloadFile(text, name, mime) {
  try {
    const blob = new Blob([text], { type: mime })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
  } catch (e) { store.showToast && store.showToast('导出失败') }
}
function exportMarkdown() {
  const lines = ['# 媒体库', '', `导出时间：${new Date().toISOString().slice(0, 10)} · 共 ${mediaAll.value.length} 部`, '']
  mediaAll.value.forEach((m) => {
    const meta = [kindOf(m), creatorOf(m), yearOf(m), ratingOf(m) ? '★' + ratingOf(m) : '', statusOf(m)].filter(Boolean).join(' · ')
    lines.push(`- **${m.title}** — ${meta}`)
    ;(m.lists || []).forEach((l) => lines.push(`  - 片单：${l}`))
    ;(m.notes || []).forEach((n) => lines.push(`  - 手记：${String(n.text).replace(/\n/g, ' ')}`))
  })
  downloadFile(lines.join('\n'), '媒体库-' + new Date().toISOString().slice(0, 10) + '.md', 'text/markdown;charset=utf-8')
  store.showToast && store.showToast('已导出 Markdown')
}
function exportJson() {
  downloadFile(JSON.stringify(mediaAll.value, null, 2), '媒体库-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json;charset=utf-8')
  store.showToast && store.showToast('已导出 JSON')
}

// ---- 在线添加（TVMaze / Bangumi / iTunes / Kitsu / Steam / Audius，全部免 Key）----
const online = reactive({ open: false, kind: 'shows' })
const oq = ref('')
const oState = ref('idle')
const oErr = ref('')
const oFallback = ref('')
const oList = ref([])
const added = reactive(new Set())
function openOnline() { online.open = true }
function closeOnline() { online.open = false }
function pickKind(k) {
  if (online.kind === k) return
  online.kind = k; oList.value = []; oState.value = 'idle'; oErr.value = ''; oFallback.value = ''
}
let searchSeq = 0
async function doSearch() {
  const q = oq.value.trim()
  if (!q) return
  const seq = ++searchSeq
  oState.value = 'loading'; oErr.value = ''; oFallback.value = ''; oList.value = []
  const r = await searchOnline(online.kind, q)
  if (seq !== searchSeq) return
  if (r.error) { oState.value = 'fail'; oErr.value = r.error; oFallback.value = r.fallbackUrl || ''; return }
  oList.value = r.list || []
  oState.value = 'done'
}
function addOnline(item) {
  if (added.has(item.key)) return
  const kindLabel = item.kind || (ONLINE_KINDS.find((k) => k.key === online.kind) || {}).label || '其他'
  const status = kindLabel === '游戏' ? '想玩' : (kindLabel === '图书' ? '想读' : '想看')
  const r = store.addCollection({
    title: item.title, content: item.content || item.sub || '', cover: item.cover || '', url: item.url || '',
    tags: [kindLabel, status],
    creator: item.creator || '', year: item.year || '', genres: item.genres || [], status,
    totalEpisodes: item.totalEpisodes || null, platform: item.platform || '', durationMinutes: item.durationMinutes || null,
    sourceUrl: item.url || '',
    audioUrl: item.audioUrl || '', audioSource: item.audioSource || '', audioPreview: !!item.audioPreview
  })
  if (r && r.ok) { added.add(item.key); store.showToast && store.showToast('已加入媒体库：' + item.title) }
  else store.showToast && store.showToast((r && r.error) || '加入失败')
}

// ---- 链接导入（豆瓣电影 / Bangumi / IMDb / TMDB 等公开页）----
const linkOpen = ref(false)
const linkUrl = ref('')
const linkLoading = ref(false)
const linkErr = ref('')
async function importLink() {
  const url = linkUrl.value.trim()
  if (!/^https?:\/\//i.test(url)) { linkErr.value = '请输入 http(s) 开头的影视 / 动漫链接'; return }
  linkLoading.value = true; linkErr.value = ''
  try {
    const r = await fetchProductMeta(url)
    if (!r || !r.ok) { linkErr.value = (r && r.error) || '解析失败，可关闭后手动添加'; return }
    const kindLabel = ['图书', '电影', '电视剧', '动漫', '音乐'].includes(r.mediaKind) ? r.mediaKind : '电影'
    const res = store.addCollection({
      title: r.title || '未命名条目', content: r.description || '', cover: r.image || '', url: url,
      tags: [kindLabel, '想看'], creator: r.creator || '', year: r.year || '', genres: r.genres || [],
      totalEpisodes: r.totalEpisodes || null, platform: r.platform || '', durationMinutes: r.durationMinutes || null,
      status: '想看', sourceUrl: url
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
</script>

<template>
  <div class="ml">
    <header class="ml-head">
      <div class="ml-title"><span class="ml-dot"></span>媒体库 <small>Media Library</small></div>
      <div class="ml-actions">
        <span v-if="usingSamples" class="ml-dev">示例数据 · 仅开发预览</span>
        <label class="ml-search"><Icon name="search" :size="14" /><input v-model="kw" placeholder="搜索片名 / 导演 / 类型 / 年份" aria-label="搜索媒体库" /></label>
        <select v-model="sortBy" class="ml-sort" aria-label="排序方式">
          <option>最近加入</option><option>评分</option><option>年份</option><option>进度</option><option>最近更新</option>
        </select>
        <button class="ml-online" title="管理媒体库自定义分类与音乐分类" @click="catMgrOpen = true"><Icon name="tag" :size="14" /> 管理分类</button>
        <button class="ml-online" title="从「想看」里随机抽一部" @click="rollRandom"><Icon name="spark" :size="14" /> 随机抽</button>
        <button class="ml-online" title="从链接导入并补全元数据" @click="linkOpen = true; linkErr = ''"><Icon name="link" :size="14" /> 链接导入</button>
        <button class="ml-online" title="在线搜索并加入媒体库（免 Key）" @click="openOnline"><Icon name="plus" :size="14" /> 在线添加</button>
      </div>
    </header>

    <section class="ml-stats">
      <div class="ml-stat"><b>{{ stats.total }}</b><span>全部条目</span><i class="c1"></i></div>
      <div class="ml-stat"><b>{{ stats.cats }}</b><span>分类</span><i class="c2"></i></div>
      <div class="ml-stat"><b>{{ stats.doing }}</b><span>正在进行</span><i class="c3"></i></div>
      <div class="ml-stat"><b>{{ stats.avg }}</b><span>平均评分</span><i class="c4"></i></div>
    </section>
    <div class="ml-utils">
      <button class="ml-util" @click="reviewOpen = true"><Icon name="trophy" :size="13" /> 年度回顾</button>
      <button class="ml-util" @click="exportMarkdown"><Icon name="download" :size="13" /> Markdown</button>
      <button class="ml-util" @click="exportJson"><Icon name="download" :size="13" /> JSON</button>
      <span v-if="rollResult" class="ml-roll">🎲 今天就选它：<b>{{ rollResult.title }}</b>
        <button @click="openDetail(rollResult)">查看</button>
      </span>
    </div>

    <nav class="ml-cats" aria-label="类型筛选">
      <button v-for="c in cats" :key="c" :class="{ on: cat === c }" @click="cat = c">{{ c }}</button>
      <template v-if="lists.length"><span class="ml-sep">片单</span>
        <button v-for="l in lists" :key="l" :class="{ on: cat === l }" @click="cat = l"><Icon name="list" :size="12" /> {{ l }}</button>
      </template>
    </nav>
    <div class="ml-status" role="group" aria-label="状态筛选">
      <button class="ml-st" :class="{ on: !statusFilter }" @click="statusFilter = ''">全部状态</button>
      <button v-for="s in statusChips" :key="s" class="ml-st" :class="{ on: statusFilter === s }" @click="statusFilter = statusFilter === s ? '' : s">{{ s }}</button>
    </div>

    <EmptyState v-if="!all.length" icon="spark" title="媒体库还是空的"
      subtitle="用上方「在线添加 / 链接导入」录入第一部影视 / 动漫 / 音乐，状态与评分会自动汇总">
      <button class="btn" @click="openOnline">在线添加一部</button>
    </EmptyState>

    <div v-else class="ml-cols">
      <div class="ml-main-col">
        <section class="ml-sec">
          <h3>最近加入 <span>{{ recent.length }}</span></h3>
          <div v-if="recent.length" class="ml-posters">
            <button v-for="b in recent" :key="b.id" class="ml-poster card-hover" @click="openDetail(b)">
              <span class="ml-poster-img">
                <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" decoding="async" :alt="b.title"
                  @load="e => e.target.classList.add('is-loaded')"
                  @error="coverFallback($event, b.cover)" />
                <b v-else>{{ initial(b.title) }}</b>
                <i v-if="ratingOf(b)" class="ml-score">★ {{ ratingOf(b) }}</i>
                <i class="ml-kind">{{ kindOf(b) }}</i>
              </span>
              <span class="ml-poster-title">{{ b.title }}</span>
              <span class="ml-poster-sub">{{ statusOf(b) || '未标记' }}<template v-if="hasProgress(b)"> · {{ pctOf(b) }}%</template></span>
            </button>
          </div>
          <div v-else class="ml-guide"><Icon name="spark" :size="15" /><span>当前筛选暂无条目</span><button @click="cat = '全部'; statusFilter = ''">清除筛选</button></div>
        </section>

        <section class="ml-sec">
          <h3>待体验 <span>{{ todo.length }}</span></h3>
          <div v-if="todo.length" class="ml-posters sm">
            <button v-for="b in todo" :key="b.id" class="ml-poster card-hover" @click="openDetail(b)">
              <span class="ml-poster-img">
                <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" decoding="async" :alt="b.title"
                  @load="e => e.target.classList.add('is-loaded')"
                  @error="coverFallback($event, b.cover)" />
                <b v-else>{{ initial(b.title) }}</b>
              </span>
              <span class="ml-poster-title">{{ b.title }}</span>
            </button>
          </div>
          <div v-else class="ml-guide"><Icon name="clock" :size="15" /><span>还没有想看的条目，在线搜一部加入吧</span><button @click="openOnline">在线添加</button></div>
        </section>
      </div>

      <aside class="ml-side">
        <h3>正在进行 <span>{{ doing.length }}</span></h3>
        <div v-for="b in doing" :key="b.id" class="ml-doing" @click="openDetail(b)">
          <b>{{ b.title }}</b>
          <span class="ml-bar"><em :style="{ width: (pctOf(b) || 12) + '%' }"></em></span>
          <small>{{ hasProgress(b) ? pctOf(b) + '%' : statusOf(b) || '进行中' }} <i>{{ ratingOf(b) ? '★ ' + ratingOf(b) : '' }}</i></small>
        </div>
        <div v-if="!doing.length" class="ml-guide side"><Icon name="chart" :size="15" /><span>把在看条目设为「在看」或填上进度</span><button @click="openOnline">在线添加</button></div>
      </aside>
    </div>

    <!-- 在线添加 -->
    <div v-if="online.open" class="ol-ov" @click.self="closeOnline">
      <div class="ol-sheet">
        <header class="ol-head">
          <b>在线添加</b>
          <button class="ol-x" title="关闭" @click="closeOnline">×</button>
        </header>
        <nav class="ol-tabs">
          <button v-for="k in ONLINE_KINDS" :key="k.key" :class="{ on: online.kind === k.key }" @click="pickKind(k.key)">{{ k.label }}</button>
        </nav>
        <div class="ol-search">
          <Icon name="search" :size="14" />
          <input v-model="oq" :placeholder="'搜索' + ((ONLINE_KINDS.find(k => k.key === online.kind) || {}).label || '') + '，回车开始'" @keydown.enter.prevent="doSearch" />
          <button class="ol-go" :disabled="oState === 'loading'" @click="doSearch">{{ oState === 'loading' ? '搜索中…' : '搜索' }}</button>
        </div>
        <p class="ol-tip">数据来自 TVMaze / Bangumi / iTunes / Kitsu / Jikan / Steam / Audius（全部免 Key）；音乐优先 Audius 完整播放，搜不到时回退 iTunes 30 秒试听。</p>
        <div v-if="oState === 'fail'" class="ol-msg">
          {{ oErr }}
          <a v-if="oFallback" :href="oFallback" target="_blank" rel="noopener">打开搜索页</a>
        </div>
        <div v-else-if="oState === 'done' && !oList.length" class="ol-msg">没有找到结果，换个关键词试试。</div>
        <div v-else class="ol-grid">
          <button v-for="it in oList" :key="it.key" class="ol-item card-hover" :class="{ on: added.has(it.key) }" @click="addOnline(it)">
            <span class="ol-cover">
              <img v-if="it.cover" :src="coverUrlFor(it.cover, 300)" loading="lazy" decoding="async" alt="" @error="coverFallback($event, it.cover)" />
              <b v-else>{{ String(it.title || '影').slice(0, 1) }}</b>
            </span>
            <span class="ol-name">{{ it.title }}</span>
            <span class="ol-sub">{{ it.sub }}</span>
            <span class="ol-add">{{ added.has(it.key) ? '已加入' : '＋ 加入媒体库' }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 链接导入 -->
    <div v-if="linkOpen" class="ol-ov" @click.self="linkOpen = false">
      <div class="ol-sheet" style="width:min(560px,100%)">
        <header class="ol-head">
          <b>从链接导入影视 / 动漫</b>
          <button class="ol-x" title="关闭" @click="linkOpen = false">×</button>
        </header>
        <p class="ol-tip">支持豆瓣电影、Bangumi、IMDb 等公开页面；只解析公开元数据，失败会保留链接，可在详情里手动补全。</p>
        <div class="ol-search">
          <Icon name="link" :size="14" />
          <input v-model="linkUrl" placeholder="粘贴影视 / 动漫链接 https://…" @keydown.enter.prevent="importLink" />
          <button class="ol-go" :disabled="linkLoading" @click="importLink">{{ linkLoading ? '解析中…' : '导入' }}</button>
        </div>
        <div v-if="linkErr" class="ol-msg" style="margin-top:10px">{{ linkErr }}</div>
      </div>
    </div>

    <!-- 详情编辑（统一组件） -->
    <LibraryDetail :show="detailOpen" :item="active" kind="media" @close="closeDetail" @updated="onUpdated" />

    <!-- v3.2.11 分类管理（自定义分类 / 音乐分类） -->
    <CategoryManager :show="catMgrOpen" title="管理分类"
      :tabs="[{ key: 'media', label: '自定义分类' }, { key: 'music', label: '音乐分类' }]"
      hint="自定义分类用于影视 / 动漫 / 音乐条目（详情里的「自定义分类」）；音乐分类用于音乐条目的「音乐分类」多选。重命名与删除会同步更新已用条目。"
      @close="catMgrOpen = false" />

    <!-- 同分类推荐（在详情外保留原有关联区） -->
    <div v-if="active && relations.length" class="md-rel">
      <h3>同分类 · {{ kindOf(active) }}</h3>
      <div class="md-rel-list">
        <button v-for="b in relations" :key="b.id" class="md-rel-item" @click="openDetail(b)">
          <span class="md-rel-img">
            <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" :alt="b.title" />
            <b v-else>{{ initial(b.title) }}</b>
          </span>
          <span class="md-rel-name">{{ b.title }}</span>
        </button>
      </div>
    </div>

    <AnnualReview :show="reviewOpen" :list="mediaAll" kind="media" @close="reviewOpen = false" />
  </div>
</template>

<style scoped>
.ml { min-height: 100%; background: var(--eo-bg); color: var(--eo-ink); font-family: inherit; padding: 24px clamp(20px, 4vw, 56px) 40px; }
.ml-head { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
.ml-title { font-size: 24px; font-weight: 600; display: flex; align-items: center; gap: 10px; }
.ml-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--eo-primary); box-shadow: 0 0 12px var(--eo-primary); }
.ml-title small { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.ml-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ml-dev { font-size: 10.5px; color: var(--eo-ink-faint); border: 1px dashed var(--eo-glass-border); border-radius: 999px; padding: 4px 10px; background: var(--eo-glass); }
.ml-search { display: flex; align-items: center; gap: 6px; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 9px; padding: 0 12px; color: var(--eo-ink-faint); }
.ml-search input { border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 12px; padding: 8px 0; width: 190px; }
.ml-sort { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); font-size: 12px; padding: 7px 10px; border-radius: 9px; cursor: pointer; }

.ml-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 24px 0 14px; }
.ml-stat { position: relative; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 18px 20px; display: flex; flex-direction: column; gap: 4px; overflow: hidden; box-shadow: var(--eo-shadow-soft); transition: transform .2s cubic-bezier(.22,.61,.36,1), box-shadow .2s ease; }
.ml-stat:hover { transform: translateY(-2px); box-shadow: var(--eo-shadow-lift, 0 12px 28px -14px rgba(30,30,28,.28)); }
.ml-stat b { font-size: 30px; font-weight: 600; color: var(--eo-primary-deep); }
.ml-stat span { font-size: 12px; color: var(--eo-ink-soft); }
.ml-stat i { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; }
.ml-stat .c1 { background: #E2A94F; }
.ml-stat .c2 { background: #6FB573; }
.ml-stat .c3 { background: #6FA5D8; }
.ml-stat .c4 { background: #9C85D6; }
.ml-utils { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.ml-util { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11.5px; font-weight: 600; cursor: pointer; transition: border-color .16s ease, color .16s ease; }
.ml-util:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.ml-roll { font-size: 12px; color: var(--eo-ink-soft); display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.ml-roll b { color: var(--eo-primary-deep); }
.ml-roll button { border: 0; background: transparent; color: var(--eo-primary-deep); font-weight: 700; font-size: 11.5px; cursor: pointer; text-decoration: underline; }
.ml-cats { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }
.ml-cats button { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-soft); font-size: 12px; padding: 6px 15px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: background .16s, color .16s, border-color .16s; }
.ml-cats button:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.ml-cats button.on { background: var(--eo-primary); color: #fff; border-color: var(--eo-primary); }
.ml-sep { font-size: 11px; color: var(--eo-ink-faint); margin-left: 6px; }
.ml-status { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 22px; }
.ml-st { border: 1px dashed var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft); font-size: 11.5px; padding: 4px 12px; min-height: 30px; border-radius: 999px; cursor: pointer; transition: all .16s ease; }
.ml-st:hover { border-style: solid; border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.ml-st.on { background: var(--eo-chip); border-style: solid; border-color: var(--eo-primary); color: var(--eo-primary-deep); font-weight: 700; }
.ml-cols { display: grid; grid-template-columns: 1fr 320px; gap: 24px; }
.ml-main-col { min-width: 0; display: flex; flex-direction: column; gap: 26px; }
.ml-sec h3, .ml-side h3 { font-size: 16px; font-weight: 600; margin: 0 0 14px; display: flex; align-items: center; gap: 8px; }
.ml-sec h3 span, .ml-side h3 span { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.ml-posters { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px; }
.ml-posters.sm { grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); }
.ml-poster { display: flex; flex-direction: column; gap: 4px; background: transparent; border: 0; padding: 0; text-align: left; cursor: pointer; color: inherit; }
.ml-poster-img { position: relative; aspect-ratio: 3/4; border-radius: 11px; overflow: hidden; display: flex; align-items: center; justify-content: center; border: 1px solid var(--eo-glass-border); box-shadow: var(--eo-shadow-soft); background: var(--eo-chip); transform-origin: center bottom; will-change: transform; transition: transform .22s cubic-bezier(.22,.61,.36,1), box-shadow .22s ease; }
.ml-poster:hover .ml-poster-img { transform: translateY(-4px) scale(1.025); box-shadow: 0 16px 30px -16px rgba(30,30,28,.42); }
.ml-poster-img img { width: 100%; height: 100%; object-fit: cover; position: relative; z-index: 1; opacity: 0; transition: opacity .28s ease; }
.ml-poster-img img.is-loaded { opacity: 1; }
.ml-poster-img::before {
  content: ''; position: absolute; inset: 0; z-index: 0;
  background: linear-gradient(100deg, var(--eo-chip) 20%, rgba(255,255,255,.5) 40%, var(--eo-chip) 60%);
  background-size: 220% 100%; animation: ml-shimmer 1.4s ease-in-out infinite;
}
@keyframes ml-shimmer { 0% { background-position: 160% 0; } 100% { background-position: -60% 0; } }
@media (prefers-reduced-motion: reduce) { .ml-poster-img::before { animation: none; } .ml-poster-img, .ml-poster:hover .ml-poster-img, .ml-stat { transition: none; } .ml-stat:hover { transform: none; } }
.ml-poster-img b { font-size: 30px; color: var(--eo-primary-deep); opacity: .55; }
.ml-score { position: absolute; right: 5px; top: 5px; z-index: 2; background: rgba(255,255,255,.88); color: var(--eo-primary-deep); font-size: 10px; font-style: normal; padding: 2px 5px; border-radius: 5px; }
.ml-kind { position: absolute; left: 5px; bottom: 5px; z-index: 2; font-style: normal; font-size: 9px; color: #fff; background: rgba(30,30,28,.42); backdrop-filter: blur(6px); padding: 2px 6px; border-radius: 5px; letter-spacing: .3px; }
.ml-poster-title { font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ml-poster-sub { font-size: 10px; color: var(--eo-ink-faint); }
.ml-side { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 16px; padding: 18px; align-self: start; box-shadow: var(--eo-shadow-soft); }
.ml-doing { padding: 10px 0; border-bottom: 1px solid var(--eo-glass-border); display: flex; flex-direction: column; gap: 6px; cursor: pointer; }
.ml-doing:last-child { border-bottom: 0; }
.ml-doing:hover b { color: var(--eo-primary-deep); }
.ml-doing b { font-size: 12px; font-weight: 500; transition: color .16s; }
.ml-bar { display: block; height: 5px; background: var(--eo-chip); border-radius: 999px; overflow: hidden; }
.ml-bar em { display: block; height: 100%; background: var(--eo-primary); transition: width .35s ease; }
.ml-doing small { font-size: 10px; color: var(--eo-ink-faint); display: flex; justify-content: space-between; }
.ml-doing small i { color: var(--eo-primary); font-style: normal; }
.ml-guide { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--eo-ink-soft); font-size: 12px; padding: 22px 14px; border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
.ml-guide span { flex: 1; min-width: 140px; }
.ml-guide button { border: 0; background: var(--eo-chip); color: var(--eo-primary-deep); font-size: 11px; padding: 5px 10px; border-radius: 7px; cursor: pointer; }
.ml-guide.side { padding: 16px 12px; }
.md-rel { margin-top: 22px; padding: 16px 0 0; border-top: 1px solid var(--eo-glass-border); }
.md-rel h3 { margin: 0 0 12px; font-size: 13px; font-weight: 600; color: var(--eo-ink-soft); }
.md-rel-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 12px; }
.md-rel-item { display: flex; flex-direction: column; gap: 5px; background: transparent; border: 0; padding: 0; cursor: pointer; color: inherit; text-align: left; }
.md-rel-img { aspect-ratio: 3/4; border-radius: 9px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); display: flex; align-items: center; justify-content: center; }
.md-rel-img img { width: 100%; height: 100%; object-fit: cover; }
.md-rel-img b { color: var(--eo-primary-deep); opacity: .5; }
.md-rel-name { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 820px) {
  .ml-stats { grid-template-columns: repeat(2, 1fr); }
  .ml-cols { grid-template-columns: 1fr; }
  .ml-search input { width: 140px; }
}
/* ---- 在线添加 / 链接导入 ---- */
.ml-online { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--eo-glass-border); border-radius: 9px; background: var(--eo-surface); color: var(--eo-primary-deep); font-size: 12px; font-weight: 600; padding: 8px 13px; cursor: pointer; transition: border-color .16s ease, transform .16s ease; }
.ml-online:hover { border-color: var(--eo-primary); transform: translateY(-1px); }
.ol-ov { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center; padding: clamp(12px, 3vw, 36px); background: rgba(28, 28, 26, .42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: ol-fade .18s ease; }
@keyframes ol-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes ol-pop { from { opacity: 0; transform: translateY(12px) scale(.98) } to { opacity: 1; transform: none } }
@media (prefers-reduced-motion: reduce) { .ol-ov, .ol-sheet { animation: none; } }
.ol-sheet { width: min(900px, 100%); max-height: 100%; overflow-y: auto; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 20px; box-shadow: 0 30px 80px -30px rgba(20, 20, 18, .45); padding: 16px clamp(14px, 2.4vw, 22px) 22px; animation: ol-pop .22s cubic-bezier(.2,.8,.3,1); }
.ol-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.ol-head b { font-size: 15px; font-weight: 700; color: var(--eo-ink); }
.ol-x { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-chip); color: var(--eo-ink-soft); font-size: 17px; line-height: 1; cursor: pointer; }
.ol-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.ol-tabs button { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-soft); font-size: 12px; padding: 6px 14px; border-radius: 999px; cursor: pointer; }
.ol-tabs button.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.ol-search { display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-bg); color: var(--eo-ink-faint); }
.ol-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 13px; padding: 10px 0; }
.ol-go { flex: none; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 8px 15px; cursor: pointer; }
.ol-go:disabled { opacity: .6; cursor: default; }
.ol-tip { margin: 8px 2px 12px; font-size: 10.5px; color: var(--eo-ink-faint); }
.ol-msg { padding: 18px 14px; text-align: center; font-size: 12.5px; color: var(--eo-ink-soft); border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
.ol-msg a { margin-left: 8px; color: var(--eo-primary-deep); font-weight: 600; }
.ol-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 16px 14px; }
.ol-item { display: flex; flex-direction: column; gap: 4px; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.ol-item.on { opacity: .62; cursor: default; }
.ol-cover { position: relative; aspect-ratio: 3 / 4; border-radius: 10px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); display: flex; align-items: center; justify-content: center; box-shadow: var(--eo-shadow-soft); transition: transform .16s ease; }
.ol-item:hover .ol-cover { transform: translateY(-3px); }
.ol-cover img { width: 100%; height: 100%; object-fit: cover; }
.ol-cover b { font-size: 30px; color: var(--eo-primary-deep); opacity: .5; }
.ol-name { font-size: 12px; font-weight: 600; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-sub { font-size: 10.5px; color: var(--eo-ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-add { margin-top: 2px; font-size: 10.5px; font-weight: 700; color: var(--eo-primary-deep); }
.ol-item.on .ol-add { color: var(--eo-ink-faint); }
</style>
