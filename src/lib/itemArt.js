// v3.1.1：背包本地自动配图 —— 名称/标签/分类关键词 → 主题渐变 + 内联 SVG 插画
// 纯本地资源，不联网、不依赖第三方图片，无版权与接口费用；用户手动封面始终优先。

const S = (body) => `<svg viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`

export const ITEM_ART_THEMES = [
  {
    key: 'computer', label: '电脑数码',
    kw: ['电脑', '笔记本', 'mac', 'macbook', 'thinkpad', '显示器', '屏幕', '键盘', '鼠标', '主机', '显卡', '硬盘', 'u盘', '移动硬盘', '路由', '路由器', '网络', '机箱', 'ipad', '平板', 'laptop', 'pc', 'computer', 'monitor'],
    gradient: 'linear-gradient(135deg, #4C6B94 0%, #7E9EC4 55%, #B5CBE4 100%)',
    svg: S(`<rect x="20" y="22" width="56" height="38" rx="6" fill="rgba(255,255,255,.16)"/><path d="M28 68h40l6 8H22l6-8Z" fill="rgba(255,255,255,.22)"/><path d="M30 32h24M30 41h16"/><circle cx="65" cy="42" r="4" fill="rgba(255,255,255,.35)" stroke="none"/>`)
  },
  {
    key: 'phone', label: '手机影音',
    kw: ['手机', 'iphone', '华为', '小米', 'vivo', 'oppo', '耳机', 'headphone', 'airpods', '音箱', '音响', '相机', '镜头', '相机', 'camera', '麦克风', '手表', 'switch', '游戏机', '手柄', '充电宝', '数据线', '充电器', '电子', '数码'],
    gradient: 'linear-gradient(135deg, #365C86 0%, #5F8BB8 58%, #A9C6E2 100%)',
    svg: S(`<rect x="31" y="17" width="34" height="62" rx="8" fill="rgba(255,255,255,.16)"/><path d="M41 25h14"/><circle cx="48" cy="67" r="3.5" fill="rgba(255,255,255,.4)" stroke="none"/><path d="M40 40h16M40 49h10"/>`)
  },
  {
    key: 'book', label: '图书文具',
    kw: ['书', '图书', '绘本', '杂志', '漫画', '教材', '词典', '笔记', '手账', '本子', '日记', 'kindle', '电子书', 'book', '笔', '钢笔', '铅笔', '圆珠笔', '橡皮', '尺子', '文具', '胶带', '便利贴', '画本', '颜料', '画笔'],
    gradient: 'linear-gradient(135deg, #6D7FA8 0%, #9AA9CC 55%, #CCC9DE 100%)',
    svg: S(`<path d="M18 26c10-4 20-4 30 2v44c-10-6-20-6-30-2V26Z" fill="rgba(255,255,255,.16)"/><path d="M78 26c-10-4-20-4-30 2v44c10-6 20-6 30-2V26Z" fill="rgba(255,255,255,.24)"/><path d="M27 38c5-1 10-1 14 1M27 48c5-1 10-1 14 1M55 39c5-2 10-2 14-1M55 49c5-2 10-2 14-1"/>`)
  },
  {
    key: 'clothing', label: '衣物穿搭',
    kw: ['衣', '衣服', '外套', '夹克', '羽绒服', '毛衣', '卫衣', 't恤', '衬衫', '裤子', '牛仔裤', '裙子', '连衣裙', '鞋', '运动鞋', '靴子', '帽', '围巾', '手套', '袜子', '包', '背包', '钱包', '包包', '服装', '穿搭', '配饰'],
    gradient: 'linear-gradient(135deg, #7186A8 0%, #9CAEC9 58%, #D2D9E6 100%)',
    svg: S(`<path d="M36 24 24 32l-8 16 12 6 6-10v32h28V44l6 10 12-6-8-16-12-8c-3 5-7 7-12 7s-9-2-12-7Z" fill="rgba(255,255,255,.18)"/>`)
  },
  {
    key: 'food', label: '美食零食',
    kw: ['零食', '饼干', '巧克力', '糖', '蛋糕', '面包', '泡面', '方便面', '坚果', '水果', '苹果', '零食', '食品', '调料', '酱', '米', '面', '蜂蜜', '麦片', 'food', 'snack', '吃'],
    gradient: 'linear-gradient(135deg, #A7836A 0%, #C9A88C 55%, #E8D6C2 100%)',
    svg: S(`<path d="M26 42h44a4 4 0 0 1 4 4v18a10 10 0 0 1-10 10H32a10 10 0 0 1-10-10V46a4 4 0 0 1 4-4Z" fill="rgba(255,255,255,.18)"/><path d="M30 42c0-12 8-22 18-22s18 10 18 22"/><path d="M40 24c2-5 6-8 8-8s6 3 8 8" />`)
  },
  {
    key: 'drink', label: '饮品咖啡',
    kw: ['咖啡', '茶', '奶茶', '饮料', '可乐', '矿泉水', '水杯', '杯子', '保温杯', '酒', 'coffee', 'tea', 'drink', '杯', '酒瓶'],
    gradient: 'linear-gradient(135deg, #8A7564 0%, #B39A84 55%, #DBC9B6 100%)',
    svg: S(`<path d="M30 30h36l-4 48H34l-4-48Z" fill="rgba(255,255,255,.18)"/><path d="M34 44h28"/><path d="M58 36c10 0 14 4 14 10s-6 9-12 8" /><path d="M42 18c-2 4 2 6 0 10M52 18c-2 4 2 6 0 10"/>`)
  },
  {
    key: 'home', label: '家居日用',
    kw: ['家居', '床', '枕头', '被子', '沙发', '桌', '椅', '灯', '台灯', '收纳', '箱子', '柜', '镜子', '毛巾', '牙刷', '洗发', '沐浴', '纸巾', '雨伞', '伞', '清洁', '拖把', '垃圾桶', '日用', 'home', '家具'],
    gradient: 'linear-gradient(135deg, #6E8394 0%, #9BB0BE 55%, #CDD9DF 100%)',
    svg: S(`<path d="M20 48 48 22l28 26v26H20V48Z" fill="rgba(255,255,255,.16)"/><path d="M38 74V56h20v18"/><path d="M48 22V14h8v14"/>`)
  },
  {
    key: 'sport', label: '运动户外',
    kw: ['运动', '球', '篮球', '足球', '羽毛球', '乒乓', '瑜伽', '健身', '哑铃', '跑步', '跳绳', '泳', '自行车', '骑行', '滑板', '露营', '帐篷', '登山', '户外', 'sport', 'gym'],
    gradient: 'linear-gradient(135deg, #4F7C86 0%, #7FA8AD 55%, #BFD6D6 100%)',
    svg: S(`<circle cx="48" cy="48" r="26" fill="rgba(255,255,255,.15)"/><path d="M22 48h52M48 22v52M30 31c8 8 8 26 0 34M66 31c-8 8-8 26 0 34"/>`)
  },
  {
    key: 'travel', label: '旅行纪念',
    kw: ['旅行', '旅游', '纪念', '门票', '明信片', '徽章', '钥匙扣', '纪念品', '挂件', '行李', '行李箱', '护照', '地图', 'travel', 'souvenir', '礼物', '伴手礼'],
    gradient: 'linear-gradient(135deg, #557C9E 0%, #86A8C5 55%, #C4D6E6 100%)',
    svg: S(`<rect x="22" y="30" width="52" height="42" rx="7" fill="rgba(255,255,255,.16)"/><path d="M36 30v-8a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v8"/><path d="M22 48h52"/><path d="M40 48v6M56 48v6"/>`)
  },
  {
    key: 'gift', label: '礼物收藏',
    kw: ['礼物', '礼盒', '礼品', '收藏', '手办', '模型', '摆件', '玩偶', '公仔', '盲盒', '周边', '藏品', '邮票', '卡片', '卡牌', 'gift', 'toy'],
    gradient: 'linear-gradient(135deg, #8A6E8C 0%, #B598B4 55%, #E0CDD7 100%)',
    svg: S(`<rect x="20" y="38" width="56" height="36" rx="5" fill="rgba(255,255,255,.16)"/><rect x="16" y="28" width="64" height="14" rx="4" fill="rgba(255,255,255,.24)"/><path d="M48 28v46M48 28c-4-10-18-12-18-2 0 6 10 4 18 2ZM48 28c4-10 18-12 18-2 0 6-10 4-18 2Z"/>`)
  },
  {
    key: 'beauty', label: '美妆护理',
    kw: ['化妆', '口红', '粉底', '眼影', '面膜', '护肤', '香水', '洗面奶', '乳液', '面霜', '防晒', '指甲油', '美妆', 'beauty', '梳', '发夹', '饰品'],
    gradient: 'linear-gradient(135deg, #98788D 0%, #C2A2B3 55%, #E8D3DA 100%)',
    svg: S(`<path d="M42 16h12v24H42z" fill="rgba(255,255,255,.22)"/><path d="M38 40h20l4 34H34l4-34Z" fill="rgba(255,255,255,.16)"/><path d="M42 50h12"/>`)
  },
  {
    key: 'health', label: '健康医药',
    kw: ['药', '药品', '维生素', '口罩', '创可贴', '体温计', '血压', '保健品', '医疗', 'health', 'medicine', '护理'],
    gradient: 'linear-gradient(135deg, #5B8493 0%, #8CB0B8 55%, #C7DBDD 100%)',
    svg: S(`<rect x="24" y="24" width="48" height="48" rx="12" fill="rgba(255,255,255,.16)"/><path d="M48 36v24M36 48h24"/>`)
  },
  {
    key: 'tool', label: '工具器材',
    kw: ['工具', '螺丝刀', '扳手', '锤', '钳', '电钻', '胶枪', '卷尺', '电池', '灯泡', '配件', '器材', '零件', 'tool'],
    gradient: 'linear-gradient(135deg, #6C7685 0%, #97A1AE 55%, #C9CFD6 100%)',
    svg: S(`<path d="M60 20a14 14 0 0 0-16 18L22 60a6 6 0 1 0 8 8l22-22a14 14 0 0 0 18-16l-9 9-8-8 9-9Z" fill="rgba(255,255,255,.16)"/>`)
  },
  {
    key: 'music', label: '乐器音乐',
    kw: ['乐器', '吉他', '钢琴', '尤克里里', '口琴', '琴', '唱片', 'cd', '黑胶', '耳机', 'music', '乐器'],
    gradient: 'linear-gradient(135deg, #5E7296 0%, #8CA0C1 55%, #C9D3E4 100%)',
    svg: S(`<path d="M58 18v40a12 12 0 1 1-8-11V30l24-6v28a12 12 0 1 1-8-11V22l-8 2Z" fill="rgba(255,255,255,.16)"/>`)
  },
  {
    key: 'plant', label: '植物萌宠',
    kw: ['植物', '花', '盆栽', '多肉', '绿植', '种子', '宠物', '猫', '狗', '猫粮', '狗粮', '鱼', '鸟', 'plant', 'pet', '玩具'],
    gradient: 'linear-gradient(135deg, #5E8474 0%, #8EAE99 55%, #C7DBCB 100%)',
    svg: S(`<path d="M48 78V42" /><path d="M48 46c-14 0-22-8-22-20 12 0 22 6 22 20ZM48 58c12 0 20-7 20-18-11 0-20 5-20 18Z" fill="rgba(255,255,255,.2)"/><path d="M32 78h32l-4 8H36l-4-8Z" fill="rgba(255,255,255,.16)"/>`)
  },
  {
    key: 'collection', label: '综合收藏',
    kw: ['收藏', '资料', '文件', '档案', '票据', '证件', '会员卡', '链接', '文章', '视频', '音频', '文档', 'collection', 'file'],
    gradient: 'linear-gradient(135deg, #6B7395 0%, #969DBB 55%, #CDD0E3 100%)',
    svg: S(`<path d="M22 30a5 5 0 0 1 5-5h16l7 9h19a5 5 0 0 1 5 5v28a5 5 0 0 1-5 5H27a5 5 0 0 1-5-5V30Z" fill="rgba(255,255,255,.16)"/><path d="M22 44h52"/>`)
  }
]

