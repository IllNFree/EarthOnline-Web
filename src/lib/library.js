// ===== 书库 / 媒体库增强：结构化字段 + 旧 tags 双向兼容 =====
// 旧数据只有 tags（「在读」「进度:60」「评分:9」「作者:xxx」「年份:2020」），
// 新数据写结构化字段（status/progress/rating/creator/year/genres/...）并同步回 tags，
// 保证旧 UI、画布看板、Android 端读 tags 仍能拿到一致信息。

export const BOOK_STATUS = ['想读', '在读', '已读', '搁置']
export const MEDIA_STATUS = ['想看', '在看', '看过', '想看', '搁置', '弃剧']
export const MEDIA_STATUS_ALL = ['想看', '在看', '看过', '搁置', '弃剧']
// v3.2.11：音乐条目独立状态词（想听 / 在听 / 听过 / 搁置），与影视状态互不混用
export const MUSIC_STATUS = ['想听', '在听', '听过', '搁置']
export const ALL_STATUS = ['想读', '在读', '已读', '想看', '在看', '看过', '搁置', '弃剧', '想玩', '在玩', '玩过', '想听', '在听', '听过']
const SYS_TAG_RE = /^(状态|进度|评分|格式|作者|年份|导演|平台|页码|集数|出版社|ISBN|豆瓣|分类):/i
const SYS_TAGS = ['图书', '电影', '电视剧', '动漫', '音乐', '游戏', ...ALL_STATUS]

const clampN = (v, min, max) => {
  const n = Number(v)
  if (v === '' || v === null || v === undefined || !Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, n))
}
const dateStr = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '')
const slug = (v) => String(v || '').trim().slice(0, 4000)
// 音源地址：远程 http(s)，以及站内相对路径（如 /audio/demo-loop.wav），确保本地音源存入媒体库后仍可点播
const audioUrlOf = (v) => { const s = String(v || '').trim().slice(0, 2000); return /^(?:https?:\/\/|\/(?!\/)|\.{1,2}\/)/i.test(s) ? s : '' }

function tagsOf(rec) { return Array.isArray(rec && rec.tags) ? rec.tags.map(String) : [] }

/** 从标签读取旧格式值（如 进度:60 / 评分:9） */
export function tagVal(rec, prefix) {
  const t = tagsOf(rec).find((x) => x.startsWith(prefix))
  if (!t) return null
  const v = t.slice(prefix.length).trim()
  return v === '' ? true : v
}

/** 是否系统标签（类别 / 状态词 / key:value） */
export function isSysTag(t) {
  return SYS_TAGS.includes(String(t)) || SYS_TAG_RE.test(String(t))
}

/** 用户自定义分类（任意非系统标签） */
export function categoryOf(rec) {
  const hit = tagsOf(rec).find((t) => !isSysTag(t))
  return hit ? String(hit) : ''
}

/** 结构化状态，优先字段，回退旧标签 */
export function statusOf(rec) {
  if (!rec) return ''
  if (rec.status && ALL_STATUS.includes(rec.status)) return rec.status
  const s = tagVal(rec, '状态:')
  if (s && s !== true && ALL_STATUS.includes(String(s))) return String(s)
  return tagsOf(rec).find((x) => ALL_STATUS.includes(x)) || ''
}

/** 进度 0-100：优先结构化 progress / 页码 / 集数，回退旧标签 */
export function progressOf(rec) {
  if (!rec) return 0
  const p = clampN(rec.progress, 0, 100)
  if (p !== null) return Math.round(p)
  const tp = clampN(rec.totalPages, 1, 999999)
  const cp = clampN(rec.currentPage, 0, 999999)
  if (tp && cp !== null) return Math.min(100, Math.round((cp / tp) * 100))
  const te = clampN(rec.totalEpisodes, 1, 99999)
  const ce = clampN(rec.currentEpisode, 0, 99999)
  if (te && ce !== null) return Math.min(100, Math.round((ce / te) * 100))
  const v = tagVal(rec, '进度:')
  const n = Number(String(v || '').replace('%', ''))
  if (Number.isFinite(n) && n >= 0) return Math.min(100, Math.round(n))
  if (['已读', '看过', '玩过', '听过'].includes(statusOf(rec))) return 100
  return 0
}

