<script setup>
// v3.2.0 书库 / 媒体库统一详情编辑：状态、进度、评分、作者、年份、类型、页码/集数、片单、
// 书摘 / 阅读日志、单集记录、封面上传、链接导入补全、导出 JSON、提醒任务。
import { reactive, ref, watch, computed } from 'vue'
import { useAppStore } from '../stores/app.js'
import { usePreview } from '../stores/preview.js'
import GlassBottomSheet from './GlassBottomSheet.vue'
import GlassUploader from './GlassUploader.vue'
import Icon from './Icon.vue'
import { compressCover } from '../lib/img.js'
import { fetchProductMeta } from '../lib/cover.js'
import { coverUrlFor, coverFallback } from '../lib/onlineCache.js'
import {
  statusOf, progressOf, ratingOf, creatorOf, yearOf, genresOf, categoryOf, isFavorite,
  tagVal, BOOK_STATUS, MEDIA_STATUS_ALL, MUSIC_STATUS
} from '../lib/library.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  item: { type: Object, default: null },
  kind: { type: String, default: 'book' } // book | media
})
const emit = defineEmits(['close', 'updated'])
const store = useAppStore()
const preview = usePreview()

const d = reactive({})
const metas = reactive({ loading: false, msg: '', err: '' })
const quoteInput = ref('')
const logInput = ref('')
const epInput = ref({ season: '', episode: '', rating: '', note: '' })

// v3.2.11：音乐条目单独分支（想听/在听/听过/搁置 + 艺人/音乐分类 + 内置迷你播放器）
const isMusic = computed(() => !!(props.item && ((props.item.tags || []).includes('音乐') || props.item.kind === '音乐')))
const statusOptions = computed(() => {
  if (props.kind === 'book') return BOOK_STATUS
  return isMusic.value ? MUSIC_STATUS : MEDIA_STATUS_ALL
})
const creatorPlaceholder = computed(() => {
  if (props.kind === 'book') return '如：刘慈欣'
  return isMusic.value ? '如：周杰伦 / 乐队' : '如：诺兰'
})
const mediaCatOptions = computed(() => {
  const base = Array.isArray(store.data.mediaCategories) ? store.data.mediaCategories.slice() : []
  const cur = String(d.category || '').trim()
  if (cur && !base.includes(cur)) base.unshift(cur)
  return base
})
const musicCatOptions = computed(() => {
  const base = Array.isArray(store.data.musicCategories) ? store.data.musicCategories.slice() : []
  ;(genresOf(props.item) || []).forEach((g) => { if (!base.includes(g)) base.push(g) })
  return base
})
const coverSrc = computed(() => {
  const u = String(d.cover || '')
  if (!/^(data:image\/|https?:)/i.test(u)) return ''
  return /^data:/i.test(u) ? u : coverUrlFor(u, 400)
})
const pct = computed(() => Number(d.progress) || 0)
const current = computed(() => props.item || {})

function fmtOf(rec) { return String(tagVal(rec, '格式:') || 'EPUB').toUpperCase() }