const FALLBACK = {
  key: 'box', label: '随身物品',
  gradient: 'linear-gradient(135deg, #6D7F97 0%, #9BB0C6 55%, #D2DEE9 100%)',
  svg: S(`<path d="M48 18 80 34 48 50 16 34 48 18Z" fill="rgba(255,255,255,.2)"/><path d="M16 34v28l32 16V50L16 34ZM80 34v28L48 78V50l32-16Z" fill="rgba(255,255,255,.12)"/>`)
}

function hashText(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return Math.abs(h)
}

/** 解析物品/收藏的本地自动配图 */
export function resolveItemArt(name = '', tags = [], category = '', url = '') {
  const rawName = String(name || '').trim()
  const text = `${rawName} ${Array.isArray(tags) ? tags.join(' ') : (tags || '')} ${category || ''} ${url || ''}`.toLowerCase()
  let hit = null
  for (const t of ITEM_ART_THEMES) {
    if (t.kw.some((k) => text.includes(k.toLowerCase()))) { hit = t; break }
  }
  if (!hit) {
    // 无关键词命中时使用通用「随身物品」礼盒插画，避免把未知物品误配成不相关主题
    hit = FALLBACK
  }
  return {
    key: hit.key,
    label: hit.label,
    gradient: hit.gradient,
    svg: hit.svg,
    defaulted: !rawName,
    initial: (rawName || '物').slice(0, 1)
  }
}