export function ratingOf(rec) {
  if (!rec) return null
  const r = clampN(rec.rating, 0, 10)
  if (r !== null) return r > 0 ? Math.round(r * 10) / 10 : null
  const v = tagVal(rec, '评分:')
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.min(10, n) : null
}

export function creatorOf(rec) {
  if (!rec) return ''
  if (rec.creator) return String(rec.creator)
  const a = tagVal(rec, '作者:') || tagVal(rec, '导演:')
  if (a && a !== true) return String(a)
  // 旧数据作者写在 content 首段
  const c = String(rec.content || '').split(/\s*[·|]\s*/)[0]
  return c && c.length <= 40 && !/^\d{4}/.test(c) ? c : ''
}

export function yearOf(rec) {
  if (!rec) return ''
  if (/^\d{4}$/.test(String(rec.year || ''))) return String(rec.year)
  const y = tagVal(rec, '年份:')
  if (y && /^\d{4}$/.test(String(y))) return String(y)
  const m = String(rec.content || '').match(/\b(19|20)\d{2}\b/)
  return m ? m[0] : ''
}

export function genresOf(rec) {
  if (!rec) return []
  const g = Array.isArray(rec.genres) ? rec.genres.filter(Boolean).map(String) : []
  if (g.length) return g
  const t = tagVal(rec, '类型:')
  return t && t !== true ? String(t).split(/[、,/]/).map((s) => s.trim()).filter(Boolean) : []
}

export function isFavorite(rec) { return !!(rec && rec.favorite) }

/** 清洗结构化字段（用于 sanitizeState） */
export function sanitizeLibrary(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {})
  const arr = (a) => (Array.isArray(a) ? a : [])
  return {
    status: ALL_STATUS.includes(r.status) ? r.status : '',
    progress: clampN(r.progress, 0, 100),
    rating: clampN(r.rating, 0, 10),
    creator: slug(r.creator).slice(0, 120),
    year: /^\d{4}$/.test(String(r.year || '')) ? String(r.year) : '',
    genres: arr(r.genres).map((g) => slug(g).slice(0, 30)).filter(Boolean).slice(0, 12),
    favorite: !!r.favorite,
    startedAt: dateStr(r.startedAt),
    finishedAt: dateStr(r.finishedAt),
    extraMeta: obj(r.extraMeta),
    // 图书进阶
    totalPages: clampN(r.totalPages, 0, 999999),
    currentPage: clampN(r.currentPage, 0, 999999),
    publisher: slug(r.publisher).slice(0, 120),
    isbn: slug(r.isbn).slice(0, 40),
    location: slug(r.location).slice(0, 120),
    series: slug(r.series).slice(0, 120),
    readingLogs: arr(r.readingLogs).filter((x) => x && typeof x === 'object').map((x) => ({
      at: dateStr(x.at) || dateStr(x.date) || '', page: clampN(x.page, 0, 999999), note: slug(x.note).slice(0, 500), text: slug(x.text).slice(0, 500)
    })).slice(-300),
    quotes: arr(r.quotes).filter((x) => x && typeof x === 'object').map((x) => ({
      text: slug(x.text).slice(0, 1000), page: clampN(x.page, 0, 999999), at: dateStr(x.at) || ''
    })).filter((x) => x.text).slice(-300),
    // 媒体进阶
    totalEpisodes: clampN(r.totalEpisodes, 0, 99999),
    currentEpisode: clampN(r.currentEpisode, 0, 99999),
    season: clampN(r.season, 0, 9999),
    episodeLogs: arr(r.episodeLogs).filter((x) => x && typeof x === 'object').map((x) => ({
      season: clampN(x.season, 0, 9999), episode: clampN(x.episode, 0, 99999),
      rating: clampN(x.rating, 0, 10), note: slug(x.note).slice(0, 300), at: dateStr(x.at) || ''
    })).slice(-500),
    rewatchCount: clampN(r.rewatchCount, 0, 999) || 0,
    platform: slug(r.platform).slice(0, 80),
    durationMinutes: clampN(r.durationMinutes, 0, 99999),
    lists: arr(r.lists).map((g) => slug(g).slice(0, 40)).filter(Boolean).slice(0, 20),
    // 音乐在线音频（Audius 完整播放 / iTunes 30 秒试听），供画布音乐卡联动
    audioUrl: audioUrlOf(r.audioUrl),
    audioSource: slug(r.audioSource).slice(0, 40),
    audioPreview: !!r.audioPreview
  }
}

