// ===== 全局拖拽上传（需求 8.2）：监听整个窗口 dragover/drop =====
// 共享状态驱动全屏拖拽浮层；文件落点通过 onFiles 注册回调（页面组件自行消费）。
// v3.2.10 修复：
// 1) 仅当拖拽负载是文件（dataTransfer.types 含 Files）时才激活浮层与 preventDefault，
//    页面内拖文字 / 拖图片 / 拖排序不再误弹「松手即可上传」；
// 2) dragover 心跳看门狗：离开窗口、按 Esc 取消拖拽等收不到 drop/dragleave 的情况下自动收起浮层，不再残留。
import { reactive } from 'vue'

const state = reactive({ dragging: false, files: [] })
let depth = 0
let hideTimer = 0
const handlers = new Set()

function hasFiles(e) {
  const dt = e && e.dataTransfer
  const t = dt && dt.types
  if (!t) return false
  for (let i = 0; i < t.length; i++) if (String(t[i]).toLowerCase() === 'files') return true
  return false
}

function reset() {
  depth = 0
  state.dragging = false
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0 }
}

function bumpWatchdog() {
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { hideTimer = 0; reset() }, 1200)
}

export function useGlobalDropZone() {
  function activate() {
    if (typeof window === 'undefined') return () => {}
    const onDragEnter = (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      state.dragging = true
      bumpWatchdog()
    }
    const onDragOver = (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (!state.dragging) { depth = Math.max(depth, 1); state.dragging = true }
      bumpWatchdog()
    }
    const onDragLeave = (e) => {
      if (!state.dragging) return
      depth--
      if (depth <= 0 || e.relatedTarget === null) reset()
      else bumpWatchdog()
    }
    const onDrop = (e) => {
      // 页面自己已处理该次拖入（如画布 @drop.prevent），全局不再重复消费文件
      const consumed = e.defaultPrevented
      const fileDrag = hasFiles(e)
      reset()
      if (!fileDrag) return
      e.preventDefault()
      if (consumed) return
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || [])
      state.files = files
      handlers.forEach((h) => { try { h(files) } catch (err) { /* ignore */ } })
    }
    const onDragEnd = () => reset()
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', onDragEnd)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', onDragEnd)
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0 }
    }
  }
  function onFiles(fn) {
    handlers.add(fn)
    return () => handlers.delete(fn)
  }
  return { state, activate, onFiles }
}
