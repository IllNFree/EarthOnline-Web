// v3.1.1：轻量拖动排序（Pointer Events，支持鼠标拖动 + 触控长按；零依赖）
// 用法：
//   const listRef = ref(null)
//   useSortable(listRef, { itemSelector: '[data-sort-id]', disabled: () => !!search.value, onReorder: (ids) => {...} })
// 子项需带 data-sort-id="唯一ID"；点击事件在未发生拖动时不受影响。
import { watch, onBeforeUnmount } from 'vue'

export function useSortable(containerRef, opts = {}) {
  const {
    itemSelector = '[data-sort-id]',
    handleSelector = '',
    longPressMs = 300,
    dragThreshold = 6,
    direct = false,
    onReorder,
    disabled = () => false
  } = opts

  let container = null
  let drag = null
  let timer = null
  let raf = 0

  function cleanup() {
    if (timer) { clearTimeout(timer); timer = null }
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
    if (drag) {
      try { drag.ghost?.remove() } catch (e) {}
      drag.el?.classList.remove('eo-sort-dragging')
      drag.lastTarget?.classList.remove('eo-sort-target')
      try { window.removeEventListener('pointermove', onMove, true) } catch (e) {}
      try { window.removeEventListener('pointerup', onUp, true) } catch (e) {}
      try { window.removeEventListener('pointercancel', onCancel, true) } catch (e) {}
      drag = null
    }
  }

  function items() {
    if (!container) return []
    if (direct) return Array.from(container.children).filter((el) => el.matches(itemSelector) && el.dataset.sortId)
    return Array.from(container.querySelectorAll(itemSelector)).filter((el) => el.dataset.sortId)
  }
  function rootItem(node) {
    let el = node?.closest?.(itemSelector)
    if (!el || !container?.contains(el)) return null
    if (!direct) return el
    while (el && el.parentElement !== container) {
      const p = el.parentElement?.closest?.(itemSelector)
      if (!p || !container.contains(p)) return null
      el = p
    }
    return el
  }

  function startDrag(e, el) {
    const rect = el.getBoundingClientRect()
    const ghost = el.cloneNode(true)
    Object.assign(ghost.style, {
      position: 'fixed', left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px', margin: '0',
      zIndex: 9999, pointerEvents: 'none', opacity: '0.94',
      transform: 'rotate(1.5deg) scale(1.02)', boxShadow: '0 18px 40px rgba(20,30,50,.28)',
      borderRadius: getComputedStyle(el).borderRadius || '14px', background: 'transparent'
    })
    ghost.classList.add('eo-sort-ghost')
    document.body.appendChild(ghost)
    el.classList.add('eo-sort-dragging')
    drag = {
      id: el.dataset.sortId, el, ghost, startX: e.clientX, startY: e.clientY,
      offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top,
      lastTarget: null, targetIndex: -1, before: false
    }
    try { el.setPointerCapture?.(e.pointerId) } catch (err) {}
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    autoScroll()
  }

  function autoScroll() {
    if (!drag) return
    raf = requestAnimationFrame(() => {
      if (!drag) return
      const y = drag.lastY
      if (y != null) {
        if (y < 90) window.scrollBy(0, -Math.ceil((90 - y) / 6))
        else if (y > window.innerHeight - 110) window.scrollBy(0, Math.ceil((y - (window.innerHeight - 110)) / 6))
      }
      autoScroll()
    })
  }

  function onDown(e) {
    if (disabled()) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = rootItem(e.target)
    if (!el) return
    e.stopPropagation()
    if (handleSelector && !e.target.closest(handleSelector)) return
    // 交互控件（按钮、链接、输入框）上不触发拖动
    if (!handleSelector && e.target.closest('button, a, input, textarea, select, [contenteditable="true"], .no-drag')) return
    const startX = e.clientX, startY = e.clientY
    const pointerId = e.pointerId

    const begin = () => { if (timer) { clearTimeout(timer); timer = null } if (!drag) startDrag(e, el) }
    const waitMove = (ev) => {
      if (ev.pointerId !== pointerId) return
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      if (Math.hypot(dx, dy) <= dragThreshold) return
      if (ev.pointerType === 'touch') { cancelWait(ev); return }
      begin()
      window.removeEventListener('pointermove', waitMove, true)
    }
    const cancelWait = (ev) => {
      if (ev && ev.pointerId !== pointerId) return
      window.removeEventListener('pointermove', waitMove, true)
      window.removeEventListener('pointerup', cancelWait, true)
      window.removeEventListener('pointercancel', cancelWait, true)
      if (timer) { clearTimeout(timer); timer = null }
    }
    window.addEventListener('pointermove', waitMove, true)
    window.addEventListener('pointerup', cancelWait, true)
    window.addEventListener('pointercancel', cancelWait, true)
    if (e.pointerType === 'touch') {
      // 触控：长按后开始拖动，避免和页面滚动冲突
      timer = setTimeout(() => {
        timer = null
        window.removeEventListener('pointermove', waitMove, true)
        window.removeEventListener('pointerup', cancelWait, true)
        window.removeEventListener('pointercancel', cancelWait, true)
        if (!drag && !disabled()) startDrag(e, el)
      }, longPressMs)
    }
  }

  function onMove(e) {
    if (!drag) return
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY
    if (Math.hypot(dx, dy) < 2) return
    e.preventDefault?.()
    drag.lastY = e.clientY
    drag.ghost.style.left = (e.clientX - drag.offsetX) + 'px'
    drag.ghost.style.top = (e.clientY - drag.offsetY) + 'px'
    const under = document.elementFromPoint(e.clientX, e.clientY)
    const target = rootItem(under)
    if (!target || target === drag.el) {
      if (drag.lastTarget) { drag.lastTarget.classList.remove('eo-sort-target'); drag.lastTarget = null }
      drag.targetIndex = -1
      return
    }
    if (drag.lastTarget !== target) {
      drag.lastTarget?.classList.remove('eo-sort-target')
      target.classList.add('eo-sort-target')
      drag.lastTarget = target
    }
    const all = items()
    const list = all.filter((x) => x !== drag.el)
    const rect = target.getBoundingClientRect()
    const isGrid = (getComputedStyle(container).display || '').includes('grid')
    let before = true
    if (!isGrid) before = e.clientY < rect.top + rect.height / 2
    else before = e.clientX < rect.left + rect.width / 2
    const ti = list.indexOf(target)
    drag.before = before
    // 高亮插入侧：用 data 属性交给 CSS 做视觉反馈
    target.dataset.dropSide = isGrid ? (before ? 'before' : 'after') : (before ? 'before' : 'after')
    drag.targetIndex = before ? ti : ti + 1
  }

  function onUp(e) {
    if (!drag) { cleanup(); return }
    const d = drag
    const ids = items().map((el) => el.dataset.sortId).filter((id) => id !== d.id)
    let idx = d.targetIndex
    if (d.lastTarget) {
      const targetIndexInList = ids.indexOf(d.lastTarget.dataset.sortId)
      if (targetIndexInList >= 0) idx = d.before ? targetIndexInList : targetIndexInList + 1
    }
    if (idx < 0) idx = ids.length
    idx = Math.max(0, Math.min(ids.length, idx))
    const newIds = ids.slice()
    newIds.splice(idx, 0, d.id)
    const changed = newIds.some((id, i) => id !== items().map((el) => el.dataset.sortId)[i])
    // 拖动结束后吞掉这一次 click，避免误触打开编辑/详情
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); window.removeEventListener('click', swallow, true) }
    window.addEventListener('click', swallow, true)
    setTimeout(() => window.removeEventListener('click', swallow, true), 80)
    cleanup()
    if (changed && typeof onReorder === 'function') onReorder(newIds)
  }

  function onCancel() { cleanup() }

  function bind(el) {
    if (container === el) return
    unbind()
    container = el
    if (container) {
      container.addEventListener('pointerdown', onDown)
      container.classList.add('eo-sort-container')
    }
  }
  function unbind() {
    cleanup()
    if (container) {
      container.removeEventListener('pointerdown', onDown)
      container.classList.remove('eo-sort-container')
      container = null
    }
  }
  watch(containerRef, (el) => bind(el), { immediate: true })
  onBeforeUnmount(unbind)

  return { cleanup }
}

/** 按 order 字段稳定排序（旧数据无 order 时保持原数组顺序） */
export function sortByOrder(list) {
  return (list || []).map((x, i) => ({ x, i })).sort((a, b) => {
    const ao = Number.isFinite(Number(a.x?.order)) ? Number(a.x.order) : a.i
    const bo = Number.isFinite(Number(b.x?.order)) ? Number(b.x.order) : b.i
    return ao - bo || a.i - b.i
  }).map((p) => p.x)
}
