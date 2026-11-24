// ===== UI Slice：toast / 搜索 / quickAdd / online / installPrompt =====
// 零业务依赖，纯 UI 状态；可独立测试
import { ref } from 'vue'

export function createUISlice() {
  const toast = ref('')
  let toastTimer = null

  function showToast(msg) {
    toast.value = msg
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.value = '' }, 2600)
  }

  // v2.0.0 P1：全局搜索（6 类聚合 + 直达路由）
  const searchQuery = ref('')
  const searchOpen = ref(false)
  function toggleSearch(open) {
    searchOpen.value = open === undefined ? !searchOpen.value : !!open
    if (!searchOpen.value) searchQuery.value = ''
  }

  // v2.0.0 P1：全局新增 FAB
  const quickAdd = ref(null)
  function setQuickAdd(fn) { quickAdd.value = typeof fn === 'function' ? fn : null }
  function runQuickAdd() { if (quickAdd.value) quickAdd.value() }

  // v2.0.0 P1：断网全局提示
  const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
  function bindNetwork() {
    if (typeof window === 'undefined') return
    window.addEventListener('online', () => { online.value = true })
    window.addEventListener('offline', () => { online.value = false })
    online.value = navigator.onLine
  }
  function requireOnline(showToastFn, what) {
    if (online.value) return true
    showToastFn('当前处于离线状态，' + (what || '该操作') + '需要联网后才能进行')
    return false
  }

  // PWA 安装提示
  const installPrompt = ref(null)

  return {
    // refs
    toast, searchQuery, searchOpen, quickAdd, online, installPrompt,
    // functions
    showToast, toggleSearch, setQuickAdd, runQuickAdd, bindNetwork, requireOnline
  }
}
