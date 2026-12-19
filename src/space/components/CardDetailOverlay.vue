<script setup>
// ===== 卡片详情浮层（v3.1.3）=====
// 双击画布卡片 → 在画布内居中放大，直接展示卡片内容本身（可交互、可编辑），
// 而不是打开「卡片设置」。卡片设置统一收进右侧属性面板（SpaceInspector）。
import { computed, ref, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import CanvasPanelNode from '../../components/CanvasPanelNode.vue'
import CanvasCardBody from '../../components/CanvasCardBody.vue'
import MarkdownView from '../../components/MarkdownView.vue'
import CardDetailRail from './CardDetailRail.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  node: { type: Object, default: null },
  rev: { type: Number, default: 0 }
})
const emit = defineEmits(['close', 'edit', 'patch'])

// 文档卡：浮层里直接放大编辑正文（原来藏在「卡片设置」弹窗里）
const docText = ref('')
watch(() => [props.open, props.rev, props.node && props.node.id], () => {
  const n = props.node
  docText.value = (n && n.cardData && n.cardData.body) || ''
}, { immediate: true })
function saveDoc() {
  if (!props.node) return
  emit('patch', { body: docText.value })
}
// v3.1.1：天气面板双击 → 直接以图2天气详情展示（不再包一层通用卡片详情）
const isWeatherPanel = computed(() => {
  const n = props.node
  return !!n && n.kind === 'panel' && (n.panelKind === 'weather')
})
const editable = computed(() => {
  const n = props.node
  return !!n && n.kind !== 'panel' && !(n.kind === 'card' && n.cardKind === 'doc')
})
const kindLabel = computed(() => {
  const n = props.node
  if (!n) return ''
  if (n.kind === 'panel') return '数据面板'
  if (n.kind === 'card') return '卡片'
  if (n.kind === 'space') return '空间'
  if (n.kind === 'image') return '图片'
  if (n.kind === 'video') return '视频'
  return '笔记'
})

