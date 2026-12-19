// ===== 图片压缩 / 缩略图 / 体积工具（照片库、封面、足迹配图共用）=====
export const IMAGE_LIMITS = {
  COVER_MAX_MB: 8,      // 书封 / 媒体封面 / 相册
  PHOTO_MAX_MB: 20,     // 照片库单张原图
  LOCATION_PHOTO_MB: 8, // 足迹配图
  BACKPACK_MB: 6,
  CANVAS_AUDIO_MB: 6,
  CANVAS_IMAGE_MB: 20,
  SYNC_MB: 20
}

export function fileMB(size) { return Math.round((Number(size) || 0) / 1024 / 1024 * 10) / 10 }

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result || ''))
    r.onerror = () => reject(new Error('读取图片失败'))
    r.readAsDataURL(file)
  })
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}

function drawToDataUrl(source, w, h, maxW, mime, quality) {
  const scale = Math.min(1, maxW / Math.max(w, h))
  const cw = Math.max(1, Math.round(w * scale))
  const ch = Math.max(1, Math.round(h * scale))
  const c = document.createElement('canvas')
  c.width = cw; c.height = ch
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, cw, ch)
  ctx.drawImage(source, 0, 0, cw, ch)
  return c.toDataURL(mime || 'image/jpeg', quality || 0.82)
}

/**
 * 压缩图片：输出压缩大图（dataURL）+ 小缩略图 + 宽高。
 * 图片过小时不放大；浏览器不支持 canvas 时原样返回 dataURL。
 */
export async function compressImage(file, opts) {
  const o = Object.assign({ maxWidth: 1600, quality: 0.82, thumbWidth: 360, thumbQuality: 0.72 }, opts || {})
  if (!file || !/^image\//i.test(file.type || '')) throw new Error('请选择图片文件')
  const raw = await readAsDataUrl(file)
  // GIF / SVG 不重绘，避免丢动画或矢量化失真
  if (/gif|svg/i.test(file.type || '')) {
    return { dataUrl: raw, thumb: raw, width: 0, height: 0, size: raw.length }
  }
  try {
    const img = await loadImage(raw)
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const dataUrl = drawToDataUrl(img, w, h, o.maxWidth, 'image/jpeg', o.quality)
    const thumb = drawToDataUrl(img, w, h, o.thumbWidth, 'image/jpeg', o.thumbQuality)
    return { dataUrl, thumb, width: w, height: h, size: file.size, bytes: dataUrl.length }
  } catch (e) {
    return { dataUrl: raw, thumb: raw, width: 0, height: 0, size: file.size, bytes: raw.length }
  }
}

/** 仅生成封面（限制更小，用于书封/媒体封面/足迹配图） */
export async function compressCover(file) {
  const r = await compressImage(file, { maxWidth: 720, quality: 0.84, thumbWidth: 240 })
  return r.dataUrl
}

/** 由 dataURL 生成缩略图（裁剪另存/替换后同步 thumb，避免相册仍显示旧缩略图） */
export async function makeThumbFromDataUrl(dataUrl, maxWidth, quality) {
  if (!dataUrl) return ''
  try {
    const img = await loadImage(dataUrl)
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    if (!w || !h) return ''
    return drawToDataUrl(img, w, h, maxWidth || 360, 'image/jpeg', quality || 0.72)
  } catch (e) { return '' }
}

/** 估算 dataURL 体积（字节） */
export function dataUrlBytes(u) {
  const s = String(u || '')
  const i = s.indexOf(',')
  if (i < 0) return s.length
  const b64 = s.slice(i + 1)
  return Math.floor(b64.length * 0.75)
}

/** 是否远程 http(s) 地址 */
export function isRemoteImage(u) { return /^https?:\/\//i.test(String(u || '')) }
