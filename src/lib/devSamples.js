// ===== 开发期示例数据（v3.1.3）=====
// 只在 npm run dev 生效：import.meta.env.DEV 为 false 时，所有数组/URL 都会被摇树剔除，
// 正式构建产物仅显示空状态引导，不会携带任何示例内容。
const DEV = import.meta.env.DEV

const ART = (prompt) =>
  'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=' +
  encodeURIComponent(prompt) + '&image_size=portrait_4_3'

// 无文字的抽象封面插画（书名由 HTML 叠字，避免生成乱码字）
const COVERS = [
  ART('minimal abstract book cover art, warm cream background with sage green and amber geometric shapes, soft paper texture, editorial poster, no text'),
  ART('dreamy abstract seascape illustration, muted navy blue and cream palette, soft grain, minimal poster art, no text'),
  ART('abstract desert landscape, terracotta and sand tones, minimal flat illustration, editorial book cover, no text'),
  ART('abstract botanical still life, dusty pink and forest green, soft watercolor texture, minimal, no text'),
  ART('abstract night sky with stars, deep indigo and warm gold, minimal illustration, book cover art, no text'),
  ART('minimal geometric architectural illustration, warm beige and grey, soft shadows, editorial poster, no text')
]

const BOOKS = [
  { t: '人类简史', a: '尤瓦尔·赫拉利', tags: ['图书', '在读', '进度:63', '格式:EPUB'] },
  { t: '百年孤独', a: '加西亚·马尔克斯', tags: ['图书', '已读', '进度:100', '格式:EPUB'] },
  { t: '三体', a: '刘慈欣', tags: ['图书', '在读', '进度:38', '格式:EPUB'] },
  { t: '置身事内', a: '兰小欢', tags: ['图书', '在读', '进度:72', '格式:PDF'] },
  { t: '被讨厌的勇气', a: '岸见一郎', tags: ['图书', '已读', '进度:100', '格式:EPUB'] },
  { t: '克拉拉与太阳', a: '石黑一雄', tags: ['图书', '想读', '进度:0', '格式:EPUB'] },
  { t: '数据密集型应用系统设计', a: 'Martin Kleppmann', tags: ['图书', '在读', '进度:21', '格式:PDF'] },
  { t: '月亮与六便士', a: '毛姆', tags: ['图书', '已读', '进度:100', '格式:EPUB'] },
  { t: '瓦尔登湖', a: '梭罗', tags: ['图书', '想读', '进度:0', '格式:EPUB'] },
  { t: '球状闪电', a: '刘慈欣', tags: ['图书', '在读', '进度:55', '格式:EPUB'] },
  { t: '枪炮、病菌与钢铁', a: '贾雷德·戴蒙德', tags: ['图书', '想读', '进度:0', '格式:PDF'] },
  { t: '小王子', a: '圣埃克苏佩里', tags: ['图书', '已读', '进度:100', '格式:EPUB'] }
]

const MEDIA = [
  { t: '漫长的季节', a: '辛爽 / 2023', tags: ['电视剧', '在看', '进度:60', '评分:9.4'] },
  { t: '繁花', a: '王家卫 / 2023', tags: ['电视剧', '在看', '进度:25', '评分:8.7'] },
  { t: '奥本海默', a: '诺兰 / 2023', tags: ['电影', '看过', '进度:100', '评分:8.8'] },
  { t: '沙丘2', a: '维伦纽瓦 / 2024', tags: ['电影', '看过', '进度:100', '评分:8.5'] },
  { t: '你想活出怎样的人生', a: '宫崎骏 / 2023', tags: ['电影', '想看', '进度:0', '评分:8.0'] },
  { t: '葬送的芙莉莲', a: 'Madhouse / 2023', tags: ['动漫', '在看', '进度:45', '评分:9.2'] },
  { t: '进击的巨人 最终季', a: 'MAPPA / 2023', tags: ['动漫', '看过', '进度:100', '评分:9.5'] },
  { t: '黑神话：悟空', a: '游戏科学 / 2024', tags: ['游戏', '在玩', '进度:35', '评分:9.0'] },
  { t: '艾尔登法环', a: 'FromSoftware / 2022', tags: ['游戏', '玩过', '进度:100', '评分:9.3'] },
  { t: '空洞骑士：丝之歌', a: 'Team Cherry / 2025', tags: ['游戏', '想玩', '进度:0', '评分:9.1'] }
]

let n = 0
const rec = (x, i, day) => ({
  id: 'dev-' + (++n),
  title: x.t,
  content: x.a,
  category: '',
  cover: COVERS[i % COVERS.length],
  url: '',
  fileMeta: null,
  tags: x.tags,
  createdAt: '2026-11-' + String(day).padStart(2, '0') + 'T10:00:00.000Z',
  deletedAt: null
})

export function devBooks() {
  if (!DEV) return []
  n = 0
  return BOOKS.map((x, i) => rec(x, i, 24 - i))
}

export function devMedia() {
  if (!DEV) return []
  const books = BOOKS.map((x, i) => rec(x, i, 24 - i))
  return [...books, ...MEDIA.map((x, i) => rec(x, i + 2, 20 - i))]
}

// Steam 示例：真实 appid，封面走官方 CDN（library_600x900），仅开发期展示
const STEAM = [
  { appid: 730, name: 'Counter-Strike 2', playtimeHours: 512.3, recentHours: 12.4 },
  { appid: 570, name: 'Dota 2', playtimeHours: 980.1, recentHours: 3.2 },
  { appid: 1245620, name: 'ELDEN RING', playtimeHours: 132.6, recentHours: 0 },
  { appid: 1091500, name: 'Cyberpunk 2077', playtimeHours: 96.4, recentHours: 0 },
  { appid: 292030, name: 'The Witcher 3: Wild Hunt', playtimeHours: 210.5, recentHours: 0 },
  { appid: 1174180, name: 'Red Dead Redemption 2', playtimeHours: 88.2, recentHours: 0 },
  { appid: 413150, name: 'Stardew Valley', playtimeHours: 168.9, recentHours: 6.1 },
  { appid: 1086940, name: "Baldur's Gate 3", playtimeHours: 74.3, recentHours: 2.4 },
  { appid: 1145360, name: 'Hades', playtimeHours: 52.7, recentHours: 0 },
  { appid: 367520, name: 'Hollow Knight', playtimeHours: 41.2, recentHours: 0 },
  { appid: 2358720, name: 'Black Myth: Wukong', playtimeHours: 36.8, recentHours: 1.2 },
  { appid: 814380, name: 'Sekiro: Shadows Die Twice', playtimeHours: 63.4, recentHours: 0 }
]
const NOW = Math.floor(Date.now() / 1000)

export function devSteamGames() {
  if (!DEV) return []
  return STEAM.map((g, i) => ({
    ...g,
    lastPlayedTime: g.recentHours > 0 ? NOW - i * 3600 : 0,
    logoUrl: '',
    coverUrl: '',
    portraitUrl: ''
  }))
}

export const devSteamProfile = {
  steamId: '76561198000000000',
  personaName: '示例玩家',
  avatarFull: '',
  profileUrl: 'https://steamcommunity.com/id/eo-demo',
  bio: '',
  accountAgeYears: 9,
  level: 47
}
