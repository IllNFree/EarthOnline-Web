<script setup>
// v3.1.3 书库：参照「纯封面墙 + 顶部悬浮胶囊 + 柔和渐变底」布局，
// 配色全部走 --eo-*（暖白玻璃，深色主题自动反转）。
// 数据仍用 collections：作者写 content，进度/格式走 tags「进度:63」「格式:EPUB」。
// 开发期（npm run dev）无数据时注入示例书；正式构建只有空状态引导。
import { computed, ref, reactive, watch } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { usePreview } from '../../stores/preview.js'
import { isBook } from '../../lib/kinds.js'
import { devBooks } from '../../lib/devSamples.js'
import { searchOnline } from '../../lib/onlineMedia.js'
import { coverUrlFor, coverFallback } from '../../lib/onlineCache.js'
import Icon from '../Icon.vue'
import EmptyState from '../EmptyState.vue'
import GlassBottomSheet from '../GlassBottomSheet.vue'

const store = useAppStore()
const preview = usePreview()
const tab = ref('全部')
const sortBy = ref('最近加入')
const kw = ref('')
const cat = ref('全部')
const tabs = ['全部', '在读', '已读']

// 书架只收图书：类别判定统一走 lib/kinds.js，影视/动漫/音乐/游戏归媒体库
const real = computed(() => (store.live?.collections || []).filter((x) => !x.deletedAt && isBook(x)))
const usingSamples = computed(() => !real.value.length && import.meta.env.DEV)
const all = computed(() => (usingSamples.value ? devBooks() : real.value))

const tagVal = (rec, p) => {
  const t = (rec.tags || []).find((x) => String(x).startsWith(p))
  if (!t) return null
  const v = String(t).slice(p.length).trim()
  return v === '' ? true : v
}
const progressOf = (rec) => {
  const v = tagVal(rec, '进度:')
  const n = Number(String(v || '').replace('%', ''))
  return Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n)) : 0
}
const statusOf = (rec) => {
  const s = tagVal(rec, '状态:')
  if (s && s !== true) return String(s)
  return (rec.tags || []).find((x) => ['想读', '在读', '已读', '读过'].includes(x)) || ''
}
const authorOf = (rec) => String(rec.content || '').slice(0, 30)
const fmtOf = (rec) => String(tagVal(rec, '格式:') || 'EPUB').toUpperCase()
const coverOf = (rec) => {
  const u = String(rec.cover || '')
  if (!/^(data:image\/|https?:)/i.test(u)) return ''
  return coverUrlFor(u, 400)
}
// 自行分类：任意非系统标签都可当分类，例如「文学」「科幻」「技术」
const SYS_TAGS = ['图书', '想读', '在读', '已读', '读过']
const isSysTag = (t) => SYS_TAGS.includes(t) || /^(进度|格式|状态):/.test(String(t))
const categoryOf = (rec) => {
  const hit = (rec.tags || []).find((t) => !isSysTag(t))
  return hit ? String(hit) : ''
}
const categories = computed(() => {
  const set = new Set()
  let hasNone = false
  all.value.forEach((x) => {
    const c = categoryOf(x)
    if (c) set.add(c)
    else hasNone = true
  })
  const arr = Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'))
  if (hasNone) arr.push('未分类')
  return arr
})
const initial = (t) => String(t || '书').slice(0, 1)
const pctOf = (rec) => {
  const p = progressOf(rec)
  if (p > 0) return p
  return statusOf(rec) === '已读' ? 100 : 0
}

const books = computed(() => {
  let list = all.value
  if (tab.value === '在读') list = list.filter((x) => { const p = pctOf(x); return p > 0 && p < 100 })
  if (tab.value === '已读') list = list.filter((x) => pctOf(x) >= 100)
  if (cat.value === '未分类') list = list.filter((x) => !categoryOf(x))
  else if (cat.value !== '全部') list = list.filter((x) => categoryOf(x) === cat.value)
  if (kw.value.trim()) {
    const q = kw.value.trim().toLowerCase()
    list = list.filter((x) => String(x.title || '').toLowerCase().includes(q) || authorOf(x).toLowerCase().includes(q))
  }
  if (sortBy.value === '书名') list = list.slice().sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-CN'))
  else if (sortBy.value === '进度') list = list.slice().sort((a, b) => pctOf(b) - pctOf(a))
  else list = list.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return list
})
const stats = computed(() => {
  const list = all.value
  const doing = list.filter((x) => { const p = pctOf(x); return p > 0 && p < 100 }).length
  const done = list.filter((x) => pctOf(x) >= 100).length
  const avg = list.length ? Math.round(list.reduce((s, x) => s + pctOf(x), 0) / list.length) : 0
  return { total: list.length, doing, done, avg }
})

