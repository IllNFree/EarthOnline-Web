// ===== 本地开发演示数据（仅 localhost / 127.0.0.1 生效）=====
// 目的：本地开放阶段让各页面都能看到「非空状态」。
// 约定：所有记录 id 以 `demo-` 开头，通过 store 现有 actions 写入；
// 不写入 defaultState / sanitizeState；导出备份与 WebDAV 同步时由 backup.js 自动剔除。
// 首次自动填充用一次性标记 eo_local_demo_v1；设置页可手动填充 / 清除。

const MARK = 'eo_local_demo_v1'
const PREFIX = 'demo-'

export function isLocalHost() {
  try {
    const h = String(location.hostname || '')
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'
  } catch (e) { return false }
}

export function isDemoId(id) { return typeof id === 'string' && id.startsWith(PREFIX) }

function dayOffset(days) {
  const d = new Date(Date.now() + days * 86400000)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return d.getFullYear() + '-' + m + '-' + day
}

// 本地 SVG 插画，不依赖网络，也不占 IndexedDB blobs 过多空间
function svgArt(c1, c2, accent, variant) {
  const shapes = [
    '<circle cx="430" cy="140" r="74" fill="' + accent + '" opacity=".9"/><path d="M0 330 Q160 250 320 320 T640 300 V420 H0Z" fill="' + c2 + '" opacity=".7"/>',
    '<path d="M0 300 L170 190 L310 290 L470 170 L640 290 V420 H0Z" fill="' + c2 + '" opacity=".72"/><circle cx="150" cy="120" r="42" fill="' + accent + '" opacity=".9"/>',
    '<rect x="90" y="120" width="190" height="190" rx="26" fill="' + accent + '" opacity=".82"/><rect x="350" y="180" width="210" height="130" rx="22" fill="' + c2 + '" opacity=".72"/><circle cx="470" cy="110" r="46" fill="' + accent + '" opacity=".55"/>',
    '<circle cx="320" cy="210" r="140" fill="' + accent + '" opacity=".55"/><circle cx="490" cy="130" r="60" fill="' + c2 + '" opacity=".7"/><path d="M0 350 Q200 300 400 355 T640 340 V420 H0Z" fill="' + c2 + '" opacity=".8"/>'
  ]
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">'
    + '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    + '<stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/>'
    + '</linearGradient></defs><rect width="640" height="420" fill="url(#g)"/>'
    + shapes[variant % shapes.length] + '</svg>'
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

let seq = 0
function nextId(kind) {
  seq += 1
  return PREFIX + kind + '-' + String(seq).padStart(3, '0')
}
function markId(res, prop, kind) {
  const obj = res && res[prop]
  if (obj) obj.id = nextId(kind)
  return obj
}
const has = (x) => x && typeof x.id === 'string' && x.id.startsWith(PREFIX)
const liveOf = (arr) => (Array.isArray(arr) ? arr.filter((x) => x && !x.deletedAt) : [])

function seedTasks(store) {
  if (liveOf(store.data.tasks).length) return 0
  const rows = [
    { title: '整理 2026 年度计划', taskKind: 'task', status: 'active', progress: 40, tags: ['年度', '规划'], dueDate: dayOffset(12), note: '把想做的事拆成季度目标，每月复盘一次。' },
    { title: '读完《人类简史》', taskKind: 'task', status: 'paused', progress: 20, tags: ['阅读'], note: '每天睡前读 15 页。' },
    { title: '学会一道新菜', taskKind: 'task', status: 'planning', progress: 0, tags: ['生活'], note: '先从番茄牛腩开始。' },
    { title: '完成本周复盘', taskKind: 'task', status: 'done', progress: 100, tags: ['复盘'], done: true },
    { title: '给绿植浇水', taskKind: 'todo', status: 'active', progress: 0, tags: ['生活'], dueDate: dayOffset(1), dueTime: '09:00' },
    { title: '预约年度体检', taskKind: 'todo', status: 'planning', progress: 0, tags: ['健康'], dueDate: dayOffset(5) },
    { title: '买咖啡豆', taskKind: 'todo', status: 'done', progress: 100, tags: ['生活'] }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addTask(r)
    if (markId(res, 'task', 'task')) n += 1
  })
  return n
}

