<script setup>
// v3.2.0 年度回顾：书库 / 媒体库年度数据 + 可分享海报（canvas 生成 PNG 下载 / 系统分享）
import { computed, ref } from 'vue'
import { annualReview, ratingOf, statusOf, creatorOf, genresOf, progressOf } from '../lib/library.js'
import Icon from './Icon.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  list: { type: Array, default: () => [] },
  kind: { type: String, default: 'book' }
})
const emit = defineEmits(['close'])
const year = ref(String(new Date().getFullYear()))
const years = computed(() => {
  const set = new Set([String(new Date().getFullYear())])
  ;(props.list || []).forEach((x) => {
    ;[x.finishedAt, x.startedAt, x.createdAt].forEach((d) => { const y = String(d || '').slice(0, 4); if (/^\d{4}$/.test(y)) set.add(y) })
  })
  return Array.from(set).sort().reverse()
})
const rv = computed(() => annualReview(props.list, year.value))
const maxMonth = computed(() => Math.max(1, ...rv.value.months))
const kindName = computed(() => (props.kind === 'book' ? '阅读' : '观影'))
const finishedList = computed(() => {
  const y = year.value
  return (props.list || []).filter((x) => {
    const done = ['已读', '看过', '玩过'].includes(statusOf(x))
    const d = String(x.finishedAt || '')
    return d.startsWith(y) || (done && (!d || String(x.createdAt || '').startsWith(y)))
  }).slice(0, 9)
})
const text = computed(() => {
  const r = rv.value
  const lines = [
    `地球Online · ${r.year} ${kindName.value}年度回顾`,
    `收藏 ${r.total} 部 / 完成 ${r.finished} 部 / 收藏夹 ${r.favorite} 部`,
    r.avgRating ? `平均评分 ${r.avgRating}` : '',
    r.pages ? `累计阅读 ${r.pages} 页` : '',
    r.episodes ? `累计观看 ${r.episodes} 集` : '',
    r.topGenres.length ? `最爱题材：${r.topGenres.map((g) => g.name).join('、')}` : ''
  ].filter(Boolean)
  return lines.join('\n')
})
function share() {
  if (navigator.share) navigator.share({ title: '我的年度回顾', text: text.value }).catch(() => {})
  else if (navigator.clipboard) { navigator.clipboard.writeText(text.value); alert('年度回顾摘要已复制') }
}
function makePoster() {
  try {
    const r = rv.value
    const W = 800, H = 1080
    const c = document.createElement('canvas')
    c.width = W; c.height = H
    const ctx = c.getContext('2d')
    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, '#F7F2E8'); g.addColorStop(0.55, '#F2E4CE'); g.addColorStop(1, '#DCE6F2')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(255,255,255,.55)'
    roundRect(ctx, 44, 44, W - 88, H - 88, 32); ctx.fill()
    ctx.fillStyle = '#8A6A3C'; ctx.font = '600 22px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText('地球Online · 年度回顾', 86, 120)
    ctx.fillStyle = '#2E2C28'; ctx.font = '700 92px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(r.year, 80, 240)
    ctx.font = '600 34px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillStyle = '#6B655B'
    ctx.fillText(kindName.value + '年终小结', 84, 300)
    const tiles = [
      ['收藏', r.total], ['完成', r.finished], ['收藏夹', r.favorite],
      ['平均分', r.avgRating ?? '—'],
      [props.kind === 'book' ? '累计页数' : '累计集数', props.kind === 'book' ? r.pages : r.episodes]
    ]
    tiles.forEach((t, i) => {
      const col = i % 2, row = Math.floor(i / 2)
      const x = 84 + col * 330, y = 370 + row * 150
      ctx.fillStyle = 'rgba(255,255,255,.72)'
      roundRect(ctx, x, y, 300, 118, 20); ctx.fill()
      ctx.fillStyle = '#8A6A3C'; ctx.font = '600 20px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(t[0], x + 24, y + 42)
      ctx.fillStyle = '#2E2C28'; ctx.font = '700 52px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText(String(t[1]), x + 24, y + 98)
    })
    // 月度柱
    const by = 870
    const bw = (W - 168) / 12
    r.months.forEach((v, i) => {
      const h = Math.round((v / Math.max(1, ...r.months)) * 110)
      ctx.fillStyle = v ? '#D67A42' : 'rgba(140,130,115,.25)'
      roundRect(ctx, 84 + i * bw + bw * 0.18, by - h, bw * 0.64, Math.max(6, h), 5); ctx.fill()
      ctx.fillStyle = '#9A948A'; ctx.font = '500 15px sans-serif'
      ctx.fillText(String(i + 1), 84 + i * bw + bw * 0.3, by + 22)
    })
    if (r.topGenres.length) {
      ctx.fillStyle = '#6B655B'; ctx.font = '600 24px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
      ctx.fillText('最爱：' + r.topGenres.map((x) => x.name).join(' / '), 84, 990)
    }
    const a = document.createElement('a')
    a.href = c.toDataURL('image/png')
    a.download = `earthonline-${r.year}-${kindName.value}回顾.png`
    a.click()
  } catch (e) { alert('生成海报失败：' + (e && e.message ? e.message : e)) }
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="ar-ov" @click.self="$emit('close')">
      <div class="ar" role="dialog" aria-modal="true" aria-label="年度回顾">
        <header class="ar-head">
          <div>
            <h3>{{ rv.year }} {{ kindName }}年度回顾</h3>
            <p>把所有完成与偏爱，收进一张年度卡片</p>
          </div>
          <div class="ar-tools">
            <select v-model="year" aria-label="选择年份">
              <option v-for="y in years" :key="y" :value="y">{{ y }} 年</option>
            </select>
            <button class="btn sm" @click="makePoster"><Icon name="download" :size="13" /> 海报</button>
            <button class="btn sm ghost" @click="share"><Icon name="external" :size="13" /> 分享</button>
            <button class="ar-x" title="关闭" @click="$emit('close')"><Icon name="x" :size="16" /></button>
          </div>
        </header>

        <div class="ar-tiles">
          <div><b>{{ rv.total }}</b><span>收藏</span></div>
          <div><b>{{ rv.finished }}</b><span>完成</span></div>
          <div><b>{{ rv.favorite }}</b><span>收藏夹</span></div>
          <div><b>{{ rv.avgRating ?? '—' }}</b><span>平均评分</span></div>
          <div><b>{{ kind === 'book' ? rv.pages : rv.episodes }}</b><span>{{ kind === 'book' ? '累计页数' : '累计集数' }}</span></div>
        </div>

        <section class="ar-sec">
          <h4>月度完成节奏</h4>
          <div class="ar-months">
            <div v-for="(v, i) in rv.months" :key="i" class="ar-m">
              <span class="ar-mbar"><i :style="{ height: Math.max(4, Math.round((v / maxMonth) * 100)) + '%' }" :class="{ zero: !v }"></i></span>
              <em>{{ i + 1 }}</em>
              <small v-if="v">{{ v }}</small>
            </div>
          </div>
        </section>

        <div class="ar-cols">
          <section class="ar-sec">
            <h4>偏爱题材</h4>
            <div v-if="rv.topGenres.length" class="ar-tags">
              <span v-for="g in rv.topGenres" :key="g.name">{{ g.name }} <i>{{ g.count }}</i></span>
            </div>
            <div v-else class="ar-empty">还没有题材数据，给条目填上「类型」或自定义分类</div>
          </section>
          <section class="ar-sec">
            <h4>最常看的人</h4>
            <div v-if="rv.topCreators.length" class="ar-tags">
              <span v-for="c in rv.topCreators" :key="c.name">{{ c.name }} <i>{{ c.count }}</i></span>
            </div>
            <div v-else class="ar-empty">填上作者 / 导演后会自动统计</div>
          </section>
        </div>

        <section v-if="finishedList.length" class="ar-sec">
          <h4>这一年完成的作品</h4>
          <div class="ar-grid">
            <div v-for="b in finishedList" :key="b.id" class="ar-book" :title="b.title">
              <span class="ar-cover">
                <img v-if="b.cover && /^(data:image\/|https?:)/i.test(b.cover)" :src="b.cover" loading="lazy" decoding="async" :alt="b.title" />
                <b v-else>{{ String(b.title || '?').slice(0, 1) }}</b>
              </span>
              <small>{{ b.title }}</small>
              <em v-if="ratingOf(b)">★ {{ ratingOf(b) }}</em>
              <em v-else class="muted">{{ progressOf(b) }}%</em>
            </div>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ar-ov { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; padding: clamp(10px, 3vw, 34px); background: rgba(28,28,26,.46); backdrop-filter: blur(6px); animation: ar-fade .18s ease; }
