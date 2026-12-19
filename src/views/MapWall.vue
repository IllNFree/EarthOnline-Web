<script setup>
// v3.2.0 地图墙 · 足迹护照：中国 / 世界点亮地图 + 到过城市自动点亮 + 推荐城市光点 +
// 护照数据（点亮数 / 年度足迹 / 最近到访 / 城市印章 / 地点照片 / 手动补录）。
// 轮廓在线加载失败时自动降级为离线城市散点模式，不空白。
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import Icon from '../components/Icon.vue'
import {
  CHINA_CITIES, CHINA_PROVINCES, WORLD_CITIES, CHINA_BBOX, WORLD_BBOX,
  loadChinaFeatures, loadWorldFeatures, adminOfLocation, makeProjector,
  featurePath, countryZh, fetchPlacePhoto, recommendCities, haversineKm, normalizeProvince
} from '../lib/mapWall.js'
import { compressCover, fileMB, IMAGE_LIMITS } from '../lib/img.js'

const props = defineProps({
  // embedded：作为足迹页标签或画布空间时嵌入显示（隐藏返回按钮与大标题）
  embedded: { type: Boolean, default: false }
})
const store = useAppStore()
const dialog = useDialogStore()

const scope = ref('china') // china | world
const features = ref(null)
const geoState = ref('loading') // loading | ready | fallback
const selectedRegion = ref('')
const showRec = ref(true)
const autoTried = new Set()
const autoBusy = ref(false)
const autoMsg = ref('')
const photoBusy = ref({})
const showAdd = ref(false)
const addForm = ref({ name: '', lat: '', lng: '', date: new Date().toISOString().slice(0, 10), note: '' })
const addErr = ref('')
const importErr = ref('')

const locations = computed(() => (store.live?.locations || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))))
const yearNow = new Date().getFullYear()
const thisYearCount = computed(() => locations.value.filter((l) => String(l.date || '').startsWith(String(yearNow))).length)

// 每个足迹的行政归属（跟随当前 scope 使用对应轮廓）
const admins = computed(() => locations.value.map((l) => ({ loc: l, admin: adminOfLocation(l, features.value, scope.value) })))
const visitedProvinceSet = computed(() => {
  const s = new Set()
  admins.value.forEach(({ admin }) => {
    if (scope.value === 'china') {
      const p = normalizeProvince(admin.province)
      if (p && CHINA_PROVINCES.includes(p)) s.add(p)
      else if (admin.country && admin.country !== '中国' && admin.city && CHINA_CITIES.some((c) => c.name === admin.city)) s.add(admin.city === '北京' ? '北京' : normalizeProvince((CHINA_CITIES.find((c) => c.name === admin.city) || {}).province || ''))
    } else if (admin.country) s.add(admin.country)
  })
  return s
})
const visitedCitySet = computed(() => {
  const s = new Set()
  admins.value.forEach(({ loc, admin }) => {
    const city = admin.city || loc.city || ''
    if (city) s.add(city)
  })
  return s
})
const visitedCountries = computed(() => {
  const s = new Set()
  admins.value.forEach(({ admin }) => {
    if (admin.country && admin.country !== '中国') s.add(admin.country)
    else if (scope.value === 'china' && admin.province) s.add('中国')
  })
  // 中国足迹也算 1 个国家
  const hasChina = admins.value.some(({ admin }) => admin.country === '中国' || (admin.province && CHINA_PROVINCES.includes(normalizeProvince(admin.province))))
  if (hasChina) s.add('中国')
  return s
})
const litProvinceCount = computed(() => {
  const s = new Set()
  admins.value.forEach(({ admin }) => {
    const p = normalizeProvince(admin.province)
    if (/^[\u4e00-\u9fa5]+$/.test(p) && CHINA_PROVINCES.includes(p)) s.add(p)
    else if (admin.country === '中国') {
      // 无坐标时从城市名推断省份
      const hit = CHINA_CITIES.find((c) => (admin.city || '').includes(c.name))
      if (hit) s.add(hit.province)
    }
  })
  return s
})

// ---- 轮廓加载 ----
async function loadGeo(sc) {
  geoState.value = 'loading'
  selectedRegion.value = ''
  try {
    const f = sc === 'china' ? await loadChinaFeatures() : await loadWorldFeatures()
    if (sc !== scope.value) return
    features.value = f
    geoState.value = f && f.length ? 'ready' : 'fallback'
  } catch (e) {
    if (sc !== scope.value) return
    features.value = null
    geoState.value = 'fallback'
  }
}
watch(scope, (sc) => {
  features.value = null
  selectedRegion.value = ''
  viewTouched = false
  suppressRegionClickUntil = 0
  pointers.clear()
  dragState = null
  pinchStart = null
  mapPanning.value = false
  loadGeo(sc)
  nextTick(() => { resetMapView() })
})
onMounted(() => {
  loadGeo(scope.value)
  autoFetchPhotos()
  window.addEventListener('keydown', onKey)
  // 地图拖动/双指缩放统一挂 window：不用 setPointerCapture，避免轮廓 click 被改派到 svg
  window.addEventListener('pointermove', onMapPointerMove)
  window.addEventListener('pointerup', endMapPointer)
  window.addEventListener('pointercancel', endMapPointer)
  nextTick(() => {
    resetMapView()
    if (typeof ResizeObserver !== 'undefined' && mapWrapRef.value) {
      mapRo = new ResizeObserver(() => {
        if (!measureMap()) return
        if (!viewTouched) resetMapView()
        else clampMapView()
      })
      mapRo.observe(mapWrapRef.value)
    }
  })
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointermove', onMapPointerMove)
  window.removeEventListener('pointerup', endMapPointer)
  window.removeEventListener('pointercancel', endMapPointer)
  if (mapRo) { mapRo.disconnect(); mapRo = null }
})
function onKey(e) { if (e.key === 'Escape') showAdd.value = false }

