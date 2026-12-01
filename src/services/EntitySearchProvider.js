// ===== 统一实体检索（需求 4 编辑层）：跨模块级联选择器数据源 =====
// 覆盖全部核心实体；支持按类型过滤。纯函数，传入 store.data 即可，无组件耦合。
import { BI_LINK_TYPES } from '../lib/bilink.js'

function norm(s) { return String(s || '').toLowerCase() }

/**
 * 取记账记录数组。
 * ⚠️ 记账在 state 里是对象容器 { records: [], expenseCategories: [], incomeCategories: [] }，
 * 不是数组 —— 早期误按数组处理导致 `(state.ledger || []).filter is not a function` 抛错。
 */
function ledgerRecords(state) {
  const l = state && state.ledger
  if (Array.isArray(l)) return l
  if (l && Array.isArray(l.records)) return l.records
  return []
}

/**
 * 跨实体检索（笔记/任务/背包/收藏/相册/足迹/记账）。
 * @param {Object} state store.data
 * @param {String} query 关键词
 * @param {Array<String>} [filterTypes] 仅检索这些类型；缺省全量
 * @returns {Array<{type,id,title,sub,icon}>}
 */
export function searchEntities(state, query, filterTypes) {
  const q = norm(query).trim()
  const types = Array.isArray(filterTypes) && filterTypes.length ? filterTypes : Object.keys(BI_LINK_TYPES)
  const out = []
  const push = (type, list) => {
    if (!types.includes(type)) return
    list.forEach((rec) => {
      const tagText = (Array.isArray(rec.tags) ? rec.tags : (rec.category ? [rec.category] : [])).join(' ')
      const hit = norm(rec.title || rec.name).indexOf(q) >= 0 ||
        norm(rec.markdown || rec.note || rec.description || tagText).indexOf(q) >= 0
      if (!hit) return
      out.push({
        type, id: rec.id,
        title: rec.title || rec.name || '未命名',
        sub: tagText || rec.type || rec.date || '',
        icon: (BI_LINK_TYPES[type] || {}).icon || 'tag'
      })
    })
  }
  if (q) {
    push('task', (state.tasks || []).filter((x) => !x.deletedAt))
    push('memo', (state.memos || []).filter((x) => !x.deletedAt))
    push('item', (state.items || []).filter((x) => !x.deletedAt))
    push('collection', (state.collections || []).filter((x) => !x.deletedAt))
    push('photo', (state.photos || []).filter((x) => !x.deletedAt))
    push('location', (state.locations || []).filter((x) => !x.deletedAt))
    push('ledger', ledgerRecords(state).filter((x) => !x.deletedAt))
  }
  return out.slice(0, 30)
}

/** 按类型返回该类型下全部实体（级联选择器 Tab 切换用） */
export function listEntitiesByType(state, type) {
  const subOf = (x) => (Array.isArray(x.tags) && x.tags.length ? x.tags : (x.category ? [x.category] : [])).join(' ')
  const map = {
    task: (state.tasks || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.title, sub: subOf(x), icon: 'tasks' })),
    memo: (state.memos || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.title, sub: subOf(x) || x.type, icon: 'note' })),
    item: (state.items || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.name, sub: subOf(x), icon: 'backpack' })),
    collection: (state.collections || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.title, sub: subOf(x), icon: 'star' })),
    photo: (state.photos || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.name, sub: subOf(x), icon: 'image' })),
    location: (state.locations || []).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: x.name, sub: x.date, icon: 'map-pin' })),
    ledger: ledgerRecords(state).filter((x) => !x.deletedAt).map((x) => ({ type, id: x.id, title: (x.type === 'income' ? '收入 ' : '支出 ') + x.amount + ' 元', sub: subOf(x), icon: 'wallet' }))
  }
  return map[type] || []
}
