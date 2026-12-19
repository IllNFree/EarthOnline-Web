// ===== 地图墙（足迹护照）：行政区划点亮 / 离线城市兜底 / 足迹配图 =====
// 轮廓数据在线优先（阿里 DataV 中国省级 GeoJSON / world-atlas 110m 国家边界），
// 加载失败自动降级为内置城市库 + 经纬度散点，绝不空白；不引入任何第三方依赖。
// v3.2.1 离线轮廓数据打包进本地（阿里 DataV 中国省级 / world-atlas 110m 国家边界，已精简），
// 不再依赖在线 CDN，断网也能显示真实轮廓并点亮。
import chinaGeoData from './geo/china.json'
import worldGeoData from './geo/world.json'

// ---------- 内置城市库（离线兜底：坐标归属大区 / 推荐光点 / 城市印章）----------
export const CHINA_CITIES = [
  { name: '北京', province: '北京', lat: 39.904, lng: 116.407, hot: true },
  { name: '上海', province: '上海', lat: 31.230, lng: 121.474, hot: true },
  { name: '天津', province: '天津', lat: 39.084, lng: 117.201 },
  { name: '重庆', province: '重庆', lat: 29.563, lng: 106.551, hot: true },
  { name: '广州', province: '广东', lat: 23.129, lng: 113.264 },
  { name: '深圳', province: '广东', lat: 22.543, lng: 114.058 },
  { name: '珠海', province: '广东', lat: 22.271, lng: 113.576 },
  { name: '汕头', province: '广东', lat: 23.354, lng: 116.682 },
  { name: '杭州', province: '浙江', lat: 30.274, lng: 120.155, hot: true },
  { name: '宁波', province: '浙江', lat: 29.868, lng: 121.544 },
  { name: '温州', province: '浙江', lat: 27.994, lng: 120.699 },
  { name: '绍兴', province: '浙江', lat: 30.002, lng: 120.581 },
  { name: '南京', province: '江苏', lat: 32.060, lng: 118.797 },
  { name: '苏州', province: '江苏', lat: 31.299, lng: 120.585 },
  { name: '无锡', province: '江苏', lat: 31.491, lng: 120.312 },
  { name: '扬州', province: '江苏', lat: 32.394, lng: 119.413 },
  { name: '成都', province: '四川', lat: 30.573, lng: 104.066, hot: true },
  { name: '九寨沟', province: '四川', lat: 33.260, lng: 103.918 },
  { name: '武汉', province: '湖北', lat: 30.593, lng: 114.305 },
  { name: '西安', province: '陕西', lat: 34.341, lng: 108.939, hot: true },
  { name: '长沙', province: '湖南', lat: 28.228, lng: 112.939 },
  { name: '张家界', province: '湖南', lat: 29.117, lng: 110.479 },
  { name: '郑州', province: '河南', lat: 34.746, lng: 113.625 },
  { name: '洛阳', province: '河南', lat: 34.619, lng: 112.454 },
  { name: '济南', province: '山东', lat: 36.651, lng: 117.120 },
  { name: '青岛', province: '山东', lat: 36.067, lng: 120.383 },
  { name: '烟台', province: '山东', lat: 37.464, lng: 121.448 },
  { name: '福州', province: '福建', lat: 26.074, lng: 119.296 },
  { name: '厦门', province: '福建', lat: 24.480, lng: 118.089 },
  { name: '合肥', province: '安徽', lat: 31.821, lng: 117.227 },
  { name: '黄山', province: '安徽', lat: 29.715, lng: 118.338 },
  { name: '南昌', province: '江西', lat: 28.683, lng: 115.858 },
  { name: '景德镇', province: '江西', lat: 29.269, lng: 117.178 },
  { name: '沈阳', province: '辽宁', lat: 41.805, lng: 123.431 },
  { name: '大连', province: '辽宁', lat: 38.914, lng: 121.615 },
  { name: '长春', province: '吉林', lat: 43.817, lng: 125.324 },
  { name: '哈尔滨', province: '黑龙江', lat: 45.803, lng: 126.535 },
  { name: '石家庄', province: '河北', lat: 38.043, lng: 114.515 },
  { name: '秦皇岛', province: '河北', lat: 39.936, lng: 119.600 },
  { name: '太原', province: '山西', lat: 37.870, lng: 112.549 },
  { name: '平遥', province: '山西', lat: 37.189, lng: 112.176 },
  { name: '呼和浩特', province: '内蒙古', lat: 40.842, lng: 111.749 },
  { name: '呼伦贝尔', province: '内蒙古', lat: 49.212, lng: 119.766 },
  { name: '南宁', province: '广西', lat: 22.817, lng: 108.366 },
  { name: '桂林', province: '广西', lat: 25.274, lng: 110.290 },
  { name: '北海', province: '广西', lat: 21.481, lng: 109.120 },
  { name: '海口', province: '海南', lat: 20.044, lng: 110.199 },
  { name: '三亚', province: '海南', lat: 18.253, lng: 109.512 },
  { name: '贵阳', province: '贵州', lat: 26.647, lng: 106.630 },
  { name: '昆明', province: '云南', lat: 25.040, lng: 102.712 },
  { name: '大理', province: '云南', lat: 25.606, lng: 100.267 },
  { name: '丽江', province: '云南', lat: 26.856, lng: 100.227 },
  { name: '西双版纳', province: '云南', lat: 22.007, lng: 100.797 },
  { name: '拉萨', province: '西藏', lat: 29.652, lng: 91.172 },
  { name: '林芝', province: '西藏', lat: 29.649, lng: 94.361 },
  { name: '兰州', province: '甘肃', lat: 36.061, lng: 103.834 },
  { name: '敦煌', province: '甘肃', lat: 40.142, lng: 94.662 },
  { name: '西宁', province: '青海', lat: 36.617, lng: 101.778 },
  { name: '银川', province: '宁夏', lat: 38.487, lng: 106.231 },
  { name: '乌鲁木齐', province: '新疆', lat: 43.825, lng: 87.617 },
  { name: '喀什', province: '新疆', lat: 39.470, lng: 75.990 },
  { name: '伊犁', province: '新疆', lat: 43.916, lng: 81.324 },
  { name: '香港', province: '香港', lat: 22.319, lng: 114.169 },
  { name: '澳门', province: '澳门', lat: 22.199, lng: 113.544 },
  { name: '台北', province: '台湾', lat: 25.033, lng: 121.565 },
  { name: '高雄', province: '台湾', lat: 22.627, lng: 120.302 },
  { name: '日月潭', province: '台湾', lat: 23.865, lng: 120.915 }
]