// 长列表分批渲染：首屏 24 本，其余「加载更多」
const PAGE = 24
const visibleCount = ref(PAGE)
const shownBooks = computed(() => books.value.slice(0, visibleCount.value))
const hasMore = computed(() => books.value.length > visibleCount.value)
function loadMore() { visibleCount.value += PAGE }
watch([tab, sortBy, kw, cat], () => { visibleCount.value = PAGE })

const go = (path) => { location.hash = '#' + path }

// v3.1.4 详情弹窗（GlassBottomSheet 居中面板）
const detailOpen = ref(false)
const detailBook = ref(null)
const detailComment = ref('')
const catDraft = ref('')

function openDetail(b) {
  detailBook.value = b
  catDraft.value = categoryOf(b)
  detailOpen.value = true
}
function closeDetail() {
  detailOpen.value = false
  detailBook.value = null
  detailComment.value = ''
  catDraft.value = ''
}
// 保存分类：用一个自定义标签表示，替换掉旧分类标签
function saveCategory() {
  const b = detailBook.value
  if (!b) return
  const next = catDraft.value.trim().slice(0, 16)
  const old = categoryOf(b)
  if (next === old) return
  const tags = (b.tags || []).filter((t) => t !== old)
  if (next && !isSysTag(next)) tags.push(next)
  const updated = store.updateCollection(b.id, { tags })
  if (updated && updated.ok) {
    detailBook.value = updated.data || Object.assign({}, b, { tags })
    store.showToast && store.showToast(next ? '已归入「' + next + '」' : '已移出分类')
  } else {
    store.showToast && store.showToast((updated && updated.error) || '保存失败')
  }
}

const addComment = () => {
  const b = detailBook.value
  const txt = detailComment.value.trim()
  if (!b || !txt) return
  const recs = b.notes || []
  const updated = store.updateCollection(b.id, { notes: [...recs, { text: txt, at: new Date().toISOString() }] })
  if (updated && updated.ok) {
    detailBook.value = updated.data || b
    detailComment.value = ''
    store.showToast && store.showToast('已添加笔记')
  }
}

function open(b) { openDetail(b) }

// ---- 在线添加（Open Library，免 Key）----
const online = reactive({ open: false })
const oq = ref('')
const oState = ref('idle') // idle | loading | done | fail
const oErr = ref('')
const oFallback = ref('')
const oList = ref([])
const added = reactive(new Set())

function openOnline() {
  online.open = true
  if (!oq.value) oq.value = ''
}
function closeOnline() { online.open = false }

let searchSeq = 0
async function doSearch() {
  const q = oq.value.trim()
  if (!q) return
  const seq = ++searchSeq
  oState.value = 'loading'
  oErr.value = ''
  oFallback.value = ''
  oList.value = []
  const r = await searchOnline('books', q)
  if (seq !== searchSeq) return // 已有更新的搜索，丢弃旧结果
  if (r.error) {
    oState.value = 'fail'
    oErr.value = r.error
    oFallback.value = r.fallbackUrl || ''
    return
  }
  oList.value = r.list || []
  oState.value = 'done'
}
function addOnline(item) {
  if (added.has(item.key)) return
  const r = store.addCollection({
    title: item.title,
    content: item.content || item.sub || '',
    cover: item.cover || '',
    url: item.url || '',
    tags: ['图书', '想读']
  })
  if (r && r.ok) {
    added.add(item.key)
    store.showToast && store.showToast('已加入书架：' + item.title)
  } else {
    store.showToast && store.showToast((r && r.error) || '加入失败')
  }
}
</script>

