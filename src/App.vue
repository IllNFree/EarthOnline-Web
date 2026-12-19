<script setup>
import { ref, computed, watch, watchEffect, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { motion } from 'motion-v'
import { useMediaQuery } from '@vueuse/core'
import { useAppStore } from './stores/app.js'
import { useDialogStore } from './stores/dialog.js'
import { initCloudAutoSync } from './lib/cloud.js'
import { APP_INFO } from './lib/model.js'
import { builtinEnabled } from './services/builtinPlugins.js'
import Icon from './components/Icon.vue'
// v3.1.4 账号拆分：档案切到 Profile.vue，Steam 账号切到 Steam.vue 随插件开关
import GlassDialog from './components/GlassDialog.vue'
import GlobalContextMenu from './components/GlobalContextMenu.vue'
import { openContextMenu } from './composables/useContextMenu.js'
import { getCanvasPlayer } from './lib/audioPlayer.js'
import GlobalDragOverlay from './components/GlobalDragOverlay.vue'
import HazeToast from './components/HazeToast.vue'
import AchievementToast from './components/AchievementToast.vue'
import UpdateBanner from './components/UpdateBanner.vue'
import GlobalSearchPanel from './components/GlobalSearchPanel.vue'
import GlobalMusicDock from './components/GlobalMusicDock.vue'
import { useWebDAVSync } from './composables/useWebDAVSync.js'
import { useGlobalDropZone } from './composables/useGlobalDropZone.js'
import { useClipboardWatcher } from './composables/useClipboardWatcher.js'
import { useNotificationService } from './composables/useNotificationService.js'
import EntityPreviewDialog from './components/EntityPreviewDialog.vue'
import ws from './space/spaceInstance.js'
import { startEntityLinkBridge } from './space/core/entityRefs.js'
import { createContextMenus } from './lib/contextMenus.js'
import { loadDavConfig, pullBackup, mergeBackup, remoteIsNewer, mergeRemoteSpace } from './lib/webdav.js'
import { initGlobalTimers } from './lib/globalTimers.js'
import { autoSeedLocalDemo } from './lib/localDemo.js'

const store = useAppStore()
// v3.2.8 全局计时：倒计时/番茄钟跨页面持续，到点 Toast + 提示音（系统通知需授权）
initGlobalTimers({ onFire: (msg) => store.showToast(msg) })
// 画布连线 ↔ 功能关联（biLinks）双向桥接：全局只启动一次
startEntityLinkBridge(ws, store)
const dialog = useDialogStore()
const route = useRoute()
const router = useRouter()
const routerPush = router.push

// v2.1.0：全局生产力 composables 根级装配（红线 3：全局复用，页面内不重复造轮子）
useWebDAVSync()
const drop = useGlobalDropZone()
drop.activate()
const clip = useClipboardWatcher()
clip.activate()
clip.state.onAccept = (text) => {
  const r = store.addMemo({ title: '剪贴板速记', markdown: text || '' })
  if (r.ok) { store.showToast('已存入笔记'); router.push('/notes') }
}
const notif = useNotificationService()
notif.activate()
// 全局拖拽上传：图片直接入相册（页面组件亦可自行注册 onFiles 消费）
drop.onFiles((files) => {
  if (!files || !files.length) return
  let added = 0
  files.forEach((f) => {
    if (f.type && f.type.startsWith('image/')) {
      const r = new FileReader()
      r.onload = () => { store.addPhoto({ name: f.name || '拖入图片', dataUrl: r.result, category: '拖入' }); added++ }
      r.readAsDataURL(f)
    }
  })
  // 模块六：拖拽上传里程碑（触发 Web 专属成就）
  store.bumpMilestone('dragUpload')
  setTimeout(() => { if (added) store.showToast('已存入相册 ' + added + ' 张') }, 300)
})
// 双模式自适应：≥900px = 电脑网站（侧边栏），<900px = 手机 PWA（底部悬浮导航）
const isDesktop = useMediaQuery('(min-width: 900px)')
// 桌面壳（Electron）判定：preload 暴露 window.eoDesktop.isDesktop；网页版为 false
const isElectronShell = !!(window.eoDesktop && window.eoDesktop.isDesktop)
// 模块五：FAB 自适应 —— 宽屏（≥1024px）/ 横屏隐藏，移动端 / 竖屏窄屏显示（触控可达）
const isWide = useMediaQuery('(min-width: 1024px)')
const isPortrait = useMediaQuery('(orientation: portrait)')
// 规则：PC 宽屏隐藏；横屏隐藏；窄屏竖屏显示；画布页由画布自带「+」浮层，避免重复
const showFab = computed(() => !isWide.value && (isPortrait.value || !isDesktop.value) && route.name !== 'home')

// 壁纸层：wallAlpha 存的是「不透明度 alpha」(0=完全透明看不见, 1=完全实体)
// 滑块展示「透明度」(0%=实体, 100%=彻底透明)，因此这里用的是 1 - 透明度
const wallStyle = computed(() => {
  if (!store.data.wallpaper) return null
  const dark = document.documentElement.getAttribute('data-theme') === 'dark'
  const raw = Number(store.data.wallAlpha)
  const alpha = isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 1
  const op = alpha * (dark ? 0.4 : 1.0)
  const blur = Number(store.data.wallBlur) || 0
  const style = { backgroundImage: 'url(' + store.data.wallpaper + ')', opacity: op }
  if (blur > 0) {
    // 模糊会露出边缘空隙 → 轻微放大补偿
    style.filter = 'blur(' + blur + 'px)'
    style.transform = 'scale(' + (1 + blur / 160) + ')'
  }
  return style
})
// 壁纸遮罩（scrim）：压暗壁纸但不压暗卡片，保证文字对比度；
// 浓度随壁纸不透明度线性变化（壁纸越淡，遮罩越轻），标准档约 55%。
const hasWallpaper = computed(() => !!store.data.wallpaper)
const wallScrimStyle = computed(() => {
  if (!store.data.wallpaper) return null
  const raw = Number(store.data.wallAlpha)
  const alpha = isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 1
  return { opacity: Math.min(0.62, 0.56 * alpha) }
})
// 画布是否透出壁纸（v3.2.7 可由设置关闭；专用页面等其他区域仍用全局壁纸）
const wallpaperOnCanvas = computed(() => !!store.data.wallpaper && store.data.wallpaperOnCanvas !== false)
// 全局可读性开关：其他样式据此适度提高玻璃底不透明度
watchEffect(() => {
  try {
    document.documentElement.dataset.hasWallpaper = hasWallpaper.value ? '1' : '0'
    document.documentElement.dataset.wallpaperCanvas = wallpaperOnCanvas.value ? '1' : '0'
  } catch (e) {}
})

// 竖屏底部：4 个高频入口（组合页顶部自带切换）。导航移到左上角，搜索收进抽屉。
const sideDrawerOpen = ref(false)
const navItems = [
  { name: 'home', icon: 'layout', label: '画布', to: '/' },
  { name: 'work', icon: 'tasks', label: '任务·笔记', to: '/work' },
  { name: 'life', icon: 'backpack', label: '生活', to: '/life' },
  { name: 'ledger', icon: 'wallet', label: '记账', to: '/ledger' }
]
function onRail(n) { routerPush(n.to) }
// 竖屏左上角导航按钮：画布页由 SpaceWorkspace 顶栏内渲染，其余页面用全局浮动按钮
function openNavDrawer() { sideDrawerOpen.value = true }
// 电脑侧边栏导航（分组，覆盖全部页面）；白板已收拢至主页内部 Tab，不再单独入口
const sideGroups = [
  { label: '主功能', items: [
    { name: 'home', icon: 'home', label: '主页' },
    { name: 'tasks', icon: 'tasks', label: '任务' },
    { name: 'backpack', icon: 'backpack', label: '背包' },
    { name: 'notes', icon: 'note', label: '笔记' },
    { name: 'album', icon: 'album', label: '相册' },
    { name: 'map', icon: 'map-pin', label: '足迹' },
    { name: 'ledger', icon: 'wallet', label: '记账' }
  ] },
  { label: '扩展', items: [
    { name: 'achievements', icon: 'trophy', label: '成就殿堂' },
    { name: 'dashboard', icon: 'chart', label: '数据中心' },
    { name: 'ai', icon: 'sparkles', label: 'AI 中枢' },
    { name: 'plugins', icon: 'puzzle', label: '插件中心' },
    { name: 'steam', icon: 'cloud', label: 'Steam 游戏库' }
  ] },
  { label: '系统', items: [
    { name: 'trash', icon: 'trash', label: '回收站' },
    { name: 'settings', icon: 'settings', label: '设置' }
  ] }
]
// 内置插件入口跟随开关：Steam 插件关闭后侧边栏不再显示（与插件中心/画布卡片保持一致）
const visibleSideGroups = computed(() => sideGroups.map((g) => ({
  ...g,
  items: g.items.filter((n) => n.name !== 'steam' || builtinEnabled(store, 'steam'))
})))
function goSide(n) {
  sideDrawerOpen.value = false
  routerPush('/' + (n.name === 'home' ? '' : n.name))
}
const profile = computed(() => store.data.profile)
const displayName = computed(() => profile.value.name || '旅行者')
// 头像兜底链：avatarData 图片（损坏自动降级）→ 姓名首字 → user 图标 —— 任何情况都不留空白
const avatarBroken = ref(false)
watch(() => profile.value.avatarData, () => { avatarBroken.value = false })
const avatarSrc = computed(() => (profile.value.avatarData && !avatarBroken.value) ? profile.value.avatarData : '')
const avatarStyle = computed(() => avatarSrc.value
  ? { backgroundImage: 'url(' + avatarSrc.value + ')', backgroundSize: 'cover', backgroundPosition: 'center' }
  : {})
const title = computed(() => route.meta.title || '地球Online')
// 卡片圆角（设置页可调）→ 全局 CSS 变量
// 卡片质感（彩色釉面 / 磨砂高光）→ 根节点 data-card-texture，画布卡片样式据此切换
watchEffect(() => {
  const r = Number(store.data.cardRadius) || 18
  try { document.documentElement.style.setProperty('--eo-card-radius', r + 'px') } catch (e) {}
  try { document.documentElement.dataset.cardTexture = store.data.cardTexture === 'frost' ? 'frost' : 'glaze' } catch (e) {}
})
// 侧边栏折叠态（本地持久化）：桌面端常驻悬浮导航
const navCollapsed = ref(false)
function applyNavWidth() {
  try { document.documentElement.style.setProperty('--eo-sidebar-w', navCollapsed.value ? '72px' : '236px') } catch (e) {}
}
function toggleNav() {
  navCollapsed.value = !navCollapsed.value
  try { localStorage.setItem('eo_sidebar_collapsed', navCollapsed.value ? '1' : '0') } catch (e) {}
  applyNavWidth()
}

function installNow() {
  const p = store.installPrompt
  if (p && p.prompt) { p.prompt(); p.userChoice.then(() => { store.installPrompt = null }) }
}
function dismissInstall() { store.installPrompt = null }

// ---------- 全局搜索面板（独立组件 GlobalSearchPanel.vue 处理聚焦 + 结果跳转）----------
function openSearch() { store.toggleSearch(true) }
function closeSearch() { store.toggleSearch(false) }
function goResult(route) { routerPush(route); store.toggleSearch(false) }

// 系统深浅色偏好监听：默认跟随 auto 主题（此前未初始化，mounted 里访问会抛异常）
let mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
let spotlightHandler = null
let ctxHandler = null
// 主 Tab 路由（Esc 返回逻辑中的「非二级页」）
const MAIN_PATHS = ['/', '/tasks', '/backpack', '/notes', '/settings']
let escHandler = null

// 模块四：全局右键菜单 —— 监听 contextmenu，构建差异化菜单并交给 useContextMenu 渲染。
// 红线：enableCustomContextMenu 关闭时 openContextMenu 内部直接 return 不拦截 → 原生菜单放行。

// ---------- 页面级右键菜单（导航型：只列当前页面真正相关的入口） ----------
// PAGE_MENUS 已抽离到 lib/contextMenus.js（纯数据 + 纯函数，避免共享对象污染）
const _ctxGo = (icon, label, path) => ({ icon, label, action: () => routerPush(path) })
const _ctxQuickAdd = (icon, label) => ({ icon, label, action: () => store.runQuickAdd() })
const { PAGE_MENUS, ctxFallback } = createContextMenus({
  ctxGo: _ctxGo, ctxQuickAdd: _ctxQuickAdd, routerPush
})
function buildContextItems(el) {
  const build = PAGE_MENUS[route.name] || ctxFallback
  const items = build()
  // 若右键落在带 data-ctx 的元素上，追加其声明的自定义项（多区域差异化）
  if (el && el.dataset && el.dataset.ctx) {
    try {
      const extra = JSON.parse(el.dataset.ctx)
      if (Array.isArray(extra)) extra.forEach((it) => it && it.label && items.push(it))
    } catch { /* 忽略非法声明 */ }
  }
  // 主页/播放页已自带回程项，不再重复「回到主页」
  const noHome = route.name === 'home' || items.some((it) => it && (it.label === '回到主页' || it.label === '返回画布'))
  if (!noHome) items.push({ icon: 'home', label: '回到主页', action: () => routerPush('/') })
  return items
}
function onContextMenu(e) {
  const el = e.target && e.target.closest ? e.target.closest('[data-ctx], .glass, .page, body') : document.body
  const ok = openContextMenu(e, buildContextItems(el))
  if (!ok) { /* 开关关闭：不拦截，原生菜单出现 */ }
}
// 左边缘右滑呼出侧栏（竖屏专用，横滑 >60px 且纵向漂移 <60px）
let swipeX = 0, swipeY = 0, swipeArmed = false
function onSwipeStart(e) {
  const t = e.touches && e.touches[0]
  swipeArmed = !!(t && t.clientX <= 28 && !isDesktop.value && !sideDrawerOpen.value)
  if (swipeArmed) { swipeX = t.clientX; swipeY = t.clientY }
}
function onSwipeEnd(e) {
  if (!swipeArmed) return
  swipeArmed = false
  const t = e.changedTouches && e.changedTouches[0]
  if (t && t.clientX - swipeX > 60 && Math.abs(t.clientY - swipeY) < 60) sideDrawerOpen.value = true
}
onMounted(() => {
  // 本地开发（仅 localhost）：首次启动且模块为空时填充演示数据，便于查看非空状态
  autoSeedLocalDemo(store)
  // 桌面端：根节点标记（CSS 据此预留标题栏高度）+ overlay 按钮配色跟随亮/暗主题
  if (isElectronShell) {
    document.documentElement.classList.add('eo-desktop')
    const applyOverlay = () => {
      const dark = document.documentElement.getAttribute('data-theme') === 'dark'
      try { window.eoDesktop.setTitleBarOverlay(dark ? { color: '#1B1A18', symbolColor: '#E8E6E1' } : { color: '#FAF8F3', symbolColor: '#2C2C2C' }) } catch (e) { /* 网页版无此能力 */ }
    }
    applyOverlay()
    new MutationObserver(applyOverlay).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }
  window.addEventListener('touchstart', onSwipeStart, { passive: true })
  window.addEventListener('touchend', onSwipeEnd, { passive: true })
  // 画布页顶栏内的导航按钮通过事件唤起左抽屉
  window.addEventListener('eo-open-nav', openNavDrawer)
  // 无后端跨设备同步：启动时从 WebDAV 拉一次，仅当远端比本地新才落库（含画布快照）
  setTimeout(async () => {
    try {
      const cfg = loadDavConfig()
      if (!cfg.autoSync || !cfg.url || !navigator.onLine) return
      const r = await pullBackup(cfg)
      if (!r.ok) return
      const remote = r.payload
      if (!remoteIsNewer(remote.exportedAt, store.data.lastSyncAt)) return
      const { patch } = mergeBackup(store.data, remote.state)
      Object.assign(store.data, patch)
      if (remote.space) mergeRemoteSpace(remote.space, ws)
      store.data.lastSyncAt = remote.exportedAt || new Date().toISOString()
      store.persist()
    } catch (e) { /* 同步失败静默，不打断启动 */ }
  }, 1800)
  // 模块四：注册全局右键拦截（开关关闭时 openContextMenu 自动放行原生菜单）
  ctxHandler = onContextMenu
  document.addEventListener('contextmenu', ctxHandler)
  // 移除内联启动屏（消除首访白屏闪烁）
  const sp = document.getElementById('eo-splash')
  if (sp) { sp.style.transition = 'opacity .28s ease'; sp.style.opacity = '0'; setTimeout(() => sp.remove(), 300) }
  try { navCollapsed.value = localStorage.getItem('eo_sidebar_collapsed') === '1' } catch (e) {}
  applyNavWidth()
  // 设置页切换「导航默认收起」时同步
  window.addEventListener('eo-sidebar-set', (ev) => {
    navCollapsed.value = !!(ev && ev.detail)
    applyNavWidth()
  })
  // 云端自动同步（未登录时为空操作；断网静默跳过，本地照常用）
  initCloudAutoSync(store)
  store.applyTheme()

  mq && mq.addEventListener && mq.addEventListener('change', () => { if (store.theme === 'auto') store.applyTheme() })
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); store.installPrompt = e })
  // 光标聚光灯：把指针坐标注入最近的玻璃卡片（CSS radial-gradient 消费 --mx/--my）
  spotlightHandler = (e) => {
    const el = e.target && e.target.closest ? e.target.closest('.glass') : null
    if (!el) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--mx', (e.clientX - r.left) + 'px')
    el.style.setProperty('--my', (e.clientY - r.top) + 'px')
  }
  document.addEventListener('pointermove', spotlightHandler, { passive: true })
  // 全局 Esc：① 关全局确认弹窗 ② 广播 eo-esc（弹窗/搜索等组件自行消费） ③ 二级页返回上一页
  escHandler = (e) => {
    // Ctrl / Cmd + K：任意页面唤起全局搜索
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault()
      if (!store.searchOpen) openSearch()
      return
    }
    if (e.key !== 'Escape') return
    if (sideDrawerOpen.value) { sideDrawerOpen.value = false; return }
    if (dialog.open) { dialog.close(false); return }
    if (store.searchOpen) { store.toggleSearch(false); return }
    const ev = new CustomEvent('eo-esc')
    document.dispatchEvent(ev)
    if (ev.defaultPrevented) return // 有组件消费（如关闭弹窗/搜索）
    const p = route.path
    if (!MAIN_PATHS.includes(p)) {
      if (window.history.state && window.history.state.back != null) routerPush(window.history.state.back)
      else routerPush('/')
    }
  }
  document.addEventListener('keydown', escHandler)
})
onUnmounted(() => {
  mq && mq.removeEventListener && mq.removeEventListener('change', () => {})
  if (spotlightHandler) document.removeEventListener('pointermove', spotlightHandler)
  if (escHandler) document.removeEventListener('keydown', escHandler)
  if (ctxHandler) document.removeEventListener('contextmenu', ctxHandler)
  window.removeEventListener('eo-open-nav', openNavDrawer)
})
</script>