// ---- 内置迷你播放器（音乐详情页；替代原生 audio 控件，带试听标识与来源） ----
const audioEl = ref(null)
const ap = reactive({ playing: false, cur: 0, dur: 0 })
const audioPct = computed(() => (ap.dur > 0 ? Math.min(100, (ap.cur / ap.dur) * 100) : 0))
function fmtTime(s) {
  const n = Number(s) || 0
  if (!Number.isFinite(n) || n < 0) return '0:00'
  return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
}
function stopAudio() {
  const a = audioEl.value
  if (a) { try { a.pause() } catch (e) { /* ignore */ } }
  ap.playing = false; ap.cur = 0; ap.dur = 0
}
function toggleAudio() {
  const a = audioEl.value
  if (!a) return
  if (a.paused) {
    Promise.resolve(a.play()).catch(() => {
      store.showToast && store.showToast('播放失败，可点右侧新窗口打开试听')
    })
  } else { try { a.pause() } catch (e) { /* ignore */ } }
}
function onAudioTime() {
  const a = audioEl.value
  if (!a) return
  ap.cur = a.currentTime || 0
  ap.dur = Number.isFinite(a.duration) ? a.duration : 0
}
function onAudioSeek(e) {
  const a = audioEl.value
  if (!a || !ap.dur) return
  const r = e.currentTarget.getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
  try { a.currentTime = ratio * ap.dur; onAudioTime() } catch (e) { /* ignore */ }
}
function openAudio() {
  const u = String((props.item && props.item.audioUrl) || '').trim()
  if (/^https?:\/\//i.test(u)) { try { window.open(u, '_blank', 'noopener') } catch (e) { /* ignore */ } }
}
function toggleGenre(g) {
  const cur = genresOf(props.item)
  const has = cur.includes(g)
  const next = has ? cur.filter((x) => x !== g) : [...cur, g]
  d.genres = next.join('、')
  commit({ genres: next }, has ? '已移除音乐分类：' + g : '已添加音乐分类：' + g)
}

function reset() {
  const it = props.item
  if (!it) return
  stopAudio()
  Object.assign(d, {
    title: it.title || '', creator: creatorOf(it), year: yearOf(it),
    category: categoryOf(it), genres: genresOf(it).join('、'),
    status: statusOf(it), progress: progressOf(it), rating: ratingOf(it) ?? 0,
    totalPages: it.totalPages ?? '', currentPage: it.currentPage ?? '',
    totalEpisodes: it.totalEpisodes ?? '', currentEpisode: it.currentEpisode ?? '', season: it.season ?? '',
    publisher: it.publisher || '', isbn: it.isbn || '', location: it.location || '', series: it.series || '',
    platform: it.platform || '', durationMinutes: it.durationMinutes ?? '', rewatchCount: it.rewatchCount || 0,
    lists: (it.lists || []).join('、'), cover: it.cover || '', sourceUrl: it.sourceUrl || it.url || '',
    favorite: isFavorite(it), startedAt: it.startedAt || '', finishedAt: it.finishedAt || '', noteDraft: '',
    readingLogText: '', readingLogPage: it.currentPage ?? ''
  })
  metas.loading = false; metas.msg = ''; metas.err = ''
  quoteInput.value = ''; logInput.value = ''
  epInput.value = { season: it.season || '', episode: (Number(it.currentEpisode) || 0) + 1, rating: '', note: '' }
}
watch(() => [props.show, props.item && props.item.id], reset, { immediate: true })

function applyRec(r) {
  if (r && r.ok && r.data) emit('updated', r.data)
  else if (props.item) {
    const fresh = (store.live?.collections || []).find((x) => x.id === props.item.id)
    if (fresh) emit('updated', fresh)
  }
}
function commit(patch, msg) {
  if (!props.item) return
  const r = store.updateCollection(props.item.id, patch)
  if (r && r.ok) {
    applyRec(r)
    if (msg) store.showToast && store.showToast(msg)
  } else {
    store.showToast && store.showToast((r && r.error) || '保存失败')
  }
}
function saveFields(keys) {
  const patch = {}
  keys.forEach((k) => { patch[k] = d[k] })
  patch.genres = String(d.genres || '').split(/[,，、/]/).map((s) => s.trim()).filter(Boolean)
  patch.lists = String(d.lists || '').split(/[,，、]/).map((s) => s.trim()).filter(Boolean)
  if (d.category !== categoryOf(props.item)) {
    // 分类写入标签：替换旧自定义分类标签，保留其他标签
    const oldCat = categoryOf(props.item)
    const base = (props.item.tags || []).filter((t) => t !== oldCat)
    if (d.category) base.push(String(d.category).trim().slice(0, 16))
    patch.tags = base
    patch.status = d.status
  }
  commit(patch, '已自动保存')
}
function setStatus(st) {
  d.status = st
  const doneWord = props.kind === 'book' ? '已读' : (isMusic.value ? '听过' : '看过')
  const wantWord = props.kind === 'book' ? '想读' : (isMusic.value ? '想听' : '想看')
  if (st === doneWord) d.progress = 100
  else if (st === wantWord && !d.progress) d.progress = 0
  const patch = { status: st }
  if (st === doneWord) patch.progress = 100
  commit(patch, '状态已更新：' + st)
  reset()
}
function setProgress(v) {
  const n = Math.max(0, Math.min(100, Math.round(Number(v) || 0)))
  d.progress = n
  if (props.kind === 'book' && d.totalPages) d.currentPage = Math.round((n / 100) * Number(d.totalPages))
  if (props.kind !== 'book' && d.totalEpisodes) d.currentEpisode = Math.round((n / 100) * Number(d.totalEpisodes))
}
function bumpProgress(delta) {
  setProgress(pct.value + delta)
  commit({ progress: d.progress }, delta > 0 ? '进度 +' + delta + '%' : '进度 ' + d.progress + '%')
}
function markDone() {
  const st = props.kind === 'book' ? '已读' : (isMusic.value ? '听过' : '看过')
  commit({ status: st, progress: 100 }, '已完成')
  reset()
}
function bumpEpisode() {
  const next = (Number(props.item.currentEpisode) || 0) + 1
  const patch = { currentEpisode: next }
  if (props.item.totalEpisodes) patch.progress = Math.min(100, Math.round((next / Number(props.item.totalEpisodes)) * 100))
  if (props.item.totalEpisodes && next >= Number(props.item.totalEpisodes)) {
    patch.status = '看过'
    patch.finishedAt = new Date().toISOString().slice(0, 10)
  }
  commit(patch, '已看到第 ' + next + ' 集')
  reset()
}

async function onPickCover(file) {
  if (!file) return
  try {
    const url = await compressCover(file)
    d.cover = url
    commit({ cover: url }, '封面已更新')
  } catch (e) {
    store.showToast && store.showToast(e.message || '封面处理失败')
  }
}

async function resolveMeta() {
  const link = String(d.sourceUrl || '').trim()
  if (!/^https?:\/\//i.test(link)) { metas.err = '请先填写以 http(s) 开头的链接'; return }
  metas.loading = true; metas.err = ''; metas.msg = ''
  try {
    const r = await fetchProductMeta(link)
    if (!r || !r.ok) { metas.err = (r && r.error) || '解析失败，可手动补全'; return }
    const patch = {}
    if (r.image && !d.cover) { d.cover = r.image; patch.cover = r.image }
    if (r.creator && !d.creator) { d.creator = r.creator; patch.creator = r.creator }
    if (r.year && !d.year) { d.year = r.year; patch.year = r.year }
    if (r.genres && r.genres.length && !d.genres) { d.genres = r.genres.join('、'); patch.genres = r.genres }
    if (r.totalPages && !d.totalPages) { d.totalPages = r.totalPages; patch.totalPages = r.totalPages }
    if (r.publisher && !d.publisher) { d.publisher = r.publisher; patch.publisher = r.publisher }
    if (r.isbn && !d.isbn) { d.isbn = r.isbn; patch.isbn = r.isbn }
    if (r.totalEpisodes && !d.totalEpisodes) { d.totalEpisodes = r.totalEpisodes; patch.totalEpisodes = r.totalEpisodes }
    if (r.platform && !d.platform) { d.platform = r.platform; patch.platform = r.platform }
    if (r.durationMinutes && !d.durationMinutes) { d.durationMinutes = r.durationMinutes; patch.durationMinutes = r.durationMinutes }
    if (r.title && (!d.title || d.title === props.item.title)) { d.title = r.title; patch.title = r.title }
    patch.sourceUrl = link
    if (Object.keys(patch).length > 1) {
      commit(patch, '已补全公开元数据')
      metas.msg = '已从页面补全：' + Object.keys(patch).filter((k) => k !== 'sourceUrl').join(' / ')
    } else {
      commit({ sourceUrl: link })
      metas.msg = '页面未提供可补全字段，已保留链接，可手动填写'
    }
  } catch (e) {
    metas.err = '解析失败：' + (e && e.message ? e.message : '网络不可用')
  } finally {
    metas.loading = false
  }
}

function addQuote() {
  const text = quoteInput.value.trim()
  if (!text || !props.item) return
  const quotes = [...(props.item.quotes || []), { text, page: Number(d.currentPage) || null, at: new Date().toISOString().slice(0, 10) }]
  commit({ quotes }, '已保存书摘')
  quoteInput.value = ''
  reset()
}
function addLog() {
  const note = logInput.value.trim()
  if (!note || !props.item) return
  const logs = [...(props.item.readingLogs || []), { at: new Date().toISOString().slice(0, 10), page: Number(d.readingLogPage) || null, note }]
  const patch = { readingLogs: logs }
  if (d.readingLogPage !== '' && d.readingLogPage !== null) patch.currentPage = Number(d.readingLogPage)
  commit(patch, '已添加阅读日志')
  logInput.value = ''
  reset()
}
function addEpisodeLog() {
  const e = epInput.value
  if (!props.item) return
  const ep = Number(e.episode) || 0
  if (ep <= 0) return
  const logs = [...(props.item.episodeLogs || []), {
    season: Number(e.season) || null, episode: ep, rating: Number(e.rating) || null,
    note: String(e.note || '').trim(), at: new Date().toISOString().slice(0, 10)
  }]
  const patch = { episodeLogs: logs }
  if (ep > (Number(props.item.currentEpisode) || 0)) {
    patch.currentEpisode = ep
    if (props.item.totalEpisodes) patch.progress = Math.min(100, Math.round((ep / Number(props.item.totalEpisodes)) * 100))
  }
  commit(patch, '已记录第 ' + ep + ' 集')
  reset()
}
function addReminder() {
  if (!props.item) return
  const due = (props.item.extraMeta && props.item.extraMeta.releaseDate) || new Date().toISOString().slice(0, 10)
  const r = store.addTask({
    title: '提醒：《' + props.item.title + '》' + (props.item.totalEpisodes ? '更新' : '上线'), taskKind: 'todo',
    note: '来自媒体库提醒' + (props.item.sourceUrl ? '\n' + props.item.sourceUrl : ''),
    dueDate: due, tags: ['媒体提醒']
  })
  store.showToast && store.showToast(r && r.ok ? '已创建提醒任务（截止 ' + due + '）' : '创建失败')
}
function exportJson() {
  if (!props.item) return
  try {
    const blob = new Blob([JSON.stringify(props.item, null, 2)], { type: 'application/json;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = (props.item.title || 'item').replace(/[\\/:*?"<>|]/g, '_') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
    store.showToast && store.showToast('已导出 JSON')
  } catch (e) { store.showToast && store.showToast('导出失败') }
}
function openLink() {
  const u = String(props.item.url || props.item.sourceUrl || '').trim()
  if (/^https?:\/\//i.test(u)) { try { window.open(u, '_blank', 'noopener') } catch (e) {} }
}
function onCoverErr(e) {
  try { coverFallback(e, d.cover) } catch (_) {}
}
</script>

<template>
  <GlassBottomSheet v-if="item" :show="show" :title="'编辑 · ' + (item.title || '详情')" @close="$emit('close')">
    <div class="ld">
      <div class="ld-head">
        <div class="ld-cover">
          <img v-if="coverSrc" :src="coverSrc" loading="lazy" decoding="async" :alt="d.title" @error="onCoverErr" />
          <b v-else>{{ String(d.title || '书').slice(0, 1) }}</b>
          <button v-if="d.favorite" class="ld-fav" title="取消收藏" @click="d.favorite = false; commit({ favorite: false })"><Icon name="heart" :size="14" /></button>
        </div>
        <div class="ld-fields">
          <label class="ld-f"><span>标题</span><input v-model="d.title" maxlength="120" @change="saveFields(['title'])" /></label>
          <div class="ld-row">
            <label class="ld-f"><span>{{ kind === 'book' ? '作者' : (isMusic ? '艺人' : '导演 / 艺人') }}</span><input v-model="d.creator" :placeholder="creatorPlaceholder" @change="saveFields(['creator'])" /></label>
            <label class="ld-f sm"><span>年份</span><input v-model="d.year" maxlength="4" placeholder="2020" @change="saveFields(['year'])" /></label>
          </div>
          <div class="ld-row">
            <label class="ld-f"><span>自定义分类</span>
              <select v-if="kind !== 'book'" v-model="d.category" @change="saveFields(['category'])">
                <option value="">未分类</option>
                <option v-for="c in mediaCatOptions" :key="c" :value="c">{{ c }}</option>
              </select>
              <template v-else>
                <input v-model="d.category" list="ld-cats" maxlength="16" placeholder="文学 / 科幻…" @change="saveFields(['category'])" />
                <datalist id="ld-cats"><option v-for="c in (store.live.collections || []).map(x => categoryOf(x)).filter(Boolean)" :key="c" :value="c" /></datalist>
              </template>
            </label>
            <div v-if="isMusic" class="ld-f"><span>音乐分类（可多选）</span>
              <div v-if="musicCatOptions.length" class="ld-chiprow">
                <button v-for="g in musicCatOptions" :key="g" type="button" class="ld-mini" :class="{ on: genresOf(item).includes(g) }" @click="toggleGenre(g)">{{ g }}</button>
              </div>
              <div v-else class="ld-tags-empty">还没有音乐分类，可在媒体库「管理分类 → 音乐分类」里新增</div>
            </div>
            <label v-else class="ld-f"><span>类型（顿号分隔）</span><input v-model="d.genres" placeholder="科幻、悬疑" @change="saveFields(['genres'])" /></label>
          </div>
          <div class="ld-row">
            <label class="ld-f"><span>状态</span>
              <select v-model="d.status" @change="setStatus(d.status)">
                <option value="">未标记</option>
                <option v-for="s in statusOptions" :key="s" :value="s">{{ s }}</option>
              </select>
            </label>
            <label class="ld-f sm"><span>评分（0–10）</span><input type="number" min="0" max="10" step="0.5" v-model="d.rating" @change="saveFields(['rating'])" /></label>
          </div>
        </div>
      </div>

      <!-- 状态快捷条 -->
      <div class="ld-chips" role="group" aria-label="状态快捷切换">
        <button v-for="s in statusOptions" :key="s" class="ld-chip" :class="{ on: d.status === s }" @click="setStatus(s)">{{ s }}</button>
        <button class="ld-chip fav" :class="{ on: d.favorite }" @click="d.favorite = !d.favorite; commit({ favorite: d.favorite }, d.favorite ? '已收藏' : '已取消收藏')">
          <Icon name="heart" :size="12" /> {{ d.favorite ? '已收藏' : '收藏' }}
        </button>
      </div>

      <!-- 进度区（音乐条目隐藏，改为音乐信息 + 播放器） -->
      <section v-if="!isMusic" class="ld-sec">
        <h4><Icon name="chart" :size="13" /> 进度 <b>{{ pct }}%</b></h4>
        <input class="ld-range" type="range" min="0" max="100" step="1" v-model.number="d.progress" aria-label="进度百分比"
          @input="setProgress($event.target.value)" @change="commit({ progress: d.progress }, '进度 ' + d.progress + '%'); reset()" />
        <div class="ld-quick">
          <template v-if="kind === 'book'">
            <button class="btn sm" @click="bumpProgress(10)">+10%</button>
            <button class="btn sm" @click="bumpProgress(-10)">-10%</button>
            <button class="btn sm ghost" @click="markDone">标记已读</button>
          </template>
          <template v-else>
            <button class="btn sm" @click="bumpEpisode">+1 集</button>
            <button class="btn sm" @click="bumpProgress(10)">+10%</button>
            <button class="btn sm ghost" @click="markDone">标记看完</button>
          </template>
        </div>
        <div v-if="kind === 'book'" class="ld-row wrap">
          <label class="ld-f sm"><span>总页数</span><input type="number" min="0" v-model="d.totalPages" @change="saveFields(['totalPages', 'currentPage', 'progress'])" /></label>
          <label class="ld-f sm"><span>当前页</span><input type="number" min="0" v-model="d.currentPage" @change="saveFields(['currentPage', 'totalPages', 'progress'])" /></label>
          <label class="ld-f"><span>出版社</span><input v-model="d.publisher" @change="saveFields(['publisher'])" /></label>
          <label class="ld-f"><span>ISBN</span><input v-model="d.isbn" @change="saveFields(['isbn'])" /></label>
          <label class="ld-f"><span>系列</span><input v-model="d.series" @change="saveFields(['series'])" /></label>
          <label class="ld-f"><span>存放位置</span><input v-model="d.location" placeholder="书架 A2" @change="saveFields(['location'])" /></label>
        </div>
        <div v-else class="ld-row wrap">
          <label class="ld-f sm"><span>总集数</span><input type="number" min="0" v-model="d.totalEpisodes" @change="saveFields(['totalEpisodes', 'currentEpisode', 'progress'])" /></label>
          <label class="ld-f sm"><span>当前集</span><input type="number" min="0" v-model="d.currentEpisode" @change="saveFields(['currentEpisode', 'totalEpisodes', 'progress'])" /></label>
          <label class="ld-f sm"><span>季</span><input type="number" min="0" v-model="d.season" @change="saveFields(['season'])" /></label>
          <label class="ld-f"><span>平台</span><input v-model="d.platform" placeholder="B站 / Netflix" @change="saveFields(['platform'])" /></label>
          <label class="ld-f sm"><span>单集分钟</span><input type="number" min="0" v-model="d.durationMinutes" @change="saveFields(['durationMinutes'])" /></label>
          <label class="ld-f sm"><span>重看次数</span><input type="number" min="0" v-model="d.rewatchCount" @change="saveFields(['rewatchCount'])" /></label>
          <label class="ld-f"><span>片单 / 清单</span><input v-model="d.lists" placeholder="周末片单、治愈系" @change="saveFields(['lists'])" /></label>
        </div>
      </section>

      <!-- v3.2.11 音乐信息（仅音乐条目） -->
      <section v-if="isMusic" class="ld-sec">
        <h4><Icon name="music" :size="13" /> 音乐信息</h4>
        <div class="ld-row wrap">
          <label class="ld-f"><span>平台</span><input v-model="d.platform" placeholder="Audius / 网易云 / QQ 音乐" @change="saveFields(['platform'])" /></label>
          <label class="ld-f sm"><span>时长（分钟）</span><input type="number" min="0" v-model="d.durationMinutes" @change="saveFields(['durationMinutes'])" /></label>
        </div>
      </section>

      <!-- 在线音频（迷你播放器：Audius 完整播放 / iTunes 30 秒试听） -->
      <section v-if="item.audioUrl" class="ld-sec">
        <h4><Icon name="music" :size="13" /> 在线音频
          <span class="ld-audio-tag" :class="{ preview: item.audioPreview }">{{ item.audioPreview ? '30 秒试听' : '完整播放' }}</span>
        </h4>
        <div class="ld-player">
          <button class="ld-pbtn" :title="ap.playing ? '暂停' : '播放'" :aria-label="ap.playing ? '暂停' : '播放'" @click="toggleAudio">
            <Icon :name="ap.playing ? 'pause' : 'play'" :size="16" />
          </button>
          <div class="ld-pmid">
            <div class="ld-pbar" role="slider" aria-label="播放进度" :aria-valuenow="Math.round(audioPct)" @click="onAudioSeek">
              <span class="ld-pfill" :style="{ width: audioPct + '%' }"></span>
            </div>
            <div class="ld-ptime"><span>{{ fmtTime(ap.cur) }}</span><span>{{ fmtTime(ap.dur) }}</span></div>
          </div>
          <button class="ld-plink" title="在新窗口打开音频" @click="openAudio"><Icon name="external" :size="14" /></button>
        </div>
        <p class="ld-tip">来源：{{ item.audioSource || '在线音乐' }}。<template v-if="item.audioPreview">当前条目为 30 秒试听音源；可在播放页把正在播的完整曲目「存入媒体库」。</template><template v-else>可直接在播放页（音乐卡双击 / 播放页按钮）继续完整收听。</template></p>
      </section>

      <!-- 链接导入补全 -->
      <section class="ld-sec">
        <h4><Icon name="link" :size="13" /> 来源链接与元数据补全</h4>
        <div class="ld-link-row">
          <input v-model="d.sourceUrl" placeholder="豆瓣 / 微信读书 / Bangumi / IMDb / Open Library 链接" @change="commit({ sourceUrl: d.sourceUrl })" />
          <button class="btn sm" :disabled="metas.loading" @click="resolveMeta">{{ metas.loading ? '解析中…' : '解析补全' }}</button>
        </div>
        <p class="ld-tip">只读取公开页面元数据，不登录、不绕过站点风控；失败时保留链接，可手动补全。</p>
        <div v-if="metas.msg" class="ld-ok">{{ metas.msg }}</div>
        <div v-if="metas.err" class="ld-err">{{ metas.err }}</div>
      </section>

      <!-- 封面 -->
      <section class="ld-sec">
        <h4><Icon name="image" :size="13" /> 封面</h4>
        <div class="ld-row wrap">
          <label class="ld-f"><span>封面地址</span><input v-model="d.cover" placeholder="https://… 或留空" @change="commit({ cover: d.cover })" /></label>
        </div>
        <div class="ld-upload"><GlassUploader label="点击或拖拽上传封面（自动压缩）" @file="onPickCover" /></div>
      </section>

      <!-- 书摘 / 阅读日志（书库） -->
      <template v-if="kind === 'book'">
        <section class="ld-sec">
          <h4><Icon name="quote" :size="13" /> 书摘 / 划线 <span>({{ (item.quotes || []).length }})</span></h4>
          <div v-if="(item.quotes || []).length" class="ld-list">
            <div v-for="(q, i) in (item.quotes || []).slice().reverse()" :key="i" class="ld-item">
              <p>“{{ q.text }}”</p>
              <small>{{ q.at }}<template v-if="q.page"> · 第 {{ q.page }} 页</template></small>
              <button class="ld-del" title="删除书摘" @click="commit({ quotes: (item.quotes || []).filter((_, idx) => idx !== (item.quotes || []).length - 1 - i) }, '已删除书摘'); reset()"><Icon name="x" :size="12" /></button>
            </div>
          </div>
          <div v-else class="ld-empty">把喜欢的句子摘进来，阅读时随手记</div>
          <div class="ld-add">
            <textarea v-model="quoteInput" rows="2" placeholder="输入书摘内容…" />
            <button class="btn sm" :disabled="!quoteInput.trim()" @click="addQuote">保存书摘</button>
          </div>
        </section>
        <section class="ld-sec">
          <h4><Icon name="clock" :size="13" /> 阅读日志 <span>({{ (item.readingLogs || []).length }})</span></h4>
          <div v-if="(item.readingLogs || []).length" class="ld-list">
            <div v-for="(g, i) in (item.readingLogs || []).slice().reverse()" :key="i" class="ld-item">
              <p>{{ g.note }}</p>
              <small>{{ g.at }}<template v-if="g.page"> · 第 {{ g.page }} 页</template></small>
            </div>
          </div>
          <div v-else class="ld-empty">记录每天读了多少、读到哪里</div>
          <div class="ld-add row">
            <input type="number" min="0" v-model="d.readingLogPage" placeholder="页码" style="width:88px" />
            <input v-model="logInput" placeholder="今天读到哪 / 读了多久…" style="flex:1" />
            <button class="btn sm" :disabled="!logInput.trim()" @click="addLog">记录</button>
          </div>
        </section>
      </template>

      <!-- 单集记录（影视 / 动漫等，音乐条目隐藏） -->
      <section v-else-if="!isMusic" class="ld-sec">
        <h4><Icon name="video" :size="13" /> 单集评分记录 <span>({{ (item.episodeLogs || []).length }})</span></h4>
        <div v-if="(item.episodeLogs || []).length" class="ld-list">
          <div v-for="(g, i) in (item.episodeLogs || []).slice().reverse()" :key="i" class="ld-item">
            <p>S{{ g.season || '?' }}E{{ g.episode }}<template v-if="g.rating"> · ★ {{ g.rating }}</template> {{ g.note }}</p>
            <small>{{ g.at }}</small>
          </div>
        </div>
        <div v-else class="ld-empty">给看过的每一集打分、留一句感想</div>
        <div class="ld-add row wrap">
          <input type="number" min="0" v-model="epInput.season" placeholder="季" style="width:64px" />
          <input type="number" min="1" v-model="epInput.episode" placeholder="集" style="width:64px" />
          <input type="number" min="0" max="10" step="0.5" v-model="epInput.rating" placeholder="评分" style="width:74px" />
          <input v-model="epInput.note" placeholder="本集感想…" style="flex:1;min-width:120px" />
          <button class="btn sm" @click="addEpisodeLog">记录</button>
        </div>
        <div class="ld-quick" style="margin-top:10px">
          <button class="btn sm ghost" @click="addReminder"><Icon name="bell" :size="13" /> 创建更新提醒任务</button>
        </div>
      </section>

      <!-- 手记 -->
      <section class="ld-sec">
        <h4><Icon name="note" :size="13" /> {{ kind === 'book' ? '阅读笔记' : (isMusic ? '听歌手记' : '观影手记') }} <span>({{ (item.notes || []).length }})</span></h4>
        <div v-if="(item.notes || []).length" class="ld-list">
          <div v-for="(n, i) in (item.notes || []).slice().reverse()" :key="i" class="ld-item">
            <p>{{ n.text }}</p>
            <small>{{ String(n.at || '').slice(0, 10) }}</small>
          </div>
        </div>
        <div v-else class="ld-empty">还没有笔记，写下第一句感受</div>
        <div class="ld-add">
          <textarea v-model="d.noteDraft" rows="2" placeholder="写点什么…" />
          <button class="btn sm" :disabled="!String(d.noteDraft || '').trim()" @click="commit({ notes: [...(item.notes || []), { text: String(d.noteDraft).trim(), at: new Date().toISOString() }] }, '已添加笔记'); d.noteDraft = ''; reset()">添加笔记</button>
        </div>
      </section>

      <div class="ld-actions">
        <button class="btn sm ghost" @click="preview.open('collection', item.id)">在画布中查看</button>
        <button v-if="item.url || item.sourceUrl" class="btn sm ghost" @click="openLink">打开来源 <Icon name="external" :size="12" /></button>
        <button class="btn sm ghost" @click="exportJson"><Icon name="download" :size="12" /> 导出 JSON</button>
      </div>
      <audio v-if="item.audioUrl" ref="audioEl" :src="item.audioUrl" preload="metadata" class="ld-audio-el"
        @loadedmetadata="onAudioTime" @timeupdate="onAudioTime" @play="ap.playing = true" @pause="ap.playing = false"
        @ended="ap.playing = false; ap.cur = 0"></audio>
    </div>
  </GlassBottomSheet>
</template>

<style scoped>
.ld { display: flex; flex-direction: column; gap: 14px; max-width: 760px; max-height: 74vh; overflow-y: auto; padding: 2px 2px 8px; }
.ld-head { display: grid; grid-template-columns: 132px 1fr; gap: 16px; }
@media (max-width: 560px) { .ld-head { grid-template-columns: 1fr; } .ld-cover { max-width: 128px; margin: 0 auto; } }
.ld-cover { position: relative; aspect-ratio: 2 / 3; border-radius: 12px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); display: flex; align-items: center; justify-content: center; box-shadow: var(--eo-shadow-soft); }
.ld-cover img { width: 100%; height: 100%; object-fit: cover; }
.ld-cover b { font-size: 40px; color: var(--eo-primary-deep); opacity: .5; }
.ld-fav { position: absolute; top: 6px; right: 6px; width: 30px; height: 30px; border-radius: 50%; border: 0; background: rgba(255,255,255,.86); color: #c2554f; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.ld-fields { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ld-row { display: flex; gap: 8px; align-items: flex-end; }
.ld-row.wrap { flex-wrap: wrap; }
.ld-f { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 110px; font-size: 11px; color: var(--eo-ink-soft); }
.ld-f.sm { flex: 0 0 92px; min-width: 78px; }
.ld-f input, .ld-f select, .ld-link-row input, .ld-add input, .ld-add textarea {
  border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink);
  border-radius: 9px; padding: 7px 10px; font-size: 12.5px; font-family: inherit; outline: none; min-height: 36px; box-sizing: border-box; width: 100%;
}
.ld-f input:focus, .ld-f select:focus, .ld-link-row input:focus, .ld-add input:focus, .ld-add textarea:focus { border-color: var(--eo-primary); box-shadow: 0 0 0 3px rgba(214,122,66,.12); }
.ld-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ld-chip { min-height: 34px; padding: 5px 13px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: background .16s, color .16s, border-color .16s, transform .16s; }
.ld-chip:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); transform: translateY(-1px); }
.ld-chip.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.ld-chip.fav.on { background: #c2554f; border-color: #c2554f; }
.ld-sec { border-top: 1px solid var(--eo-glass-border); padding-top: 12px; }
.ld-sec h4 { display: flex; align-items: center; gap: 6px; margin: 0 0 10px; font-size: 12.5px; font-weight: 700; color: var(--eo-ink-soft); }
.ld-sec h4 b { color: var(--eo-primary-deep); }
.ld-sec h4 span { font-weight: 400; color: var(--eo-ink-faint); font-size: 11px; }
.ld-range { width: 100%; accent-color: var(--eo-primary); height: 28px; }
.ld-quick { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
.ld-link-row { display: flex; gap: 8px; }
.ld-link-row input { flex: 1; min-width: 0; }
.ld-tip { margin: 6px 2px 0; font-size: 10.5px; color: var(--eo-ink-faint); }
.ld-audio { width: 100%; height: 38px; display: block; margin-top: 2px; }
.ld-audio-el { display: none; }
.ld-audio-tag { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; background: rgba(111,181,115,.16); color: #3c7a3c; border: 1px solid rgba(111,181,115,.4); }
.ld-audio-tag.preview { background: rgba(226,169,79,.16); color: #a65a0e; border-color: rgba(226,169,79,.45); }
.ld-player { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 14px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); }
.ld-pbtn { flex: none; width: 36px; height: 36px; border-radius: 50%; border: 0; background: var(--eo-primary); color: #fff; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: transform .15s ease, opacity .15s ease; }
.ld-pbtn:hover { transform: scale(1.05); opacity: .92; }
.ld-pmid { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ld-pbar { position: relative; height: 6px; border-radius: 999px; background: var(--eo-chip); cursor: pointer; overflow: hidden; }
.ld-pfill { display: block; height: 100%; border-radius: 999px; background: var(--eo-primary); transition: width .12s linear; }
.ld-ptime { display: flex; justify-content: space-between; font-size: 10px; color: var(--eo-ink-faint); font-variant-numeric: tabular-nums; }
.ld-plink { flex: none; width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: transparent; color: var(--eo-ink-soft); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.ld-plink:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.ld-chiprow { display: flex; flex-wrap: wrap; gap: 5px; }
.ld-mini { min-height: 28px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); font-size: 11px; font-weight: 600; cursor: pointer; }
.ld-mini:hover { border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.ld-mini.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.ld-tags-empty { font-size: 10.5px; color: var(--eo-ink-faint); padding: 7px 10px; border: 1px dashed var(--eo-glass-border); border-radius: 9px; line-height: 1.5; }
@media (prefers-reduced-motion: reduce) { .ld-pbtn, .ld-pfill { transition: none; } }
.ld-ok { margin-top: 6px; font-size: 11.5px; color: #3c7a3c; }
.ld-err { margin-top: 6px; font-size: 11.5px; color: #b34a43; }
.ld-upload { margin-top: 8px; }
.ld-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
.ld-item { position: relative; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 11px; padding: 9px 30px 9px 11px; }
.ld-item p { margin: 0 0 4px; font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; }
.ld-item small { font-size: 10.5px; color: var(--eo-ink-faint); }
.ld-del { position: absolute; top: 7px; right: 7px; width: 26px; height: 26px; border-radius: 50%; border: 0; background: transparent; color: var(--eo-ink-faint); cursor: pointer; display: flex; align-items: center; justify-content: center; }
.ld-del:hover { background: var(--eo-chip); color: #b34a43; }
.ld-empty { font-size: 11.5px; color: var(--eo-ink-faint); text-align: center; padding: 12px; border: 1px dashed var(--eo-glass-border); border-radius: 10px; margin-bottom: 10px; }
.ld-add { display: flex; flex-direction: column; gap: 6px; }
.ld-add.row { flex-direction: row; align-items: center; }
.ld-add.row.wrap { flex-wrap: wrap; }
.ld-add button { align-self: flex-end; }
.ld-add.row button { align-self: auto; }
.ld-add textarea { resize: vertical; min-height: 56px; }
.ld-add.row input { width: auto; }
.ld-actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 10px; border-top: 1px solid var(--eo-glass-border); }
@media (prefers-reduced-motion: reduce) { .ld-chip, .ld-chip:hover { transition: none; transform: none; } }
</style>
