<script setup>
// ===== 通用虚拟滚动容器（模块一：长列表性能优化）=====
// 仅渲染视口内可见行，适合长列表。支持两种模式：
//   1) 固定行高：传 itemHeight（如 48），最高效
//   2) 动态行高：不传 itemHeight，使用 ResizeObserver 测量实际高度，首次渲染后建立索引
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'

const props = defineProps({
  items: { type: Array, default: () => [] },
  itemHeight: { type: Number, default: 0 },        // 0 = 动态测量
  estimatedHeight: { type: Number, default: 48 },   // 动态模式的估计值（首屏渲染前占位）
  gap: { type: Number, default: 8 },
  height: { type: Number, default: 560 }
})

const scrollTop = ref(0)
const dynHeights = ref(new Map()) // index → 实测高度（动态模式）
let ro = null
const measuredCount = ref(0)

function getRowStride(idx) {
  if (props.itemHeight > 0) return props.itemHeight + props.gap
  return (dynHeights.value.get(idx) || props.estimatedHeight) + props.gap
}
function calcVisible() {
  // 累计偏移定位可见范围
  let acc = 0
  let start = 0
  const visibleItems = []
  const total = props.items.length
  const containerH = props.height

  // 滚到的位置前扫
  let offset = 0
  for (let i = 0; i < total; i++) {
    const stride = getRowStride(i)
    if (offset + stride > scrollTop.value) { start = i; break }
    offset += stride
  }
  // 从 start 开始收集到容器底部下方一个 stride
  let accFromStart = offset
  for (let i = start; i < total; i++) {
    visibleItems.push({ index: i, offsetY: offset })
    offset += getRowStride(i)
    if (offset > scrollTop.value + containerH + stride) break
  }
  // 预渲染首尾各一条
  const safeStart = Math.max(0, visibleItems[0]?.index - 1 ?? 0)
  const safeEndIdx = visibleItems[visibleItems.length - 1]?.index ?? start
  const tailEnd = Math.min(total, safeEndIdx + 2)
  // 只返回 start..tailEnd 的切片（已包含首尾 1 条缓冲）
  const headOffset = (() => {
    let h = 0
    for (let i = 0; i < (visibleItems[0]?.index ?? 0); i++) h += getRowStride(i)
    return h
  })()

  const endIdx = Math.min(total, safeEndIdx + 2)
  const visSlice = []
  let runningOffset = headOffset
  for (let i = Math.max(0, (visibleItems[0]?.index ?? 0) - 1); i < endIdx; i++) {
    if (i < 0) continue
    visSlice.push({ it: props.items[i], index: i, offsetY: runningOffset })
    runningOffset += getRowStride(i)
  }
  const totalHeight = (() => {
    let t = 0
    for (let i = 0; i < total; i++) t += getRowStride(i)
    return t
  })()
  return { visSlice, totalHeight, headOffset }
}

const state = computed(() => calcVisible())
const visible = computed(() => state.value.visSlice)
const offsetY = computed(() => state.value.headOffset)
const totalHeight = computed(() => state.value.totalHeight)

function onScroll(e) { scrollTop.value = e.target.scrollTop }

// 动态模式：用 ResizeObserver 测量渲染行高
function observeHeights() {
  if (props.itemHeight > 0) return // 固定模式不需要
  nextTick(() => {
    const els = document.querySelectorAll('.vlist-row[data-vlist-idx]')
    els.forEach((el) => {
      const idx = Number(el.dataset.vlistIdx)
      const h = el.getBoundingClientRect().height
      if (Math.abs(h - (dynHeights.value.get(idx) || 0)) > 1) {
        dynHeights.value.set(idx, h)
        measuredCount.value++
      }
    })
  })
}

onMounted(() => {
  if (props.itemHeight === 0 && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => observeHeights())
  }
})
watch(visible, observeHeights, { flush: 'post' })
onUnmounted(() => { if (ro) ro.disconnect() })
</script>

<template>
  <div class="vlist" :style="{ height: height + 'px' }" @scroll="onScroll">
    <div class="vlist-phantom" :style="{ height: totalHeight + 'px' }"></div>
    <div class="vlist-content" :style="{ transform: 'translateY(' + offsetY + 'px)' }">
      <div
        v-for="v in visible"
        :key="v.index"
        class="vlist-row"
        :data-vlist-idx="v.index"
        :style="props.itemHeight > 0
          ? { height: itemHeight + 'px', marginBottom: gap + 'px' }
          : { marginBottom: gap + 'px' }"
      >
        <slot :item="v.it" :index="v.index" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.vlist { position: relative; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; }
.vlist-phantom { width: 1px; }
.vlist-content { position: absolute; top: 0; left: 0; right: 0; }
.vlist-row { box-sizing: border-box; }
</style>