<template>
  <!-- 桌面端无边框标题栏：拖拽移动窗口；右上角窗口控制按钮由系统 overlay 绘制 -->
  <div v-if="isElectronShell" class="eo-titlebar">
    <span class="eo-titlebar__name">地球Online</span>
  </div>

  <div v-if="wallStyle" class="wallpaper" :style="wallStyle" aria-hidden="true"></div>
  <div v-if="wallScrimStyle" class="wallpaper-scrim" :style="wallScrimStyle" aria-hidden="true"></div>

  <!-- 电脑网站模式：左侧固定垂直导航栏（≥900px）——贴死最左侧、通高、无品牌块，主菜单顶格 -->
  <aside v-if="isDesktop && route.name !== 'music'" class="sidebar" :class="{ 'is-collapsed': navCollapsed }" aria-label="主导航">
    <div class="side-top">
      <button class="side-collapse" :title="navCollapsed ? '展开导航' : '收起导航'" :aria-label="navCollapsed ? '展开导航' : '收起导航'" @click="toggleNav">
        <Icon :name="navCollapsed ? 'chevron-right' : 'chevron-left'" :size="17" />
      </button>
    </div>
    <button class="side-search" title="全局搜索" @click="openSearch" aria-label="全局搜索">
      <Icon name="search" :size="18" />
      <span v-if="!navCollapsed">全局搜索</span>
      <kbd v-if="!navCollapsed">Esc</kbd>
    </button>
    <nav class="side-nav">
      <template v-for="g in visibleSideGroups" :key="g.label">
        <div v-if="!navCollapsed" class="side-section">{{ g.label }}</div>
        <div v-else class="side-divider"></div>
        <button v-for="n in g.items" :key="g.label + n.name" class="side-item"
          :class="{ active: route.name === n.name }" :title="n.label" @click="goSide(n)">
          <Icon :name="n.icon" :size="19" />
          <span v-if="!navCollapsed">{{ n.label }}</span>
        </button>
      </template>
    </nav>
    <div class="side-bottom">
      <div v-if="!navCollapsed" class="side-divider"></div>
      <button class="side-user" :title="'个人主页 · ' + displayName" @click="routerPush('/profile')" aria-label="进入个人主页">
        <span class="side-user__avatar" :style="avatarStyle">
          <img v-if="avatarSrc" :src="avatarSrc" alt="" @error="avatarBroken = true" style="width:100%;height:100%;object-fit:cover;display:block" />
          <span v-else-if="displayName" class="side-user__letter">{{ displayName[0] }}</span>
          <Icon v-else name="user" :size="20" />
        </span>
        <span v-if="!navCollapsed" class="side-user__meta">
          <span class="side-user__name">{{ displayName }}</span>
        </span>
        <Icon v-if="!navCollapsed" name="chevron-right" :size="15" class="side-user__go" />
      </button>
      <!-- v3.1.4 账号入口已移至：档案→个人主页、Steam 账号→Steam 游戏库（随插件开关） -->
    </div>
  </aside>

  <!-- 页面切换：CSS 过渡（入场 + 离场），不依赖 JS 动画库，永不出现「停在透明态」的空白页 -->
  <main id="eo-main" class="route-wrap" role="main" tabindex="-1">
    <router-view v-slot="{ Component, route }">
      <!-- 主页（无限画布）用 KeepAlive 缓存：切到别的页面再回来时，
           画布实例不销毁 —— 视口（缩放/平移）、选中态、滚动位置全部原样保留，
           用户「切出去时怎么样，回来就怎么样」。其余页面正常切换即销毁。
           ⚠️ 缓存页切回时【不重播入场动画】：页面从未真正离开（实例在内存中），
           若重播 .page-enter 的 translateY(8px) 位移过渡，用户会看到「画布抖一下、
           从左往右移」。故仅对真正切换的页面启用过渡。 -->
      <transition :name="route.name === 'home' ? 'page-none' : 'page'" mode="out-in">
        <keep-alive :include="['HomeView']">
          <component :is="Component" />
        </keep-alive>
      </transition>
    </router-view>
  </main>

  <!-- 全局新增 FAB：移动端 / 竖屏窄屏显示（触控可达）；PC 宽屏隐藏（已有快捷入口与右键菜单） -->
  <motion.button v-if="store.quickAdd && showFab" class="quick-fab" :while-hover="{ y: -1, scale: 1.02 }" :while-press="{ scale: 0.94 }" :transition="{ type: 'spring', stiffness: 420, damping: 24 }" @click="store.runQuickAdd()" aria-label="新增">
    <Icon name="plus" :size="26" />
  </motion.button>

  <!-- 断网全局提示横幅（对齐 Android NetworkMonitor 离线横幅） -->
  <transition name="netbar">
    <div v-if="!store.online" class="offline-bar glass">
      <Icon name="cloud" :size="18" />
      <span>当前处于离线状态，云端同步与 AI 对话暂不可用</span>
    </div>
  </transition>

  <!-- 全局搜索面板（独立组件：GlobalSearchPanel.vue）-->
  <GlobalSearchPanel @close="closeSearch" @go="goResult" />
  <!-- v3.2.0：全局正在播放悬浮入口（仅播放中且不在播放页时显示） -->
  <GlobalMusicDock />

  <!-- 竖屏唯一左抽屉：全部页面分组（替代原「九宫格更多」+「右滑抽屉」两套重复入口） -->
  <transition name="fade">
    <div v-if="!isDesktop && sideDrawerOpen" class="side-drawer-mask" @click.self="sideDrawerOpen = false">
      <aside class="side-drawer glass" @click.stop aria-label="全部页面">
        <div class="sd-head">
          <span class="sd-title">导航</span>
          <button class="ghost-btn" @click="sideDrawerOpen = false" aria-label="关闭"><Icon name="x" :size="18" /></button>
        </div>
        <div class="sd-scroll">
          <button class="sd-search" @click="sideDrawerOpen = false; openSearch()">
            <Icon name="search" :size="17" /><span>全局搜索</span>
          </button>
          <template v-for="g in visibleSideGroups" :key="g.label">
            <div class="sd-section">{{ g.label }}</div>
            <button v-for="n in g.items" :key="n.name" class="sd-item" :class="{ active: route.name === n.name }" @click="goSide(n)">
              <Icon :name="n.icon" :size="18" /><span>{{ n.label }}</span>
            </button>
          </template>
          <button v-if="store.installPrompt" class="sd-install" @click="installNow(); sideDrawerOpen = false">
            <Icon name="download" :size="16" /> 安装到桌面
          </button>
        </div>
        <button class="sd-user" @click="sideDrawerOpen = false; routerPush('/profile')">
          <span class="sd-user__avatar" :style="avatarStyle">
            <img v-if="avatarSrc" :src="avatarSrc" alt="" @error="avatarBroken = true" style="width:100%;height:100%;object-fit:cover;display:block" />
            <span v-else-if="displayName" class="sd-user__letter">{{ displayName[0] }}</span>
            <Icon v-else name="user" :size="18" />
          </span>
          <span class="sd-user__name">{{ displayName || '个人主页' }}</span>
          <Icon name="chevron-right" :size="15" />
        </button>
        <div class="sd-hint">从左边缘右滑可呼出</div>
      </aside>
    </div>
  </transition>

  <!-- 手机 PWA：底部悬浮胶囊 dock（常驻导航） -->
  <nav v-if="!isDesktop && route.name !== 'music'" class="bottomnav" aria-label="主导航">
    <motion.button v-for="n in navItems" :key="n.name" class="rail-btn"
      :class="{ active: route.name === n.name }"
      :while-press="{ scale: 0.88 }" :transition="{ type: 'spring', stiffness: 420, damping: 22 }"
      :aria-label="n.label" :title="n.label" @click="onRail(n)">
      <Icon :name="n.icon" :size="22" />
      <span class="rail-label">{{ n.label }}</span>
    </motion.button>
  </nav>

  <!-- 竖屏左上角导航入口（画布页由 SpaceWorkspace 顶栏内自带导航按钮，避免重叠） -->
  <button v-if="!isDesktop && route.name !== 'music' && route.name !== 'home'" class="nav-fab" aria-label="导航" title="导航" @click="openNavDrawer">
    <Icon name="waterfall" :size="20" />
  </button>

  <!-- 安装引导横幅 -->
  <div v-if="store.installPrompt" class="install-bar glass">
    <Icon name="download" :size="18" />
    <span>添加到主屏幕，获得原生般体验</span>
    <button class="btn" @click="installNow">安装</button>
    <button class="ghost-btn" @click="dismissInstall"><Icon name="x" :size="16" /></button>
  </div>

  <transition name="fade">
    <div v-if="store.toast" class="toast">{{ store.toast }}</div>
  </transition>

  <!-- 全局液态玻璃弹窗（替代原生 confirm/alert） -->
  <GlassDialog />
  <!-- v3.0.2：关联内容就地预览（不跳页） -->
  <EntityPreviewDialog />

  <!-- v2.1.0：全局生产力组件根级挂载 -->
  <GlobalContextMenu />
  <GlobalDragOverlay />
  <HazeToast />
  <!-- 成就解锁右下角气泡（6 秒 / 可点击关闭） -->
  <AchievementToast />
  <!-- 新版本提示（PWA 检测到更新后由用户主动刷新） -->
  <UpdateBanner />
