<script setup>
// ===== 无限画布可视化工作区（v2.1） =====
// 空间 (Space) → 画布 (Canvas) → 节点 / 绘画元素
// 这一层只做编排：数据引擎、画布舞台、面板与空间导航；不直接绘制任何像素。
import { reactive, computed, onMounted, onUnmounted, onActivated, onDeactivated, ref, watch, watchEffect, nextTick } from 'vue'
import Icon from '../components/Icon.vue'
import SpaceCanvas from './components/SpaceCanvas.vue'
import BookshelfFull from '../components/template/BookshelfFull.vue'
import MediaFull from '../components/template/MediaFull.vue'
import TravelFull from '../components/template/TravelFull.vue'
import MapWall from '../views/MapWall.vue'
import SpaceToolRail from './components/SpaceToolRail.vue'
import SpaceInspector from './components/SpaceInspector.vue'
import SpaceMinimap from './components/SpaceMinimap.vue'
import SpaceOpenFX from './components/SpaceOpenFX.vue'
import SpaceAiPanel from './components/SpaceAiPanel.vue'
import SpaceTabsPanel from './components/SpaceTabsPanel.vue'
import { activeSpaceId, activateTab, closeTab, initTabs, noteSpace, openTab, pruneTabs, tabState, TAB_LIMIT } from './tabsStore.js'
import ws, { hadSaved } from './spaceInstance.js'
import { ensureHomeSpace, layoutDashboard } from './core/homeSeed.js'
import { computeLayout, descendantsOf, edgeTypeForLayout, packCardsGrouped, CARD_LIKE_KINDS } from './core/layouts.js'
import { detectDeviceTier } from './core/perf.js'
import { useAppStore } from '../stores/app.js'
import { APP_INFO } from '../lib/model.js'
import { useDialogStore } from '../stores/dialog.js'
import { builtinEnabled } from '../services/builtinPlugins.js'
import { animateCamera, screenToWorld } from './core/camera.js'
import {
  pickDirectory, walkDirectoryHandle, collectFromDataTransfer, createMediaNodes,
  fillThumbnails, fillTextBodies, createPathMediaNodes, isDesktopShell, kindOfFile
} from './core/media.js'

// 属性面板（画布设置）默认收起：每次进入画布都从关闭状态开始，
// 只有用户主动点击右侧把手 / 更多菜单 / 脑图布局入口时才打开，不再恢复上次展开状态。
function setInspector(v) {
  ui.inspector = v
}
// 默认视图：首次进入 / 旧存档升级时补齐「主页」卡片空间，并把示例脑图迁到独立空间
const homeReady = ensureHomeSpace(ws)
if (homeReady.changed) ws.saveNow()
// 标签页：先按当前空间恢复上次打开的标签，再切到上次激活的标签空间
initTabs(new Set(Object.keys(ws.spaces)), ws.currentId)
const restoredTabSpace = activeSpaceId()
if (restoredTabSpace && ws.spaces[restoredTabSpace] && restoredTabSpace !== ws.currentId) ws.setSpace(restoredTabSpace)

const ui = reactive({
  tool: 'select',
  // 多选模式：null 关闭 / 'click' 自定义多选（连续点选，不连线）/ 'box' 框选
  multiMode: null,
  stroke: { color: '#2C2C2C', width: 3, opacity: 1, dash: 'solid', smooth: 0.6 },
  recognize: false,
  mergeMode: false,
  selection: [],
  hoverId: null,
  activeGroup: null,
  guides: [],
  connectTarget: null,
  clipboard: [],
  editing: false,
  flat: false,
  linkMode: false,
  lite: false,
  fps: 60,
  inspector: false,
  layoutMode: 'mindmap',
  layoutScope: 'all',
  tick: 0,
  mediaProgress: null,
  dragging: false,
  spaceDrawer: false,
  aiOpen: false,
  helpOpen: false,
  toast: '',
  toastKey: 0,
  perf: { tier: 'high', reason: '' }
})

const canvasRef = ref(null)
const inspectorRef = ref(null)
const aiPanelRef = ref(null)
const stageEl = ref(null)
// 顶栏「更多」浮层：省电模式 / 属性面板 / 快捷键
const moreOpen = ref(false)
const appStore = useAppStore()
const dialog = useDialogStore()

// ---------- 彩蛋：无量空处（进入画布 0.5% 概率 / ?egg=void 强制，只出现一次） ----------
const VOID_EGG_KEY = 'eo_egg_void'
const voidEggOpen = ref(false)
// 彩蛋两个定时器必须可清理：叠层 Teleport 到 body，KeepAlive 切页时不会随组件隐藏
let voidEggTimer = null
let voidEggCloseTimer = null
function clearVoidEggTimers() {
  clearTimeout(voidEggTimer); clearTimeout(voidEggCloseTimer)
  voidEggTimer = null; voidEggCloseTimer = null
}
// 纯本地静态「伪快讯」文案，不联网抓真实新闻；铺满便利贴、2.5 秒自动关闭
const VOID_EGG_CARDS = [
  { name: '科技', items: ['量子计算原型机通过新一轮基准测试', '开源模型发布轻量版推理框架', '卫星互联网完成第 12 批组网发射', '固态电池中试线良率创新高', '城市大脑接入首批低空航线', '脑机接口临床入组人数翻倍', '端侧芯片能效比再提升 38%', '数据中心余热回收项目投运', '开源社区合并年度最大补丁集', '柔性传感材料量产成本下降'] },
  { name: '财经', items: ['城市轨道交通日均客流创年内新高', '制造业采购经理指数回到扩张区间', '跨境结算试点覆盖新增六城', '新能源装机容量同比增 21%', '消费信心指数连续三月回升', '国债收益率曲线小幅陡峭化', '海运运价指数回落至常态区间', '小微企业信贷投放提速', '绿色债券发行规模创新高', '服务贸易逆差进一步收窄'] },
  { name: '文化', items: ['独立游戏展公布首批入围名单', '城市图书馆上线夜间自习预约', '非遗影像计划完成首季拍摄', '美术馆推出沉浸式常设展', '诗歌节增设青年翻译单元', '老唱片修复工程开放试听', '地方戏曲完成四部经典复排', '博物馆夜场观众量翻倍', '独立书店联盟发布年度书单', '公共艺术装置落成滨江步道'] },
  { name: '生活', items: ['早春候鸟提前两周抵达湿地', '社区共享菜园扩至 40 个点位', '城市骑行道新增三段连通线', '夜间门诊试点覆盖八家医院', '旧物循环市集单日成交破万', '社区食堂推出低盐套餐', '口袋公园完成第三批改造', '家校共育讲座报名满额', '无障碍导览覆盖全部枢纽', '周末露天影展排期公布'] },
  { name: '体育', items: ['马拉松报名人数创赛会纪录', '青少年联赛增设女子组别', '攀岩馆新增两条速度赛道', '城市羽毛球馆延长开放', '冬季训练营公布选拔名单', '龙舟邀请赛落幕', '校园足球联赛进入淘汰赛', '公开水域游泳赛完成测线', '电竞场馆通过星级评定', '全民健身步道贯通'] },
  { name: '教育', items: ['职业教育新增三个共建专业', '乡村学校科学实验室交付', 'open course 平台上线实验课', '阅读计划覆盖百所乡镇小学', '高校科研成果转化细则发布', '研学路线完成安全评估', '教师数字素养培训结业', '校园心理支持站扩点', '学科竞赛省赛名单公示', '终身学习学分银行试运行'] }
]
const VOID_EGG_FLAT = VOID_EGG_CARDS.flatMap((c) => c.items)
function voidNoteStyle(i) {
  const tones = ['#FFF3C4', '#FFE0C7', '#D9EEDC', '#DCE7F7', '#F3DDF0', '#EDE6D8']
  const rot = ((i * 37) % 7) - 3
  return { background: tones[i % tones.length], transform: 'rotate(' + rot + 'deg)' }
}
function maybeVoidEgg() {
  // 路由为 hash 模式：?egg=void 既可能出现在 hash 内（#/?egg=void），也可能在真实 search 上
  let forced = false
  try {
    const qs = (window.location.hash.split('?')[1] || window.location.search.slice(1))
    forced = new URLSearchParams(qs).get('egg') === 'void'
  } catch (e) { /* ignore */ }
  if (!forced) {
    try { if (localStorage.getItem(VOID_EGG_KEY)) return } catch (e) { /* 隐私模式忽略 */ }
    if (Math.random() >= 0.005) return
  }
  try { localStorage.setItem(VOID_EGG_KEY, '1') } catch (e) { /* ignore */ }
  // 延迟弹出，确保画布初始化与首帧渲染不被遮挡
  clearVoidEggTimers()
  voidEggTimer = setTimeout(() => {
    voidEggOpen.value = true
    // 2.5 秒后自动关闭，不依赖用户点击
    voidEggCloseTimer = setTimeout(() => { voidEggOpen.value = false; clearVoidEggTimers() }, 2500)
  }, 560)
}

// 内置插件（Steam）关闭时，画布上的对应卡片整卡隐藏：渲染 / 命中 / 框选 / 堆叠翻页全部跳过
const hiddenPanelKinds = computed(() => (builtinEnabled(appStore, 'steam') ? [] : ['steam']))
watchEffect(() => {
  const hidden = hiddenPanelKinds.value
  ws.hiddenPanelKinds = hidden
  ui.hiddenPanelKinds = hidden
  if (hidden.length && ui.selection.length) {
    ui.selection = ui.selection.filter((id) => {
      const n = ws.nodeById(id)
      return !(n && hidden.includes(n.panelKind))
    })
  }
  ui.tick++
  if (canvasRef.value) canvasRef.value.invalidate()
})
const fileInput = ref(null)
const folderInput = ref(null)
const lightbox = reactive({ open: false, node: null })
const fx = ref(null)
const spaceForm = reactive({ open: false, mode: 'create', parentId: 'root', id: '', name: '' })
const stageSize = reactive({ w: 1200, h: 700 })
let fxTimer = null
let dragCounter = 0
let toastTimer = null

// ---------- 设备能力 ----------
// 成就埋点：事件 reason 只做增量判断，种子/主页自动补齐的空间不计入
let spaceCount = Object.keys(ws.spaces).length
function onWorkspaceChange(reason) {
  ui.tick++
  if (reason === 'space:create') {
    const now = Object.keys(ws.spaces).length
    if (now > spaceCount) appStore.bumpMilestone('spaceCreate')
    spaceCount = now
  } else if (reason === 'space:delete') {
    spaceCount = Object.keys(ws.spaces).length
  } else if (reason === 'group:create') {
    appStore.bumpMilestone('groupCreate')
  } else if (reason === 'node:add') {
    // 画布节点累计计数 → 成就「开板 / 灵感墙」（种子与模板静默节点走 silent，不会触发）
    appStore.bumpMilestone('canvasNode')
  } else if (reason === 'node:move-space') {
    appStore.bumpMilestone('crossSpaceMove')
  }
}
onMounted(() => {
  const perf = detectDeviceTier()
  ui.perf = perf
  if (perf.tier === 'low') ui.lite = true
  const ro = new ResizeObserver(() => {
    if (!stageEl.value) return
    const r = stageEl.value.getBoundingClientRect()
    stageSize.w = Math.round(r.width)
    stageSize.h = Math.round(r.height)
  })
  ro.observe(stageEl.value)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('beforeunload', saveNow)
  window.addEventListener('eo:data-reset', onDataReset)
  raf = requestAnimationFrame(tickClock)
  unsubWs = ws.on((reason) => onWorkspaceChange(reason))
  // 首次进入 / 默认视图升级：等舞台量出尺寸后自动适应内容，避免卡片落到视口外
  if (!hadSaved || homeReady.changed) setTimeout(() => { canvasRef.value && canvasRef.value.fitView() }, 420)
  // 尺寸校准（一次性）：只收还在旧默认尺寸的卡片，用户手改过的尺寸不动
  if (typeof ws._calmDefaultSizes === 'function') { ws._calmDefaultSizes(); saveNow() }
  // QA / 调试钩子（只读暴露，不影响用户）
  window.__eoSpace = { ws, ui, enterSpace, applyLayout, openNewSpace, importFolder, fitView: () => canvasRef.value && canvasRef.value.fitView() }
  // 彩蛋判定放在画布初始化之后：不阻塞首帧，也不影响正常使用
  maybeVoidEgg()
  // 竖屏首次直接进入画布（上次保存的是画布视图）：稍后展示手势提示
  setTimeout(() => maybeShowGestureHint(), 700)
  // 竖屏初始即画布：自动按两列排布一次（先快照，切回横屏可还原）
  if (isNarrow.value && dedicatedMode.value === 'canvas' && browseMode.value !== 'tree') {
    const id = ws.currentId
    if (!portraitArranged.has(id)) {
      portraitArranged.add(id)
      snapshotPortrait(id)
      setTimeout(() => {
        const n = arrangeTwoColumns(id)
        if (n > 0) toast(`竖屏已按两列排布 ${n} 张卡片（Ctrl+Z 可撤销）`)
      }, 900)
    }
  }
})

// 清空全部数据（设置页）后：画布实例被 KeepAlive 缓存，不会卸载，必须就地重建为首次安装版式
let pendingResetFit = false
function onDataReset() {
  ws.history = []
  ws.future = []
  ws.seedDemo()
  ensureHomeSpace(ws)
  ws.saveNow()
  pruneTabSpaces()
  ui.selection = []
  ui.spaceDrawer = false
  ui.helpOpen = false
  ui.editing = false
  ui.hoverId = null
  ui.linkMode = false
  ui.tick++
  pendingResetFit = true
  nextTick(() => {
    const c = canvasRef.value
    if (!c) return
    c.resetForSpace()
    if (stageEl.value && stageEl.value.getBoundingClientRect().width > 0) {
      pendingResetFit = false
      c.fitView()
    }
  })
}
// 重置发生时若正在其他页面（主页被缓存、元素不可见），回到主页时再取景
onActivated(() => {
  if (!pendingResetFit) return
  pendingResetFit = false
  nextTick(() => {
    const c = canvasRef.value
    if (!c) return
    c.resetForSpace()
    c.fitView()
  })
})

let raf = 0
let ro2 = null
let unsubWs = null
// 切到别的页面时立刻收起彩蛋并清定时器（Teleport 叠层否则会盖在其他页面上）
onDeactivated(() => {
  clearVoidEggTimers(); voidEggOpen.value = false; tabsOpen.value = false
  gestureHint.value = false; clearTimeout(gestureHintTimer); clearImmersive()
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('beforeunload', saveNow)
  window.removeEventListener('eo:data-reset', onDataReset)
  cancelAnimationFrame(raf)
  clearTimeout(fxTimer)
  clearTimeout(toastTimer)
  clearTimeout(gestureHintTimer)
  clearVoidEggTimers()
  voidEggOpen.value = false
  clearImmersive()
  unsubWs && unsubWs()
  ro2 && ro2.disconnect()
  saveNow()
})

