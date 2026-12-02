<script setup>
// v3.1.3 媒体库：参照「统计条 + 分类 tab + 最近加入海报墙 + 待体验 + 右栏正在进行」的布局，
// 配色全部走 --eo-*（暖白玻璃，深色主题自动反转）。
// 数据仍用 collections：作者/年份写 content，进度「进度:60」、评分「评分:8」走 tags。
// 点击海报打开详情页（左海报右信息 + 评分 + 进度 + 关联），不再直接跳出。
// 开发期（npm run dev）无数据时注入示例条目；正式构建只有空状态引导。
import { computed, ref, reactive, onMounted, onUnmounted } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { isMedia } from '../../lib/kinds.js'
import { devMedia } from '../../lib/devSamples.js'
import { searchOnline, ONLINE_KINDS } from '../../lib/onlineMedia.js'
import { coverUrlFor, coverFallback } from '../../lib/onlineCache.js'
import Icon from '../Icon.vue'
import EmptyState from '../EmptyState.vue'

const store = useAppStore()
const cat = ref('全部')
const kw = ref('')
const active = ref(null)

const real = computed(() => (store.live?.collections || []).filter((x) => !x.deletedAt))
const usingSamples = computed(() => !real.value.length && import.meta.env.DEV)
const all = computed(() => (usingSamples.value ? devMedia() : real.value))
// v3.1.5 媒体库只收影视/动漫/音乐：图书归书架、游戏归 Steam，避免重复
const mediaAll = computed(() => all.value.filter((x) => isMedia(x) && kindOf(x) !== '游戏'))

const tagVal = (rec, p) => {
  const t = (rec.tags || []).find((x) => String(x).startsWith(p))
  if (!t) return null
  const v = String(t).slice(p.length).trim()
  return v === '' ? true : v
}
const progressOf = (rec) => {
  const v = tagVal(rec, '进度:')
  const n = Number(String(v || '').replace('%', ''))
  return Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n)) : null
}
const ratingOf = (rec) => tagVal(rec, '评分:')
const statusOf = (rec) => {
  const s = tagVal(rec, '状态:')
  if (s && s !== true) return String(s)
  return (rec.tags || []).find((x) => ['想看', '在看', '看过', '想玩', '在玩', '玩过', '想读', '在读', '已读'].includes(x)) || ''
}
const plainTags = (rec) => (rec.tags || []).filter((t) => !String(t).includes(':'))
const kindOf = (rec) => plainTags(rec).find((t) => ['电影', '电视剧', '动漫', '音乐', '图书', '游戏'].includes(t)) || '其他'
const coverOf = (rec) => {
  const u = String(rec.cover || '')
  if (!/^(data:image\/|https?:)/i.test(u)) return ''
  return coverUrlFor(u, 400)
}
const initial = (t) => String(t || '影').slice(0, 1)
const go = (path) => { location.hash = '#' + path }

