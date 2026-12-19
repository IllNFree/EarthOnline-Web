import { defineStore } from 'pinia'
import { computed, reactive, ref } from 'vue'
import { loadState, saveState, resetAll, getStorageStats, requestPersist, setStorageErrorHandler, setStorageNamespace } from '../lib/storage.js'
import { ensureRegistry, listProfiles, setActiveProfile, createProfile, renameProfile as renameProfileReg, softDeleteProfile, restoreProfile, profileStorageKey, profileMediaTag, daysLeft } from '../lib/profiles.js'
import { defaultState, sanitizeState, todayStr, APP_INFO, trashList, bumpWebMilestone, defaultCanvasPanels, CANVAS_PANEL_KINDS, parseTagsInput, BUILTIN_PLUGINS } from '../lib/model.js'
import { syncAchievements } from '../lib/achievements.js'
import { searchAll } from '../lib/search.js'
import * as ops from '../lib/ops.js'
import { cardMeta, defaultCardData } from '../lib/cardMatrix.js'
import { resolveBiLink } from '../lib/bilink.js'
import { clearSavedSpace } from '../space/core/workspace.js'

// ===== Slice 导入：UI / Persist / Achievement / History / Theme / AI History =====
import { createUISlice } from './slices/ui.js'
import { createPersistSlice } from './slices/persist.js'
import { createAchievementSlice } from './slices/achievement.js'
import { createHistorySlice } from './slices/history.js'
import { createThemeSlice } from './slices/theme.js'
import { createAIHistorySlice } from './slices/aiHistory.js'