</template>

<style scoped>
/* 桌面端无边框标题栏（元素在本组件模板内）：拖拽移动窗口；右上角窗口控制按钮由系统 overlay 绘制 */
.eo-titlebar {
  position: fixed; top: 0; left: 0; right: 0; height: 34px; z-index: 90;
  display: flex; align-items: center; padding: 0 14px;
  -webkit-app-region: drag; user-select: none; cursor: default;
}
.eo-titlebar__name { font-size: 12px; font-weight: 700; letter-spacing: 1px; color: var(--eo-ink-soft); opacity: .65; }
.ghost-btn { color: var(--eo-ink-soft); display: inline-flex; padding: 4px; opacity: .92; }
.ghost-btn:active { opacity: .6; }

.route-wrap { position: absolute; inset: 0; z-index: 1; }

/* ---- 全局新增 FAB（右下角，压在 AI 悬浮球之上） ---- */
.quick-fab {
  position: fixed; right: 18px; z-index: 60;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 158px);
  width: 56px; height: 56px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-primary);
  color: #fff; overflow: hidden;
  box-shadow: 0 0 0 1px rgba(255,255,255,.18) inset, 0 14px 30px -10px rgba(44, 44, 44, .18);
  transition: transform .2s cubic-bezier(.22, 1, .36, 1), box-shadow .2s ease;
}
.quick-fab::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(125deg, rgba(255,255,255,0.30) 0%, transparent 45%);
  opacity: .7; mix-blend-mode: screen;
}
.quick-fab:active { opacity: .82; }
.quick-fab svg { position: relative; z-index: 1; }