export const CHINA_PROVINCES = [
  '北京', '天津', '河北', '山西', '内蒙古', '辽宁', '吉林', '黑龙江', '上海', '江苏', '浙江', '安徽', '福建', '江西', '山东',
  '河南', '湖北', '湖南', '广东', '广西', '海南', '重庆', '四川', '贵州', '云南', '西藏', '陕西', '甘肃', '青海', '宁夏',
  '新疆', '香港', '澳门', '台湾'
]

const COUNTRY_ZH = {
  'China': '中国', 'Japan': '日本', 'South Korea': '韩国', 'North Korea': '朝鲜', 'Thailand': '泰国', 'Vietnam': '越南',
  'Singapore': '新加坡', 'Malaysia': '马来西亚', 'Indonesia': '印度尼西亚', 'Philippines': '菲律宾', 'India': '印度',
  'Cambodia': '柬埔寨', 'Laos': '老挝', 'Myanmar': '缅甸', 'Mongolia': '蒙古', 'Nepal': '尼泊尔', 'Sri Lanka': '斯里兰卡',
  'United Arab Emirates': '阿联酋', 'Saudi Arabia': '沙特阿拉伯', 'Qatar': '卡塔尔', 'Turkey': '土耳其', 'Israel': '以色列',
  'Egypt': '埃及', 'Morocco': '摩洛哥', 'South Africa': '南非', 'Kenya': '肯尼亚', 'Tanzania': '坦桑尼亚', 'Ethiopia': '埃塞俄比亚',
  'France': '法国', 'United Kingdom': '英国', 'Ireland': '爱尔兰', 'Italy': '意大利', 'Spain': '西班牙', 'Portugal': '葡萄牙',
  'Germany': '德国', 'Netherlands': '荷兰', 'Belgium': '比利时', 'Switzerland': '瑞士', 'Austria': '奥地利', 'Czechia': '捷克',
  'Czech Republic': '捷克', 'Poland': '波兰', 'Hungary': '匈牙利', 'Greece': '希腊', 'Croatia': '克罗地亚', 'Norway': '挪威',
  'Sweden': '瑞典', 'Finland': '芬兰', 'Denmark': '丹麦', 'Iceland': '冰岛', 'Russia': '俄罗斯', 'Ukraine': '乌克兰',
  'United States of America': '美国', 'United States': '美国', 'Canada': '加拿大', 'Mexico': '墨西哥', 'Brazil': '巴西',
  'Argentina': '阿根廷', 'Chile': '智利', 'Peru': '秘鲁', 'Colombia': '哥伦比亚', 'Cuba': '古巴',
  'Australia': '澳大利亚', 'New Zealand': '新西兰', 'Fiji': '斐济', 'Maldives': '马尔代夫'
}

