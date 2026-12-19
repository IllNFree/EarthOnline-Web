<script setup>
// ===== 图片裁剪弹窗（v3.2.8）=====
// 支持拖拽移动、缩放、比例切换；确认后返回裁剪后的 dataURL，由调用方写回数据。
import { ref, reactive, computed, watch, onUnmounted } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  src: { type: String, default: '' },
  title: { type: String, default: '裁剪图片' },
  aspect: { type: String, default: 'free' }
})
const emit = defineEmits(['close', 'confirm'])

const W = 320
const H = 240
const ASPECTS = [
  { key: 'free', label: '自由', r: 0 },
  { key: '1:1', label: '1:1', r: 1 },
  { key: '4:3', label: '4:3', r: 4 / 3 },
  { key: '3:4', label: '3:4', r: 3 / 4 },
  { key: '16:9', label: '16:9', r: 16 / 9 }
]
const ratio = ref('free')
const zoom = ref(1)
const tx = ref(0)
const ty = ref(0)
const nat = reactive({ w: 0, h: 0, type: 'image/jpeg' })
let imgEl = null
let drag = null
let urls = []

const frame = computed(() => {
  const def = ASPECTS.find((a) => a.key === ratio.value) || ASPECTS[0]
  const pad = 0
  const r = def.r
  if (!r) return { w: W - pad * 2, h: H - pad * 2 }
  let fw = W - pad * 2
  let fh = fw / r
  if (fh > H - pad * 2) { fh = H - pad * 2; fw = fh * r }
  return { w: Math.round(fw), h: Math.round(fh) }
})
const frameStyle = computed(() => ({
  width: frame.value.w + 'px',
  height: frame.value.h + 'px',
  left: Math.round((W - frame.value.w) / 2) + 'px',
  top: Math.round((H - frame.value.h) / 2) + 'px'
}))
const baseScale = computed(() => {
  if (!nat.w || !nat.h) return 1
  return Math.max(W / nat.w, H / nat.h)
})
const eff = computed(() => baseScale.value * zoom.value)
const imgStyle = computed(() => {
  if (!nat.w || !nat.h) return { display: 'none' }
  const w = nat.w * eff.value
  const h = nat.h * eff.value
  return {
    width: w + 'px',
    height: h + 'px',
    left: Math.round((W - w) / 2 + tx.value) + 'px',
    top: Math.round((H - h) / 2 + ty.value) + 'px'
  }
})
function clampMove() {
  const f = frame.value
  const w = nat.w * eff.value
  const h = nat.h * eff.value
  const maxX = Math.max(0, (w - f.w) / 2)
  const maxY = Math.max(0, (h - f.h) / 2)
  tx.value = Math.max(-maxX, Math.min(maxX, tx.value))
  ty.value = Math.max(-maxY, Math.min(maxY, ty.value))
}
function resetView() {
  zoom.value = 1
  tx.value = 0
  ty.value = 0
  clampMove()
}
function setRatio(key) {
  ratio.value = key
  tx.value = 0
  ty.value = 0
  clampMove()
}
function onZoomInput(e) {
  zoom.value = Math.max(1, Math.min(4, Number(e.target.value) || 1))
  clampMove()
}

function loadImg(src) {
  if (!src) { nat.w = 0; nat.h = 0; return }
  const im = new Image()
  im.onload = () => {
    imgEl = im
    nat.w = im.naturalWidth || 1
    nat.h = im.naturalHeight || 1
    nat.type = /^data:image\/png/i.test(src) ? 'image/png' : 'image/jpeg'
    resetView()
  }
  im.onerror = () => { nat.w = 0; nat.h = 0 }
  im.src = src
  urls.push(src)
}
watch(() => [props.open, props.src], () => {
  if (!props.open) return
  ratio.value = ASPECTS.some((a) => a.key === props.aspect) ? props.aspect : 'free'
  loadImg(props.src)
}, { immediate: true })
onUnmounted(() => { urls = [] })

function onDown(e) {
  if (!nat.w) return
  e.preventDefault()
  try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
  drag = { x: e.clientX, y: e.clientY, tx: tx.value, ty: ty.value }
}
function onMove(e) {
  if (!drag) return
  tx.value = drag.tx + (e.clientX - drag.x)
  ty.value = drag.ty + (e.clientY - drag.y)
  clampMove()
}
function onUp(e) {
  drag = null
  try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (err) { /* ignore */ }
}
function onWheel(e) {
  if (!nat.w) return
  e.preventDefault()
  const next = Math.max(1, Math.min(4, +(zoom.value + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2)))
  zoom.value = next
  clampMove()
}