/* ---- 断网全局横幅 ---- */
.offline-bar {
  position: fixed; z-index: 62; left: 12px; right: 12px; top: 8px;
  display: flex; align-items: center; gap: 8px;
  padding: 10px 14px; border-radius: 16px;
  font-size: 13px; font-weight: 600; color: var(--eo-ink);
  background: rgba(250, 248, 243, .92);
  border: 1px solid var(--eo-glass-border);
  box-shadow: var(--eo-shadow-soft);
}
.netbar-enter-active, .netbar-leave-active { transition: opacity .22s ease, transform .22s ease; }
.netbar-enter-from, .netbar-leave-to { opacity: 0; transform: translateY(-8px); }

/* ---- 全局搜索面板样式已迁至 GlobalSearchPanel.vue（scoped）——
   原写在本文档 scoped 块中，子组件内部元素匹配不上父作用域导致样式失效 ---- */

/* 顶栏移除后：全局搜索入口下沉到侧边栏（保持原生 Haze 液态玻璃质感） */
.side-search {
  display: flex; align-items: center; gap: 9px; width: 100%;
  padding: 9px 12px; margin-bottom: 10px; border-radius: 16px;
  background: var(--eo-glass); border: 1px solid var(--eo-glass-border);
  box-shadow: inset 0 1px 0 var(--eo-glass-hi);
  color: var(--eo-ink-soft); font-size: 13px; font-weight: 600; text-align: left;
  transition: transform .2s cubic-bezier(.22,1,.36,1), background .2s ease;
}
.side-search:hover { transform: translateY(var(--eo-lift)); box-shadow: var(--eo-shadow-lift); opacity: 1; }
.is-collapsed .side-search { justify-content: center; padding: 9px 0; }
.side-search span { flex: 1; min-width: 0; }
.side-search kbd {
  flex: none; font-family: inherit; font-size: 10px; font-weight: 700;
  padding: 1px 6px; border-radius: 6px; opacity: .6;
  background: rgba(44, 44, 44, .08); border: 1px solid var(--eo-glass-border);
}
[data-theme='dark'] .side-search:hover { box-shadow: var(--eo-shadow-lift); }
[data-theme='dark'] .side-search kbd { background: rgba(255, 255, 255, .10); }

