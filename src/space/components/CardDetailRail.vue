<script setup>
// ===== 卡片详情右侧增强栏（v3.2.7）=====
// 按卡片类型提供信息/工具：时间卡倒计时/番茄钟/世界时钟、文档统计与大纲、图片信息与缩放、
// 音乐定时与播放列表、实体属性、面板摘要与完整页面入口。
import { computed, ref, watch, onUnmounted } from 'vue'
import { useAppStore } from '../../stores/app.js'
import { useDialogStore } from '../../stores/dialog.js'
import { usePreview } from '../../stores/preview.js'
import ImageCropModal from '../../components/ImageCropModal.vue'
import { makeThumbFromDataUrl } from '../../lib/img.js'
import {
  timerState, countdownFor, registerCountdown, pauseCountdown, removeCountdown,
  pomoRemainSec, pomoToggle as globalPomoToggle, pomoReset as globalPomoReset,
  notifyPermission, requestNotifyPermission, POMO_FOCUS_SEC, POMO_BREAK_SEC
} from '../../lib/globalTimers.js'

const props = defineProps({
  node: { type: Object, default: null },
  rev: { type: Number, default: 0 }
})
const emit = defineEmits(['patch', 'font-scale', 'img-op', 'close'])
const store = useAppStore()
const dialog = useDialogStore()
const previewApi = usePreview()

const kind = computed(() => (props.node && props.node.kind) || '')
const ck = computed(() => (props.node && props.node.cardKind) || '')
const d = computed(() => {
  void props.rev
  void props.node
  return (props.node && props.node.cardData) || {}
})

// ---------- 通用每秒时钟 ----------
const now = ref(Date.now())
let tick = null
function ensureTick() {
  if (tick) return
  tick = setInterval(() => { now.value = Date.now() }, 1000)
}
ensureTick()
onUnmounted(() => { if (tick) clearInterval(tick); if (sleepTimer) clearTimeout(sleepTimer) })

// ======================================================
// 时间卡：时钟 / 倒计时 / 番茄钟 / 世界时钟
// ======================================================
const clockTab = ref('countdown')
const pad2 = (n) => String(n).padStart(2, '0')
const localHM = computed(() => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(now.value)))
const localHMS = computed(() => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(now.value)))
const localDate = computed(() => new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date(now.value)))

// ---- 倒计时（目标时间保存在 cardData.countdownAt / countdownTotal，并登记到全局计时服务） ----
// 全局服务负责跨页面/刷新后的持续计时与到点提醒；本组件只负责展示与操作。
const cdEntry = computed(() => {
  void timerState.now
  return props.node ? countdownFor(props.node.id) : null
})
const cdPaused = computed(() => !!(cdEntry.value && cdEntry.value.paused))
const dnTarget = computed(() => {
  const at = Number(d.value.countdownAt) || 0
  if (at) return at
  return (cdEntry.value && cdEntry.value.at) || 0
})
const dnTotal = computed(() => Number(d.value.countdownTotal) || (cdEntry.value && cdEntry.value.total) || dnTarget.value || 1)
const dnRemain = computed(() => {
  void timerState.now
  const e = cdEntry.value
  if (e) {
    if (e.paused) return Math.max(0, e.remain * 1000)
    return Math.max(0, (e.at || 0) - timerState.now)
  }
  if (!dnTarget.value) return 0
  return Math.max(0, dnTarget.value - timerState.now)
})
const dnRunning = computed(() => !!dnTarget.value && dnRemain.value > 0)
const dnParts = computed(() => {
  const ms = dnRemain.value
  const s = Math.floor(ms / 1000)
  return {
    d: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60
  }
})
const dnPct = computed(() => {
  if (!dnTarget.value || !dnTotal.value) return 0
  return Math.max(0, Math.min(100, Math.round((dnRemain.value / dnTotal.value) * 100)))
})
const cdInput = ref('')
function defaultInputValue() {
  const dt = new Date(Date.now() + 60 * 60 * 1000)
  dt.setSeconds(0, 0)
  return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()) + 'T' + pad2(dt.getHours()) + ':' + pad2(dt.getMinutes())
}
// 打开详情时，把卡片里已保存的倒计时同步进全局服务（兼容旧存档 / 刷新后恢复）
watch(() => [props.node && props.node.id, props.rev], () => {
  if (!cdInput.value) cdInput.value = defaultInputValue()
  const n = props.node
  if (!n || n.cardKind !== 'clock') return
  const at = Number((n.cardData || {}).countdownAt) || 0
  const total = Number((n.cardData || {}).countdownTotal) || at
  const e = countdownFor(n.id)
  if (at > 0 && !e) registerCountdown({ nodeId: n.id, title: n.title || '倒计时', at, total })
  if (!at && e) removeCountdown(n.id)
}, { immediate: true })
function startCountdown(ms) {
  const total = Math.max(1000, Math.round(ms))
  const at = Date.now() + total
  emit('patch', { countdownAt: at, countdownTotal: total })
  if (props.node) registerCountdown({ nodeId: props.node.id, title: props.node.title || '倒计时', at, total })
}
function startCdQuick(min) { startCountdown(min * 60 * 1000) }
function startCdInput() {
  if (!cdInput.value) { store.showToast('请选择目标日期时间'); return }
  const t = new Date(cdInput.value).getTime()
  if (!Number.isFinite(t)) { store.showToast('时间格式不正确'); return }
  if (t <= Date.now()) { store.showToast('请选择晚于当前的时间'); return }
  startCountdown(t - Date.now())
}
function pauseCd() {
  if (!dnRunning.value || !props.node) return
  pauseCountdown(props.node.id)
}
function resumeCd() {
  const e = cdEntry.value
  if (!e || !cdPaused.value) return
  const remainMs = Math.max(1000, e.remain * 1000)
  const total = dnTotal.value || remainMs
  const at = Date.now() + remainMs
  emit('patch', { countdownAt: at, countdownTotal: total })
  registerCountdown({ nodeId: props.node.id, title: props.node.title || '倒计时', at, total, paused: false })
}
function resetCd() {
  if (props.node) removeCountdown(props.node.id)
  emit('patch', { countdownAt: 0, countdownTotal: 0 })
}
// 系统通知授权（首次由用户主动点击开启）
const notifPerm = ref(notifyPermission())
async function enableNotify() {
  const p = await requestNotifyPermission()
  notifPerm.value = p
  if (p === 'granted') store.showToast('系统提醒已开启，到点会发送通知')
  else if (p === 'unsupported') store.showToast('当前浏览器不支持系统通知')
  else store.showToast('未授权系统通知，仍会以提示音和页面提示提醒')
}