function tickClock() {
  raf = requestAnimationFrame(tickClock)
}
function saveNow() { ws.saveNow() }

// ---------- 提示 ----------
function toast(text) {
  ui.toast = text
  ui.toastKey++
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { ui.toast = '' }, 2600)
}

// ---------- 空间导航 ----------
const currentPath = computed(() => {
  ui.tick
  return ws.pathOf(ws.currentId)
})
const rootName = computed(() => ws.spaces.root ? ws.spaces.root.name : '地球Online')
// v3.1.2：模板空间用专用整页视图（bookshelf/media/travel），其余走画布
const dedicatedMode = computed(() => {
  ui.tick
  const sp = ws.spaces[ws.currentId]
  const m = sp && sp.viewMode
  return (m === 'bookshelf' || m === 'media' || m === 'travel' || m === 'mapwall') ? m : 'canvas'
})

// ---------- 竖屏：默认「无限画布」视图，可一键切到列表 ----------
const narrowMq = window.matchMedia('(max-width: 899px)')
const isNarrow = ref(narrowMq.matches)
function onNarrowChange(e) { isNarrow.value = e.matches }
onMounted(() => narrowMq.addEventListener('change', onNarrowChange))
onUnmounted(() => narrowMq.removeEventListener('change', onNarrowChange))
const BROWSE_KEY = 'eo_space_browse'
const browseMode = ref((() => {
  try { return localStorage.getItem(BROWSE_KEY) === 'tree' ? 'tree' : 'canvas' } catch (e) { return 'canvas' }
})())
const mobileTools = ref(false)
function setBrowse(mode, opts = {}) {
  const prev = browseMode.value
  browseMode.value = mode
  mobileTools.value = false
  try { localStorage.setItem(BROWSE_KEY, mode) } catch (e) {}
  ui.tick++
  // 竖屏从列表切到画布：自动适配整屏，避免沿用桌面视口导致卡片被裁切
  if (mode === 'canvas' && prev !== 'canvas') {
    if (isNarrow.value && opts.fit !== false) {
      nextTick(() => nextTick(() => { if (canvasRef.value) canvasRef.value.fitView() }))
    }
    nextTick(() => maybeShowGestureHint())
  }
}
// 仅在竖屏窄屏 + 普通画布空间下启用列表视图（模板整页空间保持原样）
const treeMode = computed(() => {
  ui.tick
  return isNarrow.value && dedicatedMode.value === 'canvas' && browseMode.value === 'tree'
})
const KIND_GROUP = {
  space: '子空间', note: '笔记', card: '卡片', panel: '卡片',
  image: '媒体', video: '媒体', audio: '媒体'
}
const TREE_GROUP_ORDER = ['子空间', '笔记', '卡片', '媒体', '其它']
const treeGroups = computed(() => {
  ui.tick
  const list = ws.nodes.filter((n) => n.spaceId === ws.currentId)
  const map = new Map(TREE_GROUP_ORDER.map((k) => [k, []]))
  list.forEach((n) => {
    const g = KIND_GROUP[n.kind] || '其它'
    if (map.has(g)) map.get(g).push(n)
  })
  return TREE_GROUP_ORDER
    .map((label) => ({ label, items: map.get(label) }))
    .filter((g) => g.items.length)
})
const treeTotal = computed(() => treeGroups.value.reduce((s, g) => s + g.items.length, 0))
function rowIcon(n) {
  if (n.kind === 'space') return 'folder'
  if (n.kind === 'image') return 'image'
  if (n.kind === 'video') return 'video'
  if (n.kind === 'audio') return 'music'
  if (n.kind === 'panel') return 'columns'
  if (n.kind === 'card') return 'frame'
  if (n.kind === 'note') return 'note'
  return 'file'
}
function nodeMeta(n) {
  if (n.kind === 'space') {
    const sp = ws.spaces[n.targetSpaceId]
    if (!sp) return '空空间'
    return (sp.childIds || []).length + ' 个子空间 · ' + ws.nodes.filter((x) => x.spaceId === sp.id).length + ' 张卡片'
  }
  const body = (n.cardData && (n.cardData.body || n.cardData.text)) || n.body || n.subtitle || ''
  return String(body).replace(/[#>*`\n\r]+/g, ' ').trim().slice(0, 64)
}
// 点击列表项：子空间直接进入；其它卡片切到画布并居中选中
function openTreeItem(n) {
  if (n.kind === 'space' && n.targetSpaceId) { enterSpace(n.targetSpaceId); return }
  setBrowse('canvas', { fit: false })
  nextTick(() => nextTick(() => {
    ui.selection = [n.id]
    ui.activeGroup = n.groupId || null
    ui.tick++
    if (canvasRef.value) canvasRef.value.focusOnNode(n.id)
  }))
}
// 列表视图返回上级空间
function treeGoUp() {
  const p = ws.pathOf(ws.currentId)
  if (p.length > 1) enterSpace(p[p.length - 2].id)
}
// 竖屏顶栏导航按钮：通知 App 打开全局左抽屉
function openAppNav() { window.dispatchEvent(new CustomEvent('eo-open-nav')) }

// ---------- 竖屏画布沉浸模式 / 新手手势提示 ----------
// 底栏「+」：复用 HomeView 注册的快捷新建（在视口中心落一张便利贴）
function quickAddCanvas() {
  if (typeof appStore.runQuickAdd === 'function') appStore.runQuickAdd()
  else newNote()
}
const IMMERSIVE_KEY = 'eo_space_immersive'
const immersive = ref(false)
try { immersive.value = localStorage.getItem(IMMERSIVE_KEY) === '1' } catch (e) { /* 隐私模式忽略 */ }
const gesturing = ref(false)
let gestureHideTimer = null
function toggleImmersive() {
  immersive.value = !immersive.value
  moreOpen.value = false
  try { localStorage.setItem(IMMERSIVE_KEY, immersive.value ? '1' : '0') } catch (e) { /* ignore */ }
  if (!immersive.value) clearImmersive()
}
// 竖屏「⋯」里的撤销 / 前进（桌面仍用顶栏按钮）
function undoFromMenu() {
  if (!ws.canUndo()) return
  ws.undo(); ui.selection = []; ui.tick++; moreOpen.value = false
  canvasRef.value && canvasRef.value.invalidate()
}
function redoFromMenu() {
  if (!ws.canRedo()) return
  ws.redo(); ui.selection = []; ui.tick++; moreOpen.value = false
  canvasRef.value && canvasRef.value.invalidate()
}
// 平移 / 绘制开始：顶栏、工具条、dock 淡出；松手 0.8s 后恢复
function onCanvasGesture(active) {
  if (!immersive.value) return
  clearTimeout(gestureHideTimer)
  if (active) {
    gesturing.value = true
    document.documentElement.classList.add('eo-immersive')
  } else {
    gestureHideTimer = setTimeout(() => {
      gesturing.value = false
      document.documentElement.classList.remove('eo-immersive')
    }, 800)
  }
}
function clearImmersive() {
  clearTimeout(gestureHideTimer)
  gesturing.value = false
  document.documentElement.classList.remove('eo-immersive')
}
// 新手手势提示：首次进入画布出现一次
const GESTURE_HINT_KEY = 'eo_space_gesture_hint'
const gestureHint = ref(false)
let gestureHintTimer = null
function maybeShowGestureHint() {
  if (!isNarrow.value || treeMode.value || dedicatedMode.value !== 'canvas') return
  let seen = false
  try { seen = !!localStorage.getItem(GESTURE_HINT_KEY) } catch (e) { /* ignore */ }
  if (seen) return
  try { localStorage.setItem(GESTURE_HINT_KEY, '1') } catch (e) { /* ignore */ }
  gestureHint.value = true
  clearTimeout(gestureHintTimer)
  gestureHintTimer = setTimeout(() => { gestureHint.value = false }, 8000)
}
function closeGestureHint() {
  gestureHint.value = false
  clearTimeout(gestureHintTimer)
}

// ---------- 竖屏标签页（一个标签 = 一个空间） ----------
const tabsOpen = ref(false)
const tabItems = computed(() => {
  ui.tick
  return tabState.tabs.map((t) => {
    const sp = ws.spaces[t.spaceId]
    return {
      id: t.id,
      spaceId: t.spaceId,
      name: sp ? sp.name : '已删除空间',
      children: sp ? (sp.childIds || []).length : 0,
      nodes: sp ? ws.nodes.filter((n) => n.spaceId === sp.id).length : 0,
      active: t.id === tabState.activeId
    }
  })
})
const tabSpaceOptions = computed(() => spaceTree.value.map((s) => ({ id: s.id, name: s.name, depth: s.depth })))
function openTabsPanel() {
  // 打开前剔除已删除空间的标签，避免面板里出现幽灵项
  pruneTabSpaces()
  if (!isNarrow.value) return
  tabsOpen.value = true
  ui.tick++
}
function pruneTabSpaces() {
  const ids = Object.keys(ws.spaces)
  pruneTabs(new Set(ids), ws.spaces.root ? 'root' : ids[0])
}
// 标签切换只换空间，不写历史、不播放大动画
function switchSpaceQuick(id) {
  if (!ws.spaces[id] || id === ws.currentId) return
  ws.setSpace(id)
  ui.selection = []
  ui.tick++
  nextTick(() => {
    const c = canvasRef.value
    if (c) { c.resetForSpace(); c.invalidate() }
  })
}
function onTabSwitch(tabId) {
  const spaceId = activateTab(tabId)
  tabsOpen.value = false
  if (spaceId) switchSpaceQuick(spaceId)
}
function onTabClose(tabId) {
  const spaceId = closeTab(tabId, 'root')
  ui.tick++
  if (spaceId) switchSpaceQuick(spaceId)
}
function onTabAdd(spaceId) {
  const r = openTab(spaceId)
  if (!r.ok) { toast('最多同时打开 ' + TAB_LIMIT + ' 个标签'); return }
  tabsOpen.value = false
  switchSpaceQuick(spaceId)
}
// 空间抽屉：在该空间打开新标签
function openInNewTab(id) {
  const r = openTab(id)
  if (!r.ok) { toast('最多同时打开 ' + TAB_LIMIT + ' 个标签'); return }
  ui.spaceDrawer = false
  if (id !== ws.currentId) switchSpaceQuick(id)
  toast(r.existed ? '已切到该空间所在的标签' : '已在新标签打开')
}

function enterSpace(id, opts = {}) {
  if (!ws.spaces[id] || id === ws.currentId) return
  const targetSpace = ws.spaces[id]
  // 标签页记账：该空间已开在别的标签则切过去，否则记在当前标签上
  noteSpace(id)
  const target = { ...targetSpace.camera }
  // 每个空间首次进入时自动铺一次卡片（根页保留手工设计布局）
  autoLayoutSpace(id)
  // 当前视口已实时写回当前空间对象，无需额外保存
  ui.spaceDrawer = false
  if (ui.lite) {
    ws.setSpace(id)
    Object.assign(ws.space.camera, target)
    ui.tick++
    ui.selection = []
    nextTick(() => {
      if (canvasRef.value) { canvasRef.value.resetForSpace(); canvasRef.value.invalidate() }
    })
    return
  }
  fx.value = {
    active: true,
    key: Date.now(),
    name: targetSpace.name,
    meta: (targetSpace.childIds || []).length + ' 个子空间 · 缩略图 ' + Math.round(target.s * 100) + '%',
    caption: '正在展开空间'
  }
  clearTimeout(fxTimer)
  // 前半段让文件夹动画盖住镜头切换，后半段画布从略缩状态推到已保存视口
  setTimeout(() => {
    ws.setSpace(id)
    const c = ws.space.camera
    c.x = target.x; c.y = target.y
    c.s = Math.max(0.2, target.s * 0.9)
    ui.tick++
    ui.selection = []
    nextTick(() => {
      if (canvasRef.value) {
        canvasRef.value.resetForSpace()
        animateCamera(c, target, 560, () => {
          ui.tick++
          canvasRef.value && canvasRef.value.invalidate()
        })
      }
    })
  }, 240)
  fxTimer = setTimeout(() => { fx.value = null }, 820)
}

function goUp() {
  if (ws.currentId === 'root') return
  const parent = ws.parentOf(ws.currentId)
  if (parent) enterSpace(parent.id)
}
function goRoot() {
  if (ws.currentId !== 'root') enterSpace('root')
}

// ---------- 空间树 ----------
const spaceTree = computed(() => {
  ui.tick
  const out = []
  const walk = (id, depth) => {
    const sp = ws.spaces[id]
    if (!sp) return
    out.push({ id, name: sp.name, depth, children: (sp.childIds || []).length, isCurrent: id === ws.currentId })
    ;(sp.childIds || []).forEach((cid) => walk(cid, depth + 1))
  }
  if (ws.spaces.root) walk('root', 0)
  return out
})

function openNewSpace(parentId = ws.currentId) {
  spaceForm.open = true
  spaceForm.mode = 'create'
  spaceForm.parentId = parentId
  spaceForm.id = ''
  spaceForm.name = ''
  ui.spaceDrawer = false
  nextTick(() => {
    const el = document.querySelector('.space-form input')
    if (el) el.focus()
  })
}
function openRenameSpace(id) {
  const sp = ws.spaces[id]
  if (!sp) return
  spaceForm.open = true
  spaceForm.mode = 'rename'
  spaceForm.id = id
  spaceForm.name = sp.name
  nextTick(() => {
    const el = document.querySelector('.space-form input')
    if (el) { el.focus(); el.select && el.select() }
  })
}
function submitSpaceForm() {
  const name = spaceForm.name.trim()
  if (!name) return
  if (spaceForm.mode === 'create') {
    const { space } = ws.createSpace(name, spaceForm.parentId)
    toast('已创建空间「' + name + '」')
    ui.tick++
    spaceForm.open = false
    enterSpace(space.id)
  } else {
    ws.renameSpace(spaceForm.id, name)
    ui.tick++
    spaceForm.open = false
    toast('空间已重命名')
  }
}
function removeSpace(id) {
  if (id === 'root') return
  const sp = ws.spaces[id]
  if (!sp) return
  if (!window.confirm('删除空间「' + sp.name + '」及其全部子空间与内容？')) return
  const parentId = sp.parentId
  ws.deleteSpace(id)
  // 被删空间（含子空间）的标签一并清掉
  pruneTabSpaces()
  ui.tick++
  if (parentId) enterSpace(parentId)
  toast('空间已删除')
}

// ---------- 布局 ----------
function applyLayout(mode = ui.layoutMode, scope = ui.layoutScope) {
  ui.tick
  const all = ws.nodes.filter((n) => n.spaceId === ws.currentId)
  const edges = ws.edges.filter((e) => e.spaceId === ws.currentId)
  const selectedNodes = scope === 'local'
    ? ui.selection.map((id) => ws.nodeById(id)).filter((n) => n && n.spaceId === ws.currentId)
    : []
  let roots = []
  if (scope === 'local') {
    if (!selectedNodes.length) { toast('请先选中一个脑图节点'); return }
    roots = selectedNodes
    if (!roots.some((r) => descendantsOf(r.id, all).size > 1)) {
      toast('所选节点没有下级结构：先选中父卡，或改用「全局」排布')
      return
    }
  } else {
    roots = all.filter((n) => (n.childrenIds || []).length > 0)
    if (!roots.length) {
      // 没有父子/连线结构：退回「按类型整齐排布」，保证「应用布局」始终有可见效果。
      const cards = all.filter((n) => CARD_LIKE_KINDS.includes(n.kind))
      if (cards.length < 2) { toast('当前空间卡片太少，无法排布'); return }
      ws.pushUndo()
      const minX = Math.min(...cards.map((n) => n.x))
      const minY = Math.min(...cards.map((n) => n.y))
      const moved = packCardsGrouped(cards, {
        mode,
        edges: edges,
        gapX: Math.max(24, Math.round(ws.settings.spacing.node * 0.8)),
        gapY: Math.max(24, Math.round(ws.settings.spacing.level * 0.45)),
        minX, minY
      })
      ws.rebuildIndex()
      ws.touch('layout:pack')
      ui.tick++
      canvasRef.value && canvasRef.value.invalidate()
      // 排布后可能超出视口，自动适应一次，避免用户以为卡片“消失”
      nextTick(() => { canvasRef.value && canvasRef.value.fitView() })
      toast(moved > 0 ? '已按卡片类型整齐排布' : '卡片已经整齐，无需调整')
      return
    }
  }
  // 过滤被包含在其它选中根下的节点，避免重复布局
  if (scope === 'local') {
    const covered = new Set()
    roots.forEach((r) => descendantsOf(r.id, all).forEach((id) => {
      if (id !== r.id) covered.add(id)
    }))
    roots = roots.filter((r) => !covered.has(r.id))
  }
  ws.pushUndo()
  let touched = new Set()
  roots.forEach((root) => {
    const subIds = descendantsOf(root.id, all)
    const subNodes = all.filter((n) => subIds.has(n.id))
    if (subNodes.length < 2 && scope === 'all') return
    const map = computeLayout({
      nodes: subNodes,
      edges,
      rootId: root.id,
      mode,
      nodeGap: ws.settings.spacing.node,
      levelGap: ws.settings.spacing.level
    })
    Object.keys(map).forEach((id) => {
      const n = ws.nodeById(id)
      if (!n) return
      n.x = map[id].x
      n.y = map[id].y
      touched.add(id)
    })
  })
  // 布局后按模式自动优化连线类型（折线/曲线/直线）
  const type = edgeTypeForLayout(mode)
  edges.forEach((e) => {
    if (touched.has(e.fromId) && touched.has(e.toId)) {
      e.type = type
      ;[e.fromId, e.toId].forEach((id) => {
        const n = ws.nodeById(id)
        if (n) n.edges = (n.edges || []).map((x) => (x.edgeId === e.id ? Object.assign({}, x, { type }) : x))
      })
    }
  })
  ws.settings.edgeStyle = type
  ws.rebuildIndex()
  ws.touch('layout:apply')
  ui.tick++
  canvasRef.value && canvasRef.value.invalidate()
  toast('已应用「' + modeLabel(mode) + '」' + (scope === 'local' ? ' · 局部' : ' · 全局'))
}
function modeLabel(mode) {
  return { mindmap: '思维导图', logic: '逻辑图', org: '组织架构', radial: '放射状', tree: '树状图' }[mode] || mode
}

// ---------- 卡片排布（各空间默认布局） ----------
// 3.0 一键整理：类型分列 + 连线聚类（packCardsGrouped），保留堆叠组与脑图拓扑
function packSpaceCards(spaceId, { silent = false, standaloneOnly = false } = {}) {
  let cards = ws.nodes.filter((n) => n.spaceId === spaceId && CARD_LIKE_KINDS.includes(n.kind))
  // 有父子结构的空间只整理独立卡片，脑图子树保持拓扑
  if (standaloneOnly) cards = cards.filter((n) => !n.parentId && !(n.childrenIds || []).length)
  if (cards.length < 2) return 0
  const ids = new Set(cards.map((c) => c.id))
  ws.pushUndo()
  const moved = packCardsGrouped(cards, { edges: ws.edges.filter((e) => ids.has(e.fromId) && ids.has(e.toId)) })
  if (!moved) {
    // 0 位移：撤销压栈回退，不 touch，避免"提示已整理但什么都没发生"
    ws.history.pop()
    return 0
  }
  ws.rebuildIndex()
  ws.touch('layout:cards')
  if (ws.spaces[spaceId]) ws.spaces[spaceId].cardsPackedV1 = true
  ui.tick++
  if (canvasRef.value) { canvasRef.value.invalidate(); canvasRef.value.fitView() }
  if (!silent) toast('已整理「' + (ws.spaces[spaceId] ? ws.spaces[spaceId].name : '当前空间') + '」' + moved + ' 组卡片（Ctrl+Z 可撤销）')
  return moved
}
function tidyCurrentSpace() {
  // v3.1.1：主页也可整理——主页用设计版式重排（layoutDashboard force），子空间用类型分列+连线聚类
  if (ws.currentId === 'root') {
    ws.pushUndo()
    const n = layoutDashboard(ws, { force: true })
    ws.rebuildIndex()
    ws.touch('home:tidy')
    ui.tick++
    if (canvasRef.value) { canvasRef.value.invalidate(); canvasRef.value.fitView() }
    toast(n ? '已整理主页仪表盘布局（Ctrl+Z 可撤销）' : '主页布局已是最新的设计版式')
    return
  }
  const hasTree = ws.nodes.some((n) => n.spaceId === ws.currentId && (n.childrenIds || []).length > 0)
  // 竖屏：两列瀑布流；桌面：类型分列+连线聚类
  if (isNarrow.value && !hasTree) {
    const n = arrangeTwoColumns(ws.currentId)
    if (n > 0) { toast(`已按两列排布 ${n} 张卡片（Ctrl+Z 可撤销）`); return }
  }
  const n = packSpaceCards(ws.currentId, { standaloneOnly: hasTree })
  if (!n) toast(hasTree ? '当前布局已整理（脑图子树保持拓扑）' : '当前布局已整理，无需调整')
}
// 竖屏：卡片按两列瀑布流排布（每列固定宽，卡片在列内居中，按高度贪心填最短列）
function arrangeTwoColumns(spaceId, opts = {}) {
  const raw = ws.nodes.filter((n) =>
    n.spaceId === spaceId && CARD_LIKE_KINDS.includes(n.kind) &&
    !n.parentId && !(n.childrenIds || []).length && !n.groupId)
  // 堆叠组作为整体参与排布（避免组内卡片留在原位重叠）
  const units = []
  const seen = new Set()
  raw.forEach((n) => {
    if (seen.has(n.id)) return
    if (n.stackId) {
      const members = raw.filter((m) => m.stackId === n.stackId)
      members.forEach((m) => seen.add(m.id))
      const ax = Math.min(...members.map((m) => m.x))
      const ay = Math.min(...members.map((m) => m.y))
      const w = Math.max(...members.map((m) => m.x + m.w)) - ax
      const h = Math.max(...members.map((m) => m.y + m.h)) - ay
      units.push({ items: members, ax, ay, w, h })
    } else {
      seen.add(n.id)
      units.push({ items: [n], ax: n.x, ay: n.y, w: n.w, h: n.h })
    }
  })
  const cards = units
  if (cards.length < 2) return 0
  if (isTwoColumnTidy(units)) return 0
  ws.pushUndo()
  const gap = 24
  const colW = 420
  const colX = [0, colW + gap]
  const colH = [0, 0]
  cards.sort((a, b) => (a.ay - b.ay) || (a.ax - b.ax))
  cards.forEach((u) => {
    const col = colH[0] <= colH[1] ? 0 : 1
    // 自动调整卡片大小：统一列宽、等比缩放（保留宽高比，避免内容溢出造成视觉重叠）
    const scale = Math.min(1.2, Math.max(0.5, colW / u.w))
    const targetW = colW
    const targetH = Math.round(Math.max(140, Math.min(600, u.h * scale)))
    const dx = colX[col] - u.ax
    const dy = colH[col] - u.ay
    u.items.forEach((m) => {
      m.w = Math.round(m.w * (targetW / u.w))
      m.h = Math.round(m.h * (targetH / u.h))
      m.x = Math.round(m.x + dx)
      m.y = Math.round(m.y + dy)
    })
    colH[col] += targetH + gap
  })
  ws.rebuildIndex()
  ws.touch('layout:portrait-2col')
  ui.tick++
  if (canvasRef.value) { canvasRef.value.invalidate(); if (opts.fit !== false) canvasRef.value.fitView('portrait') }
  return cards.length
}

/** 是否已是两列整齐排布（用于避免重复整理） */
function isTwoColumnTidy(units) {
  if (units.length < 2) return true
  const xs = units.map((u) => u.ax + u.w / 2)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  if (maxX - minX < 120) return false // 单列或散乱
  const mid = (minX + maxX) / 2
  const cols = [[], []]
  units.forEach((u) => cols[u.ax + u.w / 2 < mid ? 0 : 1].push(u))
  if (!cols[0].length || !cols[1].length) return false
  for (const col of cols) {
    const sorted = col.sort((a, b) => a.ay - b.ay)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].ay < sorted[i - 1].ay + sorted[i - 1].h) return false
    }
  }
  return true
}

