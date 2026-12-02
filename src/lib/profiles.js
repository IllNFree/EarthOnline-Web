// ===== 本地多档案（地球Online 档案）注册表 =====
// 与 Steam 多账号、云端账号隔离配套：
//   · 默认档案 id = 'default'，沿用旧存档键 earth_data —— 升级零迁移、零数据风险；
//   · 新建档案写 eo_state:<id>，图片二进制加 profile:<id>| 前缀，互不可见；
//   · 删除为软删除，保留 30 天可恢复，过期后物理清理（默认档案不可删除）。
import { STORAGE_KEY } from './model.js'
import { purgeProfileStorage } from './storage.js'

const REG_KEY = 'eo_profiles_v1'
export const KEEP_DAYS = 30
const DEFAULT_ID = 'default'

function readReg() {
  try {
    const r = JSON.parse(localStorage.getItem(REG_KEY) || 'null')
    if (r && Array.isArray(r.profiles)) return r
  } catch (e) { /* ignore */ }
  return null
}
function writeReg(reg) {
  try { localStorage.setItem(REG_KEY, JSON.stringify(reg)) } catch (e) { /* 隐私模式忽略 */ }
  try { localStorage.setItem('eo_profile_active', reg.activeId || DEFAULT_ID) } catch (e) { /* ignore */ }
  return reg
}

export function profileStorageKey(id) {
  return id === DEFAULT_ID ? STORAGE_KEY : 'eo_state:' + id
}
export function profileMediaTag(id) {
  return id === DEFAULT_ID ? '' : 'profile:' + id + '|'
}

/** 首次运行创建注册表；顺带清理超期软删除档案、修正失效的 activeId */
export function ensureRegistry() {
  let reg = readReg()
  let created = false
  if (!reg) {
    reg = {
      activeId: DEFAULT_ID,
      profiles: [{ id: DEFAULT_ID, name: '默认档案', createdAt: new Date().toISOString(), deletedAt: null }]
    }
    writeReg(reg)
    created = true
  }
  const cut = Date.now() - KEEP_DAYS * 86400000
  const expired = reg.profiles.filter((p) => p.deletedAt && new Date(p.deletedAt).getTime() < cut)
  if (expired.length) {
    reg.profiles = reg.profiles.filter((p) => !expired.includes(p))
    writeReg(reg)
    expired.forEach((p) => { purgeProfileStorage(profileStorageKey(p.id), profileMediaTag(p.id)).catch(() => null) })
  }
  if (!reg.profiles.some((p) => p.id === reg.activeId && !p.deletedAt)) {
    const first = reg.profiles.find((p) => !p.deletedAt)
    reg.activeId = first ? first.id : DEFAULT_ID
    writeReg(reg)
  }
  try { localStorage.setItem('eo_profile_active', reg.activeId) } catch (e) { /* ignore */ }
  return { activeId: reg.activeId, profiles: reg.profiles.slice(), created }
}

export function listProfiles(includeDeleted) {
  const reg = ensureRegistry()
  return reg.profiles
    .filter((p) => includeDeleted || !p.deletedAt)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
}

export function getActiveProfileId() {
  return ensureRegistry().activeId
}

export function setActiveProfile(id) {
  const reg = ensureRegistry()
  if (!reg.profiles.some((p) => p.id === id && !p.deletedAt)) return false
  reg.activeId = id
  writeReg(reg)
  return true
}

export function createProfile(name) {
  const reg = ensureRegistry()
  const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const p = {
    id,
    name: String(name || '').trim() || ('档案 ' + (reg.profiles.filter((x) => !x.deletedAt).length + 1)),
    createdAt: new Date().toISOString(),
    deletedAt: null
  }
  reg.profiles.push(p)
  writeReg(reg)
  return p
}

export function renameProfile(id, name) {
  const reg = ensureRegistry()
  const p = reg.profiles.find((x) => x.id === id)
  const n = String(name || '').trim()
  if (!p || !n || p.id === DEFAULT_ID && !n) return false
  p.name = n
  writeReg(reg)
  return true
}

/** 软删除：保留 30 天。默认档案与当前档案不可删除 */
export function softDeleteProfile(id) {
  if (id === DEFAULT_ID) return { ok: false, error: '默认档案不可删除' }
  const reg = ensureRegistry()
  if (id === reg.activeId) return { ok: false, error: '请先切换到其他档案再删除' }
  const p = reg.profiles.find((x) => x.id === id && !x.deletedAt)
  if (!p) return { ok: false, error: '档案不存在' }
  p.deletedAt = new Date().toISOString()
  writeReg(reg)
  return { ok: true, profile: p }
}

export function restoreProfile(id) {
  const reg = ensureRegistry()
  const p = reg.profiles.find((x) => x.id === id && x.deletedAt)
  if (!p) return { ok: false, error: '没有可恢复的档案' }
  const cut = Date.now() - KEEP_DAYS * 86400000
  if (new Date(p.deletedAt).getTime() < cut) return { ok: false, error: '已超过 30 天保留期' }
  p.deletedAt = null
  writeReg(reg)
  return { ok: true, profile: p }
}

/** 距永久删除还剩几天（用于界面提示） */
export function daysLeft(p) {
  if (!p || !p.deletedAt) return null
  const ms = new Date(p.deletedAt).getTime() + KEEP_DAYS * 86400000 - Date.now()
  return Math.max(0, Math.ceil(ms / 86400000))
}