export const FALLBACK_ART = FALLBACK

// v3.1.2：参考图风格的彩色圆角资产卡片底色（按主题/分类映射，同类同色；退役统一灰）
const CARD_GRADIENTS = {
  computer: 'linear-gradient(135deg, #D29145 0%, #B7752B 100%)',
  phone: 'linear-gradient(135deg, #37A47F 0%, #238568 100%)',
  book: 'linear-gradient(135deg, #6C88CB 0%, #4E67A6 100%)',
  clothing: 'linear-gradient(135deg, #8D7FD1 0%, #6B60B3 100%)',
  food: 'linear-gradient(135deg, #D58B6A 0%, #BB674A 100%)',
  drink: 'linear-gradient(135deg, #B38B67 0%, #916B49 100%)',
  home: 'linear-gradient(135deg, #6FA2B8 0%, #4E879E 100%)',
  sport: 'linear-gradient(135deg, #43A3A1 0%, #2D8585 100%)',
  travel: 'linear-gradient(135deg, #519BCB 0%, #347BAF 100%)',
  gift: 'linear-gradient(135deg, #B37AB9 0%, #925B9C 100%)',
  beauty: 'linear-gradient(135deg, #D17C9E 0%, #B15C82 100%)',
  health: 'linear-gradient(135deg, #56A795 0%, #3A8879 100%)',
  tool: 'linear-gradient(135deg, #7C8B9D 0%, #5E6E81 100%)',
  music: 'linear-gradient(135deg, #6C7FCB 0%, #4E5FA6 100%)',
  plant: 'linear-gradient(135deg, #5AA87C 0%, #3F8760 100%)',
  collection: 'linear-gradient(135deg, #7387B9 0%, #55689E 100%)',
  box: 'linear-gradient(135deg, #7D92AA 0%, #60738A 100%)'
}
export function resolveItemCardStyle(name = '', tags = [], category = '', url = '', retired = false) {
  const art = resolveItemArt(name, tags, category, url)
  return {
    art,
    gradient: retired
      ? 'linear-gradient(135deg, #9E9E9E 0%, #7D7D7D 100%)'
      : (CARD_GRADIENTS[art.key] || CARD_GRADIENTS.box)
  }
}