/* 侧栏自身材质由全局 main.css 的 .sidebar 提供（固定贴左 / 通高 / Haze 毛玻璃），
   这里只负责内部构件的排布与状态。 */
.side-top { display: flex; align-items: center; gap: 6px; padding: 2px 2px 8px; }
.side-bottom { flex: none; margin-top: 8px; display: flex; flex-direction: column; gap: 2px; }
/* 头像区与导航项同一套度量（padding / 圆角 / 高度），保证与底部「设置」等按钮完全对齐 */
.side-user {
  display: flex; align-items: center; gap: 11px; width: 100%;
  padding: 10px 12px; border-radius: 14px; text-align: left;
  background: rgba(44, 44, 44, 0.10);
  transition: background .2s ease, opacity .2s ease;
}
.side-user:hover { transform: translateY(var(--eo-lift)); box-shadow: var(--eo-shadow-lift); opacity: 1; }
.side-user__go { flex: none; color: var(--eo-ink-faint); }
.is-collapsed .side-user { padding: 10px 0; justify-content: center; }
.is-collapsed .side-user__avatar { width: 38px; height: 38px; border-radius: 12px; }
.side-user__letter { font-size: 16px; font-weight: 800; color: #fff; line-height: 1; }
.side-collapse {
  flex: none; width: 32px; height: 32px; border-radius: 11px;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-glass); border: 1px solid var(--eo-glass-border);
  color: var(--eo-ink-soft); cursor: pointer;
  box-shadow: inset 0 1px 0 var(--eo-glass-hi);
  transition: transform .24s cubic-bezier(.22,1,.36,1), background .18s ease, color .18s ease;
}
.side-collapse:hover { transform: translateY(var(--eo-lift)); box-shadow: var(--eo-shadow-lift); }
.is-collapsed .side-collapse { margin-left: auto; margin-right: auto; }
.side-divider { height: 1px; margin: 8px 6px; background: var(--eo-glass-border); opacity: .8; }
.side-user__avatar {
  width: 40px; height: 40px; border-radius: 13px; flex: none; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-primary); color: #fff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.35);
}
.side-user__meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.side-user__name { font-weight: 700; font-size: 14px; color: var(--eo-ink); }