// 投影与 SVG 路径
const VB_W = 1000
const isChina = computed(() => scope.value === 'china')
// viewBox 高宽比对齐各自投影包围盒（中国 63:37，世界 360:138），地图铺满卡片、不再上下留空带
const vbH = computed(() => (isChina.value ? 588 : 384))
const projector = computed(() => {
  const isC = isChina.value
  // 中国用固定主图范围：轮廓数据里南海诸岛把纬度拉到 3.8°N，取整体 bbox 会让大陆缩小并整体偏上
  const bb = isC ? CHINA_BBOX : WORLD_BBOX
  return makeProjector(bb, VB_W, vbH.value, isC ? 10 : 14, { miller: !isC })
})
const visitedPoints = computed(() => {
  const proj = projector.value
  const out = []
  admins.value.forEach(({ loc, admin }) => {
    const lat = Number(loc.lat), lng = Number(loc.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return
    const inChina = lng >= 73 && lng <= 136 && lat >= 17 && lat <= 54
    if (scope.value === 'china' && !inChina && admin.country && admin.country !== '中国') return
    if (scope.value === 'world' && !inChina && lng < -170) return
    const short = String(loc.name || '').split(/[·\-—\s]/)[0].slice(0, 6)
    out.push({ id: loc.id, x: proj.x(lng), y: proj.y(lat), name: loc.name, short, date: loc.date, photo: loc.photo || '' })
  })
  return out
})
const shapes = computed(() => {
  const feats = features.value || []
  const proj = projector.value
  const lit = new Set(Array.from(visitedProvinceSet.value).map((c) => String(c)))
  const pins = visitedPoints.value
  return feats.map((f) => {
    const norm = isChina.value ? normalizeProvince(f.name) : countryZh(f.name)
    const isLit = isChina.value ? lit.has(norm) : lit.has(norm)
    // 点亮区域名称：取最大外环的包围盒，在纵向候选点里选离足迹光点最远的位置，避免压住城市名；太小不标
    let labelPos = null
    let labelArea = 0
    if (isLit) {
      let best = null
      ;(f.polys || []).forEach((poly) => {
        const ring = (poly && poly[0]) || []
        if (ring.length < 3) return
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
        for (let i = 0; i < ring.length; i++) {
          const x = proj.x(Number(ring[i][0])), y = proj.y(Number(ring[i][1]))
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue
          if (x < x1) x1 = x; if (x > x2) x2 = x
          if (y < y1) y1 = y; if (y > y2) y2 = y
        }
        if (!Number.isFinite(x1) || x2 <= x1 || y2 <= y1) return
        const area = (x2 - x1) * (y2 - y1)
        if (!best || area > best.area) best = { area, x1, y1, x2, y2 }
      })
      if (best) labelArea = best.area
      if (best && best.x2 - best.x1 > 22 && best.y2 - best.y1 > 16) {
        // 中国省级图用中轴候选（避免凹形省份文字落到轮廓外）；世界国家图多给左右两列，避开沿海足迹点
        const xs = isChina.value ? [0.5] : [0.5, 0.3, 0.7]
        const ys = [0.24, 0.38, 0.5, 0.62, 0.76]
        const cands = []
        xs.forEach((tx) => ys.forEach((ty) => cands.push({
          x: best.x1 + (best.x2 - best.x1) * tx,
          y: best.y1 + (best.y2 - best.y1) * ty
        })))
        let pick = { x: (best.x1 + best.x2) / 2, y: (best.y1 + best.y2) / 2 }, bestDist = -1
        cands.forEach((c) => {
          let d = 999
          pins.forEach((p) => {
            if (p.x > best.x1 - 30 && p.x < best.x2 + 30 && p.y > best.y1 - 20 && p.y < best.y2 + 20) {
              d = Math.min(d, Math.hypot(p.x - c.x, p.y - c.y))
            }
          })
          if (d > bestDist) { bestDist = d; pick = c }
        })
        labelPos = pick
      }
    }
    return { name: f.name, label: norm, d: featurePath(f, proj), lit: !!isLit, labelPos, area: labelArea }
  }).filter((s) => s.d.length > 2)
})
// v3.2.11 地图文字防重叠：足迹城市名优先，省份名依次避让（避不开则隐藏，区域仍可点击 / 悬浮查看）
const mapLabels = computed(() => {
  const s = pinScale.value
  const rects = []
  const hit = (r) => rects.some((q) => !(r.x2 < q.x1 || r.x1 > q.x2 || r.y2 < q.y1 || r.y1 > q.y2))
  const pinLabelMap = {}
  const pins = visitedPoints.value
  // 1) 先登记所有光点所占位置，文字不压在别的光点上
  pins.forEach((p) => {
    const d = 6 * s
    rects.push({ x1: p.x - d, x2: p.x + d, y1: p.y - d, y2: p.y + d })
  })
  // 2) 足迹城市名：默认上方（靠近顶部时放下方），冲突就换另一侧，仍冲突则不显示文字
  pins.forEach((p) => {
    if (!p.short) return
    const w = String(p.short).length * 12 * s + 4 * s
    const opts = p.y < 28 ? [19, -11] : [-11, 19]
    for (let i = 0; i < opts.length; i++) {
      const yOff = opts[i]
      const by = p.y + yOff * s
      const r = { x1: p.x - w / 2, x2: p.x + w / 2, y1: by - 12 * s, y2: by + 3 * s }
      if (!hit(r)) { rects.push(r); pinLabelMap[p.id] = yOff; break }
    }
  })
  // 3) 点亮省份名：面积大的优先，冲突时上下左右微调一次，都冲突则隐藏
  const provs = shapes.value.filter((x) => x.labelPos).slice().sort((a, b) => (b.area || 0) - (a.area || 0))
  const provLabels = []
  provs.forEach((item) => {
    const lp = item.labelPos
    const w = String(item.label).length * 12.5 * s + 4 * s
    const h = 15 * s
    const tries = [
      { dx: 0, dy: 0 },
      { dx: 0, dy: -h * 0.95 }, { dx: 0, dy: h * 0.95 },
      { dx: -(w * 0.45), dy: 0 }, { dx: w * 0.45, dy: 0 }
    ]
    for (let i = 0; i < tries.length; i++) {
      const x = lp.x + tries[i].dx, y = lp.y + tries[i].dy
      const r = { x1: x - w / 2, x2: x + w / 2, y1: y - h / 2, y2: y + h / 2 }
      if (!hit(r)) { rects.push(r); provLabels.push({ label: item.label, x, y }); break }
    }
  })
  return { provLabels, pinLabelMap }
})

// ---------- 地图平移 / 缩放（v3.2.10）：拖动平移、滚轮/双指/按钮缩放、双击或「复位」回到默认视图 ----------
// 默认视图：按容器比例铺满（cover），避免卡片被右栏拉高后地图缩在中间；有足迹时聚焦足迹中心，
// 世界图无足迹时聚焦中国区域；用户拖动/缩放后再窗口变化只做边界夹紧，不抢回默认视图。
const mapWrapRef = ref(null)
const svgRef = ref(null)
const mapPanning = ref(false)
const mapView = reactive({ k: 1, tx: 0, ty: 0, vw: VB_W, vh: 588, cssScale: 1, cover: 1 })
const MAP_MIN_K = 1
const MAP_MAX_K = 6
const MAP_SLACK = 0.22
const VIEW_CX = VB_W / 2
const viewCy = computed(() => vbH.value / 2)
const viewTransform = computed(() => {
  const cy = viewCy.value
  return 'translate(' + (VIEW_CX + mapView.tx).toFixed(2) + ' ' + (cy + mapView.ty).toFixed(2) + ') scale(' + mapView.k.toFixed(4) + ') translate(' + (-VIEW_CX) + ' ' + (-cy) + ')'
})
// 光点与文字按 1/k 反向缩放：默认视图与放大后屏幕字号/光点大小保持一致，不随地图一起膨胀
const pinScale = computed(() => 1 / Math.max(1, mapView.k))
function pinTransform(x, y) {
  return 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ') scale(' + pinScale.value.toFixed(4) + ')'
}
function labelTransform(p) {
  const s = pinScale.value
  return 'translate(' + p.x.toFixed(2) + ' ' + p.y.toFixed(2) + ') scale(' + s.toFixed(4) + ') translate(' + (-p.x).toFixed(2) + ' ' + (-p.y).toFixed(2) + ')'
}
let mapRo = null
let viewTouched = false
let dragState = null
let pinchStart = null
const pointers = new Map()
let suppressRegionClickUntil = 0

function measureMap() {
  const svg = svgRef.value
  if (!svg) return false
  const rect = svg.getBoundingClientRect()
  const w = rect.width, h = rect.height
  if (!w || !h) return false
  const s = Math.min(w / VB_W, h / vbH.value)
  if (!Number.isFinite(s) || s <= 0) return false
  mapView.cssScale = s
  mapView.vw = w / s
  mapView.vh = h / s
  mapView.cover = Math.max(mapView.vw / VB_W, mapView.vh / vbH.value)
  return true
}
function clampMapView() {
  const k = mapView.k
  const cy = viewCy.value
  const vw = mapView.vw, vh = mapView.vh
  const viewL = VIEW_CX - vw / 2, viewR = VIEW_CX + vw / 2
  const viewT = cy - vh / 2, viewB = cy + vh / 2
  const left = VIEW_CX + mapView.tx - k * VIEW_CX
  const right = VIEW_CX + mapView.tx + k * (VB_W - VIEW_CX)
  const top = cy + mapView.ty - k * cy
  const bottom = cy + mapView.ty + k * (vbH.value - cy)
  const slackX = vw * MAP_SLACK, slackY = vh * MAP_SLACK
  // 某个方向地图完全放得下时不再死锁居中：留出有限拖动余量，让默认视图（中国图 cover≈1）也能拖动，
  // 同时限制幅度不把地图拖出视野；放大到超过视口后恢复常规边界夹紧
  if (VB_W * k <= vw + 0.5) {
    if (mapView.tx > slackX) mapView.tx = slackX
    if (mapView.tx < -slackX) mapView.tx = -slackX
  } else {
    if (left > viewL) mapView.tx += viewL - left
    if (right < viewR) mapView.tx += viewR - right
  }
  if (vbH.value * k <= vh + 0.5) {
    if (mapView.ty > slackY) mapView.ty = slackY
    if (mapView.ty < -slackY) mapView.ty = -slackY
  } else {
    if (top > viewT) mapView.ty += viewT - top
    if (bottom < viewB) mapView.ty += viewB - bottom
  }
}
function resetMapView() {
  if (!measureMap()) { mapView.k = 1; mapView.tx = 0; mapView.ty = 0; return }
  const k = Math.min(MAP_MAX_K, Math.max(MAP_MIN_K, mapView.cover))
  mapView.k = k
  mapView.tx = 0
  mapView.ty = 0
  const pts = visitedPoints.value
  let fx = VIEW_CX, fy = viewCy.value
  if (pts.length) {
    fx = pts.reduce((s, p) => s + p.x, 0) / pts.length
    fy = pts.reduce((s, p) => s + p.y, 0) / pts.length
  } else if (!isChina.value) {
    const proj = projector.value
    fx = proj.x(104.5); fy = proj.y(35)
  }
  mapView.tx = k * (VIEW_CX - fx)
  mapView.ty = k * (viewCy.value - fy)
  clampMapView()
}
function cssToUser(clientX, clientY) {
  const svg = svgRef.value
  if (!svg) return null
  const rect = svg.getBoundingClientRect()
  const s = mapView.cssScale || 1
  return { x: VIEW_CX + (clientX - rect.left - rect.width / 2) / s, y: viewCy.value + (clientY - rect.top - rect.height / 2) / s }
}
function setMapZoom(nextK, anchor) {
  const k0 = mapView.k
  const k = Math.min(MAP_MAX_K, Math.max(MAP_MIN_K, nextK))
  if (Math.abs(k - k0) < 1e-4) return
  const cy = viewCy.value
  const ax = anchor ? anchor.x : VIEW_CX
  const ay = anchor ? anchor.y : cy
  mapView.tx += (k0 - k) * (ax - VIEW_CX)
  mapView.ty += (k0 - k) * (ay - cy)
  mapView.k = k
  viewTouched = true
  clampMapView()
}
function zoomBy(f) { setMapZoom(mapView.k * f) }
function resetViewTap() { viewTouched = false; resetMapView() }
function onMapWheel(e) {
  e.preventDefault()
  const anchor = cssToUser(e.clientX, e.clientY)
  setMapZoom(mapView.k * (e.deltaY < 0 ? 1.18 : 1 / 1.18), anchor)
}
function onMapPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  if (!svgRef.value) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  mapPanning.value = true
  if (pointers.size === 1) {
    dragState = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: mapView.tx, ty: mapView.ty, moved: false }
  } else if (pointers.size === 2) {
    const ps = Array.from(pointers.values())
    pinchStart = { dist: Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y) || 1, k: mapView.k }
    if (dragState) dragState.moved = true
  }
}
function onMapPointerMove(e) {
  if (!pointers.has(e.pointerId)) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2 && pinchStart) {
    const ps = Array.from(pointers.values())
    const d = Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y) || 1
    const anchor = cssToUser((ps[0].x + ps[1].x) / 2, (ps[0].y + ps[1].y) / 2)
    setMapZoom(pinchStart.k * (d / pinchStart.dist), anchor)
    return
  }
  if (dragState && dragState.id === e.pointerId) {
    const dx = e.clientX - dragState.x, dy = e.clientY - dragState.y
    if (!dragState.moved && Math.hypot(dx, dy) > 4) dragState.moved = true
    if (dragState.moved) {
      const s = mapView.cssScale || 1
      mapView.tx = dragState.tx + dx / s
      mapView.ty = dragState.ty + dy / s
      viewTouched = true
      clampMapView()
    }
  }
}
function endMapPointer(e) {
  if (!pointers.has(e.pointerId)) return
  if (dragState && dragState.id === e.pointerId) {
    if (dragState.moved) suppressRegionClickUntil = Date.now() + 260
    dragState = null
  }
  pointers.delete(e.pointerId)
  if (pointers.size < 2) pinchStart = null
  if (pointers.size === 0) { dragState = null; mapPanning.value = false }
}
function onRegionClick(label) {
  if (Date.now() < suppressRegionClickUntil) return
  selectedRegion.value = selectedRegion.value === label ? '' : label
}
// 双击空白海面/底色复位；双击轮廓仍走区域选择，不抢复位
function onMapDblClick(e) {
  if (e.target && e.target.closest && e.target.closest('.mw-shape')) return
  resetViewTap()
}
watch(vbH, () => { nextTick(() => { if (!viewTouched) resetMapView() }) })
watch(() => visitedPoints.value.length, () => { if (!viewTouched) nextTick(() => resetMapView()) })
const recPoints = computed(() => {
  if (!showRec.value) return []
  const proj = projector.value
  return recommendCities(scope.value).filter((c) => {
    if (scope.value === 'china') return !visitedProvinceSet.value.has(c.province) && !visitedCitySet.value.has(c.name)
    return !Array.from(visitedProvinceSet.value).includes(c.country)
  }).map((c) => ({ x: proj.x(c.lng), y: proj.y(c.lat), name: c.name, sub: c.province || c.country }))
})