// 竖屏两列整理前快照当前空间卡片坐标；切回横屏自动还原
const portraitArranged = new Set()
const portraitSnapshot = new Map()
function snapshotPortrait(spaceId) {
  const cards = ws.nodes.filter((n) =>
    n.spaceId === spaceId && CARD_LIKE_KINDS.includes(n.kind) &&
    !n.parentId && !(n.childrenIds || []).length && !n.groupId)
  if (cards.length < 2) return
  portraitSnapshot.set(spaceId, cards.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })))
}
function restorePortrait(spaceId, opts = {}) {
  const snap = portraitSnapshot.get(spaceId)
  if (!snap) return false
  const map = new Map(snap.map((s) => [s.id, s]))
  ws.nodes.forEach((n) => {
    const s = map.get(n.id)
    if (s) { n.x = s.x; n.y = s.y; n.w = s.w; n.h = s.h }
  })
  portraitSnapshot.delete(spaceId)
  ws.rebuildIndex()
  ws.touch('layout:portrait-restore')
  ui.tick++
  if (canvasRef.value) { canvasRef.value.invalidate(); if (opts.fit !== false) canvasRef.value.fitView('landscape') }
  return true
}

// v3.1.1：适应竖屏 = 快照 + 两列排布 + 竖屏安全区适应；适应横屏 = 还原横屏布局 + 横屏适应
function fitPortrait() {
  if (!canvasRef.value) return
  const id = ws.currentId
  if (!portraitSnapshot.has(id)) snapshotPortrait(id)
  portraitArranged.add(id)
  const n = arrangeTwoColumns(id, { fit: false })
  canvasRef.value.fitView('portrait')
  toast(n > 0 ? `已按竖屏两列排布并适应 ${n} 张卡片（Ctrl+Z 可撤销）` : '已适应竖屏内容')
}
function fitLandscape() {
  if (!canvasRef.value) return
  const id = ws.currentId
  const restored = restorePortrait(id, { fit: false })
  if (restored) portraitArranged.delete(id)
  canvasRef.value.fitView('landscape')
  toast(restored ? '已还原横屏布局并适应内容' : '已适应横屏内容')
}

// 每个空间本次会话只在进入竖屏时自动整理一次
watch(isNarrow, (v) => {
  if (v) return // 进入竖屏：由下方 currentId watch / 初始逻辑负责
  // 切回横屏：还原进入竖屏前的卡片坐标
  const id = ws.currentId
  if (dedicatedMode.value === 'canvas' && !treeMode.value) restorePortrait(id)
})
// 竖屏下切换空间：目标空间也自动两列排布一次（先快照再整理）
watch(() => ws.currentId, (id) => {
  if (!isNarrow.value || treeMode.value || dedicatedMode.value !== 'canvas') return
  if (portraitArranged.has(id)) return
  portraitArranged.add(id)
  snapshotPortrait(id)
  nextTick(() => {
    const n = arrangeTwoColumns(id)
    if (n > 0) toast(`已按两列排布 ${n} 张卡片（Ctrl+Z 可撤销）`)
  })
})
// 跨空间一键整理：主页保持精心设计的仪表盘版式，不参与重排
function tidyAllSpaces() {
  const ids = Object.keys(ws.spaces).filter((id) => id !== 'root')
  const plan = []
  ids.forEach((id) => {
    const cards = ws.nodes.filter((n) => n.spaceId === id && CARD_LIKE_KINDS.includes(n.kind) && !n.parentId && !(n.childrenIds || []).length)
    if (cards.length >= 2) plan.push({ id, cards })
  })
  if (!plan.length) { toast('没有需要整理的空间（主页版式会保留）'); return }
  ws.pushUndo()
  const edgeIds = new Set()
  plan.forEach((p) => p.cards.forEach((c) => edgeIds.add(c.id)))
  let total = 0
  plan.forEach((p) => {
    total += packCardsGrouped(p.cards, { edges: ws.edges.filter((e) => edgeIds.has(e.fromId) && edgeIds.has(e.toId)) })
  })
  if (!total) { ws.history.pop(); toast('所有空间布局已是最新，无需调整'); return }
  ws.rebuildIndex()
  ws.touch('layout:cards')
  ui.tick++
  if (canvasRef.value) { canvasRef.value.invalidate(); canvasRef.value.fitView() }
  toast('已整理 ' + plan.length + ' 个空间共 ' + total + ' 组卡片（Ctrl+Z 可撤销）')
}
// 「默认布局」按钮：把主页恢复成首次安装的仪表盘版式（可撤销）
async function restoreDefaultLayout() {
  if (ws.currentId !== 'root') { toast('请先回到主页，再恢复默认布局'); return }
  const ok = await dialog.confirm({
    title: '恢复默认布局',
    message: '将按首次安装版式重排主页的 12 张卡片与空间入口，可用 Ctrl+Z 撤销。',
    confirmText: '恢复布局',
    cancelText: '取消'
  })
  if (!ok) return
  ws.pushUndo()
  const n = layoutDashboard(ws, { force: true })
  ws.rebuildIndex()
  ws.touch('home:layout-default')
  ui.selection = []
  ui.tick++
  if (canvasRef.value) {
    canvasRef.value.invalidate()
    canvasRef.value.fitView()
  }
  toast(n ? '已恢复主页默认布局' : '主页没有可重排的卡片')
}
function autoLayoutSpace() {
  // v3.1.1：取消首次进入静默整理。模板空间自带坐标，手动空间保留用户摆放；
  // 「整理」按钮因此有真实工作可做，用户能看见布局变化。
}

