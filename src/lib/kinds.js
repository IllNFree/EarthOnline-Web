// 收藏 / 书籍 / 媒体的类别判定（全站唯一来源）
// 约定：类别用平铺标签表达，如「图书」「电影」「电视剧」「动漫」「音乐」「游戏」。
// 不做数据迁移：判不出来的记录保持「无类别」，由调用方自行决定归属（背包兜底）。

export const BOOK_KINDS = ['图书']
export const MEDIA_KINDS = ['电影', '电视剧', '动漫', '音乐', '游戏']
const ALL_KINDS = [...BOOK_KINDS, ...MEDIA_KINDS]

/**
 * 取记录的主类别；优先 tags，其次 rec.kind，最后做少量低风险推断。
 * @returns {string} 命中的类别，未命中返回 ''
 */
export function kindOf(rec) {
  if (!rec) return ''
  const tags = (rec.tags || []).map(String)
  const direct = tags.find((t) => ALL_KINDS.includes(t))
  if (direct) return direct
  const declared = String(rec.kind || '')
  if (ALL_KINDS.includes(declared)) return declared
  // 只对「明显是书」的标签做推断，避免把普通收藏误判成媒体
  if (tags.some((t) => /^(格式|作者|出版社|ISBN):/i.test(t))) return '图书'
  return ''
}

export function isBook(rec) {
  return kindOf(rec) === '图书'
}

export function isMedia(rec) {
  return MEDIA_KINDS.includes(kindOf(rec))
}

/** 有明确类别的记录（书籍或媒体），不再进背包的「收藏」列表 */
export function hasKind(rec) {
  return !!kindOf(rec)
}