// 城市印章
const stamps = computed(() => {
  const map = new Map()
  locations.value.forEach((l) => {
    const a = admins.value.find((x) => x.loc.id === l.id)
    const ad = (a && a.admin) || {}
    const city = ad.city || l.city || String(l.name || '').split(/[·\-\s]/)[0] || '足迹'
    const prev = map.get(city)
    if (!prev || String(l.date || '') > String(prev.date || '')) map.set(city, { city, date: String(l.date || '').slice(0, 4) || '—', count: (prev ? prev.count : 0) + 1 })
    else prev.count = (prev.count || 1) + 1
  })
  return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date))
})
const recentLocs = computed(() => locations.value.slice(0, 8))
const photoLocs = computed(() => locations.value.filter((l) => l.photo))
const yearsWithCounts = computed(() => {
  const map = new Map()
  locations.value.forEach((l) => {
    const y = String(l.date || '').slice(0, 4) || '未知'
    if (!map.has(y)) map.set(y, { year: y, count: 0, cities: [] })
    const row = map.get(y)
    row.count++
    const a = admins.value.find((x) => x.loc.id === l.id)
    const city = (a && a.admin && (a.admin.city || a.admin.province)) || l.name
    if (city && row.cities.length < 8 && !row.cities.includes(city)) row.cities.push(city)
  })
  return Array.from(map.values()).sort((a, b) => String(b.year).localeCompare(String(a.year)))
})