// ---------- 编辑节点 ----------
const DATA_CARD_KINDS = ['panel', 'card', 'memo']
function isDataCard(id) {
  const n = ws.nodeById(id)
  return !!n && DATA_CARD_KINDS.includes(n.kind)
}
function editNode(id) { canvasRef.value && (canvasRef.value.openEditor(id)) }
function clearSelectionUI() {
  ui.selection = []
  ui.tick++
  if (canvasRef.value) canvasRef.value.invalidate()
}
function deleteSelected() {
  const nodeIds = ui.selection.filter((id) => ws.nodeById(id))
  const drawIds = ui.selection.filter((id) => ws.drawingById(id))
  if (nodeIds.length) ws.deleteNodes(nodeIds)
  if (drawIds.length) ws.deleteDrawings(drawIds)
  ui.selection = []
  ui.tick++
  toast('已删除所选内容')
}
function duplicateSelected() {
  const ids = ui.selection.filter((id) => ws.nodeById(id))
  if (!ids.length) { toast('请选择节点'); return }
  const copies = ws.duplicateNodes(ids)
  ui.selection = copies.map((n) => n.id)
  ui.tick++
  toast('已复制 ' + copies.length + ' 个节点')
}
function groupSelected() {
  const ids = ui.selection.filter((id) => ws.nodeById(id))
  if (ids.length < 2) { toast('至少选择两个节点才能组合'); return }
  // 已在组里的卡片不能再次组合（会造成跨组脏数据 / 旧组空壳）
  const grouped = ids.filter((id) => {
    const n = ws.nodeById(id)
    return n && n.groupId && ws.groups[n.groupId]
  })
  if (grouped.length) { toast('所选卡片已在组中，请先右键「移出组」'); return }
  const g = ws.group(ids)
  if (g) { ui.activeGroup = g.id; ui.tick++; toast('已组合') }
}
function newNote() {
  const cam = ws.space.camera
  const p = { x: cam.x + (Math.random() - 0.5) * 60, y: cam.y + (Math.random() - 0.5) * 60 }
  ws.pushUndo()
  const n = ws.addNode({ x: p.x, y: p.y, w: 250, h: 150, title: '新节点', body: '' })
  ui.selection = [n.id]
  ui.tick++
  canvasRef.value && canvasRef.value.invalidate()
  nextTick(() => editNode(n.id))
}

// ---------- 键盘 ----------
const BRUSH_KEYS = { 1: 'ballpoint', 2: 'fountain', 3: 'pencil', 4: 'highlighter', 5: 'laser' }
const SHAPE_KEYS = { 6: 'line', 7: 'rect', 8: 'circle', 9: 'scalpel', 0: 'eraser' }
function isTypingTarget(e) {
  const t = e.target
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}
function onKeyDown(e) {
  if (ui.editing || isTypingTarget(e)) {
    if (e.key === 'Escape' && !ui.editing) { /* 输入态不处理 */ }
    return
  }
  const meta = e.metaKey || e.ctrlKey
  if (meta && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault()
    const ok = e.shiftKey ? ws.redo() : ws.undo()
    ui.selection = []
    ui.tick++
    canvasRef.value && canvasRef.value.invalidate()
    toast(ok ? (e.shiftKey ? '已前进' : '已撤销') : '没有可撤销的操作')
    return
  }
  if (meta && (e.key === 'c' || e.key === 'C')) {
    const ids = ui.selection.filter((id) => ws.nodeById(id))
    if (ids.length) {
      e.preventDefault()
      ui.clipboard = ids.slice()
      toast('已复制 ' + ids.length + ' 个节点')
    }
    return
  }
  if (meta && (e.key === 'v' || e.key === 'V')) {
    if (!ui.clipboard.length) { toast('剪贴板为空'); return }
    e.preventDefault()
    const copies = ws.duplicateNodes(ui.clipboard, { x: 32, y: 32 })
    if (!copies.length) return
    ws.rebuildIndex()
    ui.selection = copies.map((n) => n.id)
    ui.tick++
    ws.touch('paste')
    ws.saveDebounced()
    canvasRef.value && canvasRef.value.invalidate()
    toast('已粘贴 ' + copies.length + ' 个节点')
    return
  }
  if (meta) return

  const k = e.key
  if (e.key === 'Backspace') {
    e.preventDefault()
    goUp()
    return
  }
  if (e.key === 'Escape') {
    if (ui.helpOpen) { ui.helpOpen = false; return }
    if (lightbox.open) { lightbox.open = false; return }
    if (ui.linkMode) { ui.linkMode = false; ui.tick++; return }
    if (ui.selection.length) { ui.selection = []; ui.activeGroup = null; ui.tick++; return }
    if (ws.currentId !== 'root') { goRoot(); return }
    return
  }
  if (e.key === 'l' || e.key === 'L') {
    ui.linkMode = !ui.linkMode
    ui.tick++
    toast(ui.linkMode ? '连线模式：依次点击两张卡片' : '已退出连线模式')
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    const id = ui.selection.length === 1 ? ui.selection[0] : null
    if (!id) { newNote(); return }
    if (!ws.nodeById(id)) return
    if (isDataCard(id)) { toast('数据卡片内部不可创建子节点'); return }
    const child = ws.addChildNode(id)
    if (child) {
      ui.selection = [child.id]
      ui.tick++
      nextTick(() => editNode(child.id))
    }
    return
  }
  if (e.key === 'Enter') {
    const id = ui.selection.length === 1 ? ui.selection[0] : null
    if (!id || !ws.nodeById(id)) return
    e.preventDefault()
    if (isDataCard(id)) { toast('数据卡片内部不可创建同级节点'); return }
    const sib = ws.addSiblingNode(id)
    if (sib) {
      ui.selection = [sib.id]
      ui.tick++
      nextTick(() => editNode(sib.id))
    }
    return
  }
  if (e.key === 'Delete') {
    if (ui.selection.length) { e.preventDefault(); deleteSelected() }
    return
  }
  if (k === 'v' || k === 'V') { ui.tool = 'select'; return }
  if (k === 'u' || k === 'U') { ui.recognize = !ui.recognize; toast(ui.recognize ? '抬笔成型：开' : '抬笔成型：关'); return }
  if (k === 'm' || k === 'M') { ui.mergeMode = !ui.mergeMode; toast(ui.mergeMode ? '绘画合并：开' : '绘画合并：关'); return }
  if (k === 'g' || k === 'G') { groupSelected(); return }
  if (k === ' ') return
  if (/^[1-9]$/.test(k)) { ui.tool = BRUSH_KEYS[k]; return }
  if (k === '0') { ui.tool = 'eraser'; return }
}

// ---------- 媒体导入 ----------
// 桌面壳（Electron）内可直接填绝对路径（D:\音乐）；纯 Web 端不显示该入口
const isDesktop = isDesktopShell()
const pathDlg = reactive({ open: false, path: '', busy: false, err: '' })
function openPathImport() {
  moreOpen.value = false
  pathDlg.err = ''
  pathDlg.open = true
}
async function runPathImport() {
  const p = pathDlg.path.trim()
  if (!p) { pathDlg.err = '请输入文件夹绝对路径，例如 D:\\音乐'; return }
  pathDlg.busy = true
  pathDlg.err = ''
  try {
    const created = await createPathMediaNodes(ws, p)
    if (!created.length) { pathDlg.err = '该目录里没有可导入的文件'; return }
    pathDlg.open = false
    await finishImport(created, '「' + p + '」')
  } catch (e) {
    pathDlg.err = e.message || '导入失败'
  } finally {
    pathDlg.busy = false
  }
}
function setProgress(label, done, total) {
  ui.mediaProgress = { label, done, total }
}
// ---- 图片导入：原图进相册（落库由 IndexedDB 承载），画布生成同款单图照片卡 ----
// 卡片只存 photoId 引用，不把 base64 塞进画布节点（画布存档在 localStorage）
function readFileAsDataUrl(file) {
  return new Promise((resolve) => {
    const rd = new FileReader()
    rd.onload = () => resolve(String(rd.result || ''))
    rd.onerror = () => resolve('')
    rd.readAsDataURL(file)
  })
}
async function importImagesAsPhotoCards(metas, startX, startY, cols) {
  const created = []
  for (let i = 0; i < metas.length; i++) {
    const meta = metas[i]
    const dataUrl = await readFileAsDataUrl(meta.file)
    if (!dataUrl) continue
    const name = meta.file.name.replace(/\.[^.]+$/, '') || '照片'
    const r = appStore.addPhoto({ name, dataUrl, category: '', tags: '' })
    if (!r || !r.ok) continue
    const w = 260, h = 216, gapX = 26, gapY = 26
    const node = ws.addNode({
      spaceId: ws.currentId,
      kind: 'card',
      cardKind: 'image',
      title: name,
      x: startX + (i % cols) * (w + gapX),
      y: startY + Math.floor(i / cols) * (h + gapY),
      w, h,
      color: '#A8BBCB',
      silent: true,
      cardData: { photoId: r.photo.id, fit: 'cover' }
    })
    if (node) created.push({ node, kind: 'photo' })
  }
  return created
}
// 图片走相册照片卡；视频 / 音频 / 文本仍走原来的媒体卡；图片网格下方接续排布
// anchor 为拖入落点的世界坐标（否则以视口中心为起点）
async function importMediaIntoCanvas(metas, limit, anchor) {
  const imgs = metas.filter((m) => m.kind === 'image')
  const rest = metas.filter((m) => m.kind !== 'image')
  const usedImgs = limit ? imgs.slice(0, limit) : imgs
  if (limit && imgs.length > limit) toast('照片较多，仅导入前 ' + limit + ' 张')
  const cam = ws.space.camera || { x: 0, y: 0 }
  const cols = Math.max(1, Math.min(4, usedImgs.length))
  const baseX = anchor ? anchor.x : cam.x
  const baseY = anchor ? anchor.y : cam.y
  const startX = baseX - (cols * 260 + (cols - 1) * 26) / 2
  const startY = baseY - 108
  const imgCards = await importImagesAsPhotoCards(usedImgs, startX, startY, cols)
  const rows = Math.ceil(usedImgs.length / cols)
  const opts = imgCards.length ? { x: startX, y: startY + rows * 242 + 20 } : {}
  return imgCards.concat(createMediaNodes(ws, rest, opts))
}
async function finishImport(created, sourceLabel) {
  if (!created.length) {
    toast('没有找到支持的图片 / 视频 / 音乐 / 文本')
    ui.mediaProgress = null
    return
  }
  // 文本卡先回填正文，图片 / 视频再生成缩略图（音频已直接进歌单卡）
  const texts = created.filter((x) => x.kind === 'text')
  if (texts.length) {
    setProgress('读取文本', 0, texts.length)
    await fillTextBodies(ws, created)
  }
  setProgress('生成缩略图', 0, created.length)
  await fillThumbnails(ws, created, (done, total) => setProgress('生成缩略图', done, total))
  ui.mediaProgress = null
  ws.rebuildIndex()
  ws.touch('media:imported')
  ui.tick++
  canvasRef.value && canvasRef.value.invalidate()
  const songs = created.filter((x) => x.kind === 'audio').reduce((s, x) => s + (x.count || 0), 0)
  const parts = []
  const imgs = created.filter((x) => x.kind === 'image' || x.kind === 'video' || x.kind === 'photo').length
  if (imgs) parts.push(imgs + ' 个媒体')
  if (songs) parts.push(songs + ' 首歌单')
  if (texts.length) parts.push(texts.length + ' 个文本')
  toast(sourceLabel + '：导入 ' + (parts.join(' · ') || created.length + ' 项'))
  // 内容较多时轻推镜头，让用户看到
  if (created.length > 4) setTimeout(() => canvasRef.value && canvasRef.value.fitView(), 300)
}
async function importFolder() {
  try {
    if (window.showDirectoryPicker) {
      const handle = await pickDirectory()
      if (!handle) return
      setProgress('扫描文件夹', 0, 0)
      const metas = await walkDirectoryHandle(handle, 1, '')
      if (!metas.length) { toast('文件夹内没有找到图片 / 视频 / 音乐 / 文本'); ui.mediaProgress = null; return }
      setProgress('创建媒体节点', 0, metas.length)
      const created = await importMediaIntoCanvas(metas, 24)
      ui.tick++
      await finishImport(created, '「' + handle.name + '」')
    } else if (folderInput.value) {
      folderInput.value.click()
    }
  } catch (e) {
    console.error(e)
    ui.mediaProgress = null
    toast('导入失败：' + (e.message || '未知错误'))
  }
}
async function onFolderFiles(e) {
  const files = Array.from(e.target.files || [])
  const metas = []
  files.forEach((f) => {
    const kind = kindOfFile(f)
    if (!kind) return
    const rel = f.webkitRelativePath || f.name
    const depth = Math.max(1, rel.split('/').length - 1)
    if (depth > 5) return
    metas.push({ file: f, kind, path: rel, depth })
  })
  e.target.value = ''
  const created = await importMediaIntoCanvas(metas, 24)
  ui.tick++
  finishImport(created, '所选文件夹')
}
function importFiles() { fileInput.value && fileInput.value.click() }
async function onFiles(e) {
  const metas = []
  Array.from(e.target.files || []).forEach((f) => {
    const kind = kindOfFile(f)
    if (kind) metas.push({ file: f, kind, path: f.name, depth: 1 })
  })
  e.target.value = ''
  if (!metas.length) { toast('请选择图片 / 视频 / 音乐 / 文本文件'); return }
  const created = await importMediaIntoCanvas(metas)
  ui.tick++
  finishImport(created, '文件')
}
function onDrop(e) {
  // 画布自己消费拖入内容（图片→相册+照片卡）；@drop.prevent 让全局拖拽上传跳过同一批文件
  dragCounter = 0
  ui.dragging = false
  const dt = e.dataTransfer
  if (!dt) return
  setProgress('扫描拖入内容', 0, 0)
  // 照片卡落在用户实际拖入的位置，而不是固定盖在视口中心的仪表盘上
  let anchor = null
  const stageDom = stageEl.value && stageEl.value.querySelector('.space-stage')
  if (stageDom && (e.clientX || e.clientY)) {
    const r = stageDom.getBoundingClientRect()
    anchor = screenToWorld(ws.space.camera, e.clientX - r.left, e.clientY - r.top, r.width, r.height)
  }
  collectFromDataTransfer(dt).then(async (metas) => {
    if (!metas.length) { toast('未识别到图片 / 视频 / 音乐 / 文本'); ui.mediaProgress = null; return }
    const created = await importMediaIntoCanvas(metas, undefined, anchor)
    ui.tick++
    finishImport(created, '拖入内容')
  }).catch((err) => {
    console.error(err)
    ui.mediaProgress = null
    toast('导入失败')
  })
}
function onDragEnter() { dragCounter++; ui.dragging = true }
function onDragLeave() { dragCounter = Math.max(0, dragCounter - 1); if (!dragCounter) ui.dragging = false }

