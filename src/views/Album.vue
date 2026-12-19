<script setup>
// v3.2.0 照片库 / 照片墙：网格 / 瀑布流 / 拍立得 / 叠放，灯箱手势与键盘，收藏、相册分组、
// 回收站、查重、批量操作、拖拽/粘贴上传（自动压缩 + 缩略图）、拖拽排序、统计。
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app.js'
import { useDialogStore } from '../stores/dialog.js'
import Icon from '../components/Icon.vue'
import PageHeader from '../components/PageHeader.vue'
import GlassUploader from '../components/GlassUploader.vue'
import Modal from '../components/GlassBottomSheet.vue'
import EntitySearchDialog from '../components/EntitySearchDialog.vue'
import EntityRelationsPanel from '../components/EntityRelationsPanel.vue'
import EmptyState from '../components/EmptyState.vue'
import CategoryManager from '../components/CategoryManager.vue'
import PhotoWall from '../components/PhotoWall.vue'
import PhotoLightbox from '../components/PhotoLightbox.vue'
import ImageCropModal from '../components/ImageCropModal.vue'
import { useSortable, sortByOrder } from '../lib/sortable.js'
import { compressImage, fileMB, IMAGE_LIMITS, dataUrlBytes, makeThumbFromDataUrl } from '../lib/img.js'
import ws from '../space/spaceInstance.js'

const store = useAppStore()
const dialog = useDialogStore()
const route = useRoute()

const tagFilter = ref('')
const albumFilter = ref('')
const mode = ref('all') // all | fav | trash
const dupOnly = ref(false)
const batchMode = ref(false)
const selected = ref(new Set())
const kw = ref('')
const syncCanvas = ref(true)
const editPhoto = ref(null)
const editForm = ref({ name: '', tags: '', dataUrl: '', album: '', note: '', favorite: false })
const showEditPhoto = ref(false)
const relShow = ref(false)
const relType = ref('photo')
const relId = ref(null)
function openRel(type, id) { relType.value = type; relId.value = id; relShow.value = true }
const relatedForEdit = computed(() => (editPhoto.value && editPhoto.value.id ? store.relatedEntitiesFor('photo', editPhoto.value.id) : []))

const showAdd = ref(false)
const form = ref({ name: '', tags: '', dataUrl: '', album: '', note: '' })
const uploading = ref({ active: false, done: 0, total: 0 })
const uploadErr = ref('')

const LAYOUTS = [
  { key: 'grid', label: '网格', icon: 'grid' },
  { key: 'masonry', label: '瀑布流', icon: 'columns' },
  { key: 'polaroid', label: '拍立得', icon: 'image' },
  { key: 'stack', label: '叠放', icon: 'layers' }
]
const layout = ref('grid')
try {
  const saved = localStorage.getItem('eo_photo_layout')
  if (saved && LAYOUTS.some((l) => l.key === saved)) layout.value = saved
} catch (e) {}
function setLayout(k) {
  layout.value = k
  try { localStorage.setItem('eo_photo_layout', k) } catch (e) {}
}

onMounted(() => {
  if (route.query.add) showAdd.value = true
  store.setQuickAdd(() => { showAdd.value = true })
  window.addEventListener('paste', onPaste)
})
onUnmounted(() => {
  store.setQuickAdd(null)
  window.removeEventListener('paste', onPaste)
})

const livePhotos = computed(() => sortByOrder(store.live.photos))
const trashedPhotos = computed(() => (store.data.photos || []).filter((p) => p.deletedAt))
// v3.2.11：相册分类可自定义管理（state.photoAlbums），并与照片实际使用的相册合并展示
const albums = computed(() => Array.from(new Set([
  ...((store.data.photoAlbums || [])),
  ...livePhotos.value.map((p) => p.album).filter(Boolean)
])).sort())
const catMgrOpen = ref(false)
watch(albums, (list) => { if (albumFilter.value && !list.includes(albumFilter.value)) albumFilter.value = '' })
const tags = computed(() => Array.from(new Set(livePhotos.value.flatMap((p) => p.tags || []))))
const stats = computed(() => ({
  total: livePhotos.value.length,
  fav: livePhotos.value.filter((p) => p.favorite).length,
  albums: albums.value.length,
  bytes: livePhotos.value.reduce((s, p) => s + dataUrlBytes(p.dataUrl), 0)
}))
function fmtBytes(v) {
  if (!v) return '0 B'
  if (v < 1024) return v + ' B'
  if (v < 1048576) return (v / 1024).toFixed(1) + ' KB'
  return (v / 1048576).toFixed(2) + ' MB'
}