function seedMemos(store) {
  if (liveOf(store.data.memos).length) return 0
  const rows = [
    { title: '十二月复盘', tags: ['复盘', '月度'], markdown: '## 本月关键词\n\n- 稳定作息，早睡早起\n- 读完两本书\n- 周末去海边走了走\n\n> 把注意力放在能长期积累的事情上。' },
    { title: '读书笔记 · 人类简史', tags: ['阅读', '摘抄'], markdown: '## 认知革命\n\n人类靠**虚构的故事**实现大规模协作。\n\n- 货币是一种共同的想象\n- 国家、公司、法律同理' },
    { title: '旅行清单 · 海边', tags: ['旅行', '清单'], markdown: '### 出发前\n\n- [x] 订车票\n- [x] 查天气\n- [ ] 带防晒和帽子\n- [ ] 给相机充电' },
    { title: '灵感碎片', tags: ['灵感'], markdown: '做一个只属于自己的生活仪表盘：\n\n1. 今天做了什么\n2. 今天学了什么\n3. 明天最重要的一件事' },
    { title: '年度目标拆解', tags: ['规划', '年度'], markdown: '| 季度 | 重点 |\n| --- | --- |\n| Q1 | 打基础 |\n| Q2 | 做项目 |\n| Q3 | 去旅行 |\n| Q4 | 复盘沉淀 |' },
    { title: '周末菜谱', tags: ['生活', '美食'], markdown: '**番茄牛腩**：牛腩焯水 → 炒糖色 → 加番茄炖 1 小时 → 收汁。' }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addMemo(r)
    if (markId(res, 'memo', 'memo')) n += 1
  })
  return n
}

function seedItems(store) {
  if (liveOf(store.data.items).length) return 0
  const rows = [
    { name: '机械键盘', count: 1, tags: ['数码', '桌面'], price: 459, purchaseDate: dayOffset(-120), description: '青轴，打字手感很好。', cover: svgArt('#E8DED0', '#C9B8A3', '#D4A373', 0) },
    { name: '旅行双肩包', count: 1, tags: ['旅行', '出行'], price: 299, purchaseDate: dayOffset(-90), description: '周末短途刚好够用。', cover: svgArt('#DCE6DA', '#A9BFA8', '#7E9A7E', 1) },
    { name: '手冲咖啡壶', count: 1, tags: ['生活', '厨房'], price: 168, purchaseDate: dayOffset(-45), description: '细口壶，周末慢慢冲。', cover: svgArt('#F1E3D3', '#D9BFA6', '#A97C72', 2) },
    { name: '电子书阅读器', count: 1, tags: ['数码', '阅读'], price: 899, purchaseDate: dayOffset(-200), description: '通勤路上看书记得少带手机。', cover: svgArt('#DDE4EE', '#B6C3D9', '#3E5F8A', 3) },
    { name: '音乐会员 · 月度', count: 2, type: 'virtual', tags: ['娱乐', '订阅'], price: 15, purchaseDate: dayOffset(-10), description: '已开通，到期前记得关闭自动续费。', cover: '' }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addItem(r)
    if (markId(res, 'item', 'item')) n += 1
  })
  return n
}

