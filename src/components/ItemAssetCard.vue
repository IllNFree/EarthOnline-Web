<script setup>
// v3.1.2：参考图风格的背包资产卡片（彩色圆角 + 左侧缩略图 + 价格/日均成本/持有天数/已退役）
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import ItemArt from './ItemArt.vue'
import { resolveItemCardStyle } from '../lib/itemArt.js'

const props = defineProps({
  kind: { type: String, default: 'item' }, // item | collection
  item: { type: Object, required: true },
  compact: { type: Boolean, default: false },
  selectable: { type: Boolean, default: false },
  selected: { type: Boolean, default: false }
})
defineEmits(['edit', 'delete', 'toggle'])

// 购物平台图片可能有防盗链：加载失败时回退到本地自动配图，避免裂图
const coverFailed = ref(false)
watch(() => [props.item?.id, props.item?.cover], () => { coverFailed.value = false })

const displayName = computed(() => {
  const it = props.item || {}
  return props.kind === 'item' ? (it.name || '未命名物品') : (it.title || '未命名收藏')
})
const style = computed(() => {
  const it = props.item || {}
  return resolveItemCardStyle(displayName.value, it.tags || [], it.category || '', it.url || '', !!it.retired)
})

function parseLocal(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return null
  const [y, m, d] = String(s).split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return Number.isNaN(dt.getTime()) ? null : dt
}
function localKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const startDate = computed(() => {
  const it = props.item || {}
  return parseLocal(it.purchaseDate) || parseLocal(it.createdAt)
})
const endDate = computed(() => {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const it = props.item || {}
  if (it.retired) return parseLocal(it.retiredDate) || today
  return today
})
const heldDays = computed(() => {
  if (!startDate.value) return null
  const diff = Math.floor((endDate.value - startDate.value) / 86400000)
  if (diff < 0) return null
  return diff + 1
})
const daysText = computed(() => {
  const days = heldDays.value
  if (!days) return ''
  if (days < 365) return `${days}天`
  const s = startDate.value, e = endDate.value
  let years = e.getFullYear() - s.getFullYear()
  const anniv = new Date(s.getFullYear() + years, s.getMonth(), s.getDate())
  if (anniv > e) {
    years -= 1
    anniv.setFullYear(s.getFullYear() + years)
  }
  if (years <= 0) return `${days}天`
  const rem = Math.floor((e - anniv) / 86400000) + 1
  return rem > 0 ? `${years}年${rem}天` : `${years}年`
})
const priceVal = computed(() => {
  const p = props.item?.price
  return p === null || p === undefined || p === '' || !Number.isFinite(Number(p)) ? null : Number(p)
})
const priceText = computed(() => priceVal.value === null ? '' : `¥${priceVal.value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`)
const dailyText = computed(() => {
  if (priceVal.value === null || !heldDays.value) return ''
  return `¥${(priceVal.value / heldDays.value).toFixed(2)}/天`
})
const mainLine = computed(() => {
  const parts = []
  if (priceText.value) parts.push(priceText.value)
  if (dailyText.value) parts.push(dailyText.value)
  if (parts.length) return parts.join(' · ')
  const it = props.item || {}
  if (props.kind === 'collection') {
    if (it.fileMeta) return `${it.fileMeta.name || '文件'} · ${fmtSize(it.fileMeta.size)}`
    return it.url || (it.content || '').slice(0, 42) || (it.tags || []).join(' / ') || '暂无价格'
  }
  if ((it.tags || []).length) return it.tags.join(' / ')
  return it.description || (it.count > 1 ? `数量 ×${it.count}` : '未填写价格')
})
const dateLine = computed(() => {
  const it = props.item || {}
  return localKey(parseLocal(it.purchaseDate) || parseLocal(it.createdAt) || new Date())
})
function fmtSize(n) {
  const b = Number(n) || 0
  if (b < 1024) return b + ' B'
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'
  return (b / 1024 / 1024).toFixed(1) + ' MB'
}
</script>