const MAX_OUT = 4096 // 输出最长边上限；裁剪区域小于上限时按原图像素 1:1 输出，不放大
function confirm() {
  if (!imgEl || !nat.w || !nat.h) return
  try {
    const f = frame.value
    const fx = (W - f.w) / 2
    const fy = (H - f.h) / 2
    const imgLeft = (W - nat.w * eff.value) / 2 + tx.value
    const imgTop = (H - nat.h * eff.value) / 2 + ty.value
    const sx = Math.max(0, (fx - imgLeft) / eff.value)
    const sy = Math.max(0, (fy - imgTop) / eff.value)
    const sw = Math.min(nat.w - sx, f.w / eff.value)
    const sh = Math.min(nat.h - sy, f.h / eff.value)
    if (sw <= 0 || sh <= 0) return
    // 按裁剪区域在原图中的真实像素输出（超上限才等比缩小），避免固定小帧降质
    const outScale = Math.min(1, MAX_OUT / Math.max(sw, sh))
    const outW = Math.max(1, Math.round(sw * outScale))
    const outH = Math.max(1, Math.round(sh * outScale))
    const c = document.createElement('canvas')
    c.width = outW
    c.height = outH
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, outW, outH)
    const mime = nat.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const dataUrl = mime === 'image/png' ? c.toDataURL(mime) : c.toDataURL(mime, 0.95)
    emit('confirm', dataUrl, { width: outW, height: outH })
  } catch (e) {
    emit('confirm', '', null)
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="icm-scrim" @pointerdown.self="emit('close')">
      <div class="icm-panel" role="dialog" aria-label="裁剪图片">
        <div class="icm-head">
          <b>{{ title }}</b>
          <button class="icm-x" aria-label="关闭" @click="emit('close')"><Icon name="close" :size="16" /></button>
        </div>
        <div class="icm-stage" :style="{ width: W + 'px', height: H + 'px' }"
          @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @wheel.prevent="onWheel">
          <img v-if="nat.w" class="icm-img" :src="src" :style="imgStyle" draggable="false" alt="待裁剪图片" />
          <div v-else class="icm-empty">图片尚未加载</div>
          <div class="icm-frame" :style="frameStyle"></div>
          <div class="icm-mask icm-mask-t" :style="{ height: ((H - frame.h) / 2) + 'px' }"></div>
          <div class="icm-mask icm-mask-b" :style="{ height: ((H - frame.h) / 2) + 'px' }"></div>
          <div class="icm-mask icm-mask-l" :style="{ top: ((H - frame.h) / 2) + 'px', height: frame.h + 'px', width: ((W - frame.w) / 2) + 'px' }"></div>
          <div class="icm-mask icm-mask-r" :style="{ top: ((H - frame.h) / 2) + 'px', height: frame.h + 'px', width: ((W - frame.w) / 2) + 'px' }"></div>
        </div>
        <div class="icm-chips">
          <button v-for="a in ASPECTS" :key="a.key" class="icm-chip" :class="{ on: ratio === a.key }" @click="setRatio(a.key)">{{ a.label }}</button>
        </div>
        <div class="icm-zoom">
          <span>缩放</span>
          <input type="range" min="1" max="4" step="0.05" :value="zoom" aria-label="裁剪缩放" @input="onZoomInput" />
          <button class="icm-chip" @click="resetView">重置</button>
        </div>
        <div class="icm-tip">拖动图片调整位置，滚轮或滑块缩放</div>
        <div class="icm-foot">
          <button class="icm-btn" @click="emit('close')">取消</button>
          <button class="icm-btn primary" :disabled="!nat.w" @click="confirm">应用裁剪</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.icm-scrim { position: fixed; inset: 0; z-index: 9800; display: flex; align-items: center; justify-content: center; background: rgba(30, 28, 24, .42); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.icm-panel { width: min(372px, 94vw); max-height: 92vh; overflow-y: auto; background: #FFFDF9; color: #2C2C2C; border-radius: 20px; padding: 14px; box-shadow: 0 28px 70px -20px rgba(30, 26, 20, .5); display: flex; flex-direction: column; gap: 10px; }
.icm-head { display: flex; align-items: center; justify-content: space-between; }
.icm-head b { font-size: 15px; font-weight: 700; }
.icm-x { width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: #86868B; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.icm-x:hover { background: rgba(44, 44, 44, .08); color: #2C2C2C; }
.icm-stage { position: relative; overflow: hidden; border-radius: 14px; background: #1F1E1C; touch-action: none; cursor: grab; user-select: none; margin: 0 auto; }
.icm-stage:active { cursor: grabbing; }
.icm-img { position: absolute; max-width: none; pointer-events: none; }
.icm-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: rgba(255, 255, 255, .7); font-size: 12px; }
.icm-frame { position: absolute; border: 1.5px solid #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, .25), inset 0 0 0 9999px rgba(255, 255, 255, 0); pointer-events: none; }
.icm-mask { position: absolute; background: rgba(15, 14, 12, .55); pointer-events: none; }
.icm-mask-t { left: 0; right: 0; top: 0; }
.icm-mask-b { left: 0; right: 0; bottom: 0; }
.icm-mask-l { left: 0; }
.icm-mask-r { right: 0; }
.icm-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.icm-chip { border: 1px solid rgba(44, 44, 44, .14); background: rgba(255, 255, 255, .8); color: #2C2C2C; font: inherit; font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer; }
.icm-chip.on, .icm-chip:hover { border-color: #2C2C2C; }
.icm-zoom { display: flex; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 600; color: #6B6B66; }
.icm-zoom input { flex: 1; min-width: 0; accent-color: #2C2C2C; }
.icm-tip { font-size: 11px; color: #86868B; }
.icm-foot { display: flex; justify-content: flex-end; gap: 8px; }
.icm-btn { border: 1px solid rgba(44, 44, 44, .14); background: rgba(255, 255, 255, .85); color: #2C2C2C; font: inherit; font-size: 12.5px; font-weight: 600; padding: 7px 14px; border-radius: 10px; cursor: pointer; }
.icm-btn:hover:not(:disabled) { border-color: rgba(44, 44, 44, .3); }
.icm-btn.primary { background: #2C2C2C; color: #fff; border-color: transparent; }
.icm-btn:disabled { opacity: .45; cursor: not-allowed; }
:global([data-theme='dark']) .icm-panel { background: #232322; color: #F2F2F2; }
:global([data-theme='dark']) .icm-chip,
:global([data-theme='dark']) .icm-btn { background: rgba(255, 255, 255, .08); color: #F2F2F2; border-color: rgba(255, 255, 255, .16); }
:global([data-theme='dark']) .icm-btn.primary { background: #F2F2F2; color: #1F1E1C; }
</style>
