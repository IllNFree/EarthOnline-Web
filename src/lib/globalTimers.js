// ===== 全局计时服务（v3.2.8）=====
// 倒计时与番茄钟不再绑定卡片详情：离开详情、切换路由、刷新页面后仍按截止时间继续运行。
// 到点统一触发提示音 + Toast + 浏览器系统通知（已授权时），并通知订阅方。
import { reactive } from 'vue'

const LS_KEY = 'eo:global_timers_v1'
const FIRED_KEY = 'eo:timer_fired_v1'
export const POMO_FOCUS_SEC = 25 * 60
export const POMO_BREAK_SEC = 5 * 60

export const timerState = reactive({
  // { nodeId, title, at(ms 截止时间), total(ms), paused, remain(秒，仅暂停时有效) }
  countdowns: [],
  // 番茄钟：endAt 为截止时间，暂停时用 remain 秒记录剩余
  pomo: { running: false, mode: 'focus', endAt: 0, remain: POMO_FOCUS_SEC, rounds: 0 },
  now: Date.now()
})

let started = false
let intervalId = null
let toastFn = null
const fireListeners = new Set()
let firedSet = new Set()

function loadFired() {
  firedSet = new Set()
  try {
    const arr = JSON.parse(localStorage.getItem(FIRED_KEY) || '[]')
    if (Array.isArray(arr)) firedSet = new Set(arr.filter((x) => typeof x === 'string'))
  } catch (e) { /* 忽略损坏缓存 */ }
}
function markFired(key) {
  firedSet.add(key)
  try {
    const arr = Array.from(firedSet)
    while (arr.length > 240) {
      const old = arr.shift()
      firedSet.delete(old)
    }
    localStorage.setItem(FIRED_KEY, JSON.stringify(arr))
  } catch (e) { /* 忽略写入失败 */ }
}

function loadAll() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null')
    if (raw && Array.isArray(raw.countdowns)) {
      timerState.countdowns = raw.countdowns
        .filter((c) => c && typeof c === 'object' && c.nodeId)
        .map((c) => ({
          nodeId: String(c.nodeId),
          title: String(c.title || '倒计时'),
          at: Number(c.at) || 0,
          total: Number(c.total) || 0,
          paused: !!c.paused,
          remain: Number(c.remain) || 0
        }))
    }
    if (raw && raw.pomo && typeof raw.pomo === 'object') {
      const p = raw.pomo
      timerState.pomo.running = !!p.running
      timerState.pomo.mode = p.mode === 'break' ? 'break' : 'focus'
      timerState.pomo.endAt = Number(p.endAt) || 0
      timerState.pomo.remain = Number.isFinite(Number(p.remain)) ? Math.max(0, Number(p.remain)) : POMO_FOCUS_SEC
      timerState.pomo.rounds = Math.max(0, Number(p.rounds) || 0)
    }
  } catch (e) { /* 损坏数据回落默认值 */ }
}
function saveAll() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      countdowns: timerState.countdowns,
      pomo: timerState.pomo
    }))
  } catch (e) { /* 忽略写入失败 */ }
}

// ---------- 提示音（WebAudio，无外部资源） ----------
export function beep(times = 2) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    const ac = new AC()
    for (let i = 0; i < times; i++) {
      const o = ac.createOscillator()
      const g = ac.createGain()
      o.type = 'sine'
      o.frequency.value = 880
      o.connect(g); g.connect(ac.destination)
      const t0 = ac.currentTime + i * 0.28
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22)
      o.start(t0); o.stop(t0 + 0.24)
    }
    setTimeout(() => { try { ac.close() } catch (e) {} }, times * 300 + 500)
  } catch (e) { /* 静默 */ }
}

// ---------- 系统通知 ----------
export function notifyPermission() {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}
export async function requestNotifyPermission() {
  if (typeof Notification === 'undefined') return 'unsupported'
  try { return await Notification.requestPermission() } catch (e) { return 'denied' }
}
export function notifySystem(title, body) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const n = new Notification(title || '地球Online', { body: body || '', tag: 'eo-timer-' + Date.now() })
    n.onclick = () => { try { window.focus() } catch (e) {} n.close() }
  } catch (e) { /* 静默 */ }
}

export function onTimerFire(fn) {
  if (typeof fn !== 'function') return () => {}
  fireListeners.add(fn)
  return () => fireListeners.delete(fn)
}

function fire(kind, payload) {
  if (kind === 'countdown') {
    beep(3)
    const title = (payload && payload.title) || '倒计时'
    notifySystem('倒计时结束', title + ' 已到时间')
    if (toastFn) toastFn('倒计时结束：' + title)
  } else if (kind === 'pomo-focus') {
    beep(2)
    notifySystem('番茄钟 · 专注结束', '休息 5 分钟，起身活动一下')
    if (toastFn) toastFn('番茄钟专注结束，休息 5 分钟')
  } else if (kind === 'pomo-break') {
    beep(2)
    notifySystem('番茄钟 · 休息结束', '开始下一轮 25 分钟专注')
    if (toastFn) toastFn('番茄钟休息结束，开始下一轮专注')
  }
  fireListeners.forEach((fn) => { try { fn(kind, payload || {}) } catch (e) { /* 忽略订阅方异常 */ } })
}

