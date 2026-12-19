<script setup>
// v3.2.0 可复用图片墙：网格 / 瀑布流 / 拍立得 / 叠放 四种布局，懒加载缩略图，滑动显隐动效。
// 用于相册（照片库）与画布相册面板：支持选择模式、收藏标记、数量限制。
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  photos: { type: Array, default: () => [] },
  layout: { type: String, default: 'grid' }, // grid | masonry | polaroid | stack
  limit: { type: Number, default: 0 },
  selectable: { type: Boolean, default: false },
  selected: { type: Object, default: () => new Set() },
  sortable: { type: Boolean, default: false },
  showMeta: { type: Boolean, default: false }
})
const emit = defineEmits(['open', 'toggle'])

const list = computed(() => {
  const arr = props.photos || []
  return props.limit > 0 ? arr.slice(0, props.limit) : arr
})
const srcOf = (p) => p.thumb || p.dataUrl || ''
const isSel = (p) => props.selectable && props.selected && props.selected.has(p.id)
function onOpen(p, i) {
  if (props.selectable) { emit('toggle', p.id); return }
  emit('open', p, i)
}
function tiltOf(p) {
  let h = 0
  const s = String(p.id || p.name || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997
  return ((h % 9) - 4) * 0.6 // -2.4deg ~ 2.4deg
}
</script>

<template>
  <div class="pw" :class="['pw--' + layout]">
    <button
      v-for="(p, i) in list" :key="p.id"
      class="pw-item" :class="{ 'is-sel': isSel(p), 'pw-item--fav': p.favorite }"
      :data-sort-id="sortable ? p.id : null"
      :style="layout === 'polaroid' ? { '--tilt': tiltOf(p) + 'deg', '--i': i } : { '--i': i }"
      :title="p.name" @click="onOpen(p, i)">
      <span class="pw-frame">
        <img :src="srcOf(p)" :alt="p.name || '照片'" loading="lazy" decoding="async" draggable="false" />
        <span v-if="p.favorite" class="pw-fav" aria-label="已收藏"><Icon name="heart" :size="12" /></span>
        <span v-if="selectable" class="pw-check" :class="{ on: isSel(p) }">
          <Icon v-if="isSel(p)" name="check" :size="13" />
        </span>
        <span v-if="showMeta" class="pw-cap">{{ p.name || '未命名' }}</span>
      </span>
      <span v-if="layout === 'polaroid' && showMeta" class="pw-pol-cap">{{ p.name || '未命名' }}</span>
    </button>
  </div>
</template>

<style scoped>
.pw { display: grid; gap: 12px; }
.pw--grid { grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); }
.pw--grid .pw-frame { aspect-ratio: 1 / 1; border-radius: 12px; }
.pw--masonry { display: block; columns: 4 150px; column-gap: 12px; }
.pw--masonry .pw-item { display: block; break-inside: avoid; margin: 0 0 12px; width: 100%; }
.pw--masonry .pw-frame { border-radius: 12px; }
.pw--masonry .pw-frame img { width: 100%; height: auto; position: static; display: block; }
.pw--polaroid { grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 20px 16px; padding: 8px 4px; }
.pw--polaroid .pw-item { background: #fff; border-radius: 6px; padding: 10px 10px 8px; box-shadow: 0 10px 22px -14px rgba(30,30,28,.4), 0 1px 0 rgba(255,255,255,.7) inset; transform: rotate(var(--tilt, 0deg)); transition: transform .22s cubic-bezier(.22,.61,.36,1), box-shadow .22s ease; }
.pw--polaroid .pw-item:hover { transform: rotate(0deg) translateY(-4px) scale(1.02); box-shadow: 0 18px 34px -18px rgba(30,30,28,.45); z-index: 2; }
.pw--polaroid .pw-frame { aspect-ratio: 1 / 1; border-radius: 3px; background: #ECE9E2; }
.pw--polaroid .pw-frame img { border-radius: 3px; }
.pw-pol-cap { display: block; font-size: 11.5px; color: #54504a; text-align: center; margin-top: 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 叠放：拍立得纸堆互相叠压，hover 抬起到最上层并展开 */
.pw--stack { display: flex; flex-wrap: wrap; padding: 18px 10px 10px; }
.pw--stack .pw-item { width: 152px; background: #fff; border-radius: 6px; padding: 9px 9px 12px; margin: 0 -30px 16px 0; box-shadow: 0 10px 22px -14px rgba(30,30,28,.42); transform: rotate(var(--tilt, 0deg)); transition: transform .24s cubic-bezier(.22,.61,.36,1), box-shadow .24s ease, margin .24s ease; position: relative; }
.pw--stack .pw-item:nth-child(3n+1) { transform: translateY(4px) rotate(-2.5deg); }
.pw--stack .pw-item:nth-child(3n+2) { transform: translateY(-3px) rotate(1.8deg); }
.pw--stack .pw-item:hover { transform: translateY(-8px) rotate(0deg) scale(1.04); z-index: 5; margin-right: 8px; box-shadow: 0 20px 36px -18px rgba(30,30,28,.5); }
.pw--stack .pw-frame { aspect-ratio: 1 / 1; border-radius: 3px; background: #ECE9E2; }

.pw-item { position: relative; padding: 0; border: 0; background: transparent; cursor: pointer; color: inherit; -webkit-tap-highlight-color: transparent; animation: pwIn .3s cubic-bezier(.2,.8,.3,1) backwards; animation-delay: calc(min(var(--i, 0), 12) * 18ms); }
@keyframes pwIn { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .pw-item, .pw--polaroid .pw-item, .pw--stack .pw-item { animation: none; transition: none; } .pw--polaroid .pw-item, .pw--stack .pw-item, .pw--stack .pw-item:nth-child(3n+1), .pw--stack .pw-item:nth-child(3n+2) { transform: none; } }
.pw-frame { position: relative; display: block; overflow: hidden; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.pw-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .35s cubic-bezier(.22,.61,.36,1), opacity .25s ease; }
.pw--grid .pw-item:hover .pw-frame img, .pw--masonry .pw-item:hover .pw-frame img { transform: scale(1.04); }
.pw-fav { position: absolute; top: 6px; right: 6px; z-index: 2; width: 23px; height: 23px; border-radius: 50%; background: rgba(255,255,255,.9); color: #c2554f; display: flex; align-items: center; justify-content: center; }
.pw--polaroid .pw-fav, .pw--stack .pw-fav { top: 6px; right: 6px; }
.pw-check { position: absolute; top: 6px; left: 6px; z-index: 2; width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,.95); background: rgba(30,30,28,.28); display: flex; align-items: center; justify-content: center; color: #fff; }
.pw-check.on { background: var(--eo-primary); border-color: var(--eo-primary); }
.pw-item.is-sel .pw-frame { outline: 2.5px solid var(--eo-primary); outline-offset: 2px; }
.pw-cap { position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; padding: 14px 8px 6px; font-size: 11px; color: #fff; text-align: left; background: linear-gradient(180deg, transparent, rgba(20,20,18,.62)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