/**
 * 把结构化字段同步回旧 tags：保留类别 / 自定义分类 / 格式等标签，
 * 去掉旧的系统派生标签后重新写入（幂等）。
 */
export function syncLibraryTags(rec) {
  if (!rec) return
  // 旧数据只有 tags：先把标签里的旧值回填到缺失的结构化字段，避免同步时丢状态/进度
  if (!rec.status) {
    const st = tagVal(rec, '状态:')
    if (st && st !== true && ALL_STATUS.includes(String(st))) rec.status = String(st)
    else {
      const w = tagsOf(rec).find((x) => ALL_STATUS.includes(x))
      if (w) rec.status = w
    }
  }
  if (rec.rating === null || rec.rating === undefined) {
    const r = Number(tagVal(rec, '评分:'))
    if (Number.isFinite(r) && r > 0) rec.rating = Math.min(10, r)
  }
  if (rec.progress === null || rec.progress === undefined) {
    const v = tagVal(rec, '进度:')
    const n = Number(String(v || '').replace('%', ''))
    if (Number.isFinite(n) && n >= 0) rec.progress = Math.min(100, Math.round(n))
  }
  if (!rec.creator) {
    const a = tagVal(rec, '作者:') || tagVal(rec, '导演:')
    if (a && a !== true) rec.creator = String(a).slice(0, 120)
  }
  if (!rec.year) {
    const y = tagVal(rec, '年份:')
    if (y && /^\d{4}$/.test(String(y))) rec.year = String(y)
  }
  if ((!rec.genres || !rec.genres.length)) {
    const g = tagVal(rec, '类型:')
    if (g && g !== true) rec.genres = String(g).split(/[、,/]/).map((s) => s.trim()).filter(Boolean)
  }
  const keep = tagsOf(rec).filter((t) => !(SYS_TAG_RE.test(t) || ALL_STATUS.includes(t)))
  const add = []
  const st = rec.status
  if (st && ALL_STATUS.includes(st)) add.push(st)
  const p = clampN(rec.progress, 0, 100)
  if (p !== null) add.push('进度:' + Math.round(p))
  else if (rec.totalPages && rec.currentPage !== null) add.push('进度:' + Math.min(100, Math.round((rec.currentPage / rec.totalPages) * 100)))
  else if (rec.totalEpisodes && rec.currentEpisode !== null) add.push('进度:' + Math.min(100, Math.round((rec.currentEpisode / rec.totalEpisodes) * 100)))
  const rt = clampN(rec.rating, 0, 10)
  if (rt !== null && rt > 0) add.push('评分:' + rt)
  if (rec.creator) add.push((isMediaRec(rec) && !isBookRec(rec) ? '导演:' : '作者:') + String(rec.creator).slice(0, 40))
  if (/^\d{4}$/.test(String(rec.year || ''))) add.push('年份:' + rec.year)
  if (rec.platform) add.push('平台:' + String(rec.platform).slice(0, 30))
  if (rec.publisher) add.push('出版社:' + String(rec.publisher).slice(0, 40))
  if (rec.isbn) add.push('ISBN:' + String(rec.isbn).slice(0, 24))
  add.forEach((t) => { if (!keep.includes(t)) keep.push(t) })
  rec.tags = keep
}

function isBookRec(rec) { return tagsOf(rec).includes('图书') || rec.kind === '图书' }
function isMediaRec(rec) { return tagsOf(rec).some((t) => ['电影', '电视剧', '动漫', '音乐', '游戏'].includes(t)) || ['电影', '电视剧', '动漫', '音乐', '游戏'].includes(rec.kind) }

