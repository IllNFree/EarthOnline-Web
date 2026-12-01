// v3.1.0 第⑧项：导出 .md 逃生门 —— Obsidian 兼容格式，零依赖。
// 产物结构：notes/*.md + collections.md + tasks.md + ledger.md + assets/（图片 dataUrl）
// 浏览器支持 File System Access API 时直接写入授权文件夹，否则退为 zip store 下载。

function safeName(s) { return String(s || '未命名').replace(/[\\/:*?"<>|\r\n]/g, '_').trim().slice(0, 60) || '未命名' }
function slugify(s) { return String(s || 'img').replace(/[^\w\u4e00-\u9fa5-]+/g, '-').replace(/^-+|-+$/g, '') || 'img' }

function esc(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ') }
function yamlStr(s) {
  const v = String(s == null ? '' : s)
  return /[:\n#\[\]{}]/.test(v) ? JSON.stringify(v) : v
}
function frontmatter(title, tags, date) {
  const tagLine = (tags || []).length ? `tags: [${(tags || []).map(yamlStr).join(', ')}]` : 'tags: []'
  return `---\ntitle: ${yamlStr(title || '未命名')}\n${tagLine}\ndate: ${date || ''}\n---\n\n`
}

/** 从 data 构建 { path: text } 映射（text 为字符串或 Uint8Array） */
export function buildMarkdownFiles(data) {
  const files = {}
  const assets = []
  const putAsset = (dataUrl, hint) => {
    if (!/^data:image\/[^;]+;base64,/i.test(dataUrl || '')) return null
    const mime = dataUrl.match(/^data:image\/([^;]+);/i)[1]
    const ext = mime === 'jpeg' ? 'jpg' : mime.replace('svg+xml', 'svg')
    const bin = atob(dataUrl.split(',')[1] || '')
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const name = 'assets/' + slugify(hint || 'img').slice(0, 40) + '-' + assets.length + '.' + ext
    assets.push(name)
    files[name] = bytes
    return name
  }

  // 笔记：一笔记一文件，frontmatter 只出 title/tags/date
  ;(data.memos || []).filter((m) => !m.deletedAt).forEach((m, i) => {
    const name = safeName(m.title || '笔记-' + i)
    let body = String(m.markdown || '').trim()
    if (m.cover && /^data:image\//i.test(m.cover)) {
      const p = putAsset(m.cover, name)
      if (p) body = `![[${p}]]\n\n` + body
    }
    files['notes/' + name + '.md'] = frontmatter(m.title, m.tags, m.date || (m.createdAt || '').slice(0, 10)) + body + '\n'
  })

  const table = (headers, rows) => {
    const out = '| ' + headers.join(' | ') + ' |\n' + '| ' + headers.map(() => '---').join(' | ') + ' |\n'
    return out + rows.map((r) => '| ' + r.map(esc).join(' | ') + ' |').join('\n') + '\n'
  }

  files['collections.md'] = frontmatter('我的收藏', [], '') +
    table(['标题', '标签', '链接', '备注'], (data.collections || []).filter((x) => !x.deletedAt)
      .map((x) => [x.title, (x.tags || []).join(' '), x.linkUrl || x.url || '', x.content || '']))

  files['tasks.md'] = frontmatter('我的任务', [], '') +
    table(['标题', '类型', '状态', '标签', '截止', '备注'], (data.tasks || []).filter((x) => !x.deletedAt)
      .map((x) => [x.title, x.taskKind === 'todo' ? '待办' : '任务', x.status, (x.tags || []).join(' '), (x.dueDate || '') + (x.dueTime ? ' ' + x.dueTime : ''), x.note || '']))

  const recs = ((data.ledger && data.ledger.records) || []).filter((x) => !x.deletedAt)
  files['ledger.md'] = frontmatter('我的账本', [], '') +
    table(['日期', '类型', '金额', '标签', '备注'], recs.map((x) => [x.date, x.type === 'income' ? '收入' : '支出', String(x.amount), (x.tags || []).join(' ') || x.category, x.note || '']))

  return files
}

/** 手写 store 模式 ZIP（无压缩），仅用于导出，不解析。 */
export function filesToZip(files) {
  const enc = new TextEncoder()
  const chunks = []
  const central = []
  let offset = 0
  const dosTime = 0, dosDate = 0x21 // 1980-01-01，稳定输出
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? enc.encode(content) : content
    const nameBytes = enc.encode(name)
    const crc = crc32(data)
    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true)
    lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true)
    local.set(nameBytes, 30)
    chunks.push(local, data)

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true)
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)
    central.push(cd)
    offset += local.length + data.length
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true)
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true)
  const all = [...chunks, ...central, end]
  const total = all.reduce((n, c) => n + c.length, 0)
  const out = new Uint8Array(total)
  let p = 0
  all.forEach((c) => { out.set(c, p); p += c.length })
  return new Blob([out], { type: 'application/zip' })
}

let CRC_TABLE = null
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let c = i
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
      CRC_TABLE[i] = c >>> 0
    }
  }
  let c = 0xFFFFFFFF
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

/** 导出到用户授权文件夹；不支持时退为 zip 下载。返回 'dir' | 'zip' | 'cancel' */
export async function exportMarkdown(data) {
  const files = buildMarkdownFiles(data)
  if (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function') {
    try {
      const root = await window.showDirectoryPicker({ mode: 'readwrite' })
      for (const [path, content] of Object.entries(files)) {
        const parts = path.split('/')
        let dir = root
        for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i], { create: true })
        const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true })
        const w = await fh.createWritable()
        await w.write(content)
        await w.close()
      }
      return 'dir'
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel'
      // 权限/兼容问题 → 退为 zip
    }
  }
  const blob = filesToZip(files)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = '地球Online-Markdown导出-' + new Date().toISOString().slice(0, 10) + '.zip'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'zip'
}
