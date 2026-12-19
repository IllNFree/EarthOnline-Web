// 生成地图墙离线轮廓数据（src/lib/geo/*.json）
// 输入：_tmp_geo/china_raw.json（阿里 DataV 公开省级 GeoJSON）、_tmp_geo/worldpkg/package/countries-110m.json（world-atlas）
// 输出精简结构：[{ n: 名称, p: [外环经纬度点列, ...] }]，坐标保留两位小数，只保留外环（点亮/边界足够）
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.cwd())
const outDir = path.join(root, 'src', 'lib', 'geo')
fs.mkdirSync(outDir, { recursive: true })

const R = (v) => Math.round(v * 100) / 100

function cleanRing(ring, maxPts) {
  const pts = []
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length < 2) continue
    const x = R(Number(pt[0])), y = R(Number(pt[1]))
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const last = pts[pts.length - 1]
    if (last && last[0] === x && last[1] === y) continue
    pts.push([x, y])
  }
  if (pts.length > maxPts) {
    const step = Math.ceil(pts.length / maxPts)
    const sampled = []
    for (let i = 0; i < pts.length; i += step) sampled.push(pts[i])
    if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1])
    return sampled
  }
  return pts
}

// ---- 中国省级 ----
const chinaRaw = JSON.parse(fs.readFileSync(path.join(root, '_tmp_geo', 'china_raw.json'), 'utf8'))
const china = []
for (const f of chinaRaw.features || []) {
  const name = f.properties && f.properties.name
  const g = f.geometry
  if (!name || !g) continue
  let polys = []
  if (g.type === 'Polygon') polys = [g.coordinates]
  else if (g.type === 'MultiPolygon') polys = g.coordinates
  const rings = []
  for (const poly of polys) {
    const outer = cleanRing(poly[0] || [], 360)
    if (outer.length >= 3) rings.push(outer)
  }
  if (rings.length) china.push({ n: name, p: rings })
}
// 过滤极小飞地（面积过小的环按点数/跨度过滤，减少体积且不影响点亮）
const chinaOut = china.map((f) => ({
  n: f.n,
  p: f.p.filter((ring) => {
    let minX = 999, maxX = -999, minY = 999, maxY = -999
    for (const [x, y] of ring) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
    return (maxX - minX) * (maxY - minY) > 0.004 || ring.length < 8 ? (maxX - minX) * (maxY - minY) > 0.004 : true
  })
})).filter((f) => f.p.length)
fs.writeFileSync(path.join(outDir, 'china.json'), JSON.stringify(chinaOut))
console.log('china features:', chinaOut.length, 'bytes:', fs.statSync(path.join(outDir, 'china.json')).size)

// ---- 世界国家（TopoJSON → 外环）----
const topo = JSON.parse(fs.readFileSync(path.join(root, '_tmp_geo', 'worldpkg', 'package', 'countries-110m.json'), 'utf8'))
const tr = topo.transform || { scale: [1, 1], translate: [0, 0] }
const arcs = (topo.arcs || []).map((arc) => {
  let x = 0, y = 0
  return arc.map((pt) => { x += pt[0]; y += pt[1]; return [x * tr.scale[0] + tr.translate[0], y * tr.scale[1] + tr.translate[1]] })
})
const arcPts = (idx) => (idx >= 0 ? (arcs[idx] || []) : (arcs[~idx] || []).slice().reverse())
const ringOf = (idxs) => {
  const out = []
  ;(idxs || []).forEach((idx, i) => {
    const pts = arcPts(idx)
    pts.forEach((p, j) => { if (i > 0 && j === 0) return; out.push(p) })
  })
  return out
}
const obj = topo.objects.countries
const world = []
for (const g of obj.geometries || []) {
  const name = (g.properties && g.properties.name) || ''
  if (!name) continue
  let polys = []
  if (g.type === 'Polygon') polys = [(g.arcs || []).map(ringOf)]
  else if (g.type === 'MultiPolygon') polys = (g.arcs || []).map((poly) => poly.map(ringOf))
  const rings = []
  for (const poly of polys) {
    const outer = cleanRing(poly[0] || [], 260)
    if (outer.length >= 3) rings.push(outer)
  }
  // 略去南极洲，减小体积
  if (/Antarctica/i.test(name)) continue
  if (rings.length) world.push({ n: name, p: rings })
}
fs.writeFileSync(path.join(outDir, 'world.json'), JSON.stringify(world))
console.log('world features:', world.length, 'bytes:', fs.statSync(path.join(outDir, 'world.json')).size)