/** 应用结构化 patch 到记录（含自动推导 progress、startedAt/finishedAt、同步 tags） */
export function applyLibraryPatch(rec, patch) {
  if (!rec || !patch || typeof patch !== 'object') return rec
  const n = (v, min, max) => {
    if (v === '' || v === null || v === undefined) return null
    return clampN(v, min, max)
  }
  if (patch.status !== undefined) rec.status = ALL_STATUS.includes(patch.status) ? patch.status : ''
  if (patch.creator !== undefined) rec.creator = slug(patch.creator).slice(0, 120)
  if (patch.year !== undefined) rec.year = /^\d{4}$/.test(String(patch.year)) ? String(patch.year) : ''
  if (patch.genres !== undefined) rec.genres = (Array.isArray(patch.genres) ? patch.genres : String(patch.genres).split(/[,，、/]/)).map((g) => slug(g).slice(0, 30)).filter(Boolean).slice(0, 12)
  if (patch.favorite !== undefined) rec.favorite = !!patch.favorite
  if (patch.cover !== undefined) rec.cover = String(patch.cover || '')
  if (patch.startedAt !== undefined) rec.startedAt = dateStr(patch.startedAt)
  if (patch.finishedAt !== undefined) rec.finishedAt = dateStr(patch.finishedAt)
  if (patch.rating !== undefined) rec.rating = n(patch.rating, 0, 10)
  // 图书
  if (patch.totalPages !== undefined) rec.totalPages = n(patch.totalPages, 0, 999999)
  if (patch.currentPage !== undefined) rec.currentPage = n(patch.currentPage, 0, 999999)
  if (patch.publisher !== undefined) rec.publisher = slug(patch.publisher).slice(0, 120)
  if (patch.isbn !== undefined) rec.isbn = slug(patch.isbn).slice(0, 40)
  if (patch.location !== undefined) rec.location = slug(patch.location).slice(0, 120)
  if (patch.series !== undefined) rec.series = slug(patch.series).slice(0, 120)
  // 媒体
  if (patch.totalEpisodes !== undefined) rec.totalEpisodes = n(patch.totalEpisodes, 0, 99999)
  if (patch.currentEpisode !== undefined) rec.currentEpisode = n(patch.currentEpisode, 0, 99999)
  if (patch.season !== undefined) rec.season = n(patch.season, 0, 9999)
  if (patch.rewatchCount !== undefined) rec.rewatchCount = Math.max(0, Math.round(Number(patch.rewatchCount) || 0))
  if (patch.platform !== undefined) rec.platform = slug(patch.platform).slice(0, 80)
  if (patch.durationMinutes !== undefined) rec.durationMinutes = n(patch.durationMinutes, 0, 99999)
  if (patch.lists !== undefined) rec.lists = (Array.isArray(patch.lists) ? patch.lists : String(patch.lists).split(/[,，、]/)).map((g) => slug(g).slice(0, 40)).filter(Boolean).slice(0, 20)
  if (patch.audioUrl !== undefined) rec.audioUrl = audioUrlOf(patch.audioUrl)
  if (patch.audioSource !== undefined) rec.audioSource = slug(patch.audioSource).slice(0, 40)
  if (patch.audioPreview !== undefined) rec.audioPreview = !!patch.audioPreview
  if (patch.extraMeta !== undefined) rec.extraMeta = (patch.extraMeta && typeof patch.extraMeta === 'object') ? patch.extraMeta : {}
  if (patch.readingLogs !== undefined && Array.isArray(patch.readingLogs)) rec.readingLogs = patch.readingLogs.slice(-300)
  if (patch.quotes !== undefined && Array.isArray(patch.quotes)) rec.quotes = patch.quotes.slice(-300)
  if (patch.episodeLogs !== undefined && Array.isArray(patch.episodeLogs)) rec.episodeLogs = patch.episodeLogs.slice(-500)
  if (patch.progress !== undefined) {
    rec.progress = n(patch.progress, 0, 100)
    // 进度与页码/集数联动
    if (rec.progress !== null && rec.totalPages) rec.currentPage = Math.round((rec.progress / 100) * rec.totalPages)
    else if (rec.progress !== null && rec.totalEpisodes) rec.currentEpisode = Math.round((rec.progress / 100) * rec.totalEpisodes)
  } else if (patch.currentPage !== undefined || patch.totalPages !== undefined) {
    if (rec.totalPages && rec.currentPage !== null) rec.progress = Math.min(100, Math.round((rec.currentPage / rec.totalPages) * 100))
  } else if (patch.currentEpisode !== undefined || patch.totalEpisodes !== undefined) {
    if (rec.totalEpisodes && rec.currentEpisode !== null) rec.progress = Math.min(100, Math.round((rec.currentEpisode / rec.totalEpisodes) * 100))
  }
  // 状态自动推进进度与日期
  if (patch.status !== undefined) {
    if (['在看', '在读', '在玩', '在听'].includes(rec.status) && !rec.startedAt) rec.startedAt = new Date().toISOString().slice(0, 10)
    if (['已读', '看过', '玩过', '听过'].includes(rec.status)) {
      if (rec.progress === null || rec.progress === undefined) rec.progress = 100
      if (!rec.finishedAt) rec.finishedAt = new Date().toISOString().slice(0, 10)
    }
    if (rec.status === '想读' || rec.status === '想看' || rec.status === '想听') {
      // 仅当没有显式进度/页码/集数时才归零，避免覆盖导入的阅读进度
      const hasExplicit = patch.progress !== undefined || patch.currentPage !== undefined || patch.currentEpisode !== undefined
      if (!hasExplicit) rec.progress = 0
    }
  }
  syncLibraryTags(rec)
  return rec
}

