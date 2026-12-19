// ===== 轻量瓦片地图引擎（Web Mercator + 视口裁剪 + LRU + 并发优先级队列）=====
// 设计目标（v2.3.0）：零依赖、不阻塞主线程、只加载视口内瓦片、失败自动降级。
// 1) 投影：标准 Web Mercator（与 OSM / 高德 栅格瓦片一致）
// 2) 缓存：LRU（Map 保序），超出上限淘汰最久未用
// 3) 调度：并发上限 + 优先级队列（离视口中心越近越先加载）
// 4) 降级：主源失败自动切备用源；连续失败落「占位瓦片」，绝不无限重试

export const TILE_SIZE = 256
const MAX_ZOOM = 19
const MIN_ZOOM = 3

// 瓦片源：v3.2.10 起两种底图由用户选择（默认高德；世界街道图 Esri 备选），
// 每种底图按顺序回落到下一个源（高德 → Esri → OSM；Esri → OSM），避免个别区域 / 海外出现空白。
const SRC_AMAP = (z, x, y) => {
  const s = ((x + y) % 4 + 4) % 4 + 1
  return 'https://webrd0' + s + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=' + x + '&y=' + y + '&z=' + z
}
const SRC_ARCGIS = (z, x, y) => 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/' + z + '/' + y + '/' + x
const SRC_OSM = (z, x, y) => 'https://tile.openstreetmap.org/' + z + '/' + x + '/' + y + '.png'

// ---- 底图选择（localStorage 持久化；所有瓦片地图共用：足迹页 / 画布地图卡 / 旅行规划）----
export const MAP_BASEMAP_KEY = 'eo_map_basemap'
export const MAP_BASEMAPS = [
  { key: 'amap', label: '高德地图', hint: '中文标注，国内道路更清晰（默认）' },
  { key: 'esri', label: '世界街道图', hint: 'Esri 全球底图，海外更完整' }
]
const BASEMAP_SOURCES = {
  amap: [SRC_AMAP, SRC_ARCGIS, SRC_OSM],
  esri: [SRC_ARCGIS, SRC_OSM]
}
let basemap = 'amap'
try {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(MAP_BASEMAP_KEY)
    if (saved === 'amap' || saved === 'esri') basemap = saved
  }
} catch (e) { /* 读取失败用默认值 */ }
export function getBasemap() { return basemap }
const basemapListeners = new Set()
export function onBasemapChange(fn) {
  if (typeof fn !== 'function') return () => {}
  basemapListeners.add(fn)
  return () => { basemapListeners.delete(fn) }
}
export function setBasemap(key) {
  const next = key === 'esri' ? 'esri' : 'amap'
  if (next === basemap) return basemap
  basemap = next
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(MAP_BASEMAP_KEY, next) } catch (e) { /* ignore */ }
  basemapListeners.forEach((fn) => { try { fn(next) } catch (e) { /* ignore */ } })
  return basemap
}