export const WORLD_CITIES = [
  { name: '东京', country: '日本', lat: 35.676, lng: 139.650, hot: true },
  { name: '大阪', country: '日本', lat: 34.694, lng: 135.502 },
  { name: '京都', country: '日本', lat: 35.012, lng: 135.768, hot: true },
  { name: '札幌', country: '日本', lat: 43.062, lng: 141.354 },
  { name: '冲绳', country: '日本', lat: 26.212, lng: 127.681 },
  { name: '首尔', country: '韩国', lat: 37.567, lng: 126.978, hot: true },
  { name: '釜山', country: '韩国', lat: 35.180, lng: 129.075 },
  { name: '济州岛', country: '韩国', lat: 33.499, lng: 126.531 },
  { name: '曼谷', country: '泰国', lat: 13.756, lng: 100.502 },
  { name: '清迈', country: '泰国', lat: 18.788, lng: 98.985 },
  { name: '普吉', country: '泰国', lat: 7.880, lng: 98.392 },
  { name: '新加坡', country: '新加坡', lat: 1.352, lng: 103.820, hot: true },
  { name: '吉隆坡', country: '马来西亚', lat: 3.139, lng: 101.687 },
  { name: '巴厘岛', country: '印度尼西亚', lat: -8.409, lng: 115.189 },
  { name: '河内', country: '越南', lat: 21.028, lng: 105.854 },
  { name: '胡志明市', country: '越南', lat: 10.823, lng: 106.630 },
  { name: '暹粒', country: '柬埔寨', lat: 13.367, lng: 103.844 },
  { name: '马尼拉', country: '菲律宾', lat: 14.676, lng: 120.984 },
  { name: '马尔代夫', country: '马尔代夫', lat: 4.175, lng: 73.509 },
  { name: '迪拜', country: '阿联酋', lat: 25.205, lng: 55.271, hot: true },
  { name: '伊斯坦布尔', country: '土耳其', lat: 41.008, lng: 28.978, hot: true },
  { name: '开罗', country: '埃及', lat: 30.044, lng: 31.236, hot: true },
  { name: '开普敦', country: '南非', lat: -33.925, lng: 18.424 },
  { name: '内罗毕', country: '肯尼亚', lat: -1.292, lng: 36.822 },
  { name: '巴黎', country: '法国', lat: 48.857, lng: 2.352, hot: true },
  { name: '伦敦', country: '英国', lat: 51.507, lng: -0.128, hot: true },
  { name: '爱丁堡', country: '英国', lat: 55.953, lng: -3.188 },
  { name: '罗马', country: '意大利', lat: 41.903, lng: 12.496, hot: true },
  { name: '米兰', country: '意大利', lat: 45.464, lng: 9.190 },
  { name: '威尼斯', country: '意大利', lat: 45.440, lng: 12.316 },
  { name: '巴塞罗那', country: '西班牙', lat: 41.385, lng: 2.173, hot: true },
  { name: '马德里', country: '西班牙', lat: 40.417, lng: -3.704 },
  { name: '里斯本', country: '葡萄牙', lat: 38.723, lng: -9.139 },
  { name: '柏林', country: '德国', lat: 52.520, lng: 13.405 },
  { name: '慕尼黑', country: '德国', lat: 48.135, lng: 11.582 },
  { name: '阿姆斯特丹', country: '荷兰', lat: 52.368, lng: 4.904 },
  { name: '布鲁塞尔', country: '比利时', lat: 50.850, lng: 4.352 },
  { name: '苏黎世', country: '瑞士', lat: 47.377, lng: 8.542 },
  { name: '因特拉肯', country: '瑞士', lat: 46.686, lng: 7.863 },
  { name: '维也纳', country: '奥地利', lat: 48.208, lng: 16.374 },
  { name: '布拉格', country: '捷克', lat: 50.076, lng: 14.438 },
  { name: '雅典', country: '希腊', lat: 37.984, lng: 23.728 },
  { name: '圣托里尼', country: '希腊', lat: 36.393, lng: 25.462 },
  { name: '斯德哥尔摩', country: '瑞典', lat: 59.329, lng: 18.069 },
  { name: '奥斯陆', country: '挪威', lat: 59.914, lng: 10.752 },
  { name: '雷克雅未克', country: '冰岛', lat: 64.147, lng: -21.943, hot: true },
  { name: '莫斯科', country: '俄罗斯', lat: 55.756, lng: 37.617 },
  { name: '圣彼得堡', country: '俄罗斯', lat: 59.934, lng: 30.336 },
  { name: '纽约', country: '美国', lat: 40.713, lng: -74.006, hot: true },
  { name: '洛杉矶', country: '美国', lat: 34.052, lng: -118.244 },
  { name: '旧金山', country: '美国', lat: 37.775, lng: -122.419 },
  { name: '拉斯维加斯', country: '美国', lat: 36.170, lng: -115.140 },
  { name: '芝加哥', country: '美国', lat: 41.878, lng: -87.630 },
  { name: '西雅图', country: '美国', lat: 47.606, lng: -122.332 },
  { name: '檀香山', country: '美国', lat: 21.307, lng: -157.858 },
  { name: '温哥华', country: '加拿大', lat: 49.283, lng: -123.121 },
  { name: '多伦多', country: '加拿大', lat: 43.653, lng: -79.383 },
  { name: '墨西哥城', country: '墨西哥', lat: 19.433, lng: -99.133 },
  { name: '里约热内卢', country: '巴西', lat: -22.907, lng: -43.173, hot: true },
  { name: '布宜诺斯艾利斯', country: '阿根廷', lat: -34.604, lng: -58.382 },
  { name: '利马', country: '秘鲁', lat: -12.046, lng: -77.043 },
  { name: '悉尼', country: '澳大利亚', lat: -33.868, lng: 151.209, hot: true },
  { name: '墨尔本', country: '澳大利亚', lat: -37.814, lng: 144.963 },
  { name: '奥克兰', country: '新西兰', lat: -36.848, lng: 174.763 },
  { name: '皇后镇', country: '新西兰', lat: -45.031, lng: 168.663 }
]