<template>
  <div class="bs">
    <div class="bs-glow" aria-hidden="true"></div>

    <!-- 悬浮胶囊工具栏 -->
    <header class="bs-caps">
      <span class="bs-logo">EO</span>
      <span class="bs-name">书库</span>
      <nav class="bs-seg">
        <button v-for="t in tabs" :key="t" :class="{ on: tab === t }" @click="tab = t">{{ t }}</button>
      </nav>
      <label class="bs-search">
        <Icon name="search" :size="14" />
        <input v-model="kw" placeholder="搜索书名 / 作者" />
      </label>
      <select v-model="sortBy" class="bs-sort">
        <option>最近加入</option><option>书名</option><option>进度</option>
      </select>
      <button class="bs-online" title="在线搜索图书并加入书架（免 Key）" @click="openOnline"><Icon name="search" :size="14" /> 在线添加</button>
      <button class="bs-add" title="去收藏面板添加书籍" @click="go('/')"><Icon name="plus" :size="15" /> 添加</button>
    </header>

    <!-- 统计条 -->
    <section class="bs-stats">
      <div><b>{{ stats.total }}</b><span>藏书</span></div>
      <div><b>{{ stats.doing }}</b><span>在读</span></div>
      <div><b>{{ stats.done }}</b><span>已读</span></div>
      <div><b>{{ stats.avg }}%</b><span>平均进度</span></div>
      <span v-if="usingSamples" class="bs-dev">示例数据 · 仅开发预览</span>
    </section>

    <!-- 分类筛选：任意非系统标签都会成为分类，可在详情里自定义 -->
    <div v-if="categories.length" class="bs-cats">
      <button class="bs-cat" :class="{ on: cat === '全部' }" @click="cat = '全部'">全部分类</button>
      <button v-for="c in categories" :key="c" class="bs-cat" :class="{ on: cat === c }" @click="cat = c">{{ c }}</button>
    </div>

    <!-- 纯封面墙（2:3 竖版书封） -->
    <div v-if="books.length" class="bs-wall">
      <button v-for="b in shownBooks" :key="b.id" class="bs-book card-hover" @click="open(b)">
        <span class="bs-cover">
          <span class="bs-cover-ph">{{ initial(b.title) }}</span>
          <img v-if="coverOf(b)" :src="coverOf(b)" loading="lazy" decoding="async" :alt="b.title"
            @load="e => e.target.classList.add('is-loaded')"
            @error="coverFallback($event, b.cover)" />
          <em class="bs-fmt">{{ fmtOf(b) }}</em>
          <span class="bs-prog"><i :style="{ width: pctOf(b) + '%' }"></i></span>
        </span>
        <span class="bs-meta">
          <b>{{ b.title }}</b>
          <i>{{ statusOf(b) || '未标记' }} · {{ pctOf(b) }}%</i>
        </span>
      </button>
    </div>

    <EmptyState v-else icon="book" title="书架还空着"
      subtitle="去主页「收藏」面板添加书籍，再加「进度:60」「格式:EPUB」标签，封面墙会自动生成">
      <button class="btn" @click="go('/')">去添加收藏</button>
    </EmptyState>

    <div v-if="hasMore" class="bs-more">
      <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ shownBooks.length }} / {{ books.length }}）</button>
    </div>

    <p v-if="books.length" class="bs-foot">
      共 {{ books.length }} 本 · {{ stats.doing }} 本在读 · 双击卡片可在画布中放大阅读
    </p>

    <!-- v3.1.4 书籍详情弹窗 -->
    <GlassBottomSheet v-if="detailBook" :show="detailOpen" :title="detailBook.title || '书籍详情'" @close="closeDetail">
      <div class="bd-detail">
        <div class="bd-head">
          <div class="bd-cover-lg">
            <img v-if="coverOf(detailBook)" :src="coverOf(detailBook)" loading="lazy" decoding="async" :alt="detailBook.title"
              @error="coverFallback($event, detailBook.cover)" />
            <b v-else>{{ initial(detailBook.title) }}</b>
          </div>
          <div class="bd-info">
            <h2>{{ detailBook.title }}</h2>
            <p class="bd-author">{{ authorOf(detailBook) || '未知作者' }}</p>
            <div class="bd-chips">
              <span class="chip">{{ fmtOf(detailBook) }}</span>
              <span class="chip" :class="'chip--' + (statusOf(detailBook) || '想读')">{{ statusOf(detailBook) || '想读' }}</span>
              <span v-for="t in (detailBook.tags || []).filter(x => !['图书','想读','在读','已读','读过'].includes(x) && !String(x).startsWith('进度:') && !String(x).startsWith('格式:') && !String(x).startsWith('状态:'))" :key="t" class="chip chip--tag">{{ t }}</span>
            </div>
            <div class="bd-cat">
              <span>分类</span>
              <input v-model="catDraft" list="bs-cat-list" maxlength="16" placeholder="自定义，如：文学 / 科幻 / 技术" @keydown.enter="saveCategory" />
              <datalist id="bs-cat-list">
                <option v-for="c in categories.filter(x => x !== '未分类')" :key="c" :value="c" />
              </datalist>
              <button class="btn sm" @click="saveCategory">保存</button>
            </div>
            <div class="bd-prog-lg">
              <span>阅读进度</span>
              <div class="bd-prog-bar"><i :style="{ width: pctOf(detailBook) + '%' }"></i></div>
              <b>{{ pctOf(detailBook) }}%</b>
            </div>
            <div class="bd-actions">
              <button class="btn sm" @click="preview.open('collection', detailBook.id)">在画布中查看</button>
              <button v-if="detailBook.url" class="btn sm ghost" @click="window.open(detailBook.url, '_blank')">外链 <Icon name="external" :size="12" /></button>
            </div>
          </div>
        </div>
        <div v-if="detailBook.content" class="bd-section">
          <h4><Icon name="book-open" :size="13" /> 简介</h4>
          <p class="bd-desc">{{ detailBook.content }}</p>
        </div>
        <div class="bd-section">
          <h4><Icon name="message-circle" :size="13" /> 阅读笔记 <span>({{ (detailBook.notes || []).length }})</span></h4>
          <div v-if="(detailBook.notes || []).length" class="bd-notes">
            <div v-for="(n, i) in (detailBook.notes || []).slice().reverse()" :key="i" class="bd-note">
              <b>{{ String(n.at || '').slice(0, 10) }}</b>
              <p>{{ n.text }}</p>
            </div>
          </div>
          <div v-else class="bd-empty">还没有笔记，读完一段就写两句吧</div>
          <div class="bd-add-note">
            <textarea v-model="detailComment" placeholder="写点什么…（回车发送）" rows="2" @keydown.enter.exact.prevent="addComment" />
            <button class="btn sm" :disabled="!detailComment.trim()" @click="addComment">添加</button>
          </div>
        </div>
      </div>
    </GlassBottomSheet>

    <!-- 在线添加图书（Open Library） -->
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
        <p class="ol-tip">数据来自 iTunes 电子书 / Open Library（均免 Key）；封面与条目信息版权归原作者。</p>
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
  padding: 8px 12px 8px 10px; border-radius: 999px;
  background: var(--eo-glass-strong); border: 1px solid var(--eo-glass-border);
  backdrop-filter: blur(20px) saturate(160%); -webkit-backdrop-filter: blur(20px) saturate(160%);
  box-shadow: var(--eo-shadow-soft);
}
.bs-logo { width: 30px; height: 30px; border-radius: 10px; background: var(--eo-primary); color: #fff; font-size: 11px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; letter-spacing: .5px; }
.bs-name { font-size: 14px; font-weight: 800; letter-spacing: .02em; padding-right: 2px; }
.bs-seg { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.bs-seg button { border: 0; background: transparent; color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; padding: 5px 13px; border-radius: 999px; cursor: pointer; transition: background .16s, color .16s; }
.bs-seg button.on { background: var(--eo-surface); color: var(--eo-primary-deep); box-shadow: 0 1px 4px rgba(44,44,44,.10); }
.bs-search { flex: 1; min-width: 130px; display: flex; align-items: center; gap: 6px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-faint); }
.bs-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 12px; padding: 8px 0; }
.bs-sort { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); font-size: 12px; padding: 7px 10px; border-radius: 999px; cursor: pointer; }
.bs-add { display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 8px 14px; cursor: pointer; flex: none; transition: transform .16s ease, box-shadow .16s ease; }
.bs-add:hover { transform: translateY(-1px); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }

