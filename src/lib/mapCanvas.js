// 轻量 Canvas 瓦片地图（足迹页交互地图）
// 与 TileMapCanvas 共用 tileMap.js：底图可由用户选择（v3.2.10 起默认高德，可切 Esri 世界街道图）。
// 提供与 lib/map.js mountMap 对齐的控制器接口，供 Map.vue 无感替换。
import {
  TILE_SIZE, clampZoom, lngToWorldX, latToWorldY, worldXToLng, worldYToLat, createTileLoader,
  getBasemap, onBasemapChange
} from './tileMap.js'

export function mountCanvasMap(el, center) {
  if (!el) throw new Error('map container missing')
  el.innerHTML = ''
  const root = document.createElement('div')
  // touch-action: pan-y —— 触摸时纵向滑动交给页面滚动（竖屏足迹页更易上下翻），横向拖动仍用于平移地图；鼠标/触控笔行为不变
  root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#F2F1ED;cursor:grab;touch-action:pan-y;border-radius:inherit'
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  root.appendChild(canvas)
  const attr = document.createElement('div')
  attr.textContent = getBasemap() === 'amap' ? '© 高德地图' : '© Esri · OpenStreetMap'
  attr.style.cssText = 'position:absolute;right:8px;bottom:6px;z-index:3;font-size:10px;line-height:1.4;color:#6B6B66;background:rgba(255,255,255,.68);padding:1px 7px;border-radius:7px;pointer-events:none'
  root.appendChild(attr)
  el.appendChild(root)

  const ctx = canvas.getContext('2d')
  const loader = createTileLoader({ max: 260, concurrency: 8 })
  const state = {
    lng: center && Number.isFinite(center.lng) ? center.lng : 116.397,
    lat: center && Number.isFinite(center.lat) ? center.lat : 39.909,
    zoom: center && Number.isFinite(center.zoom) ? center.zoom : 12
  }
  let W = 0, H = 0, dpr = 1, raf = 0, destroyed = false
  let pickCb = null, dblCb = null, zoomCb = null
  const footprints = []   // 常驻足迹 { lng, lat, name, onClick, hit: {x1,y1,x2,y2} }
  const markers = []      // 搜索/点选临时标记 { lng, lat, name }
  let clickTimer = null
  let lastClickAt = 0
  let drag = null

  function scaleInfo() {
    const z = Math.max(3, Math.min(18, Math.floor(state.zoom)))
    const s = Math.pow(2, state.zoom - z)
    return { z, s }
  }
  function resize() {
    const w = Math.max(1, root.clientWidth)
    const h = Math.max(1, root.clientHeight)
    dpr = Math.min(2, window.devicePixelRatio || 1)
    W = w; H = h
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  function emitZoom() {
    if (zoomCb) { try { zoomCb(Math.round(state.zoom)) } catch (e) {} }
  }
  function screenOf(lng, lat) {
    const { z, s } = scaleInfo()
    const cx = lngToWorldX(state.lng, z), cy = latToWorldY(state.lat, z)
    const x0 = cx - W / (2 * s), y0 = cy - H / (2 * s)
    return { x: (lngToWorldX(lng, z) - x0) * s, y: (latToWorldY(lat, z) - y0) * s, z, s, x0, y0 }
  }
  function screenToLngLat(clientX, clientY) {
    const rect = root.getBoundingClientRect()
    const { z, s } = scaleInfo()
    const cx = lngToWorldX(state.lng, z), cy = latToWorldY(state.lat, z)
    const x0 = cx - W / (2 * s), y0 = cy - H / (2 * s)
    const wx = x0 + (clientX - rect.left) / s
    const wy = y0 + (clientY - rect.top) / s
    return { lng: worldXToLng(wx, z), lat: worldYToLat(wy, z) }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r)
    else ctx.rect(x, y, w, h)
  }

  function draw() {
    if (destroyed || !W || !H) return
    ctx.fillStyle = '#F2F1ED'
    ctx.fillRect(0, 0, W, H)
    const { z, s } = scaleInfo()
    const cx = lngToWorldX(state.lng, z), cy = latToWorldY(state.lat, z)
    const x0 = cx - W / (2 * s), y0 = cy - H / (2 * s)
    const tx0 = Math.floor(x0 / TILE_SIZE)
    const ty0 = Math.floor(y0 / TILE_SIZE)
    const tx1 = Math.floor((x0 + W / s) / TILE_SIZE)
    const ty1 = Math.floor((y0 + H / s) / TILE_SIZE)
    const maxTile = Math.pow(2, z)
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        if (ty < 0 || ty >= maxTile) continue
        const wx = ((tx % maxTile) + maxTile) % maxTile
        const px = (tx * TILE_SIZE - x0) * s
        const py = (ty * TILE_SIZE - y0) * s
        const size = TILE_SIZE * s + 0.6
        const pri = Math.abs(tx - (tx0 + tx1) / 2) + Math.abs(ty - (ty0 + ty1) / 2)
        const it = loader.request(z, wx, ty, pri)
        if (it && it.state === 'ok') {
          try { ctx.drawImage(it.img, px, py, size, size) } catch (e) { ctx.fillStyle = '#E9E7E2'; ctx.fillRect(px, py, size, size) }
        } else {
          ctx.fillStyle = '#E9E7E2'
          ctx.fillRect(px, py, size, size)
        }
      }
    }

    // 常驻足迹：蓝点 + 白色圆角标签
    footprints.forEach((p) => {
      const p1 = screenOf(p.lng, p.lat)
      if (p1.x < -80 || p1.x > W + 80 || p1.y < -40 || p1.y > H + 40) { p.hit = null; return }
      ctx.beginPath()
      ctx.arc(p1.x, p1.y, 9.5, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,.95)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(p1.x, p1.y, 5.2, 0, Math.PI * 2)
      ctx.fillStyle = '#3D6F9E'
      ctx.fill()
      ctx.lineWidth = 1.4
      ctx.strokeStyle = 'rgba(255,255,255,.95)'
      ctx.stroke()
      const label = String(p.name || '足迹').slice(0, 14)
      ctx.font = '600 12px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
      const tw = ctx.measureText(label).width
      const bw = tw + 18, bh = 24
      let bx = p1.x + 12, by = p1.y - bh / 2
      if (bx + bw > W - 6) bx = p1.x - 12 - bw
      if (by < 6) by = 6
      if (by + bh > H - 6) by = H - 6 - bh
      roundRect(bx, by, bw, bh, 10)
      ctx.fillStyle = 'rgba(255,255,255,.95)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(44,44,44,.1)'
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.fillStyle = '#2C2C2C'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, bx + 9, by + bh / 2 + 0.5)
      ctx.textBaseline = 'alphabetic'
      p.hit = { x1: p1.x - 13, y1: p1.y - 13, x2: bx + bw, y2: by + bh, dotX: p1.x, dotY: p1.y }
    })

    // 搜索 / 点选临时标记：橙色图钉
    markers.forEach((m) => {
      const p1 = screenOf(m.lng, m.lat)
      if (p1.x < -40 || p1.x > W + 40 || p1.y < -40 || p1.y > H + 40) return
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.bezierCurveTo(p1.x - 12, p1.y - 14, p1.x - 9, p1.y - 28, p1.x, p1.y - 28)
      ctx.bezierCurveTo(p1.x + 9, p1.y - 28, p1.x + 12, p1.y - 14, p1.x, p1.y)
      ctx.fillStyle = '#D67A42'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(p1.x, p1.y - 19, 3.6, 0, Math.PI * 2)
      ctx.fillStyle = '#fff'
      ctx.fill()
      if (m.name) {
        const label = String(m.name).slice(0, 14)
        ctx.font = '600 11px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
        const tw = ctx.measureText(label).width
        const bx = Math.min(W - tw - 24, Math.max(6, p1.x - tw / 2 - 8))
        const by = Math.max(6, p1.y - 50)
        roundRect(bx, by, tw + 16, 20, 7)
        ctx.fillStyle = 'rgba(44,44,44,.88)'
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.fillText(label, bx + 8, by + 14)
      }
    })
  }

  function schedule() {
    if (destroyed || raf) return
    raf = requestAnimationFrame(() => { raf = 0; draw() })
  }
  loader.onUpdate(() => schedule())
  // 底图切换：清空内存瓦片缓存、更新署名并立即重绘（持久缓存 key 已按底图隔离）
  const offBasemap = onBasemapChange((k) => {
    attr.textContent = k === 'amap' ? '© 高德地图' : '© Esri · OpenStreetMap'
    loader.clear()
    schedule()
  })

  function hitFootprint(clientX, clientY) {
    const rect = root.getBoundingClientRect()
    const x = clientX - rect.left, y = clientY - rect.top
    for (let i = footprints.length - 1; i >= 0; i--) {
      const h = footprints[i].hit
      if (!h) continue
      if ((x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2) || Math.hypot(x - h.dotX, y - h.dotY) <= 16) return footprints[i]
    }
    return null
  }

  function onDown(e) {
    if (e.button !== undefined && e.button !== 0) return
    const isTouch = e.pointerType === 'touch'
    // 鼠标/触控笔阻止默认行为以便拖动地图；触摸不阻止，纵向手势交给浏览器滚动页面
    if (!isTouch) e.preventDefault()
    const startX = e.clientX, startY = e.clientY
    const { z, s } = scaleInfo()
    const startWX = lngToWorldX(state.lng, z)
    const startWY = latToWorldY(state.lat, z)
    let moved = false
    root.style.cursor = 'grabbing'
    const move = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) > 5) moved = true
      if (!moved) return
      if (isTouch && Math.abs(dy) > Math.abs(dx)) return
      state.lng = worldXToLng(startWX - dx / s, z)
      state.lat = Math.max(-85, Math.min(85, worldYToLat(startWY - dy / s, z)))
      schedule()
    }
    const up = (ev) => {
      root.style.cursor = 'grab'
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      drag = null
      if (ev.type === 'pointercancel' || moved) return
      const hit = hitFootprint(ev.clientX, ev.clientY)
      if (hit && hit.onClick) { try { hit.onClick() } catch (e) {} return }
      const ll = screenToLngLat(ev.clientX, ev.clientY)
      const now = Date.now()
      if (now - lastClickAt < 300) {
        lastClickAt = 0
        if (clickTimer) { clearTimeout(clickTimer); clickTimer = null }
        if (dblCb) { try { dblCb(ll) } catch (e) {} }
      } else {
        lastClickAt = now
        if (clickTimer) clearTimeout(clickTimer)
        clickTimer = setTimeout(() => {
          clickTimer = null
          lastClickAt = 0
          if (pickCb) { try { pickCb(ll) } catch (e) {} }
        }, 250)
      }
    }
    drag = { startX, startY }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  function onWheel(e) {
    e.preventDefault()
    const dir = e.deltaY > 0 ? -1 : 1
    setZoom(Math.round(state.zoom) + dir)
  }
  root.addEventListener('pointerdown', onDown)
  root.addEventListener('wheel', onWheel, { passive: false })

  function setZoom(z) {
    const next = clampZoom(Math.round(z))
    if (next === Math.round(state.zoom)) return
    state.zoom = next
    emitZoom()
    schedule()
  }

  const ro = new ResizeObserver(() => { resize(); schedule() })
  ro.observe(root)
  resize()

  function fitPoints(points) {
    const list = (points || []).filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat))
    if (!list.length) return
    if (list.length === 1) {
      state.lng = list[0].lng
      state.lat = list[0].lat
      state.zoom = 12
      emitZoom(); schedule()
      return
    }
    let minLng = 180, maxLng = -180, minLat = 90, maxLat = -90
    list.forEach((p) => {
      minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng)
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat)
    })
    state.lng = (minLng + maxLng) / 2
    state.lat = (minLat + maxLat) / 2
    let z = 13
    const pad = 70
    for (; z > 3; z--) {
      const x0 = lngToWorldX(minLng, z), x1 = lngToWorldX(maxLng, z)
      const y0 = latToWorldY(maxLat, z), y1 = latToWorldY(minLat, z)
      if (x1 - x0 <= Math.max(80, W - pad * 2) && y1 - y0 <= Math.max(60, H - pad * 2)) break
    }
    state.zoom = clampZoom(z)
    emitZoom(); schedule()
  }

  schedule()

  return {
    map: root,
    onPick(cb) { pickCb = cb },
    onDblClick(cb) { dblCb = cb },
    setCenter(lng, lat, zoom) {
      state.lng = lng; state.lat = lat
      if (zoom) state.zoom = clampZoom(zoom)
      emitZoom(); schedule()
    },
    setZoom(z) { state.zoom = clampZoom(z); emitZoom(); schedule() },
    getZoom() { return state.zoom },
    getCenter() { return { lng: state.lng, lat: state.lat } },
    onZoom(cb) { zoomCb = cb },
    fitPoints,
    addMarker(lng, lat, name) { markers.push({ lng, lat, name: name || '' }); schedule() },
    clearMarkers() { markers.length = 0; schedule() },
    addFootprint(lng, lat, name, onClick) { footprints.push({ lng, lat, name: name || '', onClick, hit: null }); schedule() },
    clearFootprints() { footprints.length = 0; schedule() },
    destroy() {
      destroyed = true
      if (raf) cancelAnimationFrame(raf)
      if (clickTimer) clearTimeout(clickTimer)
      ro.disconnect()
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('wheel', onWheel)
      offBasemap()
      loader.clear()
      try { el.innerHTML = '' } catch (e) {}
    }
  }
}