function seedCollections(store) {
  if (liveOf(store.data.collections).length) return 0
  const rows = [
    // 图书
    { title: '人类简史', creator: '尤瓦尔·赫拉利', year: '2012', status: '在读', progress: 63, rating: 9.2, genres: ['历史', '人类学'], tags: ['图书', '在读', '格式:EPUB'], totalPages: 440, currentPage: 277, publisher: '中信出版社', content: '尤瓦尔·赫拉利 · 2012 · 历史', cover: svgArt('#EFE6D6', '#D8C3A5', '#A97C72', 0) },
    { title: '百年孤独', creator: '加西亚·马尔克斯', year: '1967', status: '已读', progress: 100, rating: 9.3, genres: ['文学', '魔幻现实主义'], tags: ['图书', '已读', '格式:EPUB'], totalPages: 360, currentPage: 360, publisher: '南海出版公司', content: '加西亚·马尔克斯 · 1967 · 文学', cover: svgArt('#E4E9F0', '#B8C6D8', '#3E5F8A', 1) },
    { title: '三体', creator: '刘慈欣', year: '2008', status: '在读', progress: 38, rating: 9.0, genres: ['科幻'], tags: ['图书', '在读', '格式:EPUB'], totalPages: 300, currentPage: 114, content: '刘慈欣 · 2008 · 科幻', cover: svgArt('#E7E1EA', '#C2B4CE', '#6E5B8A', 2) },
    { title: '瓦尔登湖', creator: '梭罗', year: '1854', status: '想读', progress: 0, genres: ['散文'], tags: ['图书', '想读', '格式:EPUB'], totalPages: 320, currentPage: 0, content: '梭罗 · 1854 · 散文', cover: svgArt('#E8EFE4', '#B8CDB5', '#7E9A7E', 3) },
    // 影视 / 动漫
    { title: '漫长的季节', creator: '辛爽', year: '2023', status: '在看', progress: 58, rating: 9.4, genres: ['悬疑', '剧情'], tags: ['电视剧', '在看'], platform: '腾讯视频', totalEpisodes: 12, currentEpisode: 7, content: '辛爽 · 2023 · 悬疑 / 剧情', cover: svgArt('#F0E2D2', '#D9B99A', '#A97C72', 1) },
    { title: '奥本海默', creator: '诺兰', year: '2023', status: '看过', progress: 100, rating: 8.8, genres: ['传记', '剧情'], tags: ['电影', '看过'], durationMinutes: 180, content: '诺兰 · 2023 · 传记 / 剧情', cover: svgArt('#E4E1DE', '#BAB3AC', '#5C5650', 2) },
    { title: '葬送的芙莉莲', creator: 'Madhouse', year: '2023', status: '在看', progress: 45, rating: 9.2, genres: ['奇幻', '治愈'], tags: ['动漫', '在看'], totalEpisodes: 28, currentEpisode: 12, content: 'Madhouse · 2023 · 奇幻 / 治愈', cover: svgArt('#E6ECF3', '#B5C7DE', '#3E5F8A', 0) },
    // 在线音乐（Audius，媒体库在线添加同款音频地址）
    { title: 'Save Me (Electronic EDM Trap Type Beat)', creator: 'Surce', status: '想看', progress: 0, genres: ['Electronic'], tags: ['音乐', '想看'], platform: 'Audius', durationMinutes: 3, content: 'Surce · Electronic · 可完整播放', cover: svgArt('#E9E3F0', '#BFAFD6', '#6E5B8A', 0), audioUrl: 'https://api.audius.co/v1/tracks/80mlZM9/stream?app_name=EarthOnline', audioSource: 'Audius', audioPreview: false },
    { title: 'La Malondra (Electronic House)', creator: 'Mizter Bonezz', status: '想看', progress: 0, genres: ['Electronic', 'House'], tags: ['音乐', '想看'], platform: 'Audius', durationMinutes: 4, content: 'Mizter Bonezz · Electronic House · 可完整播放', cover: svgArt('#DCE6EA', '#A8C0CB', '#3E5F8A', 3), audioUrl: 'https://api.audius.co/v1/tracks/XMdykO/stream?app_name=EarthOnline', audioSource: 'Audius', audioPreview: false }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addCollection(r)
    if (markId(res, 'collection', 'col')) n += 1
  })
  return n
}

function seedLocations(store) {
  if (liveOf(store.data.locations).length) return 0
  const rows = [
    { name: '上海 · 外滩', lat: 31.2400, lng: 121.4900, city: '上海', province: '上海', country: '中国', date: dayOffset(-75), tags: ['旅行', '城市'], favorite: true, note: '傍晚的江风很舒服，对岸的灯一点点亮起来。' },
    { name: '杭州 · 西湖', lat: 30.2460, lng: 120.1480, city: '杭州', province: '浙江', country: '中国', date: dayOffset(-73), tags: ['旅行', '自然'], favorite: true, note: '绕着湖走了一圈，拍了断桥。' },
    { name: '成都 · 宽窄巷子', lat: 30.6630, lng: 104.0530, city: '成都', province: '四川', country: '中国', date: dayOffset(-160), tags: ['旅行', '美食'], note: '吃了一整天，火锅和钟水饺都很好。' },
    { name: '北京 · 故宫', lat: 39.9163, lng: 116.3972, city: '北京', province: '北京', country: '中国', date: dayOffset(-300), tags: ['旅行', '历史'], note: '雪后的红墙特别好看。' }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addLocation(r)
    if (markId(res, 'entry', 'loc')) n += 1
  })
  return n
}