async function onBackgroundFile(file) {
  try {
    const dataUrl = await compressImageFile(file, 1600, 0.72)
    ws.settings.background.pattern = 'image'
    ws.settings.background.image = dataUrl
    ws.settings.background.opacity = 0.18
    ws.touch('bg:image')
    toast('背景图片已应用')
  } catch (e) { toast('图片处理失败') }
}
function compressImageFile(file, max, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const ratio = img.width / img.height || 1
      const w = Math.min(max, img.width)
      const h = Math.round(w / ratio)
      const cv = document.createElement('canvas')
      cv.width = w; cv.height = h
      cv.getContext('2d').drawImage(img, 0, 0, w, h)
      URL.revokeObjectURL(url)
      resolve(cv.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load')) }
    img.src = url
  })
}

// ---------- 媒体预览 ----------
function openMedia(node) {
  lightbox.node = node
  lightbox.open = true
}
const lightboxSrc = computed(() => {
  const n = lightbox.node
  if (!n) return ''
  return n._objectUrl || (n.media && (n.media.src || n.media.thumb)) || ''
})

// ---------- 其它 ----------
function stressTest() {
  ws.stressTest(1000)
  ui.tick++
  canvasRef.value && canvasRef.value.fitView()
  toast('已生成 1000 个节点，验证视口裁剪')
}
function pickTool(t) { ui.tool = t }

// ---------- AI 助手（P3） ----------
function toggleAiPanel() {
  ui.aiOpen = !ui.aiOpen
  ui.tick++
}
// 右键菜单 / 工具栏直达总结：打开面板并跑一次总结（id 为空时用当前选中）
function aiSummarize(id) {
  ui.aiOpen = true
  ui.tick++
  nextTick(() => { aiPanelRef.value && aiPanelRef.value.summarizeSelection(id ? [id] : null) })
}
// 工具条「脑图布局」：打开属性面板并直接定位到布局区块（而不是停在「画布设置」首页）
function openLayoutPanel() {
  // v3.1.5：再次点击同一入口＝关闭属性面板（toggle）
  if (ui.inspector) { setInspector(false); return }
  setInspector(true)
  ui.layoutMode = ui.layoutMode || 'mindmap'
  nextTick(() => { if (inspectorRef.value) inspectorRef.value.openSection('layout') })
}
function openHelp() { moreOpen.value = false; ui.helpOpen = true }

const shortHelp = [
  ['V', '选择工具'], ['L', '连线模式'], ['空格 + 拖拽', '抓手漫游'], ['滚轮', '空白处缩放 / 堆叠卡片翻页'],
  ['单击', '选中卡片'], ['长按拖拽', '移动卡片'], ['长按空白拖拽', '平移画布'], ['双击卡片', '放大查看 / 编辑'],
  ['Tab', '创建子节点'], ['Enter', '创建同级节点'], ['双击节点', 'Markdown 编辑'],
  ['Delete', '删除节点（含子树）'], ['G', '组合选中节点'], ['Backspace', '返回上一级空间'],
  ['Esc', '返回根空间 / 清除选择'], ['1-5', '笔刷工具'], ['6-0', '直线/矩形/圆/柳叶刀/橡皮'],
  ['U', '抬笔成型开关'], ['M', '绘画合并模式'], ['Ctrl + Z', '撤销'], ['Ctrl + Shift + Z', '前进'],
  ['Ctrl / Cmd + K', '全局搜索'], ['竖屏单指拖拽', '平移画布'], ['竖屏双指捏合', '缩放视图'], ['竖屏长按空白', '新建便签 / 粘贴 / 整理']
]
</script>