export const useAppStore = defineStore('app', () => {
  // ===== 根级状态（跨 slice 共享的 reactive data）=====
  const data = reactive(defaultState())
  const ready = ref(false)
  const theme = ref('auto') // light | dark | auto
  // 多档案（地球Online）：注册表列表 + 当前档案 id
  const profiles = ref([])
  const activeProfileId = ref('default')

  // ===== 各 Slice 组装 =====
  const ui = createUISlice()
  const ach = createAchievementSlice()
  const ai = createAIHistorySlice()

  // reportSaveError 依赖 toast（ui），先占位
  let reportSaveError = (msg) => ui.showToast('本地保存失败：' + msg)
  const persist = createPersistSlice({ data, reportSaveError })
  const hist = createHistorySlice({ data, persist: persist.persist, showToast: ui.showToast })

  // Theme slice 依赖 data/theme/bumpMilestone/syncAchievements/persist/showToast
  const thm = createThemeSlice({
    data, persist: persist.persist,
    bumpMilestone: (d, key, n) => bumpWebMilestone(d, key, n),
    syncAchievements, showToast: ui.showToast
  })

  // 让 persist slice 的 reportSaveError 走 ui.showToast（已经传了，但需要 setStorageErrorHandler 也指向它）
  setStorageErrorHandler((msg) => reportSaveError(msg))

  // ===== 根级派生状态（保留在主 store，不和 slice 耦合）=====
  // v2.0.0 P0：live 视图 = 过滤掉 deletedAt 的记录
  const live = computed(() => ({
    tasks: data.tasks.filter((x) => !x.deletedAt),
    memos: data.memos.filter((x) => !x.deletedAt),
    items: data.items.filter((x) => !x.deletedAt),
    collections: data.collections.filter((x) => !x.deletedAt),
    locations: data.locations.filter((x) => !x.deletedAt),
    photos: data.photos.filter((x) => !x.deletedAt),
    ledger: (data.ledger && Array.isArray(data.ledger.records) ? data.ledger.records : []).filter((x) => !x.deletedAt)
  }))
  // 回收站：由 deletedAt 实时派生
  const trashItems = computed(() => trashList(data))
  // v2.0.0 P1：全局搜索结果（依赖 searchQuery，和 ui slice 共享）
  const searchResults = computed(() => (ui.searchQuery.value.trim() ? searchAll(data, ui.searchQuery.value) : []))

  // v2.1.0 模块四：WebDAV 同步失败状态（仅内存，不落库）
  const syncError = ref('')
  function setSyncError(msg) { syncError.value = String(msg || '') }

  // 数据变更订阅（persist 完成后回调，供 WebDAV 自动同步）
  const changeListeners = []
  function onDataChanged(fn) { if (typeof fn === 'function') changeListeners.push(fn) }

  // ===== 泛实体深度关联（双向绑定 + 画布语义连线）=====
  function findNodeIdByEntity(type, refId) {
    const n = data.whiteboardNodes.find((x) => !x.deletedAt && x.type === type && x.refId === refId)
    return n ? n.id : null
  }
  function syncRelationCanvas(sType, sId, tType, tId, add) {
    const from = findNodeIdByEntity(sType, sId)
    const to = findNodeIdByEntity(tType, tId)
    if (!from || !to) return
    if (add) {
      const dup = data.whiteboardEdges.find((e) => !e.deletedAt && e.from === from && e.to === to)
      if (!dup) ops.addWhiteboardEdge(data, { from, to, label: '' })
    } else {
      const e = data.whiteboardEdges.find((x) => !x.deletedAt && ((x.from === from && x.to === to) || (x.from === to && x.to === from)))
      if (e) ops.deleteWhiteboardEdge(data, e.id)
    }
  }
  function setEntityRelations(sourceType, sourceId, targets) {
    const pairKey = (a, b) => [a + ':' + b, b + ':' + a].sort().join('|')
    const want = new Set((targets || []).map((t) => pairKey(sourceType + ':' + sourceId, t.type + ':' + t.id)))
    const related = data.biLinks.filter((b) => !b.deletedAt && (
      (b.sourceType === sourceType && b.sourceId === sourceId) ||
      (b.targetType === sourceType && b.targetId === sourceId)
    ))
    related.forEach((b) => {
      const k = pairKey(b.sourceType + ':' + b.sourceId, b.targetType + ':' + b.targetId)
      if (!want.has(k)) ops.deleteBiLink(data, b.id)
    })
    ;(targets || []).forEach((t) => {
      const dup = data.biLinks.find((b) => !b.deletedAt && (
        (b.sourceType === sourceType && b.sourceId === sourceId && b.targetType === t.type && b.targetId === t.id) ||
        (b.sourceType === t.type && b.sourceId === t.id && b.targetType === sourceType && b.targetId === sourceId)
      ))
      if (!dup) ops.addBiLink(data, { sourceType, sourceId, targetType: t.type, targetId: t.id })
    })
    ops.rebuildRelationEdges(data)
    syncAchievements(data); persist.persist()
  }
  function relatedEntitiesFor(type, id) {
    const out = []
    data.biLinks.filter((b) => !b.deletedAt).forEach((b) => {
      if (b.sourceType === type && b.sourceId === id) out.push({ dir: 'out', type: b.targetType, id: b.targetId, title: (resolveBiLink(data, b.targetType, b.targetId) || {}).title || '未命名' })
      if (b.targetType === type && b.targetId === id) out.push({ dir: 'in', type: b.sourceType, id: b.sourceId, title: (resolveBiLink(data, b.sourceType, b.sourceId) || {}).title || '未命名' })
    })
    return out
  }

  // ===== 初始化（重写后的调用链：slice 方法名 + 原 init 逻辑）=====
  async function init() {
    const saved = (typeof localStorage !== 'undefined' && localStorage.getItem('eo_theme')) || 'auto'
    theme.value = saved
    // v3.1.3 多档案：先确定注册表与当前档案命名空间，再读存档
    const reg = ensureRegistry()
    setStorageNamespace(profileStorageKey(reg.activeId), profileMediaTag(reg.activeId))
    activeProfileId.value = reg.activeId
    profiles.value = listProfiles(true)
    const s = await loadState()
    Object.assign(data, s)
    ;(data.plugins || []).forEach((p) => {
      const def = BUILTIN_PLUGINS.find((b) => b.id === p.id)
      if (!def) return
      p.name = def.name; p.version = def.version; p.author = def.author
    })
    try {
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('eo_steam_default_off')) {
        const sp = (data.plugins || []).find((p) => p.id === 'builtin_steam')
        if (sp && sp.enabled) { sp.enabled = false; saveState(JSON.parse(JSON.stringify(data))) }
        localStorage.setItem('eo_steam_default_off', '1')
      }
    } catch (e) {}
    const catsFixed = ops.ensureLedgerCategories(data)
    try {
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('eo_ledger_preset_v2')) {
        ops.mergeLedgerPresets(data)
        localStorage.setItem('eo_ledger_preset_v2', '1')
        saveState(JSON.parse(JSON.stringify(data)))
      } else if (catsFixed) {
        persist.persist()
      }
    } catch (e) {}
    ops.purgeExpiredTrash(data)
    ready.value = true
    ui.bindNetwork()
    reconcileCanvasPanels()
  }

  function effectiveCanvasPanels() {
    const map = Object.assign({}, data.canvasPanels)
    ;(data.plugins || []).forEach((p) => {
      if (p.source !== 'builtin' || p.enabled) return
      const def = BUILTIN_PLUGINS.find((b) => b.id === p.id)
      if (def && def.panelKind) map[def.panelKind] = false
    })
    return map
  }
  function reconcileCanvasPanels() {
    if (!data.canvasPanels) data.canvasPanels = defaultCanvasPanels()
    const mr = ops.applyRestoreMapCard(data)
    const lf = ops.applyRestoreLowFreq(data)
    const v5 = ops.applyDefaultViewV5(data)
    const h = ops.seedArcMindHome(data)
    const r = ops.syncCanvasPanels(data, effectiveCanvasPanels())
    const s = ops.applyDefaultStacking(data)
    const u = ops.unstackCanvasPanels(data)
    const d = ops.seedCanvasDemo(data)
    const g = ops.applyGoldenLayout(data)
    const ls = ops.applyStackLowFreq(data)
    if (v5.applied || mr.applied || lf.applied || r.added.length || r.removed.length || s.applied || u.applied || d.applied || g.applied || h.applied || ls.applied) persist.persist()
    return r
  }
  function reseedHomeLayout() {
    data.arcmindHomeV2 = 0
    const r = ops.seedArcMindHome(data)
    persist.persist(); return r
  }

  // ===== 业务操作包装 =====
  function wrap(fn) {
    return (...args) => {
      const r = fn(data, ...args)
      const newly = syncAchievements(data)
      newly.forEach((m) => ach.notifyAchievement(m))
      persist.persist()
      changeListeners.forEach((f) => { try { f() } catch (e) {} })
      return r
    }
  }

  // ===== Actions：业务操作全集（原结构不变，调用 persist/ach/pushHistory 改为 slice 方法）=====
  const actions = {
    addTask: wrap(ops.addTask),
    updateTask: wrap(ops.updateTask),
    toggleTaskDone: wrap(ops.toggleTaskDone),
    deleteTask: wrap(ops.deleteTask),
    addMemo: wrap(ops.addMemo),
    updateMemo: wrap(ops.updateMemo),
    deleteMemo: wrap(ops.deleteMemo),
    addItem: wrap(ops.addItem),
    updateItem: wrap(ops.updateItem),
    deleteItem: wrap(ops.deleteItem),
    addCollection: wrap(ops.addCollection),
    updateCollection: wrap(ops.updateCollection),
    deleteCollection: wrap(ops.deleteCollection),
    addBlogPost: wrap(ops.addBlogPost),
    updateBlogPost: wrap(ops.updateBlogPost),
    deleteBlogPost: wrap(ops.deleteBlogPost),
    addBlogLink: wrap(ops.addBlogLink),
    updateBlogLink: wrap(ops.updateBlogLink),
    deleteBlogLink: wrap(ops.deleteBlogLink),
    addLocation: wrap(ops.addLocation),
    updateLocation: wrap(ops.updateLocation),
    deleteLocation: wrap(ops.deleteLocation),
    addPhoto: wrap(ops.addPhoto),
    updatePhoto: wrap(ops.updatePhoto),
    deletePhoto: wrap(ops.deletePhoto),
    restoreFromTrash: wrap(ops.restoreFromTrash),
    purgeTrashEntry: wrap(ops.purgeTrashEntry),
    emptyTrash: wrap(ops.emptyTrash),
    purgeExpiredTrash: wrap(ops.purgeExpiredTrash),
    setProfile: wrap(ops.setProfile),
    setAiConfig: wrap(ops.setAiConfig),
    setSteamConfig: wrap(ops.setSteamConfig),
    setWallpaper: wrap(ops.setWallpaper),
    setAppearance: wrap(ops.setAppearance),
    setBirthDate: wrap(ops.setBirthDate),
    addCategory: wrap(ops.addCategory),
    removeCategory: wrap(ops.removeCategory),
    addUserCategory: wrap(ops.addUserCategory),
    renameUserCategory: wrap(ops.renameUserCategory),
    removeUserCategory: wrap(ops.removeUserCategory),
    reorderEntities: wrap(ops.reorderEntities),
    reorderCategories: wrap(ops.reorderCategories),
    addLedgerRecord: wrap(ops.addLedgerRecord),
    updateLedgerRecord: wrap(ops.updateLedgerRecord),
    deleteLedgerRecord: wrap(ops.deleteLedgerRecord),
    addLedgerBook: wrap(ops.addLedgerBook),
    renameLedgerBook: wrap(ops.renameLedgerBook),
    deleteLedgerBook: wrap(ops.deleteLedgerBook),
    setCurrentLedgerBook: wrap(ops.setCurrentLedgerBook),
    addWhiteboardNode: wrap(ops.addWhiteboardNode),
    updateWhiteboardNode: wrap(ops.updateWhiteboardNode),
    deleteWhiteboardNode: wrap(ops.deleteWhiteboardNode),
    addWhiteboardDrawing: wrap(ops.addWhiteboardDrawing),
    updateWhiteboardDrawing: wrap(ops.updateWhiteboardDrawing),
    deleteWhiteboardDrawing: wrap(ops.deleteWhiteboardDrawing),
    addWhiteboardEdge: wrap(ops.addWhiteboardEdge),
    deleteWhiteboardEdge: wrap(ops.deleteWhiteboardEdge),
    updateWhiteboardEdge: wrap(ops.updateWhiteboardEdge),
    connectNodes(aId, bId) {
      const a = data.whiteboardNodes.find((n) => !n.deletedAt && n.id === aId)
      const b = data.whiteboardNodes.find((n) => !n.deletedAt && n.id === bId)
      if (!a || !b || a.type === 'panel' || b.type === 'panel') return { ok: false, error: '面板节点不可连线' }
      if (a.refId && b.refId) {
        const existing = data.biLinks.find((l) => !l.deletedAt && (
          (l.sourceType === a.type && l.sourceId === a.refId && l.targetType === b.type && l.targetId === b.refId) ||
          (l.sourceType === b.type && l.sourceId === b.refId && l.targetType === a.type && l.targetId === a.refId)))
        if (!existing) ops.addBiLink(data, { sourceType: a.type, sourceId: a.refId, targetType: b.type, targetId: b.refId })
        ops.rebuildRelationEdges(data); syncAchievements(data); persist.persist()
        return { ok: true }
      }
      const dup = data.whiteboardEdges.find((e) => !e.deletedAt && e.manual &&
        ((e.from === aId && e.to === bId) || (e.from === bId && e.to === aId)))
      if (!dup) ops.addWhiteboardEdge(data, { from: aId, to: bId, label: '', manual: true })
      syncAchievements(data); persist.persist()
      return { ok: true }
    },
    disconnectNodes(fromId, toId) {
      const a = data.whiteboardNodes.find((n) => !n.deletedAt && n.id === fromId)
      const b = data.whiteboardNodes.find((n) => !n.deletedAt && n.id === toId)
      if (!a || !b) return
      data.biLinks.forEach((l) => {
        if (!l.deletedAt && (
          (l.sourceType === a.type && l.sourceId === a.refId && l.targetType === b.type && l.targetId === b.refId) ||
          (l.sourceType === b.type && l.sourceId === b.refId && l.targetType === a.type && l.targetId === a.refId))) l.deletedAt = ops.nowIso()
      })
      ops.rebuildRelationEdges(data); persist.persist()
    },
    rebuildRelationEdges() { ops.rebuildRelationEdges(data); persist.persist() },
    setNodeTags(id, tags) { const n = data.whiteboardNodes.find((x) => x.id === id); if (n) { n.tags = parseTagsInput(tags); persist.persist() } },
    setStackMode(mode) { data.stackMode = ['waterfall', 'compact', 'bytype'].includes(mode) ? mode : 'waterfall'; persist.persist() },
    addSpace: wrap(ops.addSpace),
    updateSpace: wrap(ops.updateSpace),
    deleteSpace: wrap(ops.deleteSpace),
    duplicateWhiteboardNode: wrap(ops.duplicateWhiteboardNode),
    detachNodeEdges: wrap(ops.detachNodeEdges),
    ensureWhiteboardNodeForEntity: wrap(ops.ensureWhiteboardNodeForEntity),
    addBiLink: wrap(ops.addBiLink),
    deleteBiLink: wrap(ops.deleteBiLink),
    saveDashboardLayout: wrap(ops.saveDashboardLayout),
    setCanvasPanel(kind, on) {
      if (!CANVAS_PANEL_KINDS.includes(kind)) return
      data.canvasPanels[kind] = !!on
      ops.syncCanvasPanels(data, data.canvasPanels); persist.persist()
    },
    reconcileCanvasPanels, reseedHomeLayout,
    createEntityAndNode(payload) {
      const kind = String(payload.kind || '')
      const pos = payload.pos || { x: 0, y: 0 }
      if (payload.cardKind) {
        const meta = cardMeta(payload.cardKind) || { w: 220, h: 150, color: 'amber' }
        const n = ops.addWhiteboardNode(data, {
          type: 'card', cardKind: payload.cardKind,
          x: pos.x, y: pos.y, w: payload.w || meta.w, h: payload.h || meta.h,
          color: payload.color || meta.color,
          cardData: Object.assign({}, defaultCardData(payload.cardKind), payload.cardData || {})
        })
        persist.persist(); changeListeners.forEach((f) => { try { f() } catch (e) {} })
        return { ok: true, node: n.node }
      }
      let type = '', ent = null
      if (kind === 'memo') { const r = ops.addMemo(data, { title: payload.title, tags: payload.tags, markdown: payload.body || '' }); if (r.ok) ent = r.memo; type = 'memo' }
      else if (kind === 'todo') { const r = ops.addTask(data, { title: payload.title, taskKind: 'todo', status: 'active', note: payload.body || '' }); if (r.ok) ent = r.task; type = 'task' }
      else if (kind === 'task') { const r = ops.addTask(data, { title: payload.title, taskKind: 'task', status: 'active', note: payload.body || '' }); if (r.ok) ent = r.task; type = 'task' }
      else if (kind === 'item') { const r = ops.addItem(data, { name: payload.title, count: 1, description: payload.body || '', cover: '', tags: payload.tags }); if (r.ok) ent = r.item; type = 'item' }
      else if (kind === 'collection') { const r = ops.addCollection(data, { title: payload.title, url: payload.url || '', note: payload.body || '' }); if (r.ok) ent = r.collection; type = 'collection' }
      else if (kind === 'location') { const r = ops.addLocation(data, { name: payload.title, lat: Number(payload.lat) || 0, lng: Number(payload.lng) || 0, date: payload.date || todayStr(), note: payload.body || '' }); if (r.ok) ent = r.entry; type = 'location' }
      else if (kind === 'ledger') { const r = ops.addLedgerRecord(data, { type: payload.ledgerType === 'income' ? 'income' : 'expense', amount: Number(payload.amount) || 0, category: payload.category || '其他', note: payload.title || '', date: payload.date || todayStr() }); if (r.ok) ent = r.record; type = 'ledger' }
      else if (kind === 'photo') { const r = ops.addPhoto(data, { name: payload.title, dataUrl: payload.dataUrl || '', tags: payload.tags, category: '' }); if (r.ok) ent = r.photo; type = 'photo' }
      if (!ent) return { ok: false, node: null }
      const nodeText = type === 'ledger' ? ((ent.type === 'income' ? '收入 ' : '支出 ') + ent.amount + ' 元 · ' + ent.category) : (payload.title || '')
      const rn = ops.ensureWhiteboardNodeForEntity(data, { type, refId: ent.id, x: pos.x, y: pos.y, w: 230, h: 150, text: nodeText })
      const newly = syncAchievements(data)
      newly.forEach((m) => ach.notifyAchievement(m))
      persist.persist(); changeListeners.forEach((f) => { try { f() } catch (e) {} })
      return { ok: true, entity: ent, node: rn.node }
    },
    bumpMilestone(key) { const changed = bumpWebMilestone(data, key, 1); if (changed) { syncAchievements(data); persist.persist() }; return changed },
    // Slice 方法直接暴露
    pushHistory: hist.pushHistory, undo: hist.undo, redo: hist.redo, canUndo: hist.canUndo, canRedo: hist.canRedo,
    snapshotTimeMachine: hist.snapshotTimeMachine, restoreTimeMachine: hist.restoreTimeMachine, timeMachine: hist.timeMachine,
    saveCanvasTemplate(name) {
      const tpl = { id: 'tpl' + Date.now().toString(36), name: name || ('模板 ' + (data.canvasTemplates.length + 1)), createdAt: todayStr(),
        nodes: data.whiteboardNodes.filter((n) => !n.deletedAt).map((n) => ({ id: n.id, type: n.type, panelKind: n.panelKind, cardKind: n.cardKind || null, refId: n.refId, x: n.x, y: n.y, w: n.w, h: n.h, color: n.color, text: n.text || null, cardData: n.cardData || null, stackId: n.stackId || null, stackIdx: n.stackIdx || 0, spaceId: n.spaceId || null })) }
      data.canvasTemplates.push(tpl); persist.persist(); ui.showToast('已保存画布模板：' + tpl.name); return tpl.id
    },
    applyCanvasTemplate(id) {
      const tpl = data.canvasTemplates.find((t) => t.id === id); if (!tpl) return
      hist.pushHistory(); data.whiteboardNodes = []; data.whiteboardEdges = []
      tpl.nodes.forEach((n) => {
        data.whiteboardNodes.push({ id: 'wbn' + Math.random().toString(36).slice(2, 9), type: n.type, panelKind: n.panelKind, cardKind: n.cardKind || null, refId: n.refId, x: n.x, y: n.y, w: n.w, h: n.h, color: n.color, text: n.text || null, cardData: n.cardData || null, stackId: n.stackId || null, stackIdx: n.stackIdx || 0, spaceId: n.spaceId || null, createdAt: todayStr(), updatedAt: todayStr(), deletedAt: null })
      }); persist.persist(); ui.showToast('已套用模板：' + tpl.name)
    },
    deleteCanvasTemplate(id) { data.canvasTemplates = data.canvasTemplates.filter((t) => t.id !== id); persist.persist() },
    setAccent: thm.setAccent, setPhotoFrame: thm.setPhotoFrame, applyAccent: thm.applyAccent,
    purgeOldTrash() {
      const days = Number(data.trashRetentionDays) || 30
      const isoCut = new Date(Date.now() - days * 86400000).toISOString()
      let n = 0
      ['tasks', 'memos', 'items', 'collections', 'locations', 'photos', 'whiteboardNodes', 'whiteboardEdges', 'biLinks'].forEach((k) => {
        if (!Array.isArray(data[k])) return
        data[k].forEach((r) => { if (r.deletedAt && r.deletedAt !== 'PURGED' && r.deletedAt < isoCut) { r.deletedAt = 'PURGED'; n++ } })
      })
      if (n) { persist.persist(); ui.showToast('已自动清理 ' + n + ' 条过期回收站数据') }
    },
    async reloadFromStorage() { try { const raw = await loadState(); if (raw) Object.assign(data, raw) } catch (e) {} },
    onPersist: persist.onPersist
  }

  function setTheme(t) { theme.value = t; thm.setTheme(t) }
  function applyTheme() { thm.applyTheme(theme.value) }
  function applyAppearance() { thm.applyAppearance(data.cardAlpha, document.documentElement.getAttribute('data-theme') === 'dark') }

  async function hardReset() {
    await resetAll(); clearSavedSpace(); Object.assign(data, defaultState())
    ops.ensureLedgerCategories(data)
    try { window.dispatchEvent(new CustomEvent('eo:data-reset')) } catch (e) {}
    ui.showToast('已清空全部数据')
  }

  // ===== 多档案（地球Online）：切换会重载页面，确保画布 / 内存状态完全重置 =====
  function refreshProfiles() { profiles.value = listProfiles(true) }
  async function switchProfile(id) {
    if (!id || id === activeProfileId.value) return { ok: false, error: '已是当前档案' }
    await persist.flushSave()
    if (!setActiveProfile(id)) return { ok: false, error: '档案不存在' }
    window.location.reload()
    return { ok: true }
  }
  function addProfile(name) {
    const p = createProfile(name)
    refreshProfiles()
    ui.showToast('已创建档案：' + p.name)
    return p
  }
  function renameProfile(id, name) {
    const ok = renameProfileReg(id, name)
    if (ok) refreshProfiles()
    return ok
  }
  function removeProfile(id) {
    const r = softDeleteProfile(id)
    if (r.ok) { refreshProfiles(); ui.showToast('档案已删除，30 天内可恢复') }
    return r
  }
  function restoreProfileById(id) {
    const r = restoreProfile(id)
    if (r.ok) refreshProfiles()
    return r
  }

  // ===== 多 Steam 账号：绑定信息存数据层，切换时写回 data.steam =====
  function saveSteamAccount(cfgArg) {
    const c = cfgArg || data.steam || {}
    const steamId = String(c.steamId || '').trim()
    if (!steamId) return null
    const id = 'steam-' + steamId
    const rec = {
      id,
      steamId,
      name: String(c.name || '').trim() || (c.profile && c.profile.personaName) || ('Steam ' + steamId.slice(-4)),
      apiKey: String(c.apiKey || ''),
      proxy: String(c.proxy || ''),
      avatar: (c.profile && c.profile.avatarFull) || '',
      createdAt: todayStr()
    }
    if (!Array.isArray(data.steamAccounts)) data.steamAccounts = []
    const i = data.steamAccounts.findIndex((a) => a.id === id)
    if (i >= 0) data.steamAccounts[i] = Object.assign({}, data.steamAccounts[i], rec)
    else data.steamAccounts.push(rec)
    persist.persist()
    return rec
  }
  function switchSteamAccount(id) {
    const a = (data.steamAccounts || []).find((x) => x.id === id)
    if (!a) return { ok: false, error: '账号不存在' }
    ops.setSteamConfig(data, { apiKey: a.apiKey, steamId: a.steamId, proxy: a.proxy })
    persist.persist()
    ui.showToast('已切换到 ' + a.name)
    return { ok: true }
  }
  function removeSteamAccount(id) {
    data.steamAccounts = (data.steamAccounts || []).filter((a) => a.id !== id)
    persist.persist()
  }

  // ===== 主 store re-export：所有 slice 方法都挂载到 store 上，调用方 API 零变化 =====
  return {
    // 根级
    data, live, trashItems, ready, theme, syncError, onDataChanged,
    // 多档案 / 多 Steam 账号
    profiles, activeProfileId, switchProfile, addProfile, renameProfile, removeProfile, restoreProfileById,
    profileDaysLeft: daysLeft, saveSteamAccount, switchSteamAccount, removeSteamAccount,
    // UI slice
    toast: ui.toast, aiHistory: ai.aiHistory, installPrompt: ui.installPrompt,
    online: ui.online, searchQuery: ui.searchQuery, searchOpen: ui.searchOpen, searchResults,
    quickAdd: ui.quickAdd,
    // Persist slice
    storageInfo: persist.storageInfo,
    // Achievement slice
    achievementFeed: ach.achievementFeed,
    // Actions（业务核心）
    init, hardReset, setEntityRelations, relatedEntitiesFor,
    ...actions,
    // UI slice 函数
    showToast: ui.showToast, requireOnline: ui.requireOnline, toggleSearch: ui.toggleSearch,
    setQuickAdd: ui.setQuickAdd, runQuickAdd: ui.runQuickAdd, setSyncError,
    bindNetwork: ui.bindNetwork,
    // Persist slice 函数
    persist: persist.persist, refreshStorage: persist.refreshStorage, persistStorage: persist.persistStorage,
    flushSave: persist.flushSave, onPersist: persist.onPersist,
    // Achievement slice 函数
    notifyAchievement: ach.notifyAchievement, dismissAchievement: ach.dismissAchievement,
    // Theme slice 函数
    setTheme, applyTheme, applyAppearance,
    // AI History slice 函数
    pushAi: ai.pushAi, pushAiStreaming: ai.pushAiStreaming, appendAiToken: ai.appendAiToken,
    persistAi: ai.persistAi, clearAiHistory: ai.clearAiHistory,
    // History slice 函数
    pushHistory: hist.pushHistory, undo: hist.undo, redo: hist.redo, canUndo: hist.canUndo, canRedo: hist.canRedo,
    snapshotTimeMachine: hist.snapshotTimeMachine, restoreTimeMachine: hist.restoreTimeMachine,
    // Theme 工具
    hexToRgb: thm.hexToRgb, hexToRgba: thm.hexToRgba, applyAccent: thm.applyAccent,
    APP_INFO
  }
})
