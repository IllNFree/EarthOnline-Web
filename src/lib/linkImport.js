// v3.1.2：轻量版购物/网页链接导入 —— 平台识别、链接规范化、价格文本解析
const PLATFORMS = [
  { key: 'taobao', label: '淘宝', test: /(^|\.)taobao\.com$/i },
  { key: 'tmall', label: '天猫', test: /(^|\.)tmall\.com$/i },
  { key: 'jd', label: '京东', test: /(^|\.)jd\.com$|(^|\.)3\.cn$/i },
  { key: 'pdd', label: '拼多多', test: /(^|\.)pinduoduo\.com$|(^|\.)yangkeduo\.com$/i },
  { key: '1688', label: '1688', test: /(^|\.)1688\.com$/i },
  { key: 'douyin', label: '抖音商城', test: /(^|\.)douyin\.com$|(^|\.)jinritemai\.com$/i },
  { key: 'xiaohongshu', label: '小红书', test: /(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$/i },
  { key: 'suning', label: '苏宁易购', test: /(^|\.)suning\.com$/i },
  { key: 'amazon', label: '亚马逊', test: /(^|\.)amazon\.[a-z.]+$/i },
  { key: 'bilibili', label: '哔哩哔哩', test: /(^|\.)bilibili\.com$|(^|\.)b23\.tv$/i }
]

/** 从任意文本里提取第一个 http(s) 链接（兼容 PWA 分享的 text 字段） */
export function extractFirstUrl(raw) {
  const m = String(raw || '').match(/https?:\/\/[^\s<>"'，。；、）)】\]]+/i)
  return m ? m[0].replace(/[.,;!?]+$/, '') : ''
}

/** 规范化导入链接：支持直接传链接或分享文本；非 http(s) 返回空串 */
export function normalizeImportUrl(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  const found = /^https?:\/\//i.test(s) ? s : extractFirstUrl(s)
  if (!found) return ''
  try {
    const u = new URL(found)
    if (!/^https?:$/.test(u.protocol)) return ''
    return u.toString()
  } catch (e) {
    return ''
  }
}

export function hostOf(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./i, '').toLowerCase()
  } catch (e) {
    return ''
  }
}

export function isImageUrl(url) {
  try {
    const u = new URL(String(url))
    return /\.(png|jpe?g|webp|gif|bmp|avif|svg)(\?|#|$)/i.test(u.pathname + u.search)
  } catch (e) {
    return false
  }
}

/** 识别购物/内容平台，返回 { key, label }；未知站点返回 other */
export function detectPlatform(url) {
  const host = (() => {
    try {
      return new URL(String(url)).hostname
    } catch (e) {
      return ''
    }
  })()
  if (!host) return { key: 'other', label: '网页链接' }
  const hit = PLATFORMS.find((p) => p.test.test(host))
  if (hit) return { key: hit.key, label: hit.label }
  if (isImageUrl(url)) return { key: 'image', label: '图片链接' }
  return { key: 'other', label: '网页链接' }
}

/** 价格文本 -> 数字（支持 ¥1,299.00 / 1.2K / 1.2万 / 129元） */
export function parsePriceText(raw) {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : null
  let s = String(raw).trim().replace(/,/g, '').replace(/\s+/g, '')
  if (!s) return null
  let mult = 1
  if (/[kK]/.test(s)) { mult = 1000; s = s.replace(/[kK]/g, '') }
  if (/万/.test(s)) { mult = 10000; s = s.replace(/万/g, '') }
  const m = s.match(/\d+(?:\.\d+)?/)
  if (!m) return null
  const n = Number(m[0]) * mult
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return null
  return Math.round(n * 100) / 100
}

/** 解析结果里的图片/标题兜底清洗 */
export function cleanImportedTitle(title) {
  return String(title || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*[|｜\-–—_]\s*(淘宝网|淘宝|天猫|京东|拼多多|1688|抖音商城|小红书|苏宁易购|Amazon\.com|亚马逊).*$/i, '')
    .trim()
    .slice(0, 120)
}