// 查重签名：体积 + 首尾片段 + 文件名；同签名视为疑似重复
function dupKey(p) {
  const u = String(p.dataUrl || '')
  return [p.width || 0, p.height || 0, u.length, u.slice(0, 96), u.slice(-64)].join('|')
}
const dupKeys = computed(() => {
  const m = new Map()
  livePhotos.value.forEach((p) => { m.set(dupKey(p), (m.get(dupKey(p)) || 0) + 1) })
  return new Set(Array.from(m.entries()).filter(([, n]) => n > 1).map(([k]) => k))
})
const dupPhotoCount = computed(() => livePhotos.value.filter((p) => dupKeys.value.has(dupKey(p))).length)

const photos = computed(() => {
  let list = livePhotos.value
  if (mode.value === 'fav') list = list.filter((p) => p.favorite)
  if (dupOnly.value) list = list.filter((p) => dupKeys.value.has(dupKey(p)))
  if (albumFilter.value) list = list.filter((p) => (p.album || '') === albumFilter.value)
  if (tagFilter.value) list = list.filter((p) => (p.tags || []).includes(tagFilter.value))
  const q = kw.value.trim().toLowerCase()
  if (q) list = list.filter((p) => (p.name || '').toLowerCase().includes(q) || (p.tags || []).join(' ').toLowerCase().includes(q) || (p.album || '').toLowerCase().includes(q) || (p.note || '').toLowerCase().includes(q))
  return list
})

// 渐进渲染
const PAGE = 60
const visibleCount = ref(PAGE)
const visiblePhotos = computed(() => photos.value.slice(0, visibleCount.value))
const hasMore = computed(() => photos.value.length > visibleCount.value)
function loadMore() { visibleCount.value += PAGE }
watch([kw, tagFilter, albumFilter, mode, dupOnly], () => { visibleCount.value = batchMode.value ? photos.value.length : PAGE })

// 网格拖拽排序（仅在网格布局、未筛选、非批量时启用，保持原有拖动排序能力）
const photoGridRef = ref(null)
useSortable(photoGridRef, {
  disabled: () => layout.value !== 'grid' || !!kw.value.trim() || !!tagFilter.value || !!albumFilter.value || batchMode.value || mode.value !== 'all' || dupOnly.value || photos.value.length > visibleCount.value,
  onReorder: (ids) => {
    store.pushHistory()
    store.reorderEntities('photo', ids)
    store.showToast('照片顺序已更新')
  }
})

// ---- 灯箱 ----
const lb = ref({ open: false, index: 0 })
function openLightbox(p) {
  const i = photos.value.findIndex((x) => x.id === p.id)
  lb.value = { open: true, index: i >= 0 ? i : 0 }
}
function lbFavorite(p) {
  const r = store.updatePhoto(p.id, { favorite: !p.favorite })
  if (r && r.ok) store.showToast(p.favorite ? '已取消收藏' : '已收藏')
}
function lbEdit(p) { lb.value.open = false; openEdit(p) }
async function lbDelete(p) {
  const ok = await dialog.confirm({ title: '删除照片', message: '该照片将移入回收站（30 天内可恢复）。', danger: true, confirmText: '删除' })
  if (!ok) return
  store.deletePhoto(p.id)
  store.showToast('已移入回收站')
  if (!photos.value.length) lb.value.open = false
  else lb.value.index = Math.min(lb.value.index, photos.value.length - 1)
}

