// ===== 在线媒体检索（v3.1.3）=====
// 全部使用免 Key 公共接口，打开即用；统一返回 { list, error?, fallbackUrl? }：
//   list = [{ key, title, sub, cover, url, kind, tags, content }]
// 图书 Open Library / 电视剧 TVMaze / 动漫 Jikan / 电影 iTunes Search / 游戏 CheapShark(+Steam 链接)。
// 任一接口失败只影响当前类型，不抛到页面；页面据 error 显示中文提示。

import { cachedQuery } from './onlineCache.js'

export const ONLINE_KINDS = [
  { key: 'books', label: '图书', status: '想读' },
  { key: 'shows', label: '电视剧', status: '想看' },
  { key: 'movies', label: '电影', status: '想看' },
  { key: 'anime', label: '动漫', status: '想看' },
  { key: 'games', label: '游戏', status: '想玩' }
]

function timeoutErr() {
  const e = new Error('请求超时')
  e.name = 'AbortError'
  return e
}

async function getJSON(url, ms = 9000, extraHeaders) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: Object.assign({ Accept: 'application/json' }, extraHeaders || {})
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.json()
  } catch (e) {
    if (e && e.name === 'AbortError') throw timeoutErr()
    throw e
  } finally {
    clearTimeout(timer)
  }
}

const yearOf = (s) => String(s || '').slice(0, 4)

// 图书：优先 iTunes 电子书（国内可直连），Open Library 作后备（海外网络更全）
export async function searchBooks(q) {
  try {
    const data = await getJSON('https://itunes.apple.com/search?entity=ebook&limit=15&country=US&term=' + encodeURIComponent(q))
    const list = (data.results || []).filter((r) => r && r.trackName).map((r) => {
      const year = yearOf(r.releaseDate)
      return {
        key: 'bk:' + r.trackId,
        title: r.trackName,
        kind: '图书',
        sub: [r.artistName, year].filter(Boolean).join(' · ') || '作者未知',
        cover: String(r.artworkUrl100 || '').replace('100x100bb', '600x900bb'),
        url: r.trackViewUrl || '',
        tags: ['图书', '想读'],
        content: [r.artistName, year, r.primaryGenreName].filter(Boolean).join(' · ')
      }
    })
    if (list.length) return list
  } catch (e) { /* 走 Open Library 后备 */ }
  const url = 'https://openlibrary.org/search.json?limit=15&fields=key,title,author_name,first_publish_year,cover_i,subject&q=' + encodeURIComponent(q)
  const data = await getJSON(url, 8000)
  return (data.docs || []).filter((d) => d && d.title).map((d) => {
    const authors = (d.author_name || []).slice(0, 2).join('、')
    return {
      key: 'ol:' + d.key,
      title: d.title,
      kind: '图书',
      sub: [authors, d.first_publish_year].filter(Boolean).join(' · ') || '作者未知',
      cover: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg' : '',
      url: 'https://openlibrary.org' + (d.key || ''),
      tags: ['图书', '想读'],
      content: [authors, d.first_publish_year].filter(Boolean).join(' · ')
    }
  })
}