// ---- 番茄钟（由全局计时服务承载，切换页面/刷新后继续） ----
const POMO_FOCUS = POMO_FOCUS_SEC
const POMO_BREAK = POMO_BREAK_SEC
const pomoMode = computed(() => {
  void timerState.now
  return timerState.pomo.mode
})
const pomoRunning = computed(() => {
  void timerState.now
  return timerState.pomo.running
})
const pomoRounds = computed(() => {
  void timerState.now
  return timerState.pomo.rounds
})
const pomoRemain = computed(() => {
  void timerState.now
  return pomoRemainSec()
})
const pomoText = computed(() => pad2(Math.floor(pomoRemain.value / 60)) + ':' + pad2(pomoRemain.value % 60))
const pomoPct = computed(() => {
  const total = pomoMode.value === 'focus' ? POMO_FOCUS : POMO_BREAK
  return Math.round(((total - pomoRemain.value) / total) * 100)
})
function pomoToggle() { globalPomoToggle() }
function pomoReset() { globalPomoReset() }

// ---- 世界时钟 ----
const WORLD_CITIES = [
  { name: '北京', tz: 'Asia/Shanghai' },
  { name: '东京', tz: 'Asia/Tokyo' },
  { name: '悉尼', tz: 'Australia/Sydney' },
  { name: '迪拜', tz: 'Asia/Dubai' },
  { name: '巴黎', tz: 'Europe/Paris' },
  { name: '伦敦', tz: 'Europe/London' },
  { name: '纽约', tz: 'America/New_York' },
  { name: '洛杉矶', tz: 'America/Los_Angeles' }
]
const worldTimes = computed(() => WORLD_CITIES.map((c) => {
  const dt = new Date(now.value)
  let time = '', date = ''
  try {
    time = new Intl.DateTimeFormat('zh-CN', { timeZone: c.tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(dt)
    date = new Intl.DateTimeFormat('zh-CN', { timeZone: c.tz, month: 'numeric', day: 'numeric', weekday: 'short' }).format(dt)
  } catch (e) { time = '--:--'; date = '' }
  return { ...c, time, date }
}))

// ======================================================
// 文档 / 笔记 / 便利贴
// ======================================================
const docSource = computed(() => {
  if (!props.node) return ''
  if (ck.value === 'doc') return String(d.value.body || '')
  return String(props.node.text || props.node.body || '')
})
const docStats = computed(() => {
  const s = docSource.value
  const chars = s.replace(/\s+/g, '').length
  const lines = s ? s.split(/\r?\n/) : []
  const paras = lines.filter((l) => l.trim() && !/^#{1,6}\s/.test(l)).length
  const headings = []
  lines.forEach((l, i) => {
    const m = l.match(/^(#{1,3})\s+(.+)$/)
    if (m) headings.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '').slice(0, 24), line: i })
  })
  return { chars, paras, headings, minutes: Math.max(chars ? 1 : 0, Math.round(chars / 400)) }
})
const fontStep = ref(1)
function changeFont(delta) {
  fontStep.value = Math.max(0.8, Math.min(1.5, +(fontStep.value + delta).toFixed(2)))
  emit('font-scale', fontStep.value)
}
function jumpHeading(h, idx) {
  try {
    const root = document.querySelector('.cdo-panel')
    if (!root) return
    const hs = root.querySelectorAll('.cdo-md h1, .cdo-md h2, .cdo-md h3, .cdo-md h4')
    if (hs && hs[idx]) { hs[idx].scrollIntoView({ block: 'start', behavior: 'smooth' }); return }
    const ta = root.querySelector('.cdo-doc')
    if (ta) {
      const totalLines = Math.max(1, ta.value.split('\n').length)
      const lineH = 24
      ta.scrollTop = Math.max(0, h.line * lineH - 20)
    }
  } catch (e) { /* ignore */ }
}
async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text || '')
    store.showToast((label || '内容') + '已复制')
  } catch (e) {
    store.showToast('复制失败，请手动选择文本')
  }
}
function exportMd() {
  try {
    const title = (props.node && props.node.title) || '未命名文档'
    const blob = new Blob([docSource.value || ''], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = title.replace(/[\\/:*?"<>|]/g, '_') + '.md'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    store.showToast('已导出 Markdown')
  } catch (e) { store.showToast('导出失败') }
}

// ======================================================
// 图片卡
// ======================================================
const imgSrc = computed(() => {
  if (!props.node || ck.value !== 'image') return ''
  if (d.value.src) return d.value.src
  const pid = d.value.photoId
  if (!pid) return ''
  const p = (store.live.photos || []).find((x) => x.id === pid)
  return (p && p.dataUrl) || ''
})
const imgMeta = ref({ w: 0, h: 0, size: 0, format: '' })
watch(imgSrc, (src) => {
  if (!src) { imgMeta.value = { w: 0, h: 0, size: 0, format: '' }; return }
  const m = /^data:image\/([a-z0-9+.-]+)/i.exec(src)
  imgMeta.value = { w: 0, h: 0, size: Math.round(src.length * 0.75), format: (m ? m[1] : '').toUpperCase() }
  const im = new Image()
  im.onload = () => { imgMeta.value = { ...imgMeta.value, w: im.naturalWidth, h: im.naturalHeight } }
  im.src = src
}, { immediate: true })
function fmtBytes(n) {
  if (!n) return '—'
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(2) + ' MB'
}
function gcd(a, b) { return b ? gcd(b, a % b) : a }
const imgRatio = computed(() => {
  const { w, h } = imgMeta.value
  if (!w || !h) return '—'
  const g = gcd(w, h)
  return Math.round(w / g) + ':' + Math.round(h / g)
})
function downloadImg() {
  if (!imgSrc.value) return
  const a = document.createElement('a')
  a.href = imgSrc.value
  const name = (d.value.name || props.node.title || '图片').replace(/\.[^.]+$/, '')
  a.download = name + '.' + (imgMeta.value.format || 'png').toLowerCase()
  document.body.appendChild(a); a.click(); a.remove()
  store.showToast('已开始下载')
}
function setAsWallpaper() {
  if (!imgSrc.value) { store.showToast('图片尚未加载'); return }
  store.setWallpaper(imgSrc.value)
  store.showToast('已设为全局壁纸')
}
const fitMode = computed(() => d.value.fit || 'cover')
function setFit(mode) {
  emit('patch', { fit: mode === 'contain' ? 'contain' : 'cover' })
  emit('img-op', { type: 'reset' })
}

// ======================================================
// 音频卡：播放列表 / 睡眠定时 / 快控
// ======================================================
const audioTracks = computed(() => {
  const arr = Array.isArray(d.value.tracks) ? d.value.tracks.filter((t) => t && t.src) : []
  if (arr.length) return arr
  return d.value.src ? [{ title: d.value.title || '音频', src: d.value.src }] : []
})
const activeIdx = ref(0)
watch(() => [props.node && props.node.id, d.value.activeIndex], () => { activeIdx.value = Number(d.value.activeIndex) || 0 }, { immediate: true })
const sleepMin = ref(0)
let sleepTimer = null
function setSleep(min) {
  if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null }
  sleepMin.value = min
  if (!min) return
  sleepTimer = setTimeout(() => {
    const btn = document.querySelector('.cdo-body .cb-audio__b--play')
    // 只有正在播放（按钮标题为「暂停」）时才点击暂停，避免反而开始播放
    if (btn && btn.getAttribute('title') === '暂停') btn.click()
    sleepMin.value = 0
    sleepTimer = null
    store.showToast('睡眠定时结束，已暂停播放')
  }, min * 60 * 1000)
  store.showToast(min + ' 分钟后暂停播放')
}
// 音频控制按钮在卡片中间组内依次为：上一首 / 播放暂停 / 下一首
function clickAudio(i) {
  const btns = document.querySelectorAll('.cdo-body .cb-audio__grp--mid .cb-audio__b')
  if (btns && btns[i]) btns[i].click()
}

// ======================================================
// 记录卡（实体）：属性与倒计时
// ======================================================
const entityType = computed(() => (props.node && props.node.entityRef && props.node.entityRef.type) || '')
const entityRec = computed(() => {
  void props.rev
  const ref = props.node && props.node.entityRef
  if (!ref || !ref.id) return null
  const pick = (arr) => (Array.isArray(arr) ? arr : []).find((x) => x && String(x.id) === String(ref.id) && !x.deletedAt)
  const dd = store.data
  if (ref.type === 'task') return pick(dd.tasks)
  if (ref.type === 'item') return pick(dd.items)
  if (ref.type === 'collection') return pick(dd.collections)
  if (ref.type === 'ledger') return pick(dd.ledger && dd.ledger.records)
  if (ref.type === 'memo') return pick(dd.memos)
  return null
})
const entityTypeLabel = computed(() => ({ task: '任务 / 待办', item: '物品', collection: '收藏', ledger: '记账', memo: '笔记' }[entityType.value] || '记录'))
const dueInfo = computed(() => {
  const r = entityRec.value
  const due = r && (r.dueDate || r.deadline)
  if (!due) return null
  const t = new Date(String(due).length <= 10 ? due + 'T23:59:59' : due).getTime()
  if (!Number.isFinite(t)) return null
  const diff = t - now.value
  const abs = Math.abs(diff)
  const days = Math.floor(abs / 86400000)
  const hours = Math.floor((abs % 86400000) / 3600000)
  let text = ''
  if (days > 0) text = days + ' 天' + (hours ? ' ' + hours + ' 小时' : '')
  else if (hours > 0) text = hours + ' 小时'
  else text = Math.max(1, Math.floor(abs / 60000)) + ' 分钟'
  return { date: String(due).slice(0, 16).replace('T', ' '), overdue: diff < 0, pct: null, text: diff < 0 ? '已逾期 ' + text : '还剩 ' + text }
})
const entityProps = computed(() => {
  const r = entityRec.value
  if (!r) return []
  const out = []
  if (entityType.value === 'task') {
    out.push({ k: '状态', v: r.status === 'done' || r.done ? '已完成' : '进行中' })
    if (r.priority) out.push({ k: '优先级', v: r.priority })
  } else if (entityType.value === 'item') {
    out.push({ k: '分类', v: r.category || '未分类' })
    out.push({ k: '数量', v: '× ' + (Number(r.count) || 1) })
    if (r.location) out.push({ k: '位置', v: r.location })
  } else if (entityType.value === 'collection') {
    if (r.category) out.push({ k: '分类', v: r.category })
    if (r.rating) out.push({ k: '评分', v: r.rating + ' / 5' })
  } else if (entityType.value === 'ledger') {
    out.push({ k: '金额', v: (r.type === 'income' ? '+' : '-') + ' ¥' + (r.amount ?? 0) })
    out.push({ k: '分类', v: r.category || '其他' })
    out.push({ k: '日期', v: r.date || '—' })
  }
  if (r.createdAt) out.push({ k: '创建', v: String(r.createdAt).slice(0, 10) })
  return out
})
const entityTags = computed(() => {
  const r = entityRec.value
  if (!r) return []
  if (Array.isArray(r.tags)) return r.tags.filter(Boolean)
  if (typeof r.tags === 'string') return r.tags.split(/[,，\s]+/).filter(Boolean)
  return []
})
function openEntityFull() {
  const ref = props.node && props.node.entityRef
  if (!ref) return
  const route = { task: '/tasks', item: '/backpack', collection: '/backpack', ledger: '/ledger', memo: '/notes', photo: '/album', location: '/map' }[ref.type] || '/'
  location.hash = '#' + route
  emit('close')
}
// v3.2.8 详情联动：不离开画布，直接就地预览关联实体
function openEntityPreview() {
  const ref = props.node && props.node.entityRef
  if (!ref) return
  emit('close')
  previewApi.open(ref.type, ref.id)
}
// 当前卡片绑定的实体（含文档卡绑笔记、图片卡绑照片），用于列出所有双向关联内容
const selfEntity = computed(() => {
  void props.rev
  const n = props.node
  if (!n) return null
  const r = n.entityRef
  if (r && r.type && r.id) return { type: r.type, id: String(r.id) }
  const dd = n.cardData || {}
  if (n.kind === 'card' && n.cardKind === 'doc' && dd.noteId) return { type: 'memo', id: String(dd.noteId) }
  if (n.kind === 'card' && n.cardKind === 'image' && dd.photoId) return { type: 'photo', id: String(dd.photoId) }
  return null
})
const relatedList = computed(() => {
  void props.rev
  if (!selfEntity.value) return []
  try { return store.relatedEntitiesFor(selfEntity.value.type, selfEntity.value.id) || [] } catch (e) { return [] }
})
function openRelated(r) {
  if (!r) return
  emit('close')
  previewApi.open(r.type, r.id)
}

// ---- 图片裁剪（v3.2.8）：结果写回卡片并同步相册照片 ----
// v3.2.10：裁剪前提示会替换相册原图（不可逆），替换前留时光机快照并同步缩略图/宽高
const cropOpen = ref(false)
async function onCropConfirm(dataUrl, info) {
  if (!props.node || !dataUrl) return
  const pid = d.value.photoId
  if (pid && store.updatePhoto) {
    const ok = await dialog.confirm({
      title: '替换原图',
      message: '裁剪结果会替换相册中的原图，且按原图分辨率重绘；替换后无法恢复原图，是否继续？',
      confirmText: '替换', danger: true
    })
    if (!ok) return
    try { if (store.snapshotTimeMachine) store.snapshotTimeMachine('裁剪图片前') } catch (e) { /* ignore */ }
    const patch = { dataUrl }
    if (info && info.width) { patch.width = info.width; patch.height = info.height }
    patch.thumb = await makeThumbFromDataUrl(dataUrl, 360)
    const r = store.updatePhoto(pid, patch)
    if (r && r.ok === false) { store.showToast(r.error || '裁剪保存失败'); return }
  }
  emit('patch', { src: dataUrl })
  cropOpen.value = false
  store.showToast(pid ? '已裁剪并替换原图' : '已裁剪并保存')
}

// ======================================================
// 面板卡：摘要与完整页面入口
// ======================================================
const panelKind = computed(() => (kind.value === 'panel' ? props.node.panelKind : ''))
const PANEL_INFO = {
  calendar: { label: '日历面板', desc: '月历与当日任务 / 待办 / 记账聚合', path: '/tasks', metric: () => (store.live.tasks || []).length + ' 条任务 · ' + (store.live.memos || []).length + ' 条笔记' },
  todo: { label: '待办面板', desc: '勾选与管理今日待办', path: '/tasks', metric: () => (store.live.tasks || []).length + ' 条待办' },
  album: { label: '相册预览', desc: '画布里的照片缩略图', path: '/album', metric: () => (store.live.photos || []).length + ' 张照片' },
  notes: { label: '笔记列表', desc: '最近编辑的笔记', path: '/notes', metric: () => (store.live.memos || []).length + ' 篇笔记' },
  ledger: { label: '记账面板', desc: '近期收支与消费结构', path: '/ledger', metric: () => (store.live.tasks ? '' : '') + ((store.data.ledger && store.data.ledger.records) || []).length + ' 条记录' },
  stats: { label: '数据可视化', desc: '任务完成率与近 7 天活跃', path: '/stats', metric: () => (store.live.tasks || []).length + ' 条任务 · ' + (store.live.locations || []).length + ' 个足迹' },
  map: { label: '足迹地图', desc: '瓦片地图上的全部足迹', path: '/map', metric: () => (store.live.locations || []).length + ' 个地点' },
  backpack: { label: '背包统计', desc: '物品与收藏概览', path: '/backpack', metric: () => ((store.live.items || []).length + (store.live.collections || []).length) + ' 件物品 / 收藏' },
  steam: { label: 'Steam 游戏库', desc: '已绑定账号的游戏统计', path: '/steam', metric: () => ((store.data.steam && store.data.steam.profile) ? '已绑定账号' : '未绑定账号') }
}
const panelInfo = computed(() => PANEL_INFO[panelKind.value] || null)
function openPanelFull() {
  if (!panelInfo.value) return
  location.hash = '#' + panelInfo.value.path
  emit('close')
}

// 类型标签（rail 顶部）
const railTitle = computed(() => {
  if (kind.value === 'panel') return '面板信息'
  if (kind.value === 'card') {
    if (ck.value === 'clock') return '时间工具'
    if (ck.value === 'image') return '图片信息'
    if (ck.value === 'audio') return '播放工具'
    if (ck.value === 'doc') return '文档工具'
    if (ck.value === 'entity') return '记录属性'
    return '卡片信息'
  }
  return '笔记工具'
})
const showDocTools = computed(() => (kind.value === 'card' && ck.value === 'doc') || kind.value === 'memo' || kind.value === 'note')
</script>

<template>
  <div v-if="node" class="cdr">
    <div class="cdr-head">{{ railTitle }}</div>

    <!-- 时间卡 -->
    <template v-if="ck === 'clock'">
      <div class="cdr-tabs">
        <button v-for="t in [['clock','时钟'],['countdown','倒计时'],['pomodoro','番茄钟'],['world','世界时钟']]" :key="t[0]"
          :class="{ on: clockTab === t[0] }" @click="clockTab = t[0]">{{ t[1] }}</button>
      </div>

      <div v-if="clockTab === 'clock'" class="cdr-card cdr-center">
        <div class="cdr-big">{{ localHMS }}</div>
        <div class="cdr-sub">{{ localDate }}</div>
        <div class="cdr-muted">24 小时制 · 本地时区</div>
      </div>

      <div v-else-if="clockTab === 'countdown'" class="cdr-card">
        <template v-if="dnTarget">
          <div class="cdr-ring-wrap">
            <svg viewBox="0 0 80 80" class="cdr-ring">
              <circle cx="40" cy="40" r="34" class="cdr-ring-bg" />
              <circle cx="40" cy="40" r="34" class="cdr-ring-fg" :style="{ strokeDasharray: 213.6, strokeDashoffset: 213.6 * (1 - dnPct / 100) }" />
            </svg>
            <div class="cdr-ring-mid">
              <b v-if="dnParts.d > 0">{{ dnParts.d }}<i>天</i></b>
              <span>{{ pad2(dnParts.h) }}:{{ pad2(dnParts.m) }}:{{ pad2(dnParts.s) }}</span>
            </div>
          </div>
          <div class="cdr-sub cdr-center">{{ dnRemain > 0 ? (cdPaused ? '已暂停' : '倒计时进行中 · 剩余 ' + dnPct + '%') : '时间到！' }}</div>
          <div class="cdr-row cdr-center">
            <button v-if="dnRunning && !cdPaused" class="cdr-btn" @click="pauseCd">暂停</button>
            <button v-if="cdPaused" class="cdr-btn primary" @click="resumeCd">继续</button>
            <button class="cdr-btn" @click="resetCd">重置</button>
          </div>
        </template>
        <template v-else>
          <div class="cdr-label">快捷开始</div>
          <div class="cdr-chips">
            <button v-for="m in [5,10,25,60]" :key="m" class="cdr-chip" @click="startCdQuick(m)">{{ m }} 分钟</button>
          </div>
          <div class="cdr-label">或指定目标时间</div>
          <div class="cdr-row">
            <input v-model="cdInput" type="datetime-local" class="cdr-input" aria-label="倒计时目标时间" />
            <button class="cdr-btn primary" @click="startCdInput">开始</button>
          </div>
          <div class="cdr-muted">倒计时由全局计时承载：关闭详情、切换页面或刷新后仍会继续，到点提示音与页面提醒。</div>
          <div class="cdr-row cdr-center" v-if="notifPerm === 'default'">
            <button class="cdr-btn" @click="enableNotify">开启系统通知提醒</button>
          </div>
          <div class="cdr-muted" v-else-if="notifPerm === 'granted'">系统通知已开启，到点会同时发送通知。</div>
        </template>
      </div>

      <div v-else-if="clockTab === 'pomodoro'" class="cdr-card cdr-center">
        <div class="cdr-pills">
          <span :class="{ on: pomoMode === 'focus' }">专注 25 分钟</span>
          <span :class="{ on: pomoMode === 'break' }">休息 5 分钟</span>
        </div>
        <div class="cdr-ring-wrap">
          <svg viewBox="0 0 80 80" class="cdr-ring">
            <circle cx="40" cy="40" r="34" class="cdr-ring-bg" />
            <circle cx="40" cy="40" r="34" :class="pomoMode === 'focus' ? 'cdr-ring-fg' : 'cdr-ring-fg break'" :style="{ strokeDasharray: 213.6, strokeDashoffset: 213.6 * (1 - pomoPct / 100) }" />
          </svg>
          <div class="cdr-ring-mid"><span class="cdr-pomo-t">{{ pomoText }}</span></div>
        </div>
        <div class="cdr-sub">{{ pomoMode === 'focus' ? '专注阶段' : '休息阶段' }} · 已完成 {{ pomoRounds }} 轮</div>
        <div class="cdr-row cdr-center">
          <button class="cdr-btn primary" @click="pomoToggle">{{ pomoRunning ? '暂停' : '开始' }}</button>
          <button class="cdr-btn" @click="pomoReset">重置</button>
        </div>
        <div class="cdr-muted">25 分钟专注 + 5 分钟休息，由全局计时承载：切换页面或刷新后继续，结束后提示音 + 页面提醒。</div>
        <div class="cdr-row cdr-center" v-if="notifPerm === 'default'">
          <button class="cdr-btn" @click="enableNotify">开启系统通知提醒</button>
        </div>
      </div>

      <div v-else class="cdr-card">
        <div v-for="c in worldTimes" :key="c.name" class="cdr-world-row">
          <span class="cdr-world-n">{{ c.name }}</span>
          <span class="cdr-world-t">{{ c.time }}</span>
          <span class="cdr-world-d">{{ c.date }}</span>
        </div>
        <div class="cdr-muted">按本地时区换算，每秒刷新。</div>
      </div>
    </template>

    <!-- 文档 / 笔记 / 便利贴 -->
    <template v-else-if="showDocTools">
      <div class="cdr-stats">
        <div class="cdr-stat"><b>{{ docStats.chars }}</b><span>字数</span></div>
        <div class="cdr-stat"><b>{{ docStats.minutes }}</b><span>预计阅读(分)</span></div>
        <div class="cdr-stat"><b>{{ docStats.paras }}</b><span>段落</span></div>
        <div class="cdr-stat"><b>{{ docStats.headings.length }}</b><span>标题</span></div>
      </div>
      <div class="cdr-label">阅读字号</div>
      <div class="cdr-row">
        <button class="cdr-btn" title="缩小字号" @click="changeFont(-0.1)">A-</button>
        <button class="cdr-btn" title="默认字号" @click="changeFont(1)">A</button>
        <button class="cdr-btn" title="放大字号" @click="changeFont(0.1)">A+</button>
        <span class="cdr-muted" style="margin-left:auto">{{ Math.round(fontStep * 100) }}%</span>
      </div>
      <div v-if="docStats.headings.length" class="cdr-toc">
        <div class="cdr-label">目录大纲</div>
        <button v-for="(h, i) in docStats.headings" :key="i" class="cdr-toc-item" :style="{ paddingLeft: (h.level - 1) * 12 + 8 + 'px' }"
          @click="jumpHeading(h, i)">{{ h.text }}</button>
      </div>
      <div class="cdr-label">快捷操作</div>
      <div class="cdr-row cdr-wrap">
        <button class="cdr-btn" @click="copyText(docSource, '全文')">复制全文</button>
        <button class="cdr-btn" @click="exportMd">导出 .md</button>
      </div>
    </template>

    <!-- 图片卡 -->
    <template v-else-if="ck === 'image'">
      <div v-if="imgSrc" class="cdr-card">
        <div class="cdr-kv"><span>分辨率</span><b>{{ imgMeta.w || '—' }} × {{ imgMeta.h || '—' }}</b></div>
        <div class="cdr-kv"><span>宽高比</span><b>{{ imgRatio }}</b></div>
        <div class="cdr-kv"><span>文件大小</span><b>{{ fmtBytes(imgMeta.size) }}</b></div>
        <div class="cdr-kv"><span>格式</span><b>{{ imgMeta.format || '—' }}</b></div>
      </div>
      <div v-else class="cdr-card cdr-muted">还没有图片，可在主区拖入或上传。</div>
      <div class="cdr-label">显示方式</div>
      <div class="cdr-row">
        <button class="cdr-btn" :class="{ primary: fitMode === 'contain' }" @click="setFit('contain')">完整显示</button>
        <button class="cdr-btn" :class="{ primary: fitMode === 'cover' }" @click="setFit('cover')">填满裁切</button>
      </div>
      <div class="cdr-label">缩放与旋转</div>
      <div class="cdr-row cdr-wrap">
        <button class="cdr-btn" @click="emit('img-op', { type: 'zoom', value: -0.2 })">－</button>
        <button class="cdr-btn" @click="emit('img-op', { type: 'zoom', value: 0.2 })">＋</button>
        <button class="cdr-btn" @click="emit('img-op', { type: 'rotate', value: -90 })">↺ 90°</button>
        <button class="cdr-btn" @click="emit('img-op', { type: 'rotate', value: 90 })">↻ 90°</button>
        <button class="cdr-btn" @click="emit('img-op', { type: 'reset' })">重置视图</button>
      </div>
      <div class="cdr-label">操作</div>
      <div class="cdr-row cdr-wrap">
        <button class="cdr-btn" :disabled="!imgSrc" @click="cropOpen = true">裁剪图片</button>
        <button class="cdr-btn" :disabled="!imgSrc" @click="downloadImg">下载图片</button>
        <button class="cdr-btn" :disabled="!imgSrc" @click="setAsWallpaper">设为壁纸</button>
      </div>
    </template>

    <!-- 音乐卡 -->
    <template v-else-if="ck === 'audio'">
      <div class="cdr-card">
        <div class="cdr-kv"><span>曲目数量</span><b>{{ audioTracks.length }} 首</b></div>
        <div class="cdr-kv"><span>当前曲目</span><b>{{ (audioTracks[activeIdx] || {}).title || '未选择' }}</b></div>
      </div>
      <div v-if="audioTracks.length" class="cdr-tracklist">
        <button v-for="(t, i) in audioTracks.slice(0, 8)" :key="i" class="cdr-track" :class="{ on: i === activeIdx }">{{ i + 1 }}. {{ t.title || '曲目 ' + (i + 1) }}</button>
      </div>
      <div class="cdr-label">播放控制</div>
      <div class="cdr-row">
        <button class="cdr-btn" @click="clickAudio(0)">上一首</button>
        <button class="cdr-btn primary" @click="clickAudio(1)">播放 / 暂停</button>
        <button class="cdr-btn" @click="clickAudio(2)">下一首</button>
      </div>
      <div class="cdr-label">睡眠定时</div>
      <div class="cdr-chips">
        <button v-for="m in [15,30,60]" :key="m" class="cdr-chip" :class="{ on: sleepMin === m }" @click="setSleep(m)">{{ m }} 分钟</button>
        <button class="cdr-chip" :class="{ on: sleepMin === 0 }" @click="setSleep(0)">关闭</button>
      </div>
      <div class="cdr-muted">{{ sleepMin ? sleepMin + ' 分钟后自动暂停播放' : '到点自动暂停当前播放' }}</div>
      <div class="cdr-row">
        <button class="cdr-btn" @click="emit('close'); location.hash = '#/music'">打开音乐页</button>
      </div>
    </template>

    <!-- 记录卡（实体） -->
    <template v-else-if="ck === 'entity'">
      <template v-if="entityRec">
        <div class="cdr-card">
          <div class="cdr-kv"><span>类型</span><b>{{ entityTypeLabel }}</b></div>
          <div v-for="p in entityProps" :key="p.k" class="cdr-kv"><span>{{ p.k }}</span><b>{{ p.v }}</b></div>
          <div v-if="dueInfo" class="cdr-kv"><span>截止 {{ dueInfo.date }}</span><b :class="{ overdue: dueInfo.overdue }">{{ dueInfo.text }}</b></div>
        </div>
        <template v-if="entityTags.length">
          <div class="cdr-label">标签</div>
          <div class="cdr-chips">
            <span v-for="t in entityTags" :key="t" class="cdr-tag">{{ t }}</span>
          </div>
        </template>
        <div class="cdr-row cdr-wrap">
          <button class="cdr-btn" @click="copyText(entityRec.title || entityRec.name || '', '标题')">复制标题</button>
          <button class="cdr-btn primary" @click="openEntityPreview">就地预览</button>
          <button class="cdr-btn" @click="openEntityFull">打开完整页面</button>
        </div>
      </template>
      <div v-else class="cdr-card cdr-muted">关联的记录已删除，可在卡片设置里重新绑定。</div>
    </template>

    <!-- 面板卡 -->
    <template v-else-if="kind === 'panel' && panelInfo">
      <div class="cdr-card">
        <div class="cdr-kv"><span>面板</span><b>{{ panelInfo.label }}</b></div>
        <div class="cdr-kv"><span>当前概况</span><b>{{ panelInfo.metric() }}</b></div>
      </div>
      <div class="cdr-muted">{{ panelInfo.desc }}</div>
      <div class="cdr-row">
        <button class="cdr-btn primary" @click="openPanelFull">打开完整页面 →</button>
      </div>
    </template>

    <template v-else>
      <div class="cdr-card cdr-muted">双击画布卡片可在此放大查看；当前类型暂无额外工具。</div>
    </template>

    <!-- 关联内容（v3.2.8）：任何绑定了实体的卡片都能就地去预览关联条目 -->
    <template v-if="relatedList.length">
      <div class="cdr-label">关联内容（{{ relatedList.length }}）</div>
      <div class="cdr-rel-list">
        <button v-for="(r, i) in relatedList.slice(0, 8)" :key="i" class="cdr-rel" :title="'预览：' + r.title" @click="openRelated(r)">
          <span class="cdr-rel-t">{{ r.title }}</span>
          <span class="cdr-rel-d">{{ r.dir === 'out' ? '→' : '←' }}</span>
        </button>
      </div>
    </template>

    <ImageCropModal :open="cropOpen" :src="imgSrc" title="裁剪图片" @close="cropOpen = false" @confirm="onCropConfirm" />
  </div>
</template>

<style scoped>
.cdr { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.cdr-head { font-size: 11px; font-weight: 800; letter-spacing: .6px; color: var(--eo-ink-soft, #86868B); }
.cdr-card { background: rgba(255,255,255,.72); border: 1px solid rgba(44,44,44,.08); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.cdr-tabs { display: flex; flex-wrap: wrap; gap: 4px; background: rgba(44,44,44,.05); padding: 3px; border-radius: 10px; }
.cdr-tabs button { flex: 1; min-width: 56px; border: 0; background: transparent; font: inherit; font-size: 11.5px; font-weight: 600; color: var(--eo-ink-soft, #777); padding: 6px 4px; border-radius: 8px; cursor: pointer; }
.cdr-tabs button.on { background: #fff; color: var(--eo-primary, #2C2C2C); box-shadow: 0 1px 4px rgba(0,0,0,.08); }
.cdr-center { align-items: center; text-align: center; }
.cdr-big { font-size: 26px; font-weight: 800; letter-spacing: .5px; color: var(--eo-ink, #2C2C2C); font-variant-numeric: tabular-nums; }
.cdr-sub { font-size: 12px; color: var(--eo-ink, #4B4B4B); font-weight: 600; }
.cdr-muted { font-size: 11px; line-height: 1.5; color: var(--eo-ink-soft, #86868B); }
.cdr-label { font-size: 11px; font-weight: 700; color: var(--eo-ink-soft, #86868B); margin-top: 2px; }
.cdr-row { display: flex; align-items: center; gap: 6px; }
.cdr-wrap { flex-wrap: wrap; }
.cdr-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cdr-chip { border: 1px solid rgba(44,44,44,.12); background: rgba(255,255,255,.8); color: var(--eo-ink, #2C2C2C); font: inherit; font-size: 11.5px; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer; }
.cdr-chip.on, .cdr-chip:hover { border-color: var(--eo-primary, #2C2C2C); }
.cdr-btn { display: inline-flex; align-items: center; gap: 4px; border: 1px solid rgba(44,44,44,.12); background: rgba(255,255,255,.82); color: var(--eo-ink, #2C2C2C); font: inherit; font-size: 11.5px; font-weight: 600; padding: 6px 10px; border-radius: 9px; cursor: pointer; }
.cdr-btn:hover:not(:disabled) { background: #fff; border-color: rgba(44,44,44,.24); }
.cdr-btn:disabled { opacity: .45; cursor: not-allowed; }
.cdr-btn.primary { background: var(--eo-primary, #2C2C2C); color: #fff; border-color: transparent; }
.cdr-input { flex: 1; min-width: 0; border: 1px solid rgba(44,44,44,.14); border-radius: 9px; padding: 6px 8px; background: rgba(255,255,255,.9); font: inherit; font-size: 11.5px; color: var(--eo-ink, #2C2C2C); }
.cdr-ring-wrap { position: relative; width: 118px; height: 118px; margin: 2px auto; }
.cdr-ring { width: 100%; height: 100%; transform: rotate(-90deg); }
.cdr-ring circle { fill: none; stroke-width: 6; }
.cdr-ring-bg { stroke: rgba(44,44,44,.1); }
.cdr-ring-fg { stroke: var(--eo-primary, #2C2C2C); stroke-linecap: round; transition: stroke-dashoffset .35s linear; }
.cdr-ring-fg.break { stroke: #79B596; }
.cdr-ring-mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-variant-numeric: tabular-nums; }
.cdr-ring-mid b { font-size: 20px; font-weight: 800; color: var(--eo-ink, #2C2C2C); }
.cdr-ring-mid b i { font-size: 10px; font-style: normal; margin-left: 2px; font-weight: 600; }
.cdr-ring-mid span { font-size: 12px; font-weight: 700; color: var(--eo-ink-soft, #666); }
.cdr-pomo-t { font-size: 20px !important; color: var(--eo-ink, #2C2C2C) !important; }
.cdr-pills { display: flex; gap: 6px; }
.cdr-pills span { font-size: 10.5px; font-weight: 600; padding: 3px 8px; border-radius: 999px; background: rgba(44,44,44,.06); color: var(--eo-ink-soft, #777); }
.cdr-pills span.on { background: var(--eo-primary, #2C2C2C); color: #fff; }
.cdr-world-row { display: grid; grid-template-columns: 52px 1fr auto; align-items: baseline; gap: 6px; padding: 4px 0; border-bottom: 1px dashed rgba(44,44,44,.08); }
.cdr-world-row:last-of-type { border-bottom: 0; }
.cdr-world-n { font-size: 12px; font-weight: 700; color: var(--eo-ink, #2C2C2C); }
.cdr-world-t { font-size: 15px; font-weight: 800; font-variant-numeric: tabular-nums; color: var(--eo-ink, #2C2C2C); }
.cdr-world-d { font-size: 10.5px; color: var(--eo-ink-soft, #86868B); }
.cdr-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.cdr-stat { background: rgba(255,255,255,.72); border: 1px solid rgba(44,44,44,.08); border-radius: 11px; padding: 8px 9px; display: flex; flex-direction: column; gap: 1px; }
.cdr-stat b { font-size: 17px; font-weight: 800; color: var(--eo-ink, #2C2C2C); font-variant-numeric: tabular-nums; }
.cdr-stat span { font-size: 10px; color: var(--eo-ink-soft, #86868B); }
.cdr-toc { display: flex; flex-direction: column; gap: 2px; max-height: 150px; overflow: auto; }
.cdr-toc-item { border: 0; background: transparent; text-align: left; font: inherit; font-size: 11.5px; color: var(--eo-ink, #3A3A3A); padding: 4px 8px; border-radius: 7px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cdr-toc-item:hover { background: rgba(44,44,44,.07); }
.cdr-kv { display: flex; justify-content: space-between; gap: 8px; font-size: 11.5px; align-items: baseline; }
.cdr-kv span { color: var(--eo-ink-soft, #86868B); flex: none; }
.cdr-kv b { color: var(--eo-ink, #2C2C2C); font-weight: 600; text-align: right; word-break: break-word; }
.cdr-kv b.overdue { color: #C25A4A; }
.cdr-tag { font-size: 10.5px; padding: 3px 8px; border-radius: 999px; background: rgba(44,44,44,.06); color: var(--eo-ink-soft, #666); }
.cdr-tracklist { display: flex; flex-direction: column; gap: 2px; max-height: 150px; overflow: auto; }
.cdr-track { border: 0; background: transparent; text-align: left; font: inherit; font-size: 11.5px; padding: 5px 8px; border-radius: 7px; color: var(--eo-ink-soft, #666); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cdr-track.on { background: rgba(44,44,44,.07); color: var(--eo-ink, #2C2C2C); font-weight: 700; }
.cdr-rel-list { display: flex; flex-direction: column; gap: 4px; }
.cdr-rel { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; text-align: left; border: 1px solid rgba(44,44,44,.1); background: rgba(255,255,255,.7); color: var(--eo-ink, #2C2C2C); font: inherit; font-size: 11.5px; font-weight: 600; padding: 7px 10px; border-radius: 10px; cursor: pointer; }
.cdr-rel:hover { background: #fff; border-color: rgba(44,44,44,.24); }
.cdr-rel-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cdr-rel-d { flex: none; color: var(--eo-ink-soft, #86868B); font-weight: 700; }
</style>