// ---- 编辑 ----
function openEdit(p) {
  editPhoto.value = p
  editForm.value = { name: p.name, tags: (p.tags || []).join(' '), dataUrl: p.dataUrl, album: p.album || '', note: p.note || '', favorite: !!p.favorite }
  showEditPhoto.value = true
}
async function pickEditCover(f) {
  if (!f) return
  if (f.size > IMAGE_LIMITS.PHOTO_MAX_MB * 1024 * 1024) { store.showToast('图片超过 ' + IMAGE_LIMITS.PHOTO_MAX_MB + 'MB，已取消'); return }
  try {
    const r = await compressImage(f, { maxWidth: 1600 })
    editForm.value.dataUrl = r.dataUrl
  } catch (e) { store.showToast(e.message || '替换失败') }
}
// v3.2.8→v3.2.10：编辑弹窗内裁剪照片改为「另存为新照片」，原图保留不覆盖，并同步生成缩略图
const cropOpen = ref(false)
async function onPhotoCrop(dataUrl, info) {
  cropOpen.value = false
  if (!dataUrl) return
  const p = editPhoto.value
  if (!p) return
  const thumb = await makeThumbFromDataUrl(dataUrl, 360)
  const r = store.addPhoto({
    name: (p.name || '照片') + '（裁剪）',
    category: p.category || '',
    tags: (p.tags || []).join(' '),
    dataUrl, thumb,
    width: (info && info.width) || 0, height: (info && info.height) || 0,
    album: p.album || '', note: p.note || ''
  })
  if (!r || !r.ok) { store.showToast((r && r.error) || '另存失败'); return }
  store.showToast('已另存为新照片，原图保留')
}
function saveEdit() {
  if (!editPhoto.value) return
  const r = store.updatePhoto(editPhoto.value.id, {
    name: editForm.value.name, tags: editForm.value.tags, dataUrl: editForm.value.dataUrl,
    album: editForm.value.album, note: editForm.value.note, favorite: editForm.value.favorite
  })
  if (!r.ok) return store.showToast(r.error)
  store.showToast('已更新照片'); showEditPhoto.value = false
}
async function delEdit() {
  if (!editPhoto.value) return
  const ok = await dialog.confirm({ title: '删除照片', message: '该照片将移入回收站（30 天内可恢复）。', danger: true, confirmText: '删除' })
  if (!ok) return
  store.deletePhoto(editPhoto.value.id); store.showToast('已移入回收站'); showEditPhoto.value = false
}

// ---- 相册 → 画布：每张新照片同步生成一张独立照片卡 ----
const PHOTO_CARD_W = 240
const PHOTO_CARD_H = 200
function cardSpot(spaceId, w, h) {
  const cam = (ws.space && ws.space.camera) || { x: 0, y: 0 }
  const nodes = (ws.nodes || []).filter((n) => n.spaceId === spaceId)
  const hit = (x, y) => nodes.some((n) => !(x + w + 16 < n.x || x > n.x + n.w + 16 || y + h + 16 < n.y || y > n.y + n.h + 16))
  const base = { x: cam.x - w / 2, y: cam.y - h / 2 }
  if (!hit(base.x, base.y)) return base
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
  for (let r = 1; r <= 8; r++) {
    for (const [dx, dy] of dirs) {
      const x = base.x + dx * r * (w + 24)
      const y = base.y + dy * r * (h + 24)
      if (!hit(x, y)) return { x, y }
    }
  }
  return base
}
function addPhotoCard(photo) {
  if (!photo || !photo.dataUrl) return null
  try {
    const spaceId = ws.currentId
    const spot = cardSpot(spaceId, PHOTO_CARD_W, PHOTO_CARD_H)
    const node = ws.addNode({
      spaceId, kind: 'card', cardKind: 'image', title: photo.name || '照片',
      x: spot.x, y: spot.y, w: PHOTO_CARD_W, h: PHOTO_CARD_H,
      color: '#A8BBCB', silent: true,
      cardData: { photoId: photo.id, fit: 'cover' }
    })
    ws.saveNow()
    return node
  } catch (e) { return null }
}

