// ===== Tool Calling 意图分发（需求 3）：全局单例，按 tool_name 路由本地 Service =====
// 红线 3：严禁在 UI 组件内直接写 Tool 调用逻辑；所有调用统一走这里。
import { useAppStore } from '../stores/app.js'
import { canvasEnsureNode } from './canvasBridge.js'

// 中台定义的 JSON Schema Tool 接口（前端消费契约，可扩展）
export const TOOL_SCHEMAS = {
  create_task: {
    description: '创建一条任务',
    parameters: { title: 'string', note: 'string', category: 'main|side|todo', dueDate: 'YYYY-MM-DD' }
  },
  create_note: {
    description: '创建一条笔记',
    parameters: { title: 'string', markdown: 'string' }
  },
  create_ledger: {
    description: '记一笔账',
    parameters: { type: 'income|expense', amount: 'number', category: 'string', note: 'string', date: 'YYYY-MM-DD' }
  },
  add_item: {
    description: '收入一件背包物品',
    parameters: { name: 'string', type: 'physical|virtual', category: 'string', count: 'number', description: 'string' }
  },
  add_location: {
    description: '添加一个足迹坐标',
    parameters: { name: 'string', lat: 'number', lng: 'number', note: 'string', date: 'YYYY-MM-DD' }
  },
  add_collection: {
    description: '把图书 / 影视 / 动漫 / 音乐 / 游戏加入书库或媒体库',
    parameters: { title: 'string', kind: '图书|电影|电视剧|动漫|音乐|游戏', status: 'string', creator: 'string', year: 'string', rating: 'number', genres: 'string[]', lists: 'string[]', cover: 'string', url: 'string' }
  },
  update_collection: {
    description: '更新收藏的状态 / 进度 / 评分 / 收藏 / 片单（优先 id，其次按标题模糊匹配）',
    parameters: { id: 'string', title: 'string', status: 'string', progress: 'number', rating: 'number', favorite: 'boolean', lists: 'string[]', currentEpisode: 'number', currentPage: 'number' }
  }
}

const LIB_KINDS = ['图书', '电影', '电视剧', '动漫', '音乐', '游戏']

let _instance = null
export function useToolExecutor() {
  if (_instance) return _instance
  const store = useAppStore()

  // 若画布打开，把创建的实体自动落为一个画布节点（需求 11）
  function dropNode(type, id, color) {
    try { canvasEnsureNode(type, id, { center: true, color }) } catch (e) { /* 画布未开：静默 */ }
  }

  function execute(toolCall) {
    const name = (toolCall && (toolCall.tool_name || toolCall.name)) || ''
    const p = (toolCall && (toolCall.parameters || toolCall.arguments || {})) || {}
    switch (name) {
      case 'create_task': {
        const r = store.addTask({
          title: p.title || p.note || '新任务',
          note: p.note || '',
          taskKind: p.category === 'todo' ? 'todo' : 'task',
          dueDate: p.dueDate || null
        })
        if (r.ok) dropNode('task', r.task.id, 'green')
        return r.ok ? { ok: true, message: '已创建任务', entity: r.task } : { ok: false, error: r.error }
      }
      case 'create_note': {
        const r = store.addMemo({ title: p.title || '快捷笔记', markdown: p.markdown || p.title || '' })
        if (r.ok) dropNode('memo', r.memo.id, 'amber')
        return r.ok ? { ok: true, message: '已保存笔记', entity: r.memo } : { ok: false, error: r.error }
      }
      case 'create_ledger': {
        const r = store.addLedgerRecord({
          type: p.type === 'income' ? 'income' : 'expense',
          amount: Number(p.amount) || 0,
          category: p.category || '其他',
          note: p.note || '',
          date: p.date || ''
        })
        return r.ok ? { ok: true, message: '已记账', entity: r.record } : { ok: false, error: r.error }
      }
      case 'add_item': {
        const r = store.addItem({
          name: p.name || '新物品',
          type: p.type === 'virtual' ? 'virtual' : 'physical',
          category: p.category || '',
          count: Number(p.count) || 1,
          description: p.description || ''
        })
        if (r.ok) dropNode('item', r.item.id, 'purple')
        return r.ok ? { ok: true, message: '已收入物品', entity: r.item } : { ok: false, error: r.error }
      }
      case 'add_location': {
        const r = store.addLocation({
          name: p.name || p.title || '新足迹',
          lat: Number(p.lat) || 0, lng: Number(p.lng) || 0,
          note: p.note || '', date: p.date || ''
        })
        if (r.ok) dropNode('location', r.entry.id, 'blue')
        return r.ok ? { ok: true, message: '已添加足迹', entity: r.entry } : { ok: false, error: r.error }
      }
      case 'add_collection': {
        const kind = LIB_KINDS.includes(p.kind) ? p.kind : '图书'
        const status = String(p.status || '').trim() || (kind === '图书' ? '想读' : '想看')
        const r = store.addCollection({
          title: p.title || p.name || '未命名收藏',
          content: p.content || p.note || '',
          cover: p.cover || '', url: p.url || '', sourceUrl: p.url || '',
          tags: [kind, status], status,
          creator: p.creator || p.author || p.director || '',
          year: p.year ? String(p.year) : '',
          genres: Array.isArray(p.genres) ? p.genres : (p.genres ? String(p.genres).split(/[、,/]/) : []),
          rating: p.rating !== undefined && p.rating !== null && p.rating !== '' ? Number(p.rating) : null,
          lists: Array.isArray(p.lists) ? p.lists : (p.lists ? String(p.lists).split(/[、,/]/) : []),
          totalPages: p.totalPages || null, totalEpisodes: p.totalEpisodes || null,
          platform: p.platform || ''
        })
        if (r.ok) dropNode('collection', r.collection.id, 'amber')
        return r.ok ? { ok: true, message: '已加入' + (kind === '图书' ? '书库' : '媒体库') + '：' + r.collection.title, entity: r.collection } : { ok: false, error: r.error }
      }
      case 'update_collection': {
        const list = store.live?.collections || []
        let rec = p.id ? list.find((x) => x.id === p.id) : null
        if (!rec && p.title) {
          const q = String(p.title).trim().toLowerCase()
          rec = list.find((x) => String(x.title || '').toLowerCase() === q) || list.find((x) => String(x.title || '').toLowerCase().includes(q))
        }
        if (!rec) return { ok: false, error: '未找到对应收藏：' + (p.title || p.id || '') }
        const patch = {}
        ;['status', 'progress', 'rating', 'favorite', 'lists', 'currentEpisode', 'currentPage', 'totalPages', 'totalEpisodes', 'creator', 'year', 'notes'].forEach((k) => {
          if (p[k] !== undefined) patch[k] = p[k]
        })
        if (patch.status === '看完' || patch.status === '读完') patch.status = patch.status === '读完' ? '已读' : '看过'
        const r = store.updateCollection(rec.id, patch)
        return r && r.ok ? { ok: true, message: '已更新：' + rec.title, entity: r.data } : { ok: false, error: (r && r.error) || '更新失败' }
      }
      default:
        return { ok: false, error: '未知工具：' + name }
    }
  }

  _instance = { TOOL_SCHEMAS, execute }
  return _instance
}
