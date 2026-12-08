// ===== 画布标签页状态（一个标签 = 一个空间） =====
// 只负责：标签列表 / 激活项 / 本地持久化 / 失效空间清理。
// 真正的空间切换（相机、选区、重绘）由 SpaceWorkspace 执行。
import { reactive } from 'vue'

const KEY = 'eo_canvas_tabs'
export const TAB_LIMIT = 8
let seq = 0

function uid() { seq += 1; return 'tb' + Date.now().toString(36) + seq.toString(36) }
function makeTab(spaceId) { return { id: uid(), spaceId } }

export const tabState = reactive({ tabs: [], activeId: '' })

function readRaw() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null')
    return raw && Array.isArray(raw.tabs) ? raw : null
  } catch (e) { return null }
}
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ tabs: tabState.tabs, activeId: tabState.activeId }))
  } catch (e) { /* 隐私模式忽略 */ }
}

export function activeTab() {
  return tabState.tabs.find((t) => t.id === tabState.activeId) || tabState.tabs[0] || null
}
export function activeSpaceId() {
  const t = activeTab()
  return t ? t.spaceId : ''
}

// 启动恢复：剔除已删除的空间；无记录时用当前空间建首个标签
export function initTabs(validIds, currentSpaceId) {
  const raw = readRaw()
  const seen = new Set()
  const tabs = []
  if (raw) {
    raw.tabs.forEach((t) => {
      if (!t || !t.spaceId || !validIds.has(t.spaceId) || seen.has(t.spaceId)) return
      seen.add(t.spaceId)
      tabs.push({ id: t.id || uid(), spaceId: t.spaceId })
    })
  }
  if (!tabs.length) tabs.push(makeTab(currentSpaceId))
  tabState.tabs = tabs
  const savedActive = raw && raw.activeId && tabs.some((t) => t.id === raw.activeId)
  tabState.activeId = savedActive
    ? raw.activeId
    : (tabs.find((t) => t.spaceId === currentSpaceId) || tabs[0]).id
  persist()
  return activeSpaceId()
}

// 画布内正常跳转：该空间已有标签则切到它，否则记在当前标签上
export function noteSpace(spaceId) {
  const hit = tabState.tabs.find((t) => t.spaceId === spaceId)
  if (hit) {
    tabState.activeId = hit.id
  } else {
    const cur = activeTab()
    if (cur) cur.spaceId = spaceId
    else {
      const t = makeTab(spaceId)
      tabState.tabs.push(t)
      tabState.activeId = t.id
    }
  }
  persist()
}

// 在新标签打开：已打开则直接激活；超出上限返回 limit
export function openTab(spaceId) {
  const hit = tabState.tabs.find((t) => t.spaceId === spaceId)
  if (hit) {
    tabState.activeId = hit.id
    persist()
    return { ok: true, existed: true, spaceId }
  }
  if (tabState.tabs.length >= TAB_LIMIT) return { ok: false, reason: 'limit', spaceId }
  const t = makeTab(spaceId)
  tabState.tabs.push(t)
  tabState.activeId = t.id
  persist()
  return { ok: true, existed: false, spaceId }
}

// 关闭：返回关闭后应激活的空间（关掉最后一个时回根空间并保留一个标签）
export function closeTab(tabId, rootId) {
  const i = tabState.tabs.findIndex((t) => t.id === tabId)
  if (i < 0) return null
  const wasActive = tabState.tabs[i].id === tabState.activeId
  tabState.tabs.splice(i, 1)
  if (!tabState.tabs.length) {
    const t = makeTab(rootId)
    tabState.tabs.push(t)
    tabState.activeId = t.id
    persist()
    return rootId
  }
  if (wasActive) tabState.activeId = tabState.tabs[Math.min(i, tabState.tabs.length - 1)].id
  persist()
  return activeSpaceId()
}

export function activateTab(tabId) {
  const hit = tabState.tabs.find((t) => t.id === tabId)
  if (!hit) return ''
  tabState.activeId = hit.id
  persist()
  return hit.spaceId
}

// 空间被删除后清理失效标签（重命名无需处理，渲染时从 ws.spaces 实时取名）
export function pruneTabs(validIds, rootId) {
  const before = tabState.tabs.length
  tabState.tabs = tabState.tabs.filter((t) => validIds.has(t.spaceId))
  if (!tabState.tabs.length) tabState.tabs.push(makeTab(rootId))
  if (!tabState.tabs.some((t) => t.id === tabState.activeId)) tabState.activeId = tabState.tabs[0].id
  if (before !== tabState.tabs.length) persist()
}