<template>
  <div ref="stageEl" class="space-app" :class="{ 'is-lite': ui.lite, 'insp-open': ui.inspector, 'is-gesturing': gesturing, 'is-dedicated': dedicatedMode !== 'canvas' }"
    @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave.prevent="onDragLeave" @drop.prevent="onDrop">

    <!-- 画布舞台：普通空间；竖屏默认走「列表视图」，可一键切回画布 -->
    <div v-if="dedicatedMode === 'canvas'" class="canvas-region">
      <SpaceCanvas v-if="!treeMode" ref="canvasRef" :ws="ws" :ui="ui" :lite="ui.lite"
        @space-enter="enterSpace" @open-media="openMedia" @toast="toast" @space-new="openNewSpace()"
        @ai-summary="aiSummarize" @import-files="importFiles" @import-folder="importFolder"
        @tidy-current="tidyCurrentSpace" @tidy-all="tidyAllSpaces"
        @open-ai="toggleAiPanel" @gesture="onCanvasGesture" />
      <div v-else class="space-tree">
        <div class="st-head">
          <button v-if="ws.currentId !== 'root'" class="st-back" @click="treeGoUp">
            <Icon name="chevron-left" :size="15" /><span>返回上级</span>
          </button>
          <div class="st-head__title">{{ ws.spaces[ws.currentId] ? ws.spaces[ws.currentId].name : '主页' }}</div>
          <div class="st-head__sub">{{ treeTotal }} 张卡片</div>
        </div>
        <div v-if="!treeGroups.length" class="st-empty">
          <Icon name="layers" :size="26" />
          <p>这个空间还是空的</p>
          <button class="btn" @click="setBrowse('canvas')">去画布新建</button>
        </div>
        <section v-for="g in treeGroups" :key="g.label" class="st-group">
          <div class="st-group__head">
            <span>{{ g.label }}</span><em>{{ g.items.length }}</em>
          </div>
          <button v-for="n in g.items" :key="n.id" class="st-row" @click="openTreeItem(n)">
            <span class="st-row__ico"><Icon :name="rowIcon(n)" :size="17" /></span>
            <span class="st-row__main">
              <span class="st-row__title">{{ n.title || '未命名' }}</span>
              <span class="st-row__meta" v-if="nodeMeta(n)">{{ nodeMeta(n) }}</span>
            </span>
            <Icon name="chevron-right" :size="14" class="st-row__go" />
          </button>
        </section>
      </div>
    </div>
    <div v-else class="dedicated-region">
      <BookshelfFull v-if="dedicatedMode === 'bookshelf'" />
      <MediaFull v-else-if="dedicatedMode === 'media'" />
      <TravelFull v-else-if="dedicatedMode === 'travel'" />
      <MapWall v-else-if="dedicatedMode === 'mapwall'" embedded />
    </div>

    <!-- AI 助手：右侧可折叠浮层 -->
    <SpaceAiPanel ref="aiPanelRef" :open="ui.aiOpen" :ws="ws" :ui="ui"
      @toast="toast" @close="ui.aiOpen = false; ui.tick++" />

    <!-- 顶栏 / 面包屑：所有空间（含模板整页）统一显示，用面包屑在顶部返回 -->
    <header class="topbar">
      <!-- 竖屏：左上角导航入口（打开全局左抽屉） -->
      <button v-if="isNarrow" class="top-btn nav-top" title="导航" aria-label="导航" @click="openAppNav">
        <Icon name="waterfall" :size="18" />
      </button>
      <div class="brand">
        <span class="brand-mark">EO</span>
        <div class="brand-text">
          <span class="brand-name">地球Online</span>
          <span class="brand-ver">v{{ APP_INFO.version }} · Canvas</span>
        </div>
      </div>
      <nav class="crumbs" aria-label="空间路径">
        <button class="crumb home" :class="{ on: ws.currentId === 'root' }" @click="goRoot" title="返回根空间 (Esc)">
          <Icon name="home" :size="14" /><span>{{ rootName }}</span>
        </button>
        <template v-for="(sp, i) in currentPath" :key="sp.id">
          <span v-if="sp.id !== 'root'" class="crumb-sep"><Icon name="chevron-right" :size="12" /></span>
          <button v-if="sp.id !== 'root'" class="crumb" :class="{ on: sp.id === ws.currentId, mid: i === currentPath.length - 1 }"
            @click="enterSpace(sp.id)">{{ sp.name }}</button>
        </template>
      </nav>

      <!-- 工具条：原左侧竖栏，合并到顶栏中段（列表视图下无需绘制工具；窄屏收进「工具」浮层） -->
      <SpaceToolRail v-if="dedicatedMode === 'canvas' && !treeMode && !isNarrow" :ui="ui" :current-id="ws.currentId" @tool="pickTool" @new-note="newNote" @open-layout="openLayoutPanel"
        @tidy="tidyCurrentSpace" @media="importFolder" @ai="toggleAiPanel" />

      <div class="top-actions">
        <!-- 竖屏画布：标签页入口 -->
        <button v-if="isNarrow && dedicatedMode === 'canvas'" class="top-btn tab-btn" title="标签页" aria-label="标签页" @click="openTabsPanel">
          <Icon name="layers" :size="16" />
        </button>
        <!-- 竖屏：列表 / 画布 视图切换 -->
        <button v-if="isNarrow && dedicatedMode === 'canvas'" class="top-btn wide tree-toggle" :title="treeMode ? '切换到无限画布' : '切换到列表视图'" @click="setBrowse(treeMode ? 'canvas' : 'tree')">
          <Icon :name="treeMode ? 'layout' : 'list'" :size="15" /><span>{{ treeMode ? '画布' : '列表' }}</span>
        </button>
        <!-- 桌面端：撤销重做 / 新建空间 / 空间管理 / 默认布局（竖屏全部收进「⋯」） -->
        <div v-if="!isNarrow" class="action-group">
          <button class="top-btn" :title="ws.canUndo() ? '撤销：' + (ws.undoLabel || '操作') + ' (Ctrl+Z)' : '没有可撤销的操作'" :disabled="!ws.canUndo()" @click="ws.undo(); ui.selection=[]; ui.tick++; canvasRef && canvasRef.invalidate()">
            <Icon name="undo" :size="16" />
          </button>
          <button class="top-btn" :title="ws.canRedo() ? '前进：' + (ws.redoLabel || '操作') + ' (Ctrl+Shift+Z)' : '没有可前进的操作'" :disabled="!ws.canRedo()" @click="ws.redo(); ui.selection=[]; ui.tick++; canvasRef && canvasRef.invalidate()">
            <Icon name="redo" :size="16" />
          </button>
        </div>
        <button v-if="!isNarrow" class="top-btn wide primary" title="新建空间" @click="openNewSpace()">
          <Icon name="plus" :size="15" /><span>新建空间</span>
        </button>
        <button v-if="!isNarrow" class="top-btn wide" title="空间管理" @click="ui.spaceDrawer = true; ui.tick++">
          <Icon name="layers" :size="15" /><span>空间</span>
        </button>
        <button v-if="!isNarrow" class="top-btn wide" title="恢复主页默认布局" @click="restoreDefaultLayout">
          <Icon name="home" :size="15" /><span>默认布局</span>
        </button>
        <!-- 「⋯」：桌面收纳低频开关；竖屏承载撤销/空间/布局/沉浸等全部次要操作 -->
        <div class="more-anchor">
          <button class="top-btn icon-only" :class="{ on: moreOpen }" title="更多" @click="moreOpen = !moreOpen">
            <Icon name="more" :size="16" />
          </button>
          <div v-if="moreOpen" class="more-pop">
            <template v-if="isNarrow">
              <button class="more-item" :disabled="!ws.canUndo()" @click="undoFromMenu">
                <Icon name="undo" :size="15" /><span>撤销</span><em v-if="ws.undoLabel">{{ ws.undoLabel }}</em>
              </button>
              <button class="more-item" :disabled="!ws.canRedo()" @click="redoFromMenu">
                <Icon name="redo" :size="15" /><span>前进</span><em v-if="ws.redoLabel">{{ ws.redoLabel }}</em>
              </button>
              <div class="more-divider"></div>
              <button class="more-item" @click="openNewSpace(); moreOpen = false">
                <Icon name="plus" :size="15" /><span>新建空间</span>
              </button>
              <button class="more-item" @click="ui.spaceDrawer = true; ui.tick++; moreOpen = false">
                <Icon name="layers" :size="15" /><span>空间管理</span>
              </button>
              <button class="more-item" @click="restoreDefaultLayout(); moreOpen = false">
                <Icon name="home" :size="15" /><span>默认布局</span>
              </button>
              <div class="more-divider"></div>
              <button class="more-item" :class="{ on: immersive }" @click="toggleImmersive">
                <Icon name="frame" :size="15" /><span>沉浸模式</span><em>{{ immersive ? '已开' : '已关' }}</em>
              </button>
              <div class="more-divider"></div>
            </template>
            <button class="more-item" :class="{ on: ui.flat }" @click="ui.flat = !ui.flat; moreOpen = false">
              <Icon name="waterfall" :size="15" /><span>省电模式</span><em>{{ ui.flat ? '已开' : '已关' }}</em>
            </button>
            <button class="more-item" :class="{ on: ui.inspector }" @click="setInspector(!ui.inspector); moreOpen = false">
              <Icon name="columns" :size="15" /><span>属性面板</span><em>{{ ui.inspector ? '已开' : '已关' }}</em>
            </button>
            <button v-if="isDesktop" class="more-item" @click="openPathImport">
              <Icon name="folder" :size="15" /><span>从本地路径导入</span>
            </button>
            <div class="more-divider"></div>
            <button class="more-item" @click="openHelp">
              <Icon name="info" :size="15" /><span>快捷键与手势</span>
            </button>
          </div>
        </div>
        <div v-if="moreOpen" class="more-scrim" @pointerdown="moreOpen = false"></div>
      </div>
    </header>

    <!-- 竖屏画布工具浮层（替代顶栏中的横向工具条，避免溢出） -->
    <div v-if="isNarrow && !treeMode && mobileTools && dedicatedMode === 'canvas'" class="mobile-tools">
      <SpaceToolRail floating :ui="ui" :current-id="ws.currentId" @tool="pickTool" @new-note="newNote" @open-layout="openLayoutPanel"
        @tidy="tidyCurrentSpace" @media="importFolder" @ai="toggleAiPanel" />
    </div>

    <!-- 属性面板：可收起为右侧窄条，开合状态会记住（列表视图下隐藏） -->
    <SpaceInspector v-if="ui.inspector && dedicatedMode === 'canvas' && !treeMode" ref="inspectorRef" :ws="ws" :ui="ui" @edit="editNode" @layout="applyLayout"
      @delete-selected="deleteSelected" @group="groupSelected" @duplicate="duplicateSelected"
      @fit-portrait="fitPortrait" @fit-landscape="fitLandscape" @reset="canvasRef && canvasRef.resetView()"
      @import-folder="importFolder" @import-files="importFiles" @import-files-bg="onBackgroundFile"
      @new-space="openNewSpace()" @enter-space="enterSpace" @stress="stressTest" @toast="toast" />
    <button v-if="!ui.inspector && dedicatedMode === 'canvas' && !treeMode" class="insp-rail" title="展开属性面板" @click="setInspector(true)">
      <Icon name="columns" :size="15" /><span>属性面板</span>
    </button>

    <!-- 桌面：左下缩放条 -->
    <div v-if="!isNarrow && dedicatedMode === 'canvas' && !treeMode" class="zoom-pill">
      <button class="zoom-btn" title="缩小" @click="canvasRef && canvasRef.zoomBy(1 / 1.2)"><Icon name="minus" :size="14" /></button>
      <button class="zoom-value" title="重置为 100%" @click="canvasRef && canvasRef.resetView()">{{ Math.round(ws.space.camera.s * 100) }}%</button>
      <button class="zoom-btn" title="放大" @click="canvasRef && canvasRef.zoomBy(1.2)"><Icon name="plus" :size="14" /></button>
      <span class="zoom-sep"></span>
      <button class="zoom-btn wide" title="适应竖屏（两列排布并完整显示）" aria-label="适应竖屏" @click="fitPortrait"><Icon name="portrait" :size="14" /></button>
      <button class="zoom-btn wide" title="适应横屏（还原横屏布局并完整显示）" aria-label="适应横屏" @click="fitLandscape"><Icon name="landscape" :size="14" /></button>
    </div>

    <!-- 竖屏：右侧统一浮层（工具条 + 缩放 + 新增合并为一列，统一贴右贴底，避免各机型重叠） -->
    <div v-if="isNarrow && dedicatedMode === 'canvas' && !treeMode" class="canvas-right-stack">
      <!-- 工具条：选中 / 画笔 / 更多 -->
      <div class="mobile-dock-tools" role="toolbar" aria-label="画布工具">
        <button class="mdt-btn" :class="{ on: ui.tool === 'select' }" title="选择" @click="pickTool('select')">
          <Icon name="select" :size="20" /><span>选中</span>
        </button>
        <button class="mdt-btn" :class="{ on: ui.tool === 'ballpoint' }" title="画笔" @click="pickTool('ballpoint')">
          <Icon name="pen" :size="20" /><span>画笔</span>
        </button>
        <button class="mdt-btn" :class="{ on: mobileTools }" title="更多工具" @click="mobileTools = !mobileTools">
          <Icon name="more" :size="20" /><span>更多</span>
        </button>
      </div>
      <!-- 缩放 + 新增 -->
      <div class="canvas-fab-stack">
        <div class="zoom-pill">
          <button class="zoom-btn" title="缩小" @click="canvasRef && canvasRef.zoomBy(1 / 1.2)"><Icon name="minus" :size="14" /></button>
          <button class="zoom-value" title="重置为 100%" @click="canvasRef && canvasRef.resetView()">{{ Math.round(ws.space.camera.s * 100) }}%</button>
          <button class="zoom-btn" title="放大" @click="canvasRef && canvasRef.zoomBy(1.2)"><Icon name="plus" :size="14" /></button>
          <span class="zoom-sep"></span>
          <button class="zoom-btn wide" title="适应竖屏（两列排布并完整显示）" aria-label="适应竖屏" @click="fitPortrait"><Icon name="portrait" :size="14" /></button>
          <button class="zoom-btn wide" title="适应横屏（还原横屏布局并完整显示）" aria-label="适应横屏" @click="fitLandscape"><Icon name="landscape" :size="14" /></button>
        </div>
        <button class="canvas-fab-add" title="新建" aria-label="新建" @click="quickAddCanvas">
          <Icon name="plus" :size="24" />
        </button>
      </div>
    </div>

    <!-- 新手手势提示：首次进入画布出现一次 -->
    <div v-if="gestureHint && isNarrow && dedicatedMode === 'canvas' && !treeMode" class="gesture-hint"
      @pointerdown.stop @click="closeGestureHint">
      <div class="gh-title">画布手势</div>
      <div class="gh-row"><b>单指拖拽</b><span>平移画布</span></div>
      <div class="gh-row"><b>双指捏合</b><span>缩放视图</span></div>
      <div class="gh-row"><b>长按空白</b><span>新建便签 / 粘贴 / 整理</span></div>
      <div class="gh-foot">点按任意处关闭</div>
    </div>

    <!-- 多选操作条：框选 / 多选后随手可用，不必先去开属性面板 -->
    <div v-if="dedicatedMode === 'canvas' && !treeMode && ui.selection.length > 1" class="selbar">
      <span class="selbar-n"><b>{{ ui.selection.length }}</b> 项已选</span>
      <span class="selbar-sep"></span>
      <button class="selbar-btn" @click="groupSelected">组合<em>G</em></button>
      <button class="selbar-btn" @click="duplicateSelected">复制</button>
      <button class="selbar-btn" @click="tidyCurrentSpace">对齐</button>
      <button class="selbar-btn danger" @click="deleteSelected">删除</button>
      <button class="selbar-x" title="取消选择 (Esc)" @click="clearSelectionUI"><Icon name="close" :size="12" /></button>
    </div>

    <div v-if="dedicatedMode === 'canvas' && !treeMode" class="stage-meta">
      <span>{{ ws.stats().nodes }} 节点</span><i></i>
      <span>{{ ws.stats().drawings }} 笔画</span><i></i>
      <span>{{ currentPath.length }} 层空间</span>
      <template v-if="ui.lite"><i></i><span class="perf-chip">性能模式</span></template>
    </div>

    <!-- 迷你地图 -->
    <div class="minimap-slot" v-if="dedicatedMode === 'canvas' && !treeMode && ws.settings.minimap && ui.selection.length < 2">
      <SpaceMinimap :ws="ws" :ui="ui" :stage-w="stageSize.w" :stage-h="stageSize.h"
        @navigate="canvasRef && canvasRef.invalidate()" />
    </div>

    <!-- 空间切换动画 -->
    <SpaceOpenFX :fx="fx" :lite="ui.lite" />

    <!-- 竖屏标签页：底部卡片式切换面板（入口在 App 底部 dock） -->
    <SpaceTabsPanel :open="tabsOpen" :tabs="tabItems" :spaces="tabSpaceOptions"
      @close="tabsOpen = false" @switch="onTabSwitch" @close-tab="onTabClose" @add="onTabAdd" />

    <!-- 空间抽屉 -->
    <div v-if="ui.spaceDrawer" class="drawer-wrap" @click.self="ui.spaceDrawer = false">
      <aside class="drawer">
        <div class="drawer-head">
          <div>
            <div class="drawer-kicker">SPACES</div>
            <div class="drawer-title">空间层级</div>
          </div>
          <button class="drawer-close" @click="ui.spaceDrawer = false"><Icon name="close" :size="16" /></button>
        </div>
        <div class="drawer-scroll">
          <div v-for="sp in spaceTree" :key="sp.id" class="space-row" :class="{ current: sp.isCurrent }"
            :style="{ paddingLeft: 10 + sp.depth * 16 + 'px' }">
            <button class="space-main" @click="enterSpace(sp.id)">
              <Icon :name="sp.depth === 0 ? 'globe' : 'folder'" :size="15" />
              <span class="space-name">{{ sp.name }}</span>
              <span class="space-count">{{ sp.children }}</span>
            </button>
            <div class="space-tools">
              <button title="在新标签打开" @click.stop="openInNewTab(sp.id)"><Icon name="layers" :size="13" /></button>
              <button title="新建子空间" @click.stop="openNewSpace(sp.id)"><Icon name="plus" :size="13" /></button>
              <button v-if="sp.depth > 0" title="重命名" @click.stop="openRenameSpace(sp.id)"><Icon name="edit" :size="13" /></button>
              <button v-if="sp.depth > 0" class="danger" title="删除空间" @click.stop="removeSpace(sp.id)"><Icon name="trash" :size="13" /></button>
            </div>
          </div>
        </div>
        <div class="drawer-foot">
          <button class="btn block" @click="openNewSpace()"><Icon name="plus" :size="14" />在当前空间下新建</button>
          <p>Backspace 返回上一级 · Esc 回到根空间</p>
        </div>
      </aside>
    </div>

    <!-- 空间表单 -->
    <div v-if="spaceForm.open" class="modal-scrim" @click.self="spaceForm.open = false">
      <div class="modal space-form">
        <div class="modal-head">
          <span>{{ spaceForm.mode === 'create' ? '新建空间' : '重命名空间' }}</span>
          <button @click="spaceForm.open = false"><Icon name="close" :size="15" /></button>
        </div>
        <p class="modal-sub" v-if="spaceForm.mode === 'create'">新空间会作为卡片出现在当前画布，双击进入。</p>
        <p class="modal-sub" v-else>名称会同步到父级画布的空间卡片。</p>
        <input v-model="spaceForm.name" maxlength="32" placeholder="空间名称" @keydown.enter="submitSpaceForm" @keydown.esc="spaceForm.open = false" />
        <div class="modal-actions">
          <button class="btn" @click="spaceForm.open = false">取消</button>
          <button class="btn primary" @click="submitSpaceForm">{{ spaceForm.mode === 'create' ? '创建并进入' : '保存' }}</button>
        </div>
      </div>
    </div>

    <!-- 快捷键帮助 -->
    <div v-if="ui.helpOpen" class="modal-scrim" @click.self="ui.helpOpen = false">
      <div class="modal help-modal">
        <div class="modal-head">
          <span>快捷键与手势</span>
          <button @click="ui.helpOpen = false"><Icon name="close" :size="15" /></button>
        </div>
        <div class="help-grid">
          <div v-for="item in shortHelp" :key="item[0]" class="help-item">
            <span class="help-key">{{ item[0] }}</span><span class="help-desc">{{ item[1] }}</span>
          </div>
        </div>
        <p class="help-note">空白拖动平移 · 空白处滚轮缩放 · 单击选中卡片 · 拖到卡片中心 0.6 秒自动堆叠 · 堆叠组上滚轮翻页 · 双击卡片放大查看/编辑（卡片设置在右侧属性面板）· 右键元素调整图层 · 竖屏顶部悬浮胶囊可展开选择 / 画笔 / 形状 / 更多工具</p>
        <p class="help-note">堆叠规则：只有内容卡片能互相堆叠并统一为组顶尺寸，打散/移出会恢复原尺寸；空间卡是容器，彼此不堆叠，把卡片拖到空间卡上等于移入该空间。拖动时需停在目标卡片中心区域约 0.6 秒才会成堆，边缘掠过不会触发。</p>
      </div>
    </div>

    <!-- 媒体灯箱 -->
    <div v-if="lightbox.open" class="lightbox" @click.self="lightbox.open = false">
      <div class="lightbox-card">
        <div class="lightbox-head">
          <div>
            <div class="lightbox-title">{{ lightbox.node && lightbox.node.title }}</div>
            <div class="lightbox-sub">{{ lightbox.node && lightbox.node.media && lightbox.node.media.path }}</div>
          </div>
          <button @click="lightbox.open = false"><Icon name="close" :size="16" /></button>
        </div>
        <img v-if="lightbox.node && lightbox.node.kind === 'image' && lightboxSrc" :src="lightboxSrc" alt="" />
        <video v-else-if="lightbox.node && lightbox.node.kind === 'video' && lightboxSrc" :src="lightboxSrc" controls autoplay></video>
        <div v-else class="lightbox-empty">原图仅存在于本次会话，请重新导入该文件夹以恢复预览。</div>
      </div>
    </div>

    <!-- 拖拽提示 -->
    <div v-if="ui.dragging" class="drop-veil">
      <div class="drop-card">
        <Icon name="image" :size="28" />
        <strong>松手导入媒体</strong>
        <span>图片 / 视频 / 音乐 / 文本 / 文件夹 · 递归最深 5 层</span>
      </div>
    </div>

    <!-- 桌面壳：按绝对路径导入（纯 Web 端不渲染） -->
    <div v-if="pathDlg.open" class="path-mask" @pointerdown="pathDlg.open = false">
      <div class="path-card glass glass-strong" @pointerdown.stop>
        <strong>从本地路径导入</strong>
        <p>输入文件夹绝对路径（如 D:\音乐），会递归读取其中的音乐 / 图片 / 视频 / 文本。音乐将合并成一张可离线播放的歌单卡。</p>
        <input v-model="pathDlg.path" class="path-input" placeholder="D:\音乐" @keydown.enter="runPathImport" />
        <span v-if="pathDlg.err" class="path-err">{{ pathDlg.err }}</span>
        <div class="path-btns">
          <button class="btn ghost" @click="pathDlg.open = false">取消</button>
          <button class="btn" :disabled="pathDlg.busy" @click="runPathImport">{{ pathDlg.busy ? '读取中…' : '导入' }}</button>
        </div>
      </div>
    </div>

    <input ref="fileInput" type="file" multiple accept="image/*,video/*,audio/*,.txt,.md,.markdown,.log,.csv,.json" hidden @change="onFiles" />
    <input ref="folderInput" type="file" webkitdirectory directory multiple hidden @change="onFolderFiles" />

    <!-- 彩蛋：无量空处（全屏信息墙，点击任意处关闭） -->
    <Teleport to="body">
      <div v-if="voidEggOpen" class="void-egg" @click="voidEggOpen = false">
        <div class="void-wall">
          <div v-for="(it, i) in VOID_EGG_FLAT" :key="i" class="void-note" :style="voidNoteStyle(i)">{{ it }}</div>
        </div>
      </div>
    </Teleport>

    <Transition name="space-toast">
      <div v-if="ui.toast" :key="ui.toastKey" class="space-toast">{{ ui.toast }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.space-app {
  --sp-bg: #FAF9F6;
  --sp-card: #FFFFFF;
  --sp-ink: #2C2C2C;
  --sp-ink-1: #4A4742;
  --sp-ink-2: #5E5A54;
  --sp-ink-3: #7E7A73;
  --sp-line: rgba(44,44,44,0.10);
  --sp-fill: #F3F1EB;
  --sp-fill-2: #EAE7DF;
  --sp-field: #FCFBF8;
  --sp-track: #E4E1D9;
  position: absolute; inset: 0; overflow: hidden; background: var(--sp-bg); color: var(--sp-ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
  animation: appIn .55s cubic-bezier(.2,.85,.24,1) both;
}
/* 深色主题：画布工作区局部覆盖，变量下发到所有子组件 */
:global([data-theme='dark'] .space-app) {
  --sp-bg: #141416;
  --sp-card: #1E1E21;
  --sp-ink: #EDEBE7;
  --sp-ink-1: #D3D0C9;
  --sp-ink-2: #A6A29A;
  --sp-ink-3: #7A766F;
  --sp-line: rgba(255,255,255,.12);
  --sp-fill: rgba(255,255,255,.07);
  --sp-fill-2: rgba(255,255,255,.12);
  --sp-field: #26262A;
  --sp-track: rgba(255,255,255,.16);
}
@keyframes appIn { from { opacity: 0; transform: scale(0.994) } to { opacity: 1; transform: none } }
/* 无限画布：仅在壁纸「应用到画布」时透明透出壁纸；旅行/地图墙/媒体库等专用视图始终保留页面壁纸 */
:global([data-wallpaper-canvas='1'] .space-app),
:global([data-has-wallpaper='1'] .space-app.is-dedicated) { background: transparent; }
.canvas-region { position: absolute; inset: 0; }
/* v3.1.2 模板专用整页视图：占满舞台，顶栏之下 */
.dedicated-region { position: absolute; inset: 0; top: 54px; overflow: auto; box-sizing: border-box; background: var(--eo-bg); }

/* 竖屏画布工具浮层：顶栏下方居中单层胶囊（外层只负责居中定位，不再画第二层底色/边框） */
.mobile-tools {
  position: absolute; left: 8px; right: 8px; top: 56px; z-index: 32;
  display: flex; align-items: center; justify-content: center;
  padding: 0; border: none; border-radius: 0; background: transparent; box-shadow: none;
  pointer-events: none;
}
.mobile-tools :deep(.tool-rail) { pointer-events: auto; max-width: 100%; }
@media (max-width: 520px) {
  .mobile-tools { top: 52px; }
}

/* ---- 竖屏列表视图（Obsidian 式空间列表：默认入口，可切回画布） ---- */
.space-tree {
  position: absolute; inset: 54px 0 0; overflow-y: auto;
  -webkit-overflow-scrolling: touch; box-sizing: border-box;
  padding: 6px 12px calc(env(safe-area-inset-bottom, 0px) + 24px);
  background: var(--eo-bg);
}
.st-head { padding: 10px 4px 12px; }
.st-back {
  display: inline-flex; align-items: center; gap: 4px; margin-bottom: 8px;
  padding: 6px 10px 6px 6px; border-radius: 10px; font-size: 12px; font-weight: 600;
  color: var(--sp-ink-soft); background: var(--sp-fill);
}
.st-back:active { transform: scale(.97); }
.st-head__title { font-size: 22px; font-weight: 800; letter-spacing: -.01em; color: var(--sp-ink); }
.st-head__sub { margin-top: 3px; font-size: 12px; color: var(--sp-ink-soft); }
.st-empty { padding: 56px 0; text-align: center; color: var(--sp-ink-soft); font-size: 13px; }
.st-empty p { margin: 10px 0 14px; }
.st-group { margin-bottom: 14px; }
.st-group__head {
  display: flex; align-items: center; gap: 8px; padding: 6px 8px;
  font-size: 11px; font-weight: 700; letter-spacing: .08em;
  color: var(--sp-ink-faint); text-transform: uppercase;
}
.st-group__head em { font-style: normal; opacity: .7; }
.st-row {
  display: flex; align-items: center; gap: 11px; width: 100%;
  padding: 10px 10px; margin-bottom: 6px; border-radius: 14px;
  background: var(--sp-card); border: 1px solid var(--sp-line);
  color: var(--sp-ink); text-align: left;
  transition: transform .16s ease, background .16s ease;
}
.st-row:active { transform: scale(.99); background: var(--sp-fill); }
.st-row__ico {
  flex: none; width: 34px; height: 34px; border-radius: 11px;
  display: flex; align-items: center; justify-content: center;
  background: var(--sp-fill); color: var(--sp-ink-soft);
}
.st-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.st-row__title { font-size: 14px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-row__meta { font-size: 12px; color: var(--sp-ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st-row__go { flex: none; color: var(--sp-ink-faint); }

.topbar {
  position: absolute; left: 0; right: 0; top: 0; height: 54px; z-index: 25;
  display: flex; align-items: center; gap: 16px; padding: 0 16px;
  background: var(--sp-bg); border-bottom: 1px solid var(--sp-line);
  backdrop-filter: blur(14px) saturate(1.1);
}
.brand { display: flex; align-items: center; gap: 9px; padding-right: 14px; border-right: 1px solid var(--sp-line); }
.brand-mark {
  width: 30px; height: 30px; border-radius: 9px; background: #2C2C2C; color: #FAF9F6;
  display: flex; align-items: center; justify-content: center;
  font-size: 11px; font-weight: 800; letter-spacing: .02em;
}
:global([data-theme='dark'] .brand-mark) {
  background: var(--sp-card); color: var(--sp-ink); border: 1px solid var(--sp-line);
}
.brand-text { display: flex; flex-direction: column; line-height: 1.15; }
.brand-name { font-size: 12.5px; font-weight: 800; letter-spacing: .01em; }
.brand-ver { font-size: 9px; color: var(--sp-ink-3); letter-spacing: .08em; margin-top: 2px; }
.crumbs { flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; overflow-x: auto; scrollbar-width: none; }
.crumbs::-webkit-scrollbar { display: none; }
.crumb { display: inline-flex; align-items: center; gap: 5px; padding: 6px 9px; border-radius: 8px; font-size: 11.5px; color: var(--sp-ink-2); white-space: nowrap; }
.crumb:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); color: var(--sp-ink); }
.crumb.on { color: var(--sp-ink); font-weight: 700; background: var(--sp-card); border: 1px solid var(--sp-line); }
.crumb.home { color: var(--sp-ink-3); font-size: 11px; }
.crumb-sep { color: var(--sp-ink-3); display: flex; }
.top-actions { display: flex; align-items: center; gap: 6px; }
.action-group { display: flex; background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 9px; overflow: hidden; }
.top-btn { display: inline-flex; align-items: center; gap: 5px; padding: 7px 9px; border-radius: 9px; color: var(--sp-ink-2); font-size: 11px; font-weight: 600; }
.action-group .top-btn { border-radius: 0; padding: 6px 8px; }
.action-group .top-btn + .top-btn { border-left: 1px solid var(--sp-line); }
.top-btn:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); color: var(--sp-ink); }
.top-btn:disabled { opacity: .38; cursor: default; }
.top-btn.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #FFFFFF; }
.top-btn.wide { background: var(--sp-card); border: 1px solid var(--sp-line); }
.top-btn.icon-only { width: 32px; height: 32px; justify-content: center; padding: 0; }
/* 新建空间：顶栏主入口，实心强调色，与其他白色按钮区分 */
.top-btn.primary { background: var(--eo-primary); border: 1px solid var(--eo-primary); color: #FAF9F6; }
.top-btn.primary:hover { color: #FFFFFF; }
/* 「更多」浮层：低频开关收纳在同一个入口 */
.more-anchor { position: relative; }
.more-pop {
  position: absolute; top: calc(100% + 8px); right: 0; z-index: 40; width: 170px; padding: 6px;
  display: flex; flex-direction: column; gap: 2px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 11px;
  box-shadow: 0 18px 38px -22px rgba(0,0,0,.32);
}
.more-item { display: flex; align-items: center; gap: 8px; padding: 8px 9px; border-radius: 8px; font-size: 11.5px; font-weight: 600; color: var(--sp-ink-2); text-align: left; }
.more-item span { flex: 1; }
.more-item em { font-style: normal; font-size: 10px; color: var(--sp-ink-3); max-width: 62px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more-item:disabled { opacity: .4; }
.more-item:hover { background: var(--eo-chip); color: var(--sp-ink); }
.more-item.on { color: var(--sp-ink); }
.more-item.on em { color: var(--sp-ink); font-weight: 700; }
.more-divider { height: 1px; margin: 4px 2px; background: var(--sp-line); }
.more-scrim { position: fixed; inset: 0; z-index: 30; }

.zoom-pill {
  position: absolute; left: 16px; bottom: 16px; z-index: 20;
  display: flex; align-items: center; gap: 2px; padding: 5px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 12px;
  box-shadow: 0 16px 36px -28px rgba(0,0,0,0.3); backdrop-filter: blur(10px);
}
.zoom-btn { width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; border-radius: 8px; color: var(--sp-ink-2); }
.zoom-btn:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); color: var(--sp-ink); }
.zoom-btn.wide { width: 32px; }
.zoom-value { min-width: 48px; height: 28px; font-size: 11px; font-weight: 700; color: var(--sp-ink); border-radius: 8px; }
.zoom-value:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.zoom-sep { width: 1px; height: 16px; background: var(--sp-line); margin: 0 3px; }

/* 竖屏：右侧统一浮层（工具条 + 缩放 + 新增），统一贴右贴底并避让底部 Dock 与安全区 */
.canvas-right-stack {
  position: absolute; right: 10px; bottom: calc(env(safe-area-inset-bottom, 0px) + 88px); z-index: 26;
  display: flex; flex-direction: column; align-items: center; gap: 10px;
}
.canvas-fab-stack {
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.canvas-fab-stack .zoom-pill {
  position: static; left: auto; right: auto; bottom: auto;
  flex-direction: column; gap: 2px; padding: 5px 4px; border-radius: 14px;
}
.canvas-fab-stack .zoom-sep { width: 18px; height: 1px; margin: 2px 0; }
.canvas-fab-stack .zoom-btn.wide { width: 28px; }
.canvas-fab-add {
  width: 48px; height: 48px; border-radius: 50%;
  display: grid; place-items: center; color: #FFFFFF; background: var(--eo-primary);
  box-shadow: 0 14px 30px -10px rgba(44,44,44,.28), inset 0 0 0 1px rgba(255,255,255,.18);
  transition: transform .18s cubic-bezier(.22,1,.36,1);
}
.canvas-fab-add:active { transform: scale(.92); }

/* 竖屏：右侧浮动工具条（作为 .canvas-right-stack 的第一个块，和缩放列垂直对齐） */
.mobile-dock-tools {
  display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 5px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 999px;
  box-shadow: 0 18px 44px -26px rgba(0,0,0,.4), 0 2px 8px rgba(0,0,0,.04);
  backdrop-filter: blur(12px);
}
.mdt-btn {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-width: 52px; height: 46px; padding: 0 6px; border-radius: 999px;
  color: var(--sp-ink-2); font-size: 9.5px; font-weight: 600;
  transition: background .15s ease, color .15s ease, transform .15s ease;
}
.mdt-btn:active { transform: scale(.94); }
.mdt-btn.on { color: #FFFFFF; background: var(--eo-primary); }
.mdt-sep { width: 24px; height: 1px; margin: 3px 0; background: var(--sp-line); }

/* 新手手势提示 */
.gesture-hint {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 70;
  width: min(320px, calc(100% - 48px)); padding: 18px 18px 14px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 18px;
  box-shadow: 0 28px 64px -34px rgba(0,0,0,.42);
  animation: ghIn .24s cubic-bezier(.2,.85,.24,1) both;
}
@keyframes ghIn {
  from { opacity: 0; transform: translate(-50%, -46%) scale(.98); }
  to { opacity: 1; transform: translate(-50%, -50%); }
}
.gh-title { font-size: 14px; font-weight: 800; color: var(--sp-ink); margin-bottom: 12px; }
.gh-row { display: flex; align-items: baseline; gap: 10px; padding: 7px 0; border-bottom: 1px dashed var(--sp-line); }
.gh-row b { min-width: 78px; font-size: 12px; font-weight: 700; color: var(--sp-ink); }
.gh-row span { font-size: 12px; color: var(--sp-ink-2); }
.gh-foot { margin-top: 12px; font-size: 10.5px; color: var(--sp-ink-3); text-align: center; }

/* 沉浸模式：平移 / 绘制手势时淡出顶栏与浮层 */
.topbar, .mobile-tools, .mobile-dock-tools, .canvas-fab-stack, .canvas-right-stack {
  transition: opacity .35s ease, transform .35s ease;
}
.space-app.is-gesturing .topbar { opacity: 0; pointer-events: none; transform: translateY(-8px); }
.space-app.is-gesturing .mobile-tools { opacity: 0; pointer-events: none; transform: translateY(10px); }
.space-app.is-gesturing .canvas-right-stack { opacity: 0; pointer-events: none; transform: translateY(10px); }
/* 多选操作条：底部居中，避开左下缩放与右下小地图 */
.selbar {
  position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); z-index: 24;
  display: flex; align-items: center; gap: 2px; padding: 5px 6px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 12px;
  box-shadow: 0 18px 44px -26px rgba(0,0,0,0.4), 0 2px 8px rgba(0,0,0,0.04);
  backdrop-filter: blur(10px); animation: selIn .18s cubic-bezier(.2,.8,.2,1) both;
  max-width: calc(100vw - 40px); overflow-x: auto;
}
@keyframes selIn { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translate(-50%, 0); } }
.selbar-n { font-size: 11px; color: var(--sp-ink-2); padding: 0 8px 0 6px; white-space: nowrap; }
.selbar-n b { font-weight: 700; color: var(--sp-ink); }
.selbar-sep { width: 1px; height: 18px; background: var(--sp-line); margin-right: 4px; }
.selbar-btn {
  height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12px; color: var(--sp-ink);
  display: flex; align-items: center; gap: 4px; white-space: nowrap; transition: background .15s ease;
}
.selbar-btn em { font-style: normal; font-size: 9px; opacity: .5; }
.selbar-btn:hover { background: var(--eo-chip); }
.selbar-btn.danger:hover { background: var(--eo-chip); }
.selbar-x { width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px; color: var(--sp-ink-2); }
.selbar-x:hover { background: var(--eo-chip); }
.stage-meta {
  position: absolute; left: 16px; bottom: 62px; z-index: 20; display: flex; align-items: center; gap: 8px;
  font-size: 9.5px; color: var(--sp-ink-3); letter-spacing: .02em;
}
.stage-meta i { width: 2px; height: 2px; border-radius: 50%; background: var(--sp-line); }
.perf-chip { color: #8A6B3E; background: #F3E9D8; padding: 2px 7px; border-radius: 99px; font-size: 8.5px; font-weight: 700; }
:global([data-theme='dark'] .perf-chip) { color: #E4C089; background: rgba(232,184,109,.14); }
.minimap-slot { position: absolute; right: 16px; bottom: 16px; z-index: 20; transition: right .25s ease; }
.insp-open .minimap-slot { right: 322px; }
.insp-rail {
  position: absolute; right: 0; top: 50%; transform: translateY(-50%); z-index: 24;
  width: 34px; padding: 14px 0; border-radius: 10px 0 0 10px;
  background: var(--sp-card); border: 1px solid var(--sp-line); border-right: none;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  font-size: 10px; writing-mode: vertical-rl; color: var(--sp-ink-2);
  box-shadow: -8px 0 24px -20px rgba(0,0,0,0.35);
}
.insp-rail:hover { background: var(--sp-fill); color: var(--sp-ink); }
@media (max-width: 899px) {
  .insp-rail { display: none; }
}

/* 抽屉 */
.drawer-wrap { position: absolute; inset: 0; z-index: 50; background: rgba(44,44,44,0.14); backdrop-filter: blur(2px); }
:global([data-theme='dark'] .drawer-wrap),
:global([data-theme='dark'] .modal-scrim) { background: rgba(0,0,0,0.55); }
.drawer {
  position: absolute; left: 0; top: 0; bottom: 0; width: 320px;
  background: var(--sp-card); box-shadow: 28px 0 60px -40px rgba(0,0,0,0.4);
  display: flex; flex-direction: column; animation: drawerIn .28s cubic-bezier(.2,.85,.24,1) both;
}
@keyframes drawerIn { from { transform: translateX(-16px); opacity: 0 } to { transform: none; opacity: 1 } }
.drawer-head { display: flex; align-items: flex-start; justify-content: space-between; padding: 18px 16px 12px; border-bottom: 1px solid var(--sp-line); }
.drawer-kicker { font-size: 9px; font-weight: 800; letter-spacing: .2em; color: var(--sp-ink-3); }
.drawer-title { font-size: 16px; font-weight: 800; margin-top: 3px; }
.drawer-close { color: var(--sp-ink-3); padding: 4px; border-radius: 7px; }
.drawer-close:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.drawer-scroll { flex: 1; overflow-y: auto; padding: 10px 8px; }
.space-row { display: flex; align-items: center; border-radius: 9px; padding-right: 6px; }
.space-row:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.space-row.current { background: var(--sp-fill); }
.space-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 9px 8px; font-size: 11.5px; color: var(--sp-ink-2); text-align: left; }
.space-row.current .space-main { color: var(--sp-ink); font-weight: 700; }
.space-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.space-count { font-size: 9px; color: var(--sp-ink-3); }
.space-tools { display: flex; gap: 2px; opacity: 0; transition: opacity .15s ease; }
.space-row:hover .space-tools { opacity: 1; }
.space-tools button { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border-radius: 6px; color: var(--sp-ink-2); }
.space-tools button:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); color: var(--sp-ink); }
.space-tools .danger:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.drawer-foot { padding: 12px 14px 16px; border-top: 1px solid var(--sp-line); }
.drawer-foot p { font-size: 9.5px; color: var(--sp-ink-3); margin-top: 8px; line-height: 1.6; }

/* 模态 */
.modal-scrim { position: absolute; inset: 0; z-index: 60; background: rgba(44,44,44,0.18); backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; }
.modal { width: min(420px, calc(100vw - 40px)); background: var(--sp-card); border: 1px solid var(--sp-line); border-radius: 18px; padding: 18px; box-shadow: 0 40px 90px -50px rgba(0,0,0,0.5); animation: modalIn .24s cubic-bezier(.2,.85,.24,1) both; }
@keyframes modalIn { from { opacity: 0; transform: translateY(8px) scale(.98) } to { opacity: 1; transform: none } }
.modal-head { display: flex; align-items: center; justify-content: space-between; font-size: 15px; font-weight: 800; }
.modal-head button { color: var(--sp-ink-3); padding: 4px; border-radius: 7px; }
.modal-sub { font-size: 11px; line-height: 1.65; color: var(--sp-ink-2); margin: 8px 0 14px; }
.space-form input { width: 100%; padding: 11px 12px; border: 1px solid var(--sp-line); border-radius: 10px; background: var(--sp-field); font-size: 13px; color: var(--sp-ink); outline: none; }
.space-form input:focus { border-color: var(--sp-ink-3); }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 9px; font-size: 12px; font-weight: 600; color: var(--sp-ink-1); background: var(--sp-fill); }
.btn:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.btn.primary { background: var(--eo-primary); color: #FFFFFF; }
.btn.primary:hover { transform: translateY(var(--eo-lift, -3px)); box-shadow: var(--eo-shadow-lift, 0 8px 24px rgba(0,0,0,.08)); }
.btn.block { width: 100%; justify-content: center; }
.help-modal { width: min(620px, calc(100vw - 40px)); }
.help-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; margin: 14px 0 10px; }
.help-item { display: flex; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px dashed var(--sp-line); }
.help-key { min-width: 96px; font-size: 10px; font-weight: 700; color: var(--sp-ink); background: var(--sp-fill); border-radius: 6px; padding: 4px 7px; text-align: center; }
.help-desc { font-size: 11px; color: var(--sp-ink-2); }
.help-note { font-size: 10px; color: var(--sp-ink-3); line-height: 1.7; margin-top: 8px; }