// 选中省份 / 国家的足迹列表
const regionLocs = computed(() => {
  if (!selectedRegion.value) return []
  return admins.value.filter(({ admin }) =>
    (isChina.value && normalizeProvince(admin.province) === selectedRegion.value) ||
    (!isChina.value && admin.country === selectedRegion.value)
  ).map(({ loc }) => loc)
})
// 该区域首次点亮日期（参考高德点亮城市：点击区域可看到首次到达时间）
const regionFirstDate = computed(() => {
  const ds = regionLocs.value.map((l) => String(l.date || '')).filter((d) => /^\d{4}/.test(d)).sort()
  return ds[0] || ''
})

// ---- 地点配图 ----
const photoPending = computed(() => locations.value.filter((l) => !l.photo && !autoTried.has(l.id)))
async function fetchPhotoFor(loc, silent, refresh) {
  if (photoBusy.value[loc.id]) return
  photoBusy.value[loc.id] = true
  try {
    const hit = await fetchPlacePhoto(loc.name, loc.lat, loc.lng, { refresh: !!refresh })
    if (hit && hit.url) {
      const src = hit.source || 'auto'
      store.updateLocation(loc.id, { photo: hit.url, photoSource: 'auto:' + src })
      if (!silent) store.showToast(src === 'local-art' ? '未找到可用实景图，已生成「' + loc.name + '」插画封面' : '已自动配上「' + loc.name + '」图片')
      return true
    }
    if (!silent) store.showToast('没有找到合适的公开图片，可以手动上传')
    return false
  } finally { photoBusy.value[loc.id] = false }
}
function onLocPhotoError(loc) {
  if (!loc) return
  const p = String(loc.photo || '')
  if (!p || p.startsWith('data:')) return
  fetchPhotoFor(loc, true, true)
}
async function autoFetchPhotos() {
  if (autoBusy.value) return
  autoBusy.value = true
  let n = 0
  try {
    for (const l of locations.value) {
      if (n >= 6) break
      if (l.photo || autoTried.has(l.id)) continue
      autoTried.add(l.id)
      n++
      autoMsg.value = '正在为「' + l.name + '」自动配图…'
      await fetchPhotoFor(l, true)
    }
  } finally {
    autoBusy.value = false
    autoMsg.value = n ? '已自动尝试配图 ' + n + ' 枚足迹（失败可手动上传）' : ''
    if (!n) autoMsg.value = ''
  }
}
async function onPickPhoto(loc, file) {
  if (!file) return
  if (file.size > IMAGE_LIMITS.LOCATION_PHOTO_MB * 1024 * 1024) { store.showToast('图片超过 ' + IMAGE_LIMITS.LOCATION_PHOTO_MB + 'MB 上限'); return }
  try {
    const url = await compressCover(file)
    store.updateLocation(loc.id, { photo: url, photoSource: 'manual' })
    store.showToast('已更新「' + loc.name + '」配图（随备份保存）')
  } catch (e) { store.showToast(e.message || '处理失败') }
}

// ---- 手动补录 ----
function submitAdd() {
  const f = addForm.value
  const name = String(f.name || '').trim()
  const lat = Number(f.lat), lng = Number(f.lng)
  if (!name) { addErr.value = '请填写地点名称'; return }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { addErr.value = '请填写有效经纬度（纬度 -90~90，经度 -180~180）'; return }
  const r = store.addLocation({ name, lat, lng, date: f.date, note: f.note })
  if (r && r.ok) {
    addErr.value = ''; showAdd.value = false
    addForm.value = { name: '', lat: '', lng: '', date: new Date().toISOString().slice(0, 10), note: '' }
    store.showToast('已补录足迹：' + name)
  } else addErr.value = (r && r.error) || '保存失败'
}

// 从相册选一张照片作为配图（dataURL 随备份）
const pickerOpen = ref(null)
const pickerAlbum = ref('')
const pickerPhotos = computed(() => (store.live.photos || []).filter((p) => !pickerAlbum.value || (p.album || '') === pickerAlbum.value))
const pickerAlbums = computed(() => Array.from(new Set((store.live.photos || []).map((p) => p.album).filter(Boolean))))
function assignFromPhoto(loc, p) {
  store.updateLocation(loc.id, { photo: p.dataUrl, photoSource: 'photo:' + p.id })
  pickerOpen.value = null
  store.showToast('已使用相册照片作为配图')
}

// 最近城市（含坐标、离线也可用）
const recommendList = computed(() => recommendCities(scope.value).filter((c) => {
  if (scope.value === 'china') return !visitedProvinceSet.value.has(c.province) && !visitedCitySet.value.has(c.name)
  return !Array.from(visitedProvinceSet.value).includes(c.country)
}))
function goMap() { location.hash = '#/map?tab=map' }
</script>