// ---- 上传（添加弹窗 / 拖拽 / 粘贴 / 批量），统一压缩 ----
async function addFiles(files, opts) {
  const list = Array.from(files || []).filter((f) => f && /^image\//i.test(f.type || ''))
  if (!list.length) { uploadErr.value = '请选择图片文件（JPG / PNG / WebP / GIF）'; return 0 }
  uploading.value = { active: true, done: 0, total: list.length }
  uploadErr.value = ''
  let ok = 0
  for (const f of list) {
    if (f.size > IMAGE_LIMITS.PHOTO_MAX_MB * 1024 * 1024) {
      uploadErr.value = `「${f.name}」超过 ${IMAGE_LIMITS.PHOTO_MAX_MB}MB 上限，已跳过`
      uploading.value.done++
      continue
    }
    try {
      const c = await compressImage(f, { maxWidth: 1600, quality: 0.82, thumbWidth: 360 })
      const r = store.addPhoto({
        name: (opts && opts.name) || f.name.replace(/\.[^.]+$/, ''),
        category: '', tags: (opts && opts.tags) || '',
        dataUrl: c.dataUrl, thumb: c.thumb, width: c.width, height: c.height,
        album: (opts && opts.album) || ''
      })
      if (r && r.ok) {
        ok++
        if (syncCanvas.value && opts && opts.canvas) addPhotoCard(r.photo)
      } else if (r && r.error) uploadErr.value = r.error
    } catch (e) {
      uploadErr.value = (e && e.message) || '图片处理失败'
    }
    uploading.value.done++
  }
  uploading.value.active = false
  if (ok) store.showToast(`已存入 ${ok} 张照片` + (syncCanvas.value && opts && opts.canvas ? '，并同步到画布' : ''))
  return ok
}
async function pick(f) {
  if (!f) return
  const r = await addFiles([f], { name: form.value.name || undefined, tags: form.value.tags, album: form.value.album, canvas: true })
  if (r) {
    showAdd.value = false
    form.value = { name: '', tags: '', dataUrl: '', album: '', note: '' }
  }
}
async function onDrop(e) {
  if (batchMode.value) return
  const files = Array.from(e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files : []).filter((f) => f.type.startsWith('image/'))
  if (!files.length) return
  e.preventDefault()
  await addFiles(files, { canvas: true })
}
function onDragOver(e) { e.preventDefault() }
function onPaste(e) {
  const items = Array.from((e.clipboardData && e.clipboardData.items) || [])
  const files = items.filter((it) => it.kind === 'file' && /^image\//.test(it.type)).map((it) => it.getAsFile()).filter(Boolean)
  if (!files.length) return
  e.preventDefault()
  addFiles(files, { canvas: true })
}

// ---- 批量操作 ----
function toggleSelect(id) {
  if (selected.value.has(id)) selected.value.delete(id); else selected.value.add(id)
  selected.value = new Set(selected.value)
}
const batchAllSelected = computed(() => visiblePhotos.value.length > 0 && visiblePhotos.value.every((p) => selected.value.has(p.id)))
function toggleSelectAll() { selected.value = batchAllSelected.value ? new Set() : new Set(visiblePhotos.value.map((p) => p.id)) }
function exitBatch() { batchMode.value = false; selected.value = new Set(); batchTag.value = ''; visibleCount.value = PAGE }
function toggleBatch() {
  if (batchMode.value) { exitBatch(); return }
  if (!livePhotos.value.length) { store.showToast('还没有照片，批量操作不可用'); return }
  mode.value = 'all'
  selected.value = new Set()
  visibleCount.value = photos.value.length
  batchMode.value = true
}
function batchFavorite() {
  let n = 0
  selected.value.forEach((id) => { const r = store.updatePhoto(id, { favorite: true }); if (r && r.ok) n++ })
  store.showToast(`已收藏 ${n} 张`); exitBatch()
}
const batchAlbum = ref('')
function applyBatchAlbum() {
  const name = batchAlbum.value.trim()
  if (!name) return
  let n = 0
  selected.value.forEach((id) => { const r = store.updatePhoto(id, { album: name }); if (r && r.ok) n++ })
  store.showToast(`已把 ${n} 张移入相册「${name}」`); batchAlbum.value = ''; exitBatch()
}
const batchTag = ref('')
function batchAddTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择照片'); return }
  const pool = store.live.photos || []
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (cur.includes(tag)) return
    const r = store.updatePhoto(id, { tags: [...cur, tag] })
    if (r && r.ok) n++
  })
  store.showToast(n ? `已为 ${n} 张照片添加标签「${tag}」` : `所选照片已有标签「${tag}」`)
  batchTag.value = ''
}
function batchRemoveTag() {
  const tag = batchTag.value.trim().slice(0, 30)
  if (!tag) return
  if (!selected.value.size) { store.showToast('请先选择照片'); return }
  const pool = store.live.photos || []
  let n = 0
  selected.value.forEach((id) => {
    const rec = pool.find((x) => x.id === id)
    if (!rec) return
    const cur = Array.isArray(rec.tags) ? rec.tags : []
    if (!cur.includes(tag)) return
    const next = cur.filter((t) => t !== tag)
    const r = store.updatePhoto(id, { tags: next })
    if (r && r.ok) n++
  })
  store.showToast(n ? `已为 ${n} 张照片移除标签「${tag}」` : `所选照片没有标签「${tag}」`)
  batchTag.value = ''
}
async function batchDelete() {
  const ok = await dialog.confirm({ title: '批量删除', message: `所选 ${selected.value.size} 张照片将移入回收站（30 天内可恢复）。`, danger: true, confirmText: '删除' })
  if (!ok) return
  selected.value.forEach((id) => store.deletePhoto(id))
  store.showToast('已移入回收站'); exitBatch()
}