// 粗略中国轮廓（仅保留导出供其他模块判断区域；v3.2.10 起底图选择不再按此轮廓分流）
// 东侧海岸线向海面外扩约 1°：上海、宁波、青岛等沿海城市及近海瓦片都算作境内
const CN_OUTLINE = [
  [73.5, 39.5], [75, 36.5], [79, 35], [78, 32], [82, 30], [85, 28.5], [88, 27.5], [91, 27.8],
  [96, 28.5], [98.5, 25], [97.5, 23.5], [99.5, 22], [101.5, 21.2], [104, 22.8], [106.8, 21.5],
  [108.2, 21.5], [109.8, 20.5], [110.5, 18.2], [112.5, 18], [114.5, 22.3], [117.5, 23.5],
  [119.3, 25.3], [119.8, 26.5], [121.0, 28.3], [122.3, 29.8], [123.0, 31.3], [122.6, 32.8],
  [121.8, 34.6], [121.6, 36.0], [122.8, 37.2], [124.0, 39.0], [125.0, 40.5], [126, 41.5],
  [128, 42], [130.5, 42.8], [131.5, 44.5], [134.8, 48], [133, 48.2], [130, 47.5], [127.5, 50.2],
  [125, 53], [120.5, 53.3], [116, 49.5], [111, 45], [105, 42], [96, 42.8], [90, 45], [85, 47],
  [80, 45], [75, 44], [73.5, 39.5]
]
function pointInPoly(lng, lat, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
export function inChinaRegion(lng, lat) {
  // 海南 / 台湾
  if (lat >= 18 && lat <= 20.6 && lng >= 108 && lng <= 111.5) return true
  if (lat >= 21.5 && lat <= 25.6 && lng >= 119.5 && lng <= 122.3) return true
  return pointInPoly(lng, lat, CN_OUTLINE)
}
function tileCenter(z, x, y) {
  const n = Math.pow(2, z)
  const lng = ((x + 0.5) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI
  return [lng, lat]
}
export function sourcesAt(z, x, y) {
  // v3.2.10：按当前选中的底图返回源列表（默认高德，失败回落 Esri/OSM）。
  void z; void x; void y
  return BASEMAP_SOURCES[basemap] || BASEMAP_SOURCES.amap
}

// ===== v3.2.8 瓦片持久化缓存（Cache Storage，有上限的先进先出淘汰） =====
// v3.2.10：key 带底图标识（amap / esri），切换底图不会误命中另一套瓦片；旧 v1 缓存打开时清理。
const TILE_CACHE_NAME = 'eo-map-tiles-v2'
const TILE_CACHE_LEGACY = ['eo-map-tiles-v1']
const TILE_CACHE_MAX = 480
let tileCacheP = null
function openTileCache() {
  if (tileCacheP) return tileCacheP
  try {
    if (typeof caches === 'undefined' || typeof location === 'undefined') tileCacheP = Promise.resolve(null)
    else {
      tileCacheP = caches.open(TILE_CACHE_NAME).then(async (c) => {
        for (const name of TILE_CACHE_LEGACY) { try { await caches.delete(name) } catch (e) { /* ignore */ } }
        return c
      }).catch(() => null)
    }
  } catch (e) { tileCacheP = Promise.resolve(null) }
  return tileCacheP
}
function tileCacheKey(z, x, y) {
  return location.origin + '/__eo_map_tiles__/' + basemap + '/' + z + '/' + x + '/' + y
}
async function tileCacheGet(k) {
  const c = await openTileCache()
  if (!c) return null
  try {
    const r = await c.match(k)
    if (!r) return null
    const blob = await r.blob()
    return blob && blob.size > 0 ? blob : null
  } catch (e) { return null }
}
async function tileCachePut(k, blob) {
  const c = await openTileCache()
  if (!c || !blob) return
  try {
    await c.put(k, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg', 'x-eo-cached-at': String(Date.now()) } }))
    const keys = await c.keys()
    const mine = keys.filter((rq) => rq.url && rq.url.includes('/__eo_map_tiles__/'))
    if (mine.length > TILE_CACHE_MAX) {
      let drop = mine.length - TILE_CACHE_MAX
      for (const rq of mine) {
        if (drop <= 0) break
        try { await c.delete(rq) } catch (e) { /* ignore */ }
        drop--
      }
    }
  } catch (e) { /* 写缓存失败不影响正常展示 */ }
}

export function clampZoom(z) { return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) }

// 经度 → 世界像素 X（zoom 层）
export function lngToWorldX(lng, z) {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, z)
}
// 纬度 → 世界像素 Y（Web Mercator）
export function latToWorldY(lat, z) {
  const s = Math.sin((Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI) / 180)
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
  return y * TILE_SIZE * Math.pow(2, z)
}
export function worldXToLng(x, z) {
  return (x / (TILE_SIZE * Math.pow(2, z))) * 360 - 180
}
export function worldYToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / (TILE_SIZE * Math.pow(2, z))
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
}

// 根据点位集合与容器尺寸，算出「刚好装下」的浮点缩放级别
export function fitZoom(points, w, h, pad) {
  if (!points || !points.length || !w || !h) return 5
  const p = pad || 36
  let minX = 180, maxX = -180, minY = 85, maxY = -85
  points.forEach((pt) => {
    minX = Math.min(minX, pt.lng); maxX = Math.max(maxX, pt.lng)
    minY = Math.min(minY, pt.lat); maxY = Math.max(maxY, pt.lat)
  })
  let z = 12
  for (; z > MIN_ZOOM; z--) {
    const x0 = lngToWorldX(minX, z), x1 = lngToWorldX(maxX, z)
    const y0 = latToWorldY(maxY, z), y1 = latToWorldY(minY, z)
    if (x1 - x0 <= w - p * 2 && y1 - y0 <= h - p * 2) break
  }
  return clampZoom(z)
}