/** 建立新记录时的结构化默认值（与 sanitizeLibrary 同构） */
export function libraryDefaults(raw) { return sanitizeLibrary(raw) }

/** 年度回顾：统计某年的收藏完成情况 */
export function annualReview(list, year) {
  const y = String(year || new Date().getFullYear())
  const rows = (list || []).filter((x) => !x.deletedAt)
  const inYear = (d) => String(d || '').startsWith(y)
  const finished = rows.filter((x) => {
    if (['已读', '看过', '玩过', '听过'].includes(statusOf(x))) return !x.finishedAt || inYear(x.finishedAt) || String(x.createdAt || '').startsWith(y)
    return inYear(x.finishedAt)
  })
  const rated = rows.map(ratingOf).filter((v) => v !== null)
  const genreCount = {}
  rows.forEach((x) => genresOf(x).forEach((g) => { genreCount[g] = (genreCount[g] || 0) + 1 }))
  categoryCount(rows).forEach(([k, v]) => { if (k && k !== '未分类') genreCount[k] = (genreCount[k] || 0) + v })
  const creatorCount = {}
  rows.forEach((x) => { const c = creatorOf(x); if (c) creatorCount[c] = (creatorCount[c] || 0) + 1 })
  const months = Array(12).fill(0)
  finished.forEach((x) => {
    const m = Number(String(x.finishedAt || x.createdAt || '').slice(5, 7)) - 1
    if (m >= 0 && m < 12) months[m] += 1
  })
  const pages = rows.reduce((s, x) => s + (Number(x.currentPage) || 0), 0)
  const episodes = rows.reduce((s, x) => s + (Number(x.currentEpisode) || 0), 0)
  const top = (obj, n = 5) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }))
  return {
    year: y, total: rows.length, finished: finished.length,
    favorite: rows.filter(isFavorite).length,
    avgRating: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null,
    pages, episodes, months, topGenres: top(genreCount), topCreators: top(creatorCount)
  }
}

function categoryCount(rows) {
  const m = {}
  rows.forEach((x) => { const c = categoryOf(x) || '未分类'; m[c] = (m[c] || 0) + 1 })
  return Object.entries(m).sort((a, b) => b[1] - a[1])
}