const SLOGAN_CITIES = {
  中国: '天安门 / 西湖 / 九寨沟 / 张家界 / 桂林 / 三亚 / 敦煌 / 丽江',
  日本: '东京 / 京都 / 大阪 / 北海道 / 冲绳',
  泰国: '曼谷 / 清迈 / 普吉', 法国: '巴黎 / 普罗旺斯', 意大利: '罗马 / 威尼斯 / 佛罗伦萨'
}

// ---------- 工具：距离 / 归属 ----------
const R2D = Math.PI / 180
export function haversineKm(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * R2D
  const dLng = (lng2 - lng1) * R2D
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * R2D) * Math.cos(lat2 * R2D) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
export function nearestCity(lng, lat, list) {
  let best = null, bd = Infinity
  ;(list || []).forEach((c) => {
    const d = haversineKm(lng, lat, c.lng, c.lat)
    if (d < bd) { bd = d; best = c }
  })
  return best ? { city: best, dist: bd } : null
}
export function normalizeProvince(name) {
  return String(name || '')
    .replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/g, '')
    .replace(/^内蒙古自治区$/, '内蒙古')
}

// ---------- 点面判定 & 简化特征结构 ----------
function ringContains(ring, lng, lat) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]
    const hit = ((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi)
    if (hit) inside = !inside
  }
  return inside
}
/** features: [{ name, polys: [ [ [ [lng,lat], ... ] ] ] }] */
export function findFeatureAt(features, lng, lat) {
  if (!features) return null
  for (const f of features) {
    for (const poly of f.polys || []) {
      if (ringContains(poly[0], lng, lat)) return f
    }
  }
  return null
}

function featureFromGeoJSON(f) {
  const g = f && f.geometry
  if (!g) return null
  const name = (f.properties && (f.properties.name || f.properties.NAME)) || ''
  let polys = []
  if (g.type === 'Polygon') polys = [g.coordinates]
  else if (g.type === 'MultiPolygon') polys = g.coordinates
  else return null
  return { name, polys }
}

// ---------- 轮廓数据加载（本地打包数据，同步可用；保留异步接口兼容调用方）----------
const BUNDLED = {
  china: (chinaGeoData || []).map((f) => ({ name: f.n, polys: (f.p || []).map((ring) => [ring]) })),
  world: (worldGeoData || []).map((f) => ({ name: f.n, polys: (f.p || []).map((ring) => [ring]) }))
}
const mem = { china: BUNDLED.china, world: BUNDLED.world }

export async function loadChinaFeatures() { return mem.china && mem.china.length ? mem.china : null }
export async function loadWorldFeatures() { return mem.world && mem.world.length ? mem.world : null }

