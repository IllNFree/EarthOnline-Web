// ===== 地图（高德 Web JS API：地点搜索 + 地图联动 + 足迹） =====
// v3.1.5：Key 支持本地环境变量覆盖（.env.local 写 VITE_AMAP_KEY / VITE_AMAP_SECURITY），
// 仓库内保留的默认 Key 仅作演示用途，换 Key 不需要改代码。
import { cachedQuery } from './onlineCache.js'
const AMAP_KEY = (import.meta.env && import.meta.env.VITE_AMAP_KEY) || '07672883965ec7a6f0948813c0a90915'
const AMAP_SECURITY = (import.meta.env && import.meta.env.VITE_AMAP_SECURITY) || 'd4e92781da1ca5996c246d315af66031'
let scriptPromise = null

export function loadAMap() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
  if (window.AMap) return Promise.resolve(window.AMap)
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    try { window._AMapSecurityConfig = { securityJsCode: AMAP_SECURITY } } catch (e) {}
    const s = document.createElement('script')
    s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + AMAP_KEY + '&plugin=AMap.PlaceSearch,AMap.Geocoder,AMap.AutoComplete'
    const fail = (msg) => {
      scriptPromise = null
      s.remove()
      reject(new Error(msg))
    }
    s.onload = () => {
      // 等待 AMap 全局就绪
      let n = 0
      const t = setInterval(() => {
        if (window.AMap) { clearInterval(t); resolve(window.AMap) }
        else if (++n > 50) { clearInterval(t); fail('高德地图初始化超时，请检查网络后重试') }
      }, 100)
    }
    s.onerror = () => fail('高德地图脚本加载失败，请检查网络或内容安全策略后重试')
    document.head.appendChild(s)
  })
  return scriptPromise
}

// 搜索地点，返回 [{id,name,address,location:{lng,lat},city}]
export async function searchPlaces(query, city) {
  // 同一城市 + 关键词 6 小时内复用结果，避免重复打高德
  const key = 'map:v1:' + (city || '全国') + ':' + String(query || '').trim().toLowerCase()
  return cachedQuery(key, async () => {
    const AMap = await loadAMap()
    return new Promise((resolve, reject) => {
      AMap.plugin('AMap.PlaceSearch', () => {
        const ps = new AMap.PlaceSearch({ city: city || '全国', pageSize: 20 })
        ps.search(query, (status, result) => {
          if (status === 'complete' && result.poiList) {
            const list = (result.poiList.pois || []).map((p) => ({
              id: p.id,
              name: p.name,
              address: p.address || '',
              city: (p.cityname) || '',
              location: p.location ? { lng: p.location.lng, lat: p.location.lat } : null
            }))
            resolve(list)
          } else if (status === 'no_data') resolve([])
          else reject(new Error('搜索失败：' + status))
        })
      })
    })
  }, { ttl: 6 * 60 * 60 * 1000 })
}

// 备用搜索：高德不可用（Key 白名单 / 网络）时走 Open-Meteo 地理编码，保证一定有结果
export async function searchPlacesFallback(query) {
  return cachedQuery('mapgeo:v1:' + String(query || '').trim().toLowerCase(), async () => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 8000)
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(query) + '&count=8&language=zh&format=json', { signal: ctl.signal })
      if (!r.ok) throw new Error('备用搜索不可用（HTTP ' + r.status + '）')
      const j = await r.json()
      return (j.results || []).map((x) => ({
        id: 'geo:' + x.id,
        name: x.name,
        address: [x.admin1, x.country].filter(Boolean).join(' · ') || '未知地区',
        city: x.admin1 || '',
        location: { lng: x.longitude, lat: x.latitude }
      }))
    } finally {
      clearTimeout(timer)
    }
  })
}

// 挂载地图到容器，返回 {map, onPick, onDblClick, setCenter, addMarker, clearMarkers,
//   addFootprint, clearFootprints, setZoom, getZoom, onZoom, destroy}
export async function mountMap(el, center) {
  const AMap = await loadAMap()
  const c = center && center.lat ? [center.lng, center.lat] : [116.397, 39.909]
  const map = new AMap.Map(el, { zoom: 12, center: c, viewMode: '2D' })
  let pickCb = null
  let dblCb = null
  const markers = []   // 搜索 / 点选临时标记
  const fpMarkers = [] // 足迹常驻标记（独立池，不被搜索清除）
  map.on('click', (e) => { if (pickCb) pickCb({ lng: e.lnglat.getLng(), lat: e.lnglat.getLat() }) })
  map.on('dblclick', (e) => { if (dblCb) dblCb({ lng: e.lnglat.getLng(), lat: e.lnglat.getLat() }) })
  return {
    map,
    onPick(cb) { pickCb = cb },
    onDblClick(cb) { dblCb = cb },
    setCenter(lng, lat, zoom) { map.setCenter([lng, lat]); if (zoom) map.setZoom(zoom) },
    setZoom(z) { map.setZoom(z) },
    getZoom() { return map.getZoom() },
    // v3.1.5：当前视野中心，用于「搜索偏向当前城市」而不是全国乱跳
    getCenter() { const c = map.getCenter(); return { lng: c.getLng(), lat: c.getLat() } },
    onZoom(cb) { map.on('zoomend', () => { try { cb(map.getZoom()) } catch (e) {} }) },
    addMarker(lng, lat, name) {
      const m = new AMap.Marker({ position: [lng, lat], title: name || '' })
      map.add(m); markers.push(m)
      return m
    },
    clearMarkers() { markers.forEach((m) => map.remove(m)); markers.length = 0 },
    // 足迹常驻标记：主题色圆点 + 名称标签，点击回调
    addFootprint(lng, lat, name, onClick) {
      const label = String(name || '足迹').replace(/[<>&"]/g, '')
      const m = new AMap.Marker({
        position: [lng, lat],
        title: label,
        anchor: 'bottom-center',
        offset: [0, -6],
        content: '<div class="fp-pin" title="' + label + '"><span class="fp-pin__dot"></span><span class="fp-pin__label">' + label + '</span></div>'
      })
      if (onClick) m.on('click', () => { try { onClick() } catch (e) {} })
      map.add(m); fpMarkers.push(m)
      return m
    },
    clearFootprints() { fpMarkers.forEach((m) => map.remove(m)); fpMarkers.length = 0 },
    destroy() { map.destroy() }
  }
}
// 反向取「城市名」：搜索时作为 city 偏置，避免全国范围命中同名地点
export function reverseCity(lng, lat) {
  return loadAMap().then((AMap) => new Promise((resolve) => {
    try {
      AMap.plugin('AMap.Geocoder', () => {
        const g = new AMap.Geocoder()
        g.getAddress([lng, lat], (st, res) => {
          if (st === 'complete' && res.regeocode && res.regeocode.addressComponent) {
            const a = res.regeocode.addressComponent
            resolve(a.city || a.province || '')
          } else resolve('')
        })
      })
    } catch (e) { resolve('') }
  }))
}
export function geocode(lng, lat) {
  return loadAMap().then((AMap) => new Promise((resolve) => {
    AMap.plugin('AMap.Geocoder', () => {
      const g = new AMap.Geocoder()
      g.getAddress([lng, lat], (st, res) => {
        if (st === 'complete' && res.regeocode) resolve(res.regeocode.formattedAddress || '')
        else resolve('')
      })
    })
  }))
}