@keyframes ar-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes ar-pop { from { opacity: 0; transform: translateY(12px) scale(.98) } to { opacity: 1; transform: none } }
.ar { width: min(880px, 100%); max-height: 100%; overflow-y: auto; border-radius: 22px; padding: clamp(16px, 3vw, 28px); color: var(--eo-ink);
  background: linear-gradient(150deg, var(--eo-surface), var(--eo-bg-2, var(--eo-surface))); border: 1px solid var(--eo-glass-border); box-shadow: 0 30px 80px -30px rgba(20,20,18,.5); animation: ar-pop .24s cubic-bezier(.2,.8,.3,1); }
.ar-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.ar-head h3 { margin: 0 0 4px; font-size: clamp(19px, 2.4vw, 26px); font-weight: 700; }
.ar-head p { margin: 0; font-size: 12px; color: var(--eo-ink-soft); }
.ar-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ar-tools select { border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink); border-radius: 999px; padding: 6px 10px; font-size: 12px; }
.ar-x { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); display: flex; align-items: center; justify-content: center; cursor: pointer; }
.ar-tiles { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 18px; }
.ar-tiles > div { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 13px 8px; display: flex; flex-direction: column; align-items: center; gap: 2px; }
.ar-tiles b { font-size: clamp(20px, 2.4vw, 28px); font-weight: 700; color: var(--eo-primary-deep); line-height: 1.1; }
.ar-tiles span { font-size: 11px; color: var(--eo-ink-faint); }
.ar-sec { margin-bottom: 16px; }
.ar-sec h4 { margin: 0 0 10px; font-size: 12.5px; font-weight: 700; color: var(--eo-ink-soft); }
.ar-months { display: grid; grid-template-columns: repeat(12, 1fr); gap: 6px; align-items: end; height: 128px; padding: 10px 12px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; }
.ar-m { display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; justify-content: flex-end; }
.ar-mbar { flex: 1; width: 100%; display: flex; align-items: flex-end; }
.ar-mbar i { display: block; width: 100%; border-radius: 4px 4px 2px 2px; background: linear-gradient(180deg, var(--eo-primary), #e2b072); transition: height .4s cubic-bezier(.2,.8,.3,1); }
.ar-mbar i.zero { background: var(--eo-chip); }
.ar-m em { font-style: normal; font-size: 10px; color: var(--eo-ink-faint); }
.ar-m small { font-size: 10px; color: var(--eo-primary-deep); font-weight: 700; height: 12px; }
.ar-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.ar-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.ar-tags span { display: inline-flex; align-items: center; gap: 5px; padding: 6px 11px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); font-size: 12px; }
.ar-tags i { font-style: normal; font-size: 10.5px; color: var(--eo-primary-deep); font-weight: 700; }
.ar-empty { font-size: 11.5px; color: var(--eo-ink-faint); padding: 12px; border: 1px dashed var(--eo-glass-border); border-radius: 10px; }
.ar-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 10px; }
.ar-book { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ar-cover { aspect-ratio: 2 / 3; border-radius: 8px; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); display: flex; align-items: center; justify-content: center; }
.ar-cover img { width: 100%; height: 100%; object-fit: cover; }
.ar-cover b { font-size: 24px; color: var(--eo-primary-deep); opacity: .5; }
.ar-book small { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-book em { font-style: normal; font-size: 10.5px; color: var(--eo-primary-deep); font-weight: 600; }
@media (max-width: 640px) {
  .ar-tiles { grid-template-columns: repeat(3, 1fr); }
  .ar-cols { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) { .ar-ov, .ar { animation: none; } .ar-mbar i { transition: none; } }
</style>