export async function searchShows(q) {
  const data = await getJSON('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q))
  return (data || []).map((x) => x && x.show).filter(Boolean).map((s) => {
    const year = yearOf(s.premiered)
    const genres = (s.genres || []).slice(0, 3).join(' / ')
    return {
      key: 'tv:' + s.id,
      title: s.name,
      kind: '电视剧',
      sub: [year, genres].filter(Boolean).join(' · ') || '电视剧',
      cover: (s.image && (s.image.medium || s.image.original)) || '',
      url: s.url || '',
      tags: ['电视剧', '想看'],
      content: [year, genres].filter(Boolean).join(' · ')
    }
  })
}

// 动漫：优先 Kitsu（国内可直连），Jikan 作后备
export async function searchAnime(q) {
  try {
    const data = await getJSON('https://kitsu.io/api/edge/anime?page%5Blimit%5D=15&filter%5Btext%5D=' + encodeURIComponent(q), 10000, { Accept: 'application/vnd.api+json' })
    const list = (data.data || []).map((a) => {
      const at = a.attributes || {}
      const title = at.canonicalTitle || (at.titles && (at.titles.en || at.titles.en_jp || at.titles.ja_jp)) || '未命名动漫'
      const year = yearOf(at.startDate)
      const cover = (at.posterImage && (at.posterImage.medium || at.posterImage.small || at.posterImage.original)) || ''
      return {
        key: 'kitsu:' + a.id,
        title,
        kind: '动漫',
        sub: [year, at.subtype].filter(Boolean).join(' · ') || '动漫',
        cover,
        url: at.slug ? 'https://kitsu.io/anime/' + at.slug : '',
        tags: ['动漫', '想看'],
        content: [year, at.subtype, String(at.synopsis || '').slice(0, 80)].filter(Boolean).join(' · ')
      }
    })
    if (list.length) return list
  } catch (e) { /* 走 Jikan 后备 */ }
  const data = await getJSON('https://api.jikan.moe/v4/anime?limit=15&q=' + encodeURIComponent(q), 8000)
  return (data.data || []).map((a) => {
    const year = a.year || (a.aired && a.aired.prop && a.aired.prop.from && a.aired.prop.from.year) || ''
    const genres = (a.genres || []).slice(0, 3).map((g) => g.name).join(' / ')
    return {
      key: 'mal:' + a.mal_id,
      title: a.title || a.title_japanese || '未命名动漫',
      kind: '动漫',
      sub: [year, a.type, genres].filter(Boolean).join(' · '),
      cover: (a.images && a.images.jpg && (a.images.jpg.image_url || a.images.jpg.large_image_url)) || '',
      url: a.url || '',
      tags: ['动漫', '想看'],
      content: [year, a.type, genres].filter(Boolean).join(' · ')
    }
  })
}

export async function searchMovies(q) {
  const base = 'https://itunes.apple.com/search?entity=movie&limit=15&term=' + encodeURIComponent(q)
  let results = []
  try {
    const data = await getJSON(base + '&country=CN')
    results = data.results || []
  } catch (e) { /* 下一地区 */ }
  if (!results.length) {
    const data = await getJSON(base + '&country=US')
    results = data.results || []
  }
  return results.filter((r) => r && r.trackName).map((r) => {
    const year = yearOf(r.releaseDate)
    const desc = String(r.longDescription || r.shortDescription || '').slice(0, 90)
    return {
      key: 'it:' + r.trackId,
      title: r.trackName,
      kind: '电影',
      sub: [year, r.primaryGenreName].filter(Boolean).join(' · ') || '电影',
      cover: String(r.artworkUrl100 || '').replace('100x100bb', '600x900bb'),
      url: r.trackViewUrl || '',
      tags: ['电影', '想看'],
      content: [year, r.primaryGenreName, desc].filter(Boolean).join(' · ')
    }
  })
}

// 游戏：Steam 商店搜索（能通最佳）→ CheapShark → App Store 游戏（国内可直连）→ 链接兜底
export async function searchGames(q) {
  try {
    const data = await getJSON('https://store.steampowered.com/api/storesearch/?l=schinese&cc=CN&term=' + encodeURIComponent(q), 8000)
    const list = (data.items || []).filter((g) => g && g.name).map((g) => ({
      key: 'steam:' + g.id,
      title: g.name,
      kind: '游戏',
      sub: g.price ? (g.price.final ? '¥' + (g.price.final / 100) : 'Steam') : 'Steam',
      cover: 'https://media.st.dl.eccdnx.com/steam/apps/' + g.id + '/header.jpg',
      url: 'https://store.steampowered.com/app/' + g.id,
      tags: ['游戏', '想玩'],
      content: 'Steam AppID ' + g.id
    }))
    if (list.length) return list
  } catch (e) { /* 下一来源 */ }
  try {
    const data = await getJSON('https://www.cheapshark.com/api/1.0/games?limit=12&title=' + encodeURIComponent(q), 8000)
    const list = (data || []).map((g) => {
      const appId = g.steamAppID || ''
      return {
        key: 'cs:' + g.gameID,
        title: g.external || g.internalName || '未命名游戏',
        kind: '游戏',
        sub: appId ? 'Steam 商店' : (g.cheapest ? '最低 $' + g.cheapest : '游戏'),
        cover: appId ? 'https://media.st.dl.eccdnx.com/steam/apps/' + appId + '/header.jpg' : (g.thumb || ''),
        url: appId ? 'https://store.steampowered.com/app/' + appId : 'https://www.cheapshark.com/redirect?dealID=' + (g.cheapestDealID || ''),
        tags: ['游戏', '想玩'],
        content: appId ? 'Steam AppID ' + appId : ''
      }
    })
    if (list.length) return list
  } catch (e) { /* 下一来源 */ }
  const data = await getJSON('https://itunes.apple.com/search?entity=software&limit=15&country=CN&term=' + encodeURIComponent(q), 10000)
  return (data.results || []).filter((r) => r && r.trackName).map((r) => ({
    key: 'app:' + r.trackId,
    title: r.trackName,
    kind: '游戏',
    sub: 'App Store 游戏',
    cover: String(r.artworkUrl100 || '').replace('100x100bb', '512x512bb'),
    url: r.trackViewUrl || '',
    tags: ['游戏', '想玩'],
    content: [r.sellerName, r.primaryGenreName].filter(Boolean).join(' · ')
  }))
}

/** 统一检索入口：kind = books | shows | movies | anime | games */
export async function searchOnline(kind, q) {
  const query = String(q || '').trim()
  if (!query) return { list: [] }
  const fallbackUrl = kind === 'games'
    ? 'https://store.steampowered.com/search/?term=' + encodeURIComponent(query)
    : ''
  try {
    // 同一关键词 24h 内复用结果；在途请求去重，避免反复打第三方接口
    const list = await cachedQuery('v1:' + kind + ':' + query.toLowerCase(), () => {
      if (kind === 'books') return searchBooks(query)
      if (kind === 'shows') return searchShows(query)
      if (kind === 'movies') return searchMovies(query)
      if (kind === 'anime') return searchAnime(query)
      if (kind === 'games') return searchGames(query)
      return Promise.reject(new Error('未知的媒体类型'))
    })
    return { list }
  } catch (e) {
    const reason = (e && e.name === 'AbortError') ? '请求超时' : '网络或接口暂不可用'
    return { list: [], error: '搜索失败：' + reason, fallbackUrl }
  }
}
