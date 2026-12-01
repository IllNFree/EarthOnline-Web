// 日历事件标签 → 马卡龙色（accent 系，柔和但可辨识）。
// v3.1.0：category 已并入 tags[]，全站统一按标签染色，同一标签全站同色。
// 被 MonthGrid（日期格色条）与 CanvasPanelNode（今日 chip / 临近条目）共用。
import { MACARON_PALETTE } from './palette.js'

// 兜底调色板：未知标签按出现顺序稳定分配，避免每次渲染变色
const PALETTE = [
  MACARON_PALETTE.blue.accent,
  MACARON_PALETTE.purple.accent,
  MACARON_PALETTE.green.accent,
  MACARON_PALETTE.pink.accent,
  MACARON_PALETTE.amber.accent,
  MACARON_PALETTE.gray.accent
]
// 已知语义标签 → 固定色（与用户既有心智一致）
const KNOWN = {
  todo: MACARON_PALETTE.blue.accent,
  task: MACARON_PALETTE.amber.accent,
  work: MACARON_PALETTE.purple.accent,
  meeting: MACARON_PALETTE.purple.accent,
  study: MACARON_PALETTE.green.accent,
  health: MACARON_PALETTE.green.accent,
  exercise: MACARON_PALETTE.green.accent,
  life: MACARON_PALETTE.pink.accent,
  fun: MACARON_PALETTE.pink.accent,
  default: MACARON_PALETTE.amber.accent
}

/**
 * 从任务列表构建「标签 → 颜色」映射（按首次出现顺序分配未知标签，渲染稳定）。
 * v3.1.0：读 t.tags[]；旧档未迁移时回退 t.category，保证不丢色。
 */
export function buildCatColorMap(tasks) {
  const map = {}
  let i = 0
  ;(tasks || []).forEach((t) => {
    const tags = Array.isArray(t && t.tags) && t.tags.length ? t.tags : (t && t.category ? [t.category] : [])
    tags.forEach((tag) => {
      if (!tag) return
      if (map[tag] === undefined) map[tag] = KNOWN[tag] || PALETTE[i++ % PALETTE.length]
    })
  })
  return map
}

export function colorOf(map, tag) {
  if (!tag) return KNOWN.default
  if (map && map[tag] !== undefined) return map[tag]
  return KNOWN[tag] || KNOWN.default
}

/** 取一条记录的展示标签数组（迁移后统一 tags[]，旧档回退 category） */
export function tagsOf(rec) {
  if (Array.isArray(rec && rec.tags) && rec.tags.length) return rec.tags
  if (rec && rec.category) return [rec.category]
  return []
}
