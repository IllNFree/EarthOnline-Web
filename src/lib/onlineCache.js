// ===== 在线资源：本地缓存 + 请求去重 + 封面图片加速 =====
// 主流做法：查询结果做短期缓存（TTL）避免重复打第三方接口；同一关键词在途请求只发一次；
// 封面统一交给图片 CDN/代理做缩放与 WebP 压缩，再由浏览器懒加载。
const CACHE_KEY = 'eo:online:cache:v1'
const TTL = 24 * 60 * 60 * 1000
const MAX_ENTRIES = 80

let mem = null
function load() {
  if (mem) return mem
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const obj = raw ? JSON.parse(raw) : null
    mem = obj && typeof obj === 'object' ? obj : {}
  } catch (e) {
    mem = {}
  }
  return mem
}
function save() {
  try {
    const s = load()
    const keys = Object.keys(s)
    // 过期 2 倍 TTL 的条目直接丢弃，超出上限按时间淘汰
    const now = Date.now()
    keys.forEach((k) => { if (now - (s[k].at || 0) > TTL * 2) delete s[k] })
    const left = Object.keys(s)
    if (left.length > MAX_ENTRIES) {
      left.sort((a, b) => (s[a].at || 0) - (s[b].at || 0))
      left.slice(0, left.length - MAX_ENTRIES).forEach((k) => { delete s[k] })
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(s))
  } catch (e) { /* 隐私模式 / 超限：忽略 */ }
}

const inflight = new Map()

/** 带 TTL 与在途去重的查询缓存；data 为空时默认不写入 */
export async function cachedQuery(key, fetcher, opts) {
  const k = String(key)
  const o = opts || {}
  const ttl = o.ttl || TTL
  const shouldCache = o.shouldCache || ((v) => Array.isArray(v) && v.length > 0)
  const s = load()
  const hit = s[k]
  if (hit && Date.now() - (hit.at || 0) < ttl) return hit.data
  if (inflight.has(k)) return inflight.get(k)
  const p = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      if (shouldCache(data)) { s[k] = { at: Date.now(), data }; save() }
      return data
    })
    .finally(() => { inflight.delete(k) })
  inflight.set(k, p)
  return p
}

export function clearOnlineCache() {
  mem = {}
  try { localStorage.removeItem(CACHE_KEY) } catch (e) { /* ignore */ }
}

// 需要走图片代理的封面域名（第三方 CDN 在国内可能慢或不可达）
const PROXY_HOSTS = [
  'mzstatic.com', 'openlibrary.org', 'tvmaze.com', 'kitsu.io', 'jikan.moe',
  'myanimelist.net', 'eccdnx.com', 'steamstatic.com', 'cheapshark.com', 'steampowered.com'
]

/** 封面 URL 加速：命中已知域名时走 wsrv.nl 缩放 + WebP；其余原样返回 */
export function coverUrlFor(url, w = 400) {
  const u = String(url || '')
  if (!/^https?:\/\//i.test(u)) return u
  if (u.indexOf('wsrv.nl') >= 0) return u
  let host = ''
  try { host = new URL(u).hostname.toLowerCase() } catch (e) { return u }
  if (!PROXY_HOSTS.some((h) => host.indexOf(h) >= 0)) return u
  return 'https://wsrv.nl/?url=' + encodeURIComponent(u) + '&w=' + Math.round(w) + '&output=webp&q=78'
}

/** 图片加载失败时的兜底：wsrv 失败换备用代理，再退回原图，最后隐藏 */
export function coverFallback(e, original) {
  const el = e && e.target
  if (!el) return
  const orig = String(original || '')
  const step = Number(el.dataset.fb || 0)
  // 1) 主代理（wsrv.nl）失败 → 换备用代理 images.weserv.nl
  if (step === 0 && /^https?:\/\//i.test(orig) && /wsrv\.nl/i.test(el.src)) {
    el.dataset.fb = '1'
    el.src = 'https://images.weserv.nl/?url=' + encodeURIComponent(orig.replace(/^https?:\/\//i, '')) + '&w=400&output=webp'
    return
  }
  // 2) 备用代理失败 → 原图直连
  if (orig && el.src !== orig && /^https?:\/\//i.test(orig)) {
    el.dataset.fb = '2'
    el.src = orig
    return
  }
  el.style.visibility = 'hidden'
}