// v3.1.4 去掉图书/游戏（重复），只留影视 + 合并音乐
const kinds = ['全部', '电影', '电视剧', '动漫', '音乐']
const cats = computed(() => {
  const extra = Array.from(new Set(mediaAll.value.flatMap(plainTags))).filter((t) => !kinds.includes(t)).slice(0, 5)
  return [...kinds, ...extra]
})
const stats = computed(() => {
  const list = mediaAll.value
  const doing = list.filter((x) => { const p = progressOf(x); return p !== null && p > 0 && p < 100 }).length
  const rates = list.map(ratingOf).filter((x) => x && x !== true && Number(x) > 0).map(Number)
  return {
    total: list.length,
    cats: Math.max(0, cats.value.length - 1),
    doing,
    avg: rates.length ? (rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(1) : '—'
  }
})
const filtered = computed(() => {
  let list = mediaAll.value
  if (cat.value !== '全部') list = list.filter((x) => plainTags(x).includes(cat.value) || statusOf(x) === cat.value)
  if (kw.value.trim()) {
    const q = kw.value.trim().toLowerCase()
    list = list.filter((x) => String(x.title || '').toLowerCase().includes(q))
  }
  return list
})
const recent = computed(() => filtered.value.slice().slice(0, 8))
const todo = computed(() => filtered.value.filter((x) => /想/.test(statusOf(x))).slice(0, 6))
const doing = computed(() => filtered.value.filter((x) => {
  const p = progressOf(x)
  return /在/.test(statusOf(x)) || (p !== null && p > 0 && p < 100)
}).slice(0, 8))
const relations = computed(() => {
  const cur = active.value
  if (!cur) return []
  return all.value.filter((x) => x.id !== cur.id && kindOf(x) === kindOf(cur)).slice(0, 6)
})

function openDetail(b) { active.value = b }
function closeDetail() { active.value = null }
function openLink(b) {
  const u = b.url || b.linkUrl || ''
  if (/^https?:\/\//i.test(u)) { try { window.open(u, '_blank', 'noopener') } catch (e) { /* ignore */ } }
}
function onKey(e) { if (e.key === 'Escape') { if (online.open) closeOnline(); else closeDetail() } }
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

// ---- 在线添加（TVMaze / iTunes / Jikan / CheapShark / Open Library，全部免 Key）----
const online = reactive({ open: false, kind: 'shows' })
const oq = ref('')
const oState = ref('idle') // idle | loading | done | fail
const oErr = ref('')
const oFallback = ref('')
const oList = ref([])
const added = reactive(new Set())

function openOnline() { online.open = true }
function closeOnline() { online.open = false }
function pickKind(k) {
  if (online.kind === k) return
  online.kind = k
  oList.value = []
  oState.value = 'idle'
  oErr.value = ''
  oFallback.value = ''
}
let searchSeq = 0
async function doSearch() {
  const q = oq.value.trim()
  if (!q) return
  const seq = ++searchSeq
  oState.value = 'loading'
  oErr.value = ''
  oFallback.value = ''
  oList.value = []
  const r = await searchOnline(online.kind, q)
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
  const kindLabel = item.kind || (ONLINE_KINDS.find((k) => k.key === online.kind) || {}).label || '其他'
  const status = kindLabel === '游戏' ? '想玩' : (kindLabel === '图书' ? '想读' : '想看')
  const r = store.addCollection({
    title: item.title,
    content: item.content || item.sub || '',
    cover: item.cover || '',
    url: item.url || '',
    tags: [kindLabel, status]
  })
  if (r && r.ok) {
    added.add(item.key)
    store.showToast && store.showToast('已加入媒体库：' + item.title)
  } else {
    store.showToast && store.showToast((r && r.error) || '加入失败')
  }
}
// v3.1.4 详情笔记/评论
const commentDraft = ref('')
function addNoteForActive() {
  const b = active.value
  const txt = commentDraft.value.trim()
  if (!b || !txt) return
  const recs = b.notes || []
  const updated = store.updateCollection(b.id, { notes: [...recs, { text: txt, at: new Date().toISOString() }] })
  if (updated && updated.ok) {
    active.value = updated.data || b
    commentDraft.value = ''
    store.showToast && store.showToast('已添加笔记')
  }
}
</script>

<template>
  <div class="ml">
    <header class="ml-head">
      <div class="ml-title"><span class="ml-dot"></span>媒体库 <small>Media Library</small></div>
      <div class="ml-actions">
        <span v-if="usingSamples" class="ml-dev">示例数据 · 仅开发预览</span>
        <label class="ml-search"><Icon name="search" :size="14" /><input v-model="kw" placeholder="搜索视频 / 图书 / 游戏" /></label>
        <button class="ml-online" title="在线搜索并加入媒体库（免 Key）" @click="openOnline"><Icon name="plus" :size="14" /> 在线添加</button>
        <button class="btn" @click="go('/')">全部收集</button>
      </div>
    </header>

    <section class="ml-stats">
      <div class="ml-stat"><b>{{ stats.total }}</b><span>全部条目</span><i class="c1"></i></div>
      <div class="ml-stat"><b>{{ stats.cats }}</b><span>分类</span><i class="c2"></i></div>
      <div class="ml-stat"><b>{{ stats.doing }}</b><span>正在进行</span><i class="c3"></i></div>
      <div class="ml-stat"><b>{{ stats.avg }}</b><span>平均评分</span><i class="c4"></i></div>
    </section>

    <nav class="ml-cats">
      <button v-for="c in cats" :key="c" :class="{ on: cat === c }" @click="cat = c">{{ c }}</button>
    </nav>

    <EmptyState v-if="!all.length" icon="spark" title="媒体库还是空的"
      subtitle="去主页「收藏」面板添加图书 / 影剧 / 游戏，加「想看·在看·看过」与「评分:N」标签，即可自动汇总成看板">
      <button class="btn" @click="go('/')">去添加收藏</button>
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
              <span class="ml-poster-sub">{{ statusOf(b) || '未标记' }}<template v-if="progressOf(b) !== null"> · {{ progressOf(b) }}%</template></span>
            </button>
          </div>
          <div v-else class="ml-guide"><Icon name="spark" :size="15" /><span>当前分类暂无条目</span><button @click="go('/')">去添加</button></div>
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
          <div v-else class="ml-guide"><Icon name="clock" :size="15" /><span>给条目加「想看 / 想玩 / 想读」标签</span><button @click="go('/')">去设置</button></div>
        </section>
      </div>

      <aside class="ml-side">
        <h3>正在进行 <span>{{ doing.length }}</span></h3>
        <div v-for="b in doing" :key="b.id" class="ml-doing" @click="openDetail(b)">
          <b>{{ b.title }}</b>
          <span class="ml-bar"><em :style="{ width: (progressOf(b) || 12) + '%' }"></em></span>
          <small>{{ progressOf(b) !== null ? progressOf(b) + '%' : statusOf(b) || '进行中' }} <i>{{ ratingOf(b) ? '★ ' + ratingOf(b) : '' }}</i></small>
        </div>
        <div v-if="!doing.length" class="ml-guide side"><Icon name="chart" :size="15" /><span>加「在看 / 在玩」或「进度:N」标签</span><button @click="go('/')">去设置</button></div>
      </aside>
    </div>

    <!-- 在线添加：类型 tab + 搜索 + 结果海报 -->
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
        <p class="ol-tip">数据来自 TVMaze / iTunes / Kitsu / Steam / App Store，全部免 Key。</p>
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

    <!-- 详情页：左海报 + 右信息 + 我的记录 + 关联 -->
    <div v-if="active" class="md-ov" @click.self="closeDetail">
      <div class="md-sheet">
        <button class="md-x" title="关闭（Esc）" @click="closeDetail"><Icon name="x" :size="16" /></button>
        <div class="md-banner">
          <img v-if="coverOf(active)" :src="coverOf(active)" alt="" />
          <span class="md-banner-shade"></span>
        </div>
        <div class="md-body">
          <div class="md-poster">
            <img v-if="coverOf(active)" :src="coverOf(active)" :alt="active.title" />
            <span v-else class="md-poster-ph">{{ initial(active.title) }}</span>
          </div>
          <div class="md-info">
            <div class="md-kicker">{{ kindOf(active) }} · {{ statusOf(active) || '未标记' }}</div>
            <h2>{{ active.title }}</h2>
            <div class="md-sub">{{ active.content || '未填写作者 / 年份' }}</div>
            <div class="md-score">
              <b>{{ ratingOf(active) && ratingOf(active) !== true ? ratingOf(active) : '—' }}</b><small>/10</small>
            </div>
            <div class="md-prog">
              <span><em :style="{ width: (progressOf(active) || 0) + '%' }"></em></span>
              <i>{{ progressOf(active) !== null ? progressOf(active) + '%' : '未记录进度' }}</i>
            </div>
            <div class="md-tags">
              <i v-for="t in plainTags(active)" :key="t">{{ t }}</i>
            </div>
            <div class="md-actions">
              <button v-if="active.url" class="btn" @click="openLink(active)">打开链接</button>
              <button class="btn ghost" @click="go('/')">在收藏中编辑</button>
            </div>
          </div>
        </div>
        <!-- v3.1.4 笔记/评论区 -->
        <div class="md-notes">
          <h3><Icon name="message-circle" :size="13" /> 观影手记 <span>({{ (active.notes || []).length }})</span></h3>
          <div v-if="(active.notes || []).length" class="md-note-list">
            <div v-for="(n, i) in (active.notes || []).slice().reverse()" :key="i" class="md-note">
              <b>{{ String(n.at || '').slice(0, 10) }}</b>
              <p>{{ n.text }}</p>
            </div>
          </div>
          <div v-else class="md-note-empty">还没有手记，看完写两句吧</div>
          <div class="md-note-add">
            <textarea v-model="commentDraft" placeholder="记录一下你的观后感…（回车发送）" rows="2" @keydown.enter.exact.prevent="addNoteForActive" />
            <button class="btn sm" :disabled="!commentDraft.trim()" @click="addNoteForActive">添加</button>
          </div>
        </div>
        <div v-if="relations.length" class="md-rel">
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
      </div>
    </div>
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

.ml-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 24px 0; }
.ml-stat { position: relative; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 18px 20px; display: flex; flex-direction: column; gap: 4px; overflow: hidden; box-shadow: var(--eo-shadow-soft); }
.ml-stat b { font-size: 30px; font-weight: 600; color: var(--eo-primary-deep); }
.ml-stat span { font-size: 12px; color: var(--eo-ink-soft); }
.ml-stat i { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; }
.ml-stat .c1 { background: #E2A94F; }
.ml-stat .c2 { background: #6FB573; }
.ml-stat .c3 { background: #6FA5D8; }
.ml-stat .c4 { background: #9C85D6; }
.ml-cats { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 24px; }
.ml-cats button { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-soft); font-size: 12px; padding: 7px 16px; border-radius: 999px; cursor: pointer; }
.ml-cats button.on { background: var(--eo-primary); color: #fff; border-color: var(--eo-primary); }
.ml-cols { display: grid; grid-template-columns: 1fr 320px; gap: 24px; }
.ml-main-col { min-width: 0; display: flex; flex-direction: column; gap: 26px; }
.ml-sec h3, .ml-side h3 { font-size: 16px; font-weight: 600; margin: 0 0 14px; display: flex; align-items: center; gap: 8px; }
.ml-sec h3 span, .ml-side h3 span { font-size: 11px; color: var(--eo-ink-faint); font-weight: 400; }
.ml-posters { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px; }
.ml-posters.sm { grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); }
.ml-poster { display: flex; flex-direction: column; gap: 4px; background: transparent; border: 0; padding: 0; text-align: left; cursor: pointer; color: inherit; }
.ml-poster-img { position: relative; aspect-ratio: 3/4; border-radius: 11px; overflow: hidden; display: flex; align-items: center; justify-content: center; border: 1px solid var(--eo-glass-border); box-shadow: var(--eo-shadow-soft); background: var(--eo-chip); transform-origin: center bottom; will-change: transform; transition: transform .22s cubic-bezier(.22,.61,.36,1), box-shadow .22s ease; }
/* 只让海报浮起，标题与状态文字保持不动 */
.ml-poster:hover .ml-poster-img { transform: translateY(-4px) scale(1.025); box-shadow: 0 16px 30px -16px rgba(30,30,28,.42); }
.ml-poster-img img { width: 100%; height: 100%; object-fit: cover; position: relative; z-index: 1; opacity: 0; transition: opacity .28s ease; }
.ml-poster-img img.is-loaded { opacity: 1; }
/* 封面骨架：加载中显示柔和高光，避免长时间空白 */
.ml-poster-img::before {
  content: ''; position: absolute; inset: 0; z-index: 0;
  background: linear-gradient(100deg, var(--eo-chip) 20%, rgba(255,255,255,.5) 40%, var(--eo-chip) 60%);
  background-size: 220% 100%; animation: ml-shimmer 1.4s ease-in-out infinite;
}
@keyframes ml-shimmer { 0% { background-position: 160% 0; } 100% { background-position: -60% 0; } }
@media (prefers-reduced-motion: reduce) { .ml-poster-img::before { animation: none; } }
.ml-poster-img b { font-size: 30px; color: var(--eo-primary-deep); opacity: .55; }
.ml-score { position: absolute; right: 5px; top: 5px; background: rgba(255,255,255,.88); color: var(--eo-primary-deep); font-size: 10px; font-style: normal; padding: 2px 5px; border-radius: 5px; }
.ml-kind { position: absolute; left: 5px; bottom: 5px; font-style: normal; font-size: 9px; color: #fff; background: rgba(30,30,28,.42); backdrop-filter: blur(6px); padding: 2px 6px; border-radius: 5px; letter-spacing: .3px; }
.ml-poster-title { font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ml-poster-sub { font-size: 10px; color: var(--eo-ink-faint); }
.ml-side { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 16px; padding: 18px; align-self: start; box-shadow: var(--eo-shadow-soft); }
.ml-doing { padding: 10px 0; border-bottom: 1px solid var(--eo-glass-border); display: flex; flex-direction: column; gap: 6px; cursor: pointer; }
.ml-doing:last-child { border-bottom: 0; }
.ml-doing:hover b { color: var(--eo-primary-deep); }
.ml-doing b { font-size: 12px; font-weight: 500; transition: color .16s; }
.ml-bar { display: block; height: 5px; background: var(--eo-chip); border-radius: 999px; overflow: hidden; }
.ml-bar em { display: block; height: 100%; background: var(--eo-primary); }
.ml-doing small { font-size: 10px; color: var(--eo-ink-faint); display: flex; justify-content: space-between; }
.ml-doing small i { color: var(--eo-primary); font-style: normal; }
.ml-guide { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--eo-ink-soft); font-size: 12px; padding: 22px 14px; border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
.ml-guide span { flex: 1; min-width: 140px; }
.ml-guide button { border: 0; background: var(--eo-chip); color: var(--eo-primary-deep); font-size: 11px; padding: 5px 10px; border-radius: 7px; cursor: pointer; }
.ml-guide.side { padding: 16px 12px; }

/* ---- 详情浮层 ---- */
.md-ov { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: clamp(12px, 3vw, 40px); background: rgba(28, 28, 26, .42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: md-fade .18s ease; }
@keyframes md-fade { from { opacity: 0 } to { opacity: 1 } }
.md-sheet { position: relative; width: min(880px, 100%); max-height: 100%; overflow-y: auto; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 22px; box-shadow: 0 30px 80px -30px rgba(20,20,18,.45); animation: md-pop .22s cubic-bezier(.2,.8,.3,1); }
@keyframes md-pop { from { opacity: 0; transform: translateY(14px) scale(.98) } to { opacity: 1; transform: none } }
.md-x { position: absolute; top: 12px; right: 12px; z-index: 2; width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(255,255,255,.4); background: rgba(30,30,28,.32); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; backdrop-filter: blur(8px); }
.md-banner { position: relative; height: 150px; overflow: hidden; background: linear-gradient(120deg, #F3E4C8, #DCEAF7 52%, #E6DFF8); }
.md-banner img { width: 100%; height: 100%; object-fit: cover; transform: scale(1.1); filter: saturate(.9); }
.md-banner-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(30,30,28,.05), var(--eo-surface) 96%); }
.md-body { display: grid; grid-template-columns: 172px 1fr; gap: 22px; padding: 0 clamp(18px, 3.4vw, 30px) 6px; margin-top: -62px; position: relative; }
.md-poster { aspect-ratio: 3/4; border-radius: 14px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); box-shadow: 0 18px 34px -20px rgba(30,30,28,.5); display: flex; align-items: center; justify-content: center; }
.md-poster img { width: 100%; height: 100%; object-fit: cover; }
.md-poster-ph { font-size: 46px; color: var(--eo-primary-deep); opacity: .5; }
.md-info { min-width: 0; padding-top: 52px; display: flex; flex-direction: column; gap: 8px; }
.md-kicker { font-size: 11px; color: var(--eo-ink-faint); letter-spacing: .06em; }
.md-info h2 { margin: 0; font-size: clamp(20px, 2.6vw, 28px); font-weight: 700; line-height: 1.25; }
.md-sub { font-size: 12.5px; color: var(--eo-ink-soft); }
.md-score { display: flex; align-items: baseline; gap: 3px; color: var(--eo-primary-deep); }
.md-score b { font-size: 30px; font-weight: 700; line-height: 1; }
.md-score small { font-size: 12px; color: var(--eo-ink-faint); }
.md-prog { display: flex; flex-direction: column; gap: 4px; max-width: 340px; }
.md-prog span { display: block; height: 6px; border-radius: 999px; background: var(--eo-chip); overflow: hidden; }
.md-prog em { display: block; height: 100%; background: var(--eo-primary); border-radius: 999px; }
.md-prog i { font-style: normal; font-size: 11px; color: var(--eo-ink-faint); }
.md-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.md-tags i { font-style: normal; font-size: 11px; color: var(--eo-ink-soft); background: var(--eo-chip); border: 1px solid var(--eo-glass-border); border-radius: 999px; padding: 3px 10px; }
.md-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
.md-rel { padding: 20px clamp(18px, 3.4vw, 30px) 24px; border-top: 1px solid var(--eo-glass-border); margin-top: 18px; }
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
  .md-body { grid-template-columns: 120px 1fr; }
  .md-info { padding-top: 44px; }
}

/* v3.1.4 观影手记 */
.md-notes { padding: 18px clamp(18px, 3.4vw, 30px) 6px; border-top: 1px solid var(--eo-glass-border); margin-top: 12px; }
.md-notes h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 12px; font-size: 13px; font-weight: 600; color: var(--eo-ink-soft); }
.md-notes h3 span { font-weight: 400; color: var(--eo-ink-faint); font-size: 11px; }
.md-note-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 12px; }
.md-note { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 12px; padding: 10px 12px; }
.md-note b { font-size: 10.5px; color: var(--eo-ink-faint); display: block; margin-bottom: 4px; font-weight: 600; }
.md-note p { font-size: 12px; line-height: 1.55; color: var(--eo-ink); margin: 0; white-space: pre-wrap; }
.md-note-empty { font-size: 11.5px; color: var(--eo-ink-faint); padding: 12px; text-align: center; border: 1px dashed var(--eo-glass-border); border-radius: 10px; margin-bottom: 10px; }
.md-note-add { display: flex; flex-direction: column; gap: 6px; }
.md-note-add textarea { width: 100%; border: 1px solid var(--eo-glass-border); border-radius: 10px; padding: 9px 12px; font-size: 12px; font-family: inherit; resize: vertical; background: var(--eo-surface); color: var(--eo-ink); outline: none; }
.md-note-add textarea:focus { border-color: var(--eo-primary); }
.md-note-add button { align-self: flex-end; }
/* ---- 在线添加 ---- */
.ml-online { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--eo-glass-border); border-radius: 9px; background: var(--eo-surface); color: var(--eo-primary-deep); font-size: 12px; font-weight: 600; padding: 8px 13px; cursor: pointer; }
.ml-online:hover { border-color: var(--eo-primary); }
.ol-ov { position: fixed; inset: 0; z-index: 70; display: flex; align-items: center; justify-content: center; padding: clamp(12px, 3vw, 36px); background: rgba(28, 28, 26, .42); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.ol-sheet { width: min(900px, 100%); max-height: 100%; overflow-y: auto; background: var(--eo-surface); border: 1px solid var(--eo-glass-border); border-radius: 20px; box-shadow: 0 30px 80px -30px rgba(20, 20, 18, .45); padding: 16px clamp(14px, 2.4vw, 22px) 22px; }
.ol-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.ol-head b { font-size: 15px; font-weight: 700; color: var(--eo-ink); }
.ol-x { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-chip); color: var(--eo-ink-soft); font-size: 17px; line-height: 1; cursor: pointer; }
.ol-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.ol-tabs button { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-soft); font-size: 12px; padding: 6px 14px; border-radius: 999px; cursor: pointer; }
.ol-tabs button.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.ol-search { display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 1px solid var(--eo-glass-border); border-radius: 999px; background: var(--eo-bg); color: var(--eo-ink-faint); }
.ol-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--eo-ink); font-size: 13px; padding: 10px 0; }
.ol-go { flex: none; border: 0; border-radius: 999px; background: var(--eo-primary); color: #fff; font-size: 12px; font-weight: 700; padding: 7px 14px; cursor: pointer; }
.ol-go:disabled { opacity: .6; cursor: default; }
.ol-tip { margin: 8px 2px 12px; font-size: 10.5px; color: var(--eo-ink-faint); }
.ol-msg { padding: 22px 14px; text-align: center; font-size: 12.5px; color: var(--eo-ink-soft); border: 1px dashed var(--eo-glass-border); border-radius: 12px; background: var(--eo-glass); }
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
