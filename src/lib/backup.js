// ===== 备份 / 导入（保持 fileMetaJson 跨端契约） =====
// Web 端附件以 dataURL 内联存储；导出时映射为 fileMetaJson 便于其他端还原。
// v3.2.8：备份带格式版本与条目计数；导入前先 inspectBackup 校验，损坏/版本过高直接拒绝。
import { APP_INFO } from './model.js'

// 当前备份格式版本：v1（无 meta）→ v2（带 meta 计数与 appVersion），导入向下兼容 v1
export const BACKUP_FORMAT_VERSION = 2

// 从 state 中抽取内联附件（dataURL 形式），生成 fileMetaJson
function collectAttachments(state) {
  const atts = []
  const push = (id, dataUrl) => {
    if (!dataUrl || !String(dataUrl).startsWith('data:')) return
    const mime = (dataUrl.split(';')[0] || 'data:').replace('data:', '') || 'application/octet-stream'
    atts.push({ id, mime, dataUrl })
  }
  ;(state.items || []).forEach((i) => push('item:' + i.id, i.cover))
  ;(state.collections || []).forEach((c) => push('col:' + c.id, c.cover))
  if (state.profile && state.profile.avatarData) push('avatar', state.profile.avatarData)
  return atts
}

function liveCount(arr) {
  return (Array.isArray(arr) ? arr : []).filter((x) => x && !x.deletedAt).length
}
export function countBackupState(state) {
  const st = state || {}
  return {
    tasks: liveCount(st.tasks),
    memos: liveCount(st.memos),
    items: liveCount(st.items),
    collections: liveCount(st.collections),
    locations: liveCount(st.locations),
    photos: liveCount(st.photos),
    ledger: liveCount(st.ledger && st.ledger.records),
    plugins: Array.isArray(st.plugins) ? st.plugins.length : 0
  }
}
export function formatBackupCounts(counts) {
  const c = counts || {}
  const parts = []
  if (c.tasks) parts.push('任务 ' + c.tasks)
  if (c.memos) parts.push('笔记 ' + c.memos)
  if (c.items) parts.push('物品 ' + c.items)
  if (c.collections) parts.push('收藏 ' + c.collections)
  if (c.locations) parts.push('足迹 ' + c.locations)
  if (c.photos) parts.push('照片 ' + c.photos)
  if (c.ledger) parts.push('账目 ' + c.ledger)
  return parts.length ? parts.join(' · ') : '没有可识别的条目'
}

// 本地演示数据（id 以 demo- 开头，仅 localhost 可见）不进备份 / WebDAV 同步
function isDemoRec(x) { return !!(x && typeof x.id === 'string' && x.id.startsWith('demo-')) }
function withoutDemo(state) {
  if (!state || typeof state !== 'object') return state
  const copy = { ...state }
  ;['tasks', 'memos', 'items', 'collections', 'locations', 'photos'].forEach((k) => {
    if (Array.isArray(copy[k])) copy[k] = copy[k].filter((x) => !isDemoRec(x))
  })
  if (copy.ledger && typeof copy.ledger === 'object' && Array.isArray(copy.ledger.records)) {
    copy.ledger = { ...copy.ledger, records: copy.ledger.records.filter((x) => !isDemoRec(x)) }
  }
  if (copy.blog && typeof copy.blog === 'object') {
    copy.blog = {
      ...copy.blog,
      posts: Array.isArray(copy.blog.posts) ? copy.blog.posts.filter((x) => !isDemoRec(x)) : [],
      links: Array.isArray(copy.blog.links) ? copy.blog.links.filter((x) => !isDemoRec(x)) : []
    }
  }
  return copy
}

// v3.2.0：去除存档中的敏感凭据（AI / Steam API Key），用于导出备份默认脱敏
// 保留其余配置（baseUrl / model / steamId / proxy 等），不影响恢复后的常规使用
export function stripSecrets(state) {
  const copy = JSON.parse(JSON.stringify(state || {}))
  if (copy.aiConfig && typeof copy.aiConfig === 'object') copy.aiConfig.apiKey = ''
  if (copy.steam && typeof copy.steam === 'object') copy.steam.apiKey = ''
  if (Array.isArray(copy.steamAccounts)) {
    copy.steamAccounts.forEach((a) => { if (a && typeof a === 'object') a.apiKey = '' })
  }
  return copy
}

