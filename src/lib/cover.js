// ===== 链接封面：后端抓取 og:image / twitter:image，失败回退站点 favicon / 稳定渐变占位 =====
// 后端只返回图片 URL，不转发图片二进制；任何失败都静默返回 null，不阻塞保存流程。
import { loadCloudConfig } from './cloud.js'
import { isImageUrl } from './linkImport.js'

const COVER_TIMEOUT_MS = 10000

function baseOf(cfg) {
  return String((cfg && cfg.baseUrl) || '').replace(/\/+$/, '')
}

function hostOf(url) {
  try {
    const u = new URL(String(url))
    return /^https?:$/.test(u.protocol) ? u.hostname : ''
  } catch (e) {
    return ''
  }
}

/** 调用云函数 /api/cover 取封面：返回图片 URL，取不到返回 null。 */
export async function fetchLinkCover(url) {
  const link = String(url || '').trim()
  if (!/^https?:\/\//i.test(link)) return null
  const cfg = loadCloudConfig()
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), COVER_TIMEOUT_MS) : null
  try {
    const res = await fetch(baseOf(cfg) + '/api/cover?url=' + encodeURIComponent(link), {
      method: 'GET',
      ...(ctrl ? { signal: ctrl.signal } : {})
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    const image = data && data.ok && typeof data.url === 'string' ? data.url : ''
    return /^https?:\/\//i.test(image) ? image : null
  } catch (e) {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** v3.1.2：轻量版链接导入 —— 通过服务端读取公开页面元数据（标题/价格/封面/平台） */
export async function fetchProductMeta(url) {
  const link = String(url || '').trim()
  if (!/^https?:\/\//i.test(link)) return { ok: false, error: '链接不合法' }
  if (isImageUrl(link)) {
    let title = '图片'
    try {
      const u = new URL(link)
      const base = u.pathname.split('/').filter(Boolean).pop() || ''
      title = decodeURIComponent(base).replace(/\.[a-z0-9]{2,5}$/i, '') || '图片'
    } catch (e) {}
    return { ok: true, url: link, platformLabel: '图片链接', title, price: null, currency: 'CNY', image: link, isImage: true }
  }
  const cfg = loadCloudConfig()
  const remoteBase = baseOf(cfg)
  const origins = [remoteBase]
  if (typeof window !== 'undefined' && /(^|\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/.test(remoteBase)) {
    origins.push('')
  }
  let lastError = ''
  for (const origin of origins) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null
    try {
      const res = await fetch(origin + '/api/product-meta?url=' + encodeURIComponent(link), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        ...(ctrl ? { signal: ctrl.signal } : {})
      })
      if (!res.ok) { lastError = '解析服务返回 HTTP ' + res.status; continue }
      const data = await res.json().catch(() => null)
      if (data && typeof data === 'object') return data
      lastError = '解析服务返回内容异常'
    } catch (e) {
      lastError = (e && e.name === 'AbortError') ? '解析超时' : '无法连接解析服务'
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  return { ok: false, error: lastError || '解析服务不可用' }
}

/** 站点 favicon（DuckDuckGo 图标服务），用于封面抓取失败时的静默回退。 */
export function faviconFor(url) {
  const host = hostOf(url)
  return host ? 'https://icons.duckduckgo.com/ip3/' + host + '.ico' : ''
}

// 固定色板（与主题呼应），按域名哈希取色，保证同一链接每次颜色一致（不引入新的随机色）。
const COVER_GRADIENTS = [
  ['#F7C873', '#E9835B'],
  ['#8FB8A8', '#5E8F7C'],
  ['#A9B7E8', '#6E7FBF'],
  ['#D6A8C8', '#A76F92'],
  ['#E3B7A0', '#BF8567'],
  ['#9FCAD6', '#5D97A8'],
  ['#C9C08C', '#9C9159'],
  ['#B8A8D6', '#8270A8']
]

/** 无封面占位：域名首字 + 稳定渐变色（同域名恒定）。 */
export function coverFallback(url) {
  const host = hostOf(url)
  const name = host.replace(/^www\./, '')
  const initial = (name.charAt(0) || '·').toUpperCase()
  let seed = 0
  for (let i = 0; i < host.length; i += 1) seed = (seed + host.charCodeAt(i)) % 9973
  const pair = COVER_GRADIENTS[seed % COVER_GRADIENTS.length]
  return { initial, gradient: `linear-gradient(135deg, ${pair[0]} 0%, ${pair[1]} 100%)` }
}