// ---- 回收站 ----
function restorePhoto(p) { store.restoreFromTrash(p.id); store.showToast('已恢复照片') }
async function purgePhoto(p) {
  const ok = await dialog.confirm({ title: '彻底删除', message: '彻底删除后无法恢复，确定继续？', danger: true, confirmText: '彻底删除' })
  if (!ok) return
  store.purgeTrashEntry(p.id); store.showToast('已彻底删除')
}
</script>

<template>
  <div class="page wide" :class="{ 'has-batch-bar': batchMode && livePhotos.length }" @dragover="onDragOver" @drop="onDrop">
    <PageHeader title="照片墙" v-model:query="kw" placeholder="搜索照片名 / 标签 / 相册…"
      subtitle="拖拽图片到页面或直接 Ctrl+V 粘贴上传；点击照片打开灯箱">
      <template #actions>
        <div class="layout-seg" role="group" aria-label="图片墙布局">
          <button v-for="l in LAYOUTS" :key="l.key" :class="{ on: layout === l.key }" :title="l.label" @click="setLayout(l.key)">
            <Icon :name="l.icon" :size="14" /> <span>{{ l.label }}</span>
          </button>
        </div>
        <button class="add-btn" @click="showAdd = true"><Icon name="plus" :size="16" /> 添加照片</button>
      </template>
      <template #filters>
        <button class="chip" :class="{ 'is-on': mode === 'all' && !albumFilter && !tagFilter && !dupOnly }" @click="mode = 'all'; albumFilter = ''; tagFilter = ''; dupOnly = false">全部 {{ stats.total }}</button>
        <button class="chip" :class="{ 'is-on': mode === 'fav' }" @click="mode = mode === 'fav' ? 'all' : 'fav'"><Icon name="heart" :size="12" /> 收藏 {{ stats.fav }}</button>
        <button v-for="a in albums" :key="a" class="chip" :class="{ 'is-on': albumFilter === a }" @click="albumFilter = albumFilter === a ? '' : a"><Icon name="folder" :size="12" /> {{ a }}</button>
        <button v-for="t in tags" :key="t" class="chip" :class="{ 'is-on': tagFilter === t }" @click="tagFilter = tagFilter === t ? '' : t"><Icon name="tag" :size="12" /> {{ t }}</button>
        <button class="chip" :class="{ 'is-on': dupOnly }" @click="dupOnly = !dupOnly">重复检测{{ dupPhotoCount ? ' ' + dupPhotoCount : '' }}</button>
        <button class="chip" :class="{ 'is-on': mode === 'trash' }" @click="mode = mode === 'trash' ? 'all' : 'trash'"><Icon name="trash" :size="12" /> 回收站 {{ trashedPhotos.length }}</button>
      </template>
      <template #tools>
        <button class="chip" :disabled="!livePhotos.length && !batchMode" :class="{ 'is-on': batchMode, 'is-disabled': !livePhotos.length && !batchMode }" @click="toggleBatch"><Icon name="layers" :size="14" /> {{ batchMode ? '退出批量' : '批量' }}</button>
        <button class="chip" title="管理相册分类：新增 / 重命名 / 删除" @click="catMgrOpen = true"><Icon name="tag" :size="13" /> 管理相册分类</button>
        <button class="chip" title="上传照片时是否自动在画布生成照片卡" :class="{ 'is-on': syncCanvas }" @click="syncCanvas = !syncCanvas"><Icon name="frame" :size="13" /> 同步画布</button>
      </template>
    </PageHeader>

    <!-- 统计 -->
    <section class="ph-stats" aria-label="照片统计">
      <div><b>{{ stats.total }}</b><span>照片</span></div>
      <div><b>{{ stats.fav }}</b><span>收藏</span></div>
      <div><b>{{ stats.albums }}</b><span>相册</span></div>
      <div><b>{{ fmtBytes(stats.bytes) }}</b><span>占用空间</span></div>
      <span v-if="uploading.active" class="ph-up">处理中 {{ uploading.done }} / {{ uploading.total }}…</span>
      <span v-if="uploadErr" class="ph-err">{{ uploadErr }}</span>
      <span v-if="dupPhotoCount" class="ph-dup">发现 {{ dupPhotoCount }} 张疑似重复照片 <button @click="dupOnly = true; mode = 'all'">查看</button></span>
    </section>

    <!-- 回收站 -->
    <div v-if="mode === 'trash'" class="ph-trash">
      <div v-if="!trashedPhotos.length" class="ph-empty">回收站是空的（删除的照片保留 30 天）</div>
      <div v-for="p in trashedPhotos" :key="p.id" class="ph-trash-row">
        <span class="ph-trash-thumb"><img :src="p.thumb || p.dataUrl" alt="" loading="lazy" /></span>
        <span class="ph-trash-meta"><b>{{ p.name || '照片' }}</b><small>删除于 {{ String(p.deletedAt || '').slice(0, 10) }} · {{ (p.tags || []).join(' ') || '无标签' }}</small></span>
        <button class="btn sm ghost" @click="restorePhoto(p)"><Icon name="undo" :size="13" /> 恢复</button>
        <button class="btn sm danger" @click="purgePhoto(p)"><Icon name="trash" :size="13" /> 彻底删除</button>
      </div>
    </div>

    <!-- 照片墙 -->
    <template v-else>
      <div ref="photoGridRef" class="ph-wrap">
        <PhotoWall v-if="visiblePhotos.length" :photos="visiblePhotos" :layout="layout" :selectable="batchMode" :selected="selected" :sortable="layout === 'grid' && !batchMode" show-meta
          @open="openLightbox" @toggle="toggleSelect" />
      </div>
      <div v-if="hasMore" class="row" style="justify-content:center;margin:14px 0">
        <button class="btn ghost" @click="loadMore">加载更多（已显示 {{ visiblePhotos.length }} / {{ photos.length }}）</button>
      </div>
      <EmptyState v-if="!photos.length && !livePhotos.length" icon="album" title="还没有照片" subtitle="上传一张照片，或直接把图片拖进页面 / Ctrl+V 粘贴，把值得记住的瞬间存进照片墙。">
        <button class="btn" @click="showAdd = true"><Icon name="plus" :size="16" /> 添加照片</button>
      </EmptyState>
      <EmptyState v-else-if="!photos.length" icon="album" title="没有符合条件的照片" subtitle="换个相册 / 标签，或切换布局再看看。">
        <button class="btn ghost" @click="mode = 'all'; albumFilter = ''; tagFilter = ''; dupOnly = false; kw = ''">清除筛选</button>
      </EmptyState>
    </template>

    <!-- 批量工具栏 -->
    <div v-if="batchMode && livePhotos.length" class="batch-bar">
      <span>已选 {{ selected.size }} 张</span>
      <button class="btn sm ghost" :disabled="!visiblePhotos.length" @click="toggleSelectAll">{{ batchAllSelected ? '取消全选' : '全选' }}</button>
      <button class="btn sm" :disabled="!selected.size" @click="batchFavorite"><Icon name="heart" :size="13" /> 收藏</button>
      <select v-model="batchAlbum">
        <option value="">选择相册…</option>
        <option v-for="a in albums" :key="a" :value="a">{{ a }}</option>
      </select>
      <button class="btn sm" :disabled="!selected.size || !batchAlbum" @click="applyBatchAlbum">移入相册</button>
      <input v-model="batchTag" list="album-batch-tags" maxlength="30" placeholder="标签（可输入或选择）…" @keydown.enter.prevent="batchAddTag" />
      <datalist id="album-batch-tags"><option v-for="t in tags" :key="t" :value="t" /></datalist>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchAddTag"><Icon name="tag" :size="13" /> 加标签</button>
      <button class="btn sm" :disabled="!selected.size || !batchTag.trim()" @click="batchRemoveTag"><Icon name="minus" :size="13" /> 移除标签</button>
      <button class="btn sm danger" :disabled="!selected.size" @click="batchDelete"><Icon name="trash" :size="13" /> 删除</button>
      <button class="btn sm ghost" @click="exitBatch">取消</button>
    </div>

    <!-- 编辑弹窗 -->
    <Modal title="编辑照片" :show="showEditPhoto" @close="showEditPhoto = false">
      <img v-if="editForm.dataUrl" :src="editForm.dataUrl" style="width:100%;max-height:240px;object-fit:contain;border-radius:14px;display:block;margin-bottom:10px;background:var(--eo-chip)" />
      <div class="field"><label>名称</label><input v-model="editForm.name" /></div>
      <div class="field"><label>相册</label>
        <select v-model="editForm.album">
          <option value="">不归入相册</option>
          <option v-for="a in albums" :key="a" :value="a">{{ a }}</option>
        </select>
      </div>
      <div class="field"><label>标签（空格或逗号分隔）</label><input v-model="editForm.tags" placeholder="如：旅行 美食" /></div>
      <div class="field"><label>备注</label><textarea v-model="editForm.note" rows="2" placeholder="这一张的故事…" /></div>
      <label class="ph-check"><input type="checkbox" v-model="editForm.favorite" /> 收藏这张照片</label>
      <div class="field">
        <label>替换图片（自动压缩）</label>
        <GlassUploader @file="pickEditCover" />
      </div>
      <div class="row" style="gap:8px;margin-bottom:10px">
        <button class="btn sm ghost" type="button" :disabled="!editForm.dataUrl" @click="cropOpen = true"><Icon name="edit" :size="14" /> 裁剪 / 选比例</button>
      </div>
      <div v-if="editPhoto && editPhoto.id" class="rel-block">
        <div class="rel-block-head">
          <span>关联内容（{{ relatedForEdit.length }}）</span>
          <button class="chip" @click="openRel('photo', editPhoto.id)"><Icon name="link" :size="14" /> 管理关联</button>
        </div>
        <EntityRelationsPanel type="photo" :id="editPhoto.id" />
      </div>
      <div class="row" style="gap:8px;margin-top:8px">
        <button class="btn danger" style="flex:1" @click="delEdit"><Icon name="trash" :size="16" /> 删除</button>
        <button class="btn" style="flex:2" @click="saveEdit"><Icon name="edit" :size="16" /> 保存修改</button>
      </div>
    </Modal>

    <EntitySearchDialog :source-type="relType" :source-id="relId" :show="relShow" @close="relShow = false" />

    <!-- v3.2.11 相册分类管理 -->
    <CategoryManager :show="catMgrOpen" title="管理相册分类" :tabs="[{ key: 'album', label: '相册分类' }]"
      hint="新增相册分类后，上传 / 编辑照片或批量操作时可在「相册」下拉里直接选择；重命名与删除会同步更新已有照片。"
      @close="catMgrOpen = false" />

    <!-- 添加照片 -->
    <Modal title="添加照片" :show="showAdd" @close="showAdd = false">
      <div class="field"><label>选择图片（自动压缩并生成缩略图，上限 {{ IMAGE_LIMITS.PHOTO_MAX_MB }}MB）</label><GlassUploader @file="pick" /></div>
      <div v-if="uploadErr" class="ph-err" style="margin-bottom:8px">{{ uploadErr }}</div>
      <div class="field"><label>名称</label><input v-model="form.name" placeholder="默认使用文件名" /></div>
      <div class="field"><label>相册</label>
        <select v-model="form.album">
          <option value="">不归入相册</option>
          <option v-for="a in albums" :key="a" :value="a">{{ a }}</option>
        </select>
      </div>
      <p class="ph-tip">没有想要的相册？点上方「管理相册分类」新增后即可在这里选择。</p>
      <div class="field"><label>标签（空格或逗号分隔）</label><input v-model="form.tags" placeholder="如：旅行 美食" /></div>
      <p class="ph-tip">也可以把多张图片直接拖进本页，或在页面任何位置 Ctrl+V 粘贴截图。</p>
    </Modal>

    <!-- v3.2.8 图片裁剪 -->
    <ImageCropModal :open="cropOpen" :src="editForm.dataUrl" title="裁剪照片" @close="cropOpen = false" @confirm="onPhotoCrop" />

    <!-- 灯箱 -->
    <PhotoLightbox :show="lb.open" :photos="photos" :index="lb.index"
      @update:index="lb.index = $event" @close="lb.open = false"
      @favorite="lbFavorite" @edit="lbEdit" @delete="lbDelete" />
  </div>