<template>
  <div class="mw" :class="embedded ? 'is-embedded' : 'page wide'">
    <header class="mw-head" :class="{ 'is-embedded': embedded }">
      <button v-if="!embedded" class="mw-back" title="返回足迹地图" @click="goMap"><Icon name="chevron-left" :size="18" /></button>
      <div v-if="!embedded" class="mw-title">
        <h2>地图墙 <small>中国 / 世界点亮地图</small></h2>
        <p>去过的城市自动点亮，把每一枚足迹盖成印章</p>
      </div>
      <div class="mw-scope" role="tablist" aria-label="地图范围">
        <button role="tab" :aria-selected="scope === 'china'" :class="{ on: scope === 'china' }" @click="scope = 'china'">中国</button>
        <button role="tab" :aria-selected="scope === 'world'" :class="{ on: scope === 'world' }" @click="scope = 'world'">世界</button>
      </div>
      <span v-if="embedded" class="mw-embed-tip">到过的城市自动点亮</span>
      <button class="btn sm mw-addbtn" @click="showAdd = !showAdd"><Icon name="plus" :size="14" /> 手动补录</button>
    </header>

    <!-- 手动补录表单 -->
    <section v-if="showAdd" class="mw-add glass card">
      <div class="mw-add-row">
        <label><span>地点名称</span><input v-model="addForm.name" placeholder="如：杭州·西湖" /></label>
        <label class="sm"><span>纬度</span><input v-model="addForm.lat" placeholder="30.25" /></label>
        <label class="sm"><span>经度</span><input v-model="addForm.lng" placeholder="120.15" /></label>
        <label class="sm"><span>日期</span><input type="date" v-model="addForm.date" /></label>
        <label class="grow"><span>备注</span><input v-model="addForm.note" placeholder="可选" /></label>
        <button class="btn sm" @click="submitAdd">保存足迹</button>
      </div>
      <p v-if="addErr" class="mw-err">{{ addErr }}</p>
      <p class="mw-hint">也可以点右下角「搜索地点」去高德地图搜索并点选坐标；这里用于离线/快速补录。</p>
    </section>

    <!-- 足迹概览统计 -->
    <section class="mw-stats" aria-label="足迹概览统计">
      <div class="mw-stat"><b>{{ scope === 'china' ? litProvinceCount.size + '/34' : visitedProvinceSet.size }}</b><span>{{ scope === 'china' ? '点亮省份' : '点亮国家 / 地区' }}</span><i></i></div>
      <div class="mw-stat"><b>{{ visitedCitySet.size }}</b><span>到过城市</span><i></i></div>
      <div class="mw-stat"><b>{{ thisYearCount }}</b><span>{{ yearNow }} 年度足迹</span><i></i></div>
      <div class="mw-stat"><b>{{ stamps.length }}</b><span>城市印章</span><i></i></div>
      <div class="mw-stat"><b>{{ locations.length }}</b><span>全部足迹</span><i></i></div>
    </section>

    <div class="mw-grid">
      <!-- 地图卡片 -->
      <section class="mw-map-card glass card">
        <div class="mw-map-head">
          <h3><Icon name="globe" :size="15" /> {{ isChina ? '中国点亮地图' : '世界点亮地图' }}
            <span v-if="geoState === 'loading'" class="mw-tag">轮廓加载中…</span>
            <span v-else-if="geoState === 'fallback'" class="mw-tag warn">离线兜底模式</span>
            <span v-else class="mw-tag ok">省级/国家轮廓已点亮</span>
          </h3>
          <label class="mw-toggle"><input type="checkbox" v-model="showRec" /> 显示推荐城市</label>
        </div>

        <div ref="mapWrapRef" class="mw-map-wrap" :class="{ 'is-panning': mapPanning }">
          <svg ref="svgRef" class="mw-svg" :viewBox="`0 0 ${VB_W} ${vbH}`" role="img" :aria-label="isChina ? '中国足迹点亮地图' : '世界足迹点亮地图'"
            @wheel.prevent="onMapWheel" @pointerdown="onMapPointerDown" @dblclick="onMapDblClick">
            <defs>
              <radialGradient id="mwDot" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#F3B65B" stop-opacity="1" />
                <stop offset="100%" stop-color="#D67A42" stop-opacity="0" />
              </radialGradient>
              <!-- 点亮省份釉面渐变：暖琥珀高光 → 陶土色，避免整块死板的纯色 -->
              <linearGradient id="mwLitGrad" x1="0" y1="0" x2="0.85" y2="1">
                <stop offset="0%" stop-color="#F9D8A8" />
                <stop offset="45%" stop-color="#EDAC73" />
                <stop offset="100%" stop-color="#DA854D" />
              </linearGradient>
            </defs>
            <g :transform="viewTransform">
              <!-- 底图轮廓 -->
              <template v-if="geoState === 'ready'">
                <path v-for="(s, i) in shapes" :key="'b' + i" :d="s.d" class="mw-shape" :class="{ lit: s.lit }" @click="onRegionClick(s.label)">
                  <title>{{ s.label }}{{ s.lit ? ' · 已点亮' : ' · 未点亮' }}</title>
                </path>
                <!-- 点亮省份名称（避让足迹城市名后显示） -->
                <text v-for="s in mapLabels.provLabels" :key="'lb' + s.label" :x="s.x" :y="s.y" :transform="labelTransform(s)" class="mw-shape-label">{{ s.label }}</text>
              </template>
              <template v-else>
                <!-- 离线兜底：经纬网 + 网格散点，不空白 -->
                <g class="mw-fallback">
                  <line v-for="x in 10" :key="'gl' + x" :x1="x * 100" :y1="0" :x2="x * 100" :y2="vbH" />
                  <line v-for="y in 6" :key="'gt' + y" :x1="0" :y1="y * (vbH / 7)" :x2="VB_W" :y2="y * (vbH / 7)" />
                  <circle v-for="n in 130" :key="'fd' + n" :cx="((n * 137) % 950) + 25" :cy="((n * 91) % (vbH - 50)) + 25" r="1.5" class="mw-fdot" />
                </g>
              </template>

              <!-- 推荐城市光点 -->
              <g v-for="r in recPoints" :key="'r' + r.name" class="mw-rec" :transform="pinTransform(r.x, r.y)">
                <circle cx="0" cy="0" r="7" fill="url(#mwDot)" class="mw-rec-glow" />
                <circle cx="0" cy="0" r="2.2" class="mw-rec-dot" />
                <title>{{ r.name }} · {{ r.sub }}（推荐目的地）</title>
              </g>

              <!-- 到过的足迹光点 -->
              <g v-for="p in visitedPoints" :key="'p' + p.id" class="mw-pin" :transform="pinTransform(p.x, p.y)">
                <circle cx="0" cy="0" r="8" fill="url(#mwDot)" class="mw-pin-glow" />
                <circle cx="0" cy="0" r="3.2" class="mw-pin-dot" />
                <text v-if="p.short && mapLabels.pinLabelMap[p.id] !== undefined" x="0" :y="mapLabels.pinLabelMap[p.id]" class="mw-pin-label">{{ p.short }}</text>
                <title>{{ p.name }} · {{ p.date }}</title>
              </g>
            </g>
          </svg>
          <div class="mw-map-ctl" role="group" aria-label="地图视图控制">
            <button type="button" title="放大" aria-label="放大地图" @click="zoomBy(1.25)">+</button>
            <button type="button" title="缩小" aria-label="缩小地图" @click="zoomBy(0.8)">−</button>
            <button type="button" class="mw-ctl-reset" title="复位视图" aria-label="复位地图视图" @click="resetViewTap">复位</button>
          </div>
          <div v-if="!locations.length" class="mw-map-empty">
            <b>还没有足迹，地图先替你亮着推荐目的地</b>
            <span>去「足迹」页搜索地点或在地图上点一下，到过的城市就会自动点亮。</span>
            <button class="btn sm" @click="goMap"><Icon name="search" :size="14" /> 去添加足迹</button>
          </div>
        </div>

        <div v-if="visitedPoints.length || visitedCitySet.size" class="mw-legend">
          <span><i class="dot lit"></i> 已点亮 {{ isChina ? litProvinceCount.size : visitedProvinceSet.size }}</span>
          <span><i class="dot pin"></i> 足迹 {{ visitedPoints.length }}</span>
          <span><i class="dot rec"></i> 推荐城市 {{ recPoints.length }}</span>
          <span class="mw-legend-tip">拖动平移 · 滚轮/双指缩放 · 点击省份 / 国家查看区域内足迹</span>
        </div>

        <div v-if="selectedRegion" class="mw-region">
          <b>{{ selectedRegion }} · {{ regionLocs.length }} 条足迹</b>
          <span v-if="!regionLocs.length">还没有到过这里，把它加进愿望清单吧</span>
          <em v-else-if="regionFirstDate" class="mw-region-first">首次点亮 · {{ regionFirstDate }}</em>
          <button v-for="l in regionLocs" :key="l.id" class="mw-region-item" @click="goMap">{{ l.name }}<small>{{ l.date }}</small></button>
          <button class="mw-region-close" @click="selectedRegion = ''">收起</button>
        </div>

        <div v-if="geoState === 'fallback'" class="mw-fallback-tip">
          轮廓数据暂时不可用（网络或离线），已用离线城市库完成归属判定并点亮光点；恢复网络后自动升级为轮廓点亮。
        </div>
      </section>

      <!-- 护照侧栏 -->
      <aside class="mw-side">
        <section class="glass card mw-passport">
          <h3><Icon name="flag" :size="15" /> 足迹概览</h3>
          <div class="mw-pass-rows">
            <div><span>最近到访</span><b>{{ recentLocs[0] ? recentLocs[0].name + ' · ' + (recentLocs[0].date || '') : '—' }}</b></div>
            <div><span>点亮省份</span><b>{{ litProvinceCount.size }} / 34</b></div>
            <div><span>到过国家 / 地区</span><b>{{ visitedCountries.size }}</b></div>
            <div><span>最近点亮</span><b>{{ stamps.slice(0, 3).map(s => s.city).join(' · ') || '—' }}</b></div>
          </div>
          <div v-if="visitedCountries.size" class="mw-countries">
            <span v-for="c in visitedCountries" :key="c">{{ c }}</span>
          </div>
        </section>

        <section class="glass card">
          <h3><Icon name="check" :size="15" /> 城市印章 <small>{{ stamps.length }}</small></h3>
          <div v-if="stamps.length" class="mw-stamps">
            <div v-for="s in stamps" :key="s.city" class="mw-stamp" :title="s.city + ' · ' + s.date">
              <b>{{ s.city }}</b>
              <em>{{ s.date }}</em>
              <span>{{ s.count }} 次</span>
            </div>
          </div>
          <div v-else class="mw-side-empty">添加第一枚足迹后，这里会盖下你的第一枚城市印章</div>
        </section>

        <section class="glass card">
          <h3><Icon name="spark" :size="15" /> 推荐目的地
            <button class="mw-link" @click="showRec = !showRec">{{ showRec ? '隐藏光点' : '显示光点' }}</button>
          </h3>
          <div v-if="recommendList.length" class="mw-reclist">
            <span v-for="c in recommendList.slice(0, 14)" :key="c.name" class="mw-rechip">
              {{ c.name }}<small>{{ c.province || c.country }}</small>
            </span>
          </div>
          <div v-else class="mw-side-empty">你已点亮这些热门目的地，换个地图范围看看</div>
        </section>
      </aside>
    </div>

    <!-- 旅行照片 / 最近足迹（含配图） -->
    <section class="mw-sec">
      <div class="mw-sec-head">
        <h3><Icon name="image" :size="15" /> 足迹照片 <small>{{ photoLocs.length }} / {{ locations.length }} 已配图</small></h3>
        <button class="chip" :disabled="autoBusy || !photoPending.length" @click="autoFetchPhotos">{{ autoBusy ? '自动配图中…' : '为缺少配图的足迹自动配图' }}</button>
      </div>
      <p v-if="autoMsg" class="mw-hint">{{ autoMsg }}</p>
      <div v-if="recentLocs.length" class="mw-locs">
        <article v-for="l in recentLocs" :key="l.id" class="mw-loc glass">
          <div class="mw-loc-photo">
            <img v-if="l.photo" :src="l.photo" loading="lazy" decoding="async" :alt="l.name" @error="onLocPhotoError(l)" />
            <span v-else class="mw-loc-ph"><Icon name="image" :size="20" /><em>{{ photoBusy[l.id] ? '配图中…' : '暂无配图' }}</em></span>
            <span class="mw-loc-date">{{ l.date }}</span>
          </div>
          <div class="mw-loc-body">
            <b>{{ l.name }}</b>
            <small>{{ (admins.find(a => a.loc.id === l.id) || {}).admin ? [admins.find(a => a.loc.id === l.id).admin.city, admins.find(a => a.loc.id === l.id).admin.province, admins.find(a => a.loc.id === l.id).admin.country].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' · ') : '' }}</small>
            <p v-if="l.note">{{ l.note }}</p>
            <div class="mw-loc-acts">
              <button class="chip" :disabled="photoBusy[l.id]" @click="fetchPhotoFor(l, false)"><Icon name="spark" :size="12" /> 自动配图</button>
              <label class="chip mw-upload"><Icon name="upload" :size="12" /> 上传<input type="file" accept="image/*" hidden @change="e => { onPickPhoto(l, e.target.files && e.target.files[0]); e.target.value = '' }" /></label>
              <button class="chip" @click="pickerOpen = pickerOpen === l.id ? null : l.id"><Icon name="album" :size="12" /> 从相册选</button>
            </div>
            <div v-if="pickerOpen === l.id" class="mw-picker">
              <div class="mw-picker-head">
                <button v-for="a in ['', ...pickerAlbums]" :key="a || 'all'" class="mw-pick-tab" :class="{ on: pickerAlbum === a }" @click="pickerAlbum = a">{{ a || '全部' }}</button>
              </div>
              <div v-if="pickerPhotos.length" class="mw-picker-grid">
                <button v-for="p in pickerPhotos.slice(0, 24)" :key="p.id" class="mw-pick" :title="p.name" @click="assignFromPhoto(l, p)">
                  <img :src="p.thumb || p.dataUrl" loading="lazy" alt="" />
                </button>
              </div>
              <div v-else class="mw-side-empty">相册里还没有照片</div>
            </div>
          </div>
        </article>
      </div>
      <div v-else class="mw-side-empty">还没有足迹，去「足迹」页留下第一枚吧</div>
    </section>

    <!-- 城市印象 / 年度足迹 -->
    <section v-if="locations.length" class="mw-sec">
      <div class="mw-sec-head"><h3><Icon name="calendar" :size="15" /> 年度足迹</h3></div>
      <div class="mw-years">
        <div v-for="y in yearsWithCounts" :key="y.year" class="mw-year">
          <b>{{ y.year }}</b>
          <span>{{ y.count }} 次出行</span>
          <div class="mw-year-cities"><i v-for="c in y.cities" :key="c">{{ c }}</i></div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.mw { min-height: 100%; background: var(--eo-bg); color: var(--eo-ink); padding-bottom: 48px; }
