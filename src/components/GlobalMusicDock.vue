<script setup>
// v3.2.0 全局「正在播放」悬浮胶囊：任意页面播放音乐时出现，点击进入播放页
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getCanvasPlayer } from '../lib/audioPlayer.js'
import Icon from './Icon.vue'

const route = useRoute()
const router = useRouter()
const playing = ref(false)
const title = ref('')
const artist = ref('')
const dockBottom = ref('')
let unsub = null
let timer = null

function apply(s) {
  if (!s) return
  const tr = (s.current && s.current.track) || {}
  playing.value = !!s.playing
  title.value = String(tr.title || '')
  artist.value = String(tr.artist || '')
}

// 画布页右下角有「全局地图」缩略图：检测到它可见时把入口抬到它上方，避免重叠
function measureDock() {
  if (!visible.value || route.name !== 'home') { dockBottom.value = ''; return }
  try {
    const mm = document.querySelector('.minimap-slot')
    if (mm && mm.getClientRects().length) {
      const r = mm.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        dockBottom.value = Math.max(18, Math.round(window.innerHeight - r.top + 12)) + 'px'
        return
      }
    }
  } catch (e) { /* ignore */ }
  dockBottom.value = ''
}
function stopTimer() { if (timer) { clearInterval(timer); timer = null } }

onMounted(() => {
  try {
    const player = getCanvasPlayer()
    apply(player.getState())
    unsub = player.state.subscribe(apply)
  } catch (e) { /* ignore */ }
  window.addEventListener('resize', measureDock)
})
onUnmounted(() => {
  window.removeEventListener('resize', measureDock)
  stopTimer()
  if (unsub) { try { unsub() } catch (e) { /* ignore */ } unsub = null }
})

const visible = computed(() => playing.value && route.name !== 'music' && !!title.value)
watch([visible, () => route.name], async () => {
  stopTimer()
  if (visible.value && route.name === 'home') timer = setInterval(measureDock, 450)
  await nextTick()
  measureDock()
}, { immediate: true })
function goMusic() { router.push('/music') }
</script>

<template>
  <transition name="gmd">
    <button v-if="visible" class="gmd" type="button" title="正在播放 · 点击进入播放页" aria-label="正在播放，点击进入播放页" :style="dockBottom ? { bottom: dockBottom } : null" @click="goMusic">
      <span class="gmd-ico"><Icon name="music" :size="14" /></span>
      <span class="gmd-meta">
        <b>{{ title }}</b>
        <small>{{ artist || '正在播放' }}</small>
      </span>
      <span class="gmd-bars" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
  </transition>
</template>

<style scoped>
.gmd {
  position: fixed; right: 18px; bottom: 18px; z-index: 61;
  display: inline-flex; align-items: center; gap: 10px;
  max-width: min(300px, calc(100vw - 24px)); padding: 8px 14px 8px 9px;
  border-radius: 999px; cursor: pointer; text-align: left;
  background: var(--eo-glass, rgba(255, 255, 255, .78));
  border: 1px solid var(--eo-glass-border, rgba(44, 44, 44, .12));
  box-shadow: 0 10px 28px -14px rgba(0, 0, 0, .32), 0 2px 6px rgba(0, 0, 0, .06);
  -webkit-backdrop-filter: blur(16px) saturate(160%); backdrop-filter: blur(16px) saturate(160%);
  color: var(--eo-ink, #2C2C2C);
  transition: transform .16s ease, box-shadow .16s ease;
}
.gmd:hover { transform: translateY(-2px); box-shadow: 0 14px 32px -14px rgba(0, 0, 0, .36), 0 2px 8px rgba(0, 0, 0, .08); }
.gmd:active { transform: scale(.98); }
.gmd-ico {
  flex: none; width: 28px; height: 28px; border-radius: 50%;
  display: inline-flex; align-items: center; justify-content: center; color: #fff;
  background: linear-gradient(158deg, #D64747 0%, #B72F35 100%);
}
.gmd-meta { min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.gmd-meta b { font-size: 12.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 190px; }
.gmd-meta small { font-size: 10.5px; color: var(--eo-ink-soft, #7A746B); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 190px; }
.gmd-bars { flex: none; display: inline-flex; align-items: flex-end; gap: 2px; height: 14px; }
.gmd-bars i { width: 3px; border-radius: 2px; background: #D64747; transform-origin: bottom; animation: gmd-bar .9s ease-in-out infinite; }
.gmd-bars i:nth-child(1) { height: 6px; animation-delay: 0s; }
.gmd-bars i:nth-child(2) { height: 12px; animation-delay: .18s; }
.gmd-bars i:nth-child(3) { height: 8px; animation-delay: .36s; }
@keyframes gmd-bar { 0%, 100% { transform: scaleY(.45); } 50% { transform: scaleY(1); } }
[data-theme='dark'] .gmd { background: rgba(40, 40, 44, .82); border-color: rgba(255, 255, 255, .14); color: #F2EFE8; }
[data-theme='dark'] .gmd-meta small { color: #B8B2A8; }
.gmd-enter-active, .gmd-leave-active { transition: opacity .18s ease, transform .18s ease; }
.gmd-enter-from, .gmd-leave-to { opacity: 0; transform: translateY(8px); }
@media (max-width: 899px) {
  .gmd { right: 12px; bottom: calc(env(safe-area-inset-bottom, 0px) + 84px); }
}
</style>