/** 地点归属：优先显式字段 → 名称匹配 → 轮廓点面判定 → 最近城市兜底 */
export function adminOfLocation(loc, features, scope) {
  const name = String(loc && loc.name || '')
  const lat = Number(loc && loc.lat), lng = Number(loc && loc.lng)
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
  let city = String(loc && loc.city || '')
  let province = normalizeProvince(loc && loc.province || '')
  let country = String(loc && loc.country || '')
  // 名称里直接包含城市名（如「北京·故宫」）
  if (!city) {
    const hit = CHINA_CITIES.find((c) => name.includes(c.name))
    if (hit) { city = hit.name; if (!province) province = hit.province; if (!country) country = '中国' }
  }
  if (!city) {
    const hit = WORLD_CITIES.find((c) => name.includes(c.name))
    if (hit) { city = hit.name; if (!country) country = hit.country }
  }
  if (valid) {
    if (scope === 'china') {
      if (features && features.length) {
        const f = findFeatureAt(features, lng, lat)
        if (f && f.name) province = normalizeProvince(f.name)
      }
      if (!province) {
        const nc = nearestCity(lng, lat, CHINA_CITIES)
        if (nc && nc.dist < 350) { province = nc.city.province; if (!city) city = nc.city.name }
      }
      if (!country) country = '中国'
    } else {
      if (features && features.length) {
        const f = findFeatureAt(features, lng, lat)
        if (f && f.name) country = COUNTRY_ZH[f.name] || f.name
      }
      if (!country) {
        const nc = nearestCity(lng, lat, WORLD_CITIES)
        if (nc && nc.dist < 600) { country = nc.city.country; if (!city) city = nc.city.name }
      }
      if (!city) {
        const nc = nearestCity(lng, lat, WORLD_CITIES)
        if (nc && nc.dist < 600) city = nc.city.name
      }
    }
  }
  if (province === '中国') province = ''
  if (country === '中国') { /* keep */ }
  return { city, province, country }
}

// ---------- 投影：默认等距圆柱（中国）；世界图用 Miller 圆柱，高纬变形更自然 ----------
export function makeProjector(bbox, width, height, pad = 12, opts = {}) {
  const [minLng, minLat, maxLng, maxLat] = bbox
  const miller = !!opts.miller
  const projY = miller
    ? (lat) => {
      const la = Math.max(-85, Math.min(85, Number(lat) || 0)) * Math.PI / 180
      // 乘 180/π 把 Miller 的弧度单位换算成与经度一致的「度」，否则纵向会被压扁成一条线
      return (180 / Math.PI) * 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * la))
    }
    : (lat) => Number(lat) || 0
  const yTop = projY(maxLat)
  const yBot = projY(minLat)
  const w = Math.max(1e-6, maxLng - minLng)
  const h = Math.max(1e-6, yTop - yBot)
  const sx = (width - pad * 2) / w
  const sy = (height - pad * 2) / h
  const s = Math.min(sx, sy)
  const offX = pad + ((width - pad * 2) - w * s) / 2
  const offY = pad + ((height - pad * 2) - h * s) / 2
  return {
    scale: s,
    x: (lng) => offX + (lng - minLng) * s,
    y: (lat) => offY + (yTop - projY(lat)) * s
  }
}
export function bboxOfFeatures(features) {
  let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90
  ;(features || []).forEach((f) => (f.polys || []).forEach((poly) => (poly[0] || []).forEach(([lng, lat]) => {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  })))
  if (minLng > maxLng) return [-180, -60, 180, 80]
  return [minLng, minLat, maxLng, maxLat]
}
// 多边形路径：先展开跨越 ±180° 的经度（俄罗斯 / 斐济等），再按 ±360 复制并只保留落在世界视口内的副本，
// 避免直接把 +180 连到 -180 产生横贯全图的直线，同时让日界线两侧的陆地都能显示。
export function featurePath(f, proj, maxPtsPerPoly = 420) {
  const parts = []
  ;(f.polys || []).forEach((poly) => {
    const ring = poly[0] || []
    if (ring.length < 3) return
    const pts = []
    let prev = null
    for (let i = 0; i < ring.length; i++) {
      const lng0 = Number(ring[i][0])
      const lat = Number(ring[i][1])
      if (!Number.isFinite(lng0) || !Number.isFinite(lat)) continue
      let lng = lng0
      if (prev !== null) {
        while (lng - prev > 180) lng -= 360
        while (lng - prev < -180) lng += 360
      }
      pts.push([lng, lat])
      prev = lng
    }
    if (pts.length < 3) return
    let lo = Infinity, hi = -Infinity
    for (const p of pts) { if (p[0] < lo) lo = p[0]; if (p[0] > hi) hi = p[0] }
    const shifts = [0, -360, 360].filter((sh) => Math.min(hi + sh, 180) - Math.max(lo + sh, -180) > 0.5)
    if (!shifts.length) shifts.push(0)
    shifts.forEach((sh) => {
      const step = Math.max(1, Math.ceil(pts.length / maxPtsPerPoly))
      let d = ''
      for (let i = 0; i < pts.length; i += step) {
        const x = proj.x(pts[i][0] + sh).toFixed(1)
        const y = proj.y(pts[i][1]).toFixed(1)
        d += (d ? 'L' : 'M') + x + ' ' + y
      }
      if (d) parts.push(d + 'Z')
    })
  })
  return parts.join('')
}