// ---- 瓦片加载器：LRU 内存缓存 + Cache Storage 持久缓存 + 并发上限 + 优先级队列 + 主备源降级 ----
export function createTileLoader(opts) {
  const o = opts || {}
  const max = o.max || 180
  const concurrency = o.concurrency || 6
  const cache = new Map()      // key -> { img, state, tries, srcIdx, pri }
  const queue = []
  let active = 0
  const listeners = []

  function keyOf(z, x, y) { return z + '/' + x + '/' + y }
  function notify() { for (let i = 0; i < listeners.length; i++) { try { listeners[i]() } catch (e) {} } }
  function touch(k) { const v = cache.get(k); if (v) { cache.delete(k); cache.set(k, v) } return v }
  function disposeItem(it) {
    if (!it) return
    if (it.img) {
      try { it.img.onload = null; it.img.onerror = null } catch (e) { /* ignore */ }
      try { it.img.src = '' } catch (e) { /* ignore */ }
    }
    if (it.objUrl) {
      try { URL.revokeObjectURL(it.objUrl) } catch (e) { /* ignore */ }
      it.objUrl = ''
    }
  }
  function evict() {
    while (cache.size > max) {
      const k = cache.keys().next().value
      const it = cache.get(k)
      if (it && it.state === 'loading') break // 正在下载的不淘汰，避免抖动
      disposeItem(it)
      cache.delete(k)
    }
  }
  function sortQueue() { queue.sort((a, b) => a.pri - b.pri) }
  function requeue(it) {
    it.state = 'queued'
    queue.push(it)
    sortQueue()
  }
  // 网络加载（主源失败 → 备用源 → 最多重试一次）
  function loadNetwork(it, done) {
    const list = sourcesAt(it.z, it.x, it.y)
    const idx = it.srcIdx || 0
    const src = list[idx](it.z, it.x, it.y)
    it.state = 'loading'
    it.tries++
    const img = new Image()
    it.img = img
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      it.state = 'ok'
      persistTile(it, img)
      done()
    }
    img.onerror = () => {
      if (it.objUrl) { try { URL.revokeObjectURL(it.objUrl) } catch (e) {} it.objUrl = '' }
      if (idx + 1 < list.length) {
        it.srcIdx = idx + 1
        requeue(it)
      } else if (it.tries < 2) {
        requeue(it)
      } else {
        it.state = 'error' // 连续失败：落占位色，不再重试
      }
      done()
    }
    try { img.src = src } catch (e) { it.state = 'error'; done() }
  }
  // 把已加载瓦片写入持久缓存（跨会话复用；CORS 受限时静默跳过）
  function persistTile(it, img) {
    try {
      if (!it.key) return
      if ((it.srcIdx || 0) !== 0) return // 仅缓存当前底图主源瓦片，备源回落不污染主源 key
      const w = img.naturalWidth || TILE_SIZE
      const h = img.naturalHeight || TILE_SIZE
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0, w, h)
      const ck = tileCacheKey(it.z, it.x, it.y)
      c.toBlob((blob) => { if (blob) tileCachePut(ck, blob) }, 'image/jpeg', 0.86)
    } catch (e) { /* 不支持的场景跳过持久化 */ }
  }
  // 单张瓦片：先查持久缓存，未命中再走网络
  function loadItem(it, done) {
    if (!it.key || it.cacheChecked) { loadNetwork(it, done); return }
    it.cacheChecked = true
    tileCacheGet(tileCacheKey(it.z, it.x, it.y)).then((blob) => {
      if (!blob) { loadNetwork(it, done); return }
      const url = URL.createObjectURL(blob)
      it.objUrl = url
      it.state = 'loading'
      it.tries++
      const img = new Image()
      it.img = img
      img.decoding = 'async'
      img.onload = () => { it.state = 'ok'; done() }
      img.onerror = () => {
        try { URL.revokeObjectURL(url) } catch (e) { /* ignore */ }
        it.objUrl = ''
        loadNetwork(it, done)
      }
      img.src = url
    }).catch(() => loadNetwork(it, done))
  }
  function pump() {
    while (active < concurrency && queue.length) {
      const it = queue.shift()
      if (!it || it.state !== 'queued') continue
      active++
      loadItem(it, () => { active--; notify(); pump() })
    }
  }

  return {
    onUpdate(fn) { if (typeof fn === 'function') listeners.push(fn) },
    // 请求一张瓦片：pri 越小越优先（离视口中心近的传小值）
    request(z, x, y, pri) {
      const k = keyOf(z, x, y)
      let it = cache.get(k)
      if (it) {
        if (it.state === 'ok') { touch(k); return it }
        if (it.state === 'loading') return it
        if (it.state === 'error') return it
        // 排队中：只更新优先级
        it.pri = Math.min(it.pri, pri)
        return it
      }
      it = { img: new Image(), state: 'queued', tries: 0, srcIdx: 0, pri: pri, z: z, x: x, y: y, key: k, cacheChecked: false, objUrl: '' }
      cache.set(k, it)
      queue.push(it)
      sortQueue()
      evict()
      pump()
      return it
    },
    get(z, x, y) { return touch(keyOf(z, x, y)) },
    get size() { return cache.size },
    get pending() { return queue.length + active },
    clear() {
      queue.length = 0
      // 关键：先摘掉回调再清空 src，否则会触发 onerror → 误走备用源，产生无谓请求
      cache.forEach((it) => disposeItem(it))
      cache.clear()
    }
  }
}

// ---- 点位空间索引（网格分桶）：视口裁剪只遍历命中的格子 ----
export function createPointIndex(points, cell) {
  const c = cell || 2 // 经纬度 2° 一格
  const buckets = new Map()
  const list = points || []
  list.forEach((p) => {
    const k = Math.floor(p.lng / c) + ',' + Math.floor(p.lat / c)
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k).push(p)
  })
  return {
    query(minLng, minLat, maxLng, maxLat) {
      const out = []
      const x0 = Math.floor(minLng / c), x1 = Math.floor(maxLng / c)
      const y0 = Math.floor(minLat / c), y1 = Math.floor(maxLat / c)
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const arr = buckets.get(x + ',' + y)
          if (!arr) continue
          for (let i = 0; i < arr.length; i++) {
            const p = arr[i]
            if (p.lng >= minLng && p.lng <= maxLng && p.lat >= minLat && p.lat <= maxLat) out.push(p)
          }
        }
      }
      return out
    }
  }
}