.bs-stats { position: relative; z-index: 1; display: flex; align-items: center; gap: clamp(18px, 4vw, 44px); flex-wrap: wrap; margin: 22px 2px 24px; }
.bs-stats > div { display: flex; flex-direction: column; gap: 1px; }
.bs-stats b { font-size: clamp(22px, 2.6vw, 30px); font-weight: 700; color: var(--eo-primary-deep); line-height: 1.15; }
.bs-stats span { font-size: 11px; color: var(--eo-ink-faint); letter-spacing: .04em; }
.bs-dev { margin-left: auto; font-size: 10.5px; color: var(--eo-ink-faint); border: 1px dashed var(--eo-glass-border); border-radius: 999px; padding: 4px 10px; background: var(--eo-glass); }

.bs-cats { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 2px 18px; }
.bs-cat { border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11.5px; font-weight: 600; padding: 5px 12px; border-radius: 999px; cursor: pointer; transition: border-color .16s ease, color .16s ease, background .16s ease; }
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
/* 只让封面浮起，卡片文字区保持不动 */
.bs-book:hover .bs-cover { transform: translateY(-4px) scale(1.025); box-shadow: 0 20px 34px -20px rgba(44, 44, 44, .5); }
.bs-cover img { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .28s ease; }
.bs-cover img.is-loaded { opacity: 1; }
/* 封面加载骨架：图片未到前显示柔和流动高光，避免空白/长时间白块 */
.bs-cover::before {
  content: ''; position: absolute; inset: 0; z-index: 0;
  background: linear-gradient(100deg, var(--eo-chip) 20%, rgba(255,255,255,.55) 40%, var(--eo-chip) 60%);
  background-size: 220% 100%; animation: bs-shimmer 1.4s ease-in-out infinite;
}
@keyframes bs-shimmer { 0% { background-position: 160% 0; } 100% { background-position: -60% 0; } }
@media (prefers-reduced-motion: reduce) { .bs-cover::before { animation: none; } }
.bs-cover-ph { position: relative; z-index: 0; font-size: 40px; font-weight: 600; color: var(--eo-primary-deep); opacity: .5; }
.bs-fmt { position: absolute; top: 7px; left: 7px; font-style: normal; font-size: 9px; letter-spacing: .4px; color: #fff; background: rgba(30,30,28,.42); backdrop-filter: blur(6px); border-radius: 5px; padding: 2px 6px; }
.bs-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.32); }
.bs-prog i { display: block; height: 100%; background: var(--eo-primary); transition: width .35s ease; }
.bs-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 0 2px; }
.bs-meta b { font-size: 12px; font-weight: 600; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bs-meta i { font-size: 10.5px; font-style: normal; color: var(--eo-ink-faint); }
.bs-foot { position: relative; z-index: 1; margin-top: 30px; padding-top: 12px; border-top: 1px solid var(--eo-glass-border); font-size: 11px; color: var(--eo-ink-faint); }
.bs-more { position: relative; z-index: 1; display: flex; justify-content: center; margin-top: 22px; }
@media (max-width: 720px) {
  .bs-caps { border-radius: 18px; }
  .bs-seg { order: 3; }
  .bs-search { order: 4; flex-basis: 100%; }
  .bs-wall { grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); }
}
/* ---- 在线添加 ---- */
.bs-online { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-surface); color: var(--eo-primary-deep); font-size: 12px; font-weight: 600; padding: 7px 13px; cursor: pointer; flex: none; }
.bs-online:hover { border-color: var(--eo-primary); }
.ol-ov { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center; padding: clamp(12px, 3vw, 36px); background: rgba(28, 28, 26, .42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.ol-sheet { width: min(900px, 100%); max-height: 100%; overflow-y: auto; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 20px; box-shadow: 0 30px 80px -30px rgba(20, 20, 18, .45); padding: 16px clamp(14px, 2.4vw, 22px) 22px; }
.ol-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.ol-head b { font-size: 15px; font-weight: 700; color: var(--eo-ink); }
.ol-x { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-chip); color: var(--eo-ink-soft); font-size: 17px; line-height: 1; cursor: pointer; }
.ol-search { display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-bg); color: var(--eo-ink-faint); }
.ol-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 13px; padding: 10px 0; }
.ol-go { flex: none; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 7px 14px; cursor: pointer; }
.ol-go:disabled { opacity: .6; cursor: default; }
.ol-tip { margin: 8px 2px 12px; font-size: 10.5px; color: var(--eo-ink-faint); }
.ol-msg { padding: 22px 14px; text-align: center; font-size: 12.5px; color: var(--eo-ink-soft); border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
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

/* v3.1.4 书籍详情弹窗 */
.bd-detail { padding: 4px 2px; max-width: 720px; max-height: 72vh; overflow-y: auto; }
.bd-head { display: grid; grid-template-columns: 160px 1fr; gap: 22px; margin-bottom: 18px; }
.bd-cover-lg { aspect-ratio: 2 / 3; border-radius: 14px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); box-shadow: 0 14px 32px -14px rgba(44,44,44,.45); display: flex; align-items: center; justify-content: center; }
.bd-cover-lg img { width: 100%; height: 100%; object-fit: cover; }
.bd-cover-lg b { font-size: 48px; font-weight: 700; color: var(--eo-primary-deep); opacity: .5; }
.bd-info h2 { font-size: 18px; font-weight: 700; margin: 0 0 4px; color: var(--eo-ink); }
.bd-author { font-size: 12px; color: var(--eo-ink-faint); margin: 0 0 12px; }
.bd-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.chip { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: var(--eo-chip); color: var(--eo-ink-soft); border: 1px solid var(--eo-glass-border); }
.chip--在读 { background: rgba(226,169,79,.18); color: #a65a0e; border-color: rgba(226,169,79,.35); }
.chip--已读 { background: rgba(112,161,112,.18); color: #3c7a3c; border-color: rgba(112,161,112,.35); }
.chip--读过 { background: rgba(112,161,112,.18); color: #3c7a3c; border-color: rgba(112,161,112,.35); }
.chip--想读 { background: rgba(90,120,180,.18); color: #2e5ba6; border-color: rgba(90,120,180,.35); }
.chip--tag { background: transparent; font-size: 10px; }
.bd-cat { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; font-size: 11px; color: var(--eo-ink-soft); }
.bd-cat input { flex: 1; min-width: 0; border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); border-radius: 8px; padding: 6px 10px; font-size: 12px; outline: none; }
.bd-cat input:focus { border-color: var(--eo-primary); }
.bd-prog-lg { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; font-size: 11px; color: var(--eo-ink-soft); }
.bd-prog-lg b { font-size: 13px; font-weight: 700; color: var(--eo-primary-deep); }
.bd-prog-bar { flex: 1; height: 5px; background: var(--eo-chip); border-radius: 3px; overflow: hidden; }
.bd-prog-bar i { display: block; height: 100%; background: var(--eo-primary); border-radius: 3px; }
.bd-actions { display: flex; gap: 8px; }
.bd-section { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--eo-glass-border); }
.bd-section h4 { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--eo-ink-soft); margin: 0 0 10px; }
.bd-section h4 span { font-weight: 400; color: var(--eo-ink-faint); font-size: 11px; }
.bd-desc { font-size: 12.5px; line-height: 1.7; color: var(--eo-ink); margin: 0; white-space: pre-wrap; }
.bd-notes { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
.bd-note { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 12px; padding: 10px 12px; }
.bd-note b { font-size: 10.5px; color: var(--eo-ink-faint); display: block; margin-bottom: 4px; font-weight: 600; }
.bd-note p { font-size: 12px; line-height: 1.55; color: var(--eo-ink); margin: 0; white-space: pre-wrap; }
.bd-empty { font-size: 11.5px; color: var(--eo-ink-faint); padding: 14px; text-align: center; border: 1px dashed var(--eo-glass-border); border-radius: 10px; margin-bottom: 10px; }
.bd-add-note { display: flex; flex-direction: column; gap: 6px; }
.bd-add-note textarea { width: 100%; border: 1px solid var(--eo-glass-border); border-radius: 10px; padding: 9px 12px; font-size: 12px; font-family: inherit; resize: vertical; background: var(--eo-surface); color: var(--eo-ink); outline: none; }
.bd-add-note textarea:focus { border-color: var(--eo-primary); }
.bd-add-note button { align-self: flex-end; }
@media (max-width: 520px) {
  .bd-head { grid-template-columns: 1fr; }
  .bd-cover-lg { width: 100%; max-width: 140px; margin: 0 auto; }
}
</style>