/* 灯箱 */
.lightbox { position: absolute; inset: 0; z-index: 65; background: rgba(32,31,29,0.72); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 40px; }
.lightbox-card { max-width: min(980px, 92vw); max-height: 88vh; background: var(--sp-card); border-radius: 18px; overflow: hidden; display: flex; flex-direction: column; }
.lightbox-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--sp-line); }
.lightbox-title { font-size: 13px; font-weight: 700; }
.lightbox-sub { font-size: 9.5px; color: var(--sp-ink-3); margin-top: 2px; word-break: break-all; }
.lightbox-head button { color: var(--sp-ink-2); }
.lightbox-card img, .lightbox-card video { max-width: 100%; max-height: 74vh; display: block; background: #111; }
.lightbox-empty { padding: 60px 40px; font-size: 12px; color: var(--sp-ink-2); text-align: center; }

.drop-veil { position: absolute; inset: 0; z-index: 68; background: rgba(250,249,246,0.86); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; pointer-events: none; }
.drop-card { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 34px 48px; border: 2px dashed var(--sp-line); border-radius: 20px; color: var(--sp-ink-2); background: color-mix(in srgb, var(--sp-card) 72%, transparent); }
.drop-card strong { font-size: 14px; color: var(--sp-ink); }
.drop-card span { font-size: 10.5px; }
:global([data-theme='dark'] .drop-veil) { background: rgba(20,20,22,0.86); }
:global([data-theme='dark'] .drop-card) { border-color: rgba(255,255,255,.2); }

.space-toast {
  position: absolute; left: 50%; bottom: 34px; transform: translateX(-50%); z-index: 76;
  background: #2C2C2C; color: #FFFFFF; font-size: 11.5px; font-weight: 600;
  padding: 9px 16px; border-radius: 999px; box-shadow: 0 18px 40px -22px rgba(0,0,0,0.5);
  white-space: nowrap;
}
:global([data-theme='dark'] .space-toast) {
  background: #2E2E32; color: var(--sp-ink); border: 1px solid var(--sp-line);
}
.space-toast-enter-active, .space-toast-leave-active { transition: opacity .2s ease, transform .2s ease; }
.space-toast-enter-from, .space-toast-leave-to { opacity: 0; transform: translate(-50%, 8px); }

@media (max-width: 1280px) {
  .stage-meta { display: none; }
}
@media (max-width: 1100px) {
  .inspector { top: 64px; }
  .minimap-slot { right: 16px; bottom: 62px; }
  .insp-open .minimap-slot { right: 16px; }
}
@media (max-width: 899px) {
  /* 顶栏精简：导航 / 空间名 / 标签 / 视图切换 /「⋯」 */
  .brand { display: none; }
  .top-actions .top-btn.wide span { display: none; }
  /* 列表/画布切换按钮保留文字，保证竖屏下可发现 */
  .top-actions .top-btn.tree-toggle { gap: 5px; padding: 0 9px; }
  .top-actions .top-btn.tree-toggle span { display: inline; }
  .topbar { gap: 6px; padding: 0 8px; height: 46px; }
  .dedicated-region { top: 46px; }
  .crumbs { font-size: 10px; gap: 2px; }
  .crumb { padding: 4px 6px; }
  /* 竖屏：缩放竖排（由 .canvas-fab-stack 承载，与新增按钮合并为右下浮层） */
  .zoom-pill {
    left: auto; right: 12px; bottom: 64px;
    flex-direction: column; gap: 2px; padding: 5px 4px; border-radius: 14px;
  }
  .zoom-sep { width: 18px; height: 1px; margin: 2px 0; }
  .zoom-btn.wide { width: 28px; }
  .selbar { bottom: calc(env(safe-area-inset-bottom, 0px) + 130px); max-width: calc(100vw - 24px); }
  .minimap-slot { display: none; }
  .stage-meta { display: none; }
  .help-grid { grid-template-columns: 1fr; }
  .drawer { width: min(320px, 86vw); }
  .more-pop { right: -6px; width: 168px; max-height: calc(100vh - 70px); overflow-y: auto; }
  /* 竖屏工具条更紧凑 */
  .mdt-btn { min-width: 44px; height: 40px; font-size: 9px; }
  .mobile-dock-tools { padding: 4px 4px; }
  .canvas-fab-stack { gap: 8px; }
  .canvas-fab-add { width: 44px; height: 44px; }
  .canvas-right-stack { right: 10px; bottom: calc(env(safe-area-inset-bottom, 0px) + 84px); gap: 8px; }
  .mobile-tools { top: 50px; }
}
@media (max-width: 520px) {
  /* 只显示当前空间名，隐藏面包屑层级与分隔符 */
  .crumbs { display: flex; }
  .crumb-sep { display: none; }
  .crumb:not(.on) { display: none; }
  .crumb.on { max-width: 44vw; overflow: hidden; text-overflow: ellipsis; }
  /* 超窄屏：进一步压缩 */
  .topbar { height: 44px; }
  .dedicated-region { top: 44px; }
  .mobile-tools { top: 48px; }
  .mdt-btn { min-width: 40px; height: 36px; font-size: 8.5px; }
  .canvas-fab-add { width: 40px; height: 40px; }
  .canvas-right-stack { bottom: calc(env(safe-area-inset-bottom, 0px) + 80px); gap: 6px; }
}
@media (max-height: 640px) {
  .minimap-slot { display: none; }
}

/* ===== 彩蛋：无量空处（全屏信息墙） ===== */
.void-egg {
  position: fixed; inset: 0; z-index: 88; overflow: hidden; cursor: pointer;
  background: rgba(24, 23, 21, 0.62);
  backdrop-filter: blur(14px) saturate(130%);
  -webkit-backdrop-filter: blur(14px) saturate(130%);
  animation: voidFade .32s ease both;
}
.void-wall {
  position: absolute; inset: 0;
  display: flex; flex-wrap: wrap; align-content: flex-start; gap: 12px;
  padding: 18px; overflow: hidden;
  animation: voidWall .45s cubic-bezier(.2, .8, .2, 1) both;
}
.void-note {
  width: calc(20% - 10px); min-height: 92px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center; text-align: center;
  padding: 10px 12px; border-radius: 3px;
  color: #2C2C2A; font-size: 12px; font-weight: 600; line-height: 1.5;
  box-shadow: 0 8px 18px -10px rgba(0,0,0,.45);
}
.void-col {
  display: flex; flex-direction: column; gap: 6px; min-height: 0;
  padding: 12px 10px; border-radius: 18px;
  background: var(--eo-glass-strong);
  border: 1px solid var(--eo-glass-border);
  box-shadow: var(--eo-shadow);
}
.void-col-name {
  flex: none; margin: 0 0 2px; padding: 2px 4px; font-size: 12px; font-weight: 800;
  letter-spacing: .18em; color: var(--eo-ink-faint);
}
.void-card {
  flex: 1 1 0; min-height: 0; display: flex; align-items: center;
  padding: 0 10px; border-radius: 10px;
  background: var(--eo-chip); color: var(--eo-ink);
  font-size: 11.5px; font-weight: 600; letter-spacing: .02em;
  overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
}
.void-title {
  position: absolute; left: 50%; top: 26px; transform: translateX(-50%);
  padding: 4px 12px; border-radius: 999px;
  font-size: 11px; font-weight: 800; letter-spacing: .28em; color: #FFFFFF;
  background: rgba(24, 23, 21, .4);
  pointer-events: none;
}
.void-hint {
  position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%);
  padding: 6px 14px; border-radius: 999px;
  font-size: 11px; font-weight: 600; letter-spacing: .08em; color: #FFFFFF;
  background: rgba(24, 23, 21, .45); pointer-events: none;
}
@keyframes voidFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes voidWall { from { opacity: 0; transform: scale(.97); } to { opacity: 1; transform: none; } }
@media (max-width: 899px) {
  .void-wall { padding: 10px; gap: 8px; }
  .void-note { width: calc(50% - 4px); min-height: 76px; font-size: 10.5px; }
}
@media (prefers-reduced-motion: reduce) {
  .void-egg, .void-wall { animation: none; }
}
/* 桌面壳：本地路径导入弹窗 */
.path-mask {
  position: fixed; inset: 0; z-index: 120; display: grid; place-items: center;
  background: rgba(30, 29, 27, .32); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
}
.path-card {
  width: min(92vw, 430px); padding: 20px 22px 18px; border-radius: var(--eo-radius);
  display: flex; flex-direction: column; gap: 10px;
}
.path-card strong { font-size: 16px; color: var(--eo-ink); }
.path-card p { margin: 0; font-size: 12px; line-height: 1.6; opacity: .62; }
.path-input {
  height: 40px; padding: 0 12px; border-radius: 12px; font-size: 13px;
  border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink);
  outline: none;
}
.path-input:focus { border-color: var(--eo-primary); }
.path-err { font-size: 12px; color: #A97C72; }
.path-btns { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