function tick() {
  const now = Date.now()
  timerState.now = now
  const pending = []
  let dirty = false

  timerState.countdowns.forEach((c) => {
    if (!c.at || c.paused) return
    if (now >= c.at) {
      const k = 'c:' + c.nodeId + ':' + c.at
      if (!firedSet.has(k)) {
        markFired(k)
        pending.push({ kind: 'countdown', payload: { nodeId: c.nodeId, title: c.title } })
      }
    }
  })

  const p = timerState.pomo
  if (p.running && p.endAt && now >= p.endAt) {
    const k = 'p:' + p.endAt + ':' + p.mode
    if (!firedSet.has(k)) {
      markFired(k)
      pending.push({ kind: p.mode === 'focus' ? 'pomo-focus' : 'pomo-break', payload: {} })
    }
    if (p.mode === 'focus') p.rounds = (Number(p.rounds) || 0) + 1
    p.mode = p.mode === 'focus' ? 'break' : 'focus'
    p.remain = p.mode === 'focus' ? POMO_FOCUS_SEC : POMO_BREAK_SEC
    p.running = false
    p.endAt = 0
    dirty = true
  }
  if (dirty) saveAll()
  pending.forEach((f) => fire(f.kind, f.payload))
}

export function initGlobalTimers(opts) {
  toastFn = opts && typeof opts.onFire === 'function' ? opts.onFire : toastFn
  if (!started) {
    started = true
    loadAll()
    loadFired()
    intervalId = setInterval(tick, 1000)
  }
  tick()
  return () => {
    if (intervalId) clearInterval(intervalId)
    intervalId = null
    started = false
  }
}

// ---------- 倒计时 API ----------
export function countdownFor(nodeId) {
  return timerState.countdowns.find((c) => c.nodeId === String(nodeId)) || null
}
export function registerCountdown(opts) {
  const o = opts || {}
  if (!o.nodeId) return
  const id = String(o.nodeId)
  const at = Number(o.at) || 0
  const total = Number(o.total) || 0
  const paused = !!o.paused
  const remain = Number(o.remain) || 0
  let e = countdownFor(id)
  if (e) {
    Object.assign(e, { title: o.title || e.title || '倒计时', at, total: total || e.total, paused, remain })
  } else {
    e = { nodeId: id, title: o.title || '倒计时', at, total, paused, remain }
    timerState.countdowns.push(e)
  }
  saveAll()
}
export function pauseCountdown(nodeId) {
  const e = countdownFor(nodeId)
  if (!e || e.paused) return
  e.remain = Math.max(0, Math.round((e.at - Date.now()) / 1000))
  e.paused = true
  saveAll()
}
export function removeCountdown(nodeId) {
  const i = timerState.countdowns.findIndex((c) => c.nodeId === String(nodeId))
  if (i >= 0) {
    timerState.countdowns.splice(i, 1)
    saveAll()
  }
}
export function countdownRemainMs(c) {
  if (!c) return 0
  if (c.paused) return Math.max(0, c.remain * 1000)
  if (!c.at) return 0
  return Math.max(0, c.at - timerState.now)
}

// ---------- 番茄钟 API ----------
export function pomoStart() {
  const p = timerState.pomo
  if (p.running) return
  if (!p.remain || p.remain <= 0) p.remain = p.mode === 'focus' ? POMO_FOCUS_SEC : POMO_BREAK_SEC
  p.endAt = Date.now() + p.remain * 1000
  p.running = true
  saveAll()
}
export function pomoPause() {
  const p = timerState.pomo
  if (!p.running) return
  p.remain = Math.max(0, Math.round((p.endAt - Date.now()) / 1000))
  p.running = false
  p.endAt = 0
  saveAll()
}
export function pomoToggle() {
  if (timerState.pomo.running) pomoPause()
  else pomoStart()
}
export function pomoReset() {
  const p = timerState.pomo
  p.running = false
  p.mode = 'focus'
  p.endAt = 0
  p.remain = POMO_FOCUS_SEC
  p.rounds = 0
  saveAll()
}
export function pomoRemainSec() {
  const p = timerState.pomo
  if (!p.running) return Math.max(0, Math.round(p.remain || 0))
  return Math.max(0, Math.ceil((p.endAt - timerState.now) / 1000))
}

export default {
  timerState, initGlobalTimers, onTimerFire, beep, notifySystem, notifyPermission,
  requestNotifyPermission, registerCountdown, pauseCountdown, removeCountdown, countdownFor,
  countdownRemainMs, pomoStart, pomoPause, pomoToggle, pomoReset, pomoRemainSec,
  POMO_FOCUS_SEC, POMO_BREAK_SEC
}
