// v3.1.2：轻量版链接导入解析（本地 dev/preview 中间件使用）
// 只读取公开页面元数据：og:title / og:image / JSON-LD Product / price 元信息；不登录、不绕过平台风控。
const TIMEOUT_MS = 9000
const MAX_BYTES = 3 * 1024 * 1024
const MAX_REDIRECTS = 4
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const p = h.split('.').map(Number)
    if (p[0] === 10 || p[0] === 127 || p[0] === 0) return true
    if (p[0] === 169 && p[1] === 254) return true
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true
    if (p[0] === 192 && p[1] === 168) return true
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true
  }
  return false
}

export function publicHttpUrl(raw) {
  let u
  try {
    u = new URL(String(raw || '').trim())
  } catch (e) {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (isPrivateHost(u.hostname)) return null
  return u
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)) } catch (e) { return '' }
    })
    .replace(/&#(\d+);/g, (_, n) => {
      try { return String.fromCodePoint(Number(n)) } catch (e) { return '' }
    })
}

function attrOf(tag, name) {
  const m = String(tag).match(new RegExp('\\b' + name + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i'))
  return m ? m[2] : ''
}

function absUrl(raw, base) {
  try {
    const s = decodeEntities(String(raw || '').trim())
    if (!s) return ''
    const u = new URL(s, base)
    return /^https?:$/.test(u.protocol) ? u.toString() : ''
  } catch (e) {
    return ''
  }
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function cleanTitle(raw) {
  return stripTags(raw)
    .replace(/\s*[|｜\-–—_]\s*(淘宝网|淘宝|天猫|京东|拼多多|1688|抖音商城|小红书|苏宁易购|Amazon\.com|亚马逊).*$/i, '')
    .trim()
    .slice(0, 160)
}

function platformOf(url) {
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch (e) {}
  if (/(^|\.)taobao\.com$/.test(host)) return '淘宝'
  if (/(^|\.)tmall\.com$/.test(host)) return '天猫'
  if (/(^|\.)jd\.com$|(^|\.)3\.cn$/.test(host)) return '京东'
  if (/(^|\.)pinduoduo\.com$|(^|\.)yangkeduo\.com$/.test(host)) return '拼多多'
  if (/(^|\.)1688\.com$/.test(host)) return '1688'
  if (/(^|\.)douyin\.com$|(^|\.)jinritemai\.com$/.test(host)) return '抖音商城'
  if (/(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$/.test(host)) return '小红书'
  if (/(^|\.)suning\.com$/.test(host)) return '苏宁易购'
  if (/(^|\.)amazon\.[a-z.]+$/.test(host)) return '亚马逊'
  return '网页链接'
}

function parsePrice(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null
  const s = String(v).replace(/,/g, '').trim()
  const m = s.match(/\d+(?:\.\d+)?/)
  if (!m) return null
  const n = Number(m[0])
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return null
  return Math.round(n * 100) / 100
}

const pickImage = (images) => {
  if (!images) return ''
  if (typeof images === 'string') return images
  if (Array.isArray(images)) {
    const first = images.find((x) => typeof x === 'string') || images.find((x) => x && typeof x === 'object' && (x.url || x.contentUrl))
    return first ? (typeof first === 'string' ? first : (first.url || first.contentUrl || '')) : ''
  }
  if (typeof images === 'object') return String(images.url || images.contentUrl || '')
  return ''
}
const nameOf = (v) => {
  if (!v) return ''
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return v.map((x) => nameOf(x)).filter(Boolean).join('、')
  if (typeof v === 'object') return String(v.name || '')
  return ''
}
const yearOfDate = (s) => { const m = String(s || '').match(/\b(19|20)\d{2}\b/); return m ? m[0] : '' }

function walkJsonLd(node, out) {
  if (!node) return
  if (Array.isArray(node)) {
    node.forEach((n) => walkJsonLd(n, out))
    return
  }
  if (typeof node !== 'object') return
  const types = Array.isArray(node['@type']) ? node['@type'].map(String) : [String(node['@type'] || '')]
  const has = (re) => types.some((t) => re.test(t))
  const isProduct = has(/product/i)
  const isBook = has(/book|comic/i)
  const isMovie = has(/movie/i)
  const isTv = has(/tvseries|tvseason|tvepisode|tvshow/i)
  const isMusic = has(/musicalbum|musicrecording|musicplaylist/i)
  const isCreative = has(/creativework|article|webpage/i)
  if (isProduct || isBook || isMovie || isTv || isMusic || isCreative) {
    if (!out.title && node.name) out.title = String(node.name)
    if (!out.image) out.image = pickImage(node.image)
    if (!out.description && (node.description || node.abstract)) out.description = String(node.description || node.abstract).slice(0, 500)
    if (isBook && !out.mediaKind) out.mediaKind = '图书'
    else if (isMovie && !out.mediaKind) out.mediaKind = '电影'
    else if (isTv && !out.mediaKind) out.mediaKind = '电视剧'
    else if (isMusic && !out.mediaKind) out.mediaKind = '音乐'
    const creator = nameOf(node.author) || nameOf(node.director) || nameOf(node.actor && (Array.isArray(node.actor) ? node.actor : [node.actor])) || nameOf(node.byArtist) || nameOf(node.creator)
    if (!out.creator && creator) out.creator = creator.slice(0, 80)
    const year = yearOfDate(node.datePublished || node.releaseDate || node.dateCreated || node.startDate)
    if (!out.year && year) out.year = year
    if (!out.genres.length) {
      const g = Array.isArray(node.genre) ? node.genre : (node.genre ? [node.genre] : [])
      if (g.length) out.genres = g.map(String).filter(Boolean).slice(0, 6)
    }
    if (!out.totalPages && node.numberOfPages) out.totalPages = Number(node.numberOfPages) || null
    if (!out.isbn && node.isbn) out.isbn = String(node.isbn).slice(0, 24)
    if (!out.publisher && node.publisher) out.publisher = nameOf(node.publisher).slice(0, 80)
    if (!out.totalEpisodes && node.numberOfEpisodes) out.totalEpisodes = Number(node.numberOfEpisodes) || null
    if (!out.platform && node.partOfSeries) out.platform = nameOf(node.partOfSeries).slice(0, 40)
    if (node.aggregateRating && !out.siteRating) {
      const r = Number(node.aggregateRating.ratingValue)
      if (Number.isFinite(r) && r > 0) out.siteRating = r
    }
  }
  if (isProduct) {
    const offers = Array.isArray(node.offers) ? node.offers : (node.offers ? [node.offers] : [])
    for (const o of offers) {
      if (!o || typeof o !== 'object') continue
      const p = o.price ?? o.lowPrice ?? o.highPrice ?? (o.priceSpecification && o.priceSpecification.price)
      if (out.price === null && p !== undefined && p !== null && p !== '') out.price = parsePrice(p)
      if (!out.currency && o.priceCurrency) out.currency = String(o.priceCurrency)
    }
  }
  for (const k of Object.keys(node)) {
    const v = node[k]
    if (v && typeof v === 'object') walkJsonLd(v, out)
  }
}

/** 从 HTML 中提取商品/网页元数据 */
export function parseMetaFromHtml(html, baseUrl, finalUrl) {
  const text = String(html || '')
  const metaTags = text.match(/<meta\b[^>]*>/gi) || []
  const meta = {}
  for (const tag of metaTags) {
    const key = (attrOf(tag, 'property') || attrOf(tag, 'name') || attrOf(tag, 'itemprop')).trim().toLowerCase()
    const content = attrOf(tag, 'content')
    if (key && content && meta[key] === undefined) meta[key] = content
  }
  let title = meta['og:title'] || meta['twitter:title'] || meta['title'] || ''
  if (!title) {
    const m = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    if (m) title = m[1]
  }
  let image = meta['og:image:secure_url'] || meta['og:image:url'] || meta['og:image'] || meta['twitter:image'] || meta['twitter:image:src'] || meta['image'] || ''
  let price = parsePrice(meta['product:price:amount'] ?? meta['og:price:amount'] ?? meta['price'] ?? meta['product:price'] ?? '')
  let currency = meta['product:price:currency'] || meta['og:price:currency'] || ''

  // JSON-LD 补充/优先
  const ld = { title: '', image: '', price: null, currency: '', mediaKind: '', creator: '', year: '', genres: [], totalPages: null, isbn: '', publisher: '', totalEpisodes: null, platform: '', siteRating: null, description: '' }
  const blocks = text.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || []
  for (const block of blocks) {
    const body = block.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '').trim()
    if (!body) continue
    try {
      walkJsonLd(JSON.parse(body), ld)
    } catch (e) {
      // 部分站点 JSON-LD 尾部有多余字符，截取首个对象尝试
      try {
        const start = body.indexOf('{'), end = body.lastIndexOf('}')
        if (start >= 0 && end > start) walkJsonLd(JSON.parse(body.slice(start, end + 1)), ld)
      } catch (e2) {}
    }
  }
  if (ld.title && !cleanTitle(title)) title = ld.title
  if (!title && ld.title) title = ld.title
  if ((!image || !/^https?:\/\//i.test(image)) && ld.image) image = ld.image
  if (price === null && ld.price !== null) price = ld.price
  if (!currency && ld.currency) currency = ld.currency

  // link rel=image_src / itemprop=image
  if (!image) {
    const linkTag = text.match(/<link\b[^>]*rel\s*=\s*["'][^"']*image_src[^"']*["'][^>]*>/i)
    if (linkTag) image = attrOf(linkTag[0], 'href')
  }
  if (!image) {
    const itemImg = text.match(/<img\b[^>]*(?:itemprop\s*=\s*["']image["'][^>]*src\s*=\s*["']([^"']+)["']|src\s*=\s*["']([^"']+)["'][^>]*itemprop\s*=\s*["']image["'])/i)
    if (itemImg) image = itemImg[1] || itemImg[2] || ''
  }
  // 常见内嵌价格字段兜底
  if (price === null) {
    const m = text.match(/"(?:salePrice|currentPrice|lowPrice|price)"\s*:\s*"?(\d+(?:\.\d{1,2})?)"?/i)
    if (m) price = parsePrice(m[1])
  }
  if (price === null) {
    const m = text.match(/[¥￥]\s*(\d[\d,]*(?:\.\d{1,2})?)/)
    if (m) price = parsePrice(m[1])
  }
  image = absUrl(image, finalUrl || baseUrl) || ''
  const clean = cleanTitle(title) || cleanTitle(ld.title)
  const platformLabel = platformOf(finalUrl || baseUrl)
  // 图书 / 影视元数据兜底（og / meta / JSON-LD）
  const ogType = String(meta['og:type'] || '').toLowerCase()
  let mediaKind = ld.mediaKind || ''
  if (!mediaKind && /book/.test(ogType)) mediaKind = '图书'
  if (!mediaKind && /video\.movie/.test(ogType)) mediaKind = '电影'
  if (!mediaKind && /video\.(tv|episode)/.test(ogType)) mediaKind = '电视剧'
  if (!mediaKind && /music/.test(ogType)) mediaKind = '音乐'
  if (!mediaKind && (meta['book:author'] || meta['book:isbn'])) mediaKind = '图书'
  const creator = (meta['book:author'] || meta['video:director'] || meta['music:musician'] || ld.creator || '').slice(0, 80)
  const year = yearOfDate(meta['book:release_date'] || meta['video:release_date'] || meta['article:published_time'] || ld.year || '')
  const genresRaw = meta['article:section'] || meta['video:tag'] || ''
  const genres = ld.genres && ld.genres.length ? ld.genres : (genresRaw ? genresRaw.split(/[,，/]/).map((s) => s.trim()).filter(Boolean).slice(0, 6) : [])
  const totalPages = ld.totalPages || null
  const isbn = (meta['book:isbn'] || ld.isbn || '').slice(0, 24)
  const publisher = (meta['book:publisher'] || ld.publisher || '').slice(0, 80)
  const durationMinutes = Number(meta['video:duration']) ? Math.round(Number(meta['video:duration']) / 60) : (meta['og:video:duration'] ? Math.round(Number(meta['og:video:duration']) / 60) : null)
  return {
    ok: true,
    url: finalUrl || baseUrl,
    platformLabel,
    siteName: decodeEntities(meta['og:site_name'] || '') || platformLabel,
    title: clean,
    price: price === null ? null : price,
    currency: currency || 'CNY',
    image,
    isImage: false,
    description: decodeEntities(meta['og:description'] || meta['description'] || ld.description || '').slice(0, 300),
    mediaKind,
    creator,
    year,
    genres,
    totalPages,
    isbn,
    publisher,
    totalEpisodes: ld.totalEpisodes || null,
    platform: ld.platform || '',
    siteRating: ld.siteRating || null,
    durationMinutes: Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : null
  }
}

function isImageUrl(url) {
  try {
    const u = new URL(String(url))
    return /\.(png|jpe?g|webp|gif|bmp|avif|svg)(\?|#|$)/i.test(u.pathname + u.search)
  } catch (e) {
    return false
  }
}

function titleFromUrl(url) {
  try {
    const u = new URL(url)
    const base = u.pathname.split('/').filter(Boolean).pop() || ''
    try { return decodeURIComponent(base).replace(/\.[a-z0-9]{2,5}$/i, '') || '图片' } catch (e) { return base || '图片' }
  } catch (e) {
    return '图片'
  }
}

async function readHtmlLimited(res) {
  const len = Number(res.headers.get('content-length'))
  if (Number.isFinite(len) && len > MAX_BYTES) return ''
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BYTES) return ''
  return buf.toString('utf8')
}

/** 抓取并解析公开网页/图片链接；任何失败返回 { ok:false, error } */
export async function fetchLinkMeta(rawUrl) {
  const start = publicHttpUrl(rawUrl)
  if (!start) return { ok: false, error: '链接不合法或指向内网地址' }
  if (isImageUrl(start.toString())) {
    return {
      ok: true,
      url: start.toString(),
      platformLabel: '图片链接',
      siteName: start.hostname,
      title: titleFromUrl(start.toString()),
      price: null,
      currency: 'CNY',
      image: start.toString(),
      isImage: true
    }
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    let current = start.toString()
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const target = publicHttpUrl(current)
      if (!target) return { ok: false, error: '链接跳转不合法' }
      const res = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6' }
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc) return { ok: false, error: '页面重定向失败' }
        current = new URL(loc, target).toString()
        continue
      }
      if (!res.ok) return { ok: false, error: `目标页面返回 HTTP ${res.status}` }
      const type = String(res.headers.get('content-type') || '').toLowerCase()
      if (type.startsWith('image/')) {
        return {
          ok: true,
          url: target.toString(),
          platformLabel: '图片链接',
          siteName: target.hostname,
          title: titleFromUrl(target.toString()),
          price: null,
          currency: 'CNY',
          image: target.toString(),
          isImage: true
        }
      }
      if (type && !type.includes('html') && !type.startsWith('text/')) {
        return { ok: false, error: '该链接不是网页或图片' }
      }
      const html = await readHtmlLimited(res)
      if (!html) return { ok: false, error: '页面过大或为空' }
      return parseMetaFromHtml(html, target.toString(), target.toString())
    }
    return { ok: false, error: '重定向次数过多' }
  } catch (e) {
    const msg = (e && e.name === 'AbortError') ? '解析超时' : '无法读取目标页面'
    return { ok: false, error: msg }
  } finally {
    clearTimeout(timer)
  }
}