/* 嵌入模式（足迹页标签 / 画布空间）：不套 .page 绝对定位，全宽单层布局，复用父容器内边距 */
.mw.is-embedded { background: transparent; min-height: 0; width: 100%; padding: 4px 28px 32px; box-sizing: border-box; }
@media (max-width: 899px) { .mw.is-embedded { padding: 4px 16px 24px; } }
.mw-head { display: flex; align-items: center; gap: 12px; flex-wrap: nowrap; margin-bottom: 18px; min-width: 0; }
.mw-head.is-embedded { justify-content: flex-start; margin-bottom: 14px; min-width: 0; }
.mw-embed-tip { font-size: 11.5px; color: var(--eo-ink-faint); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mw-addbtn { margin-left: auto; flex: none; white-space: nowrap; }
.mw-scope { flex: none; white-space: nowrap; }
@media (max-width: 720px) {
  .mw-embed-tip { display: none; }
  .mw-head { flex-wrap: wrap; row-gap: 8px; }
  .mw-head.is-embedded { flex-wrap: nowrap; }
  .mw-title { flex: 1 1 160px; min-width: 0; }
}
.mw-back { width: 38px; height: 38px; border-radius: 50%; border: 1px solid var(--eo-glass-border); background: var(--eo-glass); color: var(--eo-ink-soft); display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; transition: transform .16s ease, border-color .16s ease; }
.mw-back:hover { transform: translateX(-2px); border-color: var(--eo-primary); color: var(--eo-primary-deep); }
.mw-title { flex: 1; min-width: 170px; }
.mw-title h2 { margin: 0; font-size: clamp(20px, 2.4vw, 26px); font-weight: 700; display: flex; align-items: baseline; gap: 8px; }
.mw-title h2 small { font-size: 11.5px; font-weight: 500; color: var(--eo-ink-faint); }
.mw-title p { margin: 3px 0 0; font-size: 12px; color: var(--eo-ink-soft); }
.mw-scope { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.mw-scope button { border: 0; background: transparent; color: var(--eo-ink-soft); font-size: 12.5px; font-weight: 600; padding: 7px 18px; min-height: 34px; border-radius: 999px; cursor: pointer; transition: background .18s ease, color .18s ease; }
.mw-scope button.on { background: var(--eo-primary); color: #fff; box-shadow: 0 3px 10px -4px rgba(214,122,66,.6); }

.mw-add { margin-bottom: 14px; padding: 14px 16px; }
.mw-add-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; }
.mw-add-row label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--eo-ink-soft); flex: 1; min-width: 130px; }
.mw-add-row label.sm { flex: 0 0 92px; min-width: 78px; }
.mw-add-row label.grow { flex: 2; }
.mw-add-row input { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink); border-radius: 9px; padding: 7px 10px; font-size: 12.5px; min-height: 36px; box-sizing: border-box; width: 100%; outline: none; }
.mw-add-row input:focus { border-color: var(--eo-primary); box-shadow: 0 0 0 3px rgba(214,122,66,.12); }
.mw-err { color: #b34a43; font-size: 11.5px; margin: 8px 0 0; }
.mw-hint { color: var(--eo-ink-faint); font-size: 11px; margin: 8px 0 0; }

.mw-stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 16px; }
.mw-stat { position: relative; overflow: hidden; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 13px 14px; display: flex; flex-direction: column; gap: 2px; box-shadow: var(--eo-shadow-soft); transition: transform .2s cubic-bezier(.22,.61,.36,1), box-shadow .2s ease; }
.mw-stat:hover { transform: translateY(-2px); box-shadow: var(--eo-shadow-lift, 0 12px 28px -14px rgba(30,30,28,.28)); }
.mw-stat b { font-size: clamp(19px, 2.2vw, 26px); font-weight: 700; color: var(--eo-primary-deep); line-height: 1.15; }
.mw-stat span { font-size: 11px; color: var(--eo-ink-faint); }
.mw-stat i { position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: linear-gradient(180deg, var(--eo-primary), #e2b072); opacity: .8; }

.mw-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: stretch; }
/* 全局 .card 自带 margin-bottom:14px，会在地图卡下方留下 14px 空白并使等高失效；网格内改由 gap 控制间距 */
.mw-grid .card { margin-bottom: 0; }
.mw-map-card { padding: 14px 16px 16px; display: flex; flex-direction: column; align-self: stretch; }
.mw-map-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.mw-map-head h3 { margin: 0; font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mw-tag { font-size: 10px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--eo-chip); color: var(--eo-ink-soft); }
.mw-tag.ok { color: #3d7c46; background: rgba(111,181,115,.16); }
.mw-tag.warn { color: #a06a1e; background: rgba(226,169,79,.2); }
.mw-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--eo-ink-soft); cursor: pointer; min-height: 32px; }
.mw-toggle input { accent-color: var(--eo-primary); }
/* 暖调纸感地图：未点亮为米白纸面，点亮为釉面渐变（暖琥珀高光 → 陶土）+ 柔光投影 */
.mw-map-wrap { position: relative; flex: 1 1 auto; min-height: 0; display: flex; border-radius: 16px; overflow: hidden; cursor: grab; background: radial-gradient(120% 95% at 18% 8%, #FCFAF4 0%, #F6F1E6 46%, #EFE8D8 100%); border: 1px solid var(--eo-glass-border); box-shadow: inset 0 1px 0 rgba(255,255,255,.75), inset 0 0 64px rgba(206,164,104,.12); }
.mw-map-wrap.is-panning { cursor: grabbing; }
.mw-map-wrap.is-panning .mw-shape, .mw-map-wrap.is-panning .mw-pin { cursor: grabbing; }
.mw-svg { display: block; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; }
.mw-shape { fill: #FAF6EC; stroke: #D9D0BD; stroke-width: .9; stroke-linejoin: round; vector-effect: non-scaling-stroke; cursor: pointer; transition: fill .25s ease, stroke .25s ease, filter .25s ease; }
.mw-shape:hover { fill: #F2EAD9; stroke: #B7AA92; }
.mw-shape.lit { fill: url(#mwLitGrad); stroke: #C67443; stroke-width: 1; filter: drop-shadow(0 2px 5px rgba(190,108,58,.28)); animation: mwLit .5s ease backwards; }
.mw-shape.lit:hover { stroke: #B5602F; filter: drop-shadow(0 3px 8px rgba(190,108,58,.4)); }
/* 点亮省份名称 / 足迹城市名：白色描边做光晕，压在色块上也清晰 */
.mw-shape-label { font-size: 12.5px; font-weight: 700; fill: #8C4A22; paint-order: stroke; stroke: rgba(255, 250, 240, .92); stroke-width: 3px; stroke-linejoin: round; text-anchor: middle; dominant-baseline: central; pointer-events: none; user-select: none; }
.mw-pin-label { font-size: 12px; font-weight: 700; fill: #8A4B25; paint-order: stroke; stroke: rgba(255, 253, 247, .95); stroke-width: 3.2px; stroke-linejoin: round; text-anchor: middle; pointer-events: none; user-select: none; }
@keyframes mwLit { from { opacity: .35; } to { opacity: 1; } }
.mw-fallback line { stroke: rgba(150, 155, 150, .18); stroke-width: .6; }
.mw-fdot { fill: rgba(150, 150, 135, .2); }
.mw-rec { cursor: default; }
.mw-rec-dot { fill: #6B8FAD; opacity: .8; }
.mw-rec-glow { opacity: .28; animation: mwPulse 3.2s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
.mw-pin { cursor: pointer; }
.mw-pin-dot { fill: #FFF3E0; stroke: #B45F2E; stroke-width: 1.4; }
.mw-pin-glow { opacity: .9; animation: mwPulse 2s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
@keyframes mwPulse { 0%, 100% { opacity: .35; transform: scale(.8); } 50% { opacity: .95; transform: scale(1.25); } }
@media (prefers-reduced-motion: reduce) { .mw-shape.lit, .mw-rec-glow, .mw-pin-glow { animation: none; } .mw-shape, .mw-stat, .mw-back { transition: none; } }
.mw-map-empty {
  position: absolute; left: 14px; right: auto; bottom: 14px; max-width: min(300px, calc(100% - 28px)); z-index: 2;
  padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,.84);
  border: 1px solid rgba(44,44,44,.08); color: #3A3834; display: flex; flex-direction: column; gap: 4px;
  backdrop-filter: blur(10px); box-shadow: 0 8px 22px -14px rgba(20,20,18,.35);
}
.mw-map-ctl { position: absolute; right: 12px; top: 12px; z-index: 3; display: flex; flex-direction: column; gap: 6px; }
.mw-map-ctl button { width: 34px; height: 34px; padding: 0; border-radius: 10px; border: 1px solid rgba(44,44,44,.1); background: rgba(255,255,255,.88); color: #3A3834; font-size: 17px; font-weight: 600; line-height: 1; display: flex; align-items: center; justify-content: center; cursor: pointer; backdrop-filter: blur(8px); box-shadow: 0 6px 16px -10px rgba(20,20,18,.4); transition: background .15s ease, transform .15s ease; }
.mw-map-ctl button:hover { background: #fff; transform: translateY(-1px); }
.mw-map-ctl button:active { transform: scale(.94); }
.mw-map-ctl .mw-ctl-reset { font-size: 10.5px; font-weight: 600; height: 30px; }
@media (max-width: 560px) {
  .mw-map-ctl { right: 8px; top: 8px; }
  .mw-map-ctl button { width: 32px; height: 32px; }
  .mw-map-ctl .mw-ctl-reset { height: 28px; }
}
.mw-map-empty b { font-size: 12px; line-height: 1.4; }
.mw-map-empty span { font-size: 10.5px; opacity: .7; line-height: 1.45; }
.mw-map-empty button { align-self: flex-start; margin-top: 2px; }
.mw-legend { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-top: 10px; font-size: 11px; color: var(--eo-ink-soft); }
.mw-legend .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
.mw-legend .dot.lit { background: linear-gradient(135deg, #F0B97E, #DA854D); }
.mw-legend .dot.pin { background: #FFD98A; border: 1px solid #C97A2B; }
.mw-legend .dot.rec { background: #6B8FAD; }
.mw-legend-tip { margin-left: auto; color: var(--eo-ink-faint); font-size: 10.5px; }
.mw-region { margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
.mw-region b { margin-right: 4px; }
.mw-region-first { font-style: normal; font-size: 11px; font-weight: 600; color: #A06435; background: rgba(236, 172, 115, .16); border-radius: 999px; padding: 2px 9px; }
.mw-region span { font-size: 11.5px; color: var(--eo-ink-faint); }
.mw-region-item { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); border-radius: 999px; padding: 4px 10px; font-size: 11px; cursor: pointer; color: var(--eo-ink); display: inline-flex; gap: 5px; align-items: center; }
.mw-region-item small { color: var(--eo-ink-faint); }
.mw-region-close { margin-left: auto; border: 0; background: transparent; color: var(--eo-primary-deep); font-size: 11px; font-weight: 600; cursor: pointer; }
.mw-fallback-tip { margin-top: 8px; font-size: 10.5px; color: var(--eo-ink-faint); }

.mw-side { display: flex; flex-direction: column; gap: 12px; }
.mw-side .card { padding: 14px 16px; }
.mw-side h3 { margin: 0 0 10px; font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
.mw-side h3 small { font-weight: 400; color: var(--eo-ink-faint); font-size: 11px; }
.mw-side h3 .mw-link { margin-left: auto; border: 0; background: transparent; color: var(--eo-primary-deep); font-size: 11px; font-weight: 600; cursor: pointer; min-height: 28px; }
.mw-pass-rows { display: flex; flex-direction: column; gap: 8px; }
.mw-pass-rows > div { display: flex; justify-content: space-between; gap: 10px; font-size: 12px; min-width: 0; }
.mw-pass-rows span { color: var(--eo-ink-faint); flex: none; white-space: nowrap; }
.mw-pass-rows b { font-weight: 600; text-align: right; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mw-countries { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--eo-glass-border); }
.mw-countries span { font-size: 11px; padding: 3px 9px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.mw-stamps { display: flex; flex-wrap: wrap; gap: 10px; }
.mw-stamp { width: 68px; height: 68px; border-radius: 50%; border: 2px dashed rgba(214,122,66,.55); color: var(--eo-primary-deep); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; transform: rotate(-6deg); background: radial-gradient(circle at 30% 25%, rgba(214,122,66,.12), transparent 70%); animation: mwStamp .35s cubic-bezier(.2,1.2,.4,1) backwards; }
.mw-stamp:nth-child(2n) { transform: rotate(5deg); border-color: rgba(112,135,161,.55); color: #55708f; }
.mw-stamp:nth-child(3n) { transform: rotate(-2deg); }
.mw-stamp b { font-size: 12px; font-weight: 700; max-width: 58px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mw-stamp em { font-style: normal; font-size: 9.5px; opacity: .8; }
.mw-stamp span { font-size: 9px; opacity: .7; }
@keyframes mwStamp { from { opacity: 0; transform: scale(1.4) rotate(-14deg); } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .mw-stamp { animation: none; } }
.mw-reclist { display: flex; flex-wrap: wrap; gap: 6px; }
.mw-rechip { display: inline-flex; align-items: baseline; gap: 4px; font-size: 11.5px; padding: 4px 10px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.mw-rechip small { font-size: 9.5px; color: var(--eo-ink-faint); }
.mw-side-empty { font-size: 11.5px; color: var(--eo-ink-faint); padding: 12px; text-align: center; border: 1px dashed var(--eo-glass-border); border-radius: 10px; }

.mw-sec { margin-top: 22px; }
.mw-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.mw-sec-head h3 { margin: 0; font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
.mw-sec-head h3 small { font-weight: 400; font-size: 11px; color: var(--eo-ink-faint); }
.mw-locs { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.mw-loc { overflow: hidden; border-radius: 16px; display: flex; flex-direction: column; }
.mw-loc-photo { position: relative; aspect-ratio: 16 / 9; background: var(--eo-chip); }
.mw-loc-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.mw-loc-ph { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--eo-ink-faint); font-size: 11px; }
.mw-loc-ph em { font-style: normal; }
.mw-loc-date { position: absolute; left: 8px; top: 8px; font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px; background: rgba(20,20,18,.5); color: #fff; backdrop-filter: blur(6px); }
.mw-loc-body { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 3px; }
.mw-loc-body b { font-size: 13.5px; font-weight: 700; }
.mw-loc-body small { font-size: 11px; color: var(--eo-ink-faint); }
.mw-loc-body p { margin: 3px 0 0; font-size: 11.5px; color: var(--eo-ink-soft); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.mw-loc-acts { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; align-items: center; }
.mw-upload { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; min-height: 32px; }
.mw-picker { margin-top: 8px; border-top: 1px dashed var(--eo-glass-border); padding-top: 8px; }
.mw-picker-head { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.mw-pick-tab { border: 1px solid var(--eo-glass-border); background: var(--eo-surface); color: var(--eo-ink-soft); font-size: 10.5px; padding: 3px 9px; border-radius: 999px; cursor: pointer; }
.mw-pick-tab.on { background: var(--eo-primary); border-color: var(--eo-primary); color: #fff; }
.mw-picker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 5px; max-height: 150px; overflow-y: auto; }
.mw-pick { aspect-ratio: 1; border-radius: 7px; overflow: hidden; border: 1px solid var(--eo-glass-border); padding: 0; cursor: pointer; background: var(--eo-chip); }
.mw-pick img { width: 100%; height: 100%; object-fit: cover; display: block; }
.mw-pick:hover { outline: 2px solid var(--eo-primary); outline-offset: 1px; }
.mw-years { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
.mw-year { background: var(--eo-glass); border: 1px solid var(--eo-glass-border); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; }
.mw-year b { font-size: 19px; font-weight: 700; color: var(--eo-primary-deep); }
.mw-year span { font-size: 11.5px; color: var(--eo-ink-soft); }
.mw-year-cities { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.mw-year-cities i { font-style: normal; font-size: 10.5px; padding: 2px 8px; border-radius: 999px; background: var(--eo-chip); }
@media (max-width: 980px) {
  .mw-stats { grid-template-columns: repeat(3, 1fr); }
  .mw-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .mw-stats { grid-template-columns: repeat(2, 1fr); }
  .mw-add-row label.sm { flex: 1 1 40%; }
}
</style>
