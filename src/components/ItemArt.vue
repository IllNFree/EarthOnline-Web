<script setup>
// v3.1.1：背包本地自动配图组件（渐变 + 内联 SVG），封面未上传时使用
import { computed } from 'vue'
import { resolveItemArt } from '../lib/itemArt.js'

const props = defineProps({
  name: { type: String, default: '' },
  tags: { type: Array, default: () => [] },
  category: { type: String, default: '' },
  url: { type: String, default: '' },
  variant: { type: String, default: 'card' } // card | thumb
})

const art = computed(() => resolveItemArt(props.name, props.tags, props.category, props.url))
</script>

<template>
  <div class="item-art" :class="[`item-art--${variant}`, `art-${art.key}`]" :style="{ background: art.gradient }" :title="`自动配图：${art.label}`">
    <span class="item-art__glow"></span>
    <span class="item-art__svg" v-html="art.svg"></span>
    <span class="item-art__badge">{{ art.label }}</span>
  </div>
</template>

<style scoped>
.item-art {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  isolation: isolate;
}
.item-art__glow {
  position: absolute;
  inset: -30% -20% auto auto;
  width: 70%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, .34), rgba(255, 255, 255, 0) 68%);
  pointer-events: none;
}
.item-art__glow::after {
  content: '';
  position: absolute;
  left: -140%;
  top: 180%;
  width: 160%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 255, 255, .18), rgba(255, 255, 255, 0) 70%);
}
.item-art__svg {
  width: 62%;
  height: 62%;
  display: flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 6px 14px rgba(20, 30, 50, .18));
  transition: transform .25s ease;
}
.item-art__svg :deep(svg) { width: 100%; height: 100%; }
.item-art:hover .item-art__svg { transform: translateY(-2px) scale(1.04); }
.item-art__badge {
  position: absolute;
  left: 8px;
  bottom: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: .02em;
  color: #fff;
  background: rgba(20, 30, 50, .22);
  backdrop-filter: blur(4px);
  opacity: .92;
  white-space: nowrap;
}
.item-art--thumb .item-art__svg { width: 68%; height: 68%; }
.item-art--thumb .item-art__badge { display: none; }
</style>