export const WORLD_BBOX = [-180, -56, 180, 82]
export const CHINA_BBOX = [73, 17, 136, 54]

export function countryZh(name) { return COUNTRY_ZH[name] || name }

// ---------- 足迹地点配图 ----------
// 优先级：① 360 图片搜索（JSONP，免 Key，境内可访问）→ 拉缩略图转压缩 dataURL 持久化
//         ② Wikimedia Commons / 中文维基（海外网络可用时）
//         ③ 本地明信片插画（离线兜底，保证卡片始终有图）
// 结果只做内存缓存，不写 localStorage 在线缓存（dataURL 体积大，且卡片本身会随足迹存档）。
const photoMem = new Map()
const photoInflight = new Map()

function jsonp360(url, timeout = 5600) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') { resolve(null); return }
    const cb = '__eoPic360_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const s = document.createElement('script')
    let done = false
    const cleanup = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { delete window[cb] } catch (e) { window[cb] = undefined }
      if (s.parentNode) s.parentNode.removeChild(s)
    }
    const timer = setTimeout(() => { cleanup(); resolve(null) }, timeout)
    window[cb] = (data) => { cleanup(); resolve(data || null) }
    s.onerror = () => { cleanup(); resolve(null) }
    s.async = true
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb
    try { document.head.appendChild(s) } catch (e) { cleanup(); resolve(null) }
  })
}

const PHOTO_BLACKLIST = /攻略|门票|酒店|民宿|预订|跟团|自由行|报价|路线|旅游团|特价|机票|旅行社|一日游|二日游|三日游|租车|地图|导航|天气|广告/i