<template>
  <div class="asset-card" :class="{ retired: !!item.retired, compact, selectable, selected }" :style="{ background: style.gradient }" @click="selectable ? $emit('toggle') : $emit('edit')">
    <span v-if="selectable" class="asset-check" :class="{ on: selected }"><Icon v-if="selected" name="check" :size="13" /></span>
    <div class="asset-thumb">
      <img v-if="item.cover && !coverFailed" class="asset-img" :src="item.cover" alt="" @error="coverFailed = true" />
      <ItemArt v-else :name="displayName" :tags="item.tags" :category="item.category" :url="item.url" variant="thumb" />
    </div>
    <div class="asset-main">
      <div class="asset-name">
        {{ displayName }}<span v-if="kind === 'item' && (item.count || 1) > 1" class="asset-count"> ×{{ item.count }}</span>
      </div>
      <div class="asset-line">{{ mainLine }}</div>
      <div class="asset-date">{{ dateLine }}<span v-if="item.retiredDate && item.retired"> · 退役 {{ item.retiredDate }}</span></div>
    </div>
    <div class="asset-side">
      <span v-if="item.retired" class="asset-retire">已退役</span>
      <span v-if="daysText" class="asset-days">{{ daysText }}</span>
    </div>
    <div v-if="!selectable" class="asset-acts">
      <a v-if="kind === 'collection' && item.url" class="asset-act" title="打开链接" :href="item.url" target="_blank" rel="noopener" @click.stop>
        <Icon name="link" :size="13" />
      </a>
      <button class="asset-act" title="删除" @click.stop="$emit('delete')"><Icon name="trash" :size="13" /></button>
    </div>
  </div>
</template>

<style scoped>
.asset-card {
  position: relative; display: flex; align-items: center; gap: 12px;
  min-height: 86px; padding: 13px 12px 13px 14px; border-radius: 18px;
  color: #fff; cursor: pointer; overflow: hidden; isolation: isolate;
  box-shadow: 0 8px 20px -14px rgba(20, 30, 45, .45), inset 0 1px 0 rgba(255, 255, 255, .2);
  transition: transform .16s ease, box-shadow .16s ease;
  -webkit-tap-highlight-color: transparent;
}
.asset-card::after {
  content: ''; position: absolute; right: -30px; top: -50px; width: 150px; height: 150px; border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, .18), rgba(255, 255, 255, 0) 68%); pointer-events: none; z-index: -1;
}
.asset-card:hover { transform: translateY(-2px); box-shadow: 0 14px 26px -16px rgba(20, 30, 45, .5), inset 0 1px 0 rgba(255, 255, 255, .22); }
.asset-card.retired { filter: saturate(.55); }
.asset-card.selectable { cursor: pointer; user-select: none; }
.asset-card.selected { box-shadow: 0 0 0 2px rgba(255, 255, 255, .96) inset, 0 0 0 3px var(--eo-primary, #2C2C2C), 0 12px 24px -16px rgba(20, 30, 45, .5); }
.asset-check {
  flex: none; width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  border: 1.5px solid rgba(255, 255, 255, .85); background: rgba(255, 255, 255, .18); color: #fff;
}
.asset-check.on { background: #fff; color: var(--eo-primary, #2C2C2C); border-color: #fff; }
.asset-card.compact { min-height: 68px; padding: 9px 10px 9px 11px; gap: 10px; border-radius: 15px; }
.asset-thumb {
  flex: none; width: 48px; height: 48px; border-radius: 12px; overflow: hidden;
  background: rgba(255, 255, 255, .18); border: 1px solid rgba(255, 255, 255, .24);
  display: flex; align-items: center; justify-content: center;
}
.asset-card.compact .asset-thumb { width: 40px; height: 40px; border-radius: 10px; }
.asset-img { width: 100%; height: 100%; object-fit: cover; display: block; }
.asset-main { flex: 1; min-width: 0; }
.asset-name { font-size: 15px; font-weight: 800; line-height: 1.35; letter-spacing: .01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-card.compact .asset-name { font-size: 14px; }
.asset-count { font-weight: 600; opacity: .82; font-size: .86em; }
.asset-line { margin-top: 3px; font-size: 12px; font-weight: 500; line-height: 1.35; color: rgba(255, 255, 255, .94); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-date { margin-top: 3px; font-size: 11px; line-height: 1.3; color: rgba(255, 255, 255, .72); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; text-align: right; }
.asset-retire { font-size: 10.5px; font-weight: 700; line-height: 1; padding: 4px 7px; border-radius: 999px; background: rgba(255, 255, 255, .22); border: 1px solid rgba(255, 255, 255, .24); white-space: nowrap; }
.asset-days { font-size: 14px; font-weight: 800; line-height: 1.2; letter-spacing: .01em; white-space: nowrap; }
.asset-card.compact .asset-days { font-size: 13px; }
.asset-acts { flex: none; display: flex; flex-direction: column; gap: 4px; margin-left: 2px; }
.asset-act {
  width: 24px; height: 24px; border: none; border-radius: 8px; padding: 0;
  display: grid; place-items: center; cursor: pointer; text-decoration: none;
  color: #fff; background: rgba(255, 255, 255, .14); opacity: .78; transition: opacity .15s ease, background .15s ease;
}
.asset-act:hover { opacity: 1; background: rgba(255, 255, 255, .28); }
@media (max-width: 520px) {
  .asset-card { gap: 10px; padding: 12px 10px 12px 12px; }
  .asset-side { gap: 4px; }
}
</style>