/* ---- 竖屏唯一左抽屉（Obsidian 式：分组页面列表 + 底部个人） ---- */
.side-drawer-mask { position: fixed; inset: 0; z-index: 80; background: rgba(44,44,44,.24); display: flex; }
.side-drawer {
  width: min(84vw, 312px); height: 100%; display: flex; flex-direction: column;
  border-radius: 0 20px 20px 0; padding: 16px 12px calc(14px + env(safe-area-inset-bottom));
  overflow: hidden;
}
.sd-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 0 4px 10px; }
.sd-title { font-size: 15px; font-weight: 800; color: var(--eo-ink); letter-spacing: .02em; }
.sd-search {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 42px;
  margin: 0 0 6px; padding: 0 12px; border-radius: 12px;
  background: var(--eo-glass); border: 1px solid var(--eo-glass-border);
  color: var(--eo-ink-soft); font-size: 14px; font-weight: 600; text-align: left;
}
/* 左上角导航按钮（竖屏，非画布页） */
.nav-fab {
  position: fixed; left: 12px; top: calc(env(safe-area-inset-top, 0px) + 10px); z-index: 56;
  width: 40px; height: 40px; border-radius: 13px;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-chrome); backdrop-filter: blur(20px) saturate(150%);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  border: 1px solid var(--eo-glass-border);
  color: var(--eo-ink); box-shadow: 0 10px 24px -16px rgba(44, 44, 44, .38);
}
.nav-fab:active { transform: scale(.94); }
.sd-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.sd-section {
  padding: 12px 12px 6px; font-size: 11px; font-weight: 700;
  letter-spacing: .08em; color: var(--eo-ink-faint); text-transform: uppercase;
}
.sd-item {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px;
  padding: 0 12px; border-radius: 12px; font-size: 14px; color: var(--eo-ink);
  background: transparent; text-align: left;
}
.sd-item.active { background: var(--eo-chip); font-weight: 700; }
.sd-item:active { background: var(--eo-chip); }
.sd-install {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; margin: 12px 0 4px; padding: 11px 12px; border-radius: 14px;
  background: var(--eo-primary); color: #fff; font-size: 13px; font-weight: 700;
}
.sd-user {
  flex: none; display: flex; align-items: center; gap: 11px; width: 100%;
  margin-top: 8px; padding: 9px 10px; border-radius: 14px; text-align: left;
  background: rgba(44, 44, 44, .10); color: var(--eo-ink);
}
.sd-user__avatar {
  width: 36px; height: 36px; border-radius: 12px; flex: none; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: var(--eo-primary); color: #fff;
}
.sd-user__letter { font-size: 15px; font-weight: 800; line-height: 1; }
.sd-user__name { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sd-hint { flex: none; margin-top: 8px; font-size: 11px; color: var(--eo-ink-soft); text-align: center; }
/* 竖屏：新增 FAB 抬到底部图标栏之上，靠右，不再与 AI 球并排遮挡内容 */
@media (max-width: 899px) {
  .quick-fab { right: 16px !important; bottom: calc(env(safe-area-inset-bottom, 0px) + 76px) !important; }
}
</style>

<style>
/* ---- 桌面端（Electron）全局适配：窗口顶部预留系统标题栏高度 ----
   网页版 --eo-titlebar-h = 0px，一切如旧；桌面端 34px，贴顶元素统一下移 */
:root { --eo-titlebar-h: 0px; }
html.eo-desktop { --eo-titlebar-h: 34px; }
html.eo-desktop .sidebar { top: var(--eo-titlebar-h); }
html.eo-desktop .route-wrap { top: var(--eo-titlebar-h); }
html.eo-desktop .offline-bar { top: calc(8px + var(--eo-titlebar-h)); }
/* 画布与音乐页为 position:fixed 全屏壳，需单独叠加标题栏高度，否则顶栏与系统标题栏重叠 */
html.eo-desktop .home-shell { top: calc(env(safe-area-inset-top, 0px) + var(--eo-titlebar-h, 0px)); }
html.eo-desktop .music-page { top: calc(env(safe-area-inset-top, 0px) + var(--eo-titlebar-h, 0px)); }
</style>