// ===== v3.2.7 详情页增强：右侧工具栏 + 阅读进度 + 文档字号 / 图片缩放状态 =====
const fontScale = ref(1)
const imgScale = ref(1)
const imgRot = ref(0)
const readPct = ref(-1)
const bodyVars = computed(() => ({
  '--cdo-font-scale': fontScale.value,
  '--cdo-img-scale': imgScale.value,
  '--cdo-img-rot': imgRot.value
}))
const showReadProgress = computed(() => {
  const n = props.node
  if (!n) return false
  return n.kind === 'memo' || n.kind === 'note' || (n.kind === 'card' && n.cardKind === 'doc')
})
watch(() => [props.open, props.node && props.node.id], () => {
  fontScale.value = 1
  imgScale.value = 1
  imgRot.value = 0
  readPct.value = -1
})
function readBounds() {
  const n = props.node
  if (!n) return null
  if (n.kind === 'card') return document.querySelector('.cdo-panel .cdo-doc')
  return document.querySelector('.cdo-panel .cdo-md')
}
function onBodyScroll(e) {
  if (!showReadProgress.value) return
  const el = e && e.target
  if (!el || !(el.scrollHeight > el.clientHeight + 4)) return
  const max = el.scrollHeight - el.clientHeight
  readPct.value = Math.max(0, Math.min(100, Math.round((el.scrollTop / max) * 100)))
}
function onRailPatch(patch) {
  emit('patch', patch)
}
function onImgOp(op) {
  if (!op || !op.type) return
  if (op.type === 'zoom') {
    imgScale.value = Math.max(0.5, Math.min(3, +(imgScale.value + Number(op.value || 0)).toFixed(2)))
  } else if (op.type === 'rotate') {
    imgRot.value = (imgRot.value + Number(op.value || 0)) % 360
  } else if (op.type === 'reset') {
    imgScale.value = 1
    imgRot.value = 0
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && node && isWeatherPanel" class="cdo-weather-host" aria-hidden="true">
      <CanvasPanelNode kind="weather" auto-open-weather @weather-closed="emit('close')" />
    </div>
    <div v-else-if="open && node" class="cdo-scrim" @pointerdown.self="emit('close')" @wheel.stop>
      <section class="cdo-panel" role="dialog" aria-label="卡片详情">
        <header class="cdo-head">
          <div class="cdo-title-wrap">
            <span class="cdo-title">{{ node.title || '未命名卡片' }}</span>
            <span class="cdo-kind">{{ kindLabel }}</span>
          </div>
          <div class="cdo-actions">
            <button v-if="editable" class="cdo-btn" title="在画布中编辑这张卡片" @click="emit('edit', node.id)">
              <Icon name="edit" :size="14" /> 编辑
            </button>
            <button class="cdo-close" title="关闭（Esc）" @click="emit('close')">
              <Icon name="close" :size="16" />
            </button>
          </div>
        </header>
        <div v-if="showReadProgress && readPct >= 0" class="cdo-readbar" aria-hidden="true"><i :style="{ width: readPct + '%' }"></i></div>
        <div class="cdo-body" :style="bodyVars" @scroll.capture="onBodyScroll">
          <div class="cdo-main">
            <CanvasPanelNode v-if="node.kind === 'panel'" class="cdo-fill" :kind="node.panelKind"
              :filter-tag="node.filterTag || ''" :cover-mode="node.coverMode || 'list'" :title="node.title || ''" />
            <CanvasCardBody v-else-if="node.kind === 'card' && node.cardKind !== 'doc'" class="cdo-fill" :node="node" :rev="rev"
              @patch="emit('patch', $event)" />
            <textarea v-else-if="node.kind === 'card'" v-model="docText" class="cdo-doc" spellcheck="false"
              placeholder="粘贴或输入整篇长文，在这里直接放大编辑" @change="saveDoc" @blur="saveDoc"></textarea>
            <div v-else class="cdo-md">
              <MarkdownView :text="node.text || node.body || ''" />
            </div>
          </div>
          <aside class="cdo-rail">
            <CardDetailRail :node="node" :rev="rev" @patch="onRailPatch" @font-scale="fontScale = $event"
              @img-op="onImgOp" @close="emit('close')" />
          </aside>
        </div>
        <footer class="cdo-foot">
          <span>双击卡片查看详情 · 卡片设置请在右侧属性面板修改</span>
          <button class="cdo-btn ghost" @click="emit('close')">关闭</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* 天气面板详情由 CanvasPanelNode 的图2天气浮层（Teleport 到 body）承载 */
.cdo-weather-host { position: fixed; left: -9999px; top: -9999px; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
.cdo-scrim {
  position: fixed; inset: 0; z-index: 9600;
  display: flex; align-items: center; justify-content: center;
  background: rgba(44, 42, 38, .28);
  backdrop-filter: blur(10px) saturate(1.05);
  -webkit-backdrop-filter: blur(10px) saturate(1.05);
  animation: cdo-fade .16s ease-out;
}
@keyframes cdo-fade { from { opacity: 0 } to { opacity: 1 } }
.cdo-panel {
  width: min(1080px, 90vw);
  height: min(760px, 84vh);
  display: flex; flex-direction: column;
  border-radius: 22px;
  background: linear-gradient(165deg, rgba(255, 253, 249, .97), rgba(246, 243, 237, .96));
  border: 1px solid var(--eo-glass-border, rgba(44, 44, 44, .1));
  box-shadow: 0 32px 80px -28px rgba(40, 36, 30, .42), 0 2px 8px rgba(40, 36, 30, .06);
  overflow: hidden;
  animation: cdo-pop .18s cubic-bezier(.2, .9, .3, 1.05);
}
@keyframes cdo-pop { from { opacity: 0; transform: scale(.965) translateY(8px) } to { opacity: 1; transform: none } }
.cdo-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid rgba(44, 44, 44, .07);
  background: rgba(255, 255, 255, .5);
}
.cdo-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cdo-title {
  font-size: 16px; font-weight: 700; color: var(--eo-ink, #2C2C2C);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.cdo-kind {
  flex: none; font-size: 10.5px; font-weight: 700; letter-spacing: .4px;
  color: var(--eo-ink-soft, #86868B);
  background: var(--eo-chip, rgba(44, 44, 44, .06));
  border: 1px solid var(--eo-glass-border, rgba(44, 44, 44, .1));
  border-radius: 999px; padding: 3px 9px;
}
.cdo-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.cdo-btn {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 12px; font-weight: 600; color: var(--eo-ink, #2C2C2C);
  background: var(--eo-chip, rgba(44, 44, 44, .06));
  border: 1px solid var(--eo-glass-border, rgba(44, 44, 44, .1));
  border-radius: 999px; padding: 6px 13px; cursor: pointer;
}
.cdo-btn:hover { background: rgba(44, 44, 44, .11); }
.cdo-btn.ghost { background: transparent; }
.cdo-close {
  width: 30px; height: 30px; border: 0; border-radius: 50%;
  background: transparent; color: var(--eo-ink-soft, #86868B);
  display: flex; align-items: center; justify-content: center; cursor: pointer;
}
.cdo-close:hover { background: rgba(44, 44, 44, .1); color: var(--eo-ink, #2C2C2C); }
.cdo-readbar { flex: none; height: 3px; background: rgba(44,44,44,.06); overflow: hidden; }
.cdo-readbar i { display: block; height: 100%; background: var(--eo-primary, #2C2C2C); opacity: .55; transition: width .12s linear; }
.cdo-body { flex: 1; min-height: 0; display: flex; gap: 14px; padding: 14px; overflow: hidden; }
.cdo-main { flex: 1; min-width: 0; min-height: 0; display: flex; }
.cdo-rail {
  flex: none; width: 264px; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding-left: 14px; border-left: 1px solid rgba(44, 44, 44, .08);
}
.cdo-fill { flex: 1; min-width: 0; min-height: 0; }
.cdo-md { flex: 1; min-width: 0; overflow: auto; padding: 8px 14px; font-size: calc(14px * var(--cdo-font-scale, 1)); line-height: 1.75; color: var(--eo-ink, #2C2C2C); }
/* 图片卡：详情内缩放/旋转由右侧工具控制 */
.cdo-main :deep(.cb-img) { overflow: hidden; }
.cdo-main :deep(.cb-img__el) {
  transform: scale(var(--cdo-img-scale, 1)) rotate(calc(var(--cdo-img-rot, 0) * 1deg));
  transition: transform .18s ease;
  transform-origin: center center;
}
.cdo-doc {
  flex: 1; min-width: 0; width: 100%; resize: none; box-sizing: border-box;
  border: 1px solid var(--eo-glass-border, rgba(44, 44, 44, .1));
  border-radius: 14px; padding: 16px 18px;
  background: rgba(255, 255, 255, .72); color: var(--eo-ink, #2C2C2C);
  font-size: calc(14px * var(--cdo-font-scale, 1)); line-height: 1.8; font-family: inherit; outline: none;
}
.cdo-doc:focus { border-color: rgba(44, 44, 44, .28); background: rgba(255, 255, 255, .92); }
.cdo-foot {
  flex: none; display: flex; align-items: center; justify-content: space-between;
  padding: 10px 18px; border-top: 1px solid rgba(44, 44, 44, .07);
  font-size: 11.5px; color: var(--eo-ink-soft, #86868B);
  background: rgba(255, 255, 255, .38);
}
/* 深色主题：右侧工具栏与内部块保持可读 */
:global([data-theme='dark']) .cdo-rail { border-left-color: rgba(255, 255, 255, .1); }
@media (max-width: 860px) {
  .cdo-body { flex-direction: column; padding: 10px; gap: 10px; overflow-y: auto; }
  .cdo-main { flex: none; min-height: 320px; flex: 1 1 auto; }
  .cdo-rail { width: 100%; flex: none; padding-left: 0; padding-top: 10px; border-left: 0; border-top: 1px solid rgba(44, 44, 44, .08); overflow: visible; }
}
@media (max-width: 720px) {
  .cdo-panel { width: 100vw; height: 100dvh; border-radius: 0; }
  .cdo-body { padding: 8px; }
  .cdo-foot { display: none; }
}
</style>