function pick360Photos(list, name) {
  if (!Array.isArray(list)) return []
  const base = String(name || '').split(/[·,，\-—\s/]+/).filter(Boolean)[0] || String(name || '')
  const cands = []
  list.forEach((it) => {
    if (!it) return
    const url = it.thumb || it._thumb || ''
    if (!/^https?:\/\//i.test(url)) return
    const w = Number(it.width) || 0
    const h = Number(it.height) || 0
    const ratio = w && h ? w / h : 1.5
    const title = String(it.title || '').replace(/<[^>]+>/g, '')
    let score = 0
    if (base && title.indexOf(base) >= 0) score += 4
    if (ratio >= 1.15 && ratio <= 2.1) score += 3
    else if (ratio >= 0.95) score += 1
    if (w >= 600) score += 2
    if (PHOTO_BLACKLIST.test(title)) score -= 6
    if (/中国|实拍|风景|风光|美景|摄影/.test(title)) score += 1
    cands.push({ url, score })
  })
  cands.sort((a, b) => b.score - a.score)
  return cands.slice(0, 4)
}

async function fetchImageDataUrl(url, maxW = 960) {
  const r = await fetch(url, { referrerPolicy: 'no-referrer', mode: 'cors', cache: 'force-cache' })
  if (!r.ok) throw new Error('img')
  const blob = await r.blob()
  if (!blob || !/^image\//.test(blob.type || '')) throw new Error('img')
  try {
    const bmp = await createImageBitmap(blob)
    const ratio = bmp.width / bmp.height || 1
    const w = Math.min(maxW, bmp.width)
    const h = Math.max(1, Math.round(w / ratio))
    const cv = document.createElement('canvas')
    cv.width = w; cv.height = h
    cv.getContext('2d').drawImage(bmp, 0, 0, w, h)
    bmp.close && bmp.close()
    return cv.toDataURL('image/jpeg', 0.8)
  } catch (e) {
    return await new Promise((res, rej) => {
      const rd = new FileReader()
      rd.onload = () => res(String(rd.result || ''))
      rd.onerror = () => rej(new Error('img'))
      rd.readAsDataURL(blob)
    })
  }
}

// 本地明信片插画：按地名哈希选色，画天空/远山/近山/水面/飞鸟 + 地名，永不空白
const ART_PALETTES = [
  { sky: ['#F7E9D8', '#E9C9A6'], sun: '#F3B65B', far: '#D2B49A', near: '#9A806C', water: '#C5D2CD', ink: '#4A3B2E' },
  { sky: ['#E6EFF3', '#C4DAE3'], sun: '#F0BC7C', far: '#A7C0CB', near: '#648291', water: '#B3CAD1', ink: '#2E4048' },
  { sky: ['#F2E8E0', '#DFC6B8'], sun: '#E8906A', far: '#CFA596', near: '#836C63', water: '#CDBCB4', ink: '#453530' },
  { sky: ['#EAF0E3', '#CBDBBF'], sun: '#EDBF63', far: '#B1C5A4', near: '#71876A', water: '#BCCAB6', ink: '#35422E' }
]
function hashStr(s) {
  let h = 0
  const str = String(s || 'travel')
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0
  return h
}
function escXml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))
}
export function localPlaceArt(name) {
  const label = String(name || '旅行').trim() || '旅行'
  const h = hashStr(label)
  const p = ART_PALETTES[h % ART_PALETTES.length]
  const sunX = 530 + (h % 5) * 14
  const sunY = 108 + (h % 3) * 8
  const ridge = (seed, base, amp) => {
    const pts = []
    for (let x = 0; x <= 720; x += 40) {
      const y = base + Math.sin((x + seed) / 110) * amp + Math.cos((x + seed) / 53) * (amp * 0.35)
      pts.push(x + ',' + y.toFixed(1))
    }
    return pts.join(' ')
  }
  const nameLine = escXml(label.length > 14 ? label.slice(0, 13) + '…' : label)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="420" viewBox="0 0 720 420">' +
    '<defs>' +
    '<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + p.sky[0] + '"/><stop offset="1" stop-color="' + p.sky[1] + '"/></linearGradient>' +
    '<radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="' + p.sun + '" stop-opacity=".55"/><stop offset="1" stop-color="' + p.sun + '" stop-opacity="0"/></radialGradient>' +
    '<linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1E1914" stop-opacity=".4"/></linearGradient>' +
    '</defs>' +
    '<rect width="720" height="420" fill="url(#s)"/>' +
    '<circle cx="' + sunX + '" cy="' + sunY + '" r="86" fill="url(#g)"/>' +
    '<circle cx="' + sunX + '" cy="' + sunY + '" r="34" fill="' + p.sun + '" opacity=".95"/>' +
    '<polygon points="0,290 ' + ridge(40, 218, 34) + ' 720,300 720,420 0,420" fill="' + p.far + '" opacity=".82"/>' +
    '<polygon points="0,330 ' + ridge(210, 268, 30) + ' 720,330 720,420 0,420" fill="' + p.near + '" opacity=".92"/>' +
    '<rect y="330" width="720" height="90" fill="' + p.water + '" opacity=".78"/>' +
    '<path d="M' + (sunX - 70) + ',354 q70,-10 140,0 M' + (sunX - 46) + ',374 q46,-7 92,0 M' + (sunX - 24) + ',392 q24,-5 48,0" stroke="' + p.sun + '" stroke-width="4" stroke-linecap="round" fill="none" opacity=".5"/>' +
    '<path d="M120,108 q10,-12 20,0 q10,-12 20,0 M180,88 q8,-10 16,0 q8,-10 16,0" stroke="' + p.ink + '" stroke-width="2.2" fill="none" opacity=".45" stroke-linecap="round"/>' +
    '<rect width="720" height="420" fill="url(#v)"/>' +
    '<text x="36" y="358" font-family="-apple-system, PingFang SC, Microsoft YaHei, sans-serif" font-size="13" letter-spacing="2.4" fill="#FFF8EE" opacity=".72">TRAVEL NOTE</text>' +
    '<text x="36" y="392" font-family="-apple-system, PingFang SC, Microsoft YaHei, sans-serif" font-size="31" font-weight="700" fill="#FFFDF8" letter-spacing="1">' + nameLine + '</text>' +
    '</svg>'
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function pickCommonsThumb(j) {
  const pages = (j && j.query && j.query.pages) || {}
  const list = Object.values(pages)
  const ok = list.filter((p) => p && p.imageinfo && p.imageinfo[0] && /^image\/(jpeg|png|webp)/i.test(p.imageinfo[0].mime || 'image/jpeg'))
  ok.sort((a, b) => (a.index || 999) - (b.index || 999))
  for (const p of ok) {
    const info = p.imageinfo[0]
    const url = info.thumburl || info.url || ''
    if (/^https:\/\//i.test(url)) return { url, source: 'wikimedia', page: info.descriptionurl || '' }
  }
  return null
}

async function fetchPlacePhotoOnline(q, lat, lng) {
  // 1) 360 图片搜索（境内主源）
  const base = q.split(/[·,，\-—\s/]+/).filter(Boolean)[0] || q
  const kws = [base + ' 风景', q]
  for (const kw of kws) {
    try {
      const j = await jsonp360('https://image.so.com/j?q=' + encodeURIComponent(kw) + '&sn=0&pn=24')
      const cands = pick360Photos(j && j.list, q)
      for (const c of cands) {
        try {
          const dataUrl = await fetchImageDataUrl(c.url)
          if (dataUrl) return { url: dataUrl, source: '360', page: '' }
        } catch (e) { /* 试下一张候选 */ }
      }
    } catch (e) { /* 下一关键词 */ }
  }
  // 2) Wikimedia Commons / 中文维基（海外网络可用时）
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 6000)
  try {
    if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && (Number(lat) || Number(lng))) {
      try {
        const u = 'https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=' + encodeURIComponent(lat + '|' + lng) +
          '&ggsradius=10000&ggslimit=10&ggsnamespace=6&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=720&format=json&origin=*'
        const r = await fetch(u, { signal: ctl.signal })
        if (r.ok) {
          const hit = pickCommonsThumb(await r.json())
          if (hit) return hit
        }
      } catch (e) { /* 下一步 */ }
    }
    try {
      const u = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' + encodeURIComponent(q + ' filetype:bitmap') +
        '&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=720&format=json&origin=*'
      const r = await fetch(u, { signal: ctl.signal })
      if (r.ok) {
        const hit = pickCommonsThumb(await r.json())
        if (hit) return hit
      }
    } catch (e) { /* 下一步 */ }
    try {
      const u = 'https://zh.wikipedia.org/w/api.php?action=query&titles=' + encodeURIComponent(q) +
        '&prop=pageimages&piprop=thumbnail&pithumbsize=720&redirects=1&format=json&origin=*'
      const r = await fetch(u, { signal: ctl.signal })
      if (r.ok) {
        const j = await r.json()
        const pages = Object.values((j.query && j.query.pages) || {})
        const hit = pages.find((p) => p && p.thumbnail && p.thumbnail.source)
        if (hit) return { url: hit.thumbnail.source, source: 'wikipedia', page: 'https://zh.wikipedia.org/wiki/' + encodeURIComponent(q) }
      }
    } catch (e) { /* 无图 */ }
  } finally { clearTimeout(timer) }
  return null
}