function seedLedger(store) {
  if (liveOf(store.data.ledger && store.data.ledger.records).length) return 0
  const rows = [
    { type: 'income', amount: 8500, category: '工资', note: '本月工资', date: dayOffset(-9), tags: ['固定收入'] },
    { type: 'income', amount: 600, category: '兼职', note: '稿费', date: dayOffset(-11), tags: ['副业'] },
    { type: 'expense', amount: 32.5, category: '餐饮', note: '午餐 · 番茄牛腩饭', date: dayOffset(-1), tags: ['日常'] },
    { type: 'expense', amount: 6, category: '交通', note: '地铁通勤', date: dayOffset(-1), tags: ['日常'] },
    { type: 'expense', amount: 128, category: '购物', note: '生活用品补货', date: dayOffset(-2), tags: ['日常'] },
    { type: 'expense', amount: 45, category: '娱乐', note: '电影票', date: dayOffset(-5), tags: ['周末'] },
    { type: 'expense', amount: 89, category: '学习', note: '电子书', date: dayOffset(-8), tags: ['阅读'] },
    { type: 'expense', amount: 320, category: '旅行', note: '高铁票', date: dayOffset(-75), tags: ['旅行'] }
  ]
  let n = 0
  rows.forEach((r) => {
    const res = store.addLedgerRecord(r)
    if (markId(res, 'record', 'led')) n += 1
  })
  return n
}

function seedPhotos(store) {
  if (liveOf(store.data.photos).length) return 0
  const rows = [
    { name: '清晨的海边', album: '2026 旅行', tags: ['旅行', '海边'], favorite: true, note: '六点起床去看日出，浪很轻。', art: ['#F3E7D6', '#D9BBA0', '#D4A373', 0] },
    { name: '山间公路', album: '2026 旅行', tags: ['旅行', '公路'], favorite: false, note: '盘山路上停下来拍的一张。', art: ['#E1EBE1', '#AFC6AE', '#7E9A7E', 1] },
    { name: '周末咖啡', album: '日常', tags: ['日常', '美食'], favorite: true, note: '手冲第一杯，香气不错。', art: ['#F2E5D8', '#D8BEAA', '#A97C72', 2] },
    { name: '城市夜色', album: '日常', tags: ['城市', '夜景'], favorite: false, note: '下班路上的天桥。', art: ['#DEE5EF', '#AEBFD8', '#3E5F8A', 3] },
    { name: '花园一角', album: '日常', tags: ['日常', '花草'], favorite: false, note: '楼下的月季开了。', art: ['#E9EDE2', '#BFCBB2', '#7E9A7E', 0] },
    { name: '书桌与灯', album: '学习', tags: ['日常', '学习'], favorite: false, note: '晚上整理读书笔记的地方。', art: ['#ECE6DC', '#CBBFAE', '#5C5650', 1] }
  ]
  let n = 0
  rows.forEach((r, i) => {
    const url = svgArt(r.art[0], r.art[1], r.art[2], r.art[3])
    const res = store.addPhoto({
      name: r.name, dataUrl: url, thumb: url, width: 640, height: 420,
      favorite: r.favorite, album: r.album, note: r.note, tags: r.tags, category: ''
    })
    if (markId(res, 'photo', 'photo')) n += 1
  })
  return n + (rows.length ? 0 : 0)
}

function seedBlog(store) {
  if (!store.data.blog) store.data.blog = { posts: [], links: [] }
  const posts = liveOf(store.data.blog.posts)
  const links = liveOf(store.data.blog.links)
  let n = 0
  if (!posts.length) {
    const r1 = store.addBlogPost({
      title: '我的 2026 年度关键词', summary: '稳定、积累、出发。', tags: ['复盘', '年度'],
      body: '## 2026 年度关键词\n\n今年想把节奏慢下来，把注意力放在能长期积累的事情上。\n\n- 规律作息\n- 每月读完一本书\n- 去一个没去过的城市',
      status: 'published', pinned: true, source: 'self'
    })
    if (markId(r1, 'post', 'post')) n += 1
    const r2 = store.addBlogPost({
      title: '周末海边小记', summary: '风很大，海很蓝。', tags: ['旅行', '生活'],
      body: '周六一大早出发，赶上了日出。回来的路上买了杯热豆浆。',
      status: 'draft', pinned: false, source: 'self'
    })
    if (markId(r2, 'post', 'post')) n += 1
  }
  if (!links.length) {
    const l1 = store.addBlogLink({ title: '地球Online 开源仓库', url: 'https://github.com/IllNFree/EarthOnline-Web', note: 'Web 端源码' })
    if (markId(l1, 'link', 'blink')) n += 1
    const l2 = store.addBlogLink({ title: 'Audius 开放音乐', url: 'https://audius.co', note: '在线音乐来源' })
    if (markId(l2, 'link', 'blink')) n += 1
  }
  return n
}