export function buildBackup(state, opts = {}) {
  // 默认不含凭据（分享导出文件不泄露 Key）；WebDAV 同步等显式传 { includeSecrets: true }
  const includeSecrets = opts.includeSecrets === true
  const clean = includeSecrets ? withoutDemo(state) : stripSecrets(withoutDemo(state))
  const attachments = collectAttachments(clean)
  const fileMetaJson = {}
  attachments.forEach((a) => { fileMetaJson[a.id] = { mime: a.mime, fileUri: a.id } })
  return {
    schema: 'earth-online-backup',
    version: BACKUP_FORMAT_VERSION,
    app: APP_INFO.appName,
    platform: 'web',
    exportedAt: new Date().toISOString(),
    meta: {
      appVersion: APP_INFO.version || '',
      exportedAt: new Date().toISOString(),
      includesSecrets: includeSecrets,
      counts: countBackupState(clean)
    },
    fileMetaJson,
    attachments,
    state: clean
  }
}
export function serializeBackup(state, opts = {}) {
  return JSON.stringify(buildBackup(state, opts), null, 2)
}

// 导入前校验 + 预览信息（不修改当前数据，也不修改入参）
// 校验失败直接抛出带中文可读信息的 Error，调用方据此提示并保持现有数据不变。
export function inspectBackup(text) {
  let obj = text
  if (typeof text === 'string') {
    if (!text.trim()) throw new Error('备份文件为空')
    try { obj = JSON.parse(text) } catch (e) { throw new Error('文件不是有效的 JSON，可能已损坏') }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('备份内容格式不正确')
  if (obj.schema && obj.schema !== 'earth-online-backup') {
    throw new Error('不是地球Online的备份文件（schema 不匹配）')
  }
  if (!obj.state || typeof obj.state !== 'object' || Array.isArray(obj.state)) {
    throw new Error('备份缺少 state 数据，无法导入')
  }
  const versionRaw = obj.version === undefined || obj.version === null ? 1 : Number(obj.version)
  if (!Number.isFinite(versionRaw) || versionRaw < 1 || Math.floor(versionRaw) !== versionRaw) {
    throw new Error('备份版本号无效')
  }
  const version = versionRaw
  if (version > BACKUP_FORMAT_VERSION) {
    throw new Error('备份版本 v' + version + ' 高于当前应用支持的 v' + BACKUP_FORMAT_VERSION + '，请先升级应用后再导入')
  }
  const warnings = []
  if (!obj.schema) warnings.push('备份缺少 schema 标记，已按旧版备份兼容处理')
  if (version < BACKUP_FORMAT_VERSION) warnings.push('旧版备份（v' + version + '），导入时会自动升级为 v' + BACKUP_FORMAT_VERSION)
  if (obj.meta && obj.meta.includesSecrets === false) warnings.push('该备份未包含 AI / Steam 凭据，导入后需重新填写相关 Key')
  const exportedAt = String(obj.exportedAt || (obj.meta && obj.meta.exportedAt) || '')
  const counts = (obj.meta && obj.meta.counts && typeof obj.meta.counts === 'object')
    ? obj.meta.counts
    : countBackupState(obj.state)
  return {
    ok: true,
    version,
    schema: obj.schema || '',
    app: String(obj.app || ''),
    platform: String(obj.platform || ''),
    appVersion: String((obj.meta && obj.meta.appVersion) || ''),
    exportedAt,
    counts,
    attachments: Array.isArray(obj.attachments) ? obj.attachments.length : 0,
    warnings,
    raw: obj,
    state: obj.state
  }
}

// 导入：先校验，再合并 attachments 回 cover 字段，最后返回净化后的 state
export function parseBackup(text) {
  const info = inspectBackup(text)
  const obj = info.raw
  const attMap = {}
  ;(obj.attachments || []).forEach((a) => { if (a && a.id) attMap[a.id] = a.dataUrl })
  // 深拷贝后再回填附件：不修改 inspectBackup 返回的原始对象，便于重复解析 / 预览后取消
  const st = JSON.parse(JSON.stringify(obj.state))
  ;(st.items || []).forEach((i) => { if (i.cover && attMap['item:' + i.id]) i.cover = attMap['item:' + i.id] })
  ;(st.collections || []).forEach((c) => { if (c.cover && attMap['col:' + c.id]) c.cover = attMap['col:' + c.id] })
  if (st.profile && st.profile.avatarData && attMap['avatar']) st.profile.avatarData = attMap['avatar']
  return st
}
export function downloadBackup(state, filename, opts = {}) {
  const blob = new Blob([serializeBackup(state, opts)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || ('地球Online-备份-' + new Date().toISOString().slice(0, 10) + '.json')
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