</template>

<style scoped>
.layout-seg { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.layout-seg button { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: var(--eo-ink-soft); font-size: 11.5px; font-weight: 600; padding: 6px 10px; min-height: 32px; border-radius: 999px; cursor: pointer; transition: background .16s ease, color .16s ease; }
.layout-seg button.on { background: var(--eo-surface); color: var(--eo-primary-deep); box-shadow: 0 1px 4px rgba(44,44,44,.12); }
.layout-seg span { display: none; }
@media (min-width: 860px) { .layout-seg span { display: inline; } }
.ph-stats { display: flex; align-items: center; gap: clamp(14px, 3vw, 32px); flex-wrap: wrap; margin: 4px 2px 16px; }
.ph-stats > div { display: flex; flex-direction: column; gap: 1px; }
.ph-stats b { font-size: 22px; font-weight: 700; color: var(--eo-primary-deep); line-height: 1.15; }
.ph-stats span { font-size: 11px; color: var(--eo-ink-faint); }
.ph-up { font-size: 11.5px; color: var(--eo-primary-deep); font-weight: 600; }
.ph-err { font-size: 11.5px; color: #b34a43; }
.ph-dup { font-size: 11.5px; color: var(--eo-ink-soft); padding: 5px 11px; border-radius: 999px; background: var(--eo-chip); border: 1px solid var(--eo-glass-border); }
.ph-dup button { border: 0; background: transparent; color: var(--eo-primary-deep); font-weight: 700; cursor: pointer; text-decoration: underline; }
.ph-wrap { min-height: 120px; }
.chip.is-disabled { opacity: .45; cursor: not-allowed; }
.ph-trash { display: flex; flex-direction: column; gap: 8px; }
.ph-trash-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 14px; background: var(--eo-glass); border: 1px solid var(--eo-glass-border); flex-wrap: wrap; }
.ph-trash-thumb { width: 52px; height: 52px; border-radius: 9px; overflow: hidden; background: var(--eo-chip); flex: none; }
.ph-trash-thumb img { width: 100%; height: 100%; object-fit: cover; }
.ph-trash-meta { flex: 1; min-width: 140px; display: flex; flex-direction: column; gap: 2px; }
.ph-trash-meta b { font-size: 13px; }
.ph-trash-meta small { font-size: 11px; color: var(--eo-ink-faint); }
.ph-empty { padding: 34px 14px; text-align: center; font-size: 12.5px; color: var(--eo-ink-soft); border: 1px dashed var(--eo-glass-border); border-radius: 14px; }
.ph-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--eo-ink-soft); margin: 2px 0 10px; cursor: pointer; }
.ph-check input { accent-color: var(--eo-primary); width: 16px; height: 16px; }
.ph-tip { font-size: 11px; color: var(--eo-ink-faint); margin: 4px 0 0; }
.rel-block { border-top: 1px dashed var(--eo-glass-border); margin-top: 12px; padding-top: 12px; }
.rel-block-head { display: flex; align-items: center; justify-content: space-between; font-weight: 700; font-size: 13px; margin-bottom: 8px; }
@media (prefers-reduced-motion: reduce) { .layout-seg button { transition: none; } }
</style>