export async function fetchPlacePhoto(name, lat, lng, opts = {}) {
  const q = String(name || '').trim()
  if (!q) return null
  const key = q + ':' + (Number.isFinite(Number(lat)) ? Math.round(Number(lat) * 10) / 10 : '') + ',' + (Number.isFinite(Number(lng)) ? Math.round(Number(lng) * 10) / 10 : '')
  if (!opts.refresh && photoMem.has(key)) return photoMem.get(key)
  if (!opts.refresh && photoInflight.has(key)) return photoInflight.get(key)
  const p = (async () => {
    try {
      const hit = await fetchPlacePhotoOnline(q, lat, lng)
      if (hit && hit.url) return hit
    } catch (e) { /* 走本地兜底 */ }
    return { url: localPlaceArt(q), source: 'local-art', page: '' }
  })()
  if (!opts.refresh) {
    photoInflight.set(key, p)
    p.finally(() => photoInflight.delete(key)).catch(() => {})
  }
  try {
    const v = await p
    if (photoMem.size >= 40) photoMem.delete(photoMem.keys().next().value)
    photoMem.set(key, v)
    return v
  } catch (e) {
    return { url: localPlaceArt(q), source: 'local-art', page: '' }
  }
}

/** 推荐城市光点（中国 / 世界） */
export function recommendCities(scope) {
  const src = scope === 'china' ? CHINA_CITIES : WORLD_CITIES
  return src.filter((c) => c.hot)
}

export function countryHint(country) { return SLOGAN_CITIES[country] || '' }
