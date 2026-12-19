<script setup>
// v3.2.0 灯箱：键盘 ← → Esc、触屏左右滑动、双击/按钮缩放、收藏与编辑/删除入口。
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  photos: { type: Array, default: () => [] },
  index: { type: Number, default: 0 }
})
const emit = defineEmits(['close', 'update:index', 'favorite', 'edit', 'delete'])
const zoom = ref(false)
const cur = computed(() => props.photos[props.index] || null)
const total = computed(() => props.photos.length)
const preview = computed(() => props.photos.length && total.value > 1 ? [props.photos[(props.index - 1 + total.value) % total.value], props.photos[(props.index + 1) % total.value]] : [])
const touch = ref({ x: 0, y: 0, active: false, swiped: false })

function prev() { if (!total.value) return; zoom.value = false; emit('update:index', (props.index - 1 + total.value) % total.value) }
function next() { if (!total.value) return; zoom.value = false; emit('update:index', (props.index + 1) % total.value) }
function onKey(e) {
  if (!props.show) return
  if (e.key === 'Escape') { emit('close'); e.stopPropagation() }
  else if (e.key === 'ArrowLeft') { prev(); e.preventDefault() }
  else if (e.key === 'ArrowRight') { next(); e.preventDefault() }
  else if (e.key === ' ' || e.key === 'Enter') { if (e.target === document.body) { zoom.value = !zoom.value; e.preventDefault() } }
}
function onDown(e) {
  if (e.touches && e.touches.length !== 1) return
  const t = e.touches ? e.touches[0] : e
  touch.value = { x: t.clientX, y: t.clientY, active: true, swiped: false }
}
function onUp(e) {
  if (!touch.value.active) return
  const t = e.changedTouches ? e.changedTouches[0] : e
  const dx = t.clientX - touch.value.x
  const dy = t.clientY - touch.value.y
  touch.value.active = false
  if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    touch.value.swiped = true
    if (dx < 0) next(); else prev()
  }
}
function onImgClick() { if (!touch.value.swiped) zoom.value = !zoom.value }
watch(() => props.show, (v) => { if (!v) zoom.value = false })
onMounted(() => window.addEventListener('keydown', onKey, true))
onUnmounted(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="lb">
      <div v-if="show && cur" class="lb" role="dialog" aria-modal="true" :aria-label="cur.name || '照片预览'" @click.self="$emit('close')">
        <header class="lb-top">
          <div class="lb-meta">
            <b>{{ cur.name || '未命名' }}</b>
            <small>{{ index + 1 }} / {{ total }}<template v-if="cur.createdAt"> · {{ cur.createdAt }}</template></small>
          </div>
          <div class="lb-tools">
            <button class="lb-btn" :class="{ on: cur.favorite }" :title="cur.favorite ? '取消收藏' : '收藏'" @click="$emit('favorite', cur)"><Icon name="heart" :size="17" /></button>
            <button class="lb-btn" title="编辑信息" @click="$emit('edit', cur)"><Icon name="edit" :size="17" /></button>
            <button class="lb-btn" title="删除" @click="$emit('delete', cur)"><Icon name="trash" :size="17" /></button>
            <button class="lb-btn" title="关闭（Esc）" @click="$emit('close')"><Icon name="x" :size="18" /></button>
          </div>
        </header>

        <div class="lb-stage" @click.self="$emit('close')" @touchstart.passive="onDown" @touchend.passive="onUp">
          <button v-if="total > 1" class="lb-nav left" title="上一张（←）" @click.stop="prev"><Icon name="chevron-left" :size="26" /></button>
          <div class="lb-imgwrap" :class="{ zoomed: zoom }" @click="onImgClick">
            <img :key="cur.id" :src="cur.dataUrl" :alt="cur.name || '照片'" draggable="false" />
          </div>
          <button v-if="total > 1" class="lb-nav right" title="下一张（→）" @click.stop="next"><Icon name="chevron-right" :size="26" /></button>
        </div>

        <footer class="lb-bot">
          <div v-if="cur.tags && cur.tags.length" class="lb-tags">
            <span v-for="t in cur.tags" :key="t">{{ t }}</span>
          </div>
          <small v-if="cur.note">{{ cur.note }}</small>
          <div class="lb-hint">← → 切换 · 点击放大 · Esc 关闭</div>
        </footer>
        <!-- 预加载相邻照片，切换不等待 -->
        <img v-for="p in preview" :key="'pre' + p.id" :src="p.dataUrl" alt="" style="display:none" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.lb { position: fixed; inset: 0; z-index: 95; display: flex; flex-direction: column; background: rgba(18,18,16,.92); backdrop-filter: blur(10px); color: #f4f1ea; }
.lb-enter-active, .lb-leave-active { transition: opacity .22s ease; }
.lb-enter-from, .lb-leave-to { opacity: 0; }
.lb-enter-active .lb-imgwrap img { animation: lbIn .28s cubic-bezier(.2,.8,.3,1); }
@keyframes lbIn { from { opacity: .3; transform: scale(.97); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .lb-enter-active, .lb-leave-active, .lb-enter-active .lb-imgwrap img { transition: none; animation: none; } }
.lb-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; }
.lb-meta { min-width: 0; display: flex; flex-direction: column; }
.lb-meta b { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lb-meta small { font-size: 11px; opacity: .62; }
.lb-tools { display: flex; gap: 6px; }
.lb-btn { width: 42px; height: 42px; border-radius: 50%; border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.08); color: #f4f1ea; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: background .16s ease, transform .16s ease; }
.lb-btn:hover { background: rgba(255,255,255,.18); transform: translateY(-1px); }
.lb-btn.on { color: #ff8a80; border-color: rgba(255,138,128,.6); }
.lb-stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 8px; position: relative; }
.lb-imgwrap { max-width: min(1100px, 88vw); max-height: 100%; display: flex; align-items: center; justify-content: center; cursor: zoom-in; overflow: hidden; border-radius: 12px; }
.lb-imgwrap img { max-width: 100%; max-height: calc(100vh - 190px); object-fit: contain; border-radius: 10px; box-shadow: 0 24px 60px -24px rgba(0,0,0,.7); transition: transform .28s cubic-bezier(.2,.8,.3,1); user-select: none; }
.lb-imgwrap.zoomed { cursor: zoom-out; }
.lb-imgwrap.zoomed img { transform: scale(1.75); }
.lb-nav { width: 46px; height: 46px; border-radius: 50%; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; transition: background .16s ease, transform .16s ease; }
.lb-nav:hover { background: rgba(255,255,255,.2); transform: scale(1.06); }
.lb-bot { padding: 10px 18px 16px; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
.lb-tags { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.lb-tags span { font-size: 11px; padding: 3px 9px; border-radius: 999px; background: rgba(255,255,255,.12); }
.lb-bot small { font-size: 12px; opacity: .78; max-width: 680px; white-space: pre-wrap; }
.lb-hint { font-size: 10.5px; opacity: .45; }
@media (max-width: 640px) {
  .lb-imgwrap img { max-height: calc(100vh - 220px); }
  .lb-nav { width: 38px; height: 38px; position: absolute; z-index: 2; }
  .lb-nav.left { left: 6px; }
  .lb-nav.right { right: 6px; }
}
</style>