// 回收站演示：单独造几条并软删，保证各业务列表不被演示数据“污染”
function seedTrash(store) {
  if (store.trashItems && store.trashItems.length) return 0
  let n = 0
  const t = markId(store.addTask({ title: '旧任务 · 已取消', taskKind: 'task', status: 'paused', tags: ['历史'] }), 'task', 'trash-task')
  if (t) { store.deleteTask(t.id); n += 1 }
  const m = markId(store.addMemo({ title: '旧想法 · 已归档', markdown: '这是一条演示回收站用的旧笔记。', tags: ['归档'] }), 'memo', 'trash-memo')
  if (m) { store.deleteMemo(m.id); n += 1 }
  const it = markId(store.addItem({ name: '旧充电线', count: 1, tags: ['数码'] }), 'item', 'trash-item')
  if (it) { store.deleteItem(it.id); n += 1 }
  const c = markId(store.addCollection({ title: '旧电影 · 待重看', content: '演示回收站用条目', tags: ['电影', '想看'], status: '想看' }), 'collection', 'trash-col')
  if (c) { store.deleteCollection(c.id); n += 1 }
  const p = markId(store.addPhoto({ name: '旧照片 · 已整理', dataUrl: svgArt('#ECE9E4', '#C9C2B8', '#A97C72', 2), width: 640, height: 420, tags: ['日常'] }), 'photo', 'trash-photo')
  if (p) { store.deletePhoto(p.id); n += 1 }
  const l = markId(store.addLocation({ name: '旧足迹 · 待补', lat: 22.5431, lng: 114.0579, city: '深圳', province: '广东', country: '中国', date: dayOffset(-220), tags: ['旅行'] }), 'entry', 'trash-loc')
  if (l) { store.deleteLocation(l.id); n += 1 }
  return n
}

/** 填充演示数据：只补当前为空的模块，不会覆盖已有真实数据 */
export async function seedDemoData(store, opts) {
  if (!store || !store.data) return 0
  const silent = !!(opts && opts.silent)
  seq = 0
  let added = 0
  added += seedTasks(store)
  added += seedMemos(store)
  added += seedItems(store)
  added += seedCollections(store)
  added += seedLocations(store)
  added += seedLedger(store)
  added += seedPhotos(store)
  added += seedBlog(store)
  added += seedTrash(store)
  // 重新编号可能重复（每类独立计数），统一修正为唯一 id
  const seen = new Set()
  const fix = (arr) => {
    if (!Array.isArray(arr)) return
    arr.forEach((x) => {
      if (!isDemoId(x && x.id)) return
      let id = x.id
      let k = 1
      while (seen.has(id)) { k += 1; id = x.id + '-' + k }
      seen.add(id)
      if (id !== x.id) x.id = id
    })
  }
  const d = store.data
  ;['tasks', 'memos', 'items', 'collections', 'locations', 'photos'].forEach((k) => fix(d[k]))
  if (d.ledger) fix(d.ledger.records)
  if (d.blog) { fix(d.blog.posts); fix(d.blog.links) }
  if (added) {
    try { store.persist() } catch (e) { /* 忽略 */ }
    try { if (store.flushSave) await store.flushSave() } catch (e) { /* 忽略 */ }
    if (!silent) store.showToast('已填充演示数据（' + added + ' 条）')
  }
  return added
}

/** 首次启动自动填充：仅 localhost，一次性标记；之后清空不再自动重填 */
export async function autoSeedLocalDemo(store) {
  if (!isLocalHost() || !store || !store.data) return 0
  try { if (localStorage.getItem(MARK)) return 0 } catch (e) { return 0 }
  try { localStorage.setItem(MARK, '1') } catch (e) { /* 忽略 */ }
  return seedDemoData(store, { silent: true })
}

/** 清除所有 demo- 前缀的演示记录（含回收站里的演示条目） */
export async function clearDemoData(store) {
  if (!store || !store.data) return 0
  const d = store.data
  let removed = 0
  const strip = (arr) => {
    if (!Array.isArray(arr)) return arr
    const kept = arr.filter((x) => !has(x))
    removed += arr.length - kept.length
    return kept
  }
  ;['tasks', 'memos', 'items', 'collections', 'locations', 'photos'].forEach((k) => { d[k] = strip(d[k]) })
  if (d.ledger) d.ledger.records = strip(d.ledger.records)
  if (d.blog) { d.blog.posts = strip(d.blog.posts); d.blog.links = strip(d.blog.links) }
  if (removed) {
    try { store.persist() } catch (e) { /* 忽略 */ }
    try { if (store.flushSave) await store.flushSave() } catch (e) { /* 忽略 */ }
  }
  return removed
}
